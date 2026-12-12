(() => {
  "use strict";

  const googleButton = document.getElementById("google-login");
  const googleLabel = document.getElementById("google-label");
  const emailForm = document.getElementById("email-auth-form");
  const emailSubmit = document.getElementById("email-submit");
  const emailInput = document.getElementById("email-input");
  const passwordInput = document.getElementById("password-input");
  const confirmInput = document.getElementById("confirm-password-input");
  const confirmWrap = document.getElementById("confirm-password-wrap");
  const forgotButton = document.getElementById("forgot-password");
  const errorBox = document.getElementById("login-error");
  const statusBox = document.getElementById("login-status");
  const selectionBox = document.getElementById("login-selection");
  const signInTab = document.getElementById("signin-tab");
  const signUpTab = document.getElementById("signup-tab");
  const config = window.ABSOLUTE_POLLING_CONFIG;
  let language = localStorage.getItem("ap-language") === "ml" ? "ml" : "en";
  let mode = "signin";
  let recoveryMode = false;
  let client = null;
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

  function showError(message) {
    if (!errorBox) return;
    errorBox.textContent = message;
    errorBox.hidden = false;
    if (statusBox) statusBox.hidden = true;
  }
  function showStatus(message) {
    if (!statusBox) return;
    statusBox.textContent = message;
    statusBox.hidden = false;
    if (errorBox) errorBox.hidden = true;
  }
  function clearMessages() {
    if (errorBox) errorBox.hidden = true;
    if (statusBox) statusBox.hidden = true;
  }
  function safeNext() {
    const value = new URLSearchParams(location.search).get("next") || "/";
    if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/";
    return value;
  }
  function redirectTarget() {
    return new URL(safeNext(), location.origin).toString();
  }
  function showIntendedChoice() {
    const nextUrl = new URL(safeNext(), location.origin);
    const choiceLabel = nextUrl.searchParams.get("choice_label");
    if (choiceLabel && selectionBox) {
      selectionBox.textContent = tr(
        "Your selected option: " + choiceLabel + ". You will review and confirm it after signing in.",
        "നിങ്ങൾ തിരഞ്ഞെടുത്തത്: " + choiceLabel + ". സൈൻ ഇൻ ചെയ്ത ശേഷം വോട്ട് പരിശോധിച്ച് സ്ഥിരീകരിക്കാം."
      );
      selectionBox.hidden = false;
    }
  }
  function setMode(nextMode) {
    mode = nextMode;
    recoveryMode = false;
    confirmWrap.hidden = mode !== "signup";
    confirmInput.required = mode === "signup";
    passwordInput.autocomplete = mode === "signup" ? "new-password" : "current-password";
    signInTab.classList.toggle("is-active", mode === "signin");
    signUpTab.classList.toggle("is-active", mode === "signup");
    signInTab.setAttribute("aria-selected", String(mode === "signin"));
    signUpTab.setAttribute("aria-selected", String(mode === "signup"));
    emailSubmit.textContent = tr(
      mode === "signup" ? "CREATE ACCOUNT" : "SIGN IN WITH EMAIL",
      mode === "signup" ? "അക്കൗണ്ട് സൃഷ്ടിക്കുക" : "ഇമെയിൽ ഉപയോഗിച്ച് സൈൻ ഇൻ"
    );
    forgotButton.hidden = mode !== "signin";
    passwordInput.setAttribute("aria-label", tr("Password", "പാസ്‌വേഡ്"));
    clearMessages();
  }
  function setRecoveryMode() {
    recoveryMode = true;
    mode = "recovery";
    confirmWrap.hidden = false;
    confirmInput.required = true;
    signInTab.hidden = true;
    signUpTab.hidden = true;
    forgotButton.hidden = true;
    emailInput.hidden = true;
    if (emailInput.previousElementSibling) emailInput.previousElementSibling.hidden = true;
    emailInput.disabled = true;
    passwordInput.autocomplete = "new-password";
    emailSubmit.textContent = tr("UPDATE PASSWORD", "പാസ്‌വേഡ് പുതുക്കുക");
    showStatus(tr("Choose a new password for your account.", "നിങ്ങളുടെ അക്കൗണ്ടിനായി പുതിയ പാസ്‌വേഡ് തിരഞ്ഞെടുക്കൂ."));
  }

  document.getElementById("language-toggle").addEventListener("click", () => {
    const wasRecovery = recoveryMode;
    language = language === "en" ? "ml" : "en";
    localStorage.setItem("ap-language", language);
    applyLanguage();
    if (wasRecovery) setRecoveryMode();
    else setMode(mode);
    if (selectionBox && !selectionBox.hidden) showIntendedChoice();
  });
  signInTab.addEventListener("click", () => setMode("signin"));
  signUpTab.addEventListener("click", () => setMode("signup"));

  if (!window.supabase || !config) {
    showError(tr("Sign-in could not start. Please refresh this page and try again.", "സൈൻ ഇൻ ആരംഭിക്കാനായില്ല. പേജ് പുതുക്കി വീണ്ടും ശ്രമിക്കൂ."));
    return;
  }
  client = window.supabase.createClient(config.supabaseUrl, config.supabasePublishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  client.auth.onAuthStateChange((event) => {
    if (event === "PASSWORD_RECOVERY") setRecoveryMode();
  });

  async function handleEmailSubmit(event) {
    event.preventDefault();
    clearMessages();
    const email = emailInput.value.trim();
    const password = passwordInput.value;
    if (password.length < 8) {
      showError(tr("Use a password with at least 8 characters.", "കുറഞ്ഞത് 8 അക്ഷരങ്ങളുള്ള പാസ്‌വേഡ് നൽകൂ."));
      return;
    }
    if ((mode === "signup" || recoveryMode) && password !== confirmInput.value) {
      showError(tr("The passwords do not match.", "രണ്ട് പാസ്‌വേഡുകളും ഒരുപോലെയല്ല."));
      return;
    }
    emailSubmit.disabled = true;
    googleButton.disabled = true;
    emailSubmit.textContent = tr("PLEASE WAIT…", "ദയവായി കാത്തിരിക്കൂ…");
    try {
      if (recoveryMode) {
        const { error } = await client.auth.updateUser({ password });
        if (error) throw error;
        showStatus(tr("Your password has been updated. You can now continue.", "പാസ്‌വേഡ് പുതുക്കി. ഇനി തുടരാം."));
        setTimeout(() => location.replace(safeNext()), 1200);
        return;
      }
      if (mode === "signup") {
        const { data, error } = await client.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: redirectTarget() }
        });
        if (error) throw error;
        if (data.session) {
          location.replace(safeNext());
          return;
        }
        setMode("signin");
        showStatus(tr(
          "Account created. Check your inbox and confirm your email before signing in.",
          "അക്കൗണ്ട് സൃഷ്ടിച്ചു. സൈൻ ഇൻ ചെയ്യുന്നതിന് മുമ്പ് ഇൻബോക്സിൽ ലഭിച്ച ഇമെയിൽ സ്ഥിരീകരിക്കൂ."
        ));
      } else {
        const { data, error } = await client.auth.signInWithPassword({ email, password });
        if (error) throw error;
        if (data.session) location.replace(safeNext());
      }
    } catch (error) {
      const message = String(error?.message || "");
      if (/invalid login credentials/i.test(message)) {
        showError(tr("Email or password is incorrect. Check your details or create an account.", "ഇമെയിൽ അല്ലെങ്കിൽ പാസ്‌വേഡ് തെറ്റാണ്. വിവരങ്ങൾ പരിശോധിക്കുകയോ അക്കൗണ്ട് സൃഷ്ടിക്കുകയോ ചെയ്യൂ."));
      } else if (/email not confirmed/i.test(message)) {
        showError(tr("Please confirm your email using the link we sent you, then sign in.", "ഞങ്ങൾ അയച്ച ലിങ്ക് ഉപയോഗിച്ച് ഇമെയിൽ സ്ഥിരീകരിച്ച ശേഷം സൈൻ ഇൻ ചെയ്യൂ."));
      } else if (/password should be at least/i.test(message)) {
        showError(tr("Your password must contain at least 8 characters.", "പാസ്‌വേഡിൽ കുറഞ്ഞത് 8 അക്ഷരങ്ങൾ വേണം."));
      } else if (/already registered|user already exists/i.test(message)) {
        showError(tr("This email may already have an account. Try signing in or continue with Google.", "ഈ ഇമെയിലിൽ അക്കൗണ്ട് നിലവിലുണ്ടാകാം. സൈൻ ഇൻ ചെയ്യുകയോ Google ഉപയോഗിക്കുകയോ ചെയ്യൂ."));
      } else {
        showError(tr("Authentication failed. Please check your details and try again.", "പ്രവർത്തനം വിജയിച്ചില്ല. വിവരങ്ങൾ പരിശോധിച്ച് വീണ്ടും ശ്രമിക്കൂ."));
      }
    } finally {
      emailSubmit.disabled = false;
      googleButton.disabled = false;
      if (recoveryMode) {
        emailSubmit.textContent = tr("UPDATE PASSWORD", "പാസ്‌വേഡ് പുതുക്കുക");
      } else {
        emailSubmit.textContent = tr(
          mode === "signup" ? "CREATE ACCOUNT" : "SIGN IN WITH EMAIL",
          mode === "signup" ? "അക്കൗണ്ട് സൃഷ്ടിക്കുക" : "ഇമെയിൽ ഉപയോഗിച്ച് സൈൻ ഇൻ"
        );
      }
    }
  }
  emailForm.addEventListener("submit", handleEmailSubmit);

  forgotButton.addEventListener("click", async () => {
    clearMessages();
    const email = emailInput.value.trim();
    if (!email) {
      showError(tr("Enter your email address first, then choose Forgot password.", "ആദ്യം ഇമെയിൽ വിലാസം നൽകൂ, ശേഷം പാസ്‌വേഡ് മറന്നോ എന്നത് തിരഞ്ഞെടുക്കൂ."));
      emailInput.focus();
      return;
    }
    forgotButton.disabled = true;
    try {
      const redirectTo = new URL("/login.html?next=" + encodeURIComponent(safeNext()), location.origin).toString();
      const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
      if (error) throw error;
      showStatus(tr("If an account exists for this email, a password reset link has been sent.", "ഈ ഇമെയിലിൽ അക്കൗണ്ട് ഉണ്ടെങ്കിൽ പാസ്‌വേഡ് പുതുക്കാനുള്ള ലിങ്ക് അയച്ചിട്ടുണ്ട്."));
    } catch {
      showError(tr("Could not send the reset email. Please try again later.", "റീസെറ്റ് ഇമെയിൽ അയയ്ക്കാനായില്ല. കുറച്ച് കഴിഞ്ഞ് വീണ്ടും ശ്രമിക്കൂ."));
    } finally {
      forgotButton.disabled = false;
    }
  });

  googleButton.addEventListener("click", async () => {
    clearMessages();
    googleButton.disabled = true;
    googleLabel.textContent = tr("CONNECTING TO GOOGLE…", "GOOGLE-ലേക്ക് ബന്ധിപ്പിക്കുന്നു…");
    try {
      const { error } = await client.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: redirectTarget(), queryParams: { prompt: "select_account" } }
      });
      if (error) throw error;
    } catch {
      showError(tr("Google sign-in could not be started. Please try again.", "Google സൈൻ ഇൻ ആരംഭിക്കാനായില്ല. വീണ്ടും ശ്രമിക്കൂ."));
      googleButton.disabled = false;
      googleLabel.textContent = tr("CONTINUE WITH GOOGLE", "GOOGLE ഉപയോഗിച്ച് തുടരുക");
    }
  });

  async function initialise() {
    showIntendedChoice();
    const { data, error } = await client.auth.getSession();
    if (error) {
      showError(tr("Your sign-in status could not be checked. Please refresh and try again.", "സൈൻ ഇൻ നില പരിശോധിക്കാനായില്ല. പേജ് പുതുക്കി വീണ്ടും ശ്രമിക്കൂ."));
      return;
    }
    if (new URLSearchParams(location.hash.slice(1)).get("type") === "recovery") {
      setRecoveryMode();
      return;
    }
    if (data.session) {
      location.replace(safeNext());
      return;
    }
    googleButton.disabled = false;
    emailSubmit.disabled = false;
  }
  setMode("signin");
  initialise().catch(() => showError(tr("Could not check your sign-in status. Please refresh and try again.", "സൈൻ ഇൻ നില പരിശോധിക്കാനായില്ല. പേജ് പുതുക്കി വീണ്ടും ശ്രമിക്കൂ.")));
})();