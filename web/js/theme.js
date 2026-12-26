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
