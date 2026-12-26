// The heap next to the code that moves it, one line at a time.
window.SQ = window.SQ || {};

// The body of push and pop in cpp/src/MaxHeap.h, with the bounds checks left out.
SQ.HEAP_CODE = {
  push: [["add", "items.push_back(item);"], ["start", "i = items.size() - 1;"], ["loop", "while (i > 0) {"], ["parent", "  parent = (i - 1) / 2;"],
    ["test", "  if (!better(items[i], items[parent])) return;"], ["swap", "  swap(items[i], items[parent]);"], ["move", "  i = parent;"], ["end", "}"]],
  pop: [["take", "T result = top();"], ["last", "items.front() = items.back(); items.pop_back();"], ["loop", "while (true) {"], ["children", "  best = i; left = 2 * i + 1; right = left + 1;"],
    ["test", "  if (better(items[left], items[best])) best = left;"], ["test2", "  if (better(items[right], items[best])) best = right;"],
    ["stop", "  if (best == i) return result;"], ["swap", "  swap(items[i], items[best]);"], ["move", "  i = best;"], ["end", "}"]],
};

// Every step as a picture: the array, the line running, the people involved and what to say.
SQ.traceHeap = function (start, operation, person) {
  const items = [...start], frames = [], better = SQ.servedBefore;
  const show = (line, marks, say, ...people) => frames.push({ operation, line, items: [...items], marks: marks.map((i) => items[i]?.id), say, people });
  let i;
  if (operation === "push") {
    items.push(person);
    i = items.length - 1;
    show("add", [i], "added", person);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      show("parent", [i, parent], "parent", items[i], items[parent]);
      if (!better(items[i], items[parent])) { show("test", [i, parent], "stays", items[i], items[parent]); return frames; }
      show("test", [i, parent], "higher", items[i], items[parent]);
      [items[i], items[parent]] = [items[parent], items[i]];
      show("swap", [parent, i], "swapped", items[parent], items[i]);
      i = parent;
    }
    show("loop", [0], "top", items[0]);
    return frames;
  }
  const first = items[0];
  show("take", [0], "take", first);
  const last = items.pop();
  if (items.length === 0) { show("last", [], "empty", first); return frames; }
  items[0] = last;
  show("last", [0], "lastUp", last);
  i = 0;
  for (;;) {
    const children = [2 * i + 1, 2 * i + 2].filter((c) => c < items.length);
    if (children.length === 0) { show("stop", [i], "bottom", items[i]); return frames; }
    show("children", [i, ...children], "children", items[i]);
    const best = children.reduce((a, b) => (better(items[b], items[a]) ? b : a), i);
    if (best === i) { show("stop", [i, ...children], "fits", items[i]); return frames; }
    show(best === 2 * i + 1 ? "test" : "test2", [i, best], "childHigher", items[best], items[i]);
    [items[i], items[best]] = [items[best], items[i]];
    show("swap", [i, best], "swapped", items[i], items[best]);
    i = best;
  }
};

SQ.createHeapLab = function ({ root, text }) {
  const el = SQ.el, MOST = 15;
  let hall = [], own = null, frames = [], at = 0, timer = null, view = "push";
  const width = 880, rowHeight = 84;
  const svg = SQ.svg("svg", { role: "img", direction: "ltr" });
  const edges = SQ.svg("g", {}), nodes = SQ.svg("g", {}), known = new Map();
  svg.append(edges, nodes);
  const parts = {
    controls: el("div", { class: "actions" }), say: el("p", { class: "lab-say", role: "status" }),
    code: el("div", { class: "code", dir: "ltr" }), array: el("ol", { class: "array", dir: "ltr" }), note: el("p", { class: "hint" }), empty: el("p", { class: "empty" }),
  };
  root.append(parts.controls, parts.say, el("div", { class: "lab" }, el("div", {}, parts.empty, el("div", { class: "tree" }, svg), parts.note, parts.array), parts.code));

  const items = () => (frames.length ? frames[at].items : own || hall);
  const place = (i) => {
    const level = Math.floor(Math.log2(i + 1)), inLevel = 2 ** level;
    return { x: ((i + 1 - inLevel + 0.5) / inLevel) * width, y: level * rowHeight + 32 };
  };

  function stop() { clearInterval(timer); timer = null; }
  function goTo(step) {
    at = Math.min(frames.length - 1, Math.max(0, step));
    if (at === frames.length - 1) stop();
    render();
  }
  function play() { stop(); timer = setInterval(() => goTo(at + 1), 1500); render(); }

  function begin(operation) {
    const base = [...items()];
    let person;
    if (operation === "push") {
      const type = SQ.TYPES[Math.floor(Math.random() * 3)];
      person = { id: Math.max(0, ...base.map((p) => p.id)) + 1, type, arrival: 0, priority: Math.round((2 + Math.random() * 7) * 10) / 10 };
    }
    frames = SQ.traceHeap(base, operation, person);
    own = frames.at(-1).items;
    view = operation;
    at = 0;
    play();
  }

  function render() {
    const t = text(), frame = frames[at], shown = items(), focused = document.activeElement?.dataset?.lab;
    const settled = frames.length ? at === frames.length - 1 : true;
    const button = (key, label, action, disabled = false, cls = "") => {
      const node = el("button", { type: "button", class: cls, disabled, onclick: action }, label);
      node.dataset.lab = key;
      return node;
    };
    parts.controls.replaceChildren(
      button("push", t.labPush, () => begin("push"), !settled || shown.length >= MOST, "primary"),
      button("pop", t.labPop, () => begin("pop"), !settled || shown.length === 0),
      ...(frames.length ? [
        button("back", t.guideBack, () => { stop(); goTo(at - 1); }, at === 0),
        button("next", t.labNext, () => { stop(); goTo(at + 1); }, at === frames.length - 1),
        button("play", timer ? t.pause : t.play, () => { if (timer) { stop(); render(); } else { if (at === frames.length - 1) at = 0; play(); } }),
        button("hall", t.labHall, () => { stop(); own = null; frames = []; render(); }, false, "quiet"),
      ] : []));
    if (focused) root.querySelector(`[data-lab="${focused}"]`)?.focus({ preventScroll: true });
    parts.say.textContent = frame ? `${at + 1}/${frames.length}  ${t.lab[frame.say](...frame.people)}` : t.labStart;

    parts.empty.textContent = shown.length ? "" : t.heapEmpty;
    const levels = shown.length ? Math.floor(Math.log2(shown.length)) + 1 : 0;
    svg.setAttribute("viewBox", `0 0 ${width} ${Math.max(1, levels) * rowHeight - 16}`);
    svg.setAttribute("aria-label", t.heapLabel(shown.length));
    svg.style.display = shown.length ? "" : "none";
    edges.replaceChildren(...shown.slice(1).map((_, n) => {
      const a = place(n >> 1), b = place(n + 1);
      return SQ.svg("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: "edge" });
    }));
    for (const [id, node] of known) if (!shown.some((p) => p.id === id)) { node.remove(); known.delete(id); }
    shown.forEach((person, i) => {
      let node = known.get(person.id);
      if (!node) {
        node = SQ.svg("g", {});
        node.append(SQ.svg("rect", { x: -44, y: -26, width: 88, height: 52, rx: 6 }), SQ.svg("rect", { x: -44, y: -26, width: 7, height: 52, class: "edge-color" }),
          SQ.svg("text", { x: 3, y: -3, class: "node-id" }, person.id), SQ.svg("text", { x: 3, y: 17, class: "node-score" }));
        known.set(person.id, node);
        nodes.append(node);
      }
      node.setAttribute("class", `node ${person.type}${frame?.marks.includes(person.id) ? " marked" : ""}`);
      node.lastChild.textContent = person.priority.toFixed(1);
      const { x, y } = place(i);
      node.style.transform = `translate(${x}px, ${y}px)`;
    });
    parts.note.textContent = shown.length ? t.heapArray : "";
    parts.array.replaceChildren(...shown.map((person, i) => el("li", { class: `${person.type}${frame?.marks.includes(person.id) ? " marked" : ""}` }, el("small", {}, String(i)), el("b", {}, String(person.id)))));

    const code = SQ.HEAP_CODE[view];
    parts.code.replaceChildren(
      el("div", { class: "code-tabs" }, ...["push", "pop"].map((key) => {
        const tab = button(`tab-${key}`, `${key}()`, () => { view = key; render(); }, frames.length > 0 && !settled);
        tab.setAttribute("aria-pressed", String(view === key));
        return tab;
      })),
      el("pre", {}, ...code.map(([key, line]) => el("code", { class: frame && frame.operation === view && frame.line === key ? "running" : "" }, line))),
      el("p", { class: "hint", dir: t.dir }, t.labSource));
  }

  return {
    render,
    // Shows the hall's own line until the visitor starts trying things out.
    follow(newItems) { hall = newItems.slice(0, MOST); if (!frames.length) render(); },
    release() { stop(); own = null; frames = []; },
  };
};
