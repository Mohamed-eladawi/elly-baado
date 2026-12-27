// Sign up, sign in, sign out, and what an account keeps. Supabase stores the
// passwords and sessions; this page never sees a stored password.
window.SQ = window.SQ || {};

SQ.connectAccounts = async function () {
  const { url, publishableKey } = SQ.ACCOUNTS;
  if (!url || !publishableKey) return null;
  SQ.accountsState = "loading";
  await new Promise((resolve, reject) => {
    const script = SQ.el("script", {
      src: "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/dist/umd/supabase.js",
      integrity: "sha384-8iyj9fdzaHyaEbnrpV+/XO7DfQDpyCLUCXjvf8ZUSCdo2V6Tl2aFEkgp+PKsaN+p",
      crossOrigin: "anonymous", onload: resolve, onerror: reject,
    });
    document.head.append(script);
  }).catch((error) => { SQ.accountsState = "failed"; throw error; });
  return window.supabase.createClient(url, publishableKey);
};

// What to say while there is no connection to the accounts.
SQ.accountsNote = (t) => ({ loading: t.account.wait, failed: t.account.errors.network })[SQ.accountsState] || t.account.notReady;

SQ.accountError = function (error) {
  const code = error?.code;
  if (code === "invalid_credentials") return "credentials";
  if (code === "email_not_confirmed") return "unconfirmed";
  if (code === "old_password") return "old";
  if (code === "same_password") return "same";
  if (code === "weak_password") return "weak";
  if (error?.status === 429) return "many";
  if (error?.name === "AuthRetryableFetchError" || error instanceof TypeError) return "network";
  return "other";
};
SQ.isUsername = (name) => /^[\p{L}\p{N}._]{3,20}$/u.test(name);

SQ.avatar = (name) => SQ.el("span", { class: "avatar", ariaHidden: "true" }, [...name][0].toUpperCase());

// Emails used on this device, newest first, so nobody types theirs twice.
SQ.knownEmails = function () {
  try { const list = JSON.parse(SQ.store.get("emails")); return Array.isArray(list) ? list.filter((x) => typeof x === "string") : []; } catch { return []; }
};
SQ.rememberEmail = function (email, keep) {
  const others = SQ.knownEmails().filter((x) => x !== email);
  SQ.store.set("emails", JSON.stringify(keep ? [email, ...others].slice(0, 5) : others));
};

SQ.createAccountView = function ({ button, dialog, text, getSettings, useSettings, onUser, onReady }) {
  const el = SQ.el;
  let client = null, user = null, mode = "signIn", message = null, busy = false, keep = SQ.store.get("keep-email") !== "no";
  const menu = el("div", { id: "account-menu", hidden: true });
  button.after(menu);

  const say = (key, bad = false) => { message = key && { key, bad }; };

  // Runs one request at a time. Supabase reports failures in { error }.
  async function send(request, done) {
    if (busy) return;
    busy = true; say(null); render();
    let outcome;
    try { outcome = await request(); } catch (error) { outcome = { error }; }
    busy = false;
    if (outcome?.error) say(SQ.accountError(outcome.error), true); else done?.(outcome?.data);
    render();
  }

  // The first box that still needs typing.
  const focusField = () => ([...dialog.querySelectorAll(".field input")].find((input) => !input.value) || dialog.querySelector(".field input"))?.focus();
  function go(next) { mode = next; say(null); render(); focusField(); }

  // The link in the email comes back to the place someone was joining.
  const returnTo = () => { const at = new URLSearchParams(location.search).get("join"); return location.href.split(/[?#]/)[0] + (/^[A-Z0-9]{4,6}$/i.test(at || "") ? `?join=${at}` : ""); };
  const submit = {
    signIn: (f) => send(() => client.auth.signInWithPassword({ email: f.email, password: f.password }), () => { SQ.rememberEmail(f.email, keep); dialog.close(); }),
    signUp(f) {
      if (!SQ.isUsername(f.username)) { say("username", true); render(); return; }
      send(() => client.auth.signUp({ email: f.email, password: f.password, options: { data: { username: f.username }, emailRedirectTo: returnTo() } }),
        (data) => { if (!data.session) { mode = "signIn"; say("checkEmail"); } });
    },
    // The answer is the same whether or not the email has an account.
    forgot: (f) => send(() => client.auth.resetPasswordForEmail(f.email, { redirectTo: returnTo() }), () => { mode = "signIn"; say("resetSent"); }),
    newPassword: (f) => send(() => client.auth.updateUser({ password: f.password }), () => { mode = "signIn"; dialog.close(); }),
  };

  function field(t, name, type, autocomplete, extra = {}, hint) {
    const input = el("input", { name, type, required: true, ...extra });
    input.setAttribute("autocomplete", autocomplete);
    if (type !== "text") input.dir = "ltr";
    if (name === "email") {
      const known = SQ.knownEmails();
      if (mode !== "signUp") input.value = known[0] || "";
      input.setAttribute("list", "known-emails");
    }
    return el("label", { class: "field" }, el("span", {}, t[name === "password" && mode === "newPassword" ? "newPassword" : name]), input,
      name === "email" ? el("datalist", { id: "known-emails" }, ...SQ.knownEmails().map((value) => el("option", { value }))) : null, hint ? el("small", {}, hint) : null);
  }

  function keepBox(t) {
    const box = el("input", { type: "checkbox", checked: keep });
    box.addEventListener("change", () => { keep = box.checked; SQ.store.set("keep-email", keep ? "yes" : "no"); });
    return el("label", { class: "keep" }, box, el("span", {}, t.keepEmail));
  }

  function form(t) {
    const email = () => field(t, "email", "email", mode === "signUp" ? "email" : "username", { maxLength: 254 });
    const oldPassword = () => field(t, "password", "password", "current-password");
    const newPassword = () => field(t, "password", "password", "new-password", { minLength: 10, maxLength: 72 }, t.passwordHint);
    const fields = {
      signIn: () => [email(), oldPassword(), keepBox(t)],
      signUp: () => [field(t, "username", "text", "nickname", { minLength: 3, maxLength: 20 }, t.usernameHint), email(), newPassword()],
      forgot: () => [email()],
      newPassword: () => [newPassword()],
    }[mode]();
    const label = { signIn: t.signIn, signUp: t.signUp, forgot: t.sendReset, newPassword: t.savePassword }[mode];
    const node = el("form", {}, ...fields, el("button", { class: "primary", type: "submit", disabled: busy }, busy ? t.wait : label));
    node.addEventListener("submit", (event) => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(node));
      submit[mode]({ ...values, email: values.email?.trim(), username: values.username?.trim() });
    });
    return node;
  }

  const link = (label, action) => el("button", { type: "button", class: "quiet", onclick: action }, label);

  function guest(t) {
    if (!client) return [el("p", {}, SQ.accountsNote(text()))];
    return [
      el("p", { class: "hint" }, t.why),
      form(t),
      el("div", { class: "actions" },
        ...(mode === "signIn" ? [link(t.signUp, () => go("signUp")), link(t.forgot, () => go("forgot"))] : [link(t.back, () => go("signIn"))])),
    ];
  }

  // Settings of the simulation, kept with the account to use on another device.
  function savedSettings(t) {
    return [
      el("p", {}, t.settingsNote),
      el("div", { class: "actions" },
        el("button", { type: "button", disabled: busy, onclick: () => send(
          () => client.from("saved_settings").upsert({ user_id: user.id, settings: getSettings(), updated_at: new Date().toISOString() }), () => say("settingsSaved")) }, t.saveSettings),
        el("button", { type: "button", disabled: busy, onclick: () => send(
          () => client.from("saved_settings").select("settings").maybeSingle(),
          (data) => { if (data) { useSettings(data.settings); say("settingsLoaded"); } else say("noSettings"); }) }, t.loadSettings)),
    ];
  }

  // ---- The menu under the name ----
  function closeMenu() { menu.hidden = true; button.setAttribute("aria-expanded", "false"); }
  function renderMenu(page) {
    const t = page.account, name = user.user_metadata?.username || user.email;
    const item = (icon, label, href) => el("a", { href }, SQ.icon(icon), label);
    const action = (icon, label, onclick) => el("button", { type: "button", onclick }, SQ.icon(icon), label);
    menu.replaceChildren(...[
      el("div", { class: "menu-who" }, SQ.avatar(name), el("p", { class: "who" }, el("b", {}, el("bdi", {}, name)), el("bdi", {}, user.email))),
      item("user", page.profilePage.title, "profile.html"),
      item("phone", page.live.yourPlaces, "profile.html#places"),
      item("list", t.results, "profile.html#results"),
      item("flag", page.daily, "learn.html?play=daily#challenge"),
      getSettings && action("sliders", t.settingsTitle, () => { closeMenu(); mode = "settings"; say(null); open(); }),
      item("key", page.profilePage.security, "profile.html#security"),
      action("exit", t.signOut, () => { closeMenu(); send(() => client.auth.signOut({ scope: "local" })); }),
    ].filter(Boolean));
  }
  document.addEventListener("click", (event) => { if (!menu.hidden && !button.contains(event.target) && (!menu.contains(event.target) || event.target.closest("a"))) closeMenu(); });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !menu.hidden) { closeMenu(); button.focus(); } });
  menu.addEventListener("focusout", (event) => { if (event.relatedTarget && !menu.contains(event.relatedTarget) && event.relatedTarget !== button) closeMenu(); });

  function render() {
    const page = text(), t = page.account;
    const label = user ? user.user_metadata?.username || t.title : t.signIn;
    button.lastElementChild.textContent = label;
    button.lastElementChild.dir = "auto";   // a long English name is cut at its end, not its start
    button.setAttribute("aria-label", label);
    if (user) { button.dataset.letter = [...label][0].toUpperCase(); button.setAttribute("aria-expanded", String(!menu.hidden)); renderMenu(page); }
    else { delete button.dataset.letter; closeMenu(); button.removeAttribute("aria-expanded"); }
    if (!dialog.open) return;
    // Rebuilding the form must not lose what was typed.
    const typed = Object.fromEntries([...dialog.querySelectorAll(".field input")].map((i) => [i.name, i.value]));
    const signedIn = user && mode !== "newPassword";
    const title = signedIn ? t.settingsTitle : { signUp: t.signUp, newPassword: t.newPassword }[mode] || t.signIn;
    dialog.replaceChildren(
      el("div", { class: "dialog-head" }, el("h2", { id: "account-title" }, title),
        el("button", { type: "button", class: "quiet", onclick: () => dialog.close() }, t.close)),
      message ? el("p", { class: message.bad ? "message bad" : "message", role: message.bad ? "alert" : "status" }, message.bad ? t.errors[message.key] : t[message.key]) : "",
      ...(signedIn ? savedSettings(t) : guest(t)).filter(Boolean));
    for (const input of dialog.querySelectorAll(".field input")) if (typed[input.name]) input.value = typed[input.name];
  }

  function userChanged(event, session) {
    const next = session?.user ?? null;
    const changed = next?.id !== user?.id;
    user = next;
    if (event === "PASSWORD_RECOVERY") { mode = "newPassword"; open(); return; }
    if (changed) {
      dialog.querySelectorAll(".field input").forEach((input) => { input.value = ""; });
      mode = "signIn";
      if (user && keep) SQ.rememberEmail(user.email, true);
    }
    render();
    if (changed) onUser?.(user);
    onReady?.();
  }

  function open() { if (!dialog.open) dialog.showModal(); render(); focusField(); }

  button.addEventListener("click", () => {
    if (!user) { say(null); open(); return; }
    menu.hidden = !menu.hidden;
    render();
  });
  dialog.addEventListener("close", () => {
    if (dialog.open) return;   // the event comes late, and it may be open again
    dialog.replaceChildren(); if (mode !== "newPassword") mode = "signIn";
  });

  return {
    render,
    open(next = "signIn") { mode = next; say(null); open(); },
    use(newClient) { client = newClient; client?.auth.onAuthStateChange(userChanged); render(); },
    // Returns true or false once saved, or null when no one is signed in.
    async saveResult({ scenario, seed, score, smart }) {
      if (!user) return null;
      try {
        const { error } = await client.from("challenge_results").insert({ scenario, seed, score, smart_score: smart });
        return !error;
      } catch { return false; }
    },
  };
};
