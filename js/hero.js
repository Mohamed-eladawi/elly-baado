// The first screen: a small queue that really runs, and people walking along
// the painted lines towards it.
window.SQ = window.SQ || {};

SQ.createHero = function ({ section, board, canvas, text }) {
  const el = SQ.el;
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const config = SQ.copyDefaults();
  const averages = SQ.compare(config);
  let sim, timer = null, wanted = !calm.matches, visible = true, sent = null;
  const nodes = new Map();

  function newDay(seed, minutes) {
    sim = new SQ.Simulation(config, seed);
    for (let i = 0; i < minutes; i++) sim.step();
    sent = null;
  }
  const inOrder = () => SQ.TYPES.flatMap((type) => sim.queues[type].items).sort((a, b) => (sim.order(a, b) ? -1 : 1));

  function tick() {
    sim.step();
    if (sim.minute >= config.duration) newDay(SQ.randomSeed(), 30);
    render(true);
  }
  function run() {
    clearInterval(timer);
    timer = wanted && visible && !document.hidden ? setInterval(tick, 1500) : null;
    requestAnimationFrame(draw);
  }

  function sendEmergency() {
    const waiting = sim.waiting;
    const person = sim.add("emergency", 5, 3 + Math.floor(Math.random() * 6));
    sim.updatePriorities();
    const place = inOrder().indexOf(person) + 1;
    sent = { id: person.id, place, passed: waiting + 1 - place, last: waiting + 1 };
    walkers.push({ line: 0, at: 0, speed: 0.7, once: true });
    render(true);
    run();
  }

  // ---- The board ----
  const parts = {
    clock: el("p", { class: "hero-clock" }),
    pause: el("button", { type: "button", class: "quiet", onclick: () => { wanted = !wanted; run(); render(false); } }),
    who: el("h2"), ticket: el("div", { class: "hero-ticket" }),
    sum: el("div", { class: "hero-sum" }), legend: el("ul", { class: "hero-legend" }),
    lineName: el("h3"), line: el("div", { class: "hero-line" }),
    send: el("button", { type: "button", class: "send", onclick: sendEmergency }), message: el("p", { class: "hero-message", role: "status" }),
    proof: el("div", { class: "hero-proof" }),
  };
  board.append(
    el("div", { class: "hero-top" }, parts.clock, parts.pause),
    el("div", { class: "hero-next" }, parts.ticket, el("div", {}, parts.who, parts.sum, parts.legend)),
    el("div", {}, parts.lineName, parts.line),
    el("div", { class: "hero-send" }, parts.send, parts.message),
    parts.proof);

  function render(animate) {
    const t = text(), people = inOrder(), next = people[0];
    parts.clock.textContent = t.heroClock(Math.max(0, sim.minute - 1));
    parts.pause.textContent = wanted ? t.pause : t.play;
    parts.send.textContent = t.heroSend;
    parts.message.textContent = sent ? t.heroSent(sent) : t.heroSendHint;
    parts.lineName.textContent = t.heroLine(people.length);

    parts.who.textContent = next ? t.whyNext(next.id) : t.noOne;
    parts.ticket.className = `hero-ticket ${next ? next.type : ""}`;
    parts.ticket.replaceChildren(...(next ? [el("b", {}, String(next.id)), el("span", {}, t.type[next.type])] : []));
    const score = next && SQ.explain(next, Math.max(next.arrival, sim.minute - 1), config);
    const pieces = score ? [["urgency", score.urgency], ["waiting", score.waiting + score.boost], ["service", score.service]] : [];
    parts.sum.replaceChildren(...pieces.map(([key, value]) => {
      const piece = el("i", { class: `p-${key}` });
      piece.style.flexGrow = value;
      return piece;
    }));
    parts.legend.replaceChildren(...pieces.map(([key, value]) => el("li", {}, el("i", { class: `p-${key}` }), t.heroParts[key], el("b", {}, value.toFixed(1)))));

    renderLine(people, animate, t);

    const worst = averages.arrival.emergency.average, best = averages.priority.emergency.average;
    const bar = (name, value, key) => {
      const fill = el("i", { class: key });
      fill.style.inlineSize = (value / worst) * 100 + "%";
      return el("div", {}, el("span", {}, name), el("span", { class: "hero-track" }, fill), el("b", {}, t.min(value.toFixed(1))));
    };
    parts.proof.replaceChildren(el("h3", {}, t.heroProof), bar(t.ordinary, worst, "arrival"), bar(t.smart, best, "priority"));
  }

  function renderLine(people, animate, t) {
    const before = new Map([...nodes].map(([id, node]) => [id, node.offsetLeft]));
    const room = Math.max(3, Math.floor(parts.line.clientWidth / 50));
    const shown = people.slice(0, room);
    for (const [id, node] of nodes) if (!shown.some((p) => p.id === id)) { node.remove(); nodes.delete(id); }
    shown.forEach((person, i) => {
      let node = nodes.get(person.id);
      if (!node) { node = el("span", { class: person.type }, String(person.id)); nodes.set(person.id, node); }
      node.classList.toggle("mine", sent?.id === person.id);
      node.title = t.type[person.type];
      if (parts.line.children[i] !== node) parts.line.insertBefore(node, parts.line.children[i] || null);
    });
    if (!animate || calm.matches) return;
    for (const [id, node] of nodes) {
      const from = before.get(id);
      const frames = from === undefined ? [{ opacity: 0, transform: "translateY(-1.5rem)" }, { opacity: 1, transform: "none" }]
        : from !== node.offsetLeft ? [{ transform: `translateX(${from - node.offsetLeft}px)` }, { transform: "none" }] : null;
      if (frames) node.animate(frames, { duration: 500, easing: "cubic-bezier(.3,.7,.2,1)" });
    }
  }

  // ---- People on the painted lines ----
  const walkers = [];
  for (let i = 0; i < 21; i++) walkers.push({ line: i % 3, at: ((i * 0.618) % 1), speed: 0.045 + (i % 4) * 0.008 });
  const brush = canvas.getContext("2d");
  let lines = [], colours = [], lastTime = 0, drawing = false, pointer = null;

  // Each line runs along the floor from the reading side, then turns up into the board.
  function layOut() {
    const box = section.getBoundingClientRect(), target = board.parentElement.getBoundingClientRect();
    const scale = Math.min(devicePixelRatio || 1, 2);
    canvas.width = box.width * scale;
    canvas.height = box.height * scale;
    brush.setTransform(scale, 0, 0, scale, 0, 0);
    const rtl = document.documentElement.dir === "rtl";
    const style = getComputedStyle(section);
    colours = ["--emergency", "--vip", "--regular"].map((name) => style.getPropertyValue(name));
    lines = [0, 1, 2].map((i) => {
      const floor = box.height - 84 + i * 26;
      const middle = target.left - box.left + target.width / 2;
      const turn = middle + (rtl ? 1 : -1) * (i - 1) * 26 * -1;
      return { from: rtl ? box.width + 10 : -10, floor, turn, top: target.bottom - box.top - 30, radius: 34 + (2 - i) * -8, side: rtl ? -1 : 1 };
    });
  }
  function path({ from, floor, turn, top, radius }) {
    brush.beginPath();
    brush.moveTo(from, floor);
    brush.arcTo(turn, floor, turn, top, radius);
    brush.lineTo(turn, top);
  }
  function pointOn({ from, floor, turn, top }, at) {
    const flat = Math.abs(turn - from), up = floor - top, distance = at * (flat + up);
    return distance < flat ? [from + Math.sign(turn - from) * distance, floor] : [turn, floor - (distance - flat)];
  }

  function draw(time) {
    if (drawing && time === lastTime) return;
    const passed = Math.min(0.05, (time - lastTime) / 1000 || 0);
    lastTime = time;
    brush.clearRect(0, 0, canvas.width, canvas.height);
    brush.lineWidth = 10;
    lines.forEach((line, i) => { brush.strokeStyle = colours[i]; path(line); brush.stroke(); });
    for (let i = walkers.length - 1; i >= 0; i--) {
      const walker = walkers[i];
      if (timer || walker.once) walker.at += walker.speed * passed;
      if (walker.at > 1) { if (walker.once) { walkers.splice(i, 1); continue; } walker.at = 0; }
      const [x, y] = pointOn(lines[walker.line], walker.at);
      // People step aside, off the line, when the pointer comes close.
      const near = pointer ? Math.max(0, 1 - Math.hypot(x - pointer[0], y - pointer[1]) / 90) : 0;
      walker.aside = (walker.aside || 0) + (near - (walker.aside || 0)) * 0.15;
      brush.fillStyle = "#fff";
      brush.beginPath();
      brush.arc(x, y - walker.aside * 26, walker.once ? 10 : 6.5, 0, 7);
      brush.fill();
    }
    const more = (timer || walkers.some((w) => w.once)) && !calm.matches;
    if (more && !drawing) { drawing = true; requestAnimationFrame(loop); }
    if (!more) drawing = false;
  }
  function loop(time) { if (!drawing) return; draw(time); if (drawing) requestAnimationFrame(loop); }

  // ---- The board leans towards the pointer ----
  section.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse" || calm.matches) return;
    const box = section.getBoundingClientRect();
    pointer = [event.clientX - box.left, event.clientY - box.top];
    board.style.setProperty("--ry", `${(pointer[0] / box.width - 0.5) * 9}deg`);
    board.style.setProperty("--rx", `${(0.5 - pointer[1] / box.height) * 7}deg`);
  });
  section.addEventListener("pointerleave", () => { pointer = null; board.style.removeProperty("--ry"); board.style.removeProperty("--rx"); });

  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; run(); }).observe(section);
  document.addEventListener("visibilitychange", run);
  new ResizeObserver(() => { layOut(); render(false); requestAnimationFrame(draw); }).observe(section);

  newDay(219, 34);
  return { render() { render(false); layOut(); run(); } };
};
