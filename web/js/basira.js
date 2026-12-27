// Hands a CSV to Basira, the data analysis site, in a new tab. The file goes
// straight from this page to that one and never through a server.
window.SQ = window.SQ || {};

SQ.basiraUrl = () => (["localhost", "127.0.0.1"].includes(location.hostname) ? "http://localhost:8123/" : "https://mohamed-eladawi.github.io/Basira/");

SQ.toCsv = function (columns, rows) {
  // A leading = + - @ would run as a formula in a spreadsheet, so names get a quote mark first.
  const cell = (value) => {
    let text = String(value ?? "");
    if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return [columns, ...rows].map((row) => row.map(cell).join(",")).join("\r\n");
};

SQ.download = function (name, text, type = "text/csv") {
  const url = URL.createObjectURL(new Blob([(type === "text/csv" ? "\ufeff" : "") + text], { type }));
  SQ.el("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

// The part of a link after # stays in the browser, so the file travels there,
// compressed. Returns "sent", "blocked" or "big".
SQ.sendToBasira = async function (name, text) {
  const packed = new Blob([text]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  const bytes = new Uint8Array(await new Response(packed).arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const data = btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  if (data.length > 900000) return "big";   // browsers cut very long links
  return window.open(`${SQ.basiraUrl()}#awla=${encodeURIComponent(name)}&data=${data}`, "_blank") ? "sent" : "blocked";
};

// A button with its own line for what happened. getFile returns { name, text }.
SQ.basiraButton = function (t, getFile, cls = "") {
  const message = SQ.el("span", { class: "hint", role: "status" });
  const button = SQ.el("button", { type: "button", class: `basira ${cls}` }, SQ.icon("chart"), t.toBasira);
  button.addEventListener("click", async () => {
    const { name, text } = await getFile();
    message.textContent = t.basiraSay[await SQ.sendToBasira(name, text).catch(() => "big")];
  });
  return SQ.el("span", { class: "basira-row" }, button, message);
};
