<script setup lang="ts">
// 全局检索面板（Ctrl+K / 侧栏入口）：待办 + 备忘 + 笔记，按需全量扫描（B1）。
//
// 交互：输入 250 ms 防抖；结果按 待办→备忘→笔记 分组；
// 点击/Enter 跳转对应视图：备忘/笔记用 ?open=<id> 打开详情，
// 待办用 ?focus=<uid> 交给待办视图打开编辑面板（归档项也可定位）。
// 关闭由父级 App.vue 卸载本组件（Esc 由 BaseModal 统一监听）。
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import AppIcon from "./AppIcon.vue";
import BaseModal from "./BaseModal.vue";
import { useSearch } from "../composables/useSearch";
import { fieldLabel, groupHits, splitHighlight } from "../lib/search";
import { useUiStore } from "../stores/ui";
import type { SearchHit, SearchScope } from "../types";

const emit = defineEmits<{ close: [] }>();

const ui = useUiStore();
const router = useRouter();
const input = ref<HTMLInputElement | null>(null);

const { q, scope, items, loading, error, runNow } = useSearch(() => ui.user);
const groups = computed(() => groupHits(items.value));

const scopes: { value: SearchScope; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "todos", label: "待办" },
  { value: "memos", label: "备忘" },
  { value: "notes", label: "笔记" },
];

onMounted(() => input.value?.focus());

/** 打开结果：先关面板，再带查询参数跳转（视图侧落盘未保存内容后打开） */
function select(hit: SearchHit) {
  emit("close");
  if (hit.type === "todo") {
    void router.push({ name: "todos", query: { focus: hit.id } });
    return;
  }
  const name = hit.type === "memo" ? "memos" : "notes";
  void router.push({ name, query: { open: hit.id } });
}

async function onEnter() {
  // 输入后立刻回车时先跑一次，避免防抖未触发导致“无结果”
  const list = await runNow();
  if (list[0]) select(list[0]);
}
</script>

<template>
  <BaseModal @close="emit('close')">
    <template #title>
      <span class="search-title"><AppIcon name="search" /> 检索</span>
    </template>

    <div class="search-panel">
      <div class="search-input-row">
        <span class="ico"><AppIcon name="search" /></span>
        <input
          ref="input"
          v-model="q"
          type="search"
          autocomplete="off"
          spellcheck="false"
          placeholder="搜索待办、备忘、笔记…"
          aria-label="检索关键词"
          @keydown.enter.prevent="onEnter"
        />
        <kbd>Esc</kbd>
      </div>

      <div class="search-scopes" role="group" aria-label="检索范围">
        <button
          v-for="s in scopes"
          :key="s.value"
          type="button"
          :class="{ on: scope === s.value }"
          :aria-pressed="scope === s.value"
          @click="scope = s.value"
        >{{ s.label }}</button>
      </div>

      <div class="search-hint">大小写不敏感的子串匹配 · 检索全部状态（含已完成）· 每次现读磁盘</div>

      <div v-if="error" class="qa-error">{{ error }}</div>
      <div v-else-if="!q.trim()" class="search-empty">输入关键词开始检索</div>
      <div v-else-if="loading && !items.length" class="search-empty">检索中…</div>
      <div v-else-if="!items.length" class="search-empty">没有匹配「{{ q.trim() }}」的内容</div>

      <div v-else class="search-results">
        <div v-for="g in groups" :key="g.type" class="search-group">
          <div class="search-group-head">
            <span>{{ g.label }}</span>
            <span class="tree-count">{{ g.items.length }}</span>
          </div>
          <button
            v-for="hit in g.items"
            :key="hit.type + hit.id"
            type="button"
            class="search-hit"
            @click="select(hit)"
          >
            <div class="search-hit-line">
              <span class="search-hit-title">
                <template v-for="(p, i) in splitHighlight(hit.title, q)" :key="i">
                  <mark v-if="p.hit">{{ p.text }}</mark>
                  <template v-else>{{ p.text }}</template>
                </template>
              </span>
              <span class="search-hit-date">{{ hit.date }}</span>
            </div>
            <div v-if="hit.snippet" class="search-snippet">
              <template v-for="(p, i) in splitHighlight(hit.snippet, q)" :key="i">
                <mark v-if="p.hit">{{ p.text }}</mark>
                <template v-else>{{ p.text }}</template>
              </template>
            </div>
            <div class="search-hit-meta">
              <span class="tag" :class="g.tag">{{ g.label }}</span>
              <span v-if="hit.folder" class="search-folder">{{ hit.folder }}</span>
              <span v-if="hit.status === 'COMPLETED'" class="search-archived">已完成</span>
              <span v-else-if="hit.status === 'CANCELLED'" class="search-archived">已放弃</span>
              <span class="search-fields">
                命中：{{ hit.matched_fields.map(fieldLabel).join(" · ") }}
              </span>
            </div>
          </button>
        </div>
      </div>

      <div class="search-foot-hint">Enter 打开首条 · Esc 关闭 · Ctrl+K 随时唤起</div>
    </div>
  </BaseModal>
</template>