// folders 组树/归属/前缀替换纯函数测试（ADR-0002：后端只给扁平 folders）。
import { describe, expect, it } from "vitest";
import { buildFolderTree, isInFolder, replaceFolderPrefix, type FolderNode } from "./folders";
import type { NoteFolder } from "../types";

function find(nodes: FolderNode[], path: string): FolderNode | undefined {
  for (const n of nodes) {
    if (n.path === path) return n;
    const hit = find(n.children, path);
    if (hit) return hit;
  }
  return undefined;
}

describe("buildFolderTree：扁平列表 → 树", () => {
  it("父子挂接与 depth 计算（乱序入参也可）", () => {
    const folders: NoteFolder[] = [
      { path: "k8s/网络", name: "网络" },
      { path: "读书", name: "读书" },
      { path: "k8s", name: "k8s" },
      { path: "k8s/网络/cni", name: "cni" },
    ];
    const tree = buildFolderTree(folders);
    expect(tree.map((n) => n.path).sort()).toEqual(["k8s", "读书"]);
    const k8s = find(tree, "k8s")!;
    expect(k8s.depth).toBe(1);
    expect(k8s.children.map((n) => n.path).sort()).toEqual(["k8s/网络"]);
    const net = find(tree, "k8s/网络")!;
    expect(net.depth).toBe(2);
    expect(net.children.map((n) => n.path)).toEqual(["k8s/网络/cni"]);
    expect(find(tree, "k8s/网络/cni")!.depth).toBe(3);
  });

  it("空列表返回空树", () => {
    expect(buildFolderTree([])).toEqual([]);
  });

  it("孤儿段兜底挂根（理论不可达，不丢数据）", () => {
    const tree = buildFolderTree([{ path: "a/b", name: "b" }]);
    expect(tree.map((n) => n.path)).toEqual(["a/b"]);
    expect(tree[0].depth).toBe(2);
  });
});

describe("isInFolder：本层或子树归属", () => {
  const cases: { name: string; noteFolder: string; folder: string; expected: boolean }[] = [
    { name: "同层", noteFolder: "k8s", folder: "k8s", expected: true },
    { name: "子树", noteFolder: "k8s/网络", folder: "k8s", expected: true },
    { name: "深层子树", noteFolder: "k8s/网络/cni", folder: "k8s", expected: true },
    { name: "前缀相同的兄弟", noteFolder: "k8s2", folder: "k8s", expected: false },
    { name: "根层散放精确匹配", noteFolder: "", folder: "", expected: true },
    { name: "根层不属于某文件夹", noteFolder: "k8s", folder: "", expected: false },
    { name: "文件夹不包含根层散放", noteFolder: "", folder: "k8s", expected: false },
  ];
  for (const c of cases) {
    it(c.name, () => expect(isInFolder(c.noteFolder, c.folder)).toBe(c.expected));
  }
});

describe("replaceFolderPrefix：改名后同步选中态", () => {
  const cases: { name: string; path: string; oldPrefix: string; newPrefix: string; expected: string }[] = [
    { name: "路径正好是被改名文件夹", path: "k8s", oldPrefix: "k8s", newPrefix: "云原生", expected: "云原生" },
    { name: "子树路径替换前缀", path: "k8s/网络", oldPrefix: "k8s", newPrefix: "云原生", expected: "云原生/网络" },
    { name: "深层子树", path: "k8s/网络/cni", oldPrefix: "k8s", newPrefix: "云原生", expected: "云原生/网络/cni" },
    { name: "前缀相同的兄弟不误伤", path: "k8s2", oldPrefix: "k8s", newPrefix: "云原生", expected: "k8s2" },
    { name: "无关路径原样", path: "读书", oldPrefix: "k8s", newPrefix: "云原生", expected: "读书" },
    { name: "根层空串原样（调用方先行排除）", path: "", oldPrefix: "k8s", newPrefix: "云原生", expected: "" },
  ];
  for (const c of cases) {
    it(c.name, () => expect(replaceFolderPrefix(c.path, c.oldPrefix, c.newPrefix)).toBe(c.expected));
  }
});