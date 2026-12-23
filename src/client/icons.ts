export const repo = "https://github.com/RapidAI/RapidDoc";
export const svg = (d: string, size = 20, fill = false) =>
  '<svg aria-hidden="true" width="' +
  size +
  '" height="' +
  size +
  '" viewBox="0 0 24 24" fill="' +
  (fill ? "currentColor" : "none") +
  '" stroke="' +
  (fill ? "none" : "currentColor") +
  '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  d +
  '"/></svg>';
export const icons = {
  github: svg(
    "M12 .7a11.6 11.6 0 0 0-3.67 22.61c.58.11.79-.25.79-.56v-2.16c-3.23.7-3.91-1.37-3.91-1.37-.53-1.34-1.29-1.7-1.29-1.7-1.06-.72.08-.71.08-.71 1.17.08 1.79 1.2 1.79 1.2 1.04 1.78 2.72 1.27 3.38.97.11-.75.41-1.27.74-1.56-2.58-.29-5.29-1.29-5.29-5.74 0-1.27.45-2.31 1.2-3.13-.12-.29-.52-1.48.11-3.09 0 0 .98-.31 3.19 1.19a11 11 0 0 1 5.8 0c2.21-1.5 3.19-1.19 3.19-1.19.63 1.61.23 2.8.11 3.09.75.82 1.2 1.86 1.2 3.13 0 4.46-2.72 5.44-5.31 5.73.42.36.79 1.07.79 2.16v3.19c0 .31.21.67.8.56A11.6 11.6 0 0 0 12 .7Z",
    20,
    true,
  ),
  arrow: svg("M4 12H20M13 5L20 12L13 19"),
  up: svg("M6 18L18 6M7 6H18V17", 17),
  down: svg("M12 4V20M5 13L12 20L19 13", 17),
  menu: svg("M3 6H21M3 12H21M3 18H21", 24),
  doc: svg("M14 2H5V22H19V7L14 2V7H19M9 12H15M9 16H14", 29),
  copy: svg("M8 8H20V21H8ZM4 16V3H15", 17),
  download: svg("M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4", 17),
};
