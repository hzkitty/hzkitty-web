import { useEffect, useRef } from "react";
export default function Splitter() {
  const handle = useRef<HTMLDivElement>(null);
  const share = useRef(55);
  function resize(value: number) {
    const split = handle.current!;
    const main = split.parentElement!;
    const available =
      main.clientWidth -
      (innerWidth > 960 ? main.querySelector("aside")!.offsetWidth : 0) -
      split.offsetWidth;
    const min = Math.min(50, Math.max(25, Math.ceil(35200 / available)));
    share.current = Math.max(min, Math.min(100 - min, Math.round(value)));
    main.style.setProperty("--left", share.current + "fr");
    main.style.setProperty("--right", 100 - share.current + "fr");
    split.setAttribute("aria-valuemin", String(min));
    split.setAttribute("aria-valuemax", String(100 - min));
    split.setAttribute("aria-valuenow", String(share.current));
  }
  useEffect(() => {
    const update = () => resize(share.current);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return (
    <div
      id="split"
      ref={handle}
      role="separator"
      tabIndex={0}
      aria-label="调整原文和结果宽度"
      aria-orientation="vertical"
      title="左右拖动调整宽度，双击恢复"
      onPointerDown={(e) => {
        if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const split = e.currentTarget;
        if (!split.hasPointerCapture(e.pointerId)) return;
        const left = split.previousElementSibling!.getBoundingClientRect();
        resize(
          (100 * (e.clientX - left.x - split.offsetWidth / 2)) /
            (left.width +
              (split.nextElementSibling as HTMLElement).offsetWidth),
        );
      }}
      onDoubleClick={() => resize(55)}
      onKeyDown={(e) => {
        const keys: Record<string, number> = {
          ArrowLeft: share.current - 2,
          ArrowRight: share.current + 2,
          Home: 0,
          End: 100,
          Enter: 55,
        };
        if (Object.hasOwn(keys, e.key)) {
          e.preventDefault();
          resize(keys[e.key]);
        }
      }}
    />
  );
}
