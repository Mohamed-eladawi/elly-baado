// What every page shares: language, theme, the side menu and the header buttons.
window.SQ = window.SQ || {};

SQ.store = {
  get(key) { try { return localStorage.getItem("awla-" + key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem("awla-" + key, value); } catch { /* storage is off */ } },
};

SQ.createShell = function ({ onLanguage }) {
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const saved = SQ.store.get("lang");
  let lang = SQ.TEXT[saved] ? saved : (navigator.language || "").startsWith("ar") ? "ar" : "en";

  // Writes the page's fixed words and returns the texts to use for the rest.
  function apply() {
    const t = SQ.TEXT[lang];
    root.lang = lang;
    root.dir = t.dir;
    document.title = t[document.body.dataset.title];
    $("lang").setAttribute("aria-label", t.switchLang);
    document.querySelectorAll("[data-t]").forEach((node) => { node.textContent = t[node.dataset.t]; });
    document.querySelectorAll("[data-t-label]").forEach((node) => node.setAttribute("aria-label", t[node.dataset.tLabel]));
    renderTheme();
    renderMenu(t);
    return t;
  }

  // Fades between the two looks where the browser can, and just switches where it can't.
  function change(kind, update) {
    if (!document.startViewTransition || calm.matches || document.hidden) { update(); return null; }
    root.classList.add(kind);
    const transition = document.startViewTransition(update);
    transition.finished.finally(() => root.classList.remove(kind));
    return transition;
  }

  // Other open pages follow, such as the hall's screen, which has no switch of its own.
  addEventListener("storage", (event) => {
    if (event.key !== "awla-lang" || !SQ.TEXT[event.newValue] || event.newValue === lang) return;
    lang = event.newValue;
    onLanguage();
  });
  $("lang").addEventListener("click", () => {
    // The other language has different heights, so hold on to the section being read.
    const reading = [...document.querySelectorAll("main > *, .finder")].filter((node) => node.getBoundingClientRect().top <= innerHeight / 3).at(-1);
    change("changing-lang", () => {
      const top = reading?.getBoundingClientRect().top;
      lang = lang === "ar" ? "en" : "ar";
      SQ.store.set("lang", lang);
      onLanguage();
      if (reading?.isConnected && scrollY > 0) scrollBy({ top: reading.getBoundingClientRect().top - top, behavior: "instant" });
    });
  });

  function renderTheme() {
    const t = SQ.TEXT[lang], label = root.dataset.theme === "dark" ? t.toLight : t.toDark;
    $("theme").setAttribute("aria-label", label);
    $("theme").title = label;
  }

  $("theme").addEventListener("click", () => {
    const box = $("theme").getBoundingClientRect();
    const x = box.left + box.width / 2, y = box.top + box.height / 2;
    const transition = change("changing-theme", () => {
      root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
      root.dataset.themeChosen = "yes";
      SQ.store.set("theme", root.dataset.theme);
      renderTheme();
    });
    transition?.ready.then(() => {
      const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 550, easing: "ease-in-out", pseudoElement: "::view-transition-new(root)" });
    }).catch(() => { /* the switch itself still happened */ });
  });

  // ---- Side menu ----
  const menu = $("side");
  const here = location.pathname.split("/").pop() || "index.html";
  function renderMenu(t) {
    const marked = menu.querySelector("[aria-current]")?.getAttribute("href");
    // A section of this page is a jump. Anything else opens its page.
    const samePage = (file) => file === here && here !== "index.html";
    const link = ([target, label, icon]) => {
      const [file, hash] = target.split("#");
      const href = hash && samePage(file) ? `#${hash}` : target;
      const a = SQ.el("a", { href }, SQ.icon(icon), label);
      if (href === marked || (!hash && file === here && !location.search)) a.setAttribute("aria-current", "true");
      return a;
    };
    const { phone, whatsapp, email } = SQ.SUPPORT, digits = (n) => n.replace(/\D/g, "");
    const support = [phone && [`tel:+${digits(phone)}`, phone, "call"], whatsapp && [`https://wa.me/${digits(whatsapp)}`, t.whatsapp, "chat"], email && [`mailto:${email}`, email, "mail"]].filter(Boolean);
    const real = [t.sideReal, [["index.html", t.navLive, "phone"], ["profile.html", t.profilePage.title, "user"], ["index.html#planner", t.plan.title, "window"]]];
    // The simulation has many sections, so its menu is long. Everywhere else it is one link.
    const groups = here === "learn.html" ? [real,
      [t.sideTry, [["learn.html#challenge", t.navChallenge, "flag"], ["learn.html#hall-section", t.navHall, "people"], ["learn.html#compare", t.dirRaceName, "scale"],
        ["learn.html#finder-section", t.finderTitle, "target"], ["learn.html#settings", t.navSettings, "sliders"]]],
      [t.sideData, [["learn.html#data", t.dataNav, "file"], [SQ.basiraUrl(), t.basira, "chart"]]],
      [t.sideLearn, [["learn.html#heap", t.heapTitle, "tree"], ["learn.html#report", t.navReport, "list"]]],
    ] : [real, [t.sideMore, [["learn.html", t.toLearn, "tree"]]]];
    if (support.length) groups.splice(1, 0, [t.support, support]);
    menu.replaceChildren(
      SQ.el("div", { class: "side-head" }, SQ.el("strong", {}, t.brand), SQ.el("button", { type: "button", class: "quiet", onclick: () => menu.close() }, t.guideStop)),
      ...groups.map(([title, links]) => SQ.el("nav", { "aria-label": title }, SQ.el("h2", {}, title), ...links.map(link))));
    for (const button of document.querySelectorAll("[data-side]")) button.lastElementChild.textContent = t.sections;
    for (const a of menu.querySelectorAll("a[href^='http']")) { a.target = "_blank"; a.rel = "noopener"; }
    for (const a of menu.querySelectorAll("a[href^='tel'], a[href^='mailto']")) a.lastChild.replaceWith(SQ.el("bdi", { dir: "ltr" }, a.textContent));
  }
  document.addEventListener("click", (event) => {
    if (event.target.closest("[data-side]")) menu.showModal();
    else if (event.target === menu || event.target.closest("#side a")) menu.close();
  });
  // The menu covers the page, so the jump has to wait until it is gone.
  menu.addEventListener("click", (event) => {
    const a = event.target.closest("a[href^='#']");
    if (!a) return;
    event.preventDefault();
    menu.close();
    history.pushState(null, "", a.hash);
    document.querySelector(a.hash)?.scrollIntoView();
  });

  return {
    apply,
    text: () => SQ.TEXT[lang],
    markSection(id) {
      for (const a of document.querySelectorAll("#side a")) {
        if (a.getAttribute("href") === `#${id}`) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current");
      }
    },
  };
};

SQ.icon = function (name) {
  const paths = {
    call: "M6 3h3.500l1.500 5-2.200 1.600a12 12 0 0 0 5.600 5.600L16 13l5 1.500V18a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3z",
    chat: "M4 20l1.300-3.900A8.500 8.500 0 1 1 8.300 19zM8.500 10h7M8.500 13.500h4.500",
    mail: "M3.500 5.500h17v13h-17zM4 6l8 7 8-7",
    qr: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z",
    phone: "M8 2.5h8a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 20V4A1.5 1.5 0 0 1 8 2.5zM11 18.5h2",
    file: "M6 2.5h8l4.5 4.5v14.5H6zM14 2.5V7h4.5M9 12h6M9 16h6",
    chart: "M4 20.5h16M7 17v-5M12 17V6M17 17v-8",
    people: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.5-4 3-6 6.5-6s6 2 6.5 6M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5c2 .8 3.200 2.700 3.5 5.5",
    flag: "M5 21.5v-18M5 4h13l-2.5 4.5L18 13H5",
    scale: "M12 3v18M7 21h10M4 7h16M4 7l-2 7h5zM20 7l-3 7h5z",
    sliders: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5",
    target: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
    tree: "M12 8.5V12M12 12H6v3.5M12 12h6v3.5M9.5 3.5h5v5h-5zM3.5 15.5h5v5h-5zM15.5 15.5h5v5h-5z",
    user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20.500c1-4 4.200-6 8-6s7 2 8 6",
    key: "M8 15.500a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 11.500h9M18 11.500v3.500",
    exit: "M10 4H5v16h5M14 8l4 4-4 4M18 12H9",
    window: "M4 9.500h16v11H4zM8 9.500v-6h8v6M12 13v4",
    list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  };
  const svg = SQ.svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" });
  svg.append(SQ.svg("path", { d: paths[name] }));
  return svg;
};
