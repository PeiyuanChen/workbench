// Markdown 编辑器（textarea）选区操作纯函数。
//
// 统一以 { value, selStart, selEnd } 为入参/出参；组件在调用后 nextTick 把
// selStart/selEnd 写回 textarea。所有函数不依赖 DOM，便于理解与单测。

export interface EditState {
  value: string;
  selStart: number;
  selEnd: number;
}

export type PrefixKind = "h2" | "h3" | "h4" | "ul" | "ol";

/** 表格模板：前导空行（markdown-it 要求表头前必须有空行才成表） */
export const TABLE_TEMPLATE = "\n| 列1 | 列2 | 列3 |\n| --- | --- | --- |\n|  |  |  |\n";

const H_PREFIX: Record<string, string> = { h2: "## ", h3: "### ", h4: "#### " };

/** 剥离正文首行 H1（标题由独立标题框承载，编辑区不出现 H1）；无 H1 则原样返回 */
export function stripLeadH1(content: string): string {
  const m = /^#[ \t]+\S.*\n?/.exec(content);
  if (!m || !/^#[ \t]+/.test(m[0])) return content;
  return content.slice(m[0].length).replace(/^\n+/, "");
}

/** 行内包裹：**粗体** / *斜体*；有选区包选区并选中文内文字，无选区插空对 */
export function wrapInline(s: EditState, marker: "**" | "*"): EditState {
  const { value, selStart, selEnd } = s;
  const selected = value.slice(selStart, selEnd);
  const next = value.slice(0, selStart) + marker + selected + marker + value.slice(selEnd);
  if (selStart === selEnd) {
    const caret = selStart + marker.length;
    return { value: next, selStart: caret, selEnd: caret };
  }
  return { value: next, selStart: selStart + marker.length, selEnd: selEnd + marker.length };
}

function prefixOf(line: string): { kind: PrefixKind | null; body: string } {
  if (/^#{1,6}\s/.test(line)) {
    const level = line.match(/^#+/)![0].length;
    const kind = (H_PREFIX[`h${level}`] ? `h${level}` : null) as PrefixKind | null;
    return { kind, body: kind ? line.replace(/^#+\s+/, "") : line };
  }
  if (/^[-*+]\s/.test(line)) return { kind: "ul", body: line.replace(/^[-*+]\s+/, "") };
  if (/^\d+\.\s/.test(line)) return { kind: "ol", body: line.replace(/^\d+\.\s+/, "") };
  return { kind: null, body: line };
}

/** 行前缀切换：H2/H3/H4、无序/有序列表；跨行选区逐行处理，已是同类则摘除 */
export function toggleLinePrefix(s: EditState, kind: PrefixKind): EditState {
  const { value, selStart, selEnd } = s;
  const lineStart = value.lastIndexOf("\n", selStart - 1) + 1;
  let lineEnd = value.indexOf("\n", selEnd);
  if (lineEnd === -1) lineEnd = value.length;

  const block = value.slice(lineStart, lineEnd);
  const lines = block.split("\n");
  const wantHead = H_PREFIX[kind] ?? (kind === "ul" ? "- " : "1. ");
  const isHeading = kind.startsWith("h");

  const out = lines.map((line, i) => {
    if (line.trim() === "") return line; // 空行不加前缀
    const cur = prefixOf(line);
    // 已是同级 → 摘除；是别的前缀 → 替换；无前缀 → 加上
    const head = isHeading
      ? wantHead
      : kind === "ul"
        ? "- "
        : `${i + 1}. `;
    if (cur.kind === kind) return cur.body;
    if (cur.kind !== null) {
      if (kind === "ol") return `${i + 1}. ${cur.body}`;
      return `${head}${cur.body}`;
    }
    return `${head}${line}`;
  });

  const nextBlock = out.join("\n");
  const next = value.slice(0, lineStart) + nextBlock + value.slice(lineEnd);
  return { value: next, selStart: lineStart, selEnd: lineStart + nextBlock.length };
}

/**
 * 引用块切换：选区覆盖的每个非空行加/摘一层 `> ` 前缀。
 * - 选区所有非空行都已带引用 → 整体摘掉一层（多层引用逐层退）；
 * - 否则统一加一层，保留行内已有的标题/列表前缀（引用里可以套标题、列表）。
 * 空行原样保留：空行会中断引用块，需要连续引用时用户可自行给空行补 `>`。
 */
export function toggleQuote(s: EditState): EditState {
  const { value, selStart, selEnd } = s;
  const lineStart = value.lastIndexOf("\n", selStart - 1) + 1;
  let lineEnd = value.indexOf("\n", selEnd);
  if (lineEnd === -1) lineEnd = value.length;

  const block = value.slice(lineStart, lineEnd);
  const lines = block.split("\n");
  const nonEmpty = lines.filter((line) => line.trim() !== "");
  const allQuoted = nonEmpty.length > 0 && nonEmpty.every((line) => line.startsWith(">"));

  const out = lines.map((line) => {
    if (line.trim() === "") return line;
    return allQuoted ? line.replace(/^>\s?/, "") : `> ${line}`;
  });

  const nextBlock = out.join("\n");
  const next = value.slice(0, lineStart) + nextBlock + value.slice(lineEnd);
  return { value: next, selStart: lineStart, selEnd: lineStart + nextBlock.length };
}

/**
 * 代码块插入/包裹（围栏用 ```，与文档约定一致）：
 * - 无选区：插入空围栏，光标落在围栏内首行，可直接开始写代码；
 * - 有选区：把选中文本原样包进围栏（保留缩进，不做任何转义），并选中围栏内文本。
 * 块前后的空行由 insertBlock 统一保证，避免与上文粘连导致围栏不生效。
 */
export function insertCodeBlock(s: EditState): EditState {
  const { value, selStart, selEnd } = s;
  if (selStart === selEnd) {
    return insertBlock(s, "```\n\n```\n", [4, 4]);
  }
  const selected = value.slice(selStart, selEnd);
  const collapsed: EditState = {
    value: value.slice(0, selStart) + value.slice(selEnd),
    selStart,
    selEnd: selStart,
  };
  const block = `\`\`\`\n${selected}\n\`\`\`\n`;
  return insertBlock(collapsed, block, [4, 4 + selected.length]);
}

/**
 * 回车的列表延续规则（调用方负责只在纯 Enter、折叠光标时调用）：
 * - 当前行是「有内容」的列表项 → 换行并延续同型前缀（有序序号 +1，保留行首缩进）；
 * - 当前行是「空列表项」（只剩标记、无正文）→ 整行摘除标记，退回普通段落，不再延续；
 * - 当前行不是列表项 → 返回 null，交回浏览器默认换行。
 * 无序标记 - * + 原样沿用；有序列表按当前序号自增；光标在行中时由断点切分，
 * 后半段自然成为新项正文。
 */
export function enterOnList(s: EditState): EditState | null {
  const { value, selStart, selEnd } = s;
  if (selStart !== selEnd) return null; // 有选区的回车交默认行为（删选区再换行）

  const lineStart = value.lastIndexOf("\n", selStart - 1) + 1;
  let lineEnd = value.indexOf("\n", selStart);
  if (lineEnd === -1) lineEnd = value.length;
  const line = value.slice(lineStart, lineEnd);

  const ul = /^(\s*)([-*+])\s+(.*)$/.exec(line);
  if (ul) {
    const [, indent, marker, body] = ul;
    if (body.trim() === "") {
      // 空项：整行（含标记）摘除，光标落到原行首成为普通空段落
      const next = value.slice(0, lineStart) + value.slice(lineEnd);
      return { value: next, selStart: lineStart, selEnd: lineStart };
    }
    const insert = `\n${indent}${marker} `;
    const next = value.slice(0, selStart) + insert + value.slice(selStart);
    const caret = selStart + insert.length;
    return { value: next, selStart: caret, selEnd: caret };
  }

  const ol = /^(\s*)(\d+)\.\s+(.*)$/.exec(line);
  if (ol) {
    const [, indent, numText, body] = ol;
    if (body.trim() === "") {
      const next = value.slice(0, lineStart) + value.slice(lineEnd);
      return { value: next, selStart: lineStart, selEnd: lineStart };
    }
    const insert = `\n${indent}${Number(numText) + 1}. `;
    const next = value.slice(0, selStart) + insert + value.slice(selStart);
    const caret = selStart + insert.length;
    return { value: next, selStart: caret, selEnd: caret };
  }

  return null;
}

/**
 * 在光标处插入块级文本（表格/代码围栏）：保证与前文之间有空行。
 * focus [起, 止] 为相对插入内容开头的最终选区（如表格首个空格）。
 */
export function insertBlock(s: EditState, block: string, focus: [number, number]): EditState {
  const { value, selStart } = s;
  let insert = block;
  let at = selStart;
  const before = value.slice(0, at);
  // 插入位置不在行首 → 先换行；前文紧邻非空行 → 补一个空行
  if (at > 0 && !before.endsWith("\n")) {
    insert = `\n${insert}`;
  }
  const prevLine = before.split("\n").at(-1) ?? "";
  if (prevLine.trim() !== "") {
    insert = `\n${insert}`;
  }
  const next = value.slice(0, at) + insert + value.slice(at);
  const base = at + insert.indexOf(block); // block 在 insert 内的起点
  return { value: next, selStart: base + focus[0], selEnd: base + focus[1] };
}

/**
 * 图片插入：图片独占一行，但**不在上下额外补空行**（原 insertBlock 会补，
 * 图片两侧显得很空）。只在光标前后紧邻非空文本时各补一个换行把它单独成行；
 * 行首、行尾、空行处一律不补。
 * focus 为相对插入内容开头的最终选区：落在 `![` 与 `]` 之间，便于填写 alt。
 */
export function insertImage(s: EditState, path: string): EditState {
  const { value, selStart, selEnd } = s;
  const img = `![](${path})`;
  const before = value.slice(0, selStart);
  const after = value.slice(selEnd);
  const pre = before.length > 0 && !before.endsWith("\n") ? "\n" : "";
  const post = after.length > 0 && !after.startsWith("\n") ? "\n" : "";
  const next = before + pre + img + post + after;
  const base = before.length + pre.length;
  const alt = img.indexOf("[]") + 1;
  return { value: next, selStart: base + alt, selEnd: base + alt };
}

/**
 * 链接地址归一：无协议且不是站内路径/锚点时补 `https://`，
 * 避免 `[文字](example.com)` 被浏览器当成工作台内的相对链接。
 */
export function normalizeLinkUrl(input: string): string {
  const url = input.trim();
  if (!url) return "";
  if (
    /^[a-z][a-z0-9+.-]*:/i.test(url) ||
    url.startsWith("//") ||
    url.startsWith("/") ||
    url.startsWith("#")
  ) {
    return url;
  }
  return `https://${url}`;
}

/**
 * 链接插入：标准 Markdown 行内链接 `[文字](URL)`。
 * 有选区 → 用选区文字作链接文字；无选区 → 预填「链接文字」。
 * 插入后选中链接文字，直接输入即可覆盖。
 */
export function insertLink(s: EditState, url: string): EditState {
  const { value, selStart, selEnd } = s;
  const text = value.slice(selStart, selEnd) || "链接文字";
  const link = `[${text}](${normalizeLinkUrl(url)})`;
  const next = value.slice(0, selStart) + link + value.slice(selEnd);
  return { value: next, selStart: selStart + 1, selEnd: selStart + 1 + text.length };
}

// ------------------------------------------------- 备忘/笔记共享的文档级纯函数

/** 标签输入框 → 标签数组（中英文逗号分隔，去空白与空项） */
export function parseTagsInput(input: string): string[] {
  return input
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 预览源：标题以 H1 合成（仅渲染，从不入库；编辑区不出现 H1） */
export function composePreview(title: string, body: string): string {
  return `# ${title.trim() || "未命名"}\n\n${body}`;
}

/**
 * 保存正文：统一由前端合成首行 H1，恒命中服务端 _compose_body 的"首行匹配"分支，
 * GET→PUT 幂等、杜绝双 H1；正文为空时只保留 H1 行。
 */
export function composeDocBody(title: string, body: string): string {
  const trimmed = body.trim();
  return trimmed ? `# ${title}\n\n${trimmed}` : `# ${title}\n`;
}
