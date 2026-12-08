// 全局检索纯逻辑测试（表驱动）：高亮切片、分组顺序、字段文案。
import { describe, expect, it } from "vitest";
import { fieldLabel, groupHits, splitHighlight } from "./search";
import type { SearchHit } from "../types";

function hit(type: SearchHit["type"], id: string, title = id): SearchHit {
  return {
    type,
    id,
    title,
    snippet: "",
    date: "2026-12-01",
    matched_fields: ["content"],
  };
}

describe("splitHighlight", () => {
  it.each([
    ["pagecache 与 PageCache", "pagecache", ["pagecache", "PageCache"], [" 与 "]],
    ["PageCache 缓存", "CACHE", ["Cache"], ["Page", " 缓存"]],
    ["架构演进与架构评审", "架构", ["架构", "架构"], ["演进与", "评审"]],
  ])("按大小写不敏感切分：%s / %s", (text, query, hits, gaps) => {
    const parts = splitHighlight(text, query);
    expect(parts.filter((p) => p.hit).map((p) => p.text)).toEqual(hits);
    expect(parts.filter((p) => !p.hit).map((p) => p.text)).toEqual(gaps);
    expect(parts.map((p) => p.text).join("")).toBe(text);
  });

  it("无命中或空查询返回整段原文", () => {
    expect(splitHighlight("pagecache", "mysql")).toEqual([
      { text: "pagecache", hit: false },
    ]);
    expect(splitHighlight("pagecache", "  ")).toEqual([
      { text: "pagecache", hit: false },
    ]);
  });
});

describe("groupHits", () => {
  it("按待办→备忘→笔记固定顺序分组，空组不出现", () => {
    const groups = groupHits([
      hit("note", "n1"),
      hit("todo", "t1"),
      hit("memo", "m1"),
      hit("todo", "t2"),
    ]);
    expect(groups.map((g) => [g.type, g.label, g.items.map((i) => i.id)])).toEqual([
      ["todo", "待办", ["t1", "t2"]],
      ["memo", "备忘", ["m1"]],
      ["note", "笔记", ["n1"]],
    ]);
    expect(groups.map((g) => g.tag)).toEqual(["t-red", "t-amber", "t-blue"]);
  });

  it("无命中返回空数组", () => {
    expect(groupHits([])).toEqual([]);
  });
});

describe("fieldLabel", () => {
  it.each([
    ["summary", "标题"],
    ["description", "描述"],
    ["categories", "分类"],
    ["title", "标题"],
    ["content", "正文"],
    ["tags", "标签"],
    ["unknown", "unknown"],
  ])("%s → %s", (field, label) => {
    expect(fieldLabel(field)).toBe(label);
  });
});