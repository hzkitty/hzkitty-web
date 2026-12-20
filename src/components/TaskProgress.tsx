import { useEffect, useState, useSyncExternalStore } from "react";
import { progressUI } from "../client/progress";

function Elapsed({ started }: { started: number }) {
  const [seconds, setSeconds] = useState("0.0");
  useEffect(() => {
    const timer = setInterval(
      () => setSeconds(((performance.now() - started) / 1000).toFixed(1)),
      200,
    );
    return () => clearInterval(timer);
  }, [started]);
  return <time>累计 {seconds} s</time>;
}
export default function TaskProgress() {
  const task = useSyncExternalStore(
    progressUI.subscribe,
    progressUI.snapshot,
    () => null,
  );
  return (
    <div className="task-progress" hidden={!task}>
      <span>{task?.label}</span>
      {task && <Elapsed key={task.started} started={task.started} />}
      <progress aria-label="处理进度" value={task?.value} />
    </div>
  );
}
