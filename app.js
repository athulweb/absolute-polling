(() => {
  "use strict";

  const config = window.ABSOLUTE_POLLING_CONFIG;
  if (!config || !window.supabase) {
    const errorBox = document.querySelector("#error");
    if (errorBox) {
      errorBox.textContent = "The poll could not connect. Refresh the page and try again.";
      errorBox.hidden = false;
    }
    return;
  }

  const client = window.supabase.createClient(config.supabaseUrl, config.supabasePublishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  // Signed-in administrators are routed straight to the control center.
  // Everyone else continues to use this public customer page.
  client.auth.getSession().then(async ({ data, error }) => {
    const user = data?.session?.user;
    if (error || !user || user.is_anonymous) return;
    const { error: accessError } = await client.rpc("get_admin_dashboard_stats");
    if (!accessError) location.replace("/admin.html");
  }).catch(() => {});

  const $ = (selector) => document.querySelector(selector);
  const pollCount = $("#poll-count");
  const pollSwitcher = $("#poll-switcher");
  const candidateGrid = $("#candidate-grid");
  const resultsContent = $("#results-content");
  const leaderTicker = $("#leader-ticker");
  const accountArea = $("#account-area");
  const notice = $("#notice");
  const errorBox = $("#error");
  const confirmDialog = $("#confirm-dialog");
  const authChoiceDialog = $("#auth-choice-dialog");
  const confirmButton = $("#confirm-vote");

  const ART = {
    washington: {
      src: "https://absolute-polling.pages.dev/Washington.webp",
      className: "image-washington",
      credit: "Edited image"
    },
    ezhuthachan: {
      src: "https://absolute-polling.pages.dev/Ezhuthachan.webp",
      className: "image-ezhuthachan",
      credit: "Edited and AI used"
    }
  };


  let currentLanguage = localStorage.getItem("ap-language") === "ml" ? "ml" : "en";

  function tr(english, malayalam) {
    return currentLanguage === "ml" ? malayalam : english;
  }

  function applyLanguage() {
    document.documentElement.lang = currentLanguage;
    document.querySelectorAll("[data-en][data-ml]").forEach((node) => {
      node.textContent = node.dataset[currentLanguage === "ml" ? "ml" : "en"];
    });
    const toggle = $("#language-toggle");
    if (toggle) {
      toggle.textContent = currentLanguage === "en" ? "മലയാളം" : "English";
      toggle.setAttribute("aria-label", currentLanguage === "en" ? "മലയാളത്തിലേക്ക് മാറ്റുക" : "Switch to English");
      toggle.setAttribute("aria-pressed", String(currentLanguage === "ml"));
    }
  }

  let currentUser = null;
  let currentPoll = null;
  let currentOptions = [];
  let availablePolls = [];
  let alreadyVoted = false;
  let pendingOptionId = "";
  let submitting = false;
  let resultsTimer = null;
  let resultsLoading = false;

  let countryCodePromise = null;
  let activityTimer = null;

  function getCountryCode() {
    if (!countryCodePromise) {
      countryCodePromise = fetch("/cdn-cgi/trace", { cache: "no-store" })
        .then((response) => response.ok ? response.text() : "")
        .then((text) => {
          const match = text.match(/^loc=([A-Z]{2})$/m);
          return match ? match[1] : null;
        })
        .catch(() => null);
    }
    return countryCodePromise;
  }

  function getActivitySessionId() {
    let id = localStorage.getItem("ap-activity-session");
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem("ap-activity-session", id);
    }
    return id;
  }

  async function trackActivity() {
    const country = await getCountryCode();
    const { error } = await client.rpc("track_site_activity", {
      p_session_id: getActivitySessionId(),
      p_country_code: country
    });
    if (error) console.warn("Activity tracking unavailable:", error.message);
  }

  $("#year").textContent = new Date().getFullYear();
  applyLanguage();
  $("#language-toggle").addEventListener("click", () => {
    currentLanguage = currentLanguage === "en" ? "ml" : "en";
    localStorage.setItem("ap-language", currentLanguage);
    applyLanguage();
    if (currentPoll) {
      renderCandidates(currentOptions);
      loadResults(currentPoll.id);
    }
    renderAccount();
  });

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }

  function showNotice(message) {
    notice.textContent = message;
    notice.hidden = !message;
    errorBox.hidden = true;
  }

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = !message;
    notice.hidden = true;
  }

  function safeErrorMessage(error, fallback) {
    const message = String(error?.message || "").toLowerCase();
    const code = String(error?.code || "");
    if (code === "23505" || message.includes("already voted")) {
      return "This account has already voted in this poll.";
    }
    if (message.includes("not open") || message.includes("closed")) {
      return "Voting is closed. You can still view the final results.";
    }
    if (message.includes("authentication required") || message.includes("jwt")) {
      return "Your sign-in session may have expired. Please sign in again.";
    }
    return fallback;
  }

  function clearMessages() {
    notice.hidden = true;
    errorBox.hidden = true;
  }

  function scrollTo(selector) {
    const target = $(selector);
    if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderAccount() {
    if (currentUser?.is_anonymous) {
      const guestLabel = tr("GUEST SESSION · 1 VOTE", "അതിഥി സെഷൻ · 1 വോട്ട്");
      accountArea.innerHTML = '<span class="account-status"><i></i> ' + guestLabel + '</span>' +
        (alreadyVoted ? '' : '<button class="account-button" id="sign-in" type="button">' + tr("LOGIN ↗", "ലോഗിൻ ↗") + '</button>');
      const signInButton = $("#sign-in");
      if (signInButton) signInButton.addEventListener("click", () => {
        location.href = loginUrl(makeNextPath(currentPoll, null));
      });
      return;
    }

    if (!currentUser) {
      accountArea.innerHTML = '<span class="account-status"><i></i> ' + tr("READY TO VOTE", "വോട്ട് ചെയ്യാൻ തയ്യാറാണ്") + '</span><button class="account-button" id="sign-in" type="button">' + tr("LOGIN ↗", "ലോഗിൻ ↗") + '</button>';
      $("#sign-in").addEventListener("click", () => {
        location.href = loginUrl(makeNextPath(currentPoll, null));
      });
      return;
    }

    const email = escapeHtml(currentUser.email || "Signed in");
    accountArea.innerHTML = '<span class="account-status is-signed-in"><i></i> ' + tr("SIGNED IN · 2 VOTE POINTS", "ലോഗിൻ ചെയ്തു · 2 വോട്ട് പോയിന്റ്") + '</span><span class="account-email" title="' + email + '">' + email + '</span><button class="account-button" id="sign-out" type="button">' + tr("SIGN OUT", "സൈൻ ഔട്ട്") + '</button>';
    $("#sign-out").addEventListener("click", signOut);
  }

  function loginUrl(nextPath) {
    return "/login.html?next=" + encodeURIComponent(nextPath || "/");
  }

  function makeNextPath(poll, option) {
    const params = new URLSearchParams();
    if (poll && poll.slug) params.set("poll", poll.slug);
    if (option && option.id) {
      params.set("choice", option.id);
      params.set("choice_label", option.label);
    }
    return "/" + (params.toString() ? "?" + params.toString() : "");
  }

  function startParticipation() {
    clearMessages();
    scrollTo("#vote-section");
    showNotice(tr(
      "Choose a candidate. You can continue as a guest (1 vote point) or log in (2 vote points).",
      "ഒരു സ്ഥാനാർഥിയെ തിരഞ്ഞെടുക്കൂ. അതിഥിയായി (1 പോയിന്റ്) അല്ലെങ്കിൽ ലോഗിൻ ചെയ്ത് (2 പോയിന്റ്) തുടരാം."
    ));
  }

  function updatePollSwitcher() {
    if (availablePolls.length <= 1) {
      pollSwitcher.hidden = true;
      pollSwitcher.innerHTML = "";
      return;
    }
    pollSwitcher.hidden = false;
    pollSwitcher.innerHTML = availablePolls.map((poll, index) =>
      '<button class="poll-switch-button ' + (currentPoll && currentPoll.id === poll.id ? "is-active" : "") + '" type="button" data-poll-slug="' + escapeHtml(poll.slug) + '"><span>0' + (index + 1) + '</span>' + escapeHtml(poll.title) + '</button>'
    ).join("");
    pollSwitcher.querySelectorAll("[data-poll-slug]").forEach((button) => {
      button.addEventListener("click", () => loadPoll(button.dataset.pollSlug));
    });
  }

  async function loadPollCards() {
    const { data, error } = await client.from("polls")
      .select("id,slug,title,description,status,starts_at,ends_at")
      .eq("slug", "washington-vs-ezhuthachan")
      .in("status", ["published", "closed"])
      .maybeSingle();

    if (error) {
      pollCount.textContent = "POLL OFFLINE";
      candidateGrid.innerHTML = '<div class="empty-card">We could not load the poll. Please refresh and try again.</div>';
      showError("The poll is temporarily unavailable. Please try again later.");
      return [];
    }

    availablePolls = data ? [data] : [];
    pollCount.textContent = data
      ? (data.status === "closed" ? "01 CLOSED POLL" : "01 ACTIVE POLL")
      : "POLL UNAVAILABLE";

    if (!data) {
      candidateGrid.innerHTML = '<div class="empty-card">The poll is not available right now.</div>';
      resultsContent.innerHTML = '<p class="results-empty">No public results are available.</p>';
      updateTicker([], 0);
      return [];
    }

    updatePollSwitcher();
    return availablePolls;
  }

    function candidateArt(label) {
    const normalized = String(label || "").toLowerCase();
    if (normalized.includes("washington")) return ART.washington;
    if (normalized.includes("ezhuth")) return ART.ezhuthachan;
    return null;
  }

  function renderCandidates(options) {
    currentOptions = options;
    if (!options.length) {
      candidateGrid.innerHTML = '<div class="empty-card">No choices have been added to this poll yet.</div>';
      return;
    }

    candidateGrid.innerHTML = options.map((option, index) => {
      const label = String(option.label || "Option " + (index + 1));
      const art = candidateArt(label);
      const imageMarkup = art
        ? '<img src="' + art.src + '" alt="Portrait representing ' + escapeHtml(label) + '" class="' + art.className + '" loading="lazy" decoding="async"><span class="image-credit">' + escapeHtml(art.credit) + '</span>'
        : '<div class="candidate-placeholder" aria-hidden="true"><span>THE<br>PEOPLE\'S<br>PICK?</span><b>✳</b></div>';
      const now = Date.now();
      const notStarted = currentPoll?.starts_at && now < new Date(currentPoll.starts_at).getTime();
      const ended = currentPoll?.ends_at && now >= new Date(currentPoll.ends_at).getTime();
      const stateLabel = currentPoll?.status === "closed" || ended ? tr("POLL CLOSED", "വോട്ടെടുപ്പ് അവസാനിച്ചു") : notStarted ? tr("NOT STARTED", "ആരംഭിച്ചിട്ടില്ല") : alreadyVoted ? tr("ALREADY VOTED", "വോട്ട് രേഖപ്പെടുത്തി") : tr("CHOOSE THIS LEGEND ↗", "ഇവരെ തിരഞ്ഞെടുക്കൂ ↗");
      return '<button class="candidate-card" type="button" data-option-id="' + escapeHtml(option.id) + '" ' + (alreadyVoted ? "disabled" : "") + '>' +
        '<span class="candidate-card-top"><span>' + tr("CONTENDER", "മത്സരാർത്ഥി") + ' 0' + (index + 1) + '</span><span class="candidate-card-mark">✳</span></span>' +
        '<span class="candidate-image-wrap">' + imageMarkup + '</span>' +
        '<span class="candidate-card-bottom"><span class="candidate-name">' + escapeHtml(label) + '</span><span class="candidate-action">' + stateLabel + '</span></span>' +
        '</button>';
    }).join("");

    candidateGrid.querySelectorAll("[data-option-id]").forEach((button) => {
      button.addEventListener("click", () => chooseCandidate(button.dataset.optionId));
    });
  }

  function syncUrl(poll, removeChoice) {
    const url = new URL(location.href);
    if (poll && poll.slug) url.searchParams.set("poll", poll.slug);
    if (removeChoice) {
      url.searchParams.delete("choice");
      url.searchParams.delete("choice_label");
    }
    history.replaceState({}, "", url.pathname + url.search + url.hash);
  }

  async function loadPoll(slug, pendingChoiceId) {
    if (!slug) return;
    clearMessages();
    candidateGrid.innerHTML = '<div class="loading-card"><span class="spinner"></span> ' + tr("Getting the candidates ready…", "തിരഞ്ഞെടുപ്പുകൾ തയ്യാറാക്കുന്നു…") + '</div>';
    const { data: poll, error: pollError } = await client.from("polls")
      .select("id,slug,title,description,status,starts_at,ends_at")
      .eq("slug", slug).in("status", ["published", "closed"]).maybeSingle();

    if (pollError) {
      candidateGrid.innerHTML = '<div class="empty-card">This poll could not be loaded. Please try again.</div>';
      showError("The poll is temporarily unavailable. Please try again later.");
      return;
    }
    if (!poll) {
      candidateGrid.innerHTML = '<div class="empty-card">This poll is not published or is no longer available.</div>';
      return;
    }

    currentPoll = poll;
    syncUrl(poll, false);
    $("#poll-question").textContent = poll.title || "Who gets your vote?";
    if (poll.description) $("#poll-question").title = poll.description;
    updatePollSwitcher();

    const votedRequest = currentUser
      ? client.rpc("has_user_voted", { p_poll_id: poll.id })
      : Promise.resolve({ data: false, error: null });

    const [optionsResult, votedResult] = await Promise.all([
      client.from("poll_options").select("id,label,display_order").eq("poll_id", poll.id).order("display_order", { ascending: true }),
      votedRequest
    ]);

    if (optionsResult.error || votedResult.error) {
      candidateGrid.innerHTML = '<div class="empty-card">The choices could not be loaded. Please refresh and try again.</div>';
      showError("The poll choices could not be loaded. Please refresh and try again.");
      return;
    }

    const now = Date.now();
    const notStarted = poll.starts_at && now < new Date(poll.starts_at).getTime();
    const ended = poll.ends_at && now >= new Date(poll.ends_at).getTime();
    alreadyVoted = poll.status === "closed" || Boolean(votedResult.data) || Boolean(ended) || Boolean(notStarted);
    renderAccount();
    if (poll.status === "closed" || ended) showNotice(tr("Voting is closed. The final public results are below.", "വോട്ടെടുപ്പ് അവസാനിച്ചു. അന്തിമ പൊതുഫലങ്ങൾ താഴെ കാണാം."));
    else if (notStarted) showNotice(tr("Voting has not started yet. You can still view the public results below.", "വോട്ടെടുപ്പ് ഇതുവരെ ആരംഭിച്ചിട്ടില്ല. പൊതുഫലങ്ങൾ താഴെ കാണാം."));
    else if (currentUser && Boolean(votedResult.data)) showNotice(tr("Your vote is already recorded. Thanks for participating!", "നിങ്ങളുടെ വോട്ട് രേഖപ്പെടുത്തിയിട്ടുണ്ട്. പങ്കെടുത്തതിന് നന്ദി!"));
    else if (currentUser?.is_anonymous) showNotice(tr("Guest session active. One guest vote is available for this account.", "അതിഥി സെഷൻ സജീവമാണ്. ഈ അക്കൗണ്ടിൽ നിന്ന് ഒരു വോട്ട് രേഖപ്പെടുത്താം."));
    else if (!currentUser) showNotice(tr("Viewing without an account. Choose a candidate, then select Guest or Login.", "അക്കൗണ്ട് ഇല്ലാതെ കാണുകയാണ്. ഒരു സ്ഥാനാർഥിയെ തിരഞ്ഞെടുത്ത് Guest അല്ലെങ്കിൽ Login തിരഞ്ഞെടുക്കൂ."));

    const expectedLabels = new Set(["washington", "ezhuthachan"]);
    const loadedOptions = optionsResult.data || [];
    if (loadedOptions.length !== 2 || loadedOptions.some((option) => !expectedLabels.has(String(option.label || "").trim().toLowerCase()))) {
      candidateGrid.innerHTML = '<div class="empty-card">The poll choices are not configured correctly. Please contact the project owner.</div>';
      showError("The poll must contain exactly Washington and Ezhuthachan.");
      return;
    }

    renderCandidates(loadedOptions);
    await loadResults(poll.id);

    if (pendingChoiceId && currentUser) {
      if (!alreadyVoted) {
        const intendedOption = currentOptions.find((option) => option.id === pendingChoiceId);
        if (intendedOption) requestVoteConfirmation(intendedOption.id);
      }
      syncUrl(poll, true);
    }
  }

  function chooseCandidate(optionId) {
    if (!currentPoll) return;
    const option = currentOptions.find((item) => item.id === optionId);
    if (!option) return;

    if (alreadyVoted) {
      showNotice(tr("Your account has already voted in this poll. The public scoreboard is below.", "ഈ അക്കൗണ്ടിൽ നിന്ന് ഇതിനകം വോട്ട് രേഖപ്പെടുത്തിയിട്ടുണ്ട്. പൊതുഫലങ്ങൾ താഴെയുണ്ട്."));
      scrollTo("#results-section");
      return;
    }

    if (!currentUser) {
      pendingOptionId = optionId;
      $("#auth-choice-copy").textContent = tr(
        "Your choice: " + option.label + ". Log in for 2 vote points, or continue as a guest for 1 vote point.",
        "നിങ്ങളുടെ തിരഞ്ഞെടുപ്പ്: " + option.label + ". ലോഗിൻ ചെയ്താൽ 2 പോയിന്റ്, Guest ആയി തുടർന്നാൽ 1 പോയിന്റ്."
      );
      if (typeof authChoiceDialog.showModal === "function") authChoiceDialog.showModal();
      else location.href = loginUrl(makeNextPath(currentPoll, option));
      return;
    }

    requestVoteConfirmation(optionId);
  }

  async function continueAsGuest() {
    if (!pendingOptionId || !currentPoll) return;
    const optionId = pendingOptionId;
    const guestButton = $("#guest-vote");
    guestButton.disabled = true;
    guestButton.textContent = tr("CREATING GUEST SESSION…", "അതിഥി സെഷൻ സൃഷ്ടിക്കുന്നു…");
    try {
      if (!currentUser || !currentUser.is_anonymous) {
        const { data, error } = await client.auth.signInAnonymously();
        if (error) throw error;
        currentUser = data.user || data.session?.user || null;
      }
      if (!currentUser?.is_anonymous) {
        throw new Error("Guest session could not be created. Please try again.");
      }
      renderAccount();
      if (authChoiceDialog.open) authChoiceDialog.close();

      const { data: voted, error: votedError } = await client.rpc("has_user_voted", {
        p_poll_id: currentPoll.id
      });
      if (votedError) throw votedError;
      if (voted) {
        alreadyVoted = true;
        pendingOptionId = "";
        renderAccount();
        renderCandidates(currentOptions);
        showNotice(tr("This guest account has already voted in this poll.", "ഈ അതിഥി അക്കൗണ്ടിൽ നിന്ന് ഇതിനകം വോട്ട് രേഖപ്പെടുത്തിയിട്ടുണ്ട്."));
        return;
      }
      requestVoteConfirmation(optionId);
    } catch (error) {
      showError(tr(
        "Could not start guest voting. If this is the first setup, enable Anonymous Sign-Ins in Supabase Auth settings, then try again.",
        "Guest voting ആരംഭിക്കാനായില്ല. ആദ്യമായി സജ്ജീകരിക്കുകയാണെങ്കിൽ Supabase Auth settings-ൽ Anonymous Sign-Ins enable ചെയ്ത ശേഷം വീണ്ടും ശ്രമിക്കൂ."
      ));
    } finally {
      guestButton.disabled = false;
      guestButton.textContent = tr("CONTINUE AS GUEST · 1 VOTE", "GUEST ആയി തുടരുക · 1 വോട്ട്");
    }
  }

  function requestVoteConfirmation(optionId) {
    const option = currentOptions.find((item) => item.id === optionId);
    if (!option || alreadyVoted || !currentUser) return;
    pendingOptionId = optionId;
    $("#confirm-title").textContent = option.label;
    $("#confirm-copy").textContent = currentLanguage === "ml" ? option.label + " എന്ന നിങ്ങളുടെ തിരഞ്ഞെടുപ്പ് ഈ പോളിൽ അന്തിമമായിരിക്കും. വോട്ട് സ്ഥിരീകരിക്കട്ടേ?" : "Your vote for " + option.label + " will be final for this poll. Ready to lock it in?";
    if (typeof confirmDialog.showModal === "function") confirmDialog.showModal();
    else if (window.confirm("Confirm your vote for " + option.label + "?")) submitVote();
  }

  async function submitVote() {
    if (submitting || !currentPoll || !pendingOptionId || !currentUser) return;
    submitting = true;
    confirmButton.disabled = true;
    confirmButton.innerHTML = tr("SUBMITTING…", "സമർപ്പിക്കുന്നു…");

    const voteCountry = await getCountryCode();
    const { error } = await client.rpc("submit_vote", {
      p_poll_id: currentPoll.id,
      p_option_id: pendingOptionId,
      p_country_code: voteCountry
    });

    submitting = false;
    confirmButton.disabled = false;
    confirmButton.innerHTML = tr('CONFIRM VOTE <span>↗</span>', 'വോട്ട് ഉറപ്പാക്കൂ <span>↗</span>');

    if (error) {
      if (String(error.code) === "23505" || String(error.message || "").toLowerCase().includes("already voted")) {
        alreadyVoted = true;
        pendingOptionId = "";
        renderAccount();
        if (confirmDialog.open) confirmDialog.close();
        renderCandidates(currentOptions);
        showNotice("This account has already voted in this poll.");
        await loadResults(currentPoll.id);
        return;
      }
      showError(safeErrorMessage(error, "Your vote could not be submitted. Please try again."));
      return;
    }

    alreadyVoted = true;
    pendingOptionId = "";
    renderAccount();
    if (confirmDialog.open) confirmDialog.close();
    renderCandidates(currentOptions);
    showNotice(tr("Your vote has been recorded. The public scoreboard is updating now.", "നിങ്ങളുടെ വോട്ട് രേഖപ്പെടുത്തി. പൊതുഫലം ഇപ്പോൾ പുതുക്കുന്നു."));
    await loadResults(currentPoll.id);
    scrollTo("#results-section");
  }

    function updateTicker(rows, total) {
    let message = "THE POLL IS OPEN — BE THE FIRST TO VOTE";
    if (total > 0 && rows.length) {
      const maxVotes = Math.max(...rows.map((row) => Number(row.vote_count || 0)));
      const leaders = rows.filter((row) => Number(row.vote_count || 0) === maxVotes);
      message = leaders.length > 1 ? "IT'S A TIE — THE INTERNET IS STILL DECIDING" : "NOW LEADING: " + String(leaders[0].option_label || "THE CONTENDER").toUpperCase();
    }
    const item = '<span>' + escapeHtml(message) + '</span><span class="ticker-star">✳</span>';
    leaderTicker.innerHTML = item.repeat(4);
    leaderTicker.setAttribute("aria-label", message);
  }

  function renderResults(rows) {
    const total = rows.reduce((sum, row) => sum + Number(row.vote_count || 0), 0);
    updateTicker(rows, total);

    if (!rows.length || total === 0) {
      resultsContent.innerHTML = '<p class="results-empty">' + tr("No votes yet. Be the first to make a mark.", "ഇതുവരെ വോട്ടുകളില്ല. ആദ്യ വോട്ട് രേഖപ്പെടുത്തൂ.") + '</p>';
      return;
    }

    const resultRows = rows.map((row, index) => {
      const count = Number(row.vote_count || 0);
      const percent = Math.round((count / total) * 100);
      return '<div class="score-row"><div class="score-row-heading"><span><i class="score-index">0' + (index + 1) + '</i>' + escapeHtml(row.option_label || "Option") + '</span><strong>' + percent + '%</strong></div>' +
        '<div class="score-track"><div class="score-fill" style="width:' + Math.max(0, Math.min(100, percent)) + '%"></div></div></div>';
    }).join("");

    resultsContent.innerHTML = resultRows + '<p class="results-refresh">' + tr("PUBLIC RESULTS · AUTO-REFRESH EVERY 20 SECONDS", "പൊതുഫലങ്ങൾ · ഓരോ 20 സെക്കൻഡിലും പുതുക്കും") + '</p>';
  }

  async function loadResults(pollId) {
    if (!pollId || resultsLoading) return;
    resultsLoading = true;
    try {
      const { data, error } = await client.from("poll_public_results")
        .select("option_id,option_label,display_order,vote_count")
        .eq("poll_id", pollId)
        .order("display_order", { ascending: true });

      if (error) {
        resultsContent.innerHTML = '<p class="results-empty">Public results are temporarily unavailable. Please try again later.</p>';
        updateTicker([], 0);
        console.error("Public aggregate results request failed:", error.message);
        return;
      }
      renderResults(data || []);
    } catch (error) {
      resultsContent.innerHTML = '<p class="results-empty">Public results are temporarily unavailable. Please try again later.</p>';
      console.error("Public aggregate results request failed.");
    } finally {
      resultsLoading = false;
    }
  }

  

    async function signOut() {
    const { error } = await client.auth.signOut();
    if (error) {
      showError("You could not be signed out. Please try again.");
      return;
    }
    currentUser = null;
    alreadyVoted = false;
    renderAccount();
    if (currentPoll) await loadPoll(currentPoll.slug);
    showNotice("You have signed out. Public results are still available.");
  }

  async function initialise() {
    const { data, error } = await client.auth.getSession();
    if (error) showError("Your sign-in status could not be checked. Please refresh the page.");
    currentUser = data.session ? data.session.user : null;
    renderAccount();

    await trackActivity();
    if (activityTimer) clearInterval(activityTimer);
    activityTimer = setInterval(() => {
      if (!document.hidden) trackActivity();
    }, 60000);

    const polls = await loadPollCards();
    if (!polls.length) return;

    const params = new URLSearchParams(location.search);
    const requestedSlug = params.get("poll");
    const selectedPoll = polls.find((poll) => poll.slug === requestedSlug) || polls[0];
    const pendingChoice = params.get("choice") || "";
    await loadPoll(selectedPoll.slug, pendingChoice);

    if (resultsTimer) clearInterval(resultsTimer);
    resultsTimer = setInterval(() => {
      if (currentPoll && !document.hidden) loadResults(currentPoll.id);
    }, 20000);
  }

  confirmButton.addEventListener("click", submitVote);
  $("#guest-vote").addEventListener("click", continueAsGuest);
  $("#login-vote").addEventListener("click", () => {
    const option = currentOptions.find((item) => item.id === pendingOptionId);
    if (!option || !currentPoll) return;
    if (authChoiceDialog.open) authChoiceDialog.close();
    location.href = loginUrl(makeNextPath(currentPoll, option));
  });
  $("#participate-button").addEventListener("click", startParticipation);
  $("#participate-link").addEventListener("click", (event) => {
    event.preventDefault();
    startParticipation();
  });

  client.auth.onAuthStateChange((_event, session) => {
    currentUser = session ? session.user : null;
    renderAccount();
  });

  window.addEventListener("pagehide", () => {
    if (resultsTimer) clearInterval(resultsTimer);
  });

  initialise().catch((error) => showError(error.message || "Something went wrong."));
})();
