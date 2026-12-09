<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import QuickAdd from "./components/QuickAdd.vue";
import AppIcon from "./components/AppIcon.vue";
import SearchPanel from "./components/SearchPanel.vue";
import { useUiStore } from "./stores/ui";
import { useTodosStore } from "./stores/todos";
import { useEventsStore } from "./stores/events";
import { useMemosStore } from "./stores/memos";
import { useNotesStore } from "./stores/notes";
import { useTimelineStore } from "./stores/timeline";
import { todayCN } from "./lib/format";

const ui = useUiStore();
const route = useRoute();
const memos = useMemosStore();

const navItems = [
  { to: "/quadrant", icon: "quadrant", label: "四象限" },
  { to: "/todos", icon: "todos", label: "待办" },
  { to: "/calendar", icon: "calendar", label: "日历" },
  { to: "/timeline", icon: "timeline", label: "时间线" },
  { to: "/memos", icon: "memos", label: "备忘" },
  { to: "/notes", icon: "notes", label: "笔记" },
] as const;

const title = computed(() => (route.meta?.title as string) ?? "");
// 快速记录框：由路由 meta 控制；备忘详情（编辑/预览）里隐藏，只在备忘列表出现
const showQuickadd = computed(() => {
  if (!route.meta?.quickadd) return false;
  if (route.name === "memos" && memos.current) return false;
  return true;
});
// 备忘视图记备忘，四象限/待办记待办（frontend/CLAUDE.md 界面基准）
const quickaddMode = computed<"todo" | "memo">(() => (route.name === "memos" ? "memo" : "todo"));

function reloadAll() {
  useTodosStore().load(ui.user);
  useEventsStore().load(ui.user);
  memos.load(ui.user);
  useNotesStore().load(ui.user);
  useTimelineStore().load(ui.user);
}

// 切换数据目录（me ↔ example）时全量刷新
watch(() => ui.user, reloadAll);

// 全局检索：Ctrl+K / Cmd+K 唤起（面板内 Esc 关闭由 BaseModal 处理）
const searchOpen = ref(false);

function onGlobalKey(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
    e.preventDefault();
    searchOpen.value = true;
  }
}

onMounted(() => window.addEventListener("keydown", onGlobalKey));
onBeforeUnmount(() => window.removeEventListener("keydown", onGlobalKey));
</script>

<template>
  <div class="app">
    <aside class="sidebar">
      <div class="brand">
        我的工作台
        <div class="theme-switch" role="group" aria-label="外观主题">
          <button
            type="button"
            :class="{ on: ui.theme === 'system' }"
            :aria-pressed="ui.theme === 'system'"
            @click="ui.setTheme('system')"
          >
            系统
          </button>
          <button
            type="button"
            :class="{ on: ui.theme === 'light' }"
            :aria-pressed="ui.theme === 'light'"
            @click="ui.setTheme('light')"
          >
            浅色
          </button>
          <button
            type="button"
            :class="{ on: ui.theme === 'dark' }"
            :aria-pressed="ui.theme === 'dark'"
            @click="ui.setTheme('dark')"
          >
            深色
          </button>
        </div>
      </div>
      <button
        type="button"
        class="search-entry"
        aria-keyshortcuts="Control+K"
        title="全局检索（Ctrl+K）"
        @click="searchOpen = true"
      >
        <span class="ico"><AppIcon name="search" /></span> 检索
        <kbd>Ctrl K</kbd>
      </button>
      <nav class="nav">
        <router-link v-for="n in navItems" :key="n.to" :to="n.to">
          <span class="ico"><AppIcon :name="n.icon" /></span> {{ n.label }}
        </router-link>
      </nav>
      <div class="sidebar-foot">
        数据目录（data/users/）
        <select v-model="ui.user">
          <option value="me">me（我的真实数据）</option>
          <option value="example">example（示例数据）</option>
        </select>
      </div>
    </aside>

    <main class="main">
      <div class="topbar">
        <h1>{{ title }}</h1>
        <div class="date">{{ todayCN() }}</div>
      </div>
      <QuickAdd v-if="showQuickadd" :mode="quickaddMode" />
      <div class="view-body">
        <router-view />
      </div>
    </main>

    <SearchPanel v-if="searchOpen" @close="searchOpen = false" />
  </div>
</template>
