// rewriteAssetSrc：相对 assets/ 图片 → 后端资产端点。
// 重点钉住「percent-encode 幂等归一」：中文资产名不得被二次编码成 %25E8…
import { describe, expect, it } from "vitest";
import { renderMarkdown, rewriteAssetSrc } from "./markdown";

const BASE = "/api/memos/assets";

describe("rewriteAssetSrc：相对路径三种前缀", () => {
  const cases: { name: string; src: string }[] = [
    { name: "根层 assets/", src: "assets/x.png" },
    { name: "./assets/", src: "./assets/x.png" },
    { name: "一层 ../", src: "../assets/x.png" },
    { name: "两层 ../../", src: "../../assets/x.png" },
  ];
  for (const c of cases) {
    it(c.name, () => {
      expect(rewriteAssetSrc(c.src, BASE)).toBe("/api/memos/assets/x.png");
    });
  }
});

describe("rewriteAssetSrc：不改写的输入返回 null", () => {
  const cases: { name: string; src: string }[] = [
    { name: "外链 https", src: "https://example.com/a.png" },
    { name: "协议相对 //", src: "//cdn.example.com/a.png" },
    { name: "根路径绝对路径", src: "/assets/x.png" },
    { name: "页内锚点", src: "#frag" },
    { name: "data URI", src: "data:image/png;base64,AAAA" },
    { name: "空串", src: "" },
    { name: "非 assets 相对路径", src: "img/x.png" },
    { name: "路径段含 ..", src: "assets/../x.png" },
    { name: "路径段含空段", src: "assets/a//x.png" },
    { name: "assets/ 后为空", src: "assets/" },
  ];
  for (const c of cases) {
    it(c.name, () => expect(rewriteAssetSrc(c.src, BASE)).toBeNull());
  }

  it("imageBase 为 null 时整体不改写（时间线场景）", () => {
    expect(rewriteAssetSrc("assets/x.png", null)).toBeNull();
  });
});

// 嵌套（二级）列表渲染：钉住展示侧现状 —— markdown-it 原生支持，
// 缩进对齐父项内容列（无序 2 空格 / 有序 3 空格）即成嵌套，防将来改渲染规则回退。
describe("renderMarkdown：嵌套列表", () => {
  const render = (src: string) => renderMarkdown(src, { imageBase: null });

  it("二级无序列表：ul 嵌在 li 内", () => {
    const html = render("- a\n  - b");
    expect(html).toMatch(/<ul>\s*<li>a\s*<ul>\s*<li>b<\/li>\s*<\/ul>\s*<\/li>\s*<\/ul>/);
  });

  it("二级有序列表：ol 嵌在 li 内（3 空格对齐内容列）", () => {
    const html = render("1. a\n   1. b");
    expect(html).toMatch(/<ol>\s*<li>a\s*<ol>\s*<li>b<\/li>\s*<\/ol>\s*<\/li>\s*<\/ol>/);
  });

  it("无序套有序：混合嵌套", () => {
    const html = render("- a\n  1. b");
    expect(html).toMatch(/<ul>\s*<li>a\s*<ol>\s*<li>b<\/li>\s*<\/ol>\s*<\/li>\s*<\/ul>/);
  });

  it("三级无序列表：逐层嵌套", () => {
    const html = render("- a\n  - b\n    - c");
    expect(html).toMatch(/<li>a\s*<ul>\s*<li>b\s*<ul>\s*<li>c<\/li>/);
  });

  it("缩进不足（1 空格）不成嵌套：按同级兄弟项渲染", () => {
    const html = render("- a\n - b");
    expect(html).not.toMatch(/<li>a\s*<ul>/);
    expect(html).toMatch(/<li>a<\/li>\s*<li>b<\/li>/);
  });
});

describe("rewriteAssetSrc：percent-encode 幂等归一", () => {
  it("中文资产名编码一次，不出现 %25 二次编码", () => {
    const out = rewriteAssetSrc("assets/架构图.png", BASE);
    expect(out).toBe("/api/memos/assets/%E6%9E%B6%E6%9E%84%E5%9B%BE.png");
    expect(out).not.toContain("%25");
  });

  it("已编码输入再改写保持同一结果（幂等）", () => {
    const encoded = "assets/%E6%9E%B6%E6%9E%84%E5%9B%BE.png";
    expect(rewriteAssetSrc(encoded, BASE)).toBe(
      rewriteAssetSrc("assets/架构图.png", BASE),
    );
  });

  it("畸形 % 序列兜底为整体编码，不吞图", () => {
    expect(rewriteAssetSrc("assets/100%.png", BASE)).toBe("/api/memos/assets/100%25.png");
  });
});