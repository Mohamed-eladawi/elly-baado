// The challenge: the visitor chooses who is served, then sees how the queue did
// with the same people.
window.SQ = window.SQ || {};

SQ.createChallengeView = function ({ root, text, onResult }) {
  const el = SQ.el;
  let state = "start", scenario = "normal", seed = SQ.randomSeed(), rival = null;
  let sim, timer, result, saved = null;

  const waitingPeople = () => SQ.TYPES.flatMap((type) => sim.queues[type].items).sort((a, b) => a.id - b.id);

  function begin() {
    clearTimeout(timer);
    sim = SQ.createChallenge(scenario, seed, "manual");
    state = "playing";
    result = saved = null;
    sim.beginMinute();
    advance();
    root.querySelector(".pick")?.focus();
  }

  // Moves on until there is a real choice to make. One person alone needs none.
  function advance() {
    clearTimeout(timer);
    if (state !== "playing") return;
    while (sim.waiting === 1 && sim.freeCounters().length > 0) sim.serve(waitingPeople()[0], sim.freeCounters()[0]);
    const choosing = sim.waiting > 1 && sim.freeCounters().length > 0;
    if (!choosing && !sim.doorsOpen && sim.waiting === 0) return finish();
    render();
    if (choosing) return undefined;
    timer = setTimeout(() => { sim.minute++; sim.beginMinute(); advance(); }, 380);
    return undefined;
  }

  function choose(person, index) {
    sim.serve(person, sim.freeCounters()[0]);
    advance();
    const picks = root.querySelectorAll(".pick:not(:disabled)");
    picks[Math.min(index, picks.length - 1)]?.focus();
  }

  function finish() {
    const rows = {
      you: sim.history,
      priority: SQ.createChallenge(scenario, seed, "priority").runToEnd().history,
      arrival: SQ.createChallenge(scenario, seed, "arrival").runToEnd().history,
    };
    result = {};
    for (const [who, records] of Object.entries(rows)) {
      result[who] = {
        cost: SQ.challengeCost(records),
        emergency: SQ.waitStats(records.filter((r) => r.type === "emergency")),
        longest: SQ.waitStats(records).longest,
      };
    }
    state = "done";
    render();
    root.querySelector("h3")?.focus();
    onResult({ scenario, seed, score: result.you.cost, smart: result.priority.cost });
  }

  function newPeople() { seed = SQ.randomSeed(); rival = null; begin(); }
  function toStart() { clearTimeout(timer); state = "start"; seed = SQ.randomSeed(); rival = null; render(); }

  function renderStart(t) {
    const levels = el("div", { class: "levels", role: "radiogroup", "aria-label": t.situation });
    for (const key of Object.keys(SQ.SCENARIOS)) {
      const input = el("input", { type: "radio", name: "level", value: key, checked: key === scenario });
      input.addEventListener("change", () => { scenario = key; if (rival !== null) { rival = null; seed = SQ.randomSeed(); render(); } });
      levels.append(el("label", {}, input, el("span", {}, el("b", {}, t.scenario[key]), t.levelNote[key])));
    }
    return [
      rival !== null ? el("p", { class: "rival" }, t.rival(rival)) : null,
      levels,
      el("div", { class: "actions" },
        el("button", { type: "button", class: "light", onclick: begin }, t.startChallenge),
        el("button", { type: "button", onclick: () => { seed = SQ.dailySeed(); rival = null; begin(); } }, t.daily),
        el("span", { class: "rules" }, t.dailyNote)),
    ];
  }

  function renderPlaying(t) {
    const free = sim.freeCounters(), choosing = sim.waiting > 1 && free.length > 0;
    const picks = waitingPeople().map((person, i) => {
      const wait = sim.minute - person.arrival;
      return el("button", {
        type: "button", class: `pick ${person.type}${wait > SQ.PATIENCE ? " late" : ""}`, disabled: !choosing,
        "aria-label": t.pickLabel(person, wait), onclick: () => choose(person, i),
      },
      el("b", {}, String(person.id)), el("span", {}, t.type[person.type]),
      el("span", { class: "dots" }, ...[1, 2, 3, 4, 5].map((n) => el("i", { class: n <= person.urgency ? "on" : "" }))),
      el("span", { class: "waited" }, t.min(wait)));
    });
    return [
      el("dl", { class: "play-numbers" },
        ...[[t.minute, `${sim.minute} / ${SQ.CHALLENGE_MINUTES}`], [t.waiting, sim.waiting], [t.points, SQ.challengeCost(sim.history)]]
          .map(([name, value]) => el("div", {}, el("dt", {}, name), el("dd", {}, String(value))))),
      el("ul", { class: "play-counters" }, ...sim.counters.map((c, i) => el("li", { class: !c.person && i < sim.openCounters ? "free" : "" },
        t.counter(i + 1), el("b", {}, c.person ? `${c.person.id}` : i < sim.openCounters ? t.free : t.closed)))),
      el("p", { class: "ask", role: "status" }, choosing ? t.whoGoes(free[0] + 1) : sim.doorsOpen ? t.waitFree : t.doorsClosed),
      el("div", { class: "picks" }, ...picks),
      el("button", { type: "button", class: "quiet", onclick: toStart }, t.stopChallenge),
    ];
  }

  function renderDone(t) {
    const you = result.you.cost, smart = result.priority.cost;
    const row = (name, r, cls) => el("tr", { class: cls }, el("td", {}, name), el("td", {}, String(r.cost)),
      el("td", {}, r.emergency.count ? t.min(r.emergency.average.toFixed(1)) : t.none), el("td", {}, t.min(r.longest)));
    const share = el("button", { type: "button", class: "light" }, t.copyChallenge);
    share.addEventListener("click", () => SQ.copyLink(SQ.challengeLink(scenario, seed, you), share, t));
    return [
      el("h3", { tabIndex: -1 }, you < smart ? t.youWin(smart - you) : you > smart ? t.youLose(you - smart) : t.youTie),
      rival !== null ? el("p", {}, t.rivalResult(you, rival)) : null,
      el("div", { class: "table-scroll" }, el("table", {},
        el("thead", {}, el("tr", {}, ...["", t.points, t.emergencyWait, t.longest].map((x) => el("th", {}, x)))),
        el("tbody", {}, row(t.you, result.you, "you"), row(t.smart, result.priority), row(t.ordinary, result.arrival)))),
      saved ? el("p", { class: "saved", role: "status" }, t[saved]) : null,
      el("div", { class: "actions" }, share,
        el("button", { type: "button", onclick: begin }, t.sameAgain),
        el("button", { type: "button", onclick: newPeople }, t.newPeople),
        el("button", { type: "button", onclick: toStart }, t.otherSituation)),
    ];
  }

  function render() {
    const t = text();
    const parts = { start: renderStart, playing: renderPlaying, done: renderDone }[state](t);
    root.replaceChildren(...parts.filter(Boolean));
  }

  return {
    render,
    daily() { seed = SQ.dailySeed(); rival = null; begin(); },
    open(link) { scenario = link.scenario; seed = link.challenge; rival = link.score; state = "start"; render(); },
    showSaved(key) { saved = key; if (state === "done") render(); },
  };
};
