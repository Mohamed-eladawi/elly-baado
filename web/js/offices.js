// The screens for appointments, papers, opening hours and the offices page.
// live.js owns the state and the connection, and hands over what these need in x.
window.SQ = window.SQ || {};

SQ.createOffices = function (x) {
  const el = SQ.el;
  let service = null, have = new Set(), day = null, slot = null, person = "", moving = false, helpOpen = false, draft = null, picking = false, movedTo = null;

  // ---- Dates and times ----
  const locale = () => (x.t.dir === "rtl" ? "ar-EG-u-nu-latn" : "en-GB");
  const clock = (ms) => new Date(ms).toLocaleTimeString(x.t.dir === "rtl" ? "ar-EG-u-nu-latn" : "en-US", { hour: "numeric", minute: "2-digit" });
  const minuteClock = (m) => clock(new Date(2026, 0, 4, 0, m).getTime());
  const dayKey = (ms) => new Date(ms).toDateString();
  const dayName = (ms) => (dayKey(ms) === dayKey(x.data?.now || Date.now()) ? x.L.diary.today : new Date(ms).toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" }));
  const when = (ms) => `${dayName(ms)}${x.t.dir === "rtl" ? "، " : ", "}${clock(ms)}`;
  const weekday = (d) => new Date(2026, 0, 4 + d).toLocaleDateString(locale(), { weekday: "long" });   // 4 January 2026 is a Sunday
  const hoursLine = (hours) => (hours ? x.L.hours.line(hours.days.map(weekday).join(x.t.dir === "rtl" ? "، " : ", "), minuteClock(hours.from), minuteClock(hours.to)) : null);
  const field = (key, label, value, onInput, props = {}) => {
    const { tag = "input", ...rest } = props, input = el(tag, { ...(tag === "input" && { type: "text" }), ...rest });
    input.value = value;
    input.dataset.key = key;
    input.addEventListener("input", () => onInput(input.value));
    return el("label", { class: "field" }, el("span", {}, label), input);
  };
  const tick = (key, label, checked, onChange) => {
    const input = el("input", { type: "checkbox", checked });
    input.dataset.key = key;
    input.addEventListener("change", () => onChange(input.checked));
    return el("label", { class: "tick" }, input, el("span", {}, label));
  };

  // ---- Papers, before taking a number ----
  function papers(list) {
    const P = x.L.papers;
    if (!list.length) return el("p", {}, P.none);
    return el("section", { class: "papers" }, el("h2", {}, P.title), el("p", { class: "hint" }, P.tick),
      ...list.map((paper, i) => tick(`paper-${i}`, paper, have.has(paper), (on) => { if (on) have.add(paper); else have.delete(paper); x.draw(true); })),
      el("p", { role: "status" }, el("b", {}, P.left(list.filter((p) => !have.has(p)).length))));
  }
  const chosen = () => x.data.services?.find((s) => s.name === service);
  function askService() {
    if (!x.data.services?.length) return [];
    const options = [...x.data.services.map((s) => [s.name, s.name]), ["", x.L.papers.other]];
    return [el("fieldset", { class: "ask-service" }, el("legend", {}, x.L.papers.ask), x.choices("service", options, service, (v) => { service = v; have = new Set(); x.draw(true); })), chosen() && x.data.services.some((s) => s.papers.length) ? papers(chosen().papers) : null];
  }
  const ticketPapers = () => {
    const mine = x.data.services?.find((s) => s.name === x.data.service);
    return mine?.papers.length ? x.fold("papers", x.L.papers.title, () => papers(mine.papers)) : null;
  };

  // ---- Running late ----
  function late() {
    const { hold, delayed, now } = x.data, Late = x.L.late;
    if (delayed === undefined && !x.onTrial) return null;   // the database does not know this yet
    if (hold > now) return el("section", { class: "late", role: "status" }, el("b", {}, Late.on(Math.max(1, Math.ceil((hold - now) / 60000)))), x.button("here", Late.here, () => x.act("delay_ticket", { p_secret: x.secret, p_minutes: 0 }), { class: "primary" }));
    return delayed ? null : el("section", { class: "late" }, x.button("late", Late.ask, () => x.act("delay_ticket", { p_secret: x.secret, p_minutes: 10 })), el("p", { class: "hint" }, Late.note));
  }
  function lateList() {
    const list = x.data.tickets.filter((t) => t.status === "waiting" && t.hold > x.data.now).sort((a, b) => a.hold - b.hold);
    return list.length ? el("section", { class: "in-line" }, el("h2", {}, x.L.late.title), el("ul", { class: "absent" }, ...list.map((t) => el("li", {}, el("b", {}, String(t.number)), t.person ? el("span", { dir: "auto" }, t.person) : null, el("span", { class: "hint" }, x.L.late.back(Math.max(1, Math.ceil((t.hold - x.data.now) / 60000)))))))) : null;
  }

  // ---- Sending someone to another office ----
  function transfer(here) {
    const others = x.data.others || [];
    if (!here || !others.length) return movedTo && !here ? el("p", { role: "status" }, x.L.moved(movedTo)) : null;
    if (!picking) return el("div", { class: "transfer" }, x.button("move", x.L.moveTo, () => { picking = true; movedTo = null; x.draw(true); }));
    return el("div", { class: "transfer" }, el("p", {}, el("b", {}, x.L.moveAsk), " ", x.L.moveNote), el("div", { class: "actions" },
      ...others.map((o) => x.button(`move-${o.code}`, o.name, () => { picking = false; x.act("transfer_ticket", { p_id: here.id, p_to: o.code }, (n) => { movedTo = n; }); })), x.button("move-no", x.L.no, () => { picking = false; x.draw(true); })));
  }

  // ---- Help that cannot wait ----
  function help(phone) {
    if (phone === null || phone === undefined) return null;
    const H = x.L.help, head = x.button("help", H.ask, () => { helpOpen = !helpOpen; x.draw(true); }, { class: "big" });
    head.setAttribute("aria-expanded", String(helpOpen));
    return el("section", { class: "help-now" }, head, helpOpen ? el("div", {}, el("b", {}, H.now), phone ? el("a", { class: "button big", href: `tel:${phone.replace(/[^\d+]/g, "")}` }, H.call(phone)) : null, el("a", { class: "button", href: "tel:16328" }, H.line), el("p", {}, H.lineNote), el("p", {}, H.danger), el("a", { class: "button", href: "tel:123" }, H.ambulance), el("p", {}, H.nobody)) : null);
  }

  // ---- Places for one email only ----
  function gate() {
    const { domain } = x.data, A = x.L.access;
    if (!domain || x.onTrial || x.user?.email?.toLowerCase().endsWith(`@${domain}`)) return null;
    return el("section", { class: "alert" }, el("b", {}, A.need(domain)), el("p", {}, A.why),
      x.user ? el("p", {}, A.wrong) : el("div", { class: "actions" }, x.button("gate-in", x.t.account.signIn, () => x.account.open(), { class: "primary" }), x.button("gate-up", A.signUp, () => x.account.open("signUp"))),
      x.user ? el("a", { class: "button", href: "index.html" }, A.home) : null);
  }

  // ---- Booking from a phone ----
  function pickTime(slots, action) {
    const B = x.L.book;
    if (!slots) return [el("p", {}, x.t.account.wait)];
    if (!slots.length) return [el("p", {}, B.none)];
    const days = [...new Map(slots.map((at) => [dayKey(at), at])).entries()];
    if (!days.some(([key]) => key === day)) { day = days[0][0]; slot = null; }
    if (slot && !slots.includes(slot)) slot = null;
    return [el("p", {}, B.pick),
      x.choices("day", days.map(([key]) => [key, dayName(new Date(key).getTime())]), day, (v) => { day = v; slot = null; x.draw(true); }),
      el("div", { class: "times", role: "group", "aria-label": B.title }, ...slots.filter((at) => dayKey(at) === day).map((at) => { const b = x.button(`at-${at}`, clock(at), () => { slot = at; x.draw(true); }); b.setAttribute("aria-pressed", String(at === slot)); return b; })),
      slot ? action(slot) : null];
  }
  function bookPhone(slots) {
    const B = x.L.book, d = x.data;
    if (!d.booking) {
      return [el("h1", {}, d.name), help(d.help), d.open && gate() ? gate() : d.open ? el("section", { class: "book" }, el("h2", {}, B.title), ...pickTime(slots, (at) => el("div", { class: "book-yes" }, el("strong", {}, B.confirm(when(at))),
        field("booking-name", B.name, person, (v) => { person = v; }, { maxLength: 30, autocomplete: "off" }), el("small", { class: "hint" }, B.nameNote),
        x.button("book", B.yes, () => x.act("book_slot", { p_code: x.code, p_at: at, p_name: person.trim() || null }, (made) => { slot = null; person = ""; x.keepBooking(made); }), { class: "primary big" })))) : el("p", {}, x.L.closedForNow)];
    }
    const again = x.button("book-again", B.again, () => { slot = null; x.keepBooking(""); x.refresh(); }), over = d.at + d.every * 60000 < d.now;
    const card = (cls, ...inside) => el("div", { class: `phone-ticket ${cls}` }, el("span", {}, d.name), ...inside);
    if (d.status !== "booked") return [card("over", el("strong", {}, B.over[d.status])), again, help(d.help)];
    const ticket = card("regular", el("small", {}, B.yours), el("strong", {}, dayName(d.at)), el("b", {}, clock(d.at)), el("span", {}, `${B.number} `, el("strong", { dir: "ltr" }, d.label)), el("small", {}, d.at <= d.now ? B.past : B.show));
    if (d.at <= d.now) return [ticket, over ? again : null, help(d.help)];
    if (moving) return [ticket, el("section", { class: "book" }, el("p", {}, B.changing), ...pickTime(slots, (at) => x.button("move-yes", B.confirm(when(at)), () => x.act("move_booking", { p_secret: x.booking, p_at: at }, () => { moving = false; slot = null; }), { class: "primary big" }))), x.button("move-keep", B.keep, () => { moving = false; x.draw(true); }, { class: "quiet" })];
    return [ticket, x.remind(), el("section", { class: "alert" }, x.button("calendar", B.calendar, () => { x.download("appointment.ics", SQ.calendarFile({ at: d.at, every: d.every, id: `${d.code}-${d.label}-${d.at}`, title: B.calendarTitle }), "text/calendar"); }, { class: "primary" }), el("p", {}, B.calendarNote)),
      x.confirming("book-cancel", B.cancelSure, B.cancel, B.stay, () => x.act("cancel_booking", { p_secret: x.booking })) || el("div", { class: "actions" }, x.button("book-move", B.change, () => { moving = true; slot = null; x.loadSlots(); x.draw(true); }), x.button("book-cancel", B.cancel, () => x.ask("book-cancel"), { class: "quiet" })), help(d.help)];
  }

  // ---- The appointments desk ----
  function diary() {
    const D = x.L.diary, { bookings, slots, now } = x.data;
    const rows = [...bookings, ...slots.map((at) => ({ at, status: "free" }))].sort((a, b) => a.at - b.at);
    const days = [...new Map(rows.map((r) => [dayKey(r.at), r.at])).keys()];
    if (!days.includes(day)) day = days[0];
    const row = (r) => {
      const booked = r.status === "booked", past = r.at <= now, set = (status) => x.act("set_booking", { p_id: r.id, p_status: status });
      return el("li", { class: r.status }, el("b", { class: "at" }, clock(r.at)),
        el("div", { class: "who-waits" }, r.person ? el("strong", { dir: "auto" }, r.person) : null, el("span", { class: booked ? "" : "hint" }, r.label ? D.number(r.label) : D[r.status]), ["done", "missed"].includes(r.status) ? el("span", { class: "hint" }, D[r.status]) : null),
        el("div", { class: "actions" }, ...(booked && past ? [x.button(`came-${r.id}`, D.done, () => set("done")), x.button(`absent-${r.id}`, D.missed, () => set("missed"))] : booked ? [x.button(`off-${r.id}`, D.cancel, () => x.ask(`off-${r.id}`), { class: "quiet" })]
          : r.status === "free" ? [x.button(`close-${r.at}`, D.close, () => x.act("close_slot", { p_code: x.code, p_at: r.at, p_closed: true }), { class: "quiet" })] : r.status === "closed" && !past ? [x.button(`open-${r.at}`, D.open, () => x.act("close_slot", { p_code: x.code, p_at: r.at, p_closed: false }), { class: "quiet" })] : [])),
        booked ? x.confirming(`off-${r.id}`, D.cancelSure, D.yes, x.L.no, () => set("cancelled")) : null);
    };
    const shown = rows.filter((r) => dayKey(r.at) === day), count = shown.filter((r) => r.label).length;
    return [x.data.help === "" ? el("p", { class: "message bad" }, x.L.help.missing) : null,
      days.length ? x.choices("diary", days.map((key) => [key, dayName(new Date(key).getTime())]), day, (v) => { day = v; x.draw(true); }) : null,
      el("section", { class: "in-line" }, el("h2", {}, count ? D.count(count) : D.none), el("ul", { class: "diary" }, ...shown.map(row))), el("p", { class: "hint" }, D.screenNote)];
  }

  // ---- Settings only offices need ----
  const clone = (d) => ({ auto: Boolean(d.hours), hours: d.hours ? { ...d.hours, days: [...d.hours.days] } : { days: [0, 1, 2, 3, 4], from: 540, to: 900, every: 45 }, services: (d.services || []).map((s) => ({ name: s.name, papers: s.papers.join("\n") })), help: d.help, listed: d.listed, domain: d.domain ?? null });
  const save = () => {
    const h = draft.hours, booking = x.data.kind === "booking", every = booking ? h.every : 0;
    if ((booking || draft.auto) && (!h.days.length || !(h.to > h.from) || h.to - h.from < every)) return x.fail("hours");
    const domain = draft.domain === null ? null : draft.domain.trim().toLowerCase().replace(/^.*@/, "");
    if (domain !== null && !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) return x.fail("domain");
    x.act("set_details", { p_domain: domain, p_code: x.code, p_hours: booking || draft.auto ? h : null, p_help: draft.help, p_listed: draft.listed,
      p_services: draft.services.map((s) => ({ name: s.name.trim(), papers: s.papers.split("\n").map((p) => p.trim()).filter(Boolean).slice(0, 12).map((p) => p.slice(0, 60)) })).filter((s) => s.name) }, () => { draft = null; x.closeFold(); });
  };
  const saving = () => el("div", { class: "actions" }, x.button("details-save", x.L.save, save, { class: "primary" }), x.button("details-no", x.L.no, () => { draft = null; x.closeFold(); x.draw(true); }));
  const text = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const time = (key, label, value, set) => field(key, label, text(value), (v) => { const [h, m] = v.split(":").map(Number); if (Number.isFinite(m)) set(h * 60 + m); }, { type: "time" });
  function hoursForm() {
    draft ||= clone(x.data);
    const H = x.L.hours, h = draft.hours, booking = x.data.kind === "booking";
    return el("div", { class: "details" },
      booking ? null : x.choices("auto", [["no", H.always], ["yes", H.set]], draft.auto ? "yes" : "no", (v) => { draft.auto = v === "yes"; x.draw(true); }),
      booking || draft.auto ? el("div", { class: "details" }, el("fieldset", {}, el("legend", {}, H.days), el("div", { class: "days" }, ...[0, 1, 2, 3, 4, 5, 6].map((d) => tick(`day-${d}`, weekday(d), h.days.includes(d), (on) => { h.days = on ? [...h.days, d].sort() : h.days.filter((y) => y !== d); })))),
        el("div", { class: "actions" }, time("from", H.from, h.from, (v) => { h.from = v; }), time("to", H.to, h.to, (v) => { h.to = v; }),
          booking ? el("label", { class: "field" }, el("span", {}, H.every), x.select("every", H.every, [15, 20, 30, 45, 60, 90].map((n) => [n, x.t.min(n)]), h.every, (v) => { h.every = Number(v); })) : null),
        booking ? null : el("p", { class: "hint" }, H.note)) : null,
      booking && (x.office() || x.sort() === "clinic") ? tick("help-on", x.L.help.option, draft.help !== null, (on) => { draft.help = on ? "" : null; x.draw(true); }) : null,
      booking && draft.help !== null ? field("help-phone", x.L.help.phone, draft.help, (v) => { draft.help = v; }, { type: "tel", maxLength: 20, dir: "ltr" }) : null,
      x.data.grouped ? tick("listed", x.L.offices.listed, draft.listed, (on) => { draft.listed = on; }) : null, saving());
  }
  function accessForm() {
    draft ||= clone(x.data);
    const A = x.L.access;
    return el("div", { class: "details" }, x.choices("access", [["any", A.any], ["some", A.some]], draft.domain === null ? "any" : "some", (v) => { draft.domain = v === "any" ? null : ""; x.draw(true); }),
      draft.domain === null ? null : field("domain", A.domain, draft.domain, (v) => { draft.domain = v; }, { dir: "ltr", placeholder: "university.edu.eg", maxLength: 100, autocomplete: "off" }), draft.domain === null ? null : el("p", { class: "hint" }, A.note), x.onTrial ? el("p", { class: "hint" }, A.trial) : null, saving());
  }
  // A place in its own account, on someone else's page.
  let groupCode = "";
  function joinForm() {
    const J = x.L.join, g = x.data.group;
    if (g) return el("div", { class: "details" }, el("p", { role: "status" }, g.ok ? J.on(g.name) : J.waiting(g.name)), x.button("group-leave", J.leave, () => x.act("ask_group", { p_code: x.code, p_group: "" })));
    return el("div", { class: "details" }, el("p", { class: "hint" }, J.note), field("group-code", J.code, groupCode, (v) => { groupCode = v; }, { dir: "ltr", maxLength: 6, autocomplete: "off" }), x.button("group-ask", J.ask, () => x.act("ask_group", { p_code: x.code, p_group: groupCode }), { class: "primary" }));
  }
  function servicesForm() {
    draft ||= clone(x.data);
    const P = x.L.papers, usual = x.L.sorts[x.sort()]?.services || [];
    return el("div", { class: "details" }, el("p", { class: "hint" }, x.office() ? P.editNote : P.plainNote),
      ...draft.services.map((s, i) => el("fieldset", { class: "service" }, field(`service-${i}`, P.name, s.name, (v) => { s.name = v; }, { maxLength: 40 }), !x.office() ? null : field(`papers-${i}`, P.list, s.papers, (v) => { s.papers = v; }, { tag: "textarea", rows: 3 }),
        x.button(`service-no-${i}`, P.remove, () => { draft.services.splice(i, 1); x.draw(true); }, { class: "quiet" }))),
      !draft.services.length && usual.length ? x.button("service-usual", x.L.guess.usual(usual.join(x.t.dir === "rtl" ? "، " : ", ")), () => { draft.services = usual.map((name) => ({ name, papers: "" })); x.draw(true); }) : null,
      draft.services.length < 12 ? x.button("service-add", P.add, () => { draft.services.push({ name: "", papers: "" }); x.draw(true); }) : null, saving());
  }

  // ---- All the offices ----
  function board() {
    const O = x.L.offices, d = x.data;
    if (!d?.places) return [el("p", {}, x.waitText())];
    return [el("div", { class: "group-head" }, el("h1", {}, d.name), el("p", {}, O.lead)),
      d.places.length ? el("ul", { class: "offices" }, ...d.places.map((p) => el("li", { class: p.open ? "" : "shut" }, el("h2", {}, p.name),
        el("p", { class: "busy" }, !p.open ? O.closed : p.kind === "booking" ? (p.free ? O.nextFree(when(p.free)) : O.full) : O.waiting(p.waiting)), p.hours ? el("p", { class: "hint" }, hoursLine(p.hours)) : null, x.link({ join: p.code }, O.go)))) : el("p", {}, O.empty),
      x.onTrial ? el("p", { class: "actions" }, x.link({ admin: x.code }, O.report), ...d.places.filter((p) => p.open).map((p) => x.link({ desk: p.code }, `${O.desk}: ${p.name}`))) : null];
  }
  function report() {
    const R = x.L.report, J = x.L.join, all = x.data;
    if (!Array.isArray(all)) return [el("p", {}, x.waitText())];
    const rows = all.filter((r) => !r.asks), asks = all.filter((r) => r.asks), answer = (r, yes) => x.act("answer_group", { p_code: r.code, p_yes: yes });
    const waits = rows.filter((r) => r.average !== null), worst = [...waits].sort((a, b) => b.average - a.average)[0], most = worst?.average || 1;
    const wait = (r) => { if (r.average === null) return "" ; const bar = el("i", { class: r === worst ? "most" : "" }); bar.style.width = `${(r.average / most) * 100}%`; return el("div", { class: "wait-bar" }, el("span", {}, bar), el("b", {}, x.t.min(Math.round(r.average)))); };
    return [el("div", { class: "group-head" }, el("h1", {}, R.title), el("p", {}, R.lead)),
      ...asks.map((r) => el("section", { class: "alert" }, el("b", {}, J.asks(r.name)), el("div", { class: "actions" }, x.button(`join-yes-${r.code}`, J.yes, () => answer(r, true), { class: "primary" }), x.button(`join-no-${r.code}`, J.no, () => answer(r, false))))),
      waits.length > 1 ? el("p", { class: "plan-number" }, R.longest(worst.name, x.t.min(Math.round(worst.average)))) : null,
      el("div", { class: "table-scroll" }, el("table", { class: "report" }, el("thead", {}, el("tr", {}, ...Object.values(R.cols).map((c) => el("th", {}, c)))),
        el("tbody", {}, ...rows.map((r) => el("tr", {}, el("td", {}, r.mine === false ? el("b", {}, r.name) : x.link({ desk: r.code }, r.name, "")), el("td", {}, r.kind === "booking" ? R.booked(r.waiting) : String(r.waiting)), el("td", {}, String(r.people)), el("td", {}, wait(r)), el("td", {}, r.stars === null ? (r.kind === "booking" ? "" : R.none) : x.L.starsOf(r.stars.toFixed(1))), el("td", {}, String(r.absent))))))),
      x.code ? x.link({ all: x.code }, x.L.offices.see) : null, x.onTrial ? null : el("p", { class: "hint" }, J.give(x.code))];
  }

  return { askService, serviceArgs: () => (service ? { p_service: service } : {}), ready: () => !x.data.services?.length || service !== null, ticketPapers, late, lateList, transfer, bookPhone, diary, hoursForm, servicesForm, accessForm, joinForm, gate, board, report, hoursLine, when, clock, hourName: (h) => minuteClock(h * 60), reset: () => { draft = null; } };
};
