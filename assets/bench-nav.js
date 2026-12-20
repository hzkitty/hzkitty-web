if (!$(".bench-nav").hasChildNodes()) {
  const modelPage = document.body.dataset.page === "models";
  $(".bench-nav").innerHTML =
    '<div class="bench-title">RapidDoc <span>/</span> 在线体验</div><div class="bench-tabs"><a href="playground.html">文档解析</a><a href="models.html">模型体验</a></div><div class="bench-tools"><span class="privacy">' +
    svg("M12 2 3 6v5q0 7 9 11 9-4 9-11V6zM8 12l3 3 5-6", 17) +
    '本地处理</span><button id="help" aria-label="使用帮助">' +
    svg(
      "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3q-1 0-1 2M12 17h.01",
      18,
    ) +
    "帮助</button></div>";
  $(".bench-tabs").children[modelPage ? 1 : 0].setAttribute(
    "aria-current",
    "page",
  );
}
document.addEventListener("click", (e) => {
  if (!e.target.closest("header") || e.target.closest("nav")) closeNav();
});
function closeNav() {
  $("nav").classList.remove("open");
  $(".menu").setAttribute("aria-expanded", "false");
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeNav();
});
