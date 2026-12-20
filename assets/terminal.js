function run(str) {
  const cmd = str.trim().replace(/^\.\//, "");
  $("output").textContent = "";
  if (["notes", "projects"].includes(cmd)) $("#" + cmd).scrollIntoView();
  else if (["about", "whoami"].includes(cmd)) showInfo("about");
  else if (cmd === "rapiddoc") showInfo("project");
  else if (cmd !== "clear")
    $("output").textContent =
      (cmd === "help" ? "" : "未知命令 · ") +
      "projects  /  notes  /  whoami  /  rapiddoc  /  clear";
  $("#cmd").value = "";
}
$("#enter").onclick = () => run($("#cmd").value);
$("#cmd").onkeydown = (e) => {
  if (e.key === "Enter" && !e.isComposing) run(e.target.value);
};
document
  .querySelectorAll("[data-cmd]")
  .forEach((btn) => (btn.onclick = () => run(btn.dataset.cmd)));
$(".bar button").onclick = async function () {
  try {
    await navigator.clipboard.writeText($("code").textContent);
    this.textContent = "已复制";
  } catch {
    getSelection().selectAllChildren($("code"));
    this.textContent = "请手动复制";
  }
  setTimeout(() => (this.innerHTML = icons.copy), 1800);
};
