interface Controls {
  "#marks": SVGSVGElement;
  "#jump": HTMLInputElement;
  "#outline": HTMLInputElement;
  "#reading-order": HTMLInputElement;
  "#save": HTMLButtonElement;
  "#timing-btn": HTMLButtonElement;
  "#run-mobile": HTMLButtonElement;
  "#again": HTMLButtonElement;
  "#prev": HTMLButtonElement;
  "#next": HTMLButtonElement;
  "#crop": HTMLButtonElement;
  "#open": HTMLButtonElement;

  "#config": HTMLDialogElement;
  "#file": HTMLInputElement;
  "#image": HTMLImageElement;
  "#range": HTMLInputElement;
  "#tables": HTMLInputElement;
  "#formulas": HTMLInputElement;
  "#seals": HTMLInputElement;
  "#accelerate": HTMLInputElement;
  "#copy": HTMLButtonElement;
  "#run": HTMLButtonElement;
  canvas: HTMLCanvasElement;
  dialog: HTMLDialogElement;
}
export function $<S extends string>(selector: S) {
  return document.querySelector(selector) as S extends keyof Controls
    ? Controls[S]
    : HTMLElement;
}
export const dialog = $("dialog");
