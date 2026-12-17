// mdedit 文档级纯函数测试（表驱动，钉住备忘/笔记共享的正文与标签规则）。
import { describe, expect, it } from "vitest";
import {
  composeDocBody,
  composePreview,
  enterOnList,
  indentList,
  insertImage,
  insertLink,
  normalizeLinkUrl,
  parseTagsInput,
  stripLeadH1,
  toggleLinePrefix,
  type EditState,
  type PrefixKind,
} from "./mdedit";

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

describe("insertImage：图片独占一行且不补空行", () => {
  const cases: { name: string; input: EditState; expected: string; focus: [number, number] }[] = [
    // 光标在非空行末：换一行即可，不补空行
    {
      name: "行末插入",
      input: { value: "正文", selStart: 2, selEnd: 2 },
      expected: "正文\n![](assets/x.png)",
      focus: [5, 5],
    },
    // 光标在行中：前后各一个换行，图片单独成行
    {
      name: "行中插入",
      input: { value: "前文后文", selStart: 2, selEnd: 2 },
      expected: "前文\n![](assets/x.png)\n后文",
      focus: [5, 5],
    },
    // 空行本身就是图片的位置，不额外加空行
    {
      name: "空行插入",
      input: { value: "上\n\n下", selStart: 2, selEnd: 2 },
      expected: "上\n![](assets/x.png)\n下",
      focus: [4, 4],
    },
    // 行首插入：只在图片后换行
    {
      name: "行首插入",
      input: { value: "正文", selStart: 0, selEnd: 0 },
      expected: "![](assets/x.png)\n正文",
      focus: [2, 2],
    },
    // 文末且前文已换行：不产生尾部空行
    {
      name: "文末已换行",
      input: { value: "正文\n", selStart: 3, selEnd: 3 },
      expected: "正文\n![](assets/x.png)",
      focus: [5, 5],
    },
    // 有选区：替换选区，图片仍单独成行
    {
      name: "替换选区",
      input: { value: "前替换后", selStart: 1, selEnd: 3 },
      expected: "前\n![](assets/x.png)\n后",
      focus: [4, 4],
    },
  ];
  for (const c of cases) {
    it(c.name, () => {
      const out = insertImage(c.input, "assets/x.png");
      expect(out.value).toBe(c.expected);
      expect([out.selStart, out.selEnd]).toEqual(c.focus);
    });
  }
});

describe("normalizeLinkUrl：链接地址归一", () => {
  const cases: { name: string; input: string; expected: string }[] = [
    { name: "已带 https", input: "https://example.com/a", expected: "https://example.com/a" },
    { name: "已带 http", input: "http://example.com", expected: "http://example.com" },
    { name: "已带 mailto", input: "mailto:a@b.com", expected: "mailto:a@b.com" },
    { name: "协议相对", input: "//cdn.example.com/x", expected: "//cdn.example.com/x" },
    { name: "站内路径", input: "/notes", expected: "/notes" },
    { name: "页内锚点", input: "#section", expected: "#section" },
    { name: "裸域名补 https", input: "example.com/a", expected: "https://example.com/a" },
    { name: "去掉首尾空白", input: "  https://example.com  ", expected: "https://example.com" },
    { name: "空串", input: "   ", expected: "" },
  ];
  for (const c of cases) {
    it(c.name, () => expect(normalizeLinkUrl(c.input)).toBe(c.expected));
  }
});

describe("insertLink：标准 Markdown 行内链接", () => {
  it("无选区：预填链接文字并选中它", () => {
    const out = insertLink({ value: "", selStart: 0, selEnd: 0 }, "https://example.com");
    expect(out.value).toBe("[链接文字](https://example.com)");
    expect([out.selStart, out.selEnd]).toEqual([1, 5]); // 选中「链接文字」
  });

  it("有选区：选区文字作链接文字", () => {
    const out = insertLink({ value: "阿里云", selStart: 0, selEnd: 3 }, "bailian.console.aliyun.com");
    expect(out.value).toBe("[阿里云](https://bailian.console.aliyun.com)");
    expect([out.selStart, out.selEnd]).toEqual([1, 4]);
  });

  it("光标在文本中间：原样保留两侧内容", () => {
    const out = insertLink({ value: "ab", selStart: 1, selEnd: 1 }, "https://x.y");
    expect(out.value).toBe("a[链接文字](https://x.y)b");
  });
});

describe("indentList：列表缩进 / 反缩进（Tab / Shift+Tab）", () => {
  const cases: {
    name: string;
    input: EditState;
    dir: "in" | "out";
    expected: string | null; // null = 不拦截（块内无列表行）
    focus?: [number, number];
  }[] = [
    {
      name: "无序父项下 Tab：缩进 2 空格，光标随增量平移",
      input: { value: "- a\n- b", selStart: 6, selEnd: 6 },
      dir: "in",
      expected: "- a\n  - b",
      focus: [8, 8],
    },
    {
      name: "有序父项下 Tab：缩进 3 空格（对齐 1. 内容列）",
      input: { value: "1. a\n1. b", selStart: 8, selEnd: 8 },
      dir: "in",
      expected: "1. a\n   1. b",
      focus: [11, 11],
    },
    {
      name: "有序子项 Shift+Tab：退回一级",
      input: { value: "1. a\n   1. b", selStart: 11, selEnd: 11 },
      dir: "out",
      expected: "1. a\n1. b",
      focus: [8, 8],
    },
    {
      name: "无序子项 Shift+Tab：退回一级",
      input: { value: "- a\n  - b", selStart: 8, selEnd: 8 },
      dir: "out",
      expected: "- a\n- b",
      focus: [6, 6],
    },
    {
      name: "跨行选区：逐行缩进，选区覆盖改动块",
      input: { value: "- a\n- b\n- c", selStart: 4, selEnd: 11 },
      dir: "in",
      expected: "- a\n  - b\n  - c",
      focus: [4, 15],
    },
    {
      name: "普通段落：返回 null，Tab 保持焦点导航",
      input: { value: "普通段落", selStart: 2, selEnd: 2 },
      dir: "in",
      expected: null,
    },
    {
      name: "多行但无列表行：返回 null",
      input: { value: "para\ntext", selStart: 0, selEnd: 9 },
      dir: "in",
      expected: null,
    },
    {
      name: "首个列表项上方无父项：不缩进（防孤儿缩进变代码块）",
      input: { value: "- a", selStart: 2, selEnd: 2 },
      dir: "in",
      expected: "- a",
      focus: [2, 2],
    },
    {
      name: "上方是普通段落：不缩进",
      input: { value: "para\n- a", selStart: 6, selEnd: 6 },
      dir: "in",
      expected: "para\n- a",
      focus: [6, 6],
    },
    {
      name: "无序项挂到有序父项下：按父项标记宽 3 缩进",
      input: { value: "1. a\n- b", selStart: 6, selEnd: 6 },
      dir: "in",
      expected: "1. a\n   - b",
      focus: [9, 9],
    },
    {
      name: "孤儿缩进反缩进：无父项按自身标记宽退",
      input: { value: "  - a", selStart: 4, selEnd: 4 },
      dir: "out",
      expected: "- a",
      focus: [2, 2],
    },
    {
      name: "反缩进越过同级兄弟：对齐到更浅的父项",
      input: { value: "- a\n  - b\n  - c", selStart: 14, selEnd: 14 },
      dir: "out",
      expected: "- a\n  - b\n- c",
      focus: [12, 12],
    },
    {
      name: "父项与子项之间有空行：仍认父项（宽松列表）",
      input: { value: "- a\n\n- b", selStart: 7, selEnd: 7 },
      dir: "in",
      expected: "- a\n\n  - b",
      focus: [9, 9],
    },
    {
      name: "两位数序号父项：标记宽 4",
      input: { value: "10. a\n1. b", selStart: 7, selEnd: 7 },
      dir: "in",
      expected: "10. a\n    1. b",
      focus: [11, 11],
    },
    {
      name: "光标在缩进区内：反缩进后夹到行首",
      input: { value: "  - a", selStart: 0, selEnd: 0 },
      dir: "out",
      expected: "- a",
      focus: [0, 0],
    },
    {
      name: "空列表项也是列表行：可缩进",
      input: { value: "- a\n- ", selStart: 6, selEnd: 6 },
      dir: "in",
      expected: "- a\n  - ",
      focus: [8, 8],
    },
    {
      name: "选区含非列表行：该行原样保留",
      input: { value: "- a\n- b\npara", selStart: 0, selEnd: 12 },
      dir: "in",
      expected: "- a\n  - b\npara",
      focus: [0, 14],
    },
    {
      name: "有序孤儿缩进：按自身标记宽 3 退",
      input: { value: "   1. a", selStart: 5, selEnd: 5 },
      dir: "out",
      expected: "1. a",
      focus: [2, 2],
    },
  ];
  for (const c of cases) {
    it(c.name, () => {
      const out = indentList(c.input, c.dir);
      if (c.expected === null) {
        expect(out).toBeNull();
        return;
      }
      expect(out!.value).toBe(c.expected);
      expect([out!.selStart, out!.selEnd]).toEqual(c.focus);
    });
  }
});

describe("enterOnList：回车续列表 / 空项分级退出", () => {
  const cases: {
    name: string;
    input: EditState;
    expected: string | null; // null = 交回浏览器默认换行
    focus?: [number, number];
  }[] = [
    {
      name: "一级无序项续行",
      input: { value: "- a", selStart: 3, selEnd: 3 },
      expected: "- a\n- ",
      focus: [6, 6],
    },
    {
      name: "二级项续行保留缩进",
      input: { value: "- a\n  - b", selStart: 9, selEnd: 9 },
      expected: "- a\n  - b\n  - ",
      focus: [14, 14],
    },
    {
      name: "有序项续行序号 +1",
      input: { value: "1. a", selStart: 4, selEnd: 4 },
      expected: "1. a\n2. ",
      focus: [8, 8],
    },
    {
      name: "二级有序项续行：保留缩进且序号 +1",
      input: { value: "1. a\n   2. b", selStart: 12, selEnd: 12 },
      expected: "1. a\n   2. b\n   3. ",
      focus: [19, 19],
    },
    {
      name: "空二级项回车：反缩进一级，保留标记",
      input: { value: "- a\n  - ", selStart: 8, selEnd: 8 },
      expected: "- a\n- ",
      focus: [6, 6],
    },
    {
      name: "空二级有序项回车：反缩进一级",
      input: { value: "1. a\n   2. ", selStart: 11, selEnd: 11 },
      expected: "1. a\n2. ",
      focus: [8, 8],
    },
    {
      name: "空三级项回车：只退一级（逐级退出）",
      input: { value: "- a\n  - b\n    - ", selStart: 16, selEnd: 16 },
      expected: "- a\n  - b\n  - ",
      focus: [14, 14],
    },
    {
      name: "空一级项回车：摘标记退出列表（现状回归）",
      input: { value: "- a\n- ", selStart: 6, selEnd: 6 },
      expected: "- a\n",
      focus: [4, 4],
    },
    {
      name: "光标在二级项行中：断点切分，后半段成新项正文",
      input: { value: "- a\n  - bc", selStart: 9, selEnd: 9 },
      expected: "- a\n  - b\n  - c",
      focus: [14, 14],
    },
    {
      name: "普通段落：返回 null 走默认换行",
      input: { value: "para", selStart: 4, selEnd: 4 },
      expected: null,
    },
    {
      name: "有选区：返回 null 走默认行为",
      input: { value: "- a", selStart: 0, selEnd: 3 },
      expected: null,
    },
  ];
  for (const c of cases) {
    it(c.name, () => {
      const out = enterOnList(c.input);
      if (c.expected === null) {
        expect(out).toBeNull();
        return;
      }
      expect(out!.value).toBe(c.expected);
      expect([out!.selStart, out!.selEnd]).toEqual(c.focus);
    });
  }
});

describe("toggleLinePrefix：行前缀切换（缩进感知）", () => {
  const cases: {
    name: string;
    input: EditState;
    kind: PrefixKind;
    expected: string;
    focus: [number, number];
  }[] = [
    {
      name: "普通行加无序前缀",
      input: { value: "text", selStart: 2, selEnd: 2 },
      kind: "ul",
      expected: "- text",
      focus: [0, 6],
    },
    {
      name: "已是同类：摘除前缀",
      input: { value: "- text", selStart: 3, selEnd: 3 },
      kind: "ul",
      expected: "text",
      focus: [0, 4],
    },
    {
      name: "缩进列表行摘除：不叠前缀，连缩进一起清掉",
      input: { value: "  - text", selStart: 5, selEnd: 5 },
      kind: "ul",
      expected: "text",
      focus: [0, 4],
    },
    {
      name: "缩进普通行加前缀：保留缩进",
      input: { value: "  text", selStart: 4, selEnd: 4 },
      kind: "ul",
      expected: "  - text",
      focus: [0, 8],
    },
    {
      name: "缩进无序组换有序：保留缩进、组内从 1 编号",
      input: { value: "  - a\n  - b", selStart: 0, selEnd: 11 },
      kind: "ol",
      expected: "  1. a\n  2. b",
      focus: [0, 13],
    },
    {
      name: "有序编号按缩进层独立计数：新层从 1 起、回外层续号",
      input: { value: "a\n  b\nc", selStart: 0, selEnd: 8 },
      kind: "ol",
      expected: "1. a\n  1. b\n2. c",
      focus: [0, 16],
    },
    {
      name: "缩进有序换无序：保留缩进",
      input: { value: "   1. a", selStart: 5, selEnd: 5 },
      kind: "ul",
      expected: "   - a",
      focus: [0, 6],
    },
    {
      name: "标题切换不受影响",
      input: { value: "text", selStart: 2, selEnd: 2 },
      kind: "h2",
      expected: "## text",
      focus: [0, 7],
    },
    {
      name: "空行不打断有序编号组、也不加前缀",
      input: { value: "a\n\nb", selStart: 0, selEnd: 5 },
      kind: "ol",
      expected: "1. a\n\n2. b",
      focus: [0, 10],
    },
    {
      name: "摘除前缀时空行原样保留",
      input: { value: "- a\n\n- b", selStart: 0, selEnd: 8 },
      kind: "ul",
      expected: "a\n\nb",
      focus: [0, 4],
    },
    {
      name: "多行普通文本加有序：顺序编号（回归）",
      input: { value: "a\nb\nc", selStart: 0, selEnd: 5 },
      kind: "ol",
      expected: "1. a\n2. b\n3. c",
      focus: [0, 14],
    },
  ];
  for (const c of cases) {
    it(c.name, () => {
      const out = toggleLinePrefix(c.input, c.kind);
      expect(out.value).toBe(c.expected);
      expect([out.selStart, out.selEnd]).toEqual(c.focus);
    });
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