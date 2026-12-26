// A short walk through the hall: explains one part at a time and outlines it.
window.SQ = window.SQ || {};

SQ.createGuide = function ({ button, panel, text, steps, onStart }) {
  const el = SQ.el;
  let at = -1;

  function show(next, focus = true) {
    document.querySelectorAll(".spot").forEach((node) => node.classList.remove("spot"));
    at = next;
    panel.hidden = at < 0;
    button.setAttribute("aria-expanded", String(at >= 0));
    if (at < 0) return;
    const t = text(), last = at === steps.length - 1, [title, body] = t.guide[at];
    const target = document.querySelector(steps[at]);
    target?.classList.add("spot");
    const forward = el("button", { type: "button", class: "primary", onclick: () => (last ? close() : show(at + 1)) }, last ? t.guideDone : t.guideNext);
    panel.replaceChildren(
      el("div", {}, el("h3", {}, title), el("p", {}, body)),
      el("div", { class: "actions" }, el("span", {}, `${at + 1} / ${steps.length}`),
        at > 0 ? el("button", { type: "button", onclick: () => show(at - 1) }, t.guideBack) : null,
        forward,
        last ? null : el("button", { type: "button", class: "quiet", onclick: close }, t.guideStop)));
    if (focus) forward.focus({ preventScroll: true });
  }
  function close() { show(-1); button.focus({ preventScroll: true }); }

  button.addEventListener("click", () => { if (at >= 0) close(); else { onStart(); show(0); } });
  panel.addEventListener("keydown", (event) => { if (event.key === "Escape") close(); });
  return { render() { if (at >= 0) show(at, false); } };
};
