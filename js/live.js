// The live queue: ?desk=CODE for the staff, ?join=CODE for a phone and
// ?screen=CODE for the hall. ?all=CODE lists an owner's offices and ?admin=CODE
// compares them. Without a code it is the front page.
(function () {
  const el = SQ.el, $ = (id) => document.getElementById(id), root = $("live");
  const params = new URLSearchParams(location.search);
  const mode = ["desk", "join", "screen", "all", "admin"].find((key) => params.get(key)) || "start";
  const code = (params.get(mode) || "").trim().toUpperCase();
  const trial = SQ.createTrial(Date.now, code || SQ.TRIAL_CODE), onTrial = SQ.isTrial(code), onCampus = onTrial && (code !== SQ.TRIAL_CODE || mode === "all" || mode === "admin");
  const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  const fromHash = new URLSearchParams(location.hash.slice(1));
  // A staff link opens the desk without an account. Its key stays on this device,
  // and leaves the address bar so it is not shown to whoever is looking.
  const desks = () => { try { return JSON.parse(SQ.store.get("staff")) || {}; } catch { return {}; } };
  if (mode === "desk" && UUID.test(fromHash.get("staff") || "")) {
    SQ.store.set("staff", JSON.stringify({ ...desks(), [code]: { key: fromHash.get("staff") } }));
    history.replaceState(null, "", location.pathname + location.search);
  }
  let staff = mode === "desk" ? desks()[code]?.key : null;
  const away = mode === "desk" && !onTrial ? SQ.createAway(code) : null, before = SQ.createBefore(code);
  document.body.dataset.mode = mode;

  let t, L, client = null, connected = false, user = null;
  let data = null, shown = "", problem = null, offline = false, busy = false, sure = null;
  let places = null, form = { kind: "queue", service: "one", names: ["", "", ""], name: "" }, settings = null, adding = false, editing = null, showAll = false, summary = null;
  let counter = Number(SQ.store.get("counter")) || 1, gave = null;
  let secret = SQ.store.get(`ticket-${code}`), voice = false, noVoice = false, spoken = null, cut = false, skipped = 0, staffList = null, staffMade = null, pushKey = null, alertState = null, lastStatus = null, booking = SQ.store.get(`booking-${code}`), slots = null, quiet = null, group, rungFor = new Set(), rungAt = 0;

  const shell = SQ.createShell({ onLanguage: () => { t = shell.apply(); L = t.live; account.render(); planner.render(); draw(true); } });
  t = shell.apply(); L = t.live;
  const planner = SQ.createPlanner({ root: $("planner"), text: () => t });
  const account = SQ.createAccountView({ button: $("account-button"), dialog: $("account"), text: () => t, onUser: (next) => { if (user && !next && away && !away.waiting() && !staff) away.forget(); user = next; places = data = null; refresh(); } });

  // ---- Talking to the queue ----
  const DESK = new Set(["staff_board", "call_next", "set_ticket", "rate_ticket", "walk_in", "sync_desk", "set_open", "transfer_ticket", "set_booking", "close_slot"]);
  // The server always answers with a code, so an error without one never reached it.
  const noAnswer = (error) => !onTrial && !error?.code && !/awla:/.test(error?.message || "");
  const sendAway = async () => { skipped += await away.send((name, args) => rpc(name, { p_code: code, ...args })); tellPhones(); };
  // Asks the notify function to tell whoever is due. The queue works the same without it.
  function tellPhones() { if (!onTrial && data?.watched) client?.functions?.invoke("notify").catch(() => { /* the ticket page still shows it */ }); }
  async function rpc(name, args) {
    const target = onTrial ? trial : client;
    if (!target) throw new Error("not connected yet");
    let answer;
    const asked = away && staff && !user && DESK.has(name) ? { ...args, p_key: staff } : args;
    try { answer = await (away ? Promise.race([target.rpc(name, asked), new Promise((_, no) => setTimeout(() => no(new Error("slow")), 8000))]) : target.rpc(name, asked)); } catch (error) { answer = { error }; }
    if (answer.error) throw answer.error;
    return answer.data;
  }
  const reason = (error) => { const key = /awla:(\w+)/.exec(error?.message || "")?.[1]; return key && L.errors[key] ? key : "other"; };

  // Runs one change, then shows the new state right away.
  async function act(name, args, done) {
    if (busy) return;
    busy = true; problem = null; sure = null;
    asking++;   // an answer that is already on its way is older than this change
    draw(true);
    try {
      if (away?.waiting()) await sendAway();
      const result = await rpc(name, args);
      done?.(result);
      if (mode === "desk") tellPhones();
    } catch (error) {
      if (away && data && noAnswer(error)) {
        try { away.run(name, args); data = away.board(); offline = cut = true; } catch (e) { problem = reason(e); }
      } else problem = reason(error);
    }
    busy = false;
    await refresh();
    draw(true);
  }

  let asking = 0;
  async function refresh() {
    if (!onTrial && !client) return;   // still connecting
    const turn = ++asking;
    try {
      let next = data;
      if (mode === "start") { if (user) { places = await clientCall("my_places"); group ??= await clientCall("my_group").catch(() => undefined); } }
      else if (mode === "desk") {
        if (onTrial || user || staff) {
          if (away?.waiting()) await sendAway();
          next = await rpc("staff_board", { p_code: code });
          if (turn === asking) away?.seen(next);
        } else if (away?.board() && !navigator.onLine) throw new Error("offline");
      }
      else if (mode === "screen") next = await rpc("hall_screen", { p_code: code });
      else if (mode === "all") next = await rpc("group_board", { p_group: code, ...(onTrial && { p_name: L.demo.group }) });
      else if (mode === "admin") { if (onTrial || user) next = await rpc("group_report"); }
      else if (booking) next = await rpc("my_booking", { p_secret: booking });
      else if (secret) next = await rpc("my_ticket", { p_secret: secret });
      else {
        next = await rpc("hall_screen", { p_code: code });
        if (next.kind === "booking") slots = await rpc("free_slots", { p_code: code });
        else if (next.kind && quiet === null) { quiet = false; rpc("wait_by_hour", { p_code: code }).then((rows) => { quiet = SQ.quietHour(rows) || false; draw(); }).catch(() => { /* only a hint */ }); }
      }
      if (turn !== asking) return;   // a newer answer is on its way
      data = next; offline = cut = false;
      if (problem === "missing") problem = null;
    } catch (error) {
      if (turn !== asking) return;
      const key = reason(error);
      if (away && noAnswer(error) && away.board()) { data = away.board(); offline = cut = true; }
      else if (key === "other") offline = true;
      else if (mode === "desk" && staff && !user && key === "missing") { data = null; problem = "staffGone"; forgetDesk(); }
      else if (mode === "join" && booking && key === "missing") { keepBooking(""); return refresh(); }
      else if (mode === "join" && secret && key === "missing") { secret = null; SQ.store.set(`ticket-${code}`, ""); return refresh(); }
      else if (connected || onTrial) problem = key;
    }
    noticeCalls();
    carryTicket();
    draw();
  }
  function forgetDesk() {
    const { [code]: gone, ...rest } = desks();
    SQ.store.set("staff", JSON.stringify(rest));
    staff = null; away.forget();
  }
  async function clientCall(name) {
    const { data: result, error } = await client.rpc(name);
    if (error) throw error;
    return result;
  }

  // ---- Drawing ----
  // Polling must not rebuild the page under someone's finger, so nothing is redrawn
  // unless it looks different, and open menus and typing are left alone.
  function draw(force = false) {
    const active = document.activeElement;
    if (!force && root.contains(active) && active.matches("select, textarea, input:not([type=radio], [type=checkbox])")) return;
    const key = active?.dataset?.key, caret = active?.selectionStart;
    const nodes = [
      onTrial && mode !== "screen" ? el("p", { class: "live-banner" }, L.trialBanner, onCampus ? ` ${L.demo.note}` : null) : null,
      offline ? el("p", { class: "message bad", role: "status" }, cut ? L.away(away.waiting()) : L.offline) : null,
      skipped ? el("p", { class: "message bad", role: "status" }, L.skipped(skipped)) : null,
      problem ? el("p", { class: "message bad", role: "alert" }, L.errors[problem]) : null,
      ...{ start: drawStart, desk: drawDesk, join: drawJoin, screen: drawScreen, all: () => offices.board(), admin: () => (!onTrial && connected && !user ? [button("signin", t.account.signIn, () => account.open(), { class: "primary" })] : offices.report()) }[mode]().flat(),
    ].filter(Boolean);
    const box = el("div", {}, ...nodes);
    if (!force && box.innerHTML === shown) return;
    shown = box.innerHTML;
    root.replaceChildren(...nodes);
    if (key) {
      const again = root.querySelector(`[data-key="${CSS.escape(key)}"]`);
      again?.focus({ preventScroll: true });
      if (caret != null && again?.type === "text") again.setSelectionRange(caret, caret);
    }
  }
  const button = (key, label, action, props = {}) => {
    const node = el("button", { type: "button", onclick: action, ...props, disabled: busy || props.disabled || false }, label);
    node.dataset.key = key;
    return node;
  };
  const page = (query) => `${location.pathname}?${new URLSearchParams(query)}`;
  const link = (query, label, cls = "button", blank = false) => el("a", { class: cls, href: page(query), target: blank ? "_blank" : "" }, label);
  const minutes = (from, to) => Math.max(0, Math.floor((to - from) / 60000));
  // Most places have one line for everyone. Kinds of people appear only where the owner asked for them.
  const oneLine = () => Array(3).fill(L.oneLine);
  const split = () => new Set(data.lines).size > 1;
  const lineName = (kind) => data.lines[SQ.TYPES.indexOf(kind)];
  // Asks once more before something that cannot be taken back.
  const confirming = (key, question, yes, no, action) => (sure !== key ? null : el("div", { class: "sure", role: "group" }, el("p", {}, question),
    el("div", { class: "actions" }, button(key + "-no", no, () => { sure = null; draw(true); }), button(key + "-yes", yes, action, { class: "danger" }))));

  function choices(name, options, value, onPick) {
    return el("div", { class: "choices" }, ...options.map(([v, label]) => {
      const input = el("input", { type: "radio", name, value: v, checked: v === value });
      input.dataset.key = `${name}-${v}`;
      input.addEventListener("change", () => onPick(v));
      return el("label", {}, input, el("span", {}, label));
    }));
  }
  function select(key, label, options, value, onPick) {
    const node = el("select", { disabled: busy }, ...options.map(([v, name]) => el("option", { value: v }, name)));
    node.value = value;
    node.dataset.key = key;
    node.setAttribute("aria-label", label);
    node.addEventListener("change", () => { node.blur(); onPick(node.value); });
    return node;
  }

  // ---- Appointments, papers and the offices page (offices.js) ----
  function keepBooking(made) { booking = made; SQ.store.set(`booking-${code}`, made); if (!made) data = null; }
  const offices = SQ.createOffices({
    get t() { return t; }, get L() { return L; }, get data() { return data; }, get secret() { return secret; }, get booking() { return booking; }, get user() { return user; }, account, code, onTrial,
    act, button, choices, select, confirming, fold: (...args) => fold(...args), link: (query, label, cls) => link(query, label, cls), draw, refresh, keepBooking, download: SQ.download, remind: () => (onTrial ? null : drawAlert()),
    ask: (key) => { sure = key; draw(true); }, fail: (key) => { problem = key; draw(true); }, closeFold: () => { opened = null; }, office: () => isOffice(), sort: () => kindOf(data),
    waitText: () => (problem ? "" : onTrial || connected ? t.account.wait : t.account.notReady),
    loadSlots: () => { slots = null; rpc("free_slots", { p_code: code }).then((list) => { slots = list; draw(true); }).catch((error) => { problem = reason(error); draw(true); }); },
  });

  // ---- Start page ----
  function seedCampus() { trial.seedCampus({ names: L.demo.names, services: L.demo.services }); }
  function startCampus() { seedCampus(); location.href = page({ all: SQ.TRIAL_CODE }); }
  function startTrial() {
    trial.seed({ name: L.demoName, lines: oneLine(), scores: [0, 0, 0] });
    SQ.store.set(`ticket-${SQ.TRIAL_CODE}`, "");
    location.href = page({ desk: SQ.TRIAL_CODE });
  }

  // Someone who left the page finds their number again from here. The server says
  // how it stands now, because the staff may have called or closed it meanwhile.
  function keepTicket(x, at) {
    const over = !["waiting", "called", "missed"].includes(x.status) || (x.status === "missed" && x.now - x.joined > 12 * 3600000);
    SQ.store.set("my-ticket", over ? "" : JSON.stringify({ code: at, name: x.name, number: x.number, status: x.status, ahead: x.ahead, counter: x.counter, service: x.service }));
  }
  function keptTicket() {
    try { const kept = JSON.parse(SQ.store.get("my-ticket")); return kept?.code ? kept : null; } catch { return null; }
  }
  async function checkTicket() {
    const kept = keptTicket();
    if (!kept || !client) return;
    try {
      const { data: x, error } = await client.rpc("my_ticket", { p_secret: SQ.store.get(`ticket-${kept.code}`) });
      if (error && reason(error) !== "missing") return;   // no connection, so keep what we know
      if (error) SQ.store.set("my-ticket", ""); else keepTicket(x, kept.code);
      draw();
    } catch { /* the next try may work */ }
  }
  function myTicket() {
    const kept = keptTicket();
    if (!kept) return null;
    const now = { waiting: L.ahead(kept.ahead), called: `${L.yourTurn}. ${whereTo(kept, kept.counter)}`, missed: L.youMissed }[kept.status];
    return el("p", { class: kept.status === "called" ? "my-ticket called" : "my-ticket", role: "status" }, el("span", {}, L.haveTicket(kept.number, kept.name), " ", now), link({ join: kept.code }, L.backToTicket));
  }

  // Someone with a staff link finds the desk here, without an account.
  function myDesks() {
    const list = Object.entries(desks());
    return list.length ? el("section", { class: "my-desks" }, el("h2", {}, L.yourDesks), el("div", { class: "actions" }, ...list.map(([at, d]) => link({ desk: at }, d.name || at)))) : null;
  }

  // The first screen asks who is visiting, and shows only what that person needs.
  let role = null;
  function drawStart() {
    const input = el("input", { type: "text", name: "code", maxLength: 6, required: true, autocomplete: "off", dir: "ltr", placeholder: "ABC234" });
    input.dataset.key = "code";
    const codeForm = el("form", { class: "code-form" }, el("label", { class: "field" }, el("span", {}, L.haveCode), input), el("button", { type: "submit", class: "primary" }, L.takeNumber));
    codeForm.addEventListener("submit", (event) => { event.preventDefault(); location.href = page({ join: input.value.trim().toUpperCase() }); });
    if (user) return [myTicket(), myDesks(), el("section", { class: "own" }, el("h1", {}, L.yourPlaces), ...drawOwn()), codeForm];
    const pick = (key, props) => button(`role-${key}`, L.roles[key], () => { role = key; draw(true); root.querySelector(".hero-card input, .hero-card button")?.focus({ preventScroll: true }); }, props);
    const back = button("role-back", L.back, () => { role = null; draw(true); }, { class: "back" });
    const card = {
      owner: () => [el("h1", {}, L.ownerTitle), el("p", {}, L.ownerLead), connected ? null : el("p", { class: "hint" }, SQ.accountsNote(t)),
        el("div", { class: "actions" }, ...(connected ? [button("signup", L.start, () => account.open("signUp"), { class: "primary big" }), button("signin", t.account.signIn, () => account.open(), { class: "big" })] : []), button("try", L.tryIt, startTrial, { class: "big" }), button("campus", L.demo.button, startCampus, { class: "big" })), back],
      customer: () => [el("h1", {}, L.customerTitle), el("p", {}, L.customerLead), codeForm, back],
      none: () => [el("h1", {}, L.title), el("p", {}, L.lead), el("div", { class: "actions" }, pick("owner", { class: "primary big" }), pick("customer", { class: "big" }))],
    }[role || "none"]();
    return [
      myTicket(), myDesks(),
      el("div", { class: "home" }, el("section", { class: "hero-card" }, ...card.filter(Boolean)),
        el("ul", { class: "home-cards" }, ...L.steps.map(([title, body], i) => el("li", {}, SQ.icon(["phone", "people", "qr"][i]), el("h2", {}, title), el("p", {}, body))))),
    ];
  }

  function drawOwn() {
    const sets = Object.keys(t.services);
    const text = (key, label, value, onInput, placeholder = "", max = 24) => {
      const input = el("input", { type: "text", value, maxLength: max, placeholder, required: key === "place-name" });
      input.dataset.key = key;
      input.addEventListener("input", () => onInput(input.value));
      return el("label", { class: "field" }, el("span", {}, label), input);
    };
    const sort = SQ.placeKind(form.name), usual = (form.kind === "queue" && group !== undefined && L.sorts[sort]?.services) || [];
    const rename = (v) => {
      form.name = v;
      const kind = group !== undefined && SQ.byAppointment(v) ? "booking" : "queue";
      const turned = !form.picked && kind !== form.kind;
      if (turned) Object.assign(form, { kind, service: "one" });
      if (turned || SQ.placeKind(v) !== sort) draw(true);
    };
    const add = el("form", { class: "place-form" },
      text("place-name", L.placeName, form.name, rename, "", 60), el("small", { class: "hint" }, L.placeNameHint),
      el("p", { class: "guess", role: "status" }, sort ? el("b", {}, L.guess.is(L.sorts[sort].name)) : L.guess.unknown, usual.length ? el("span", {}, L.guess.services(usual.join(t.dir === "rtl" ? "، " : ", "))) : null),
      group === undefined ? null : el("fieldset", {}, el("legend", {}, L.kindAsk), choices("kind", Object.entries(L.kinds), form.kind, (v) => { form.kind = v; form.picked = true; form.service = "one"; draw(true); }), el("p", { class: "hint" }, L.kindNote[form.kind])),
      form.kind === "booking" ? null : el("fieldset", {}, el("legend", {}, L.splitAsk), choices("split", [["no", L.splitNo], ["yes", L.splitYes]], form.service === "one" ? "no" : "yes", (v) => { form.service = v === "no" ? "one" : { clinic: "clinic", office: "office", campus: "office" }[sort] || "custom"; draw(true); })),
      form.service === "one" ? null : el("fieldset", {}, el("legend", {}, t.servicesTitle), choices("set", sets.map((k) => [k, t.services[k][0]]), form.service, (v) => { form.service = v; draw(true); })),
      ...(form.service === "one" ? [] : form.service === "custom" ? [0, 1, 2].map((i) => text(`line-${i}`, `${i + 1}`, form.names[i], (v) => { form.names[i] = v; }, t.services.mixed[i + 1])) : [el("p", { class: "hint" }, t.services[form.service].slice(1).join(t.dir === "rtl" ? "، " : ", "))]),
      el("button", { type: "submit", class: "primary", disabled: busy }, L.create));
    add.addEventListener("submit", async (event) => {
      event.preventDefault();
      const lines = form.service === "one" ? oneLine() : form.service === "custom" ? form.names.map((name, i) => name.trim() || t.services.mixed[i + 1]) : t.services[form.service].slice(1);
      act("create_place", { p_name: form.name.trim(), p_lines: lines, p_scores: form.service === "one" ? [0, 0, 0] : SQ.SERVICE_SCORES[form.service] || SQ.SERVICE_SCORES.mixed, ...(form.kind === "booking" && { p_kind: "booking" }) }, async (made) => {
        // The place works without these, so a failure here does not stop it.
        if (usual.length) await rpc("set_details", { p_code: made, p_hours: null, p_help: null, p_listed: true, p_domain: null, p_services: usual.map((name) => ({ name, papers: [] })) }).catch(() => {});
        location.href = page({ desk: made });
      });
    });
    if (!places) return [el("p", {}, t.account.wait)];
    const list = places.length ? el("ul", { class: "places" }, ...places.map((p) => el("li", {}, el("a", { href: page({ desk: p.code }) }, el("b", {}, p.name), el("span", {}, L.waitingN(p.waiting)))))) : null;
    return [list, places.length && !adding ? button("add-place", L.newPlace, () => { adding = true; draw(true); }, { class: "quiet" }) : add, places.length ? drawGroup() : null].filter(Boolean);
  }
  // One page that lists all of an owner's places. Undefined means the database is not ready for it.
  let groupName = "";
  function drawGroup() {
    const O = L.offices;
    if (group === undefined) return null;
    if (group) return el("div", { class: "actions" }, link({ all: group.code }, O.see), link({ admin: group.code }, O.report));
    const input = el("input", { type: "text", maxLength: 60, required: true, value: groupName, oninput: () => { groupName = input.value; } });
    input.dataset.key = "group-name";
    const make = el("form", { class: "place-form" }, el("h2", {}, O.make), el("p", { class: "hint" }, O.makeNote), el("label", { class: "field" }, el("span", {}, O.name), input), el("button", { type: "submit", disabled: busy }, O.create));
    make.addEventListener("submit", (event) => { event.preventDefault(); act("set_group", { p_name: groupName.trim() }, (made) => { group = made; }); });
    return make;
  }

  // ---- The staff's desk ----
  function drawDesk() {
    if (problem === "staffGone") return [link({}, L.back)];
    if (!onTrial && connected && !user && !staff && !data) return [el("h1", {}, L.desk), el("p", {}, L.ownNote), button("signin", t.account.signIn, () => account.open(), { class: "primary" })];
    if (!data) return [el("p", {}, connected || onTrial ? t.account.wait : t.account.notReady)];
    const order = SQ.liveOrder(data.tickets, data, data.now), booked = data.kind === "booking";
    const here = data.tickets.find((x) => x.status === "called" && x.counter === counter);
    const absent = data.tickets.filter((x) => x.status === "missed");
    const kinds = SQ.TYPES.map((k) => [k, lineName(k)]), levels = [1, 2, 3, 4, 5].map((n) => [n, n]);
    const rate = (ticket, kind, urgency) => act("rate_ticket", { p_id: ticket.id, p_kind: kind, p_urgency: Number(urgency) });
    if (staff && !user && desks()[code] && desks()[code].name !== data.name) SQ.store.set("staff", JSON.stringify({ ...desks(), [code]: { key: staff, name: data.name } }));
    const owner = data.owner !== false;   // staff call people, and only the owner changes the place
    const total = (label, value) => el("div", {}, el("dt", {}, label), el("dd", {}, value));

    const waiting = (x) => {
      const first = x.urgency === 5;
      return el("li", { class: x.kind },
        el("b", { class: "num" }, String(x.number)),
        el("div", { class: "who-waits" }, x.person ? el("strong", { dir: "auto" }, x.person) : null, x.kind === "regular" || !split() ? null : el("b", {}, lineName(x.kind)), x.service ? el("span", {}, x.service) : null, el("span", { class: "hint" }, L.waited(minutes(x.joined, data.now))), x.asked ? el("b", { class: "reported" }, L.reported) : null),
        el("div", { class: "actions" }, button(`first-${x.id}`, first ? L.undoFirst : L.makeFirst, () => rate(x, x.kind, first ? (x.kind === "vip" ? 3 : 2) : 5), { class: first ? "is-first" : "" }),
            button(`edit-${x.id}`, L.change, () => { editing = editing === x.id ? null : x.id; draw(true); }, { class: "quiet" })),
        editing !== x.id ? null : el("div", { class: "edit" },
          !split() ? null : el("label", {}, el("small", {}, t.cols.type), select(`kind-${x.id}`, L.lineOf(x.number), kinds, x.kind, (v) => rate(x, v, x.urgency))),
          el("label", {}, el("small", {}, t.cols.urgency), select(`urgency-${x.id}`, L.urgencyOf(x.number), levels, x.urgency, (v) => rate(x, x.kind, v))),
          el("p", { class: "hint" }, first ? L.fiveFirst : L.scoreIs(x.parts.total.toFixed(1)))));
    };

    return [
      el("div", { class: "desk-head" }, el("h1", {}, data.name), (booked ? data.open : SQ.isOpen(data, data.now)) ? null : el("p", { class: "door" }, L.closedNow)),
      tabs(),
      cut ? el("p", { class: "hint" }, L.awayNote) : null,
      drawReports(rate),
      ...(tab === "share" ? [drawShare()] : tab === "place" ? drawPlace(owner, total, order.length) : booked ? offices.diary() : [
        el("section", { class: "now" },
          el("div", { class: "now-at" }, el("span", {}, L.iAm), select("counter", L.iAm, Array.from({ length: 12 }, (_, i) => [i + 1, station(i + 1)]), counter, (v) => { counter = Number(v); SQ.store.set("counter", v); draw(true); })),
          here ? el("div", { class: `now-ticket ${here.kind}` }, el("span", {}, L.nowHere), el("b", {}, String(here.number)), here.person ? el("strong", { dir: "auto" }, here.person) : null, here.service ? el("span", {}, here.service) : null) : el("p", { class: "now-free" }, order.length ? L.free : L.nobody),
          el("div", { class: "actions" },
            button("next", here ? L.callNext : L.callFirst, () => act("call_next", { p_code: code, p_counter: counter }), { class: "light big", disabled: order.length === 0 }),
            ...(here ? [button("done", L.finished, () => act("set_ticket", { p_id: here.id, p_status: "done" })), button("missed", L.missed, () => act("set_ticket", { p_id: here.id, p_status: "missed" }))] : [])),
          offices.transfer(here)),
        el("section", { class: "in-line" },
          el("div", { class: "line-head" }, el("h2", {}, L.waitingN(order.length)), button("walk", L.addWalkIn, () => act("walk_in", { p_code: code, p_kind: "regular", p_urgency: 2 }, (n) => { gave = n; }))),
          gave ? el("p", { role: "status" }, L.gave(gave)) : null,
          order.length ? el("ol", { class: "waiting" }, ...order.map(waiting)) : null),
        offices.lateList(),
        absent.length ? el("section", { class: "in-line" }, el("h2", {}, L.missedTitle), el("ul", { class: "absent" }, ...absent.map((x) => el("li", {}, el("b", {}, String(x.number)), x.person ? el("span", { dir: "auto" }, x.person) : null, button(`back-${x.id}`, L.bringBack, () => act("set_ticket", { p_id: x.id, p_status: "waiting" })))))) : null,
      ]),
    ];
  }

  // The desk shows the line only. Sharing and the place itself are one press away.
  let tab = "line", opened = null;
  function tabs() {
    return el("div", { class: "tabs", role: "group" }, ...Object.entries(L.tabs).map(([key, label]) => {
      const node = button(`tab-${key}`, key === "line" && data.kind === "booking" ? L.diary.tab : label, () => { tab = key; opened = sure = null; draw(true); });
      node.setAttribute("aria-pressed", String(tab === key));
      return node;
    }));
  }
  // One part open at a time, so the page stays short.
  function fold(key, title, body, onOpen) {
    const isOpen = opened === key;
    const head = button(`fold-${key}`, title, () => { opened = isOpen ? null : key; sure = null; if (!isOpen) onOpen?.(); draw(true); });
    head.setAttribute("aria-expanded", String(isOpen));
    return el("section", { class: "fold" }, el("h2", {}, head), isOpen ? el("div", { class: "fold-body" }, body()) : null);
  }
  let asOffice = false;   // the owner asked for the settings that only offices need
  // What the place is, read from its name and services, and the words that go with it.
  const kindOf = (place) => SQ.placeKind(place.name, place.services);
  const isOffice = () => asOffice || SQ.isOffice(data) || ["campus", "office"].includes(kindOf(data));
  const station = (n) => (L.sorts[kindOf(data)]?.station || L.counterN)(n);
  function whereTo(place, n) {
    const words = L.sorts[kindOf(place)] || {};
    return words.ready ? (SQ.toCollect(place.service) ? words.collect : words.ready) : (words.goTo || L.goTo)(n);
  }
  function drawPlace(owner, total, waitingNow) {
    const office = isOffice(), sort = kindOf(data);
    const booked = data.kind === "booking", taking = booked ? data.open : SQ.isOpen(data, data.now);
    return [
      booked ? null : el("dl", { class: "totals" }, total(L.joinedToday, data.joined), total(t.waiting, waitingNow), total(t.served, data.served), total(t.avgWait, data.average === null ? "0" : t.min(Math.round(data.average)))),
      el("p", { class: "door-line" }, data.hours && !booked ? el("span", { class: "hint" }, offices.hoursLine(data.hours)) : null, el("span", { class: taking ? "door open" : "door" }, taking ? L.openNow : L.closedNow), button("door", data.open ? L.closeDoor : L.openDoor, () => act("set_open", { p_code: code, p_open: !data.open }))),
      el("div", { class: "folds" }, ...[
        data.joined ? fold("today", L.today, drawToday) : null,
        ...(owner ? [
          fold("settings", L.settings, drawSettings, () => { settings = { name: data.name, lines: [...data.lines], rule: ruleInUse() }; }),
          data.kind ? fold("hours", L.hours.title, offices.hoursForm, offices.reset) : null,
          data.kind === "queue" ? fold("services", office ? L.papers.edit : L.papers.plain, offices.servicesForm, offices.reset) : null,
          data.kind && office ? fold("access", L.access.title, offices.accessForm, offices.reset) : null,
          data.kind && (asOffice || SQ.isOffice(data) || sort === "campus") && !onTrial && !data.group?.own ? fold("join", L.join.title, offices.joinForm) : null,
          onTrial ? null : fold("staff", L.staff.title, drawStaff, openStaff),
          fold("end", L.endDay, drawEnd, () => { summary = null; if (data.joined || data.day > 1) openSummary(); }),
          booked ? null : fold("before", L.before.title, drawBefore),
        ] : []),
      ].filter(Boolean)),
      owner && data.kind && !office && (!sort || sort === "clinic") ? el("div", { class: "for-offices" }, button("as-office", L.papers.official, () => { asOffice = true; draw(true); }, { class: "quiet" }), el("p", { class: "hint" }, L.papers.officialNote)) : null,
    ].filter(Boolean);
  }

  // People who say their case is urgent. This stays on top until someone has looked.
  const reports = () => data.tickets.filter((x) => x.status === "waiting" && x.asked).sort((a, b) => a.asked_at - b.asked_at);
  function drawReports(rate) {
    const list = reports();
    if (!list.length) return null;
    return el("section", { class: "reports", role: "alert" }, el("h2", {}, L.reportsTitle(list.length)),
      el("ul", {}, ...list.map((x) => el("li", {}, el("b", { class: "num" }, String(x.number)),
        el("span", {}, L.reportedAgo(minutes(x.asked_at || x.joined, data.now))),
        el("div", { class: "actions" }, button(`yes-${x.id}`, L.seenFirst, () => rate(x, "emergency", 5), { class: "light" }), button(`no-${x.id}`, L.seenWait, () => rate(x, x.kind, x.urgency)))))),
      el("p", {}, L.lookFirst), audio?.state === "running" ? null : el("p", {}, L.soundOff));
  }

  // Everyone who took a number today, newest first. It fills itself as people join.
  const clockTime = (ms) => new Date(ms).toLocaleTimeString(t.dir === "rtl" ? "ar-EG-u-nu-latn" : "en-US", { hour: "numeric", minute: "2-digit" });
  function drawToday() {
    const people = [...data.tickets].sort((a, b) => b.number - a.number), rows = showAll ? people : people.slice(0, 8);
    if (!people.length) return null;
    return el("div", {}, el("div", { class: "table-scroll" }, el("table", { class: "today" },
      el("thead", {}, el("tr", {}, ...L.todayCols.filter((_, i) => i !== 2 || split()).map((name) => el("th", {}, name)))),
      el("tbody", {}, ...rows.map((x) => el("tr", {}, el("td", {}, el("b", {}, String(x.number))), el("td", {}, clockTime(x.joined)), split() ? el("td", {}, el("i", { class: `dot ${x.kind}` }), lineName(x.kind)) : null,
        el("td", {}, t.min(minutes(x.joined, x.called || x.finished || data.now))), el("td", {}, x.status === "called" ? station(x.counter) : L.status[x.status])))))),
      people.length > 8 ? button("today-all", showAll ? t.showLess : t.showAll(people.length), () => { showAll = !showAll; draw(true); }, { class: "quiet" }) : null);
  }

  // ---- A place's settings, kept with the place until its owner changes them ----
  const ruleInUse = () => Object.keys(SQ.PLACE_RULES).find((k) => String(SQ.PLACE_RULES[k]) === String(data.weights)) || "balanced";
  function drawSettings() {
    const text = (key, label, value, max, onInput) => {
      const input = el("input", { type: "text", value, maxLength: max, required: true });
      input.dataset.key = key;
      input.addEventListener("input", () => onInput(input.value));
      return el("label", { class: "field" }, el("span", {}, label), input);
    };
    const node = el("form", { class: "place-settings" },
      text("set-name", L.placeName, settings.name, 60, (v) => { settings.name = v; }),
      !split() ? null : el("fieldset", {}, el("legend", {}, t.servicesTitle), el("div", { class: "line-names" }, ...settings.lines.map((line, i) => text(`set-line-${i}`, L.lineRank[i], line, 24, (v) => { settings.lines[i] = v; })))),
      data.kind === "booking" ? null : el("fieldset", {}, el("legend", {}, L.ruleTitle), choices("rule", Object.entries(L.rules), settings.rule, (v) => { settings.rule = v; draw(true); }), el("p", { class: "hint" }, L.ruleNote[settings.rule])),
      el("div", { class: "actions" }, el("button", { type: "submit", class: "primary", disabled: busy }, L.save), button("set-close", L.no, () => { opened = null; draw(true); })));
    node.addEventListener("submit", (event) => {
      event.preventDefault();
      act("set_place", { p_code: code, p_name: settings.name.trim(), p_lines: settings.lines.map((line) => line.trim()), p_weights: SQ.PLACE_RULES[settings.rule] }, () => { opened = null; });
    });
    return node;
  }

  const joinUrl = () => location.href.split(/[?#]/)[0] + `?join=${code}`;
  function drawShare() {
    const local = ["localhost", "127.0.0.1", ""].includes(location.hostname);
    return el("section", { class: "share" }, el("h2", {}, L.share),
      onTrial ? null : el("div", { class: "poster" }, el("strong", {}, data.name), qr(joinUrl()), el("span", {}, L.scan), el("span", {}, L.orCode(code))),
      onTrial || !local ? null : el("p", { class: "message bad" }, L.localQr),
      el("div", { class: "actions" }, onTrial ? null : button("print", L.print, () => print()),
        link({ join: code }, L.openPhone, "button", true), data.kind === "booking" ? null : link({ screen: code }, L.openScreen, "button", true)), data.kind === "booking" ? el("p", { class: "hint" }, L.diary.noScreen) : null);
  }

  // ---- Links for the staff ----
  async function openStaff() {
    staffList = staffMade = null;
    try { staffList = await rpc("staff_list", { p_code: code }); problem = null; } catch (error) { problem = reason(error); }
    draw(true);
  }
  function drawStaff() {
    const note = el("p", { class: "hint" }, L.staff.note);
    if (!staffList) return el("div", {}, note);
    const again = async () => { staffList = await rpc("staff_list", { p_code: code }).catch(() => staffList); draw(true); };
    const input = el("input", { type: "text", maxLength: 30, required: true, autocomplete: "off" });
    input.dataset.key = "staff-name";
    const add = el("form", { class: "staff-form" }, el("label", { class: "field" }, el("span", {}, L.staff.name), input), el("button", { type: "submit", class: "primary", disabled: busy }, L.staff.make));
    add.addEventListener("submit", (event) => {
      event.preventDefault();
      const name = input.value.trim();
      if (name) act("add_staff", { p_code: code, p_name: name }, (key) => { staffMade = { name, url: `${location.href.split(/[?#]/)[0]}?desk=${code}#staff=${key}` }; again(); });
    });
    const list = staffList.map((s) => el("li", {}, el("b", { dir: "auto" }, s.name), confirming(`staff-${s.id}`, L.staff.sure(s.name), L.staff.cancel, L.no, () => act("remove_staff", { p_code: code, p_id: s.id }, () => { staffMade = null; again(); }))
      || button(`staff-${s.id}`, L.staff.cancel, () => { sure = `staff-${s.id}`; draw(true); }, { class: "quiet" })));
    const made = staffMade && el("div", { class: "staff-made", role: "status" }, el("strong", {}, L.staff.made(staffMade.name)), qr(staffMade.url),
      button("staff-copy", staffMade.copied ? L.staff.copied : L.staff.copy, async () => { try { await navigator.clipboard.writeText(staffMade.url); staffMade.copied = true; draw(true); } catch { /* the code can still be scanned */ } }),
      el("p", { class: "hint" }, L.staff.once));
    return el("div", { class: "staff" }, note, made, list.length ? el("ul", { class: "staff-list" }, ...list) : null, add);
  }

  // ---- The wait before Elly Baado, measured by hand ----
  function drawBefore() {
    const { people, average, inside } = before.now(), tap = (key, label, action, props) => button(key, label, () => { before[action](); draw(true); }, props);
    return el("div", { class: "before" }, el("p", { class: "hint" }, L.before.note),
      people ? el("p", {}, L.before.found(t.min(Math.round(average)), people)) : null,
      el("div", { class: "measure" }, el("p", {}, L.before.how), el("p", { role: "status" }, L.waitingN(inside)),
        el("div", { class: "actions" }, tap("came", L.before.came, "came", { class: "primary big" }), tap("went", L.before.went, "went", { class: "big", disabled: !inside })),
        el("div", { class: "actions" }, tap("before-undo", L.before.undo, "undo", { class: "quiet", disabled: !before.canUndo() }), tap("before-close", L.before.close, "closeDay", { class: "quiet" }),
          people && sure !== "before" ? button("before", L.before.clear, () => { sure = "before"; draw(true); }, { class: "quiet" }) : null),
        confirming("before", L.before.clearSure, L.before.clear, L.no, () => { sure = null; before.clear(); draw(true); })));
  }

  // ---- What the history says ----
  async function openSummary() {
    try { summary = SQ.sumUp(await rpc("place_history", { p_code: code })); problem = null; } catch (error) { problem = reason(error); }
    draw(true);
  }
  function drawSummary() {
    if (!summary) return null;
    const hour = (h) => new Date(2026, 0, 1, h).toLocaleTimeString(t.dir === "rtl" ? "ar-EG-u-nu-latn" : "en-US", { hour: "numeric" });
    const fact = (label, value) => [el("dt", {}, label), el("dd", {}, value)], most = Math.max(...summary.rows.map((r) => r[1])), first = before.now();
    return el("div", { class: "summary" },
      el("dl", { class: "facts" }, ...fact(L.sum.people, String(summary.people)), ...fact(t.avgWait, summary.average === null ? t.none : t.min(Math.round(summary.average))),
        ...(first.people ? [...fact(L.before.wait, t.min(Math.round(first.average))), ...fact(L.before.change, summary.average === null ? t.none : L.before.changed(Math.round(first.average - summary.average)))] : []),
        ...(summary.byPhone === null ? [] : fact(L.sum.byPhone, `${summary.byPhone}%`)), ...(summary.stars === null ? [] : fact(L.sum.stars, L.sum.starsOf(summary.stars.toFixed(1), summary.rated))), ...fact(L.missed, String(summary.absent)), ...fact(L.sum.busiest, hour(summary.busiest))),
      el("h3", {}, L.sum.byHour),
      el("ul", { class: "hours" }, ...summary.rows.map(([h, n]) => { const bar = el("i", { class: h === summary.busiest ? "most" : "" }); bar.style.width = `${(n / most) * 100}%`; return el("li", {}, el("span", {}, hour(h)), el("div", {}, bar), el("b", {}, String(n))); })));
  }

  async function historyFile() {
    const history = await rpc("place_history", { p_code: code });
    const pad = (n) => String(n).padStart(2, "0");
    const stamp = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
    const between = (a, b) => (a && b ? Number(((b - a) / 60000).toFixed(1)) : "");
    const rows = history.map((x) => [stamp(x.joined), x.number, lineName(x.kind), x.urgency, x.called ? between(x.joined, x.called) : "", x.status === "done" ? between(x.called, x.finished) : "", x.counter ?? "", x.status]);
    return { name: `elly-baado-${code.toLowerCase()}.csv`, text: SQ.toCsv(["arrival", "number", "service", "urgency", "wait_minutes", "service_minutes", "counter", "result"], rows) };
  }
  function drawEnd() {
    const again = onTrial ? button("restart", L.endTrial, onCampus ? startCampus : startTrial, { class: "quiet" }) : button("delete", L.deletePlace, () => { sure = "delete"; draw(true); }, { class: "quiet" });
    const gone = () => confirming("delete", L.deleteSure, L.deleteYes, L.no, () => act("delete_place", { p_code: code }, () => { location.href = location.pathname; }));
    if (data.kind === "booking") return el("div", { class: "end" }, again, gone());
    return el("div", { class: "end" }, el("p", { class: "hint" }, data.joined || data.day > 1 ? L.history : L.noHistory),
      drawSummary(),
      el("div", { class: "actions" }, SQ.basiraButton(t, historyFile), button("csv", t.csv, async () => { try { const file = await historyFile(); SQ.download(file.name, file.text); } catch (error) { problem = reason(error); draw(true); } })),
      confirming("day", L.newDaySure, L.yes, L.no, () => act("new_day", { p_code: code }, () => { gave = null; })) || el("div", { class: "actions" },
        button("new-day", L.newDay, () => { sure = "day"; draw(true); }),
        again),
      gone());
  }

  // ---- A customer's phone ----
  let person = "", rated = null;
  function nameField() {
    const input = el("input", { type: "text", maxLength: 30, value: person, autocomplete: "given-name", oninput: () => { person = input.value; } });
    input.dataset.key = "person";
    return el("label", { class: "field" }, el("span", {}, L.person), input, el("small", {}, L.personNote));
  }
  function drawStars() {
    if (rated === secret || SQ.store.get(`rated-${code}`) === secret) return el("p", { class: "stars", role: "status" }, L.starsThanks);
    return el("section", { class: "stars" }, el("h2", {}, L.starsAsk), el("div", {}, ...[1, 2, 3, 4, 5].map((n) => {
      const star = button(`star-${n}`, String(n), () => act("rate_visit", { p_secret: secret, p_stars: n }, () => { rated = secret; SQ.store.set(`rated-${code}`, secret); }));
      star.setAttribute("aria-label", L.starsOf(n));
      return star;
    })), el("small", {}, L.starsNote));
  }
  function drawJoin() {
    if (!data) return [el("p", {}, problem ? "" : onTrial || connected ? t.account.wait : t.account.notReady), problem ? link({}, L.back) : null];
    if (data.kind === "booking") return offices.bookPhone(slots);
    if (!secret || data.number === undefined) {
      const facts = [data.hours ? el("p", { class: "hint" }, offices.hoursLine(data.hours)) : null, quiet ? el("p", { class: "quiet-hour" }, L.quiet(offices.hourName(quiet.hour))) : null];
      if (!data.open) return [el("h1", {}, data.name), el("p", {}, L.closedForNow), ...facts, ...offices.askService()];
      return [el("h1", {}, data.name), el("p", {}, L.waitingN(data.waiting)), ...facts, ...offices.askService(),
        ...(offices.gate() ? [offices.gate()] : !offices.ready() ? [] : [nameField(), button("take", L.takeNumber, () => { sound(0); const name = person.trim(); act("join_queue", { p_code: code, p_asked: "regular", ...offices.serviceArgs(), ...(name && { p_name: name }) }, (made) => { secret = made; data = null; SQ.store.set(`ticket-${code}`, made); }); }, { class: "primary big" }), el("p", { class: "hint" }, L.urgentLater)])];
    }
    const again = button("again", L.again, () => { secret = data = lastStatus = null; SQ.store.set(`ticket-${code}`, ""); refresh(); });
    const ticket = (cls, ...inside) => el("div", { class: `phone-ticket ${cls}` }, el("span", {}, data.name), el("small", {}, L.yourNumber), el("b", {}, String(data.number)), ...inside);
    if (data.status === "called") return [ticket("called", el("strong", { role: "alert" }, L.yourTurn), el("strong", {}, whereTo(data, data.counter)))];
    if (data.status !== "waiting") return [ticket("over", el("span", {}, { done: L.thanks, missed: L.youMissed, left: L.youLeft, moved: L.status.moved }[data.status])), data.status === "done" ? drawStars() : null, data.status === "missed" ? null : again];
    const mine = SQ.liveOrder([{ ...data, hold: null }], data, data.now)[0].parts;
    const rows = ["urgency", "waiting", "service", "boost"].filter((k) => mine[k] > 0);
    return [
      data.moved ? el("p", { class: "message", role: "status" }, L.wasMoved) : null,
      ticket(data.kind, el("strong", { role: "status" }, L.ahead(data.ahead)), data.estimate ? el("span", {}, L.estimate(data.estimate)) : null, el("small", {}, L.mayChange)),
      drawAlert(), offices.late(), drawUrgent(), offices.ticketPapers(),
      fold("why", L.why, () => el("div", { class: "phone-why" }, data.urgency === 5 ? el("p", {}, L.youFirst) : null, el("dl", {}, ...rows.flatMap((k) => {
        const bar = el("i", {}); bar.style.width = `${(mine[k] / mine.total) * 100}%`;
        return [el("dt", {}, k === "service" ? `${L.whyRow[k]} (${lineName(data.kind)})` : L.whyRow[k]), el("dd", {}, bar, el("b", {}, mine[k].toFixed(1)))];
      }), el("dt", {}, L.score), el("dd", { class: "sum" }, el("b", {}, mine.total.toFixed(1)))))),
      confirming("leave", L.leaveSure, L.leave, L.stay, () => act("leave_queue", { p_secret: secret })) || button("leave", L.leave, () => { sure = "leave"; draw(true); }, { class: "quiet" }),
    ];
  }

  // ---- Notifications, for a phone that is locked or in a pocket ----
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const asApp = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
  const canNotify = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  function drawAlert() {
    if (SQ.store.get(`alert-${code}`) === (booking || secret)) return el("p", { class: "alert-on", role: "status" }, booking ? L.book.remindOn : L.alert.on);
    const open = booking ? null : el("p", {}, L.keepOpen);
    if (!pushKey) return open;
    if (apple && !asApp) return el("section", { class: "alert" }, open, el("p", {}, L.alert.iphone));
    if (!canNotify) return open;
    if (alertState === "denied" || Notification.permission === "denied") return el("section", { class: "alert" }, open, el("p", {}, L.alert.denied));
    return el("section", { class: "alert" }, booking ? null : el("p", {}, L.alert.ask), button("alert", booking ? L.book.remind : L.alert.turnOn, turnOnAlert, { class: "primary" }), alertState === "failed" ? el("p", { role: "alert" }, L.alert.failed) : null);
  }
  async function turnOnAlert() {
    alertState = null;
    try {
      if (await Notification.requestPermission() !== "granted") { alertState = "denied"; draw(true); return; }
      const site = await navigator.serviceWorker.ready, raw = Uint8Array.from(atob(pushKey.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
      const old = await site.pushManager.getSubscription();
      if (old && String(new Uint8Array(old.options.applicationServerKey || [])) !== String(raw)) await old.unsubscribe();
      const { endpoint, keys } = (await site.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw })).toJSON();
      await rpc(booking ? "watch_booking" : "watch_ticket", { p_secret: booking || secret, p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth, p_lang: spokenLang() });
      SQ.store.set(`alert-${code}`, booking || secret);
    } catch { alertState = "failed"; }
    draw(true);
  }
  // On an iPhone the Home Screen copy starts with empty storage, so the page's address
  // carries the ticket for it. The part after # is never sent to any server.
  function carryTicket() {
    if (mode === "join" && !onTrial && apple && !asApp && !fromHash.has("access_token")) history.replaceState(null, "", location.pathname + location.search + (booking ? `#booking=${booking}` : secret ? `#ticket=${secret}` : ""));
  }

  // Telling the staff is separate from taking a number, and never moves anyone by itself.
  function drawUrgent() {
    if (data.urgency === 5 || (!data.asked && ["food", "salon", "shop"].includes(kindOf(data)))) return null;
    const danger = el("p", {}, L.urgentDanger);
    if (data.asked) return el("section", { class: "urgent sent", role: "status" }, el("b", {}, L.urgentSent), danger);
    if (data.asked_at && data.now - data.asked_at < 300000) return el("section", { class: "urgent", role: "status" }, el("b", {}, L.urgentSeen), danger);
    return el("section", { class: "urgent" }, confirming("urgent", L.urgentSure, L.urgentYes, L.no, () => act("ask_urgent", { p_secret: secret }))
      || button("urgent", L.urgentAsk, () => { sure = "urgent"; draw(true); }), danger);
  }

  // ---- The hall's screen ----
  function drawScreen() {
    if (!data) return [el("p", {}, problem ? "" : onTrial || connected ? t.account.wait : t.account.notReady)];
    if (data.kind === "booking") return [el("h1", {}, data.name), el("p", {}, L.diary.noScreen)];
    return [
      el("div", { class: "screen-head" }, el("h1", {}, data.name), button("voice", voice ? L.quiet : L.announce, toggleVoice)),
      voice ? el("p", { role: "status" }, noVoice ? L.noVoice : L.voiceOn) : null,
      el("div", { class: "screen" },
        el("section", {}, el("h2", {}, L.called), data.called.length ? el("ul", { class: "calls" }, ...data.called.map((c) => el("li", { class: c.kind }, el("b", {}, String(c.number)), el("span", {}, L.sorts[kindOf(data)]?.hall || station(c.counter))))) : el("p", {}, L.nobodyCalled)),
        el("section", { class: "upcoming" }, el("h2", {}, L.next), el("ol", {}, ...data.next.map((c) => el("li", { class: c.kind }, String(c.number)))), el("p", {}, L.waitingN(data.waiting)),
          onTrial || !data.open ? null : el("div", { class: "poster" }, qr(joinUrl()), el("span", {}, L.scan), el("span", {}, L.orCode(code))))),
    ];
  }

  // ---- Telling people ----
  let audio = null;
  function sound(volume = 0.25, tones = [660, 880]) {
    try {
      audio ||= new AudioContext();   // made on the first press, which phones require
      audio.resume();
      tones.forEach((tone, i) => {
        const note = audio.createOscillator(), level = audio.createGain();
        note.frequency.value = tone; level.gain.value = volume;
        note.connect(level).connect(audio.destination);
        note.start(audio.currentTime + i * 0.25); note.stop(audio.currentTime + i * 0.25 + 0.22);
      });
    } catch { /* no sound on this device */ }
  }
  // Rings for a new urgent report, then again every 20 seconds until someone answers it.
  function noticeReports() {
    const list = reports(), fresh = list.some((x) => !rungFor.has(x.id));
    rungFor = new Set(list.map((x) => x.id));
    document.title = list.length ? L.reportsTitle(list.length) : t.liveTitle;
    if (fresh) draw(true);   // even while a name is being typed in the settings
    // A report that came before the first press rings as soon as sound is allowed.
    if (!list.length || !audio || (!fresh && Date.now() - rungAt < 20000)) return;
    rungAt = Date.now();
    sound(0.35, [880, 620, 880, 620]);
  }
  // Arabic numbers are recorded words, played the same way as the bell, so they do not
  // need a voice on the device. tools/record.py makes the recording. English uses the
  // device's own voice.
  let clips = {}, freeAt = 0, playing = [];
  const spokenLang = () => (t.dir === "rtl" ? "ar" : "en");
  function loadClips(lang) {
    clips[lang] ||= (async () => {
      const [mp3, index] = await Promise.all(["mp3", "json"].map(async (kind) => {
        const answer = await fetch(`audio/${lang}.${kind}`);
        if (!answer.ok) throw new Error(kind);
        return kind === "json" ? answer.json() : answer.arrayBuffer();
      }));
      const buffer = await new OfflineAudioContext(1, 1, 24000).decodeAudioData(mp3);
      // The format adds a little silence at the start, and how much depends on the browser.
      const lead = buffer.getChannelData(0).findIndex((x) => Math.abs(x) > 0.008) / buffer.sampleRate - index.p[0] - 0.02;
      return { buffer, index, lead };
    })().catch((error) => { delete clips[lang]; throw error; });
    return clips[lang];
  }
  // The recording knows only "counter". Rooms, chairs and tables are on the screen instead.
  const atCounter = () => !L.sorts[kindOf(data)]?.station && !L.sorts[kindOf(data)]?.hall;
  async function speakCall({ number, counter }) {
    const lang = spokenLang();
    if (lang === "ar" && number <= 999) {
      try {
        const { buffer, index, lead } = await loadClips(lang);
        if (!voice) return;
        if (audio.currentTime > freeAt) playing = [];
        let at = Math.max(audio.currentTime + 0.05, freeAt);
        for (const name of ["p", ...SQ.numberWords(number, lang), ...(atCounter() ? ["c", ...SQ.numberWords(counter, lang)] : []), null]) {
          if (!name) { at += 0.5; continue; }
          if (name === "c") at += 0.25;
          const [start, length] = index[name], source = audio.createBufferSource();
          source.buffer = buffer;
          source.connect(audio.destination);
          playing.push(source);
          source.start(at, Math.max(0, start + lead), length + 0.05);
          at += length;
        }
        freeAt = at;
        return;
      } catch { /* the browser's own voice may still work */ }
    }
    const voices = window.speechSynthesis?.getVoices() || [];
    const match = voices.find((v) => v.lang.toLowerCase().startsWith(lang));
    const failed = () => { noVoice = true; draw(true); };
    if (!window.speechSynthesis || (voices.length && !match)) return failed();
    // Waits for the bell, and stays quiet if the sound was turned off meanwhile.
    await new Promise((done) => setTimeout(done, audio ? Math.max(0, freeAt - audio.currentTime) * 1000 : 0));
    if (!voice) return;
    speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(atCounter() ? L.say(number, counter) : L.sayOnly(number)), { voice: match || null, lang: match?.lang || lang, rate: 0.9,
      onerror: (event) => { if (!["canceled", "interrupted"].includes(event.error)) failed(); } }));
  }
  function ring() {
    sound();
    if (audio) freeAt = Math.max(freeAt, audio.currentTime + 0.65);   // words start after the bell
  }
  // Rings straight away, and repeats the last call if there is one.
  function toggleVoice() {
    voice = !voice; noVoice = false;
    window.speechSynthesis?.cancel();
    playing.forEach((source) => source.stop());
    playing = []; freeAt = 0;
    if (voice) {
      ring();
      if (data.called[0]) speakCall(data.called[0]);
    }
    draw(true);
  }
  function noticeCalls() {
    if (mode === "desk" && data) noticeReports();
    if (mode === "join" && data?.status && !data.booking) {
      if (data.status === "called" && lastStatus && lastStatus !== "called") { sound(); navigator.vibrate?.([300, 120, 300]); }
      lastStatus = data.status;
      if (!onTrial) keepTicket(data, code);
      document.title = data.status === "called" ? L.yourTurn : t.liveTitle;
    }
    if (mode === "screen" && data) {
      const newest = Math.max(0, ...data.called.map((c) => c.at));
      if (spoken !== null && voice) {
        const fresh = data.called.filter((x) => x.at > spoken).reverse();
        if (fresh.length) ring();
        fresh.forEach(speakCall);
      }
      spoken = newest;
    }
  }

  let qrReady = null;
  function qr(url) {
    const box = el("div", { class: "qr" });
    if (!window.qrcode) {
      qrReady ||= new Promise((resolve, reject) => document.head.append(el("script", { src: "https://cdn.jsdelivr.net/npm/qrcode-generator@2.0.4/dist/qrcode.js", integrity: "sha384-e9EFD6BGC90bkW9aDV5xbbBfzwN7G8YImHao2lfLVKV/hPB0E0go+H3I64h7oHtA", crossOrigin: "anonymous", onload: resolve, onerror: reject }))).then(() => draw()).catch(() => { /* the typed code still works */ });
      return box;
    }
    const image = window.qrcode(0, "M");
    image.addData(url); image.make();
    const size = image.getModuleCount();
    let path = "";
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (image.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
    const svg = SQ.svg("svg", { viewBox: `-4 -4 ${size + 8} ${size + 8}`, role: "img", "aria-label": L.scan });
    svg.append(SQ.svg("rect", { x: -4, y: -4, width: size + 8, height: size + 8, fill: "#fff" }), SQ.svg("path", { d: path, fill: "#12302f" }));
    box.append(svg);
    return box;
  }

  // ---- Start ----
  account.render();
  planner.render();
  if (onCampus && !trial.campusExists()) { seedCampus(); secret = booking = ""; }
  if (onTrial && !onCampus && !trial.exists()) problem = "missing";
  draw(true);
  if (onTrial) refresh();
  if (mode === "join" && !secret && UUID.test(fromHash.get("ticket") || "")) { secret = fromHash.get("ticket"); SQ.store.set(`ticket-${code}`, secret); }
  if (mode === "join" && !booking && UUID.test(fromHash.get("booking") || "")) keepBooking(fromHash.get("booking"));
  if ("serviceWorker" in navigator && isSecureContext && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => { /* the site works without it */ });
  SQ.liveUse = (newClient) => { client = newClient;
    if (mode === "join" && !onTrial) rpc("push_key").then((key) => { pushKey = key; draw(); }).catch(() => { /* no notifications yet */ });
    connected = Boolean(client); account.use(client); draw(true); if (mode === "start") checkTicket(); else if (!(mode === "desk" && !user && !staff)) refresh(); };
  const connect = () => SQ.connectAccounts().then(SQ.liveUse).catch(() => { setTimeout(connect, 10000); offline = mode !== "start" && !onTrial; if (away?.board()) { data = away.board(); cut = true; } draw(true); });
  connect();
  addEventListener("storage", (event) => { if (onTrial && event.key?.startsWith("awla-trial")) refresh(); });
  if ("speechSynthesis" in window) speechSynthesis.getVoices();   // the list loads in the background
  // Browsers allow sound only after the first press on the page.
  if (mode === "desk") for (const kind of ["pointerdown", "keydown"]) addEventListener(kind, () => sound(0), { once: true });
  // The counter planner is a view of its own, opened from the menu.
  const showView = () => { document.body.dataset.view = mode === "start" && location.hash === "#planner" ? "planner" : "live"; scrollTo(0, 0); };
  addEventListener("hashchange", showView);
  showView();
  if (mode !== "start") setInterval(() => { if (!busy && (!document.hidden || mode === "join" || mode === "desk" || voice)) refresh(); }, onTrial ? 2000 : 4000);
  else setInterval(() => { if (!document.hidden) checkTicket(); }, 6000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { if (mode === "start") checkTicket(); else refresh(); } });
})();
