(() => {
  "use strict";

  const config = window.ABSOLUTE_POLLING_CONFIG;
  const $ = (selector) => document.querySelector(selector);
  const errorBox = $("#error");

  if (!config || !window.supabase) {
    if (errorBox) {
      errorBox.textContent = "The poll could not connect. Refresh the page and try again.";
      errorBox.hidden = false;
    }
    return;
  }

  const client = window.supabase.createClient(config.supabaseUrl, config.supabasePublishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  const POLL_TITLE = "Who do you vote for?";
  const EXPECTED_OPTIONS = ["Washington", "Ezhuthachan"];
  const pollCount = $("#poll-count");
  const candidateGrid = $("#candidate-grid");
  const resultsContent = $("#results-content");
  const leaderTicker = $("#leader-ticker");
  const accountArea = $("#account-area");
  const notice = $("#notice");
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
  let alreadyVoted = false;
  let pollClosed = false;
  let pendingOptionId = "";
  let submitting = false;
  let resultsTimer = null;
  let resultsInFlight = false;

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

  function clearMessages() {
    notice.hidden = true;
    errorBox.hidden = true;
  }

  function friendlyError(error, action) {
    const message = String(error && (error.message || error.details || error.hint) || "").toLowerCase();
    const code = String(error && error.code || "");
    if (code === "23505" || message.includes("already voted") || message.includes("duplicate")) {
      return "This account has already voted. Your previous vote is still recorded.";
    }
    if (message.includes("closed") || message.includes("not open")) {
      return "This poll is closed and is no longer accepting votes.";
    }
    if (message.includes("jwt") || message.includes("token") || message.includes("session")) {
      return "Your sign-in session may have expired. Sign in again to continue.";
    }
    if (action === "results") return "Public results are temporarily unavailable. Please try again shortly.";
    if (action === "load") return "We couldn't load the poll. Check your connection and refresh the page.";
    if (action === "auth") return "We couldn't verify your sign-in. Please sign in again.";
    return "Your vote could not be submitted. Please check your connection and try again.";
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

  function makeNextPath(option) {
    const params = new URLSearchParams();
    if (currentPoll && currentPoll.slug) params.set("poll", currentPoll.slug);
    if (option && option.id) {
      params.set("choice", option.id);
      params.set("choice_label", option.label);
    }
    return "/" + (params.toString() ? "?" + params.toString() : "");
  }

  function startParticipation() {
    clearMessages();
    if (pollClosed) {
      showNotice("Voting is closed. You can still view the final public results.");
      scrollTo("#results-section");
      return;
    }
    if (!currentUser) {
      location.href = loginUrl(makeNextPath(null));
      return;
    }
    scrollTo("#vote-section");
    showNotice("You're signed in. Choose a candidate card to review and confirm your vote.");
  }

  function candidateArt(label) {
    const normalized = String(label || "").trim().toLowerCase();
    if (normalized === "washington") return ART.washington;
    if (normalized === "ezhuthachan") return ART.ezhuthachan;
    return null;
  }

  function renderCandidates(options) {
    currentOptions = options;
    if (!options.length) {
      candidateGrid.innerHTML = '<div class="empty-card">The two poll choices could not be found. Please contact the site owner.</div>';
      return;
    }

    candidateGrid.innerHTML = options.map((option, index) => {
      const label = String(option.label || "Option " + (index + 1));
      const art = candidateArt(label);
      const imageMarkup = art
        ? '<img src="' + art.src + '" alt="Portrait representing ' + escapeHtml(label) + '" class="' + art.className + '" loading="lazy" decoding="async"><span class="image-credit">' + escapeHtml(art.credit) + '</span>'
        : '<div class="candidate-placeholder" aria-hidden="true"><span>THE<br>PEOPLE\\'S<br>PICK?</span><b>✳</b></div>';
      const disabled = alreadyVoted || pollClosed;
      const stateLabel = alreadyVoted ? "ALREADY VOTED" : pollClosed ? "POLL CLOSED" : "CHOOSE THIS LEGEND ↗";
      return '<button class="candidate-card" type="button" data-option-id="' + escapeHtml(option.id) + '" ' + (disabled ? "disabled" : "") + '>' +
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

  function isPollClosed(poll) {
    const now = Date.now();
    const notStarted = poll.starts_at && now < new Date(poll.starts_at).getTime();
    const ended = poll.ends_at && now >= new Date(poll.ends_at).getTime();
    return poll.status !== "published" || Boolean(notStarted) || Boolean(ended);
  }

  async function loadPoll(pendingChoiceId) {
    clearMessages();
    candidateGrid.innerHTML = '<div class="loading-card"><span class="spinner"></span> Getting the candidates ready…</div>';

    const { data: poll, error: pollError } = await client.from("polls")
      .select("id,slug,title,description,status,starts_at,ends_at")
      .eq("title", POLL_TITLE)
      .in("status", ["published", "closed"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (pollError) {
      candidateGrid.innerHTML = '<div class="empty-card">This poll could not be loaded. Please try again.</div>';
      showError(friendlyError(pollError, "load"));
      return;
    }
    if (!poll) {
      pollCount.textContent = "POLL UNAVAILABLE";
      candidateGrid.innerHTML = '<div class="empty-card">The poll is not currently published. Please check back later.</div>';
      resultsContent.innerHTML = '<p class="results-empty">No public poll is available yet.</p>';
      updateTicker([], 0);
      return;
    }

    currentPoll = poll;
    pollClosed = isPollClosed(poll);
    syncUrl(poll, false);
    $("#poll-question").textContent = poll.title || POLL_TITLE;
    if (poll.description) $("#poll-question").title = poll.description;
    pollCount.textContent = pollClosed ? "FINAL POLL" : "01 ACTIVE POLL";

    const votedRequest = currentUser
      ? client.rpc("has_user_voted", { p_poll_id: poll.id })
      : Promise.resolve({ data: false, error: null });

    const [optionsResult, votedResult] = await Promise.all([
      client.from("poll_options")
        .select("id,label,display_order")
        .eq("poll_id", poll.id)
        .in("label", EXPECTED_OPTIONS)
        .order("display_order", { ascending: true }),
      votedRequest
    ]);

    if (optionsResult.error || votedResult.error) {
      candidateGrid.innerHTML = '<div class="empty-card">The poll choices could not be loaded. Please refresh and try again.</div>';
      showError(friendlyError(optionsResult.error || votedResult.error, "load"));
      return;
    }

    const options = optionsResult.data || [];
    const orderedOptions = EXPECTED_OPTIONS.map((label) => options.find((option) => option.label === label)).filter(Boolean);
    if (orderedOptions.length !== EXPECTED_OPTIONS.length) {
      candidateGrid.innerHTML = '<div class="empty-card">The poll must contain exactly the Washington and Ezhuthachan choices. Please contact the site owner.</div>';
      showError("The configured poll choices do not match the expected two options.");
      return;
    }

    alreadyVoted = Boolean(votedResult.data);
    renderCandidates(orderedOptions);

    if (pollClosed) showNotice("Voting is closed. The final public results remain available below.");
    else if (alreadyVoted) showNotice("Your account has already voted in this poll. Thanks for participating!");
    else if (!currentUser) showNotice("Viewing as a guest. Public results are open to everyone; sign in when you're ready to vote.");

    await loadResults(poll.id);

    if (pendingChoiceId && currentUser && !alreadyVoted && !pollClosed) {
      const intendedOption = currentOptions.find((option) => option.id === pendingChoiceId);
      if (intendedOption) requestVoteConfirmation(intendedOption.id);
      else showNotice("Your selected choice could not be restored. Please choose again.");
      syncUrl(poll, true);
    } else if (pendingChoiceId) {
      syncUrl(poll, true);
    }
  }

  function chooseCandidate(optionId) {
    if (!currentPoll) return;
    const option = currentOptions.find((item) => item.id === optionId);
    if (!option) return;

    if (pollClosed) {
      showNotice("This poll is closed and no longer accepts votes.");
      return;
    }
    if (alreadyVoted) {
      showNotice("Your account has already voted in this poll. The public scoreboard is below.");
      scrollTo("#results-section");
      return;
    }
    if (!currentUser) {
      location.href = loginUrl(makeNextPath(option));
      return;
    }
    requestVoteConfirmation(optionId);
  }

  function requestVoteConfirmation(optionId) {
    const option = currentOptions.find((item) => item.id === optionId);
    if (!option || alreadyVoted || pollClosed || !currentUser) return;
    pendingOptionId = optionId;
    $("#confirm-title").textContent = option.label;
    $("#confirm-copy").textContent = "Your vote for " + option.label + " will be final for this poll. Ready to lock it in?";
    if (typeof confirmDialog.showModal === "function") confirmDialog.showModal();
    else if (window.confirm("Confirm your vote for " + option.label + "?")) submitVote();
  }

  async function submitVote() {
    if (submitting || !currentPoll || !pendingOptionId || !currentUser || pollClosed || alreadyVoted) return;
    submitting = true;
    confirmButton.disabled = true;
    confirmButton.innerHTML = "SUBMITTING…";

    try {
      const { data: sessionData, error: sessionError } = await client.auth.getSession();
      if (sessionError || !sessionData.session) {
        showError(friendlyError(sessionError || { message: "session expired" }, "auth"));
        if (confirmDialog.open) confirmDialog.close();
        return;
      }

      const { error } = await client.rpc("submit_vote", {
        p_poll_id: currentPoll.id,
        p_option_id: pendingOptionId
      });

      if (error) {
        showError(friendlyError(error, "vote"));
        if (String(error.message || "").toLowerCase().includes("already")) {
          alreadyVoted = true;
          renderCandidates(currentOptions);
        }
        return;
      }

      alreadyVoted = true;
      pendingOptionId = "";
      if (confirmDialog.open) confirmDialog.close();
      renderCandidates(currentOptions);
      showNotice("Your vote has been recorded. Supabase confirmed the submission.");
      await loadResults(currentPoll.id);
      scrollTo("#results-section");
    } catch (_error) {
      showError("We couldn't submit your vote because of a connection problem. Please try again.");
    } finally {
      submitting = false;
      confirmButton.disabled = false;
      confirmButton.innerHTML = 'CONFIRM VOTE <span>↗</span>';
    }
  }

  function updateTicker(rows, total) {
    let message = "THE POLL IS OPEN — BE THE FIRST TO VOTE";
    if (pollClosed) message = "VOTING IS CLOSED — FINAL RESULTS";
    if (total > 0 && rows.length) {
      const maxVotes = Math.max(...rows.map((row) => Number(row.vote_count || 0)));
      const leaders = rows.filter((row) => Number(row.vote_count || 0) === maxVotes);
      message = leaders.length > 1 ? "IT'S A TIE — THE INTERNET IS STILL DECIDING" : "NOW LEADING: " + String(leaders[0].option_label || "THE CONTENDER").toUpperCase();
      if (pollClosed) message += " · FINAL RESULTS";
    }
    const item = '<span>' + escapeHtml(message) + '</span><span class="ticker-star">✳</span>';
    leaderTicker.innerHTML = item.repeat(4);
    leaderTicker.setAttribute("aria-label", message);
  }

  function renderResults(rows) {
    const total = rows.length ? Number(rows[0].total_votes || 0) : 0;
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
    if (!pollId || resultsInFlight) return;
    resultsInFlight = true;
    try {
      const { data, error } = await client.rpc("get_poll_results", { p_poll_id: pollId });
      if (error) {
        resultsContent.innerHTML = '<p class="results-empty">' + escapeHtml(friendlyError(error, "results")) + '</p>';
        updateTicker([], 0);
        return;
      }
      renderResults(Array.isArray(data) ? data : []);
    } catch (_error) {
      resultsContent.innerHTML = '<p class="results-empty">Public results are temporarily unavailable. Please try again shortly.</p>';
    } finally {
      resultsInFlight = false;
    }
  }

  async function signOut() {
    const { error } = await client.auth.signOut();
    if (error) {
      showError("We couldn't sign you out. Please try again.");
      return;
    }
    currentUser = null;
    alreadyVoted = false;
    renderAccount();
    if (currentPoll) await loadPoll("");
    showNotice("You have signed out. Public results are still available.");
  }

  function startResultsRefresh() {
    if (resultsTimer) clearInterval(resultsTimer);
    resultsTimer = setInterval(() => {
      if (currentPoll && !document.hidden) loadResults(currentPoll.id);
    }, 20000);
  }

  async function initialise() {
    try {
      const { data, error } = await client.auth.getSession();
      if (error) showError(friendlyError(error, "auth"));
      currentUser = data && data.session ? data.session.user : null;
      renderAccount();
      const params = new URLSearchParams(location.search);
      await loadPoll(params.get("choice") || "");
      startResultsRefresh();
    } catch (_error) {
      showError("Something went wrong while loading the poll. Please refresh the page.");
    }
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

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && currentPoll) loadResults(currentPoll.id);
  });

  window.addEventListener("pagehide", () => {
    if (resultsTimer) clearInterval(resultsTimer);
    resultsTimer = null;
  });

  initialise();
})();