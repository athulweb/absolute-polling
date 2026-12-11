(() => {
  "use strict";

  const config = window.ABSOLUTE_POLLING_CONFIG;
  const button = document.getElementById("google-login");
  const label = document.getElementById("google-label");
  const errorBox = document.getElementById("login-error");
  const selectionBox = document.getElementById("login-selection");

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  function safeNext() {
    const value = new URLSearchParams(location.search).get("next") || "/";
    if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\") || value.startsWith("/\\")) return "/";
    try {
      const parsed = new URL(value, location.origin);
      if (parsed.origin !== location.origin) return "/";
      return parsed.pathname + parsed.search + parsed.hash;
    } catch (_error) {
      return "/";
    }
  }

  function showIntendedChoice() {
    const nextUrl = new URL(safeNext(), location.origin);
    const choiceLabel = nextUrl.searchParams.get("choice_label");
    if (choiceLabel === "Washington" || choiceLabel === "Ezhuthachan") {
      selectionBox.textContent = "Your pick: " + choiceLabel + ". Sign in to review and confirm your vote.";
      selectionBox.hidden = false;
    }
  }

  function showAuthErrorFromUrl() {
    const params = new URLSearchParams(location.search);
    const authError = params.get("error_description") || params.get("error");
    if (authError) {
      showError("Google sign-in was cancelled or could not be completed. You can try again whenever you're ready.");
      const clean = new URL(location.href);
      clean.searchParams.delete("error");
      clean.searchParams.delete("error_description");
      history.replaceState({}, "", clean.pathname + clean.search + clean.hash);
    }
  }

  async function initialise(client) {
    showIntendedChoice();
    showAuthErrorFromUrl();

    const { data, error } = await client.auth.getSession();
    if (error) {
      showError("We couldn't verify your sign-in session. Please try again.");
    }
    if (data && data.session) {
      location.replace(safeNext());
      return;
    }
    button.disabled = false;
  }

  if (!config || !window.supabase) {
    showError("Sign-in could not start. Please refresh this page and try again.");
    return;
  }

  const client = window.supabase.createClient(config.supabaseUrl, config.supabasePublishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  button.addEventListener("click", async () => {
    button.disabled = true;
    label.textContent = "CONNECTING TO GOOGLE…";
    errorBox.hidden = true;

    try {
      const redirectTo = new URL(safeNext(), location.origin).toString();
      const { error } = await client.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo, queryParams: { prompt: "select_account" } }
      });
      if (error) throw error;
    } catch (_error) {
      showError("Google sign-in couldn't be started. Please try again.");
      button.disabled = false;
      label.textContent = "CONTINUE WITH GOOGLE";
    }
  });

  initialise(client).catch(() => {
    showError("We couldn't check your sign-in status. Please refresh and try again.");
    button.disabled = false;
  });
})();