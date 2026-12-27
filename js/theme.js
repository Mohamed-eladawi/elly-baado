// Runs before the page is drawn, so a dark page never flashes white first.
(function () {
  let saved = null;
  try { saved = localStorage.getItem("awla-theme"); } catch { /* storage is off */ }
  const system = matchMedia("(prefers-color-scheme: dark)");
  const root = document.documentElement;
  const follow = () => { root.dataset.theme = system.matches ? "dark" : "light"; };
  if (saved === "dark" || saved === "light") root.dataset.theme = saved;
  else {
    follow();
    system.addEventListener("change", () => { if (!root.dataset.themeChosen) follow(); });
  }
})();

// A weak connection can lose the style file and leave the page bare, so it is asked for again.
addEventListener("load", () => {
  const link = document.querySelector('link[href^="css/style.css"]');
  let left = 5;
  const again = () => {
    if (!link || getComputedStyle(document.documentElement).getPropertyValue("--arrived") || !left--) return;
    const next = link.cloneNode();
    next.href = `css/style.css?again=${Date.now()}`;
    next.onload = next.onerror = () => setTimeout(again, 1000);
    document.head.append(next);
  };
  again();
});
