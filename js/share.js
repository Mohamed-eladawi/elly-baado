// Links that open the same day or the same challenge, and the checks on them.
window.SQ = window.SQ || {};

// name in the link: [setting, min, max, step]
SQ.RANGES = {
  uw: ["urgencyWeight", 0, 1, 0.05], ww: ["waitingWeight", 0, 1, 0.05], sw: ["serviceWeight", 0, 1, 0.05],
  e: ["emergency", 0, 10, 1], v: ["vip", 0, 10, 1], r: ["regular", 0, 10, 1],
  mw: ["maxWait", 5, 60, 5], b: ["boost", 0, 2, 0.05], mt: ["mergeThreshold", 2, 20, 1],
  ar: ["arrivalRate", 0.1, 1.5, 0.05], c: ["counters", 1, 6, 1],
};
SQ.holderOf = (config, key) => (key in config.scores ? config.scores : config);

SQ.packSettings = function (config) {
  const packed = { scenario: config.scenario, svc: config.service, merge: config.merge ? 1 : 0 };
  for (const [short, [key]] of Object.entries(SQ.RANGES)) packed[short] = SQ.holderOf(config, key)[key];
  return packed;
};

// Values from a link or a saved account are never trusted: anything missing or
// out of range falls back to the default.
SQ.unpackSettings = function (packed) {
  const scenario = Object.hasOwn(SQ.SCENARIOS, packed.scenario) ? packed.scenario : "normal";
  const config = SQ.applyScenario(SQ.copyDefaults(), scenario);
  // Names typed by a visitor stay on their device, so a link never carries them.
  if (Object.hasOwn(SQ.SERVICE_SCORES, packed.svc)) config.service = packed.svc;
  config.merge = String(packed.merge ?? 1) !== "0";
  for (const [short, [key, min, max, step]] of Object.entries(SQ.RANGES)) {
    if (packed[short] === undefined || packed[short] === null || packed[short] === "") continue;
    const value = Number(packed[short]);
    if (!(value >= min && value <= max)) continue;
    SQ.holderOf(config, key)[key] = Number((Math.round(value / step) * step).toFixed(2));
  }
  return config;
};

SQ.readSeed = function (text) {
  const seed = Number(text);
  return text !== null && text !== "" && Number.isInteger(seed) && seed >= 0 && seed <= 4294967295 ? seed : null;
};
SQ.dailySeed = (now = new Date()) => now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
SQ.randomSeed = () => Math.floor(Math.random() * 4294967296);

const pageUrl = () => location.href.split(/[?#]/)[0];
SQ.dayLink = (config, seed) => `${pageUrl()}?${new URLSearchParams({ day: seed, ...SQ.packSettings(config) })}`;
SQ.challengeLink = (scenario, seed, score) => `${pageUrl()}?${new URLSearchParams({ challenge: seed, scenario, score })}`;

SQ.readLink = function (search) {
  const params = new URLSearchParams(search);
  const day = SQ.readSeed(params.get("day")), challenge = SQ.readSeed(params.get("challenge"));
  if (day !== null) return { day, config: SQ.unpackSettings(Object.fromEntries(params)) };
  if (challenge !== null) {
    const score = Number(params.get("score"));
    const scenario = params.get("scenario");
    return {
      challenge,
      scenario: Object.hasOwn(SQ.SCENARIOS, scenario) ? scenario : "normal",
      score: params.get("score") && Number.isInteger(score) && score >= 0 && score < 1e6 ? score : null,
    };
  }
  return {};
};

// Copies the link. If the browser refuses, shows it ready to copy by hand.
SQ.copyLink = async function (link, button, t) {
  button.parentElement.querySelector(".link-box")?.remove();
  try {
    await navigator.clipboard.writeText(link);
    const label = button.textContent;
    if (label === t.copied) return;
    button.textContent = t.copied;
    setTimeout(() => { button.textContent = label; }, 2000);
  } catch {
    const box = SQ.el("input", { class: "link-box", readOnly: true, value: link, "aria-label": t.linkLabel });
    button.after(box);
    box.select();
  }
};
