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
  const confirmButton = $("#confirm-vote");

  const ART = {
    washington: {
      src: "https://thumb.wikimedia.org/wikipedia/commons/thumb/5/5b/Gilbert_Stuart_Williamstown_Portrait_of_George_Washington.png/960px-Gilbert_Stuart_Williamstown_Portrait_of_George_Washington.png",
      className: "image-washington",
      credit: "Portrait by Gilbert Stuart · Public domain"
    },
    ezhuthachan: {
      src: "https://upload.wikimedia.org/wikipedia/commons/thumb/3/35/Thunchath_Ezhuthachan.jpg/960px-Thunchath_Ezhuthachan.jpg",
      className: "image-ezhuthachan",
      credit: "Portrait by Rjwarrier · CC BY-SA 4.0"
    }
  };

  let currentUser = null;
  let currentPoll = null;
  let currentOptions = [];
  let availablePolls = [];
  let alreadyVoted = false;
  let pendingOptionId = "";
  let submitting = false;
  let resultsTimer = null;
  let resultsLoading = false;

  $("#year").textContent = new Date().getFullYear();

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
    if (!currentUser) {
      accountArea.innerHTML = '<span class="account-status"><i></i> GUEST MODE</span><button class="account-button" id="sign-in" type="button">SIGN IN ↗</button>';
      $("#sign-in").addEventListener("click", startParticipation);
      return;
    }

    const email = escapeHtml(currentUser.email || "Signed in");
    accountArea.innerHTML = '<span class="account-status is-signed-in"><i></i> SIGNED IN</span><span class="account-email" title="' + email + '">' + email + '</span><button class="account-button" id="sign-out" type="button">SIGN OUT</button>';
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
    if (!currentUser) {
      location.href = loginUrl(makeNextPath(currentPoll, null));
      return;
    }
    scrollTo("#vote-section");
    showNotice("You're signed in. Choose a candidate card to review and confirm your vote.");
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
      const stateLabel = currentPoll?.status === "closed" || ended ? "POLL CLOSED" : notStarted ? "NOT STARTED" : alreadyVoted ? "ALREADY VOTED" : "CHOOSE THIS LEGEND ↗";
      return '<button class="candidate-card" type="button" data-option-id="' + escapeHtml(option.id) + '" ' + (alreadyVoted ? "disabled" : "") + '>' +
        '<span class="candidate-card-top"><span>CONTENDER 0' + (index + 1) + '</span><span class="candidate-card-mark">✳</span></span>' +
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
    candidateGrid.innerHTML = '<div class="loading-card"><span class="spinner"></span> Getting the candidates ready…</div>';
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
    if (poll.status === "closed" || ended) showNotice("Voting is closed. The final public results are below.");
    else if (notStarted) showNotice("Voting has not started yet. You can still view the public results below.");
    else if (currentUser && Boolean(votedResult.data)) showNotice("Your vote is already recorded. Thanks for participating!");
    else if (!currentUser) showNotice("Viewing as a guest. Public results are open to everyone; sign in when you're ready to vote.");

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
      showNotice("Your account has already voted in this poll. The public scoreboard is below.");
      scrollTo("#results-section");
      return;
    }

    if (!currentUser) {
      location.href = loginUrl(makeNextPath(currentPoll, option));
      return;
    }

    requestVoteConfirmation(optionId);
  }

  function requestVoteConfirmation(optionId) {
    const option = currentOptions.find((item) => item.id === optionId);
    if (!option || alreadyVoted || !currentUser) return;
    pendingOptionId = optionId;
    $("#confirm-title").textContent = option.label;
    $("#confirm-copy").textContent = "Your vote for " + option.label + " will be final for this poll. Ready to lock it in?";
    if (typeof confirmDialog.showModal === "function") confirmDialog.showModal();
    else if (window.confirm("Confirm your vote for " + option.label + "?")) submitVote();
  }

  async function submitVote() {
    if (submitting || !currentPoll || !pendingOptionId || !currentUser) return;
    submitting = true;
    confirmButton.disabled = true;
    confirmButton.innerHTML = "SUBMITTING…";

    const { error } = await client.rpc("submit_vote", {
      p_poll_id: currentPoll.id,
      p_option_id: pendingOptionId
    });

    submitting = false;
    confirmButton.disabled = false;
    confirmButton.innerHTML = 'CONFIRM VOTE <span>↗</span>';

    if (error) {
      if (String(error.code) === "23505" || String(error.message || "").toLowerCase().includes("already voted")) {
        alreadyVoted = true;
        pendingOptionId = "";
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
    if (confirmDialog.open) confirmDialog.close();
    renderCandidates(currentOptions);
    showNotice("Your vote has been recorded. The public scoreboard is updating now.");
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
      resultsContent.innerHTML = '<div class="results-total"><span>TOTAL VOTES</span><strong>0</strong></div><p class="results-empty">No votes yet. Be the first to make a mark.</p>';
      return;
    }

    const resultRows = rows.map((row, index) => {
      const count = Number(row.vote_count || 0);
      const percent = Math.round((count / total) * 100);
      return '<div class="score-row"><div class="score-row-heading"><span><i class="score-index">0' + (index + 1) + '</i>' + escapeHtml(row.option_label || "Option") + '</span><strong>' + percent + '%</strong></div>' +
        '<div class="score-track"><div class="score-fill" style="width:' + Math.max(0, Math.min(100, percent)) + '%"></div></div>' +
        '<div class="score-subline"><span>' + count.toLocaleString("en-IN") + ' VOTES</span><span>' + percent + ' PERCENT</span></div></div>';
    }).join("");

    resultsContent.innerHTML = '<div class="results-total"><span>TOTAL VOTES RECORDED</span><strong>' + total.toLocaleString("en-IN") + '</strong></div>' + resultRows + '<p class="results-refresh">PUBLIC RESULTS · AUTO-REFRESH EVERY 20 SECONDS</p>';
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
