import { $ } from "./dom";
const light = !!document.querySelector(".mascot");
const ctx = $("canvas").getContext("2d")!,
  black = light ? "#1a2551" : "#080d17",
  white = "#fff3d7",
  shade = light ? "#f3c6a7" : "#dfbba7",
  mint = light ? "#6de5de" : "#bbfc78",
  purple = light ? "#7892ff" : "#9983e5",
  violet = light ? "#4655b0" : "#554c86";
function box(x: number, y: number, w: number, h: number, col: string) {
  ctx.fillStyle = col;
  ctx.fillRect(x, y, w, h);
}
function line(x: number, y: number, x1: number, y1: number, c: string, w = 1) {
  const n = Math.max(Math.abs(x1 - x), Math.abs(y1 - y));
  for (let i = 0; i <= n; i++)
    box(
      Math.round(x + ((x1 - x) * i) / n),
      Math.round(y + ((y1 - y) * i) / n),
      w,
      w,
      c,
    );
}
function poly(
  pts: [number, number][],
  col: string,
  stroke: string | null = black,
  w = 2,
) {
  ctx.beginPath();
  pts.forEach(([x, y]) => ctx.lineTo(x, y));
  ctx.closePath();
  ctx.fillStyle = col;
  ctx.fill();
  if (stroke)
    pts.forEach(([x, y], i) =>
      line(x, y, ...pts[(i + 1) % pts.length], stroke, w),
    );
}
function star(x: number, y: number, s: number, c: string) {
  box(x - s, y, 2 * s + 1, 1, c);
  box(x, y - s, 1, 2 * s + 1, c);
  box(x - 1, y - 1, 3, 3, c);
}
function draw(blink: boolean) {
  ctx.clearRect(0, 0, 160, 130);
  [
    [26, 40, 3],
    [127, 23, 4],
    [142, 62, 2],
    [85, 11, 2],
    [15, 71, 2],
    [45, 17, 2],
    [114, 48, 2],
  ].forEach(([x, y, s], i) =>
    star(
      x,
      y,
      s,
      light ? (i % 2 ? "#ffb536" : "#8196fa") : i % 2 ? mint : purple,
    ),
  );
  box(13, 110, 137, 4, black);
  box(22, 114, 118, 2, black);
  box(8, 107, 145, 2, purple);
  box(12, 109, 137, 2, violet);
  box(19, 118, 122, 1, light ? "#becbfa" : "#30304d");
  for (let i = 0; i < 3; i++) {
    let x = 24 + i * 6;
    box(x, 58, 4, 2, mint);
    box(x, 55, 1, 3, mint);
  }
  // Headphone band and ears
  poly(
    [
      [43, 51],
      [44, 32],
      [51, 24],
      [61, 19],
      [77, 19],
      [87, 24],
      [94, 33],
      [95, 53],
    ],
    violet,
  );
  line(49, 30, 60, 22, purple, 2);
  box(60, 21, 18, 2, light ? "#afcaff" : "#cfb9ff");
  poly(
    [
      [39, 49],
      [44, 46],
      [46, 23],
      [51, 23],
      [64, 34],
      [76, 34],
      [91, 22],
      [95, 24],
      [97, 48],
      [102, 54],
      [102, 66],
      [94, 75],
      [44, 75],
      [36, 67],
      [36, 55],
    ],
    white,
  );
  poly(
    [
      [50, 29],
      [59, 36],
      [49, 42],
    ],
    "#ee998d",
    null,
  );
  poly(
    [
      [91, 29],
      [82, 36],
      [93, 42],
    ],
    "#ee998d",
    null,
  );
  box(40, 65, 59, 4, shade);
  box(44, 69, 50, 4, shade);
  box(57, 39, 5, 3, shade);
  box(65, 37, 4, 5, shade);
  box(73, 39, 5, 3, shade);
  for (const x of [57, 81]) {
    box(x, blink ? 56 : 51, 5, blink ? 2 : 8, black);
    if (!blink) box(x, 51, 2, 2, white);
    box(x - 3, 61, 7, 2, "#f39489");
  }
  box(70, 57, 4, 2, black);
  box(71, 59, 2, 2, black);
  box(68, 61, 3, 2, black);
  box(73, 61, 3, 2, black);
  for (const x of [49, 94]) {
    box(x - 3, 56, 5, 1, black);
    box(x - 3, 59, 4, 1, black);
  }
  poly(
    [
      [36, 46],
      [44, 46],
      [49, 51],
      [49, 66],
      [44, 70],
      [35, 70],
      [31, 65],
      [31, 52],
    ],
    purple,
  );
  box(35, 50, 7, 17, violet);
  box(34, 53, 5, 11, purple);
  box(36, 55, 3, 7, mint);
  box(44, 50, 2, 15, "#d9bcff");
  // Hoodie, curled tail and paws
  poly(
    [
      [50, 72],
      [60, 76],
      [83, 76],
      [93, 71],
      [99, 86],
      [96, 106],
      [33, 106],
      [34, 88],
      [41, 79],
    ],
    violet,
  );
  poly(
    [
      [45, 70],
      [59, 73],
      [84, 73],
      [88, 77],
      [66, 87],
      [50, 83],
      [43, 77],
    ],
    purple,
  );
  line(57, 84, 57, 92, white, 2);
  line(72, 84, 72, 92, white, 2);
  line(38, 91, 48, 85, purple, 3);
  box(42, 99, 33, 7, black);
  box(45, 96, 17, 8, white);
  box(47, 94, 10, 3, white);
  box(49, 101, 1, 3, shade);
  box(54, 101, 1, 3, shade);
  // Laptop lid and illuminated cat insignia
  poly(
    [
      [67, 101],
      [76, 68],
      [130, 68],
      [122, 103],
      [121, 106],
      [56, 106],
      [56, 102],
    ],
    light ? "#4454a0" : "#424861",
  );
  line(78, 70, 127, 70, light ? "#becfff" : "#a7b7de", 1);
  line(77, 70, 69, 101, "#adb5d9", 1);
  line(126, 73, 120, 100, "#63688d", 2);
  box(59, 103, 60, 2, "#8992b8");
  poly(
    [
      [95, 82],
      [99, 85],
      [103, 85],
      [108, 82],
      [107, 90],
      [104, 93],
      [97, 93],
      [94, 90],
    ],
    mint,
    null,
  );
  box(98, 88, 2, 2, black);
  box(103, 88, 2, 2, black);
  // mug and steam
  box(12, 93, 8, 10, black);
  box(14, 95, 6, 6, mint);
  box(18, 90, 15, 17, black);
  box(20, 92, 11, 13, mint);
  box(20, 92, 3, 12, light ? "#dcffff" : "#efffbf");
  box(29, 93, 2, 12, light ? "#419ebb" : "#6bbd78");
  box(20, 93, 11, 2, "#68453f");
  for (let i = 0; i < 2; i++) {
    let x = 22 + i * 6;
    box(x, 84, 2, 4, "#8996ac");
    box(x - 2, 81, 2, 4, "#8996ac");
    box(x, 78, 2, 3, "#8996ac");
  }
  // floating code brackets
  const bracket = light ? "#486bf5" : mint;
  line(120, 34, 115, 39, bracket, 2);
  line(115, 39, 120, 44, bracket, 2);
  line(130, 34, 135, 39, bracket, 2);
  line(135, 39, 130, 44, bracket, 2);
  line(127, 33, 123, 45, purple, 2);
}
let greeting = false;
draw(false);
if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
  setInterval(() => {
    if (greeting) return;
    draw(true);
    setTimeout(() => draw(greeting), 165);
  }, 4200);

if (light) {
  const mascot = $(".mascot"),
    bubble = $(".bubble");
  let timer: ReturnType<typeof setTimeout>;
  mascot.onclick = () => {
    clearTimeout(timer);
    greeting = true;
    draw(true);
    bubble.textContent = "喵，你好！";
    timer = setTimeout(() => {
      bubble.textContent = "";
      greeting = false;
      draw(false);
    }, 1600);
  };
}
