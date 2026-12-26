// Tries many settings on simulated days and suggests the best for a goal.
window.SQ = window.SQ || {};

SQ.createFinderView = function ({ root, text, getConfig, onUse }) {
  const el = SQ.el;
  let goal = 3, results = null, current = null, base = null, progress = null, used = null, run = 0;

  function clear() { run++; results = current = base = progress = null; render(); }

  async function search() {
    const thisRun = ++run;
    const config = getConfig();
    base = { ...config, scores: { ...config.scores } };
    results = used = null;
    progress = 0;
    render();
    const candidates = SQ.candidateSettings(), found = [];
    let pause = performance.now();
    for (const settings of candidates) {
      found.push({ settings, ...SQ.evaluate({ ...base, ...settings }, SQ.TRAINING_DAYS) });
      if (performance.now() - pause < 40) continue;
      progress = found.length / candidates.length;
      const bar = root.querySelector("progress");
      if (bar) bar.value = progress;
      await new Promise((done) => setTimeout(done));   // keep the page responsive
      if (thisRun !== run) return;
      pause = performance.now();
    }
    current = { ...SQ.evaluate(base, SQ.TRAINING_DAYS), unseen: SQ.evaluate(base, SQ.UNSEEN_DAYS) };
    results = found;
    progress = null;
    render();
  }

  function renderResult(t) {
    const { best, reached } = SQ.pickBest(results, goal);
    best.unseen ??= SQ.evaluate({ ...base, ...best.settings }, SQ.UNSEEN_DAYS);
    const s = best.settings;
    const chart = el("figure", { class: "finder-chart" });
    const row = (name, r, cls) => el("tr", {}, el("td", {}, el("i", { class: `key ${cls}` }), name),
      el("td", {}, t.min(r.emergency.toFixed(1))), el("td", {}, t.min(r.longest.toFixed(1))));
    return { chart, best, nodes: [
      el("div", { class: "finder-text" },
        el("h4", {}, reached ? t.foundTitle : t.notFoundTitle(best.emergency.toFixed(1))),
        el("ul", { class: "found" },
          ...[[t.set.urgencyWeight, s.urgencyWeight], [t.set.waitingWeight, s.waitingWeight], [t.set.serviceWeight, s.serviceWeight],
            [t.set.maxWait, t.min(s.maxWait)], [t.set.boost, s.boost]]
            .map(([name, value]) => el("li", {}, name, el("b", {}, String(value))))),
        el("p", {}, t.unseenText),
        el("div", { class: "table-scroll" }, el("table", {},
          el("thead", {}, el("tr", {}, el("th", {}), el("th", {}, t.emergencyWait), el("th", {}, t.dayLongest))),
          el("tbody", {}, row(t.nowSettings, current.unseen, "arrival"), row(t.foundSettings, best.unseen, "priority")))),
        reached && best.unseen.emergency > goal ? el("p", { class: "hint" }, t.missedUnseen) : null,
        el("button", { type: "button", class: "primary", disabled: used === best, onclick: () => { used = best; onUse(s); render(); } }, used === best ? t.inUse : t.useSettings)),
      chart] };
  }

  function render() {
    const t = text();
    const output = el("output", {}, t.min(goal));
    const slider = el("input", { type: "range" });
    Object.assign(slider, { min: 1, max: 10, step: 0.5 });
    slider.value = goal;
    slider.addEventListener("input", () => { goal = Number(slider.value); output.textContent = t.min(goal); });
    slider.addEventListener("change", () => { if (results) { render(); root.querySelector("input").focus(); } });
    const form = el("div", { class: "finder-form" },
      el("label", { class: "slider" }, el("span", {}, t.goal), output, slider),
      el("button", { type: "button", class: results ? "" : "primary", disabled: progress !== null, onclick: search }, results ? t.searchAgain : t.search));
    if (progress !== null) form.append(el("progress", { max: 1, value: progress, "aria-label": t.searching }));
    const shown = results && renderResult(t);
    root.replaceChildren(form, ...(shown ? [el("div", { class: "finder-result" }, ...shown.nodes)] : []));
    if (shown) {
      SQ.drawScatter(shown.chart, {
        title: t.scatterTitle(results.length), xName: t.emergencyWait, yName: t.dayLongest, goal, goalName: t.goalLine(goal), min: t.min,
        points: results, marks: [{ ...current, key: "arrival", name: t.nowSettings }, { ...shown.best, key: "priority", name: t.foundSettings }],
      });
    }
  }

  return { render, clear };
};
