// 笔记 / 备忘导出：单篇 Markdown → 自包含 HTML（图片以 base64 data URI 内嵌）。
//
// 纯前端实现：Markdown 渲染复用 lib/markdown（与预览同一套规则），
// 图片经资产接口同源 GET 取回后内嵌，导出文件离线/换机可独立打开。
// - 内嵌前按需转码：PNG/JPEG/BMP/TIFF 位图 → WebP（q0.8，最长边 ≤1600）。
//   实拍/截图类 PNG 是无损编码，体积有十倍级冗余——实测 35 张 48 MB 的 PNG
//   导出成 64 MB（base64 再放大 33%），转码后仅 3.1 MB（平均 SSIM 0.98，
//   屏幕上无可见差别）。正文列宽 820 CSS px，2 倍屏 1640，故最长边取 1600。
//   SVG（矢量）与 GIF（可能是动图，canvas 会压成单帧）一律不转码、原样内嵌。
//   转码器不可用（无 createImageBitmap/画布、浏览器不支持 WebP 编码）、解码抛错、
//   或转码后反而更大时，一律回落原字节——导出永不因压缩缺图。
// - 只内嵌「同源」图片（即正文里相对 assets/ 的本地图片，已被改写为
//   /api/{模块}/assets/<名>）；外链（跨域 http(s)）与 data:/blob: 原样保留。
// - 导出是只读派生物：不写 data/、不改数据契约（磁盘上的资产仍是原始 PNG/JPEG）。
// - 图片取回失败（已删除/404）时保留原链接，并在结果里计数回报，不吞错。
import { renderMarkdown } from "./markdown";

export interface ExportOptions {
  title: string;
  /** 完整 Markdown 源（含标题 H1，与预览源一致） */
  markdown: string;
  /** 资产 HTTP 基址（必显式传入模块描述符值；备忘/笔记不同，禁止缺省） */
  imageBase: string;
  /** 空标题时的兜底文件名（默认「未命名笔记」；备忘传「未命名备忘」） */
  fallbackName?: string;
  /**
   * 图片转码器；省略 = 用默认 WebP 转码，显式传 null = 关闭转码（测试/排障用）。
   * 返回 null 表示保留原图。
   */
  transcode?: ExportImageTranscoder | null;
}

export interface ExportResult {
  fileName: string;
  /** 成功内嵌的图片张数（同一张图复用只算一次请求，但按标签数计） */
  inlined: number;
  /** 取图失败、保留原链接的图片 src 列表 */
  failed: string[];
}

export interface BuiltExport extends ExportResult {
  /** 完整的自包含 HTML 文本（与下载内容一致，便于测试/复用） */
  htmlText: string;
}

/**
 * 导出页样式：与 app.css 中 .md-body 块保持一致。
 * 导出页会脱离应用独立打开，不能继承全局样式，故变量与规则在此自带；
 * 改 md-body 视觉时需同步这里（这是唯一允许的样式副本，避免引入构建期
 * CSS 抽取依赖）。深浅双主题：深色 token 与 app.css 的
 * :root[data-theme="dark"]（磁青）一致，按读者系统偏好生效；打印强制浅色。
 */
const EXPORT_CSS = `
:root {
  color-scheme: light dark;
  --paper: #f3f4f1;
  --surface: #fdfdfc;
  --ink: #222624;
  --muted: #6e726c;
  --line: #dbddd6;
  --line-strong: #c6c9c0;
  --accent: #36557f;
  --stone-soft: #ecebe6;
  --font-serif: "Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong",
    "SimSun", Georgia, serif;
  --font-sans: "Noto Sans SC", "PingFang SC", "Microsoft YaHei", system-ui,
    -apple-system, "Segoe UI", sans-serif;
  --font-mono: ui-monospace, "Cascadia Mono", Consolas, "Courier New", monospace;
  --r-control: 3px;
}
/* 深色「磁青」：跟随读者系统偏好；取值与 app.css :root[data-theme="dark"] 一致 */
@media (prefers-color-scheme: dark) {
  :root {
    --paper: #191d25;
    --surface: #21262e;
    --ink: #d8dad3;
    --muted: #8b9189;
    --line: #2a303a;
    --line-strong: #3b4250;
    --accent: #91b0d6;
    --stone-soft: #262b34;
  }
}
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  background: var(--paper);
  color: var(--ink);
  font-family: var(--font-sans);
  padding: 48px 16px 72px;
  -webkit-font-smoothing: antialiased;
}
.export-page {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 6px;
  max-width: 820px;
  margin: 0 auto;
  padding: 40px 48px 56px;
}
.md-body { font-size: 13.5px; line-height: 1.85; color: var(--ink); word-break: break-word; }
.md-body :first-child { margin-top: 0; }
.md-body :last-child { margin-bottom: 0; }
.md-body h1 { font-family: var(--font-serif); font-size: 21px; font-weight: 600; margin: 14px 0 8px; }
.md-body h2 { font-family: var(--font-serif); font-size: 18px; font-weight: 600; margin: 16px 0 8px; }
.md-body h3 { font-family: var(--font-serif); font-size: 15.5px; font-weight: 600; margin: 14px 0 6px; }
.md-body h4 { font-size: 13.5px; font-weight: 600; margin: 12px 0 6px; }
.md-body p { margin: 6px 0; }
.md-body ul { list-style: disc; padding-left: 1.5em; margin: 6px 0; }
.md-body ol { list-style: decimal; padding-left: 1.5em; margin: 6px 0; }
.md-body li { margin: 2px 0; }
.md-body li > ul, .md-body li > ol { margin: 2px 0; }
.md-body a { color: var(--accent); text-decoration: none; }
.md-body a:hover { text-decoration: underline; }
.md-body strong { font-weight: 700; }
.md-body em { font-style: italic; }
.md-body blockquote {
  border-left: 3px solid var(--line-strong); padding-left: 10px; margin: 8px 0;
  color: var(--muted);
}
.md-body code {
  background: var(--stone-soft); border-radius: 2px; padding: 1px 5px;
  font-family: var(--font-mono); font-size: 12px;
}
.md-body pre {
  background: var(--stone-soft); border: 1px solid var(--line); border-radius: var(--r-control);
  padding: 10px 12px; overflow-x: auto; margin: 8px 0;
}
.md-body pre code { background: none; padding: 0; }
.md-body table { border-collapse: collapse; width: 100%; margin: 10px 0; font-size: 12.5px; }
.md-body th, .md-body td { border: 1px solid var(--line); padding: 5px 10px; text-align: left; }
.md-body th { background: var(--stone-soft); font-weight: 600; }
.md-body img { max-width: 100%; height: auto; border-radius: var(--r-control); border: 1px solid var(--line); margin: 8px 0; }
.md-body hr { border: 0; border-top: 1px solid var(--line); margin: 14px 0; }
@media (max-width: 640px) {
  body { padding: 16px 0 32px; }
  .export-page { border-radius: 0; border-left: 0; border-right: 0; padding: 24px 18px 32px; }
}
@media print {
  /* 打印强制浅色纸墨：深色系统下避免白纸配浅灰字 */
  :root {
    --paper: #f3f4f1;
    --surface: #fdfdfc;
    --ink: #222624;
    --muted: #6e726c;
    --line: #dbddd6;
    --line-strong: #c6c9c0;
    --accent: #36557f;
    --stone-soft: #ecebe6;
  }
  body { background: #fff; padding: 0; }
  .export-page { border: 0; padding: 0; max-width: none; }
}
`;

/** 文件名清洗：去 Windows 非法字符、尾部点/空格，限长，空标题用调用方兜底名 */
export function sanitizeExportFilename(title: string, fallback = "未命名笔记"): string {
  const cleaned = title
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80)
    .replace(/[. ]+$/, "");
  return cleaned || fallback;
}

function escapeHtml(s: string): string {
  const map: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };
  return s.replace(/[&<>"']/g, (c) => map[c]);
}

/** ArrayBuffer → base64（分块拼接，避免大图 spread 爆调用栈） */
function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** 导出内嵌图的最长边上限（px）：正文列宽 820 CSS px，2 倍屏需 1640，取 1600 留余量 */
export const EXPORT_IMAGE_MAX_EDGE = 1600;

/** 内嵌图转码质量（WebP 有损，0–1）：0.8 实测 SSIM≈0.98，屏幕上看不出差别 */
export const EXPORT_IMAGE_QUALITY = 0.8;

/**
 * 值得转码为 WebP 的位图类型。
 * 照片/截图存 PNG 属无损编码，体积有十倍级冗余；WebP 同画质下小一个数量级。
 */
const TRANSCODABLE_MIME = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/bmp",
  "image/tiff",
]);

/** 该 MIME 是否走「转码为 WebP」路径；SVG 矢量、GIF（可能动图）与未知类型一律保留原样 */
export function shouldTranscode(mime: string): boolean {
  return TRANSCODABLE_MIME.has(mime.split(";")[0].trim().toLowerCase());
}

/**
 * 等比缩放到最长边 ≤ maxEdge：只缩不放，最小 1px。
 * 非法尺寸（非正数/NaN/Infinity/maxEdge 非正）原样返回，交由调用方保守处理。
 */
export function fitWithin(
  width: number,
  height: number,
  maxEdge: number,
): { width: number; height: number } {
  const valid =
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    width > 0 &&
    height > 0 &&
    Number.isFinite(maxEdge) &&
    maxEdge > 0;
  if (!valid) return { width, height };
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width, height };
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** 图片转码器：入参原图 Blob，返回可内嵌的 Blob；返回 null 表示保留原图 */
export type ExportImageTranscoder = (blob: Blob) => Promise<Blob | null>;

interface CanvasLike {
  ctx: CanvasRenderingContext2D;
  toBlob: (quality: number) => Promise<Blob | null>;
}

/** 优先 OffscreenCanvas（不占布局、内存更省），老环境回落 <canvas> */
function createCanvas(width: number, height: number): CanvasLike | null {
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | null;
    if (!ctx) return null;
    return {
      ctx,
      toBlob: (quality) => canvas.convertToBlob({ type: "image/webp", quality }),
    };
  }
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  return {
    ctx,
    toBlob: (quality) =>
      new Promise((resolve) => canvas.toBlob(resolve, "image/webp", quality)),
  };
}

/**
 * 默认转码：位图 → WebP q0.8，最长边 ≤1600，EXIF 方向烧进像素（输出不再依赖取景标记）。
 *
 * 任何一步不可用都返回 null（调用方保留原字节），保证导出永不缺图：
 * 无 createImageBitmap / 画布、浏览器不支持 WebP 编码（回落 image/png）、
 * 解码抛错（畸形图/不支持的色彩配置），以及转码后体积反而更大（小尺寸纯色图）。
 * 注意：带 ICC 广色域配置的图会被画布归一到 sRGB，属已知且可接受的有损点。
 */
async function transcodeToWebp(blob: Blob): Promise<Blob | null> {
  if (typeof createImageBitmap !== "function") return null;
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
    const size = fitWithin(bitmap.width, bitmap.height, EXPORT_IMAGE_MAX_EDGE);
    const canvas = createCanvas(size.width, size.height);
    if (!canvas) return null;
    canvas.ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    const out = await canvas.toBlob(EXPORT_IMAGE_QUALITY);
    if (!out || out.type !== "image/webp") return null;
    return out.size < blob.size ? out : null;
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

/** 仅同源 http(s) 资源可内嵌；外链/协议相对/data:/blob: 一律不动 */
function isInlinable(src: string): boolean {
  if (!src || src.startsWith("data:") || src.startsWith("blob:")) return false;
  try {
    return new URL(src, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

async function fetchAsDataUri(
  src: string,
  transcode: ExportImageTranscoder | null,
): Promise<string> {
  const res = await fetch(src);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const mime =
    res.headers.get("content-type")?.split(";")[0]?.trim() || "application/octet-stream";
  let blob = await res.blob();
  // 转码失败不报错：宁可导出大一点，也不能缺图
  if (transcode && shouldTranscode(mime)) {
    const out = await transcode(blob);
    if (out && out.size > 0) blob = out;
  }
  return `data:${blob.type || mime};base64,${toBase64(await blob.arrayBuffer())}`;
}

/**
 * 构建自包含 HTML 文本（不下载），返回文件名与内嵌统计。
 * 以 detached document 收集图片再替换，不把中间片段插入页面，避免误触发图片请求。
 */
export async function buildExportHtml(opts: ExportOptions): Promise<BuiltExport> {
  const title = opts.title.trim() || "未命名";
  const bodyHtml = renderMarkdown(opts.markdown, {
    imageBase: opts.imageBase,
  });

  // undefined = 用默认 WebP 转码；显式 null = 关闭
  const transcode = opts.transcode === undefined ? transcodeToWebp : opts.transcode;

  const doc = new DOMParser().parseFromString(bodyHtml, "text/html");
  const imgs = Array.from(doc.querySelectorAll("img"));
  const cache = new Map<string, string>(); // src → data URI（同图只取一次）
  const failed: string[] = [];
  let inlined = 0;

  for (const img of imgs) {
    const src = img.getAttribute("src");
    if (!src || !isInlinable(src)) continue;
    let dataUri = cache.get(src);
    if (dataUri === undefined) {
      try {
        dataUri = await fetchAsDataUri(src, transcode);
        cache.set(src, dataUri);
      } catch {
        failed.push(src);
        continue;
      }
    }
    img.setAttribute("src", dataUri);
    inlined += 1;
  }

  const htmlText = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${EXPORT_CSS}</style>
</head>
<body>
<main class="export-page">
<article class="md-body">${doc.body.innerHTML}</article>
</main>
</body>
</html>
`;

  return {
    htmlText,
    fileName: `${sanitizeExportFilename(title, opts.fallbackName)}.html`,
    inlined,
    failed,
  };
}

/** 生成并下载自包含 HTML（构建逻辑见 buildExportHtml，下载仅 Blob + <a download>） */
export async function exportNoteHtml(opts: ExportOptions): Promise<ExportResult> {
  const built = await buildExportHtml(opts);
  const url = URL.createObjectURL(
    new Blob([built.htmlText], { type: "text/html;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = built.fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { fileName: built.fileName, inlined: built.inlined, failed: built.failed };
}