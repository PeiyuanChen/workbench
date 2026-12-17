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

/** 行前缀解析（缩进感知）：indent 为行首空白，body 为剥掉前缀后的正文 */
function prefixOf(line: string): { kind: PrefixKind | null; indent: string; body: string } {
  const indent = /^\s*/.exec(line)![0];
  const rest = line.slice(indent.length);
  if (/^#{1,6}\s/.test(rest)) {
    const level = rest.match(/^#+/)![0].length;
    const kind = (H_PREFIX[`h${level}`] ? `h${level}` : null) as PrefixKind | null;
    return { kind, indent, body: kind ? rest.replace(/^#+\s+/, "") : rest };
  }
  if (/^[-*+]\s/.test(rest)) return { kind: "ul", indent, body: rest.replace(/^[-*+]\s+/, "") };
  if (/^\d+\.\s/.test(rest)) return { kind: "ol", indent, body: rest.replace(/^\d+\.\s+/, "") };
  return { kind: null, indent, body: rest };
}

/**
 * 行前缀切换：H2/H3/H4、无序/有序列表；跨行选区逐行处理，已是同类则摘除。
 * 缩进感知：加/换前缀保留各行行首缩进（嵌套列表不被打平）；摘除前缀连同缩进
 * 一起清掉（避免残留 ≥4 空格缩进被渲染成代码块）。有序编号按缩进层独立计数：
 * 新层从 1 起，回到外层继续该层序号（空行不打断）。
 */
export function toggleLinePrefix(s: EditState, kind: PrefixKind): EditState {
  const { value, selStart, selEnd } = s;
  const lineStart = value.lastIndexOf("\n", selStart - 1) + 1;
  let lineEnd = value.indexOf("\n", selEnd);
  if (lineEnd === -1) lineEnd = value.length;

  const block = value.slice(lineStart, lineEnd);
  const lines = block.split("\n");
  const isHeading = kind.startsWith("h");
  const wantHead = H_PREFIX[kind] ?? (kind === "ul" ? "- " : "");

  const olCount = new Map<string, number>(); // 每个缩进层独立计数
  const out = lines.map((line) => {
    if (line.trim() === "") return line; // 空行不加前缀
    const cur = prefixOf(line);
    // 已是同类 → 摘除（连缩进）；别的前缀/无前缀 → 替换/加上（保留缩进）
    if (cur.kind === kind) return cur.body;
    const n = (olCount.get(cur.indent) ?? 0) + 1;
    olCount.set(cur.indent, n);
    const head = isHeading ? wantHead : kind === "ul" ? "- " : `${n}. `;
    return `${cur.indent}${head}${cur.body}`;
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
 * 空列表项上的回车：子项反缩进一级（保留标记，光标落标记后，可继续写或再回车逐级退）；
 * 一级空项摘除标记退回普通段落。反缩进目标与 indentList 共用 outdentIndent。
 */
function enterOnEmptyItem(
  value: string,
  lineStart: number,
  lineEnd: number,
  line: string,
  indent: string,
): EditState {
  if (indent.length > 0) {
    const target = outdentIndent(value.slice(0, lineStart).split("\n"), line);
    const nextLine = line.slice(indent.length - target);
    const next = value.slice(0, lineStart) + nextLine + value.slice(lineEnd);
    const caret = lineStart + nextLine.length; // 空项正文为空，行尾即标记后
    return { value: next, selStart: caret, selEnd: caret };
  }
  const next = value.slice(0, lineStart) + value.slice(lineEnd);
  return { value: next, selStart: lineStart, selEnd: lineStart };
}

/**
 * 回车的列表延续规则（调用方负责只在纯 Enter、折叠光标时调用）：
 * - 当前行是「有内容」的列表项 → 换行并延续同型前缀（有序序号 +1，保留行首缩进）；
 * - 当前行是「空列表项」（只剩标记、无正文）→ 子项反缩进一级、一级项摘除标记退出列表；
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
    if (body.trim() === "") return enterOnEmptyItem(value, lineStart, lineEnd, line, indent);
    const insert = `\n${indent}${marker} `;
    const next = value.slice(0, selStart) + insert + value.slice(selStart);
    const caret = selStart + insert.length;
    return { value: next, selStart: caret, selEnd: caret };
  }

  const ol = /^(\s*)(\d+)\.\s+(.*)$/.exec(line);
  if (ol) {
    const [, indent, numText, body] = ol;
    if (body.trim() === "") return enterOnEmptyItem(value, lineStart, lineEnd, line, indent);
    const insert = `\n${indent}${Number(numText) + 1}. `;
    const next = value.slice(0, selStart) + insert + value.slice(selStart);
    const caret = selStart + insert.length;
    return { value: next, selStart: caret, selEnd: caret };
  }

  return null;
}

// ------------------------------------------------- 嵌套列表：缩进 / 反缩进

/** 列表行解析：行首缩进、标记、正文与「标记宽度」（内容列宽，不含缩进） */
function listInfo(line: string): { indent: string; marker: string; body: string; step: number } | null {
  const m = /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(line);
  if (!m) return null;
  const [, indent, marker, body] = m;
  // 内容列宽 = 标记 + 其后空白（CommonMark：子列表须缩进到父项内容列才成嵌套）
  const width = line.length - body.length;
  return { indent, marker, body, step: width - indent.length };
}

/** 缩进步长：上方最近非空行是列表项时取其标记宽度；否则 null（孤儿缩进 ≥4 空格会变代码块，不缩） */
function indentParentStep(above: string[]): number | null {
  for (let i = above.length - 1; i >= 0; i--) {
    if (above[i].trim() === "") continue;
    const p = listInfo(above[i]);
    return p ? p.step : null;
  }
  return null;
}

/** 反缩进目标缩进：对齐上方最近「缩进更小」的列表行（一次退一级）；无父项按自身标记宽度退 */
function outdentIndent(above: string[], line: string): number {
  const info = listInfo(line)!;
  const cur = info.indent.length;
  for (let i = above.length - 1; i >= 0; i--) {
    const p = listInfo(above[i]);
    if (p && p.indent.length < cur) return p.indent.length;
  }
  return Math.max(0, cur - info.step);
}

/**
 * 列表缩进/反缩进（Tab / Shift+Tab）：选区扩展到整行，只处理列表行。
 * - 块内没有任何列表行 → 返回 null，调用方不拦截，Tab 保持默认焦点导航；
 * - 缩进：步长 = 上方最近非空列表行的标记宽度（无序 2 空格、有序 3 空格，
 *   精确对齐 CommonMark 内容列）；上方没有列表项则该行不缩进；
 * - 反缩进：对齐上方最近缩进更小的列表行；无父项最多摘掉自身标记宽度的前导空格；
 * - 折叠光标保持折叠、按首行缩进增量平移；跨行选区覆盖整个改动块。
 * 不做有序重编号：markdown-it 渲染按首项 start 自动递增，源码序号不影响显示。
 */
export function indentList(s: EditState, dir: "in" | "out"): EditState | null {
  const { value, selStart, selEnd } = s;
  const lineStart = value.lastIndexOf("\n", selStart - 1) + 1;
  let lineEnd = value.indexOf("\n", selEnd);
  if (lineEnd === -1) lineEnd = value.length;

  const lines = value.slice(lineStart, lineEnd).split("\n");
  if (!lines.some((line) => listInfo(line) !== null)) return null;

  const above = value.slice(0, lineStart).split("\n");
  const out: string[] = [];
  let firstDelta = 0;
  lines.forEach((line, i) => {
    const info = listInfo(line);
    let nextLine = line;
    if (info) {
      const prev = above.concat(out); // 已处理行用新文本，多行选区逐行联动
      if (dir === "in") {
        const step = indentParentStep(prev);
        if (step !== null) nextLine = " ".repeat(step) + line;
      } else if (info.indent.length > 0) {
        const target = outdentIndent(prev, line);
        nextLine = line.slice(info.indent.length - target);
      }
    }
    if (i === 0) firstDelta = nextLine.length - line.length;
    out.push(nextLine);
  });

  const nextBlock = out.join("\n");
  const next = value.slice(0, lineStart) + nextBlock + value.slice(lineEnd);
  if (selStart === selEnd) {
    const caret = Math.max(lineStart, selStart + firstDelta);
    return { value: next, selStart: caret, selEnd: caret };
  }
  return { value: next, selStart: lineStart, selEnd: lineStart + nextBlock.length };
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
