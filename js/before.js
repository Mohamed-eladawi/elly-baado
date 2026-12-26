// Measures the wait before a place starts using Elly Baado, to compare it afterwards.
window.SQ = window.SQ || {};

// Assumes first come, first served: the first to be let in is the first who came.
SQ.beforeWait = function ({ came, went }) {
  const waits = went.map((at, i) => (at - came[i]) / 60000);
  return { people: waits.length, average: waits.length ? waits.reduce((sum, w) => sum + w, 0) / waits.length : null, inside: came.length - went.length };
};

SQ.createBefore = function (code) {
  const KEY = `before-${code}`;
  let kept;
  try { kept = JSON.parse(SQ.store.get(KEY)); } catch { /* start clean */ }
  kept ||= { came: [], went: [], last: [] };
  const save = () => SQ.store.set(KEY, JSON.stringify(kept));
  return {
    now: () => SQ.beforeWait(kept),
    came() { kept.came.push(Date.now()); kept.last.push("came"); save(); },
    went() { if (kept.went.length < kept.came.length) { kept.went.push(Date.now()); kept.last.push("went"); save(); } },
    undo() { const list = kept.last.pop(); if (list) kept[list].pop(); save(); },
    // Those still waiting when the place closes were not let in, so they do not count.
    closeDay() { kept.came.length = kept.went.length; kept.last = []; save(); },
    clear() { kept = { came: [], went: [], last: [] }; save(); },
    canUndo: () => kept.last.length > 0,
  };
};
