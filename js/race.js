// The same people in an ordinary line and in the smart queue, side by side.
window.SQ = window.SQ || {};

SQ.createRaceView = function ({ root, text, getDay }) {
  const el = SQ.el;
  const policies = ["arrival", "priority"];
  let sims, waited, timer = null, config, seed;

  function reset(newSeed) {
    stop();
    const day = getDay();
    config = { ...day.config, scores: { ...day.config.scores } };
    seed = newSeed ?? day.seed;
    sims = Object.fromEntries(policies.map((p) => [p, new SQ.Simulation(config, seed, p)]));
    waited = { arrival: [0], priority: [0] };   // minutes emergencies have waited so far
    render();
  }

  const over = () => policies.every((p) => !sims[p].doorsOpen && sims[p].waiting === 0);
  const waitingPeople = (sim) => SQ.TYPES.flatMap((type) => sim.queues[type].items).sort((a, b) => (sim.order(a, b) ? -1 : 1));

  function tick() {
    for (const p of policies) {
      sims[p].step();
      const still = waitingPeople(sims[p]).filter((person) => person.type === "emergency").length;
      waited[p].push(waited[p].at(-1) + still);
    }
    if (over()) stop();
    render();
  }
  function start() { if (over()) reset(seed); timer = setInterval(tick, 160); render(); }
  function stop() { clearInterval(timer); timer = null; }

  function render() {
    const t = text();
    const room = Math.max(4, Math.floor((root.clientWidth || 320) / 44) - 1);
    const lines = policies.map((p) => {
      const people = waitingPeople(sims[p]);
      const hidden = people.length - room;
      return el("div", { class: "racer" },
        el("h4", {}, el("i", { class: `key ${p}` }), p === "arrival" ? t.ordinary : t.smart),
        el("p", { class: "racer-number" }, el("b", {}, String(waited[p].at(-1))), t.emergencyMinutes),
        el("div", { class: "racer-line", role: "img", "aria-label": t.waitingCount(people.length) },
          ...people.slice(0, room).map((person) => el("span", { class: person.type }, String(person.id))),
          hidden > 0 ? el("em", {}, t.more(hidden)) : null,
          people.length === 0 ? el("em", {}, t.noOne) : null));
    });
    const [ordinary, smart] = policies.map((p) => waited[p].at(-1));
    const chart = el("figure", { class: "race-chart" });
    root.replaceChildren(
      el("div", { class: "race-controls" },
        el("button", { type: "button", class: "primary", onclick: () => { if (timer) { stop(); render(); } else start(); refocus(); } },
          timer ? t.pause : over() ? t.raceAgain : t.startRace),
        el("button", { type: "button", onclick: () => reset(SQ.randomSeed()) }, t.newPeople),
        el("span", {}, `${t.minute} ${waited.arrival.length - 1}`)),
      el("div", { class: "racers" }, ...lines),
      el("p", { class: "race-result", role: "status" }, over() ? t.raceResult(ordinary, smart) : ""),
      chart);
    SQ.drawLines(chart, {
      title: t.raceChart, xName: t.minute, minX: config.duration,
      series: [{ key: "arrival", name: t.ordinary, values: waited.arrival }, { key: "priority", name: t.smart, values: waited.priority }],
    });
  }
  const refocus = () => root.querySelector("button")?.focus({ preventScroll: true });

  return { render, reset };
};
