// Hand-authored fixtures. They are never used as the result for a local file.
const examples = [
  {
    id: "report",
    file: "城市骑行观察报告.pdf",
    type: "PDF",
    label: "研究报告",
    tag: "URBAN MOBILITY   /   01",
    title: "城市骑行观察报告",
    caption: "2025 年上半年  ·  出行研究组",
    blocks: [
      ["h", "01  骑行趋势"],
      [
        "p",
        "上半年，城市骑行量持续上升。随着滨河绿道开放，六月日均骑行量达到 8.6 万次，较一月增长 72%。",
      ],
      [
        "chart",
        "各月日均骑行量（万次）",
        ["1月", "2月", "3月", "4月", "5月", "6月"],
        [5, 5.4, 6.5, 6.1, 7.6, 8.6],
      ],
      ["h", "02  主要出行场景"],
      ["p", "工作日以短途通勤为主，周末休闲骑行更集中在公园和沿河路线。"],
      ["list", "通勤出行占比 58%", "休闲骑行占比 29%", "其他出行占比 13%"],
    ],
  },
  {
    id: "table",
    file: "季度收支明细.xlsx",
    type: "XLSX",
    label: "数据表格",
    tag: "FINANCE   /   Q1",
    title: "季度收支明细",
    caption: "第一季度  ·  单位：元",
    blocks: [
      ["h", "月度汇总"],
      [
        "table",
        ["月份", "收入", "支出", "结余"],
        ["一月", "32,000", "18,600", "13,400"],
        ["二月", "28,500", "16,400", "12,100"],
        ["三月", "41,200", "23,800", "17,400"],
        ["合计", "101,700", "58,800", "42,900"],
      ],
      ["h", "备注"],
      ["p", "本表为演示数据，金额按自然月汇总。"],
    ],
  },
  {
    id: "meeting",
    file: "产品会议纪要.docx",
    type: "DOCX",
    label: "会议纪要",
    tag: "PRODUCT NOTES   /   03",
    title: "产品会议纪要",
    caption: "产品与设计组  ·  周会",
    blocks: [
      ["h", "本周议题"],
      [
        "p",
        "简化文档转换流程。让用户直接对照原文与解析结果，并保留随时切换输出格式的能力。",
      ],
      ["h", "行动清单"],
      [
        "list",
        "设计组完成移动端预览",
        "开发组接入本地解析引擎",
        "测试组补充多语言示例",
      ],
      ["h", "下次讨论"],
      ["p", "核对表格列宽与长文档滚动体验。"],
    ],
  },
  {
    id: "image",
    file: "书店小票.png",
    type: "PNG",
    label: "图片识别",
    tag: "PAPER & CO.   /   STORE",
    title: "山间书店",
    caption: "购书凭证  ·  NO. 00231",
    blocks: [
      ["p", "交易时间  2025-08-09  14:26"],
      ["p", "城市漫步手册                         ¥ 42.00"],
      ["p", "方格笔记本                             ¥ 16.00"],
      ["p", "明信片套装                             ¥ 20.00"],
      ["h", "合计    ¥ 78.00"],
      ["p", "谢谢光临，欢迎再来。"],
    ],
  },
];
function toMarkdown(doc) {
  return [
    "# " + doc.title,
    doc.caption,
    ...doc.blocks.map(([kind, ...v]) => {
      if (kind === "h") return "## " + v[0];
      if (kind === "list") return v.map((x) => "- " + x).join("\n");
      if (kind === "chart")
        return (
          "**" +
          v[0] +
          "**\n\n" +
          v[1].map((x, i) => "- " + x + "：" + v[2][i]).join("\n")
        );
      if (kind === "table")
        return [v[0], v[0].map(() => "---"), ...v.slice(1)]
          .map((row) => "| " + row.join(" | ") + " |")
          .join("\n");
      return v[0];
    }),
  ].join("\n\n");
}
function plot([title, months, values]) {
  const pts = values.map((v, i) => [28 + i * 68, 124 - (v - 4) * 21]);
  const path = pts.map((p) => p.join(",")).join(" ");
  return (
    "<figure><figcaption>" +
    title +
    '</figcaption><svg viewBox="0 0 398 156" role="img" aria-label="' +
    values.join("，") +
    '">' +
    [21, 53, 85, 117]
      .map(
        (y) =>
          '<path d="M15 ' +
          y +
          'H383" stroke="#d6e3fa" stroke-dasharray="4 4"/>',
      )
      .join("") +
    '<polygon points="28,123 ' +
    path +
    ' 368,123" fill="#d7e6ff" opacity=".68"/><polyline fill="none" stroke="#427bfa" stroke-width="3.5" points="' +
    path +
    '"/>' +
    pts
      .map(
        ([x, y], i) =>
          '<circle cx="' +
          x +
          '" cy="' +
          y +
          '" r="4.5" fill="white" stroke="#427bfa" stroke-width="3"/><text x="' +
          x +
          '" y="' +
          (y - 12) +
          '" fill="#2558d1">' +
          values[i] +
          '</text><text x="' +
          x +
          '" y="144" fill="#647599">' +
          months[i] +
          "</text>",
      )
      .join("") +
    "</svg></figure>"
  );
}
// Only used for the static examples above. User documents are displayed as text.
function paper(doc) {
  return (
    '<div class="sheet ' +
    doc.id +
    '"><div class="mast">' +
    doc.tag +
    "<i></i></div><h2>" +
    doc.title +
    "</h2><small>" +
    doc.caption +
    "</small>" +
    doc.blocks
      .map(([kind, ...v]) => {
        if (kind === "chart") return plot(v);
        if (kind === "table")
          return (
            "<table>" +
            v
              .map(
                (row) =>
                  "<tr>" +
                  row.map((x) => "<td>" + x + "</td>").join("") +
                  "</tr>",
              )
              .join("") +
            "</table>"
          );
        if (kind === "list")
          return "<ul>" + v.map((x) => "<li>" + x + "</li>").join("") + "</ul>";
        const t = kind === "h" ? "h3" : "p";
        return "<" + t + ">" + v[0] + "</" + t + ">";
      })
      .join("") +
    "</div>"
  );
}
async function copyText(value, btn) {
  const saved = btn.innerHTML;
  try {
    await navigator.clipboard.writeText(value);
    btn.textContent = "已复制";
  } catch {
    const ta = document.createElement("textarea");
    ta.value = value;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {}
    ta.remove();
    if (!ok) prompt("请手动复制", value);
    btn.textContent = ok ? "已复制" : "手动复制";
  }
  btn.disabled = true;
  setTimeout(() => {
    btn.innerHTML = saved;
    btn.disabled = false;
  }, 1400);
}
