// Runs both lines on a real day from a CSV: who came when, for what, and how
// long they took. The file is read here and never sent anywhere.
window.SQ = window.SQ || {};

// A simulation whose people come from a list instead of the random generator.
SQ.RecordedDay = class extends SQ.Simulation {
  constructor(config, people, policy) {
    super({ ...config, scenario: "normal" }, 1, policy);
    this.people = [...people].sort((a, b) => a.arrival - b.arrival);
    this.last = this.people.at(-1).arrival;
    this.come = 0;
  }
  get doorsOpen() { return this.people === undefined || this.minute <= this.last; }
  arrivals() {
    while (this.come < this.people.length && this.people[this.come].arrival <= this.minute) {
      const { type, urgency, service } = this.people[this.come++];
      this.add(type, urgency, service);
    }
  }
};

SQ.parseCsv = function (text) {
  const clean = text.replace(/^\ufeff/, "");
  const firstLine = clean.slice(0, clean.search(/[\r\n]|$/));
  const comma = [",", ";", "\t"].reduce((a, b) => (firstLine.split(b).length > firstLine.split(a).length ? b : a));
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (clean[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === comma) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && clean[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  const filled = rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
  return { header: filled[0] || [], rows: filled.slice(1) };
};

const latinDigits = (text) => text.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d));

// "9:05", "9:05 PM", "2026-01-03 14:20" or a plain minute number.
SQ.readMoment = function (raw) {
  const text = latinDigits(raw);
  const clock = text.match(/(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(am|pm|ص|م)?/i);
  if (clock) {
    let hour = Number(clock[1]);
    const half = clock[3]?.toLowerCase();
    if (hour > 23 || Number(clock[2]) > 59) return null;
    if ((half === "pm" || half === "م") && hour < 12) hour += 12;
    if ((half === "am" || half === "ص") && hour === 12) hour = 0;
    return { day: text.slice(0, clock.index).replace(/[T\s]+$/, ""), minute: hour * 60 + Number(clock[2]) };
  }
  const minute = Number(text);
  return text !== "" && Number.isFinite(minute) && minute >= 0 ? { day: "", minute: Math.floor(minute) } : null;
};

SQ.guessColumns = function (header) {
  const words = {
    arrival: /arriv|check.?in|time.?in|وصول|حضور/i, type: /type|service$|category|triage|class|نوع|الخدمة$|فئة/i,
    urgency: /urgen|priorit|severity|استعجال|أولوية|خطورة/i, service: /duration|service.*(time|min)|minutes|مدة|وقت الخدمة/i,
  };
  const guess = {};
  for (const [key, pattern] of Object.entries(words)) {
    const i = header.findIndex((name, n) => pattern.test(name) && !Object.values(guess).includes(n));
    guess[key] = i;
  }
  if (guess.arrival < 0) guess.arrival = header.findIndex((name, n) => /time|وقت|date|تاريخ/i.test(name) && !Object.values(guess).includes(n));
  return guess;
};

// Turns rows into days of people. Rows that cannot be read are counted, not guessed.
SQ.buildDays = function (rows, columns, kinds) {
  const days = new Map();
  let skipped = 0;
  for (const row of rows) {
    const moment = SQ.readMoment(row[columns.arrival] ?? "");
    const service = Number(latinDigits(row[columns.service] ?? ""));
    const urgency = columns.urgency < 0 ? 3 : Number(latinDigits(row[columns.urgency] ?? ""));
    const type = columns.type < 0 ? "regular" : kinds[row[columns.type]];
    if (!moment || !type || !(service > 0 && service <= 600) || !(urgency >= 1 && urgency <= 5)) { skipped++; continue; }
    if (!days.has(moment.day)) days.set(moment.day, []);
    days.get(moment.day).push({ arrival: moment.minute, type, urgency, service: Math.max(1, Math.round(service)) });
  }
  // Start each day when its first person comes.
  for (const people of days.values()) {
    const first = Math.min(...people.map((p) => p.arrival));
    for (const person of people) person.arrival -= first;
  }
  return { days: [...days.values()], skipped };
};

SQ.compareDays = function (days, config) {
  const result = {}, records = {};
  for (const policy of ["arrival", "priority"]) {
    records[policy] = days.flatMap((people, day) => new SQ.RecordedDay(config, people, policy).runToEnd().history.map((r) => ({ ...r, day: day + 1 })));
    result[policy] = { all: SQ.waitStats(records[policy]) };
    for (const type of SQ.TYPES) result[policy][type] = SQ.waitStats(records[policy].filter((r) => r.type === type));
  }
  return { result, records };
};

SQ.sampleCsv = function (t) {
  const config = { ...SQ.copyDefaults(), arrivalRate: 0.6 };
  const rows = [];
  [3, 8].forEach((seed, d) => {
    const day = new SQ.Simulation(config, seed);
    day.runToEnd();
    for (const { kind, person } of day.events) {
      if (kind !== "arrive") continue;
      const at = 9 * 60 + person.arrival;
      rows.push([`2026-01-0${d + 4} ${String(Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`, t.type[person.type], person.urgency, person.service]);
    }
  });
  return SQ.toCsv(["arrival", "service", "urgency", "duration"], rows);
};

SQ.createDataView = function ({ root, text, getConfig }) {
  const el = SQ.el, MAX_ROWS = 20000;
  let file = null, columns = null, kinds = {}, counters = 3, error = null, outcome = null;

  function load(name, content) {
    outcome = error = null;
    const { header, rows } = SQ.parseCsv(content);
    if (header.length < 2 || rows.length === 0) { file = null; error = "empty"; render(); return; }
    if (rows.length > MAX_ROWS) { file = null; error = "big"; render(); return; }
    file = { name, header, rows };
    columns = SQ.guessColumns(header);
    guessKinds();
    render();
    if (columns.arrival >= 0 && columns.service >= 0) compare();
  }
  async function read(picked) {
    if (!picked) return;
    if (picked.size > 10 * 1024 * 1024) { file = null; error = "big"; render(); return; }
    load(picked.name, await picked.text());
  }

  // The most common values go to the three lines by meaning if the words are known, else in order.
  function guessKinds() {
    kinds = {};
    if (columns.type < 0) return;
    const names = SQ.TYPES.map((k) => [text().type[k].toLowerCase(), k]);
    const known = { emergency: /emerg|critical|urgent care|red|طوارئ|حرج/i, vip: /vip|urgent|priority|appoint|yellow|مستعجل|موعد|حجز/i };
    for (const value of kindValues()) {
      const exact = names.find(([name]) => name === value.toLowerCase());
      kinds[value] = exact ? exact[1] : known.emergency.test(value) ? "emergency" : known.vip.test(value) ? "vip" : "regular";
    }
  }
  const kindValues = () => [...new Set(file.rows.map((r) => r[columns.type]).filter(Boolean))].slice(0, 12);

  function compare() {
    const { days, skipped } = SQ.buildDays(file.rows, columns, kinds);
    error = days.length ? null : "unreadable";
    outcome = days.length ? { ...SQ.compareDays(days, { ...getConfig(), counters }), skipped, days: days.length } : null;
    render();
  }

  function csv() {
    const t = text(), rows = [];
    for (const policy of ["arrival", "priority"]) {
      for (const r of outcome.records[policy]) rows.push([policy === "arrival" ? t.ordinary : t.smart, r.day, r.id, t.type[r.type], r.urgency, r.servedAt - r.wait, r.wait, r.service, r.counter]);
    }
    return { name: "elly-baado-comparison.csv", text: SQ.toCsv(["queue", "day", "number", "service", "urgency", "arrived_minute", "wait_minutes", "service_minutes", "counter"], rows) };
  }

  function render() {
    const t = text();
    const input = el("input", { type: "file", accept: ".csv,text/csv", hidden: true });
    input.addEventListener("change", () => read(input.files[0]));
    const drop = el("div", { class: "drop" },
      el("button", { type: "button", class: "primary", onclick: () => input.click() }, t.dataPick), input,
      el("button", { type: "button", onclick: () => load(t.dataSampleName, SQ.sampleCsv(t)) }, t.dataSample),
      el("button", { type: "button", class: "quiet", onclick: () => SQ.download("elly-baado-example.csv", SQ.sampleCsv(t)) }, t.dataTemplate),
      el("p", { class: "hint" }, t.dataHint));
    drop.addEventListener("dragover", (event) => { event.preventDefault(); drop.classList.add("over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", (event) => { event.preventDefault(); drop.classList.remove("over"); read(event.dataTransfer.files[0]); });
    const nodes = [drop];
    if (error) nodes.push(el("p", { class: "message bad", role: "alert" }, t.dataErrors[error]));
    if (file) nodes.push(renderMapping(t));
    const chart = outcome && el("figure", { class: "data-chart" });
    if (outcome) {
      nodes.push(el("div", { class: "data-result" },
        el("h3", {}, t.dataResult(file.name, outcome.result.arrival.all.count, outcome.days)),
        el("p", {}, t.compareText(outcome.result.arrival, outcome.result.priority)),
        outcome.skipped ? el("p", { class: "message bad" }, t.dataSkipped(outcome.skipped)) : null,
        chart,
        SQ.basiraButton(t, csv, "primary")));
    }
    root.replaceChildren(...nodes);
    if (outcome) SQ.drawComparison(chart, outcome.result, t);
  }

  function renderMapping(t) {
    const pick = (label, options, value, onChange) => {
      const select = el("select", {}, ...options.map(([v, name]) => el("option", { value: v }, name)));
      select.value = value;
      select.addEventListener("change", () => { onChange(select.value); outcome = null; render(); });
      return el("label", {}, el("span", {}, label), select);
    };
    const names = file.header.map((name, i) => [i, name || `${i + 1}`]);
    const fields = ["arrival", "service", "type", "urgency"].map((key) => pick(t.dataColumns[key], [[-1, t.dataNone], ...names], columns[key],
      (v) => { columns[key] = Number(v); if (key === "type") guessKinds(); }));
    const go = el("button", { type: "button", class: outcome ? "" : "primary", disabled: columns.arrival < 0 || columns.service < 0, onclick: compare }, t.dataCompare);
    return el("div", { class: "mapping" },
      el("fieldset", {}, el("legend", {}, t.dataMap), ...fields,
        pick(t.set.counters, [1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => [n, n]), counters, (v) => { counters = Number(v); })),
      columns.type >= 0 ? el("fieldset", {}, el("legend", {}, t.dataKinds),
        ...kindValues().map((value) => pick(value, SQ.TYPES.map((k) => [k, t.type[k]]), kinds[value] || "regular", (v) => { kinds[value] = v; }))) : null,
      go);
  }

  return { render };
};
