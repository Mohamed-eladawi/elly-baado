// The live queue without a server, for trying it out. It answers the same
// calls as supabase/setup.sql, but everything stays in this browser.
window.SQ = window.SQ || {};

// What a place can care about most: weights for urgency, waiting and the line.
SQ.PLACE_RULES = { balanced: [0.5, 0.3, 0.2], urgent: [1, 0.15, 0.3], waiting: [0.2, 0.5, 0.1] };

SQ.TRIAL_CODE = "DEMO";   // real codes never contain the letter O

// Urgency 5 always goes first, whatever the scores say. The rest go by score.
SQ.liveOrder = function (tickets, place, now) {
  const [urgencyWeight, waitingWeight, serviceWeight] = place.weights || SQ.PLACE_RULES.balanced;
  const config = { ...SQ.DEFAULTS, urgencyWeight, waitingWeight, serviceWeight, scores: Object.fromEntries(SQ.TYPES.map((type, i) => [type, place.scores[i]])) };
  return tickets.filter((t) => t.status === "waiting")
    .map((t) => ({ ...t, parts: SQ.explain({ urgency: t.urgency, type: t.kind, arrival: t.joined / 60000 }, now / 60000, config) }))
    .sort((a, b) => (b.urgency === 5) - (a.urgency === 5) || b.parts.total - a.parts.total || a.joined - b.joined || a.number - b.number);
};

SQ.createTrial = function (clock = Date.now) {
  const KEY = "trial";
  const read = () => { try { return JSON.parse(SQ.store.get(KEY)); } catch { return null; } };
  const fail = (key) => { throw new Error(`awla:${key}`); };

  const calls = {
    create_place(state, { p_name, p_lines, p_scores }) {
      state.place = { code: SQ.TRIAL_CODE, name: p_name, lines: p_lines, scores: p_scores, open: true, day: 1, last: 0 };
      state.tickets = [];
      return SQ.TRIAL_CODE;
    },
    staff_board({ place, tickets }) {
      const today = tickets.filter((t) => t.day === place.day), called = today.filter((t) => t.called);
      return { now: clock(), ...place, served: today.filter((t) => t.status === "done").length, joined: place.last,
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
    new_day(state) {
      for (const t of state.tickets) {
        if (t.status === "waiting" || t.status === "called") Object.assign(t, { status: t.status === "called" ? "done" : "left", finished: clock() });
      }
      state.place.day++;
      state.place.last = 0;
    },
    place_history: ({ tickets }) => tickets,
    join_queue(state, { p_asked, p_name }) {
      if (!state.place.open) fail("closed");
      return add(state, "regular", p_asked === "regular" ? null : p_asked, 2, false, p_name).secret;
    },
    my_ticket({ place, tickets }, { p_secret }) {
      const mine = tickets.find((t) => t.secret === p_secret) || fail("missing"), now = clock();
      const today = tickets.filter((t) => t.day === mine.day);
      const place_ = SQ.liveOrder(today, place, now).findIndex((t) => t.id === mine.id);
      const done = today.filter((t) => t.status === "done").sort((a, b) => b.finished - a.finished).slice(0, 20);
      const minutes = done.reduce((sum, t) => sum + (t.finished - t.called) / 60000, 0) / done.length;
      const desks = new Set(today.filter((t) => t.called > now - 3600000).map((t) => t.counter)).size;
      return { ...mine, now, code: place.code, name: place.name, lines: place.lines, scores: place.scores, weights: place.weights, ahead: Math.max(0, place_), estimate: done.length >= 3 ? Math.ceil(minutes * (place_ + 1) / Math.max(1, desks)) : null };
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
        code: place.code, name: place.name, lines: place.lines, open: place.open, waiting: order.length, next: order.slice(0, 5),
        called: today.filter((t) => t.status === "called").sort((a, b) => b.called - a.called).slice(0, 8).map((t) => ({ number: t.number, counter: t.counter, kind: t.kind, at: t.called })),
      };
    },
  };
  const own = (state, id) => state.tickets.find((t) => t.id === id) || fail("missing");
  function add(state, kind, asked, urgency, by_desk = false, person = null) {
    if (state.tickets.filter((t) => t.status === "waiting").length >= 300) fail("full");
    const ticket = { id: state.tickets.length + 1, day: state.place.day, number: ++state.place.last, secret: SQ.newSecret(), by_desk, person, stars: null, kind, asked, asked_at: null, urgency, status: "waiting", counter: null, joined: clock(), called: null, finished: null };
    state.tickets.push(ticket);
    return ticket;
  }

  return {
    exists: () => Boolean(read()?.place),
    // One change at a time, even with the desk and the phone in different tabs.
    async rpc(name, args = {}) {
      const run = () => {
        const state = read() || {};
        if (name !== "create_place" && !state.place) fail("missing");
        const data = calls[name](state, args) ?? null;
        for (const t of state.tickets || []) if (["done", "left"].includes(t.status) || t.day !== state.place.day) t.person = null;   // only needed for calling them
        SQ.store.set(KEY, JSON.stringify(state));
        return { data, error: null };
      };
      try { return navigator.locks ? await navigator.locks.request("awla-trial", run) : run(); } catch (error) { return { data: null, error }; }
    },
    // A place that is already busy, so there is something to see.
    seed({ name, lines, scores }) {
      const now = clock(), place = { code: SQ.TRIAL_CODE, name, lines, scores, open: true, day: 1, last: 9 };
      const people = [["regular", 2, 31], ["regular", 1, 24], ["vip", 3, 19], ["regular", 2, 15], ["regular", 3, 11], ["emergency", 5, 6], ["regular", 2, 5], ["vip", 2, 3], ["regular", 2, 1]];
      const split = new Set(lines).size > 1;
      const tickets = people.map(([kind, urgency, ago], i) => ({ id: i + 1, day: 1, number: i + 1, secret: SQ.newSecret(), kind: split ? kind : "regular", asked: null, asked_at: null, urgency, status: "waiting", counter: null, joined: now - ago * 60000, called: null, finished: null }));
      [[0, 26, 20], [1, 20, 13], [2, 13, 7]].forEach(([i, called, finished]) => Object.assign(tickets[i], { status: "done", counter: 1, joined: now - (called + 4) * 60000, called: now - called * 60000, finished: now - finished * 60000 }));
      SQ.store.set(KEY, JSON.stringify({ place, tickets }));
    },
  };
};

SQ.newSecret = () => (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join(""));
