// 导出：文件名清洗、内嵌图缩放与转码规则、转码接线（失败回落原图）。
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EXPORT_IMAGE_MAX_EDGE,
  buildExportHtml,
  fitWithin,
  sanitizeExportFilename,
  shouldTranscode,
} from "./exportHtml";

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

describe("fitWithin（内嵌图等比缩放）", () => {
  const cases: {
    name: string;
    input: [number, number, number];
    expected: { width: number; height: number };
  }[] = [
    {
      name: "横图超限按宽缩到上限",
      input: [2402, 1011, 1600],
      expected: { width: 1600, height: 673 },
    },
    {
      name: "竖图超限按高缩到上限",
      input: [800, 2000, 1600],
      expected: { width: 640, height: 1600 },
    },
    {
      name: "未超限不放大",
      input: [1100, 1000, 1600],
      expected: { width: 1100, height: 1000 },
    },
    {
      name: "正好等于上限不动",
      input: [1600, 1000, 1600],
      expected: { width: 1600, height: 1000 },
    },
    {
      name: "超一个像素也要缩，短边不塌成 0",
      input: [1601, 1, 1600],
      expected: { width: 1600, height: 1 },
    },
    {
      name: "极端细长图短边保底 1px",
      input: [10000, 3, 1600],
      expected: { width: 1600, height: 1 },
    },
    { name: "宽度为 0 原样返回", input: [0, 100, 1600], expected: { width: 0, height: 100 } },
    {
      name: "宽度为负原样返回",
      input: [-10, 100, 1600],
      expected: { width: -10, height: 100 },
    },
    {
      name: "NaN 原样返回",
      input: [Number.NaN, 100, 1600],
      expected: { width: Number.NaN, height: 100 },
    },
    {
      name: "上限非正时原样返回",
      input: [3000, 2000, 0],
      expected: { width: 3000, height: 2000 },
    },
  ];
  for (const c of cases) {
    it(c.name, () => expect(fitWithin(...c.input)).toEqual(c.expected));
  }

  it("默认上限 1600 覆盖 2 倍屏（正文列宽 820 CSS px）", () => {
    expect(EXPORT_IMAGE_MAX_EDGE).toBe(1600);
    expect(fitWithin(1640, 1000, EXPORT_IMAGE_MAX_EDGE)).toEqual({ width: 1600, height: 976 });
  });
});

describe("shouldTranscode（哪些图片值得转 WebP）", () => {
  const cases: { mime: string; expected: boolean }[] = [
    { mime: "image/png", expected: true },
    { mime: "image/jpeg", expected: true },
    { mime: "image/jpg", expected: true },
    { mime: "image/bmp", expected: true },
    { mime: "image/tiff", expected: true },
    { mime: "IMAGE/PNG", expected: true },
    { mime: "image/png; charset=binary", expected: true },
    { mime: "image/svg+xml", expected: false },
    { mime: "image/gif", expected: false },
    { mime: "image/webp", expected: false },
    { mime: "application/octet-stream", expected: false },
    { mime: "", expected: false },
  ];
  for (const c of cases) {
    it(`${JSON.stringify(c.mime)} → ${c.expected}`, () =>
      expect(shouldTranscode(c.mime)).toBe(c.expected));
  }
});

describe("buildExportHtml 的图片内嵌", () => {
  const PNG_BYTES = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);
  const WEBP_BYTES = new Uint8Array([82, 73, 70, 70, 9, 9, 9]);

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubAssetFetch(contentType = "image/png") {
    const fetched: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      fetched.push(url);
      return new Response(PNG_BYTES, {
        status: 200,
        headers: { "content-type": contentType },
      });
    });
    return fetched;
  }

  it("同源图像转码后以 WebP data URI 内嵌", async () => {
    stubAssetFetch();
    const built = await buildExportHtml({
      title: "皮革",
      markdown: "![](assets/a.png)\n",
      imageBase: "/api/memos/assets",
      transcode: async () => new Blob([WEBP_BYTES], { type: "image/webp" }),
    });
    expect(built.inlined).toBe(1);
    expect(built.failed).toEqual([]);
    expect(built.htmlText).toContain("data:image/webp;base64,");
    expect(built.htmlText).not.toContain("data:image/png;base64,");
  });

  it("显式传 transcode: null 关闭转码，保留原图字节", async () => {
    stubAssetFetch();
    const built = await buildExportHtml({
      title: "皮革",
      markdown: "![](assets/a.png)\n",
      imageBase: "/api/memos/assets",
      transcode: null,
    });
    expect(built.inlined).toBe(1);
    expect(built.htmlText).toContain("data:image/png;base64,");
  });

  it("转码器返回 null 时回落原图，不吞图不报错", async () => {
    stubAssetFetch();
    const built = await buildExportHtml({
      title: "皮革",
      markdown: "![](assets/a.png)\n",
      imageBase: "/api/memos/assets",
      transcode: async () => null,
    });
    expect(built.inlined).toBe(1);
    expect(built.htmlText).toContain("data:image/png;base64,");
  });

  it("SVG 等非位图不调用转码器", async () => {
    stubAssetFetch("image/svg+xml");
    const transcode = vi.fn(async () => new Blob([WEBP_BYTES], { type: "image/webp" }));
    const built = await buildExportHtml({
      title: "皮革",
      markdown: "![](assets/a.svg)\n",
      imageBase: "/api/memos/assets",
      transcode,
    });
    expect(transcode).not.toHaveBeenCalled();
    expect(built.htmlText).toContain("data:image/svg+xml;base64,");
  });

  it("同一张图复用只取一次（缓存命中）", async () => {
    const fetched = stubAssetFetch();
    const transcode = vi.fn(async () => new Blob([WEBP_BYTES], { type: "image/webp" }));
    const built = await buildExportHtml({
      title: "皮革",
      markdown: "![](assets/a.png)\n![](assets/a.png)\n",
      imageBase: "/api/memos/assets",
      transcode,
    });
    expect(fetched).toHaveLength(1);
    expect(transcode).toHaveBeenCalledTimes(1);
    expect(built.inlined).toBe(2);
  });

  it("取图 404 时保留原链接并计入 failed", async () => {
    vi.stubGlobal("fetch", async () => new Response("gone", { status: 404 }));
    const built = await buildExportHtml({
      title: "皮革",
      markdown: "![](assets/gone.png)\n",
      imageBase: "/api/memos/assets",
    });
    expect(built.inlined).toBe(0);
    expect(built.failed).toEqual(["/api/memos/assets/gone.png"]);
    expect(built.htmlText).toContain('src="/api/memos/assets/gone.png"');
  });
});