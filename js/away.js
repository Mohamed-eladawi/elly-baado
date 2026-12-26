// Keeps the desk calling people while its connection is down.
window.SQ = window.SQ || {};

// The same changes as supabase/setup.sql, made to the last board this desk saw.
// Returns the new board and the tickets that changed.
SQ.deskAway = function (board, name, args, now) {
  const next = structuredClone(board), changed = [];
  const change = (t, values) => { Object.assign(t, values); changed.push(t.id); };
  const own = () => next.tickets.find((t) => t.id === args.p_id);
  next.now = now;
  if (name === "call_next") {
    for (const t of next.tickets) if (t.status === "called" && t.counter === args.p_counter) { change(t, { status: "done", finished: now }); next.served++; }
    const first = SQ.liveOrder(next.tickets, next, now)[0];
    if (first) change(next.tickets.find((t) => t.id === first.id), { status: "called", counter: args.p_counter, called: now });
  } else if (name === "set_ticket") {
    const t = own();
    if (!t || !((t.status === "called" && ["done", "missed", "waiting"].includes(args.p_status)) || (t.status === "missed" && args.p_status === "waiting"))) throw new Error("awla:changed");
    if (args.p_status === "done") next.served++;
    change(t, args.p_status === "waiting" ? { status: "waiting", counter: null, called: null, finished: null } : { status: args.p_status, finished: now });
  } else if (name === "rate_ticket") {
    change(own(), { kind: args.p_kind, urgency: args.p_urgency, asked: null, answered: true });
  } else throw new Error("awla:away");
  return { board: next, changed };
};

// The board and the changes not sent yet stay on this device, so a reload keeps them.
SQ.createAway = function (code) {
  const KEY = `desk-${code}`;
  let saved;
  try { saved = JSON.parse(SQ.store.get(KEY)); } catch { /* start clean */ }
  saved ||= { board: null, skew: 0, was: {} };
  const keep = () => SQ.store.set(KEY, saved.board ? JSON.stringify(saved) : "");
  const now = () => Date.now() + saved.skew;   // the server's clock, as last seen
  let sending = null;

  return {
    board: () => saved.board && { ...saved.board, now: now() },
    waiting: () => Object.keys(saved.was).length,
    seen(board) { saved = { board, skew: board.now - Date.now(), was: {} }; keep(); },
    forget() { saved = { board: null, skew: 0, was: {} }; keep(); },
    run(name, args) {
      const { board, changed } = SQ.deskAway(saved.board, name, args, now());
      for (const id of changed) if (!saved.was[id]) { const t = saved.board.tickets.find((x) => x.id === id); saved.was[id] = { status: t.status, counter: t.counter }; }
      saved.board = board;
      keep();
    },
    // Sends the final state of each changed ticket. One sending at a time.
    send(rpc) {
      sending ||= (async () => {
        const tickets = saved.board.tickets.filter((t) => saved.was[t.id]).map(({ id, status, counter, kind, urgency, called, finished, answered }) =>
          ({ id, status, counter, kind, urgency, called, finished, answered: Boolean(answered), was: saved.was[id] }));
        const skipped = await rpc("sync_desk", { p_tickets: tickets });
        saved.was = {};
        keep();
        return skipped;
      })().finally(() => { sending = null; });
      return sending;
    },
  };
};
