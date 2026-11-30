// 导出文件名清洗（Windows 非法字符、尾部点/空格、限长、兜底名）。
import { describe, expect, it } from "vitest";
import { sanitizeExportFilename } from "./exportHtml";

describe("sanitizeExportFilename", () => {
  const cases: { name: string; title: string; expected: string }[] = [
    { name: "普通标题原样", title: "周报 2026", expected: "周报 2026" },
    {
      name: "Windows 非法字符替换为空格并折叠",
      title: 'a/b\\c:d*e?f"g<h>i|j',
      expected: "a b c d e f g h i j",
    },
    { name: "控制字符替换为空格", title: "a\u0000\u001fb", expected: "a b" },
    { name: "尾部点被剥除", title: "标题...", expected: "标题" },
    { name: "尾部空格被剥除", title: "标题   ", expected: "标题" },
    { name: "内部多个空白折叠", title: "a   b", expected: "a b" },
    { name: "空标题用兜底名", title: "", expected: "未命名笔记" },
    { name: "纯空白用兜底名", title: "   ", expected: "未命名笔记" },
    { name: "仅非法字符 → 清洗为空 → 兜底", title: "///", expected: "未命名笔记" },
  ];
  for (const c of cases) {
    it(c.name, () => expect(sanitizeExportFilename(c.title)).toBe(c.expected));
  }

  it("超长标题截到 80 字符", () => {
    expect(sanitizeExportFilename("a".repeat(120))).toHaveLength(80);
  });

  it("自定义兜底名（备忘传「未命名备忘」）", () => {
    expect(sanitizeExportFilename("  ", "未命名备忘")).toBe("未命名备忘");
  });

  it("截断后恰好落在尾点上也会被剥除", () => {
    const title = `${"a".repeat(79)}.`;
    expect(sanitizeExportFilename(title)).toBe("a".repeat(79));
  });
});