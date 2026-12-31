// ui store：详情顶部收起（会话态）的契约测试。
// Pinia 标准 setup：setActivePinia(createPinia())；happy-dom 提供 window/localStorage。
// 契约：默认展开、toggle 翻转、不读不写 localStorage（与侧栏折叠的持久化行为相区分）。
import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useUiStore } from "./ui";

const DETAIL_KEY = "workbench.detailChromeCollapsed";

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
});

describe("详情顶部收起：仅会话态", () => {
  it("默认展开", () => {
    const ui = useUiStore();
    expect(ui.detailChromeCollapsed).toBe(false);
  });

  it("toggleDetailChrome 翻转状态", () => {
    const ui = useUiStore();
    ui.toggleDetailChrome();
    expect(ui.detailChromeCollapsed).toBe(true);
    ui.toggleDetailChrome();
    expect(ui.detailChromeCollapsed).toBe(false);
  });

  it("不写 localStorage：toggle 后不留任何键", () => {
    const ui = useUiStore();
    ui.toggleDetailChrome();
    ui.toggleDetailChrome();
    expect(localStorage.getItem(DETAIL_KEY)).toBeNull();
  });

  it("不读 localStorage：预置键也不影响初始展开", () => {
    localStorage.setItem(DETAIL_KEY, "1");
    const ui = useUiStore();
    expect(ui.detailChromeCollapsed).toBe(false);
  });

  it("与侧栏折叠互不影响", () => {
    const ui = useUiStore();
    ui.toggleDetailChrome();
    expect(ui.sidebarCollapsed).toBe(false);
    ui.toggleSidebar();
    expect(ui.detailChromeCollapsed).toBe(true);
    expect(ui.sidebarCollapsed).toBe(true);
  });
});