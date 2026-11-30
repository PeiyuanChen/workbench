// rewriteAssetSrc：相对 assets/ 图片 → 后端资产端点。
// 重点钉住「percent-encode 幂等归一」：中文资产名不得被二次编码成 %25E8…
import { describe, expect, it } from "vitest";
import { rewriteAssetSrc } from "./markdown";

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
      expect(rewriteAssetSrc(c.src, BASE, "me")).toBe("/api/memos/assets/x.png?user=me");
    });
  }

  it("无 user 时不拼 query", () => {
    expect(rewriteAssetSrc("assets/x.png", BASE)).toBe("/api/memos/assets/x.png");
  });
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
    it(c.name, () => expect(rewriteAssetSrc(c.src, BASE, "me")).toBeNull());
  }

  it("imageBase 为 null 时整体不改写（时间线场景）", () => {
    expect(rewriteAssetSrc("assets/x.png", null, "me")).toBeNull();
  });
});

describe("rewriteAssetSrc：percent-encode 幂等归一", () => {
  it("中文资产名编码一次，不出现 %25 二次编码", () => {
    const out = rewriteAssetSrc("assets/架构图.png", BASE, "me");
    expect(out).toBe("/api/memos/assets/%E6%9E%B6%E6%9E%84%E5%9B%BE.png?user=me");
    expect(out).not.toContain("%25");
  });

  it("已编码输入再改写保持同一结果（幂等）", () => {
    const encoded = "assets/%E6%9E%B6%E6%9E%84%E5%9B%BE.png";
    expect(rewriteAssetSrc(encoded, BASE, "me")).toBe(
      rewriteAssetSrc("assets/架构图.png", BASE, "me"),
    );
  });

  it("畸形 % 序列兜底为整体编码，不吞图", () => {
    expect(rewriteAssetSrc("assets/100%.png", BASE)).toBe("/api/memos/assets/100%25.png");
  });

  it("user 参数本身做 percent 编码", () => {
    expect(rewriteAssetSrc("assets/x.png", BASE, "me x")).toBe(
      "/api/memos/assets/x.png?user=me%20x",
    );
  });
});