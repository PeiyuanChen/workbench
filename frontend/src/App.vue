<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useRoute } from "vue-router";
import QuickAdd from "./components/QuickAdd.vue";
import AppIcon from "./components/AppIcon.vue";
import SearchPanel from "./components/SearchPanel.vue";
import { useUiStore } from "./stores/ui";
import { useMemosStore } from "./stores/memos";
import { useNotesStore } from "./stores/notes";
import { todayCN } from "./lib/format";

const ui = useUiStore();
const route = useRoute();
const memos = useMemosStore();
const notes = useNotesStore();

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

// 详情顶部收起：派生门控——「备忘/笔记详情打开 且 收起 flag」才隐藏顶栏。
// flag 是会话态（stores/ui.ts），返回列表/切视图时顶栏自然恢复，无需重置。
const detailOpen = computed(
  () =>
    (route.name === "memos" && !!memos.current) ||
    (route.name === "notes" && !!notes.current),
);
const hideTopbar = computed(() => detailOpen.value && ui.detailChromeCollapsed);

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
    <aside id="app-sidebar" class="sidebar" :class="{ collapsed: ui.sidebarCollapsed }">
      <div class="brand">
        <div class="brand-head">
          <span class="brand-title">我的工作台</span>
          <button
            type="button"
            class="sidebar-toggle"
            :title="ui.sidebarCollapsed ? '展开侧栏' : '收起侧栏'"
            :aria-label="ui.sidebarCollapsed ? '展开侧栏' : '收起侧栏'"
            :aria-expanded="!ui.sidebarCollapsed"
            aria-controls="app-sidebar"
            @click="ui.toggleSidebar()"
          >
            <AppIcon :name="ui.sidebarCollapsed ? 'chevron-right' : 'chevron-left'" />
          </button>
        </div>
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
        <span class="ico"><AppIcon name="search" /></span> <span class="label">检索</span>
        <kbd>Ctrl K</kbd>
      </button>
      <nav class="nav">
        <router-link
          v-for="n in navItems"
          :key="n.to"
          :to="n.to"
          :title="ui.sidebarCollapsed ? n.label : undefined"
        >
          <span class="ico"><AppIcon :name="n.icon" /></span> <span class="label">{{ n.label }}</span>
        </router-link>
      </nav>
    </aside>

    <main class="main" :class="{ 'chrome-collapsed': hideTopbar }">
      <div v-show="!hideTopbar" class="topbar">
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
