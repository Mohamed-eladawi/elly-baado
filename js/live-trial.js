// The live queue without a server, for trying it out. It answers the same
// calls as supabase/setup.sql, but everything stays in this browser.
window.SQ = window.SQ || {};

// What a place can care about most: weights for urgency, waiting and the line.
SQ.PLACE_RULES = { balanced: [0.5, 0.3, 0.2], urgent: [1, 0.15, 0.3], waiting: [0.2, 0.5, 0.1] };

SQ.TRIAL_CODE = "DEMO";   // real codes never contain the letter O
SQ.CAMPUS_CODES = ["DEMO1", "DEMO2", "DEMO3", "DEMO4"];   // the offices of the example university
SQ.isTrial = (code) => /^DEMO\d?$/.test(code);

// Urgency 5 always goes first, whatever the scores say. The rest go by score.
SQ.liveOrder = function (tickets, place, now) {
  const [urgencyWeight, waitingWeight, serviceWeight] = place.weights || SQ.PLACE_RULES.balanced;
  const config = { ...SQ.DEFAULTS, urgencyWeight, waitingWeight, serviceWeight, scores: Object.fromEntries(SQ.TYPES.map((type, i) => [type, place.scores[i]])) };
  return tickets.filter((t) => t.status === "waiting" && !(t.hold > now))   // someone who said they are late is passed over until then
    .map((t) => ({ ...t, parts: SQ.explain({ urgency: t.urgency, type: t.kind, arrival: t.joined / 60000 }, now / 60000, config) }))
    .sort((a, b) => (b.urgency === 5) - (a.urgency === 5) || b.parts.total - a.parts.total || a.joined - b.joined || a.number - b.number);
};

SQ.createTrial = function (clock = Date.now, code = SQ.TRIAL_CODE) {
  const keyOf = (at) => (at === SQ.TRIAL_CODE ? "trial" : `trial-${at}`);
  const read = (at = code) => { try { return JSON.parse(SQ.store.get(keyOf(at))); } catch { return null; } };
  const write = (at, state) => SQ.store.set(keyOf(at), JSON.stringify(state));
  const campus = () => SQ.CAMPUS_CODES.map((at) => read(at)).filter((x) => x?.place);
  const fail = (key) => { throw new Error(`awla:${key}`); };

  const calls = {
    create_place(state, { p_name, p_lines, p_scores }) {
      state.place = { ...extras, code, name: p_name, lines: p_lines, scores: p_scores, open: true, day: 1, last: 0 };
      state.tickets = [];
      return code;
    },
    staff_board({ place, tickets, bookings = [] }) {
      const today = tickets.filter((t) => t.day === place.day), called = today.filter((t) => t.called && !t.moved);
      const others = SQ.CAMPUS_CODES.includes(code) ? campus().map((x) => x.place).filter((p) => p.code !== code && p.kind === "queue" && SQ.isOpen(p, clock())).map((p) => ({ code: p.code, name: p.name })) : [];
      const midnight = new Date(clock()).setHours(0, 0, 0, 0);
      return { now: clock(), ...place, others, grouped: SQ.CAMPUS_CODES.includes(code),
        ...(place.kind === "booking" && { bookings: bookings.filter((b) => b.at >= midnight && ["booked", "done", "missed", "closed"].includes(b.status)).map(({ secret, ...b }) => b), slots: freeSlots({ place, bookings }) }), served: today.filter((t) => t.status === "done").length, joined: place.last,
        average: called.length ? called.reduce((sum, t) => sum + (t.called - t.joined) / 60000, 0) / called.length : null,
        tickets: today.filter((t) => ["waiting", "called", "missed"].includes(t.status) || t.number > place.last - 30) };
    },
    call_next(state, { p_counter }) {
      const today = state.tickets.filter((t) => t.day === state.place.day);
      for (const t of today) if (t.status === "called" && t.counter === p_counter) Object.assign(t, { status: "done", finished: clock() });
      const best = SQ.liveOrder(today, state.place, clock())[0];
      if (!best) return null;
      Object.assign(today.find((t) => t.id === best.id), { status: "called", counter: p_counter, called: clock() });
      return best.number;
    },
    set_ticket(state, { p_id, p_status }) {
      const t = own(state, p_id);
      if (!((t.status === "called" && ["done", "missed", "waiting"].includes(p_status)) || (t.status === "missed" && p_status === "waiting"))) fail("changed");
      Object.assign(t, p_status === "waiting" ? { status: "waiting", counter: null, called: null, finished: null } : { status: p_status, finished: clock() });
    },
    rate_ticket(state, { p_id, p_kind, p_urgency }) { Object.assign(own(state, p_id), { kind: p_kind, urgency: p_urgency, asked: null }); },
    walk_in: (state, { p_kind, p_urgency }) => add(state, p_kind, null, p_urgency, true).number,
    set_open(state, { p_open }) { state.place.open = p_open; },
    set_place(state, { p_name, p_lines, p_weights }) { Object.assign(state.place, { name: p_name, lines: p_lines, weights: p_weights }); },
    set_details(state, { p_hours, p_services, p_help, p_listed, p_domain = null }) { Object.assign(state.place, { hours: p_hours, services: p_services, help: p_help, listed: p_listed, domain: p_domain }); },
    // Sends the person at this counter to another office. They keep the time they waited,
    // and their phone follows them because the new ticket takes over the old one's secret.
    transfer_ticket(state, { p_id, p_to }) {
      const t = own(state, p_id), target = p_to !== code && read(p_to);
      if (t.status !== "called") fail("changed");
      if (!target || target.place.kind !== "queue") fail("missing");
      if (!SQ.isOpen(target.place, clock())) fail("closed");
      const made = add(target, "regular", null, 2, t.by_desk, t.person);
      Object.assign(made, { joined: t.joined, moved: true, secret: t.secret });
      Object.assign(t, { status: "moved", finished: clock(), secret: SQ.newSecret() });
      write(p_to, target);
      return made.number;
    },
    // Late by a few minutes: others go first until then. Once for each number. 0 means "I am here".
    delay_ticket(state, { p_secret, p_minutes }) {
      const t = state.tickets.find((x) => x.secret === p_secret);
      if (t?.status !== "waiting" || (p_minutes > 0 && t.delayed)) fail("delayed");
      Object.assign(t, p_minutes > 0 ? { hold: clock() + p_minutes * 60000, delayed: true } : { hold: null });
    },
    wait_by_hour: ({ tickets, place }) => SQ.waitByHour(tickets.filter((t) => t.day !== place.day)),
    group_board: (state, { p_name }) => ({ name: p_name, places: campus().filter((x) => x.place.listed).map((x) => ({ code: x.place.code, name: x.place.name, kind: x.place.kind, open: x.place.kind === "booking" ? x.place.open : SQ.isOpen(x.place, clock()), hours: x.place.hours,
      waiting: x.tickets.filter((t) => t.day === x.place.day && t.status === "waiting").length, free: x.place.kind === "booking" ? freeSlots(x)[0] ?? null : null })) }),
    group_report: () => campus().map(({ place, tickets, bookings = [] }) => {
      const since = clock() - 30 * 86400000;
      return { code: place.code, name: place.name, kind: place.kind, open: SQ.isOpen(place, clock()), waiting: tickets.filter((t) => t.day === place.day && t.status === "waiting").length, ...SQ.officeReport(tickets.filter((t) => t.joined > since)),
        ...(place.kind === "booking" && { people: bookings.filter((b) => ["booked", "done", "missed"].includes(b.status) && b.at > since && b.at <= clock()).length, absent: bookings.filter((b) => b.status === "missed" && b.at > since).length, waiting: bookings.filter((b) => b.status === "booked" && b.at > clock()).length }) };
    }),

    // ---- Appointments ----
    free_slots: (state) => freeSlots(state),
    book_slot(state, { p_at, p_name }) {
      if (!state.place.open) fail("closed");
      if (!freeSlots(state).includes(p_at)) fail("taken");
      const made = { id: (state.bookings ||= []).length + 1, at: p_at, label: String(1000 + crypto.getRandomValues(new Uint16Array(1))[0] % 9000), person: p_name || null, status: "booked", secret: SQ.newSecret() };
      state.bookings.push(made);
      return made.secret;
    },
    my_booking({ place, bookings = [] }, { p_secret }) {
      const b = bookings.find((x) => x.secret === p_secret) || fail("missing");
      return { now: clock(), kind: "booking", booking: true, code: place.code, name: place.name, help: place.help, every: place.hours.every, at: b.at, label: b.label, status: b.status };
    },
    move_booking(state, { p_secret, p_at }) {
      const b = (state.bookings || []).find((x) => x.secret === p_secret);
      if (b?.status !== "booked" || b.at <= clock()) fail("changed");
      if (!freeSlots(state).includes(p_at)) fail("taken");
      b.at = p_at;
    },
    cancel_booking(state, { p_secret }) {
      const b = (state.bookings || []).find((x) => x.secret === p_secret);
      if (b?.status !== "booked") fail("changed");
      Object.assign(b, { status: "left", person: null });
    },
    set_booking(state, { p_id, p_status }) {
      const b = (state.bookings || []).find((x) => x.id === p_id);
      if (b?.status !== "booked" || (p_status !== "cancelled" && b.at > clock())) fail("changed");
      Object.assign(b, { status: p_status, person: null });
    },
    // The doctor is busy then, so nobody can book it.
    close_slot(state, { p_at, p_closed }) {
      const list = (state.bookings ||= []);
      if (!p_closed) { const b = list.find((x) => x.at === p_at && x.status === "closed"); if (b) b.status = "left"; return; }
      if (!freeSlots(state).includes(p_at)) fail("taken");
      list.push({ id: list.length + 1, at: p_at, label: "", person: null, status: "closed", secret: SQ.newSecret() });
    },
    new_day(state) {
      for (const t of state.tickets) {
        if (t.status === "waiting" || t.status === "called") Object.assign(t, { status: t.status === "called" ? "done" : "left", finished: clock() });
      }
      state.place.day++;
      state.place.last = 0;
    },
    place_history: ({ tickets }) => tickets,
    join_queue(state, { p_asked, p_name, p_service }) {
      if (!SQ.isOpen(state.place, clock()) || state.place.kind === "booking") fail("closed");
      const t = add(state, "regular", p_asked === "regular" ? null : p_asked, 2, false, p_name);
      t.service = (state.place.services || []).find((s) => s.name === p_service)?.name || null;
      return t.secret;
    },
    my_ticket({ place, tickets }, { p_secret }) {
      const mine = tickets.find((t) => t.secret === p_secret) || fail("missing"), now = clock();
      const today = tickets.filter((t) => t.day === mine.day);
      const place_ = SQ.liveOrder(today.map((t) => (t.id === mine.id ? { ...t, hold: null } : t)), place, now).findIndex((t) => t.id === mine.id);
      const done = today.filter((t) => t.status === "done").sort((a, b) => b.finished - a.finished).slice(0, 20);
      const minutes = done.reduce((sum, t) => sum + (t.finished - t.called) / 60000, 0) / done.length;
      const desks = new Set(today.filter((t) => t.called > now - 3600000).map((t) => t.counter)).size;
      return { ...mine, now, code: place.code, name: place.name, lines: place.lines, scores: place.scores, weights: place.weights, services: place.services || [], ahead: Math.max(0, place_), estimate: done.length >= 3 ? Math.ceil(minutes * (place_ + 1) / Math.max(1, desks)) : null };
    },
    ask_urgent(state, { p_secret }) {
      const t = state.tickets.find((x) => x.secret === p_secret);
      if (t?.status !== "waiting" || t.urgency === 5 || t.asked || t.asked_at > clock() - 300000) fail("asked");
      Object.assign(t, { asked: "emergency", asked_at: clock() });
    },
    rate_visit(state, { p_secret, p_stars }) {
      const t = state.tickets.find((x) => x.secret === p_secret);
      if (t?.status !== "done" || t.stars) fail("changed");
      t.stars = p_stars;
    },
    leave_queue(state, { p_secret }) {
      const t = state.tickets.find((x) => x.secret === p_secret);
      if (t?.status === "waiting") Object.assign(t, { status: "left", finished: clock() });
    },
    hall_screen({ place, tickets }) {
      const today = tickets.filter((t) => t.day === place.day), order = SQ.liveOrder(today, place, clock());
      return {
        now: clock(), kind: place.kind, hours: place.hours, services: place.services || [], help: place.help, grouped: SQ.CAMPUS_CODES.includes(code),
        code: place.code, name: place.name, lines: place.lines, open: place.kind === "booking" ? place.open : SQ.isOpen(place, clock()), waiting: today.filter((t) => t.status === "waiting").length, next: order.slice(0, 5),
        called: today.filter((t) => t.status === "called").sort((a, b) => b.called - a.called).slice(0, 8).map((t) => ({ number: t.number, counter: t.counter, kind: t.kind, at: t.called })),
      };
    },
  };
  // What a place has besides its line. Real places start the same way.
  const extras = { kind: "queue", hours: null, services: [], help: null, listed: true, domain: null };
  const freeSlots = ({ place, bookings = [] }) => (place.kind === "booking" && place.open && place.hours ? SQ.slotTimes(place.hours, clock(), bookings.filter((b) => ["booked", "closed"].includes(b.status)).map((b) => b.at)) : []);
  const own = (state, id) => state.tickets.find((t) => t.id === id) || fail("missing");
  const holds = (state, secret) => Boolean(state && [...(state.tickets || []), ...(state.bookings || [])].some((x) => x.secret === secret));
  function add(state, kind, asked, urgency, by_desk = false, person = null) {
    if (state.tickets.filter((t) => t.status === "waiting").length >= 300) fail("full");
    const ticket = { id: state.tickets.length + 1, day: state.place.day, number: ++state.place.last, secret: SQ.newSecret(), by_desk, person, stars: null, kind, asked, asked_at: null, urgency, status: "waiting", counter: null, joined: clock(), called: null, finished: null };
    state.tickets.push(ticket);
    return ticket;
  }

  return {
    exists: () => Boolean((SQ.CAMPUS_CODES.includes(code) || code === SQ.TRIAL_CODE ? read() : null)?.place),
    campusExists: () => campus().length === SQ.CAMPUS_CODES.length,
    // One change at a time, even with the desk and the phone in different tabs.
    async rpc(name, args = {}) {
      const run = () => {
        // A phone whose number moved to another office is looked up there.
        const at = args.p_secret && !holds(read(), args.p_secret) ? SQ.CAMPUS_CODES.find((x) => holds(read(x), args.p_secret)) || code : code;
        const state = read(at) || {};
        if (["group_board", "group_report"].includes(name)) return { data: calls[name](state, args), error: null };
        if (name !== "create_place" && !state.place) fail("missing");
        const data = calls[name](state, args) ?? null;
        for (const t of state.tickets || []) if (["done", "left", "moved"].includes(t.status) || t.day !== state.place.day) t.person = null;   // only needed for calling them
        write(at, state);
        return { data, error: null };
      };
      try { return navigator.locks ? await navigator.locks.request("awla-trial", run) : run(); } catch (error) { return { data: null, error }; }
    },
    // A place that is already busy, so there is something to see.
    seed({ name, lines, scores }) {
      const now = clock(), place = { ...extras, code: SQ.TRIAL_CODE, name, lines, scores, open: true, day: 1, last: 9 };
      const people = [["regular", 2, 31], ["regular", 1, 24], ["vip", 3, 19], ["regular", 2, 15], ["regular", 3, 11], ["emergency", 5, 6], ["regular", 2, 5], ["vip", 2, 3], ["regular", 2, 1]];
      const split = new Set(lines).size > 1;
      const tickets = people.map(([kind, urgency, ago], i) => ({ id: i + 1, day: 1, number: i + 1, secret: SQ.newSecret(), kind: split ? kind : "regular", asked: null, asked_at: null, urgency, status: "waiting", counter: null, joined: now - ago * 60000, called: null, finished: null }));
      [[0, 26, 20], [1, 20, 13], [2, 13, 7]].forEach(([i, called, finished]) => Object.assign(tickets[i], { status: "done", counter: 1, joined: now - (called + 4) * 60000, called: now - called * 60000, finished: now - finished * 60000 }));
      write(SQ.TRIAL_CODE, { place, tickets });
    },
    // An example university: two offices with a line, one closed, and one by appointment.
    seedCampus({ names, services }) {
      const now = clock(), random = SQ.createRandom(11), base = { ...extras, lines: Array(3).fill(names.line), scores: [0, 0, 0], open: true, day: 1, last: 0 };
      // Three past weeks, busiest late in the morning.
      const past = (busy) => {
        const list = [];
        let day = 0;
        for (let ago = 21; ago >= 1; ago--) {
          const date = new Date(now); date.setDate(date.getDate() - ago);
          if ([5, 6].includes(date.getDay())) continue;
          day++;
          for (let hour = 9, number = 0; hour < 15; hour++) for (let i = 0; i < 3; i++) {
            const joined = new Date(date).setHours(hour, random.between(0, 59), 0, 0), wait = busy * [6, 12, 17, 15, 8, 4][hour - 9] / 10 + random.between(0, 4), missed = random.next() < 0.06;
            list.push({ id: list.length + 1, day, number: ++number, secret: SQ.newSecret(), by_desk: random.next() < 0.25, person: null, kind: "regular", asked: null, asked_at: null, urgency: 2, status: missed ? "missed" : "done", counter: 1, joined, called: joined + wait * 60000, finished: joined + (wait + 5) * 60000, stars: !missed && random.next() < 0.4 ? random.between(3, 5) : null });
          }
        }
        return { list, day: day + 1 };
      };
      const office = (at, name, busy, line, more = {}) => {
        const { list, day } = past(busy), place = { ...base, code: at, name, day, last: line.length, ...more };
        line.forEach((ago, i) => list.push({ id: list.length + 1, day, number: i + 1, secret: SQ.newSecret(), by_desk: false, person: null, kind: "regular", asked: null, asked_at: null, urgency: 2, status: "waiting", counter: null, joined: now - ago * 60000, called: null, finished: null, stars: null, service: more.services?.[i % more.services.length].name || null }));
        write(at, { place, tickets: list });
      };
      const [students, money, support, graduates] = SQ.CAMPUS_CODES;
      office(students, names.students, 10, [16, 11, 7, 4, 1], { services });
      office(money, names.money, 6, [5, 2]);
      office(graduates, names.graduates, 8, [], { open: false });
      const hours = { days: [0, 1, 2, 3, 4], from: 540, to: 900, every: 45 }, free = SQ.slotTimes(hours, now);
      write(support, { place: { ...base, code: support, name: names.support, kind: "booking", hours, help: "" }, tickets: [],
        bookings: [free[1], free[2], free[5]].map((at, i) => ({ id: i + 1, at, label: String(4127 + i * 1311), person: null, status: "booked", secret: SQ.newSecret() })) });
      for (const at of SQ.CAMPUS_CODES) for (const kept of ["ticket", "booking"]) SQ.store.set(`${kept}-${at}`, "");
    },
  };
};

SQ.newSecret = () => (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join(""));
