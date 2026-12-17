<script setup lang="ts">
// 共享 Markdown 编辑器（#5：备忘 / 笔记复用，禁止两套近似实现）。
//
// 职责：textarea + 工具栏（粗斜体/标题/列表/表格/图片）+ 预览 + 三模式切换。
// - 三模式：edit 纯编辑 / split 分屏（左右）/ preview 纯预览；
//   模式是组件本地状态，不写入 md、不写入浏览器存储（验收硬要求），
//   组件随详情页 v-if 重新挂载时自然回到 defaultMode。
// - 分屏滚动同步：两栏按滚动比例双向跟随（仅 split 模式），回声锁防止
//   程序化滚动触发的 scroll 事件回环；切模式/正文变更/图片加载/尺寸变化后重算。
// - 正文经 v-model 双向绑定；预览源由父组件给（备忘/笔记都由标题框合成 H1，
//   编辑区不出现 H1），资产 URL 改写基址按模块参数化（imageBase）。
// - 图片三入口（按钮/粘贴/拖放）统一调父组件传入的 uploadImage，
//   插入服务端返回的 asset.path（笔记已按文件夹深度带 ../ 前缀）。
// 选区操作复用 lib/mdedit 纯函数，本组件不重写算法。
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { renderMarkdown } from "../lib/markdown";
import {
  enterOnList,
  indentList,
  insertBlock,
  insertCodeBlock,
  insertImage,
  insertLink,
  TABLE_TEMPLATE,
  toggleLinePrefix,
  toggleQuote,
  wrapInline,
  type EditState,
  type PrefixKind,
} from "../lib/mdedit";
import type { AssetUpload } from "../types";
import { errMsg } from "../lib/format";

export type EditorMode = "edit" | "split" | "preview";

const props = withDefaults(
  defineProps<{
    /** 正文（不含首行 H1，H1 由父组件标题框承载） */
    modelValue: string;
    /** 预览渲染源（父组件合成 H1 后的完整 Markdown） */
    previewSource: string;
    /** 资产 HTTP 基址：备忘 /api/memos/assets，笔记 /api/notes/assets */
    imageBase: string;
    /** 初始模式：备忘默认分屏（现状零回退），笔记默认纯编辑 */
    defaultMode?: EditorMode;
    placeholder?: string;
    /** 图片上传由模块自己的 store 提供（笔记需带 folder 表单字段） */
    uploadImage: (file: File) => Promise<AssetUpload>;
  }>(),
  {
    defaultMode: "split",
    placeholder:
      "正文用 Markdown 书写：**粗体**、*斜体*、- 列表、[文字](URL) 链接、表格；图片可点工具栏或直接粘贴/拖入",
  },
);

const emit = defineEmits<{ "update:modelValue": [value: string] }>();

// 预览 HTML：渲染内核与导出共用 lib/markdown（本组件不再经 MarkdownView 浅壳）
const previewHtml = computed(() =>
  renderMarkdown(props.previewSource, { imageBase: props.imageBase }),
);

// 本地模式态：仅 ref，不落 storage、不随文档保存
const mode = ref<EditorMode>(props.defaultMode);

const editorRef = ref<HTMLTextAreaElement | null>(null);
const fileInputRef = ref<HTMLInputElement | null>(null);
const uploading = ref(false);
const uploadError = ref("");

/**
 * 光标行底部留白：浏览器保证光标可见只用「最小滚动」，只让光标本身露出来，
 * 正在编辑的这一行会被压在编辑区下边框上（中文输入法上屏、Ctrl+End/点选导航、
 * 文档中部贴底编辑时尤其明显，末行下半截直接被裁掉）。
 * 这里用隐藏镜像 div 复刻 textarea 排版，量出光标行的像素位置：距可视底边
 * 不足两行时向下补足；只向下、从不向上，避免文档中间输入时视图乱跳。
 * 底部内边距 3.8em 正好两行，所以末行时等价于原来的「滚到滚动极限」。
 */
const BOTTOM_ROOM_LINES = 2;

/** 输入法组词中不干预滚动，避免影响候选窗与光标 */
let composing = false;

/** 镜像测量：光标行顶部在滚动内容坐标中的位置（含 padding） */
function caretLineTop(el: HTMLTextAreaElement): number {
  const cs = getComputedStyle(el);
  const mirror = document.createElement("div");
  const props = [
    "font-family", "font-size", "font-weight", "line-height", "letter-spacing",
    "word-spacing", "text-indent", "white-space", "word-wrap", "overflow-wrap",
    "tab-size", "padding-top", "padding-right", "padding-bottom", "padding-left",
    "border-top-width", "border-right-width", "border-bottom-width",
    "border-left-width", "box-sizing",
  ];
  mirror.style.position = "absolute";
  mirror.style.visibility = "hidden";
  mirror.style.top = "0";
  mirror.style.left = "-9999px";
  mirror.style.height = "auto";
  for (const p of props) mirror.style.setProperty(p, cs.getPropertyValue(p));
  mirror.style.width = `${el.clientWidth}px`; // 不含滚动条，与 textarea 换行宽度一致
  mirror.textContent = el.value.slice(0, el.selectionStart);
  const span = document.createElement("span");
  span.textContent = el.value.slice(el.selectionStart) || ".";
  mirror.appendChild(span);
  document.body.appendChild(mirror);
  const top = span.offsetTop;
  mirror.remove();
  return top;
}

function keepBottomRoom() {
  const el = editorRef.value;
  if (!el || !el.offsetParent) return; // 预览态 textarea 隐藏，无排版可量
  const cs = getComputedStyle(el);
  const lineH = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.9;
  const caretBottom = caretLineTop(el) + lineH;
  const wanted = caretBottom + lineH * BOTTOM_ROOM_LINES;
  const visibleBottom = el.scrollTop + el.clientHeight;
  if (wanted > visibleBottom + 1) {
    el.scrollTop += wanted - visibleBottom; // 浏览器自动夹到滚动极限
  }
}

// 同一帧内多次触发（input + selectionchange + compositionend）只量一次
let bottomRoomScheduled = false;
function scheduleKeepBottomRoom() {
  if (bottomRoomScheduled) return;
  bottomRoomScheduled = true;
  requestAnimationFrame(() => {
    bottomRoomScheduled = false;
    keepBottomRoom();
  });
}

function onCompositionStart() {
  composing = true;
}

function onCompositionEnd() {
  composing = false;
  // 上屏的 input 事件在 Chrome 里 isComposing=true 会被跳过，这里补一次
  scheduleKeepBottomRoom();
}

/** 光标导航（Ctrl+End、点选、方向键）不产生 input 事件，selectionchange 兜底 */
function onSelectionChange() {
  const el = editorRef.value;
  if (!el || composing || document.activeElement !== el) return;
  scheduleKeepBottomRoom();
}

function onInput(e: Event) {
  emit("update:modelValue", (e.target as HTMLTextAreaElement).value);
  // 输入法组词中不干预滚动；上屏后由 compositionend/selectionchange 补
  if (!composing) scheduleKeepBottomRoom();
}

/**
 * 回车：列表延续 / 空项分级退出（子项退一级、一级项退出列表）。
 * Tab / Shift+Tab：列表行缩进 / 反缩进（二级列表）；块内无列表行时不拦截，
 * 保持浏览器默认焦点导航（可访问性）。
 * Shift+Enter、中文输入法组词态（isComposing）、非折叠选区一律不拦截，
 * 让浏览器走默认行为；拦截后由纯函数决定新文本与光标位置。
 */
function onKeydown(e: KeyboardEvent) {
  if (e.isComposing) return;
  if (e.key === "Tab") {
    const next = indentList(currentEdit(), e.shiftKey ? "out" : "in");
    if (next) {
      e.preventDefault();
      applyEdit(next);
    }
    return;
  }
  if (e.key !== "Enter" || e.shiftKey) return;
  const next = enterOnList(currentEdit());
  if (next) {
    e.preventDefault();
    applyEdit(next);
  }
}

// ------------------------------------------------- 工具栏：选区 Markdown 操作

/** 从 textarea 实时取 {文本, 选区} */
function currentEdit(): EditState {
  const el = editorRef.value;
  return {
    value: props.modelValue,
    selStart: el?.selectionStart ?? props.modelValue.length,
    selEnd: el?.selectionEnd ?? props.modelValue.length,
  };
}

/** 应用一次编辑结果并在 nextTick 后恢复光标/选区 */
function applyEdit(next: EditState) {
  emit("update:modelValue", next.value);
  void nextTick(() => {
    const el = editorRef.value;
    if (!el) return;
    el.focus();
    el.setSelectionRange(next.selStart, next.selEnd);
    scheduleKeepBottomRoom();
  });
}

function onWrap(marker: "**" | "*") {
  applyEdit(wrapInline(currentEdit(), marker));
}

function onPrefix(kind: PrefixKind) {
  applyEdit(toggleLinePrefix(currentEdit(), kind));
}

function onTable() {
  // 光标落在数据行第一个空单元格（两个空格之间）
  const pos = TABLE_TEMPLATE.indexOf("\n|  ") + 3;
  applyEdit(insertBlock(currentEdit(), TABLE_TEMPLATE, [pos, pos]));
}

function onQuote() {
  applyEdit(toggleQuote(currentEdit()));
}

function onCode() {
  applyEdit(insertCodeBlock(currentEdit()));
}

/** 链接：标准 Markdown `[文字](URL)`（不是 `[文字 | URL]`，后者不是标准语法） */
function onLink() {
  const url = window.prompt("输入链接地址（如 https://example.com）");
  if (url === null || !url.trim()) return;
  applyEdit(insertLink(currentEdit(), url));
}

// ------------------------------------------------------------- 图片：三种入口

function pickImage() {
  uploadError.value = "";
  fileInputRef.value?.click();
}

async function onFilePicked(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) await uploadAndInsert(file);
  input.value = ""; // 允许重复选同一文件
}

async function uploadAndInsert(file: File) {
  if (!file.type.startsWith("image/")) {
    uploadError.value = "仅支持 png/jpg/jpeg/gif/webp 图片";
    return;
  }
  uploading.value = true;
  uploadError.value = "";
  try {
    // 用服务端返回的 path：备忘恒为 assets/<名>；笔记按文件夹深度带 ../ 前缀。
    // 图片独占一行，但上下不额外补空行。
    const asset = await props.uploadImage(file);
    applyEdit(insertImage(currentEdit(), asset.path));
  } catch (e) {
    uploadError.value = errMsg(e);
  } finally {
    uploading.value = false;
  }
}

/** 粘贴：剪贴板里是图片才拦截（截图直接粘贴）；文本粘贴保持默认 */
function onPaste(e: ClipboardEvent) {
  const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith("image/"));
  if (file) {
    e.preventDefault();
    void uploadAndInsert(file);
  }
}

/** 拖放：拖入图片才拦截 */
function onDrop(e: DragEvent) {
  const file = Array.from(e.dataTransfer?.files ?? []).find((f) => f.type.startsWith("image/"));
  if (file) {
    e.preventDefault();
    void uploadAndInsert(file);
  }
}

// ------------------------------------------------------------- 分屏滚动同步
//
// textarea 与预览是两个独立滚动容器，内容高度并不相等（渲染后的标题/图片/
// 表格比纯文本高），故按「滚动比例」对齐而非像素对齐：文档首尾精确对齐，
// 中间段落允许少量偏移。双向跟随，任一栏滚动都带动另一栏。
const previewRef = ref<HTMLDivElement | null>(null);
// 回声锁：程序化写 scrollTop 也会派发 scroll 事件，上锁期间忽略对方回调，
// 避免两栏互相触发造成抖动/回环。
let syncing = false;

function scrollRatio(el: HTMLElement): number {
  const max = el.scrollHeight - el.clientHeight;
  return max <= 0 ? 0 : el.scrollTop / max;
}

function applyScrollRatio(el: HTMLElement, ratio: number) {
  const max = el.scrollHeight - el.clientHeight;
  el.scrollTop = Math.min(1, Math.max(0, ratio)) * max;
}

/** 把 source 的当前滚动比例套到 target；仅分屏模式生效 */
function syncScroll(source: HTMLElement | null, target: HTMLElement | null) {
  if (mode.value !== "split" || !source || !target || syncing) return;
  syncing = true;
  applyScrollRatio(target, scrollRatio(source));
  // 程序化滚动的 scroll 事件是异步任务，setTimeout(0) 排在它之后解锁；
  // 若赋值未改变位置（不派发回声事件），也由这里兜底解锁。
  window.setTimeout(() => {
    syncing = false;
  }, 0);
}

function onEditorScroll() {
  syncScroll(editorRef.value, previewRef.value);
}

function onPreviewScroll() {
  syncScroll(previewRef.value, editorRef.value);
}

/** 预览内图片异步加载完会改变滚动高度，加载完按编辑区位置重新对齐 */
function onPreviewLoaded(e: Event) {
  if ((e.target as HTMLElement | null)?.tagName === "IMG") {
    syncScroll(editorRef.value, previewRef.value);
  }
}

// 切模式：编辑区高度变化，先重算光标下方留白；切到分屏再对齐一次两栏
watch(mode, async (m) => {
  await nextTick();
  scheduleKeepBottomRoom();
  if (m !== "split") return;
  syncScroll(editorRef.value, previewRef.value);
});

// 正文变化 → 预览重渲染、高度改变后，按编辑区比例重新对齐
watch(
  () => props.previewSource,
  async () => {
    if (mode.value !== "split") return;
    await nextTick();
    syncScroll(editorRef.value, previewRef.value);
  },
);

// 窗口缩放/窄屏断点/模式切换（v-show 显隐）改变栏高后重算同步；
// 矮视口降级分支恢复拖拽改高，同样由此观察
let resizeObserver: ResizeObserver | null = null;
onMounted(() => {
  resizeObserver = new ResizeObserver(() => {
    scheduleKeepBottomRoom(); // 栏高变化后光标行可能又贴底
    if (mode.value === "split") syncScroll(editorRef.value, previewRef.value);
  });
  if (editorRef.value) resizeObserver.observe(editorRef.value);
  if (previewRef.value) resizeObserver.observe(previewRef.value);
  document.addEventListener("selectionchange", onSelectionChange);
});
onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  document.removeEventListener("selectionchange", onSelectionChange);
});
</script>

<template>
  <div class="md-editor">
    <!-- Markdown 工具栏（mousedown.prevent 防点击时 textarea 失焦） -->
    <div class="md-toolbar">
      <button type="button" title="粗体" @mousedown.prevent @click="onWrap('**')"><b>B</b></button>
      <button type="button" title="斜体" @mousedown.prevent @click="onWrap('*')"><i>I</i></button>
      <span class="md-sep"></span>
      <button type="button" title="小标题（大）" @mousedown.prevent @click="onPrefix('h2')">H2</button>
      <button type="button" title="小标题（中）" @mousedown.prevent @click="onPrefix('h3')">H3</button>
      <button type="button" title="小标题（小）" @mousedown.prevent @click="onPrefix('h4')">H4</button>
      <span class="md-sep"></span>
      <button type="button" title="无序列表" @mousedown.prevent @click="onPrefix('ul')">• 列表</button>
      <button type="button" title="有序列表" @mousedown.prevent @click="onPrefix('ol')">1. 列表</button>
      <button type="button" title="引用块（行首 >）" @mousedown.prevent @click="onQuote">&gt; 引用</button>
      <button type="button" title="代码块（```围栏；选中文本可整体包裹）" @mousedown.prevent @click="onCode">代码</button>
      <button type="button" title="表格" @mousedown.prevent @click="onTable">表格</button>
      <button type="button" title="插入链接（标准 Markdown：[文字](URL)）" @mousedown.prevent @click="onLink">链接</button>
      <button type="button" title="插入图片（也可直接粘贴/拖入）" :disabled="uploading" @mousedown.prevent @click="pickImage">
        {{ uploading ? "上传中…" : "🖼 图片" }}
      </button>
      <input
        ref="fileInputRef"
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        hidden
        @change="onFilePicked"
      />
      <span class="md-sep"></span>
      <!-- 三模式切换：纯编辑 / 分屏 / 纯预览（本地态，不持久化） -->
      <div class="md-mode-switch" role="group" title="编辑模式（仅本次有效，不保存偏好）">
        <button type="button" :class="{ on: mode === 'edit' }" @click="mode = 'edit'">编辑</button>
        <button type="button" :class="{ on: mode === 'split' }" @click="mode = 'split'">分屏</button>
        <button type="button" :class="{ on: mode === 'preview' }" @click="mode = 'preview'">预览</button>
      </div>
      <span v-if="uploadError" class="qa-error">{{ uploadError }}</span>
    </div>

    <!-- v-show 而非 v-if：模式切换不销毁 textarea，保留撤销历史与选区 -->
    <div class="md-editor-body" :class="`is-${mode}`">
      <textarea
        v-show="mode !== 'preview'"
        ref="editorRef"
        :value="modelValue"
        class="note-editor"
        rows="20"
        :placeholder="placeholder"
        @input="onInput"
        @keydown="onKeydown"
        @click="scheduleKeepBottomRoom"
        @compositionstart="onCompositionStart"
        @compositionend="onCompositionEnd"
        @paste="onPaste"
        @dragover.prevent
        @drop="onDrop"
        @scroll="onEditorScroll"
      ></textarea>
      <!-- capture:load：图片 load 事件不冒泡，用捕获阶段委托监听异步加载完成 -->
      <div
        v-show="mode !== 'edit'"
        ref="previewRef"
        class="note-preview"
        @scroll="onPreviewScroll"
        @capture:load="onPreviewLoaded"
      >
        <div class="md-body" v-html="previewHtml"></div>
      </div>
    </div>
  </div>
</template>
