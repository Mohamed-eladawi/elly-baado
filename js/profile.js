// The profile page: who you are, your places, your challenge scores and the
// settings that protect the account.
(function () {
  const el = SQ.el, $ = (id) => document.getElementById(id), root = $("profile");
  let t, P, client = null, user = null, ready = false, places = null, results = null;
  let busy = false, said = null, removing = false, jumped = false;

  const shell = SQ.createShell({ onLanguage: () => { t = shell.apply(); P = t.profilePage; account.render(); draw(); } });
  t = shell.apply(); P = t.profilePage;
  const account = SQ.createAccountView({
    button: $("account-button"), dialog: $("account"), text: () => t,
    onUser(next) { user = next; places = results = said = null; removing = false; draw(); if (user) setTimeout(load); },
    onReady() { ready = true; draw(); },
  });

  async function load() {
    const mine = user.id;
    const [a, b] = await Promise.allSettled([client.rpc("my_places"),
      client.from("challenge_results").select("scenario, seed, score, smart_score, created_at").order("created_at", { ascending: false }).limit(200)]);
    if (user?.id !== mine) return;
    places = a.value?.data ?? "failed"; results = b.value?.data ?? "failed";
    draw();
    if (!jumped && location.hash) $(location.hash.slice(1))?.scrollIntoView();
    jumped = true;
  }

  // One request at a time. The answer is shown next to the form it belongs to.
  async function send(where, request, done) {
    if (busy) return;
    busy = true; said = null; draw();
    let outcome;
    try { outcome = await request(); } catch (error) { outcome = { error }; }
    busy = false;
    said = outcome?.error ? { where, bad: true, words: t.account.errors[SQ.accountError(outcome.error)] } : { where, words: done?.(outcome?.data) };
    draw();
  }
  const answer = (where) => (said?.where === where && said.words ? el("p", { class: said.bad ? "message bad" : "message", role: said.bad ? "alert" : "status" }, said.words) : null);

  function form(where, label, fields, submit) {
    const node = el("form", {}, ...fields, el("button", { type: "submit", disabled: busy }, label), answer(where));
    node.addEventListener("submit", (event) => { event.preventDefault(); submit(Object.fromEntries(new FormData(node))); });
    return node;
  }
  function field(label, name, type, complete, extra = {}, hint) {
    const input = el("input", { type, name, required: true, ...extra });
    input.setAttribute("autocomplete", complete);
    if (type === "password") input.dir = "ltr";
    return el("label", { class: "field" }, el("span", {}, label), input, hint ? el("small", {}, hint) : null);
  }

  function guest() {
    if (!client || !ready) return [el("h1", {}, P.title), el("p", {}, SQ.accountsNote(t))];
    return [el("h1", {}, P.title), el("p", {}, P.signInFirst), el("div", { class: "actions" },
      el("button", { type: "button", class: "primary", onclick: () => account.open() }, t.account.signIn),
      el("button", { type: "button", onclick: () => account.open("signUp") }, t.account.signUp))];
  }

  const failed = () => el("p", { class: "message bad" }, t.account.errors.network);
  function placesPart() {
    if (!places) return el("p", {}, t.account.wait);
    if (places === "failed") return failed();
    return el("div", {}, places.length ? el("ul", { class: "places" }, ...places.map((p) => el("li", {},
      el("a", { href: `index.html?desk=${p.code}` }, el("b", {}, p.name), el("span", {}, t.live.waitingN(p.waiting)))))) : el("p", {}, P.noPlaces),
    el("p", {}, el("a", { class: "button", href: "index.html" }, t.live.newPlace)));
  }
  function resultsPart() {
    if (!results) return el("p", {}, t.account.wait);
    if (results === "failed") return failed();
    const today = results.filter((r) => r.seed === SQ.dailySeed()), best = Math.min(...today.map((r) => r.score));
    const day = (when) => new Date(when).toLocaleDateString(t.dir === "rtl" ? "ar-EG-u-nu-latn" : "en-GB", { day: "numeric", month: "short" });
    return el("div", {}, el("p", {}, today.length ? P.todayBest(best) : P.todayNone),
      el("p", {}, el("a", { class: "button", href: "learn.html?play=daily#challenge" }, today.length ? P.playAgain : t.daily)),
      results.length ? el("div", { class: "table-scroll" }, el("table", {},
        el("thead", {}, el("tr", {}, ...P.cols.map((c) => el("th", {}, c)))),
        el("tbody", {}, ...results.slice(0, 10).map((r) => el("tr", {}, el("td", {}, day(r.created_at)), el("td", {}, t.scenario[r.scenario]), el("td", {}, el("b", {}, String(r.score))), el("td", {}, String(r.smart_score)),
          el("td", {}, r.score < r.smart_score ? P.won : r.score === r.smart_score ? P.tied : P.lost)))))) : null);
  }

  function draw() {
    const typed = Object.fromEntries([...root.querySelectorAll("input")].map((i) => [i.name, i.value]));
    root.replaceChildren(...(user ? page() : guest()));
    if (said?.words && !said.bad) return;   // it worked, so the forms start clean
    for (const input of root.querySelectorAll("input")) if (typed[input.name]) input.value = typed[input.name];
  }

  function page() {
    const A = t.account, name = user.user_metadata?.username || user.email, list = Array.isArray(places) ? places : null, scores = Array.isArray(results) ? results : null;
    const number = (label, value) => el("div", {}, el("dt", {}, label), el("dd", {}, value ?? "…"));
    const since = new Date(user.created_at).toLocaleDateString(t.dir === "rtl" ? "ar-EG-u-nu-latn" : "en-GB", { month: "long", year: "numeric" });
    const part = (id, title, ...inside) => { const node = el("section", { id }, el("h2", {}, title), ...inside); return node; };
    return [
      el("div", { class: "profile-head" }, SQ.avatar(name), el("div", {}, el("h1", {}, el("bdi", {}, name)), el("p", {}, el("bdi", {}, user.email)), el("p", { class: "hint" }, P.since(since)))),
      el("dl", { class: "totals" }, number(t.live.yourPlaces, list && String(list.length)), number(P.waitingNow, list && String(list.reduce((sum, p) => sum + p.waiting, 0))),
        number(P.played, scores && String(scores.length)), number(P.wins, scores && String(scores.filter((r) => r.score < r.smart_score).length))),
      el("div", { class: "profile-main" },
        part("places", t.live.yourPlaces, placesPart()),
        part("results", A.results, resultsPart()),
        part("details", P.details, form("name", P.saveName, [field(A.username, "username", "text", "nickname", { minLength: 3, maxLength: 20, value: user.user_metadata?.username || "" }, A.usernameHint)], ({ username }) => {
          const next = username.trim();
          if (!SQ.isUsername(next)) { said = { where: "name", bad: true, words: A.errors.username }; draw(); return; }
          send("name", () => client.auth.updateUser({ data: { username: next } }), (data) => { user = data.user; return P.nameSaved; });
        })),
        part("security", P.security, form("password", A.savePassword, [
          field(P.oldPassword, "old", "password", "current-password"),
          field(A.newPassword, "next", "password", "new-password", { minLength: 10, maxLength: 72 }, A.passwordHint)],
        ({ old, next }) => send("password", async () => {
          // Whoever finds the page open still has to know the password to change it.
          const check = await client.auth.signInWithPassword({ email: user.email, password: old });
          return check.error ? { error: check.error.code === "invalid_credentials" ? { code: "old_password" } : check.error } : client.auth.updateUser({ password: next });
        }, () => A.passwordSaved)))),
      el("div", { class: "profile-end" },
        el("button", { type: "button", class: "primary", disabled: busy, onclick: () => send("end", () => client.auth.signOut({ scope: "local" })) }, A.signOut),
        el("button", { type: "button", disabled: busy, onclick: () => send("end", () => client.auth.signOut({ scope: "global" })) }, P.signOutAll),
        el("button", { type: "button", class: "quiet", onclick: () => { removing = true; draw(); } }, A.remove)),
      ...(removing ? [el("div", { class: "sure", role: "group" }, el("p", {}, A.removeSure), el("div", { class: "actions" },
        el("button", { type: "button", onclick: () => { removing = false; draw(); } }, A.removeNo),
        el("button", { type: "button", class: "danger", disabled: busy, onclick: () => send("end", async () => {
          const outcome = await client.rpc("delete_own_account");
          if (!outcome.error) await client.auth.signOut({ scope: "local" });
          return outcome;
        }) }, A.removeYes)))] : []),
      answer("end") || "",
    ];
  }

  account.render();
  draw();
  SQ.connectAccounts().then((made) => { client = made; account.use(made); draw(); }).catch(draw);
})();
