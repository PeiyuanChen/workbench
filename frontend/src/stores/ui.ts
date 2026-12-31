import { defineStore } from "pinia";
import { computed, ref, watch } from "vue";

/** 外观主题偏好：跟随系统 / 浅色 / 深色 */
export type ThemePref = "system" | "light" | "dark";

/** localStorage 键；须与 index.html 防闪白内联脚本保持一致 */
const THEME_STORAGE_KEY = "workbench.theme";

/** 侧栏折叠偏好：默认展开；侧栏首帧宽度由类名直接决定，无需 index.html 预处理 */
const SIDEBAR_STORAGE_KEY = "workbench.sidebarCollapsed";

function readThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY);
    if (v === "system" || v === "light" || v === "dark") return v;
  } catch {
    /* localStorage 不可用（隐私模式等）时退回跟随系统 */
  }
  return "system";
}

function readSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

// 全局轻量状态：外观主题（单机单用户，不再有数据目录选择）
export const useUiStore = defineStore("ui", () => {
  // ---- 外观主题：<html data-theme> 驱动 app.css 的「磁青」token 翻转 ----
  const theme = ref<ThemePref>(readThemePref());

  // 系统深浅偏好：system 态下实时跟随 OS 切换
  const darkMQ = window.matchMedia("(prefers-color-scheme: dark)");
  const systemDark = ref(darkMQ.matches);
  darkMQ.addEventListener("change", (e) => {
    systemDark.value = e.matches;
  });

  /** 实际生效的主题（system 态解析为 light/dark） */
  const resolvedTheme = computed<"light" | "dark">(() =>
    theme.value === "system" ? (systemDark.value ? "dark" : "light") : theme.value,
  );

  watch(
    resolvedTheme,
    (t) => {
      document.documentElement.dataset.theme = t;
    },
    { immediate: true },
  );

  watch(theme, (t) => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, t);
    } catch {
      /* 存不进则本次会话内仍生效，只是不跨会话记忆 */
    }
  });

  function setTheme(t: ThemePref) {
    theme.value = t;
  }

  // ---- 侧栏折叠：展开 208px / 收起 56px 图标窄栏（偏好跨会话记忆） ----
  const sidebarCollapsed = ref(readSidebarCollapsed());

  watch(sidebarCollapsed, (v) => {
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, v ? "1" : "0");
    } catch {
      /* 存不进则本次会话内仍生效，只是不跨会话记忆 */
    }
  });

  function toggleSidebar() {
    sidebarCollapsed.value = !sidebarCollapsed.value;
  }

  // ---- 详情顶部收起：仅会话态（刷新恢复展开），不读不写 localStorage ----
  // 与编辑器三模式「本地态不持久化」哲学一致。顶栏显隐由 App.vue 派生门控
  // （详情打开 且 收起 才隐藏），返回列表/切视图时顶栏自然恢复，
  // 视图无需在离开/卸载时重置本 flag；会话内再进详情保持收起。
  const detailChromeCollapsed = ref(false);

  function toggleDetailChrome() {
    detailChromeCollapsed.value = !detailChromeCollapsed.value;
  }

  return {
    theme,
    resolvedTheme,
    setTheme,
    sidebarCollapsed,
    toggleSidebar,
    detailChromeCollapsed,
    toggleDetailChrome,
  };
});
