// Small sums that help someone run a place: how many counters are enough, and
// what the last days looked like.
window.SQ = window.SQ || {};

// The average wait in minutes when people arrive at random (the Erlang C formula).
SQ.waitWith = function (counters, perHour, minutesEach) {
  const load = (perHour * minutesEach) / 60;
  if (load === 0) return 0;
  if (counters <= load) return Infinity;   // the line would never stop growing
  let blocked = 1;
  for (let n = 1; n <= counters; n++) blocked = (load * blocked) / (n + load * blocked);
  const mustWait = blocked / (1 - (load / counters) * (1 - blocked));
  return (mustWait * minutesEach) / (counters - load);
};
SQ.countersNeeded = function (perHour, minutesEach, longest) {
  let counters = 1;
  while (SQ.waitWith(counters, perHour, minutesEach) > longest) counters++;
  return counters;
};

// Sums up a place's history. Hours are the visitor's own clock.
SQ.sumUp = function (history) {
  const called = history.filter((x) => x.called), known = history.filter((x) => typeof x.by_desk === "boolean"), rated = history.filter((x) => x.stars), hours = {};
  for (const x of history) { const hour = new Date(x.joined).getHours(); hours[hour] = (hours[hour] || 0) + 1; }
  const used = Object.keys(hours).map(Number).sort((a, b) => a - b);
  const rows = used.length ? Array.from({ length: used.at(-1) - used[0] + 1 }, (_, i) => [used[0] + i, hours[used[0] + i] || 0]) : [];
  return {
    people: history.length,
    average: called.length ? called.reduce((sum, x) => sum + (x.called - x.joined) / 60000, 0) / called.length : null,
    stars: rated.length ? rated.reduce((sum, x) => sum + x.stars, 0) / rated.length : null, rated: rated.length,
    absent: history.filter((x) => x.status === "missed").length,
    // Older tickets do not say how they joined, so they are left out of this one.
    byPhone: known.length ? Math.round((known.filter((x) => !x.by_desk).length / known.length) * 100) : null,
    rows, busiest: rows.reduce((best, row) => (row[1] > best[1] ? row : best), [null, 0])[0],
  };
};

SQ.createPlanner = function ({ root, text }) {
  const el = SQ.el, values = { people: 20, minutes: 6, wait: 10 };
  const ranges = { people: [2, 120, 2], minutes: [1, 45, 1], wait: [1, 45, 1] };
  function render() {
    const t = text(), P = t.plan, answer = el("div", { class: "plan-answer", role: "status" });
    const show = () => {
      const needed = SQ.countersNeeded(values.people, values.minutes, values.wait);
      const options = [needed - 1, needed, needed + 1].filter((n) => n > 0);
      const waits = options.map((n) => SQ.waitWith(n, values.people, values.minutes));
      const most = Math.max(1, ...waits.filter(Number.isFinite));
      answer.replaceChildren(el("p", { class: "plan-number" }, P.need(needed)),
        el("dl", {}, ...options.flatMap((n, i) => {
          const bar = el("i", { class: n === needed ? "best" : "" });
          bar.style.width = `${Number.isFinite(waits[i]) ? Math.max(1, (waits[i] / most) * 100) : 100}%`;
          return [el("dt", {}, P.counters(n)), el("dd", {}, el("span", {}, bar), el("b", {}, !Number.isFinite(waits[i]) ? P.never : waits[i] < 1 ? P.under : t.min(Math.round(waits[i]))))];
        })), el("p", { class: "hint" }, P.note));
    };
    const slider = (key) => {
      const [min, max, step] = ranges[key], out = el("output", {}, P.value[key](values[key]));
      const input = el("input", { type: "range", min, max, step });
      input.value = values[key];
      input.addEventListener("input", () => { values[key] = Number(input.value); out.textContent = P.value[key](values[key]); show(); });
      return el("label", {}, el("span", {}, P.ask[key]), out, input);
    };
    root.replaceChildren(el("div", { class: "plan-head" }, el("h2", {}, P.title), el("p", {}, P.lead)),
      el("div", { class: "plan" }, el("div", { class: "plan-ask" }, ...Object.keys(ranges).map(slider)), answer));
    show();
  }
  return { render };
};

// 125 is "one hundred, twenty, five" in English and "one hundred, five, and twenty" in Arabic.
SQ.numberWords = function (n, lang) {
  const hundreds = Math.floor(n / 100), rest = n % 100, ones = rest % 10, tens = rest - ones;
  const and = lang === "ar" && hundreds ? "a" : "n", split = rest > 20 && ones > 0;
  return [hundreds && `h${hundreds}`, ...(!split ? [rest && `${and}${rest}`] : lang === "ar" ? [`n${ones}`, `a${tens}`] : [`n${tens}`, `n${ones}`])].filter(Boolean);
};
