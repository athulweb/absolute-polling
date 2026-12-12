(() => {
  "use strict";

  const button = document.getElementById("google-login");
  const label = document.getElementById("google-label");
  const errorBox = document.getElementById("login-error");
  const selectionBox = document.getElementById("login-selection");
  const config = window.ABSOLUTE_POLLING_CONFIG;
  let language = localStorage.getItem("ap-language") === "ml" ? "ml" : "en";
  const tr = (en, ml) => language === "ml" ? ml : en;
  function applyLanguage() {
    document.documentElement.lang = language;
    document.querySelectorAll("[data-en][data-ml]").forEach((node) => {
      node.textContent = node.dataset[language];
    });
    const toggle = document.getElementById("language-toggle");
    if (toggle) toggle.textContent = language === "en" ? "മലയാളം" : "English";
  }
  applyLanguage();
  document.getElementById("language-toggle").addEventListener("click", () => {
    language = language === "en" ? "ml" : "en";
    localStorage.setItem("ap-language", language);
    applyLanguage();
    if (selectionBox && !selectionBox.hidden) showIntendedChoice();
    if (button && !button.disabled) label.textContent = tr("CONTINUE WITH GOOGLE", "GOOGLE ഉപയോഗിച്ച് തുടരുക");
  });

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
      selectionBox.textContent = language === "ml" ? "നിങ്ങൾ തിരഞ്ഞെടുത്തത്: " + choiceLabel + ". സൈൻ ഇൻ ചെയ്ത ശേഷം വോട്ട് പരിശോധിച്ച് സ്ഥിരീകരിക്കാം." : "Your selected option: " + choiceLabel + ". You will review and confirm it after signing in.";
      selectionBox.hidden = false;
    }
  }

  if (!config || !window.supabase) {
    showError(tr("Sign-in could not start. Please refresh this page and try again.", "സൈൻ ഇൻ ആരംഭിക്കാനായില്ല. പേജ് പുതുക്കി വീണ്ടും ശ്രമിക്കൂ."));
    return;
  }

  const client = window.supabase.createClient(config.supabaseUrl, config.supabasePublishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  async function initialise() {
    showIntendedChoice();
    const { data, error } = await client.auth.getSession();
    if (error) {
      showError(tr("Your sign-in status could not be checked. Please refresh and try again.", "സൈൻ ഇൻ നില പരിശോധിക്കാനായില്ല. പേജ് പുതുക്കി വീണ്ടും ശ്രമിക്കൂ."));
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
      if (label) label.textContent = tr("CONNECTING TO GOOGLE…", "GOOGLE-ലേക്ക് ബന്ധിപ്പിക്കുന്നു…");
      if (errorBox) errorBox.hidden = true;

      try {
        const redirectTo = new URL(safeNext(), location.origin).toString();
        const { error } = await client.auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo, queryParams: { prompt: "select_account" } }
        });
        if (error) {
          showError(tr("Google sign-in could not be started. Please try again. If the problem continues, check the Google provider configuration.", "Google സൈൻ ഇൻ ആരംഭിക്കാനായില്ല. വീണ്ടും ശ്രമിക്കൂ. പ്രശ്നം തുടരുകയാണെങ്കിൽ Google ക്രമീകരണം പരിശോധിക്കണം."));
          button.disabled = false;
          if (label) label.textContent = tr("CONTINUE WITH GOOGLE", "GOOGLE ഉപയോഗിച്ച് തുടരുക");
        }
      } catch {
        showError(tr("Google sign-in could not be started. Please check your connection and try again.", "Google സൈൻ ഇൻ ആരംഭിക്കാനായില്ല. ഇന്റർനെറ്റ് കണക്ഷൻ പരിശോധിച്ച് വീണ്ടും ശ്രമിക്കൂ."));
        button.disabled = false;
        if (label) label.textContent = "CONTINUE WITH GOOGLE";
      }
    });
  }

  initialise().catch(() => showError(tr("Could not check your sign-in status. Please refresh and try again.", "സൈൻ ഇൻ നില പരിശോധിക്കാനായില്ല. പേജ് പുതുക്കി വീണ്ടും ശ്രമിക്കൂ.")));
})();
