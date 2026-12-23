import "./language";
import { icons } from "./icons";
import { $ } from "./dom";
$(".menu").onclick = () =>
  $(".menu").setAttribute(
    "aria-expanded",
    String($("nav").classList.toggle("open")),
  );
$("nav").onclick = () => {
  $("nav").classList.remove("open");
  $(".menu").setAttribute("aria-expanded", "false");
};
document
  .querySelectorAll<HTMLElement>("[data-icon]")
  .forEach(
    (el) => (el.innerHTML = icons[el.dataset.icon as keyof typeof icons]),
  );

document.addEventListener("click", (e) => {
  if (
    !(e.target instanceof Element) ||
    !e.target.closest("header") ||
    e.target.closest("nav")
  )
    closeNav();
});
function closeNav() {
  $("nav").classList.remove("open");
  $(".menu").setAttribute("aria-expanded", "false");
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeNav();
});
