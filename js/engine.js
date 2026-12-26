// The queue rules. No page code here: this file mirrors the C++ classes in
// cpp/src, and web/tests checks that both give the same results.
window.SQ = window.SQ || {};

SQ.TYPES = ["emergency", "vip", "regular"];

SQ.DEFAULTS = {
  urgencyWeight: 0.5,
  waitingWeight: 0.3,
  serviceWeight: 0.2,
  scores: { emergency: 10, vip: 8, regular: 5 },
  maxWait: 25,          // minutes before the fairness boost starts
  boost: 0.5,           // boost for each minute over the limit
  merge: true,
  mergeThreshold: 8,    // Regular queue length that counts as "long"
  duration: 120,        // minutes during which people arrive
  arrivalRate: 0.6,     // people per minute
  counters: 3,
  scenario: "normal",
  service: "mixed",     // which names the three lines carry
};

// Scores that go with each set of names. "custom" keeps the visitor's own.
SQ.SERVICE_SCORES = { mixed: [10, 8, 5], clinic: [10, 7, 4], office: [10, 7, 5] };

// Situations that change the day. Times are fractions of the day, so they also
// fit the 30 minute challenge. The C++ program only has the normal day.
SQ.SCENARIOS = {
  normal: { settings: {} },
  hospital: { settings: { arrivalRate: 0.5 }, surge: { at: 1 / 3, count: 8 } },
  bank: { settings: { counters: 4 }, rush: { from: 1 / 4, to: 1 / 2, times: 2 } },
  broken: { settings: { arrivalRate: 0.45 }, closed: { from: 1 / 4, to: 1 / 2, open: 1 } },
};

SQ.applyScenario = function (config, key) {
  const preset = (name) => ({ arrivalRate: SQ.DEFAULTS.arrivalRate, counters: SQ.DEFAULTS.counters, ...SQ.SCENARIOS[name].settings });
  const before = preset(config.scenario), after = preset(key);
  // A value the visitor changed by hand is theirs, so a new situation leaves it alone.
  for (const name of Object.keys(after)) if (config[name] === before[name]) config[name] = after[name];
  config.scenario = key;
  return config;
};

SQ.copyDefaults = () => ({ ...SQ.DEFAULTS, scores: { ...SQ.DEFAULTS.scores } });

// Seeded generator (mulberry32), the same one as cpp/src/Random.h.
SQ.createRandom = function (seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, between: (min, max) => min + Math.floor(next() * (max - min + 1)) };
};

// Higher priority first, then who arrived first, then the lower ID.
SQ.servedBefore = (a, b) => {
  if (a.priority !== b.priority) return a.priority > b.priority;
  if (a.arrival !== b.arrival) return a.arrival < b.arrival;
  return a.id < b.id;
};
SQ.arrivedBefore = (a, b) => (a.arrival !== b.arrival ? a.arrival < b.arrival : a.id < b.id);

// Every part of a person's score, so the page can explain it.
SQ.explain = function (person, now, config) {
  const wait = now - person.arrival;
  const over = Math.max(0, wait - config.maxWait);
  const parts = {
    wait,
    over,
    urgency: person.urgency * config.urgencyWeight,
    waiting: wait * config.waitingWeight,
    service: config.scores[person.type] * config.serviceWeight,
    boost: over * config.boost,
  };
  parts.total = parts.urgency + parts.waiting + parts.service + parts.boost;
  return parts;
};

SQ.Simulation = class {
  // policy "priority" uses the three heaps. "arrival" is an ordinary line.
  // "manual" leaves the choice to a player.
  constructor(config, seed, policy = "priority") {
    this.config = config;
    this.seed = seed;
    this.policy = policy;
    this.random = SQ.createRandom(seed);
    const order = policy === "priority" ? SQ.servedBefore : SQ.arrivedBefore;
    this.queues = {};
    for (const type of SQ.TYPES) this.queues[type] = new SQ.MaxHeap(order);
    this.order = order;
    this.minute = 0;
    this.nextId = 1;
    this.counters = [];
    this.history = [];
    this.events = [];
    this.resizeCounters();
  }

  get waiting() { return SQ.TYPES.reduce((sum, type) => sum + this.queues[type].size, 0); }
  get doorsOpen() { return this.minute < this.config.duration; }
  get finished() {
    return !this.doorsOpen && this.waiting === 0 && this.counters.every((c) => c.freeAt <= this.minute);
  }

  // ---- What the situation changes ----
  get scenario() { return SQ.SCENARIOS[this.config.scenario]; }
  during({ from, to }) {
    return this.minute >= Math.round(from * this.config.duration) && this.minute < Math.round(to * this.config.duration);
  }
  get arrivalRate() {
    const { rush } = this.scenario;
    return this.config.arrivalRate * (rush && this.during(rush) ? rush.times : 1);
  }
  get openCounters() {
    const { closed } = this.scenario;
    return closed && this.during(closed) ? Math.min(closed.open, this.config.counters) : this.config.counters;
  }

  score(person, minute = this.minute) {
    const parts = SQ.explain(person, minute, this.config);
    person.priority = parts.total;
    person.boosted = parts.over > 0;
  }

  add(type, urgency, service) {
    const person = { id: this.nextId++, type, urgency, service, arrival: this.minute, priority: 0, boosted: false };
    this.score(person);
    this.queues[type].push(person);
    this.events.push({ kind: "arrive", minute: this.minute, person });
    return person;
  }

  // Leave type out for the usual mix.
  addRandom(type) {
    if (!type) {
      const roll = this.random.between(1, 10);
      type = roll === 1 ? "emergency" : roll <= 3 ? "vip" : "regular";
    }
    const urgency = type === "emergency" ? this.random.between(4, 5) : this.random.between(1, 4);
    this.add(type, urgency, this.random.between(3, 8));
  }

  updatePriorities() {
    for (const type of SQ.TYPES) {
      this.queues[type].updateAll((person) => {
        const before = person.boosted;
        this.score(person);
        if (person.boosted && !before) this.events.push({ kind: "boost", minute: this.minute, person });
      });
    }
  }

  autoMerge() {
    const { vip, regular } = this.queues;
    if (!this.config.merge || vip.size > 0 || regular.size < this.config.mergeThreshold) return;
    const moved = regular.size;
    while (regular.size > 0) vip.push(regular.pop());
    this.events.push({ kind: "merge", minute: this.minute, count: moved });
  }

  // The person who will be served next, or undefined.
  peek() {
    let best;
    for (const type of SQ.TYPES) {
      const top = this.queues[type].top();
      if (top && (!best || this.order(top, best))) best = top;
    }
    return best;
  }

  // Sends one waiting person to a free counter.
  serve(person, index) {
    SQ.TYPES.some((type) => this.queues[type].remove(person));
    const counter = this.counters[index];
    counter.person = person;
    counter.freeAt = this.minute + person.service;
    const record = {
      id: person.id, type: person.type, urgency: person.urgency, servedAt: this.minute, counter: index + 1,
      wait: this.minute - person.arrival, service: person.service, priority: person.priority,
    };
    this.history.push(record);
    this.events.push({ kind: "serve", minute: this.minute, person, record });
  }

  // Open counters with no one at them.
  freeCounters() {
    return this.counters.map((_, i) => i).filter((i) => i < this.openCounters && !this.counters[i].person);
  }

  // Follows the counters setting. A counter that closes finishes its person first.
  resizeCounters() {
    while (this.counters.length < this.config.counters) this.counters.push({ freeAt: 0, person: null });
    while (this.counters.length > this.config.counters && this.counters[this.counters.length - 1].freeAt <= this.minute) {
      this.counters.pop();
    }
  }

  arrivals() {
    const { surge } = this.scenario;
    if (surge && this.minute === Math.round(surge.at * this.config.duration)) {
      this.events.push({ kind: "surge", minute: this.minute, count: surge.count });
      for (let i = 0; i < surge.count; i++) this.addRandom("emergency");
    }
    const rate = this.arrivalRate;
    let count = Math.floor(rate);
    if (this.random.next() < rate - count) count++;
    for (let i = 0; i < count; i++) this.addRandom();
  }

  // Everything that happens before people are chosen.
  beginMinute() {
    const openBefore = this.lastOpen ?? this.openCounters;
    this.lastOpen = this.openCounters;
    if (this.lastOpen !== openBefore) {
      this.events.push({ kind: this.lastOpen < openBefore ? "closed" : "reopened", minute: this.minute, count: Math.abs(this.lastOpen - openBefore) });
    }
    if (this.doorsOpen) this.arrivals();
    if (this.policy === "priority") {
      this.updatePriorities();
      this.autoMerge();
    }
    this.resizeCounters();
    for (const counter of this.counters) if (counter.freeAt <= this.minute) counter.person = null;
  }

  // Sends the best people to the free counters, then moves the clock on.
  endMinute() {
    for (const index of this.freeCounters()) if (this.waiting > 0) this.serve(this.peek(), index);
    this.minute++;
  }

  step() {
    this.beginMinute();
    this.endMinute();
  }

  runToEnd() {
    while (this.doorsOpen || this.waiting > 0) this.step();
    return this;
  }
};

SQ.waitStats = function (records) {
  const count = records.length;
  const total = records.reduce((sum, r) => sum + r.wait, 0);
  return { count, average: count ? total / count : 0, longest: records.reduce((max, r) => Math.max(max, r.wait), 0) };
};

// The same random days served both ways. Everyone in all the days is pooled.
SQ.compare = function (config, days = 50) {
  const result = {};
  for (const policy of ["arrival", "priority"]) {
    const records = [];
    for (let seed = 1; seed <= days; seed++) records.push(...new SQ.Simulation(config, seed, policy).runToEnd().history);
    result[policy] = { all: SQ.waitStats(records) };
    for (const type of SQ.TYPES) result[policy][type] = SQ.waitStats(records.filter((r) => r.type === type));
  }
  return result;
};

// ---- The challenge ----
// Always uses the default settings, so a shared challenge is the same for everyone.
SQ.CHALLENGE_MINUTES = 30;
SQ.PATIENCE = 10;

// Points for a round, lower is better. A minute of waiting costs as many points
// as the person's urgency, and 5 more once they have waited over 10 minutes.
// Without the second part, always picking the most urgent person wins nearly
// every round and nobody cares about the others.
SQ.challengeCost = (records) => records.reduce((sum, r) => sum + r.urgency * r.wait + 5 * Math.max(0, r.wait - SQ.PATIENCE), 0);

SQ.createChallenge = function (scenario, seed, policy) {
  const config = SQ.applyScenario(SQ.copyDefaults(), scenario);
  config.duration = SQ.CHALLENGE_MINUTES;
  const sim = new SQ.Simulation(config, seed, policy);
  for (let i = 0; i < 6; i++) sim.addRandom();   // people already waiting at the start
  return sim;
};

// ---- Finding good settings ----
// How a set of rules does over several days.
SQ.evaluate = function (config, seeds) {
  let wait = 0, count = 0, longest = 0;
  for (const seed of seeds) {
    let dayLongest = 0;
    for (const r of new SQ.Simulation(config, seed).runToEnd().history) {
      if (r.type === "emergency") { wait += r.wait; count++; }
      dayLongest = Math.max(dayLongest, r.wait);
    }
    longest += dayLongest;
  }
  return { emergency: count ? wait / count : 0, longest: longest / seeds.length };
};

// Every different mix of the three weights in steps of 0.1. Doubling all three
// changes nothing about the order, unless the boost is involved, so only mixes
// that add up to 1 are tried, each with several boosts.
SQ.candidateSettings = function () {
  const list = [];
  for (let u = 0; u <= 10; u++) {
    for (let w = 0; w <= 10 - u; w++) {
      for (const boost of [0, 0.25, 0.5, 1]) {
        for (const maxWait of [15, 25, 40]) {
          if (boost === 0 && maxWait !== 25) continue;
          list.push({ urgencyWeight: u / 10, waitingWeight: w / 10, serviceWeight: (10 - u - w) / 10, boost, maxWait });
        }
      }
    }
  }
  return list;
};

SQ.TRAINING_DAYS = Array.from({ length: 100 }, (_, i) => i + 1);
SQ.UNSEEN_DAYS = Array.from({ length: 100 }, (_, i) => i + 1001);

// Among the settings that reach the goal, the one with the shortest longest
// wait. When none does, the one that gets closest.
SQ.pickBest = function (results, goal) {
  const good = results.filter((r) => r.emergency <= goal);
  if (good.length > 0) return { best: good.reduce((a, b) => (b.longest < a.longest ? b : a)), reached: true };
  return { best: results.reduce((a, b) => (b.emergency < a.emergency ? b : a)), reached: false };
};
