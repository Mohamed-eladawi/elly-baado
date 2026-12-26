// Builds the drawn parts of the page: the charts.
window.SQ = window.SQ || {};

SQ.el = function (tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") node.className = value;
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
};

SQ.drawComparison = function (figure, result, t) {
  const el = SQ.el;
  const tableWasOpen = figure.querySelector("details")?.open;
  const kinds = [...SQ.TYPES, "all"];
  const max = Math.max(1, ...kinds.flatMap((k) => [result.arrival[k].average, result.priority[k].average]));
  const row = (policy, kind) => {
    const stats = result[policy][kind];
    const name = policy === "arrival" ? t.ordinary : t.smart;
    const bar = el("div", { class: "bar " + policy });
    bar.style.inlineSize = (stats.average / max) * 100 + "%";
    return el("div", {
      class: "bar-row", tabIndex: 0,
      "aria-label": `${t.type[kind]}, ${name}: ${stats.average.toFixed(1)}`,
    },
    el("div", { class: "track" }, bar, el("span", { class: "value" }, stats.average.toFixed(1))),
    el("div", { class: "tip" }, el("strong", {}, `${t.type[kind]}, ${name}`),
      el("span", {}, `${t.average}: ${t.min(stats.average.toFixed(1))}`),
      el("span", {}, `${t.longest}: ${t.min(stats.longest)}`)));
  };
  const table = el("table", {},
    el("thead", {}, el("tr", {}, ...["service", "people", "ordinary", "smart"].map((k) => el("th", {}, t[k])))),
    el("tbody", {}, ...kinds.map((kind) => el("tr", {},
      el("td", {}, t.type[kind]),
      el("td", {}, String(result.arrival[kind].count)),
      ...["arrival", "priority"].map((p) => el("td", {},
        `${t.min(result[p][kind].average.toFixed(1))} (${t.longest}: ${result[p][kind].longest})`))))));
  figure.replaceChildren(
    el("figcaption", {}, el("strong", {}, t.chartTitle),
      el("span", { class: "legend" }, el("i", { class: "arrival" }), t.ordinary, el("i", { class: "priority" }), t.smart)),
    ...kinds.map((kind) => el("div", { class: "bar-group" },
      el("div", { class: "bar-name" }, t.type[kind]),
      el("div", {}, row("arrival", kind), row("priority", kind)))),
    el("details", { open: Boolean(tableWasOpen) }, el("summary", {}, t.showTable), el("div", { class: "table-scroll" }, table)),
  );
};

// ---- Charts with axes ----
SQ.svg = function (tag, attrs, text) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
};

// About four round steps from 0 to at least max.
SQ.ticks = function (max) {
  const rough = Math.max(max, 1) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough);
  return Array.from({ length: Math.ceil(Math.max(max, 1) / step) + 1 }, (_, i) => Number((i * step).toFixed(6)));
};

// Sizes are real pixels, so text stays readable on a phone.
SQ.chartFrame = function (figure, { title, legend, xMax, yMax, height, xName, yName }) {
  const width = Math.max(280, figure.clientWidth || 600);
  const box = { left: 40, right: width - 14, top: yName ? 26 : 12, bottom: height - 44 };
  const xs = SQ.ticks(xMax), ys = SQ.ticks(yMax);
  const x = (v) => box.left + (v / xs.at(-1)) * (box.right - box.left);
  const y = (v) => box.bottom - (v / ys.at(-1)) * (box.bottom - box.top);
  const svg = SQ.svg("svg", { width, height, viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": title, direction: "ltr" });
  for (const v of ys) {
    svg.append(SQ.svg("line", { x1: box.left, x2: box.right, y1: y(v), y2: y(v), class: v === 0 ? "axis" : "grid" }),
      SQ.svg("text", { x: box.left - 8, y: y(v) + 4, "text-anchor": "end" }, v));
  }
  for (const v of xs) svg.append(SQ.svg("text", { x: x(v), y: box.bottom + 18, "text-anchor": "middle" }, v));
  svg.append(SQ.svg("text", { x: (box.left + box.right) / 2, y: height - 6, "text-anchor": "middle" }, xName));
  if (yName) svg.append(SQ.svg("text", { x: 4, y: 12 }, yName));
  const tip = SQ.el("div", { class: "chart-tip", hidden: true });
  const plot = SQ.el("div", { class: "plot" }, svg, tip);
  figure.replaceChildren(SQ.el("figcaption", {}, SQ.el("strong", {}, title), legend || ""), plot);
  const pointer = (event) => {
    const r = svg.getBoundingClientRect();
    return [(event.clientX - r.left) * (width / r.width), (event.clientY - r.top) * (height / r.height)];
  };
  const showTip = (px, py, lines) => {
    tip.replaceChildren(...lines.map((line) => SQ.el("span", {}, line)));
    tip.hidden = false;
    tip.style.left = Math.min(Math.max(px + 12, 0), width - tip.offsetWidth) + "px";
    tip.style.top = Math.max(py - tip.offsetHeight - 10, 0) + "px";
  };
  return { svg, box, x, y, tip, pointer, showTip };
};

SQ.legend = (series) => SQ.el("span", { class: "legend" }, ...series.flatMap((s) => [SQ.el("i", { class: s.key }), s.name]));

SQ.drawLines = function (figure, { title, xName, minX, series }) {
  const length = series[0].values.length;
  const c = SQ.chartFrame(figure, {
    title, xName, legend: SQ.legend(series), height: 240,
    xMax: Math.max(minX, length - 1), yMax: Math.max(...series.map((s) => s.values.at(-1))),
  });
  for (const s of series) {
    const points = s.values.map((v, i) => `${c.x(i).toFixed(1)},${c.y(v).toFixed(1)}`).join(" ");
    c.svg.append(SQ.svg("polyline", { points, class: `series ${s.key}` }),
      SQ.svg("circle", { cx: c.x(length - 1), cy: c.y(s.values.at(-1)), r: 4.5, class: `mark ${s.key}` }));
  }
  const cross = SQ.svg("line", { y1: c.box.top, y2: c.box.bottom, class: "cross", visibility: "hidden" });
  c.svg.append(cross);
  c.svg.addEventListener("pointermove", (event) => {
    const [px, py] = c.pointer(event);
    const unit = c.x(1) - c.x(0);
    const i = Math.min(length - 1, Math.max(0, Math.round((px - c.box.left) / unit)));
    cross.setAttribute("x1", c.x(i)); cross.setAttribute("x2", c.x(i)); cross.setAttribute("visibility", "visible");
    c.showTip(c.x(i), py, [`${xName} ${i}`, ...series.map((s) => `${s.name}: ${s.values[i]}`)]);
  });
  c.svg.addEventListener("pointerleave", () => { c.tip.hidden = true; cross.setAttribute("visibility", "hidden"); });
};

SQ.drawScatter = function (figure, { title, xName, yName, goal, goalName, min, points, marks }) {
  const c = SQ.chartFrame(figure, {
    title, xName, yName, legend: SQ.legend(marks), height: 380,
    xMax: Math.max(goal, ...points.map((p) => p.emergency)), yMax: Math.max(...points.map((p) => p.longest), ...marks.map((p) => p.longest)),
  });
  for (const p of points) c.svg.append(SQ.svg("circle", { cx: c.x(p.emergency), cy: c.y(p.longest), r: 3, class: "option" }));
  const onRight = c.x(goal) > (c.box.left + c.box.right) / 2;
  c.svg.append(SQ.svg("line", { x1: c.x(goal), x2: c.x(goal), y1: c.box.top, y2: c.box.bottom, class: "goal" }),
    SQ.svg("text", { x: c.x(goal) + (onRight ? -6 : 6), y: c.box.top + 10, "text-anchor": onRight ? "end" : "start" }, goalName));
  for (const m of marks) c.svg.append(SQ.svg("circle", { cx: c.x(m.emergency), cy: c.y(m.longest), r: 7, class: `mark ${m.key}` }));
  c.svg.addEventListener("pointermove", (event) => {
    const [px, py] = c.pointer(event);
    let best = null, distance = 24;
    for (const p of [...marks, ...points]) {
      const d = Math.hypot(c.x(p.emergency) - px, c.y(p.longest) - py) - (p.name ? 5 : 0);
      if (d < distance) { best = p; distance = d; }
    }
    if (!best) { c.tip.hidden = true; return; }
    const s = best.settings;
    c.showTip(c.x(best.emergency), c.y(best.longest), [
      ...(best.name ? [best.name] : []), `${xName}: ${min(best.emergency.toFixed(1))}`, `${yName}: ${min(best.longest.toFixed(1))}`,
      ...(s ? [`${s.urgencyWeight} / ${s.waitingWeight} / ${s.serviceWeight}`] : [])]);
  });
  c.svg.addEventListener("pointerleave", () => { c.tip.hidden = true; });
};
