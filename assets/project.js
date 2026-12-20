let current = examples[0],
  view = "md";
$(".sample").innerHTML = paper(current);
function highlight() {
  const code = $("#code");
  code.replaceChildren();
  const text =
    view === "md" ? toMarkdown(current) : JSON.stringify(current, null, 2);
  for (const line of text.split(/(?<=\n)/)) {
    const el = document.createElement(line.startsWith("#") ? "strong" : "span");
    el.textContent = line;
    code.append(el);
  }
  code.scrollTop = 0;
  document
    .querySelectorAll("[data-view]")
    .forEach((el) => el.setAttribute("aria-pressed", el.dataset.view === view));
}
function openSample(doc) {
  current = doc;
  $(".source").innerHTML = paper(doc);
  $(".source").scrollTop = 0;
  $("#name").textContent = doc.file;
  $("#try").href = "playground.html#" + doc.id;
  document
    .querySelectorAll(".switch button")
    .forEach((el) =>
      el.setAttribute("aria-pressed", el.textContent === doc.label),
    );
  highlight();
}
for (const doc of examples) {
  let el = document.createElement("button");
  el.textContent = doc.label;
  el.onclick = () => openSample(doc);
  $(".switch").append(el);
}
document.querySelectorAll("[data-view]").forEach(
  (el) =>
    (el.onclick = () => {
      view = el.dataset.view;
      highlight();
    }),
);
$("#copy").onclick = () => copyText($("#code").textContent, $("#copy"));
openSample(current);
const guides = [
  ["pip install rapid-doc", ""],
  ["npm install rapid-doc", "/tree/main/bindings/node"],
  [
    "cargo add rapiddoc@0.1.2 --features download-runtime",
    "/tree/main/rust/rapiddoc",
  ],
];
const choices = document.querySelectorAll(".install .tabs button");
choices.forEach(
  (btn, i) =>
    (btn.onclick = () => {
      choices.forEach((el) => el.setAttribute("aria-pressed", el === btn));
      $("#install").textContent = guides[i][0];
      $("#docs").href = repo + guides[i][1];
    }),
);
choices[0].click();
$("#copy-install").onclick = () =>
  copyText($("#install").textContent, $("#copy-install"));
