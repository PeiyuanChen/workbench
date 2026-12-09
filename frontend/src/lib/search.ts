// 全局检索的纯展示逻辑（无请求、无 Vue 依赖）：高亮切片、分组、字段名文案。
//
// 后端返回 snippet 已按「首个命中点 ±40 字」截好；这里只负责把命中词切成
// 可渲染片段（<mark>），并给前端固定的「待办 / 备忘 / 笔记」分组顺序。
// 匹配规则与后端一致：大小写不敏感、保留原文大小写。
import type { SearchHit, SearchHitType } from "../types";

export interface HighlightPart {
  text: string;
  hit: boolean;
}

/** 把文本按查询词切成高亮/非高亮片段；query 为空或无命中时返回整段原文。 */
export function splitHighlight(text: string, query: string): HighlightPart[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [{ text, hit: false }];
  const lower = text.toLowerCase();
  const parts: HighlightPart[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const idx = lower.indexOf(needle, cursor);
    if (idx < 0) break;
    if (idx > cursor) parts.push({ text: text.slice(cursor, idx), hit: false });
    parts.push({ text: text.slice(idx, idx + needle.length), hit: true });
    cursor = idx + needle.length;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), hit: false });
  return parts.length ? parts : [{ text, hit: false }];
}

/** 命中字段名 → 中文展示文案（后端字段契约见 routes_search/service） */
const FIELD_LABELS: Record<string, string> = {
  summary: "标题",
  description: "描述",
  categories: "分类",
  title: "标题",
  content: "正文",
  tags: "标签",
};

export function fieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? field;
}

/** 分组展示顺序与视觉标签（标签色走 app.css 的 .t-* token） */
export const SEARCH_TYPE_META: Record<
  SearchHitType,
  { label: string; tag: string }
> = {
  todo: { label: "待办", tag: "t-red" },
  memo: { label: "备忘", tag: "t-amber" },
  note: { label: "笔记", tag: "t-blue" },
};

export interface SearchGroup {
  type: SearchHitType;
  label: string;
  tag: string;
  items: SearchHit[];
}

/** 按「待办 → 备忘 → 笔记」固定顺序分组，组内保持后端排序，空组不返回。 */
export function groupHits(items: SearchHit[]): SearchGroup[] {
  return (Object.keys(SEARCH_TYPE_META) as SearchHitType[])
    .map((type) => ({
      type,
      ...SEARCH_TYPE_META[type],
      items: items.filter((hit) => hit.type === type),
    }))
    .filter((group) => group.items.length > 0);
}