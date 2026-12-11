(() => {
  "use strict";

  const config = window.ABSOLUTE_POLLING_CONFIG;
  if (!config || !window.supabase) {
    showError("Sign-in could not start. Please refresh this page.");
    return;
  }

  const client = window.supabase.createClient(config.supabaseUrl, config.supabasePublishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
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
    if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/";
    return value;
  }

  function showIntendedChoice() {
    const nextUrl = new URL(safeNext(), location.origin);
    const choiceLabel = nextUrl.searchParams.get("choice_label");
    if (choiceLabel) {
      selectionBox.textContent = "Your pick: " + choiceLabel + ". Sign in to confirm your vote.";
      selectionBox.hidden = false;
    }
  }

  async function initialise() {
    showIntendedChoice();
    const { data, error } = await client.auth.getSession();
    if (error) showError("Your sign-in status could not be checked. Please refresh and try again.");
    if (data.session) {
      location.replace(safeNext());
      return;
    }
    button.disabled = false;
  }

  button.addEventListener("click", async () => {
    button.disabled = true;
    label.textContent = "CONNECTING TO GOOGLE…";
    errorBox.hidden = true;
    const redirectTo = new URL(safeNext(), location.origin).toString();
    const { error } = await client.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo, queryParams: { prompt: "select_account" } }
    });
    if (error) {
      showError("Google sign-in could not be started. Please try again. If the problem continues, check the Google provider configuration.");
      button.disabled = false;
      label.textContent = "CONTINUE WITH GOOGLE";
    }
  });

  initialise().catch((error) => showError(error.message || "Could not check your sign-in status."));
})();
