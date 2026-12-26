// Connects the queue engine to the page.
(function () {
  const $ = (id) => document.getElementById(id);
  const el = SQ.el;
  const calm = matchMedia("(prefers-reduced-motion: reduce)");

  // ---- State ----
  const OPENING_DAY = { seed: 219, minutes: 34 };   // a busy moment to start from
  const link = SQ.readLink(location.search);
  const config = link.config || SQ.copyDefaults();
  let sim;
  let timer = null;
  let choosing = null;         // timeout between "people arrived" and "someone goes in"
  let story = null;            // what happened in the minute on screen
  let note = null;             // the person just added by hand
  let selectedId = null;       // null follows whoever is next
  let heapType = "regular";
  let showAllRecords = false;
  let addType = "emergency", addUrgency = 5;
  const shell = SQ.createShell({ onLanguage: renderLanguage });
  let t = shell.text();
  const tickets = new Map();   // person id -> ticket element

  // The engine's clock points at the minute to play next, so the page shows the
  // one just played. At the very end there is nothing left to play.
  const shownMinute = () => (choosing || sim.finished ? sim.minute : Math.max(0, sim.minute - 1));
  // Someone added by hand joins in the next minute and has not waited yet.
  const scoredAt = (person) => Math.max(person.arrival, choosing ? sim.minute : sim.minute - 1);

  // ---- The hall ----
  function ticketFor(person) {
    let ticket = tickets.get(person.id);
    if (!ticket) {
      ticket = el("button", { type: "button", class: `ticket ${person.type}` },
        el("b", {}, String(person.id)), el("span", {}));
      ticket.dataset.id = person.id;
      tickets.set(person.id, ticket);
    }
    ticket.classList.toggle("boosted", person.boosted);
    ticket.lastChild.textContent = person.priority.toFixed(1);
    ticket.title = person.boosted ? t.longWait : "";
    ticket.setAttribute("aria-label", t.ticketLabel(person, scoredAt(person) - person.arrival));
    return ticket;
  }

  function buildHall() {
    $("lanes").replaceChildren(...SQ.TYPES.map((type) => el("div", { class: `lane ${type}`, id: `lane-${type}` },
      el("div", { class: "lane-head" },
        el("h3", { class: "lane-name" }, t.type[type], el("span", { class: "count" })),
        el("button", { type: "button", class: "lane-add", "aria-label": t.addToLabel(type), onclick: () => quickAdd(type) }, t.addTo)),
      el("div", { class: "line" }))));
  }

  function renderHall(animate) {
    const before = new Map();
    if (animate && !calm.matches) for (const [id, node] of tickets) if (node.isConnected) before.set(id, node.getBoundingClientRect());

    const next = sim.peek();
    const present = new Set();
    for (const type of SQ.TYPES) {
      const lane = $(`lane-${type}`), line = lane.querySelector(".line");
      const people = sim.queues[type].sorted();
      lane.querySelector(".count").textContent = people.length;
      const ticketSpace = innerWidth < 720 ? 66 : 78;
      const room = Math.max(1, Math.floor(line.clientWidth / ticketSpace));
      const shown = people.slice(0, people.length > room ? room - 1 : room);
      const nodes = shown.map((person) => {
        const ticket = ticketFor(person);
        ticket.classList.toggle("next", person === next);
        ticket.classList.toggle("selected", person.id === selectedId);
        ticket.disabled = false;
        present.add(person.id);
        return ticket;
      });
      const hidden = people.length - shown.length;
      if (hidden > 0) nodes.push(el("span", { class: "more", "aria-label": t.moreLabel(hidden), title: t.moreLabel(hidden) }, t.more(hidden)));
      if (people.length === 0) nodes.push(el("span", { class: "nobody" }, t.noOne));
      syncChildren(line, nodes);
    }

    const now = shownMinute();
    syncCounters();
    sim.counters.forEach((counter, i) => {
      const box = $("counters").children[i];
      const left = counter.freeAt - now;
      const busy = counter.person && left > 0;
      box.classList.toggle("busy", Boolean(busy));
      box.classList.toggle("closed", !busy && i >= sim.openCounters);
      box.querySelector("h3").textContent = t.counter(i + 1);
      box.querySelector("p").textContent = busy ? t.left(left) : i >= sim.openCounters ? t.closed : t.free;
      box.querySelector(".fill").style.inlineSize = busy ? (1 - left / counter.person.service) * 100 + "%" : "0";
      const nodes = [];
      if (busy) {
        const ticket = ticketFor(counter.person);
        ticket.classList.remove("next", "selected");
        ticket.disabled = true;
        ticket.setAttribute("aria-label", `${counter.person.id}`);
        present.add(counter.person.id);
        nodes.push(ticket);
      }
      syncChildren(box.querySelector(".window"), nodes);
    });

    for (const [id, node] of tickets) if (!present.has(id)) { node.remove(); tickets.delete(id); }

    if (!animate || calm.matches) return;
    const duration = Math.min(450, Number($("speed").value) * 0.7);
    for (const [id, node] of tickets) {
      const from = before.get(id), to = node.getBoundingClientRect();
      if (!from) node.animate([{ opacity: 0, transform: "scale(.7)" }, { opacity: 1, transform: "none" }], { duration, easing: "ease-out" });
      else if (from.left !== to.left || from.top !== to.top) {
        node.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` }, { transform: "none" }],
          { duration, easing: "cubic-bezier(.3,.7,.2,1)" });
      }
    }
  }

  // Moves only what changed, so a focused ticket keeps its focus.
  function syncChildren(parent, nodes) {
    [...parent.children].forEach((child) => { if (!nodes.includes(child)) child.remove(); });
    nodes.forEach((node, i) => { if (parent.children[i] !== node) parent.insertBefore(node, parent.children[i] || null); });
  }

  function syncCounters() {
    const box = $("counters");
    while (box.children.length > sim.counters.length) box.lastChild.remove();
    while (box.children.length < sim.counters.length) {
      box.append(el("div", { class: "counter" }, el("h3"), el("div", { class: "window" }),
        el("div", { class: "progress" }, el("div", { class: "fill" })), el("p")));
    }
  }

  function renderBoard() {
    const stats = SQ.waitStats(sim.history);
    $("s-minute").textContent = shownMinute();
    $("s-waiting").textContent = sim.waiting;
    $("s-served").textContent = stats.count;
    $("s-average").textContent = t.min(stats.average.toFixed(1));
    $("play").textContent = timer ? t.pause : t.play;
    $("play").disabled = $("step").disabled = sim.finished;
    $("hall-status").classList.toggle("note", Boolean(note));
    $("hall-status").textContent = note ? t.added(note.person, note.place, note.total) : sim.finished ? t.done : sim.doorsOpen ? [t.scenarioNote[config.scenario], t.open(config.duration)].filter(Boolean).join(" ") : t.closing;
  }

  // ---- The minute, step by step ----
  // Remembers who led before anyone was sent in, because they leave the line.
  function beginMinute() {
    sim.beginMinute();
    const best = sim.peek();
    story = { minute: sim.minute, best: best && { id: best.id, priority: best.priority } };
  }

  function renderStory() {
    const now = sim.events.filter((e) => e.minute === story?.minute);
    const text = { surge: (e) => t.evSurge(e.count), closed: (e) => t.evClosed(e.count), reopened: (e) => t.evReopened(e.count),
      boost: (e) => t.evBoost(e.person), merge: (e) => t.evMerge(e.count) };
    const say = (...kinds) => now.filter((e) => kinds.includes(e.kind)).map((e) => text[e.kind](e));
    const arrived = now.filter((e) => e.kind === "arrive").map((e) => e.person);
    const served = now.filter((e) => e.kind === "serve").map((e) => t.storyServed(e.record));
    const nobody = sim.freeCounters().length > 0 ? t.storyIdle : t.storyBusy;
    const lines = [
      [...say("surge", "closed", "reopened"), arrived.length ? t.storyArrived(arrived) : t.storyNobody],
      [...say("merge", "boost"), story?.best ? t.storyBest(story.best) : t.storyEmpty],
      choosing ? [t.storyWait] : served.length ? served : [nobody],
    ];
    $("story").replaceChildren(...lines.map((parts, i) =>
      el("li", { class: (i === 2) === Boolean(choosing) ? "" : "now" }, el("b", {}, t.story[i]), ...parts.map((part) => el("span", {}, part)))));
  }

  // ---- Under the hall ----
  function findWaiting(id) {
    for (const type of SQ.TYPES) {
      const person = sim.queues[type].items.find((p) => p.id === id);
      if (person) return person;
    }
    return undefined;
  }

  function renderWhy() {
    const next = sim.peek();
    const person = (selectedId !== null && findWaiting(selectedId)) || next;
    if (!person || person.id !== selectedId) selectedId = null;
    if (!person) {
      $("why-title").textContent = t.whyEmpty;
      $("why").replaceChildren(el("p", { class: "empty" }, t.whyEmptyText));
      return;
    }
    const parts = SQ.explain(person, scoredAt(person), config);
    const row = (label, value, cls = "") => el("tr", { class: cls }, el("td", {}, label), el("td", {}, value.toFixed(2)));
    $("why-title").textContent = person === next ? t.whyNext(person.id) : t.whyOther(person.id);
    $("why").replaceChildren(
      el("table", { class: "sum" }, el("tbody", {},
        row(t.pUrgency(person, config), parts.urgency),
        row(t.pWaiting(parts.wait, config), parts.waiting),
        row(t.pService(person, config), parts.service),
        parts.over > 0 ? row(t.pBoost(parts.over, config), parts.boost) : null,
        row(t.total, parts.total, "total"))),
      selectedId === null ? el("p", { class: "hint" }, t.whyHint)
        : el("button", { type: "button", class: "quiet", onclick: () => { selectedId = null; renderHall(false); renderWhy(); } }, t.backToNext));
  }

  function renderLog() {
    const text = { arrive: (e) => t.evArrive(e.person), serve: (e) => t.evServe(e.person, e.record), boost: (e) => t.evBoost(e.person), merge: (e) => t.evMerge(e.count),
      surge: (e) => t.evSurge(e.count), closed: (e) => t.evClosed(e.count), reopened: (e) => t.evReopened(e.count) };
    const recent = sim.events.slice(-7).reverse();
    $("log").replaceChildren(...(recent.length ? recent.map((e) => el("li", { class: e.kind }, el("b", {}, String(e.minute)), el("span", {}, text[e.kind](e))))
      : [el("li", { class: "empty" }, t.logEmpty)]));
  }

  function radios(container, name, options, value, onChange) {
    container.replaceChildren(...options.map(([key, label, cls = ""]) => {
      const input = el("input", { type: "radio", name, value: key, checked: String(key) === String(value) });
      input.addEventListener("change", () => onChange(key));
      return el("label", { class: cls }, input, el("span", {}, label));
    }));
  }

  function renderAddForm() {
    radios($("add-type"), "type", SQ.TYPES.map((k) => [k, t.type[k], k]), addType, (v) => { addType = v; renderPreview(); });
    radios($("add-urgency"), "urgency", [1, 2, 3, 4, 5].map((n) => [n, String(n)]), addUrgency, (v) => { addUrgency = Number(v); renderPreview(); });
    renderPreview();
  }

  function renderPreview() {
    const person = { id: sim.nextId, type: addType, urgency: addUrgency, arrival: sim.minute };
    person.priority = SQ.explain(person, sim.minute, config).total;
    // Everyone else will also be a minute older when the next choice is made.
    const ahead = SQ.TYPES.flatMap((k) => sim.queues[k].items)
      .filter((p) => SQ.servedBefore({ ...p, priority: SQ.explain(p, sim.minute, config).total }, person)).length;
    $("add-preview").textContent = t.preview(person.priority.toFixed(1), ahead);
  }

  // ---- Comparison ----
  let compareTimer;
  function renderComparison() {
    const result = SQ.compare(config);
    $("compare-text").textContent = t.compareText(result.arrival, result.priority);
    SQ.drawComparison($("compare-chart"), result, t);
  }

  // ---- Settings ----
  const SETTINGS = {
    weights: ["urgencyWeight", "waitingWeight", "serviceWeight", "emergency", "vip", "regular"],
    fairness: ["maxWait", "boost", "merge", "mergeThreshold"],
    hall: ["arrivalRate", "counters"],
  };
  const RANGE = Object.fromEntries(Object.values(SQ.RANGES).map(([key, ...range]) => [key, range]));
  const holder = (key) => SQ.holderOf(config, key);
  const settingText = (key) => {
    const value = holder(key)[key];
    if (key === "maxWait") return t.min(value);
    if (key === "mergeThreshold") return t.peopleUnit(value);
    return String(value);
  };

  function renderSettings() {
    $("settings-form").replaceChildren(...Object.entries(SETTINGS).map(([group, rows]) =>
      el("fieldset", {}, el("legend", {}, t.groups[group]), ...rows.map((key) => {
        if (key === "merge") {
          const box = el("input", { type: "checkbox", checked: config.merge });
          box.addEventListener("change", () => { config.merge = box.checked; settingsChanged(); });
          return el("label", { class: "check" }, box, el("span", {}, t.set.merge));
        }
        const [min, max, step] = RANGE[key];
        const output = el("output", {}, settingText(key));
        const slider = el("input", { type: "range" });
        Object.assign(slider, { min, max, step });
        slider.value = holder(key)[key];
        slider.addEventListener("input", () => {
          holder(key)[key] = Number(slider.value);
          output.textContent = settingText(key);
          settingsChanged();
        });
        return el("label", { class: "slider" }, el("span", {}, t.set[key]), output, slider);
      }))));
  }

  function renderServices() {
    radios($("service-set"), "service-set", Object.keys(t.services).map((k) => [k, t.services[k][0]]), config.service, (key) => {
      // Scores set by hand stay. Untouched ones follow the new names.
      const before = SQ.SERVICE_SCORES[config.service], untouched = before && SQ.TYPES.every((type, i) => config.scores[type] === before[i]);
      config.service = key;
      if (untouched) SQ.SERVICE_SCORES[key]?.forEach((score, i) => { config.scores[SQ.TYPES[i]] = score; });
      servicesChanged();
      settingsChanged();
      $("service-set").querySelector(":checked").focus();
    });
    $("service-names").replaceChildren(...(config.service !== "custom" ? [] : SQ.TYPES.map((type, i) => {
      const input = el("input", { type: "text", maxLength: 24, value: SQ.customNames[i], placeholder: t.services.mixed[i + 1] });
      input.setAttribute("aria-label", `${t.servicesTitle} ${i + 1}`);
      input.addEventListener("change", () => { SQ.customNames[i] = input.value.trim(); servicesChanged(); });
      return el("label", { class: `field ${type}` }, input);
    })));
  }
  function servicesChanged() {
    SQ.serviceInUse = config.service;
    saveSettings();
    renderLanguage();
  }
  // Settings stay as the visitor left them until they press reset.
  function saveSettings() {
    SQ.store.set("settings", JSON.stringify({ ...SQ.packSettings(config), svc: config.service, names: SQ.customNames }));
  }
  // A link brings its own settings. They are only kept if the visitor changes something.
  function restoreSettings() {
    let saved = null;
    try { saved = JSON.parse(SQ.store.get("settings")); } catch { /* not ours */ }
    if (Array.isArray(saved?.names)) SQ.customNames = [0, 1, 2].map((i) => String(saved.names[i] ?? "").slice(0, 24));
    if (saved && !link.config) {
      Object.assign(config, SQ.unpackSettings(saved));
      if (saved.svc === "custom") config.service = "custom";
    }
    SQ.serviceInUse = config.service;
  }

  function settingsChanged(keepFinder = false) {
    saveSettings();
    if (!keepFinder) finder.clear();
    race.reset();
    rescore();
    sim.resizeCounters();
    renderSimulation(true);
    clearTimeout(compareTimer);
    compareTimer = setTimeout(renderComparison, 150);
  }

  function rescore() {
    for (const type of SQ.TYPES) sim.queues[type].updateAll((person) => sim.score(person, scoredAt(person)));
  }

  // Replaces every setting at once and starts the day again.
  function useConfig(newConfig, seed = sim.seed) {
    const wasPlaying = Boolean(timer);
    Object.assign(config, newConfig);
    if (SQ.serviceInUse !== config.service) servicesChanged();
    newDay(seed);
    renderSettings();
    renderSituations();
    settingsChanged();
    if (wasPlaying) start();
  }

  function renderSituations() {
    radios($("situation"), "situation", Object.keys(SQ.SCENARIOS).map((k) => [k, t.scenario[k]]), config.scenario,
      (key) => useConfig(SQ.applyScenario({ ...config }, key)));
  }

  // ---- The other parts of the page ----
  const text = () => t;
  const hero = SQ.createHero({ section: $("top"), board: $("hero-board"), canvas: document.querySelector(".hero canvas"), text });
  const guide = SQ.createGuide({
    button: $("guide-button"), panel: $("guide"), text, onStart() { stop(); renderBoard(); $("hall").scrollIntoView({ block: "start" }); },
    steps: ["#lanes", ".ticket.next", "#counters", ".lane-add", "#story"],
  });
  const heapLab = SQ.createHeapLab({ root: $("heap-view"), text });
  const dataView = SQ.createDataView({ root: $("data-view"), text, getConfig: () => config });
  const race = SQ.createRaceView({ root: $("race"), text, getDay: () => ({ config, seed: sim.seed }) });
  const finder = SQ.createFinderView({
    root: $("finder"), text, getConfig: () => config,
    onUse(settings) { Object.assign(config, settings); renderSettings(); settingsChanged(true); },
  });
  const account = SQ.createAccountView({
    button: $("account-button"), dialog: $("account"), text,
    getSettings: () => SQ.packSettings(config), useSettings: (packed) => useConfig(SQ.unpackSettings(packed)),
  });
  const challenge = SQ.createChallengeView({
    root: $("challenge-view"), text,
    async onResult(result) {
      const saved = await account.saveResult(result);
      if (saved !== null) challenge.showSaved(saved ? "resultSaved" : "resultNotSaved");
    },
  });

  // ---- Heap and report ----
  function renderHeap() {
    heapLab.follow(sim.queues[heapType].items);
  }

  function selectedRecords() {
    const type = $("report-type").value || "all", sort = $("report-sort").value || "servedAt";
    const rows = sim.history.filter((r) => type === "all" || r.type === type);
    return sort === "servedAt" ? rows.reverse() : rows.sort((a, b) => b[sort] - a[sort]);
  }

  function renderReport() {
    const rows = selectedRecords(), shown = showAllRecords ? rows : rows.slice(0, 8);
    const columns = Object.keys(t.cols);
    $("report-text").textContent = sim.history.length ? t.reportText(SQ.waitStats(sim.history)) : t.reportEmpty;
    $("report-table").replaceChildren(
      el("thead", {}, el("tr", {}, ...columns.map((c) => el("th", {}, t.cols[c])))),
      el("tbody", {}, ...shown.map((r) => el("tr", {}, ...columns.map((c) =>
        c === "type" ? el("td", {}, el("i", { class: `dot ${r.type}` }), t.type[r.type])
          : el("td", {}, c === "priority" ? r.priority.toFixed(1) : String(r[c])))))));
    $("report-table").hidden = rows.length === 0;
    $("csv").disabled = rows.length === 0;
    $("report-basira").hidden = rows.length === 0;
    $("report-more").hidden = rows.length <= 8;
    $("report-more").textContent = showAllRecords ? t.showLess : t.showAll(rows.length);
  }

  function reportCsv() {
    const columns = ["number", "service", "urgency", "arrived_minute", "served_minute", "wait_minutes", "service_minutes", "counter", "score"];
    const rows = selectedRecords().map((r) => [r.id, t.type[r.type], r.urgency, r.servedAt - r.wait, r.servedAt, r.wait, r.service, r.counter, Number(r.priority.toFixed(2))]);
    return { name: "elly-baado-report.csv", text: SQ.toCsv(columns, rows) };
  }

  // ---- Running ----
  function renderSimulation(animate) {
    renderHall(animate);
    renderBoard();
    renderStory();
    renderWhy();
    renderLog();
    renderPreview();
    renderHeap();
    renderReport();
  }

  // Arrivals first, then a pause to read them, then someone goes in.
  function playMinute() {
    endMinute();
    note = null;
    beginMinute();
    const pause = Math.min(1100, Number($("speed").value) * 0.45);
    if (pause < 300) { sim.endMinute(); afterMinute(); return; }
    choosing = setTimeout(() => { endMinute(); afterMinute(); }, pause);
    renderSimulation(true);
  }
  function endMinute() {
    if (!choosing) return;
    clearTimeout(choosing);
    choosing = null;
    sim.endMinute();
  }
  function afterMinute() {
    if (sim.finished) stop();
    renderSimulation(true);
  }

  function start() {
    clearInterval(timer);
    timer = setInterval(playMinute, Number($("speed").value));
    playMinute();
  }
  function stop() {
    clearInterval(timer);
    timer = null;
    if (choosing) { endMinute(); renderSimulation(true); }
  }

  function addPerson(type, urgency) {
    const person = sim.add(type, urgency, 3 + Math.floor(Math.random() * 6));
    sim.score(person, scoredAt(person));
    const line = SQ.TYPES.flatMap((k) => sim.queues[k].items);
    note = { person, place: line.filter((p) => p !== person && SQ.servedBefore(p, person)).length + 1, total: line.length };
    selectedId = person.id;
    renderSimulation(true);
  }
  function quickAdd(type) {
    const roll = Math.random();
    addPerson(type, type === "emergency" ? 4 + Math.floor(roll * 2) : 1 + Math.floor(roll * 4));
  }

  function newDay(seed, minutes = 0) {
    stop();
    sim = new SQ.Simulation(config, seed);
    story = note = null;
    for (let i = 0; i < minutes; i++) { beginMinute(); sim.endMinute(); }
    selectedId = null;
    showAllRecords = false;
    for (const ticket of tickets.values()) ticket.remove();
    tickets.clear();
  }

  function renderLanguage() {
    t = shell.apply();
    const options = (select, entries) => {
      const value = select.value;
      select.replaceChildren(...entries.map(([k, label]) => el("option", { value: k }, label)));
      if (value) select.value = value;
    };
    options($("report-type"), ["all", ...SQ.TYPES].map((k) => [k, t.type[k]]));
    options($("report-sort"), Object.entries(t.sorts));
    const speed = $("speed").value || (t.speeds[SQ.store.get("speed")] ? SQ.store.get("speed") : "2800");
    options($("speed"), Object.entries(t.speeds));
    $("speed").value = speed;
    radios($("heap-type"), "heap", SQ.TYPES.map((k) => [k, t.type[k], k]), heapType, (v) => { heapType = v; heapLab.release(); renderHeap(); });
    buildHall();
    renderAddForm();
    $("report-basira").replaceChildren(SQ.basiraButton(t, reportCsv));
    renderSituations();
    renderServices();
    renderSettings();
    renderComparison();
    renderSimulation(false);
    for (const part of [challenge, finder, account, heapLab, dataView]) part.render();
    race.render();
    hero.render();
    guide.render();
  }

  // Marks the section being read in the menu.
  const menu = new Map([...document.querySelectorAll(".site-header nav a")].map((a) => [a.hash.slice(1), a]));
  const spy = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      const id = target.id === "hall" ? "hall-section" : target.id, item = menu.get(id);
      if (isIntersecting) {
        shell.markSection(id);
        for (const other of menu.values()) other.removeAttribute("aria-current");
        item?.setAttribute("aria-current", "true");
        if (item) item.parentElement.scrollTo({ left: item.offsetLeft - item.parentElement.clientWidth / 2 + item.offsetWidth / 2, behavior: "smooth" });
      }
    }
  }, { rootMargin: "-30% 0px -69% 0px" });
  document.querySelectorAll("main > section").forEach((node) => spy.observe(node));

  // ---- Events ----
  $("play").addEventListener("click", () => { if (timer) { stop(); renderBoard(); } else start(); });
  $("step").addEventListener("click", () => { stop(); playMinute(); });
  $("speed").addEventListener("change", () => { SQ.store.set("speed", $("speed").value); if (timer) { clearInterval(timer); timer = setInterval(playMinute, Number($("speed").value)); } });
  $("new-day").addEventListener("click", () => {
    const wasPlaying = Boolean(timer);
    newDay(SQ.randomSeed());
    renderSimulation(false);
    race.reset();
    if (wasPlaying) start();
  });
  $("lanes").addEventListener("click", (event) => {
    const ticket = event.target.closest(".ticket");
    if (!ticket) return;
    selectedId = Number(ticket.dataset.id);
    renderHall(false);
    renderWhy();
  });
  $("add-form").addEventListener("submit", (event) => {
    event.preventDefault();
    addPerson(addType, addUrgency);
  });
  $("reset").addEventListener("click", () => {
    Object.assign(config, SQ.copyDefaults());
    servicesChanged();
    renderSettings();
    settingsChanged();
  });
  $("copy-day").addEventListener("click", () => SQ.copyLink(SQ.dayLink(config, sim.seed), $("copy-day"), t));
  $("report-type").addEventListener("change", () => { showAllRecords = false; renderReport(); });
  $("report-sort").addEventListener("change", renderReport);
  $("report-more").addEventListener("click", () => { showAllRecords = !showAllRecords; renderReport(); });
  $("csv").addEventListener("click", () => { const { name, text: csv } = reportCsv(); SQ.download(name, csv); });
  let resizeTimer, lastWidth = innerWidth;
  function resized() {
    if (innerWidth === lastWidth) return;   // phones also report the address bar moving
    lastWidth = innerWidth;
    renderHall(false);
    race.render();
    finder.render();
  }
  addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(resized, 100); });

  restoreSettings();
  if (link.day !== undefined) newDay(link.day);
  else newDay(OPENING_DAY.seed, OPENING_DAY.minutes);
  race.reset();
  renderLanguage();
  if (link.challenge !== undefined) {
    challenge.open(link);
    $("challenge").scrollIntoView();
  }
  if (new URLSearchParams(location.search).get("play") === "daily") {
    challenge.daily();
    $("challenge").scrollIntoView();
  }
  SQ.connectAccounts().then(account.use).catch(() => { /* the page works without accounts */ });
  document.fonts?.ready.then(() => renderHall(false));
})();
