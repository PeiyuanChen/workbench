// mdedit 文档级纯函数测试（表驱动，钉住备忘/笔记共享的正文与标签规则）。
import { describe, expect, it } from "vitest";
import { composeDocBody, composePreview, parseTagsInput, stripLeadH1 } from "./mdedit";

describe("stripLeadH1：剥离正文首行 H1", () => {
  const cases: { name: string; input: string; expected: string }[] = [
    { name: "标准首行 H1 + 空行", input: "# 标题\n\n正文", expected: "正文" },
    { name: "H1 后无空行", input: "# 标题\n正文", expected: "正文" },
    { name: "# 与标题之间是制表符", input: "#\t标题\n\n正文", expected: "正文" },
    { name: "多个前导空行一并去掉", input: "# 标题\n\n\n正文", expected: "正文" },
    { name: "只有 H1（无尾换行）", input: "# 标题", expected: "" },
    { name: "没有 H1 原样返回", input: "正文\n# 不是首行", expected: "正文\n# 不是首行" },
    { name: "二级标题不算 H1", input: "## 二级\n正文", expected: "## 二级\n正文" },
    { name: "# 后无内容不算 H1", input: "#\n正文", expected: "#\n正文" },
    { name: "纯空白内容", input: "   \n", expected: "   \n" },
    // 首行恰为别的 H1：规则按「首行是 H1」剥离，不比对标题文字
    { name: "首行是另一个 H1 也剥离", input: "# 别的标题\n正文", expected: "正文" },
    { name: "空串", input: "", expected: "" },
  ];
  for (const c of cases) {
    it(c.name, () => expect(stripLeadH1(c.input)).toBe(c.expected));
  }
});

describe("composePreview：标题以 H1 合成（仅渲染）", () => {
  const cases: { name: string; title: string; body: string; expected: string }[] = [
    { name: "常规", title: "标题", body: "正文", expected: "# 标题\n\n正文" },
    { name: "标题去首尾空白", title: "  标题  ", body: "正文", expected: "# 标题\n\n正文" },
    { name: "空标题回退未命名", title: "   ", body: "正文", expected: "# 未命名\n\n正文" },
    { name: "空正文保留 H1", title: "标题", body: "", expected: "# 标题\n\n" },
  ];
  for (const c of cases) {
    it(c.name, () => expect(composePreview(c.title, c.body)).toBe(c.expected));
  }
});

describe("composeDocBody：保存正文形态（恒为首行 H1）", () => {
  const cases: { name: string; title: string; body: string; expected: string }[] = [
    { name: "常规正文", title: "标题", body: "正文", expected: "# 标题\n\n正文" },
    { name: "正文前后空白被裁掉", title: "标题", body: "  \n正文\n  ", expected: "# 标题\n\n正文" },
    { name: "空正文只保留 H1 行", title: "标题", body: "", expected: "# 标题\n" },
    { name: "纯空白正文等同空", title: "标题", body: " \n\t ", expected: "# 标题\n" },
    { name: "正文首尾空白（含制表符）被裁掉", title: "标题", body: "\t正文\t", expected: "# 标题\n\n正文" },
    { name: "正文内部制表符原样保留", title: "标题", body: "a\tb", expected: "# 标题\n\na\tb" },
    // 首行恰为别的 H1：composeDocBody 只负责补标题行，正文内 H1 原样保留
    { name: "正文首行另一个 H1 不被吞", title: "标题", body: "# 别的\n正文", expected: "# 标题\n\n# 别的\n正文" },
  ];
  for (const c of cases) {
    it(c.name, () => expect(composeDocBody(c.title, c.body)).toBe(c.expected));
  }
});

describe("parseTagsInput：标签输入解析", () => {
  const cases: { name: string; input: string; expected: string[] }[] = [
    { name: "英文逗号", input: "工作, 复盘", expected: ["工作", "复盘"] },
    { name: "中文逗号", input: "工作，复盘", expected: ["工作", "复盘"] },
    { name: "混用逗号与空白", input: " a , b，c ", expected: ["a", "b", "c"] },
    { name: "空项被丢弃", input: "a,,  ,b", expected: ["a", "b"] },
    { name: "空串", input: "", expected: [] },
    { name: "纯空白", input: "   ", expected: [] },
    // 当前行为：不去重（重复标签原样保留），由后端/用户自行治理
    { name: "重复标签保留", input: "a, a", expected: ["a", "a"] },
  ];
  for (const c of cases) {
    it(c.name, () => expect(parseTagsInput(c.input)).toEqual(c.expected));
  }
});