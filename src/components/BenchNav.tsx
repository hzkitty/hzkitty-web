function Icon({ path, size }: { path: string; size: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={path} />
    </svg>
  );
}
export default function BenchNav({ models }: { models: boolean }) {
  return (
    <div className="bench-nav">
      <div className="bench-title">
        RapidDoc <span>/</span> 在线体验
      </div>
      <div className="bench-tabs">
        <a href="/playground" aria-current={models ? undefined : "page"}>
          文档解析
        </a>
        <a href="/models" aria-current={models ? "page" : undefined}>
          模型体验
        </a>
      </div>
      <div className="bench-tools">
        <span className="privacy" title="所有解析均在本地浏览器完成，文件绝不上传服务器">
          <Icon
            path="M12 2 3 6v5q0 7 9 11 9-4 9-11V6zM8 12l3 3 5-6"
            size={16}
          />
          本地计算 · 零上传
        </span>
        <button id="help" aria-label="使用帮助">
          <Icon
            path="M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3q-1 0-1 2M12 17h.01"
            size={18}
          />
          帮助
        </button>
      </div>
    </div>
  );
}
