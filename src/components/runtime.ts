import { useEffect, useRef } from "react";
const loaders = {
  models: () => import("../client/models"),
  workbench: () => import("../client/workbench"),
};
export type Controller<K extends keyof typeof loaders> = Awaited<
  ReturnType<(typeof loaders)[K]>
>["controller"];
// Load browser-only modules once the viewer hosts have hydrated. Keeping the
// controller in a ref avoids reconciling PDF canvases on progress events.
export function useWorkbench<K extends keyof typeof loaders>(kind: K) {
  const ref = useRef<Controller<K> | null>(null);
  useEffect(() => {
    document.body.dataset.uiReady = "true";
    document.dispatchEvent(new Event("ui-ready"));
    let active = true;
    loaders[kind]()
      .then(({ controller }) => {
        if (active) {
          ref.current = controller;
          document.body.dataset.ready = kind;
        }
      })
      .catch((error) => {
        console.error(error);
        const status = document.querySelector('[role="status"]');
        if (status) status.textContent = "加载失败，请刷新页面";
      });
    return () => {
      active = false;
      ref.current = null;
      delete document.body.dataset.ready;
    };
  }, [kind]);
  return ref;
}
