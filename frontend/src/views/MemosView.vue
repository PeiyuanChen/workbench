<script setup lang="ts">
// 备忘视图：列表 ↔ 详情编辑（同视图切换，沿用 M1 范式）。
// 编辑期编排（草稿/脏基线/自动保存/离开/删除/导出/上传）全部内收到
// useDocSession（DocSession）；本视图只留列表渲染、viewMode 的 localStorage
// 记忆与用户切换加载。
import { onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useMemosStore } from "../stores/memos";
import { useUiStore } from "../stores/ui";
import { useDocSession } from "../composables/useDocSession";
import { MEMOS } from "../lib/modules";
import MarkdownEditor from "../components/MarkdownEditor.vue";

const memos = useMemosStore();
const ui = useUiStore();
const route = useRoute();
const router = useRouter();
// 一行接上文档编辑会话；模板绑 s.*（reactive 返回面，ref 自动解包）
const s = useDocSession(MEMOS);

// 全局检索跳转：/memos?open=<id> → 有未保存草稿先落盘，再打开详情；处理后清掉 query
watch(
  () => route.query.open,
  async (id) => {
    if (route.name !== "memos" || typeof id !== "string" || !id) return;
    await s.openOther(id);
    await router.replace({ query: { ...route.query, open: undefined } });
  },
  { immediate: true },
);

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

onMounted(() => {
  if (!memos.items.length && !memos.loading) memos.load(ui.user);
});
watch(() => ui.user, () => {
  memos.close();
  memos.load(ui.user);
});
</script>

<template>
  <!-- 详情（可编辑） -->
  <div v-if="memos.current" class="note-detail">
    <!-- 顶部行：返回在左、保存/删除在右（操作区自底部上移，常驻可见） -->
    <div class="note-detail-header">
      <button type="button" class="btn-ghost back" @click="s.leaveToList">‹ 返回备忘列表</button>
      <div class="note-actions">
        <button class="btn-primary" :disabled="s.saving || !s.draft.title.trim()" @click="s.save">
          {{ s.manualSaving ? "处理中…" : "保存" }}
        </button>
        <button v-if="!s.confirmDelete" class="btn-danger-ghost" :disabled="s.saving || s.deleting" @click="s.doDelete">删除</button>
        <template v-else>
          <button class="btn-danger" :disabled="s.saving || s.deleting" @click="s.doDelete">确认物理删除（.backup/ 有备份）</button>
          <button class="btn-ghost" :disabled="s.saving || s.deleting" @click="s.confirmDelete = false">取消</button>
        </template>
        <button
          type="button"
          class="btn-ghost"
          :disabled="s.exporting || s.saving || s.deleting"
          title="导出为单个 HTML 文件（图片以 base64 内嵌，离线可打开）"
          @click="s.exportHtml"
        >
          {{ s.exporting ? "导出中…" : "导出 HTML" }}
        </button>
        <span
          v-if="s.status !== 'error'"
          class="export-msg"
          role="status"
          aria-live="polite"
        >{{ s.hint }}</span>
        <span v-if="s.error || s.deleteError || s.exportError" class="qa-error">{{ s.error || s.deleteError || s.exportError }}</span>
        <span v-if="s.exportMsg" class="export-msg">{{ s.exportMsg }}</span>
      </div>
    </div>
    <input v-model="s.draft.title" class="note-title-input" type="text" maxlength="200" placeholder="标题" />
    <div class="meta" style="margin-top: 8px; font-size: 11px; color: var(--muted)">
      {{ memos.current.date }} <span class="mono-path">{{ memos.current.filename }}</span>
      <span v-if="ui.user === 'example'" class="tag t-amber" style="margin-left: 6px">示例数据</span>
    </div>
    <div class="note-tags-row">
      <label>标签（逗号分隔）</label>
      <input v-model="s.draft.tags" type="text" placeholder="如：工作, 复盘" />
    </div>
    <!-- 共享编辑器：默认分屏（迁移前即此行为），资产基址走备忘描述符 -->
    <MarkdownEditor
      v-model="s.draft.content"
      :preview-source="s.previewSource"
      :user="ui.user"
      :image-base="MEMOS.imageBase"
      default-mode="split"
      :upload-image="s.uploadImage"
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
        <div v-for="m in memos.items" :key="m.id" class="note" @click="s.open(m.id)">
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