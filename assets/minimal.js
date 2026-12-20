// Seeded ink landscape. Draw at twice display resolution.
const ctx = $("canvas").getContext("2d");
ctx.scale(2, 2);
let seed = 123;
function rand() {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
}
function path(d, color, stroke = 0) {
  const p = new Path2D(d);
  ctx.strokeStyle = ctx.fillStyle = color;
  if (stroke) {
    ctx.lineWidth = stroke;
    ctx.stroke(p);
  } else ctx.fill(p);
}
const ink = "#191c1b";
ctx.fillStyle = "#ed482b";
ctx.beginPath();
ctx.arc(518, 171, 110, 0, 7);
ctx.fill();
function pine(x, y, h, col) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(h / 70, h / 70);
  path("M-1 2L0 -70L1 2Z", col);
  for (let i = 0; i < 58; i++) {
    const t = rand(),
      a = (i % 2 ? 1 : -1) * (1 + t * 13) * (0.35 + rand() * 0.75),
      b = -69 + t * 59;
    path(
      "M0 " +
        b +
        "l" +
        a +
        " " +
        (Math.abs(a) * 0.55 + 2) +
        "l" +
        -a * 0.55 +
        " -1L0 " +
        (b + 7) +
        "Z",
      col,
    );
  }
  ctx.restore();
}
function ridge(pts, col, trees, rough = 1) {
  let str = "M0 570";
  let k = 1,
    r = 0;
  for (let x = 0; x <= 900; x++) {
    if (x > pts[k][0]) k++;
    const [x0, y0] = pts[k - 1],
      [x1, y1] = pts[k];
    r = r * 0.88 + (rand() - 0.5) * 4;
    const y =
      y0 +
      ((y1 - y0) * (x - x0)) / (x1 - x0) +
      rough * (r + Math.sin(x / 23) * 4 + Math.sin(x / 6) * 1.8);
    str += "L" + x + " " + y;
    if (trees && rand() < 0.29)
      pine(x, y + 3, trees * (rand() * 0.85 + 0.2), col);
  }
  path(str + "L900 570Z", col);
}
function mist(y, amount) {
  const g = ctx.createLinearGradient(0, y - 95, 0, y);
  g.addColorStop(0, "#f8f7f200");
  g.addColorStop(1, "rgba(248,247,242," + amount + ")");
  ctx.fillStyle = g;
  ctx.fillRect(0, y - 95, 900, 260);
}
ridge(
  [
    [0, 295],
    [180, 270],
    [224, 230],
    [251, 244],
    [335, 154],
    [369, 193],
    [391, 185],
    [496, 257],
    [606, 213],
    [692, 159],
    [732, 187],
    [900, 125],
  ],
  "#c4c4ba",
  0,
  1.4,
);
mist(284, 0.96);
ridge(
  [
    [0, 342],
    [139, 324],
    [230, 281],
    [319, 255],
    [383, 284],
    [451, 268],
    [509, 314],
    [591, 277],
    [704, 231],
    [748, 247],
    [847, 172],
    [900, 142],
  ],
  "#a0a49e",
  7,
);
mist(351, 0.95);
ridge(
  [
    [0, 370],
    [179, 346],
    [262, 315],
    [368, 356],
    [456, 371],
    [573, 330],
    [657, 282],
    [754, 300],
    [831, 238],
    [900, 215],
  ],
  "#6b7571",
  16,
);
mist(409, 0.96);
ridge(
  [
    [0, 353],
    [136, 329],
    [227, 367],
    [371, 413],
    [442, 417],
    [568, 390],
    [670, 357],
    [748, 385],
    [900, 280],
  ],
  "#45504c",
  23,
);
mist(474, 0.88);
ridge(
  [
    [0, 407],
    [165, 396],
    [287, 442],
    [378, 480],
    [492, 502],
    [620, 431],
    [754, 411],
    [900, 353],
  ],
  "#293430",
  38,
);
mist(547, 0.91);
ridge(
  [
    [0, 520],
    [310, 533],
    [447, 554],
    [563, 518],
    [696, 487],
    [772, 431],
    [900, 394],
  ],
  ink,
  38,
);
for (let i = 0; i < 30; i++) {
  const x = 740 + rand() * 180;
  pine(x, 461 - (x - 740) * 0.42, 40 + rand() * 105, ink);
}
pine(873, 392, 205, ink);
pine(807, 412, 138, ink);
path(
  "M523 381L554 373 581 375 620 361 676 363 702 358 741 379 763 378 805 412 900 438 900 570 686 570 657 506 611 480 621 458 565 439 573 419 544 412Z",
  ink,
);
for (let i = 0; i < 350; i++) {
  const x = 528 + rand() * 222,
    y = 380 - Math.sin(((x - 528) / 222) * Math.PI) * 17;
  path(
    "M" +
      x +
      " " +
      (y + 2) +
      "l" +
      (-5 + rand() * 10) +
      " " +
      -rand() * 11 +
      "l4 11",
    ink,
  );
}
// Cat in profile, with a curved tail.
path(
  "M601 364Q592 353 601 327L606 299 599 288 590 283 596 276 598 263 594 242 610 252 623 251 634 239 635 263Q640 275 633 292C642 311 669 321 664 350Q661 366 640 366Z",
  ink,
);
ctx.lineCap = "round";
path("M651 353C664 370 704 343 708 374S686 400 704 423", ink, 9);
path("M596 274l6 -1 -4 3Z", "#e7d8ad");
for (let i = 0; i < 8; i++) {
  ctx.save();
  ctx.translate(270 + rand() * 170, 75 + rand() * 80);
  const s = 0.35 + rand() * 0.65;
  ctx.scale(s, s);
  ctx.rotate(rand() - 0.45);
  path("M-13 -5Q-4 -5 0 1Q4 -5 13 -4Q5 -3 0 4Q-6 -3 -13 -5", ink);
  ctx.restore();
}
const img = ctx.getImageData(0, 0, 1800, 1100),
  d = img.data;
for (let i = 0; i < d.length; i += 4) {
  let n = (rand() - 0.5) * 38;
  for (let j = 0; j < 3; j++) d[i + j] += n;
}
ctx.putImageData(img, 0, 0);
const fade = ctx.createLinearGradient(0, 0, 375, 0);
fade.addColorStop(0, "#f8f7f2");
fade.addColorStop(0.24, "#f8f7f2");
fade.addColorStop(1, "#f8f7f200");
ctx.fillStyle = fade;
ctx.fillRect(0, 0, 375, 550);
