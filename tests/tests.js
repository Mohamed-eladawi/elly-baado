// Opens in any browser: tests/index.html
(function () {
  let failures = 0;
  const check = (name, ok) => {
    const li = document.createElement("li");
    li.textContent = (ok ? "Passed: " : "Failed: ") + name;
    if (!ok) { li.className = "bad"; failures++; }
    document.getElementById("list").append(li);
  };
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  const config = SQ.copyDefaults;

  const heap = new SQ.MaxHeap((a, b) => a > b);
  const random = SQ.createRandom(7);
  let model = [], same = true;
  for (let i = 0; i < 5000; i++) {
    if (!model.length || random.next() < 0.6) { const v = random.between(0, 500); heap.push(v); model.push(v); }
    else { model.sort((a, b) => b - a); same = same && heap.pop() === model.shift(); }
  }
  check("the heap always gives the largest item", same && heap.size === model.length);

  let sim = new SQ.Simulation(config(), 1);
  check("a new emergency scores 4.5", near(sim.add("emergency", 5, 5).priority, 4.5));

  sim = new SQ.Simulation(config(), 1);
  const late = sim.add("regular", 2, 5);
  sim.minute = 30;
  sim.updatePriorities();
  sim.updatePriorities();
  check("30 minutes scores 13.5, boosted only once", near(late.priority, 13.5) && late.boosted);
  check("the boost is announced once", sim.events.filter((e) => e.kind === "boost").length === 1);

  for (const [seed, csv] of Object.entries(CPP_DAYS)) {
    const day = new SQ.Simulation(config(), Number(seed)).runToEnd();
    const rows = day.history.map((r) =>
      [r.id, r.type, r.urgency, r.servedAt, r.counter, r.wait, r.service, r.priority.toFixed(6)].join(","));
    check(`day ${seed} matches the C++ program (${rows.length} people)`, rows.join("\n") === csv.split("\n").slice(1).join("\n"));
  }

  let conserved = true, sorted = true;
  for (let seed = 1; seed <= 50; seed++) {
    const a = new SQ.Simulation(config(), seed, "arrival").runToEnd();
    const b = new SQ.Simulation(config(), seed).runToEnd();
    const key = (s) => s.history.map((r) => `${r.id}:${r.type}:${r.service}`).sort().join();
    conserved = conserved && key(a) === key(b);
    sorted = sorted && a.history.every((r, i) => i === 0 || r.id > a.history[i - 1].id);
  }
  check("both kinds of line serve the same people", conserved);
  check("the ordinary line serves in order of arrival", sorted);

  sim = new SQ.Simulation(config(), 5);
  for (let i = 0; i < 40; i++) sim.step();
  sim.config.counters = 1;
  for (let i = 0; i < 12; i++) sim.step();
  check("closing counters lets them finish first", sim.counters.length === 1);

  const removal = new SQ.MaxHeap((a, b) => a > b);
  const values = Array.from({ length: 300 }, (_, i) => (i * 7919) % 1009);
  values.forEach((v) => removal.push(v));
  const taken = values.filter((_, i) => i % 3 === 0);
  taken.forEach((v) => removal.remove(v));
  const left = values.filter((_, i) => i % 3 !== 0).sort((a, b) => b - a);
  check("anyone can be taken out of the heap", left.every((v) => removal.pop() === v) && removal.size === 0);

  for (const key of Object.keys(SQ.SCENARIOS)) {
    let fair = true, limits = true;
    for (let seed = 1; seed <= 30; seed++) {
      const days = ["arrival", "priority"].map((policy) => {
        const day = new SQ.Simulation(SQ.applyScenario(config(), key), seed, policy);
        while (!day.finished) {
          day.step();
          const used = day.history.filter((r) => r.servedAt === day.minute - 1).map((r) => r.counter);
          day.minute--;
          if (used.some((c) => c > day.openCounters)) limits = false;
          day.minute++;
        }
        return day.history.map((r) => `${r.id}:${r.type}:${r.urgency}:${r.service}`).sort().join();
      });
      fair = fair && days[0] === days[1];
    }
    check(`situation "${key}": same people in both lines, closed counters stay closed`, fair && limits);
  }

  const auto = SQ.createChallenge("hospital", 9, "priority").runToEnd();
  const copy = SQ.createChallenge("hospital", 9, "manual");
  const order = auto.history.map((r) => r.id);
  while (copy.doorsOpen || copy.waiting > 0) {
    copy.beginMinute();
    for (const i of copy.freeCounters()) {
      if (copy.waiting === 0) break;
      const id = order[copy.history.length];
      copy.serve(SQ.TYPES.flatMap((k) => copy.queues[k].items).find((p) => p.id === id), i);
    }
    copy.minute++;
  }
  check("a player who makes the same choices gets the same score", SQ.challengeCost(copy.history) === SQ.challengeCost(auto.history));

  const results = [{ emergency: 1, longest: 30 }, { emergency: 3, longest: 20 }, { emergency: 5, longest: 10 }];
  check("the finder respects the goal", SQ.pickBest(results, 4).best === results[1] && !SQ.pickBest(results, 0.5).reached);

  const mine = SQ.unpackSettings({ scenario: "bank", uw: 0.9, counters: 2 });
  mine.merge = false;
  const link = SQ.readLink(new URL(SQ.dayLink(mine, 77)).search);
  check("a day link brings back the same day and settings", link.day === 77 && JSON.stringify(link.config) === JSON.stringify(mine));
  const bad = SQ.readLink("?day=5&scenario=__proto__&uw=99&c=abc&ar=-1&mw=Infinity");
  check("a broken link falls back to the defaults", JSON.stringify(bad.config) === JSON.stringify(SQ.copyDefaults()));
  check("impossible day numbers are ignored", ["?day=-1", "?day=1.5", "?day=", "?day=9999999999", "?x=1"].every((q) => SQ.readLink(q).day === undefined));
  const shared = SQ.readLink(new URL(SQ.challengeLink("broken", 5, 120)).search);
  check("a challenge link keeps the situation and score", shared.challenge === 5 && shared.scenario === "broken" && shared.score === 120);

  {
  const random = SQ.createRandom(5);
  let traced = true;
  for (let round = 0; round < 200; round++) {
    const real = new SQ.MaxHeap(SQ.servedBefore);
    for (let id = 1; id <= random.between(1, 14); id++) real.push({ id, arrival: 0, priority: random.between(1, 9) });
    const start = [...real.items], extra = { id: 99, arrival: 0, priority: random.between(1, 9) };
    const ids = (list) => list.map((p) => p.id).join();
    real.push(extra);
    traced = traced && ids(SQ.traceHeap(start, "push", extra).at(-1).items) === ids(real.items);
    const full = [...real.items];
    real.pop();
    traced = traced && ids(SQ.traceHeap(full, "pop").at(-1).items) === ids(real.items);
  }
  check("the drawn heap steps end like the real heap", traced);

  const tricky = SQ.parseCsv('\ufeffa;b\r\n"x;1";"say ""hi"""\r\n\r\n2;3');
  check("CSV with quotes, semicolons and empty lines", JSON.stringify(tricky) === JSON.stringify({ header: ["a", "b"], rows: [["x;1", 'say "hi"'], ["2", "3"]] }));
  const minute = (text) => SQ.readMoment(text)?.minute;
  check("arrival times in several forms", minute("9:05") === 545 && minute("2026-01-03 14:20:30") === 860 && minute("12:10 am") === 10 && minute("1:00 م") === 780 && minute("٩:٠٥") === 545
    && minute("42") === 42 && minute("25:00") === undefined && minute("soon") === undefined && SQ.readMoment("2026-01-03T08:00").day === "2026-01-03");

  const sim = new SQ.Simulation(config(), 12).runToEnd();
  const people = sim.events.filter((e) => e.kind === "arrive").map((e) => e.person);
  const table = SQ.parseCsv(SQ.toCsv(["arrival", "service", "urgency", "duration"], people.map((p) => [p.arrival, p.type, p.urgency, p.service])));
  const columns = SQ.guessColumns(table.header);
  const { days, skipped } = SQ.buildDays([...table.rows, ["x", "vip", "2", "4"]], columns, { emergency: "emergency", vip: "vip", regular: "regular" });
  const first = people[0].arrival, again = SQ.compareDays(days, config()).records.priority;
  check("a day from a CSV is served exactly like the same simulated day", skipped === 1 && again.length === sim.history.length
    && again.every((r, i) => r.id === sim.history[i].id && r.wait === sim.history[i].wait && r.servedAt + first === sim.history[i].servedAt));
  const own = SQ.applyScenario(Object.assign(config(), { counters: 5 }), "bank");
  check("a new situation keeps settings changed by hand", own.counters === 5 && SQ.applyScenario(config(), "bank").counters === 4 && SQ.applyScenario(SQ.applyScenario(config(), "bank"), "normal").counters === 3);
  // Known values of the Erlang C formula: one counter at half load waits as long as one person takes.
  check("the counter planner matches the known formula", Math.abs(SQ.waitWith(1, 6, 5) - 5) < 1e-9 && Math.abs(SQ.waitWith(2, 12, 5) - 5 / 3) < 1e-9
    && SQ.waitWith(1, 12, 5) === Infinity && SQ.countersNeeded(12, 5, 5) === 2);
  const at = (h, m) => new Date(2026, 0, 3, h, m).getTime();
  const summed = SQ.sumUp([{ joined: at(9, 0), called: at(9, 10), status: "done" }, { joined: at(11, 0), called: at(11, 20), status: "missed" }, { joined: at(11, 5), status: "waiting" }]);
  check("a place's summary", summed.people === 3 && summed.average === 15 && summed.absent === 1 && summed.busiest === 11 && JSON.stringify(summed.rows) === "[[9,1],[10,0],[11,2]]" && SQ.sumUp([]).people === 0);
  const spoken = (n, lang) => SQ.numberWords(n, lang).join(" ");
  check("spoken numbers", spoken(125, "ar") === "h1 n5 a20" && spoken(125, "en") === "h1 n20 n5" && spoken(25, "ar") === "n5 a20" && spoken(105, "ar") === "h1 a5"
    && spoken(20, "ar") === "n20" && spoken(320, "en") === "h3 n20" && spoken(400, "ar") === "h4" && spoken(12, "en") === "n12");
  const line = (id, urgency, ago) => ({ id, number: id, kind: "regular", asked: null, urgency, status: "waiting", counter: null, joined: 1e9 - ago * 60000, called: null, finished: null });
  const board = { now: 1e9, scores: [10, 7, 4], weights: [0.5, 0.3, 0.2], served: 0, tickets: [line(1, 2, 9), line(2, 5, 1), line(3, 2, 5)] };
  const one = SQ.deskAway(board, "call_next", { p_counter: 1 }, 1e9), two = SQ.deskAway(one.board, "call_next", { p_counter: 1 }, 1e9 + 60000);
  let refused = 0;
  for (const [name, args] of [["walk_in", {}], ["set_ticket", { p_id: 3, p_status: "done" }]]) try { SQ.deskAway(board, name, args, 1e9); } catch { refused++; }
  check("the desk calls people without a connection", one.board.tickets[1].status === "called" && two.board.tickets[1].status === "done" && two.board.tickets[0].status === "called"
    && two.board.served === 1 && two.changed.join() === "2,1" && board.tickets[1].status === "waiting" && refused === 2);
  const waited = SQ.beforeWait({ came: [0, 60000, 120000], went: [600000, 300000 + 60000] });
  check("the wait before Elly Baado", waited.people === 2 && waited.average === 7.5 && waited.inside === 1 && SQ.beforeWait({ came: [], went: [] }).average === null);
  const sunday = new Date(2026, 0, 4, 8, 0).getTime(), week = { days: [0, 1], from: 540, to: 660, every: 45 };
  const times = SQ.slotTimes(week, sunday, [new Date(2026, 0, 4, 9, 45).getTime()], 7).map((x) => new Date(x)).map((d) => `${d.getDay()} ${d.getHours()}:${d.getMinutes()}`);
  check("appointment times skip taken, past and closed ones", times.join() === "0 9:0,1 9:0,1 9:45" && SQ.slotTimes(week, sunday + 5400000, [], 1).length === 1);
  check("opening hours", SQ.isOpen({ open: true, hours: week }, sunday + 3600000) && !SQ.isOpen({ open: true, hours: week }, sunday) && !SQ.isOpen({ open: true, hours: week }, sunday + 3 * 3600000)
    && !SQ.isOpen({ open: true, hours: week }, sunday + 49 * 3600000) && !SQ.isOpen({ open: false }, sunday) && SQ.isOpen({ open: true }, sunday));
  const hourRow = (hour, wait, days = 5) => ({ hour, wait, days, people: 20 });
  check("the quiet hour needs enough days", SQ.quietHour([hourRow(9, 5), hourRow(11, 15), hourRow(14, 1, 2)]).hour === 9 && SQ.quietHour([hourRow(9, 5)]) === null && SQ.quietHour([hourRow(9, 5), hourRow(10, 6)]) === null);
  const kinds = { "مطعم النور": "food", "مَطْعَم الجامعة": "food", "University Cafe": "food", "صالون حلاقة": "salon", "صالــون": "salon", "Ali's Barber": "salon", "عيادة د. أحمد": "clinic", "مستشفى الجامعة": "clinic", "Dr. Smith": "clinic", "صيدلية الشفاء": "pharmacy",
    "شؤون الطلبة": "campus", "الخزنة": "campus", "كلية الهندسة": "campus", "Student affairs office": "campus", "بنك": "office", "Law office": "office", "مكتبة النور": "shop", "مكتب البريد": "office", "تجربة": null, "Nour": null, "": null };
  const wrong = Object.entries(kinds).filter(([name, kind]) => SQ.placeKind(name) !== kind).map(([name]) => `${name}: ${SQ.placeKind(name)}`);
  check(`a place is recognised from its name ${wrong.join(", ")}`, !wrong.length && SQ.placeKind("النور", [{ name: "قص شعر" }, { name: "حلاقة دقن" }]) === "salon");
  check("appointments and takeaway are recognised", SQ.byAppointment("مواعيد الدعم النفسي") && SQ.byAppointment("Counselling") && !SQ.byAppointment("مطعم النور") && SQ.toCollect("تيك أواي") && SQ.toCollect("Takeaway") && !SQ.toCollect("ترابيزة لـ4") && !SQ.toCollect(null));
  check("a shop does not see the settings for offices", !SQ.isOffice({ domain: null, group: null, help: null, services: [{ name: "Haircut", papers: [] }] })
    && [{ domain: "a.edu" }, { group: { name: "A" } }, { help: "" }, { services: [{ name: "A", papers: ["ID"] }] }].every(SQ.isOffice));
  const kept = SQ.liveOrder([{ ...line(1, 2, 9), hold: 1e9 + 1 }, line(2, 2, 5)], board, 1e9), back = SQ.liveOrder([{ ...line(1, 2, 9), hold: 1e9 }, line(2, 2, 5)], board, 1e9);
  check("someone who is late is passed over, then gets their place back", kept.map((x) => x.id).join() === "2" && back.map((x) => x.id).join() === "1,2");
  check("the calendar file does not name the place", /DTSTART:20260104T\d{6}Z/.test(SQ.calendarFile({ at: sunday, every: 45, id: "a", title: "Appointment" })) && SQ.calendarFile({ at: sunday, every: 45, id: "a", title: "Appointment" }).includes("SUMMARY:Appointment"));
  const shape = (x, path = "") => (x && typeof x === "object" ? Object.keys(x).sort().flatMap((k) => shape(x[k], `${path}.${k}`)) : [path]);
  check("both languages have the same words", shape(SQ.TEXT.en).join() === shape(SQ.TEXT.ar).join());
  check("text that looks like a formula is made safe in a CSV", SQ.toCsv(["a"], [["=1+1"], [-2]]) === "a\r\n'=1+1\r\n-2");
  }

  // The example university, kept in memory so nobody's own trial is touched.
  const realStore = SQ.store, memory = {};
  SQ.store = { get: (k) => memory[k] ?? null, set: (k, v) => { memory[k] = v; } };
  let clock = new Date(2026, 0, 4, 8, 0).getTime();
  const at = (code) => SQ.createTrial(() => clock, code), [a, b, c, d] = SQ.CAMPUS_CODES;
  const key = (answer) => /awla:(\w+)/.exec(answer.error?.message || "")?.[1];
  const names = SQ.TEXT.en.live.demo;
  at(a).seedCampus({ names: names.names, services: names.services });
  (async () => {
    const mine = (await at(a).rpc("join_queue", { p_code: a, p_asked: "regular", p_service: "Enrolment certificate" })).data;
    const late = await at(a).rpc("delay_ticket", { p_secret: mine, p_minutes: 10 }), twice = await at(a).rpc("delay_ticket", { p_secret: mine, p_minutes: 10 });
    check("running late works once for each number", !late.error && key(twice) === "delayed");
    await at(a).rpc("delay_ticket", { p_secret: mine, p_minutes: 0 });
    for (let i = 0; i < 6; i++) await at(a).rpc("call_next", { p_code: a, p_counter: 1 });
    const board = (await at(a).rpc("staff_board", { p_code: a })).data, here = board.tickets.find((x) => x.status === "called");
    const shut = await at(a).rpc("transfer_ticket", { p_id: here.id, p_to: d });
    await at(a).rpc("transfer_ticket", { p_id: here.id, p_to: b });
    const followed = (await at(a).rpc("my_ticket", { p_secret: mine })).data;
    check("a person sent to another office keeps their phone and their waiting time", key(shut) === "closed" && here.service === "Enrolment certificate" && followed.code === b && followed.moved && followed.status === "waiting" && followed.joined === here.joined && board.others.map((o) => o.code).join() === b);
    const free = (await at(c).rpc("free_slots")).data, one = (await at(c).rpc("book_slot", { p_at: free[0], p_name: "Mona" })).data;
    const taken = await at(c).rpc("book_slot", { p_at: free[0] });
    await at(c).rpc("move_booking", { p_secret: one, p_at: free[1] });
    const later = (await at(c).rpc("free_slots")).data;
    const diary = (await at(c).rpc("staff_board", {})).data.bookings, booking = diary.find((x) => x.person === "Mona");
    check("one person for each appointment, and a changed one is free again", key(taken) === "taken" && later.includes(free[0]) && !later.includes(free[1]) && booking.at === free[1] && !("secret" in booking));
    const early = await at(c).rpc("set_booking", { p_id: booking.id, p_status: "done" });
    clock = free[1] + 60000;
    await at(c).rpc("set_booking", { p_id: booking.id, p_status: "done" });
    check("a name is deleted when the visit ends", key(early) === "changed" && (await at(c).rpc("staff_board", {})).data.bookings.every((x) => x.person === null) && (await at(c).rpc("my_booking", { p_secret: one })).data.status === "done");
    const all = (await at("DEMO").rpc("group_board", { p_name: "x" })).data.places, report = (await at("DEMO").rpc("group_report")).data;
    check("the offices page and the comparison never carry names", all.length === 4 && report.length === 4 && !/person|Mona|label/.test(JSON.stringify([all, report])) && report[0].average > report[1].average);
  })().catch((error) => check(`the example university (${error.message})`, false)).finally(() => {
    SQ.store = realStore;
    document.getElementById("summary").textContent = failures ? `${failures} failed` : "All tests passed";
  });
})();
