<script setup lang="ts">
// 备忘视图：列表 ↔ 详情编辑（同视图切换，沿用 M1 范式）。
// M2：详情可编辑（标题/标签/正文），保存 = PUT 全文更新；
// 正文以 "# 标题" H1 开头由服务端维护，编辑区剥掉 H1、标题框承载。
// T1：链路命名 notes → memos（UI 中文文案仍为「备忘」）。
// #5：工具栏/预览/三模式/图片三入口迁入共享 MarkdownEditor，本视图只留业务编排，
// 默认分屏（split）保持迁移前行为零回退。
import { computed, onMounted, ref, watch } from "vue";
import { onBeforeRouteLeave } from "vue-router";
import { useMemosStore } from "../stores/memos";
import { useUiStore } from "../stores/ui";
import { useAutoSave } from "../composables/useAutoSave";
import MarkdownEditor from "../components/MarkdownEditor.vue";
import { composeDocBody, composePreview, parseTagsInput, stripLeadH1 } from "../lib/mdedit";
import { exportNoteHtml } from "../lib/exportHtml";
import { errMsg } from "../lib/format";
import type { MemoUpdate } from "../types";

const memos = useMemosStore();
const ui = useUiStore();

// 列表视图方式：列表（纵向文档索引）/ 网格（n×n 缩略索引）。
// 仅本组件本地态 + localStorage 记忆；不涉及数据，也不额外请求。
type MemoViewMode = "list" | "grid";
const MEMO_VIEW_KEY = "workbench.memos.view";

function loadViewMode(): MemoViewMode {
  try {
    return localStorage.getItem(MEMO_VIEW_KEY) === "grid" ? "grid" : "list";
  } catch {
    // 隐私模式/禁用存储时静默回退列表
    return "list";
  }
}

const viewMode = ref<MemoViewMode>(loadViewMode());
watch(viewMode, (mode) => {
  try {
    localStorage.setItem(MEMO_VIEW_KEY, mode);
  } catch {
    /* 存储不可用时仅本次会话生效 */
  }
});

// 编辑表单态：从 current 复制，保存时整体提交（PUT 全文更新语义）
const editTitle = ref("");
const editTags = ref("");
const editContent = ref("");
const deleting = ref(false);
const confirmDelete = ref(false);
const deleteError = ref("");
// 导出 HTML：导出中标记 + 成功摘要 / 失败提示
const exporting = ref(false);
const exportMsg = ref("");
const exportError = ref("");
// 自动保存：hydratedId 标记表单当前回填的是哪一篇，lastSavedBase 是最近一次
// 成功提交的规范化快照（发送前快照，避免服务端归一化差异导致永远脏）
const hydratedId = ref<string | null>(null);
const lastSavedBase = ref("");

// 预览源：标题以 H1 合成（仅渲染，从不入库）；编辑区不出现 H1
const previewSource = computed(() => composePreview(editTitle.value, editContent.value));

// ------------------------------------------------- 自动保存（共享组合式函数）

/** 详情是否已完成回填（防 open() 已设 current、回填尚未发生的窗口误写） */
function ready(): boolean {
  // 删除进行中也不允许自动保存，避免 PUT 与 DELETE 竞态
  return !!memos.current && memos.current.id === hydratedId.value && !deleting.value;
}

/** 规范化快照：与服务端写入形态一致（标题去空白、正文由 composeDocBody 归一） */
function autoSnapshot(): string {
  const title = editTitle.value.trim();
  // 只含用户可编辑字段：related 由 store 维护、不由表单改动，
  // 放进快照反而可能因服务端归一化导致「永远脏」
  return JSON.stringify({
    title,
    content: composeDocBody(title, editContent.value),
    tags: parseTagsInput(editTags.value),
  });
}

/** 备忘没有 folder 等延迟提交字段，includeDeferred 不参与判断 */
function isDirty(): boolean {
  return ready() && autoSnapshot() !== lastSavedBase.value;
}

/** 真正提交；失败直接抛错，由组合式函数统一展示 */
async function submit(): Promise<void> {
  const m = memos.current;
  if (!m) throw new Error("没有打开的备忘");
  const title = editTitle.value.trim();
  const payload: MemoUpdate = {
    title,
    content: composeDocBody(title, editContent.value),
    tags: parseTagsInput(editTags.value),
    related: m.related,
  };
  // 发送前捕获快照：等待响应期间的新输入仍算脏，不会被误标为已保存
  const sent = autoSnapshot();
  await memos.update(m.id, payload, ui.user);
  lastSavedBase.value = sent;
}

const {
  saving,
  manualSaving,
  status: saveStatus,
  error: saveError,
  hint: autoSaveHint,
  flush,
  reset: resetAutoSave,
} = useAutoSave({
  ready,
  canSave: () => !!editTitle.value.trim(),
  isDirty,
  submit,
});

/** 图片上传走备忘资产端点；返回 path 恒为 assets/<名>，由共享编辑器插入正文 */
function uploadImage(file: File) {
  return memos.uploadAsset(file, ui.user);
}

onMounted(() => {
  if (!memos.items.length && !memos.loading) memos.load(ui.user);
});
watch(() => ui.user, () => {
  memos.close();
  memos.load(ui.user);
});
// 打开/切换备忘时回填表单
// immediate 修复「离开再回来编辑框为空」；hydratedId 守卫保证自动保存成功后
// store 重设 current 时不会覆盖正在输入的内容。
watch(
  () => memos.current,
  (m) => {
    if (!m) {
      hydratedId.value = null;
      lastSavedBase.value = "";
      resetAutoSave();
      exportMsg.value = "";
      exportError.value = "";
      return;
    }
    if (m.id === hydratedId.value) return;
    hydratedId.value = m.id;
    editTitle.value = m.title;
    editTags.value = m.tags.join(", ");
    // 服务端把标题维护为正文首行 H1（三源一致）；编辑区剥掉它，由标题框承载
    editContent.value = stripLeadH1(m.content ?? "");
    lastSavedBase.value = autoSnapshot();
    resetAutoSave();
    confirmDelete.value = false;
    deleteError.value = "";
    exportMsg.value = "";
    exportError.value = "";
  },
  { immediate: true },
);

function open(id: string) {
  memos.open(id, ui.user).catch(() => {
    /* 详情加载失败保持列表 */
  });
}

async function save() {
  if (!memos.current) return;
  // 显式保存 = 提交全部字段并返回列表；单飞由 flush 保证
  if (await flush(true, true)) memos.close();
}

/** 返回列表：有未保存内容先落盘，失败则留在详情并展示错误 */
async function leaveToList() {
  if (!memos.current) return;
  if (!editTitle.value.trim()) {
    if (window.confirm("标题为空，修改不会保存，仍要返回列表？")) memos.close();
    return;
  }
  if (await flush(true, true)) memos.close();
}

// 路由离开（点侧栏其他视图）：同样先落盘；失败给「仍要离开」的逃生口
onBeforeRouteLeave(async () => {
  if (!memos.current) return true;
  if (!isDirty()) return true;
  if (!editTitle.value.trim()) {
    return window.confirm("标题为空，修改不会保存，仍要离开？");
  }
  if (await flush(true, true)) return true;
  return window.confirm("保存失败，仍要离开并丢弃未保存修改？");
});

/** 物理删除（两段式确认；服务端删除前已备份到 memos/.backup/） */
async function doDelete() {
  // 自动保存在途时不删，避免「刚写完就删」的写删竞态
  if (!memos.current || saving.value || deleting.value) return;
  if (!confirmDelete.value) {
    confirmDelete.value = true;
    return;
  }
  deleting.value = true;
  deleteError.value = "";
  try {
    await memos.remove(memos.current.id, ui.user);
  } catch (e) {
    deleteError.value = errMsg(e);
    confirmDelete.value = false;
  } finally {
    deleting.value = false;
  }
}

/**
 * 导出当前备忘为单个自包含 HTML（图片 base64 内嵌，离线可看）。
 * 以编辑区当前内容为准（含未保存修改）——导出所见即所得；导出不写 data/。
 */
async function exportHtml() {
  if (!memos.current || exporting.value) return;
  exporting.value = true;
  exportMsg.value = "";
  exportError.value = "";
  try {
    const res = await exportNoteHtml({
      title: editTitle.value,
      markdown: previewSource.value,
      user: ui.user,
      imageBase: "/api/memos/assets",
      fallbackName: "未命名备忘",
    });
    const failedNote = res.failed.length ? `，${res.failed.length} 张图片内嵌失败` : "";
    exportMsg.value = `已导出 ${res.fileName}（内嵌 ${res.inlined} 张图${failedNote}）`;
  } catch (e) {
    exportError.value = errMsg(e);
  } finally {
    exporting.value = false;
  }
}

</script>

<template>
  <!-- 详情（可编辑） -->
  <div v-if="memos.current" class="note-detail">
    <!-- 顶部行：返回在左、保存/删除在右（操作区自底部上移，常驻可见） -->
    <div class="note-detail-header">
      <button type="button" class="btn-ghost back" @click="leaveToList">‹ 返回备忘列表</button>
      <div class="note-actions">
        <button class="btn-primary" :disabled="saving || !editTitle.trim()" @click="save">
          {{ manualSaving ? "处理中…" : "保存" }}
        </button>
        <button v-if="!confirmDelete" class="btn-danger-ghost" :disabled="saving || deleting" @click="doDelete">删除</button>
        <template v-else>
          <button class="btn-danger" :disabled="saving || deleting" @click="doDelete">确认物理删除（.backup/ 有备份）</button>
          <button class="btn-ghost" :disabled="saving || deleting" @click="confirmDelete = false">取消</button>
        </template>
        <button
          type="button"
          class="btn-ghost"
          :disabled="exporting || saving || deleting"
          title="导出为单个 HTML 文件（图片以 base64 内嵌，离线可打开）"
          @click="exportHtml"
        >
          {{ exporting ? "导出中…" : "导出 HTML" }}
        </button>
        <span
          v-if="saveStatus !== 'error'"
          class="export-msg"
          role="status"
          aria-live="polite"
        >{{ autoSaveHint }}</span>
        <span v-if="saveError || deleteError || exportError" class="qa-error">{{ saveError || deleteError || exportError }}</span>
        <span v-if="exportMsg" class="export-msg">{{ exportMsg }}</span>
      </div>
    </div>
    <input v-model="editTitle" class="note-title-input" type="text" maxlength="200" placeholder="标题" />
    <div class="meta" style="margin-top: 8px; font-size: 11px; color: var(--muted)">
      {{ memos.current.date }} <span class="mono-path">{{ memos.current.filename }}</span>
      <span v-if="ui.user === 'example'" class="tag t-amber" style="margin-left: 6px">示例数据</span>
    </div>
    <div class="note-tags-row">
      <label>标签（逗号分隔）</label>
      <input v-model="editTags" type="text" placeholder="如：工作, 复盘" />
    </div>
    <!-- 共享编辑器：默认分屏（迁移前即此行为），资产基址走备忘端点 -->
    <MarkdownEditor
      v-model="editContent"
      :preview-source="previewSource"
      :user="ui.user"
      image-base="/api/memos/assets"
      default-mode="split"
      :upload-image="uploadImage"
    />
  </div>

  <!-- 列表 -->
  <template v-else>
    <div v-if="memos.error" class="empty">加载失败：{{ memos.error }}</div>
    <div v-else-if="!memos.items.length" class="empty">暂无备忘（用上方快速记录框新建一篇）</div>
    <template v-else>
      <div class="notes-toolbar">
        <span class="notes-count">共 {{ memos.items.length }} 篇</span>
        <div class="view-switch" role="group" aria-label="备忘展示方式">
          <button
            type="button"
            :class="{ on: viewMode === 'list' }"
            :aria-pressed="viewMode === 'list'"
            @click="viewMode = 'list'"
          >列表</button>
          <button
            type="button"
            :class="{ on: viewMode === 'grid' }"
            :aria-pressed="viewMode === 'grid'"
            @click="viewMode = 'grid'"
          >网格</button>
        </div>
      </div>
      <div class="notes" :class="{ 'as-grid': viewMode === 'grid' }">
        <div v-for="m in memos.items" :key="m.id" class="note" @click="open(m.id)">
          <h4>{{ m.title }}</h4>
          <p>{{ m.excerpt }}</p>
          <div class="meta">
            {{ m.date }}<template v-for="t in m.tags" :key="t"> #{{ t }}</template>
          </div>
        </div>
      </div>
    </template>
  </template>
</template>
