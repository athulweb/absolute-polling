(() => {
  "use strict";

  const button = document.getElementById("google-login");
  const label = document.getElementById("google-label");
  const errorBox = document.getElementById("login-error");
  const selectionBox = document.getElementById("login-selection");
  const config = window.ABSOLUTE_POLLING_CONFIG;

  function showError(message) {
    if (!errorBox) return;
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  function safeNext() {
    const value = new URLSearchParams(location.search).get("next") || "/";
    if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/";
    return value;
  }

  function showIntendedChoice() {
    const nextUrl = new URL(safeNext(), location.origin);
    const choiceLabel = nextUrl.searchParams.get("choice_label");
    if (choiceLabel && selectionBox) {
      selectionBox.textContent = "Your selected option: " + choiceLabel + ". You will review and confirm it after signing in.";
      selectionBox.hidden = false;
    }
  }

  if (!config || !window.supabase) {
    showError("Sign-in could not start. Please refresh this page and try again.");
    return;
  }

  const client = window.supabase.createClient(config.supabaseUrl, config.supabasePublishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  async function initialise() {
    showIntendedChoice();
    const { data, error } = await client.auth.getSession();
    if (error) {
      showError("Your sign-in status could not be checked. Please refresh and try again.");
      return;
    }
    if (data.session) {
      location.replace(safeNext());
      return;
    }
    if (button) button.disabled = false;
  }

  if (button) {
    button.addEventListener("click", async () => {
      button.disabled = true;
      if (label) label.textContent = "CONNECTING TO GOOGLE…";
      if (errorBox) errorBox.hidden = true;

      try {
        const redirectTo = new URL(safeNext(), location.origin).toString();
        const { error } = await client.auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo, queryParams: { prompt: "select_account" } }
        });
        if (error) {
          showError("Google sign-in could not be started. Please try again. If the problem continues, check the Google provider configuration.");
          button.disabled = false;
          if (label) label.textContent = "CONTINUE WITH GOOGLE";
        }
      } catch {
        showError("Google sign-in could not be started. Please check your connection and try again.");
        button.disabled = false;
        if (label) label.textContent = "CONTINUE WITH GOOGLE";
      }
    });
  }

  initialise().catch(() => showError("Could not check your sign-in status. Please refresh and try again."));
})();
