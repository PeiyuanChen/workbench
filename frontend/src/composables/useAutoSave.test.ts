// useAutoSave：自动保存编排（单飞、空闲不写、flush 语义、hint、契约）。
// 该组合式函数有 onMounted/onBeforeUnmount 与 window 监听，故用 @vue/test-utils
// 挂一个最小宿主组件来跑生命周期；时间用 vi 假计时器推进。
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { mount } from "@vue/test-utils";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  DEFAULT_AUTOSAVE_MS,
  useAutoSave,
  type UseAutoSaveOptions,
} from "./useAutoSave";

type AutoSave = ReturnType<typeof useAutoSave>;

function mountHost(options: UseAutoSaveOptions): { api: AutoSave; wrapper: ReturnType<typeof mount> } {
  let api!: AutoSave;
  const Host = defineComponent({
    setup() {
      api = useAutoSave(options);
      return () => h("div");
    },
  });
  const wrapper = mount(Host);
  return { api, wrapper };
}

/** 默认一切就绪且永远脏；测试按需覆盖单项。 */
function baseOptions(overrides: Partial<UseAutoSaveOptions> = {}): UseAutoSaveOptions {
  return {
    ready: () => true,
    canSave: () => true,
    isDirty: () => true,
    submit: async () => {},
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 0, 1, 9, 5, 0));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("单飞：同一标签页内绝不并发 submit", () => {
  it("并发 flush 只产生一次 submit，无重叠写", async () => {
    let release!: () => void;
    let active = 0;
    let maxActive = 0;
    let saved = false;
    const submit = vi.fn(async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise<void>((r) => (release = r));
      active -= 1;
      saved = true;
    });
    const { api, wrapper } = mountHost(baseOptions({ isDirty: () => !saved, submit }));

    const p1 = api.flush(false, false);
    const p2 = api.flush(false, false);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(api.saving.value).toBe(true);

    release();
    await Promise.all([p1, p2]);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(maxActive).toBe(1);
    expect(api.saving.value).toBe(false);
    wrapper.unmount();
  });
});

describe("空闲不写：定时器只在「已就绪 + 可保存 + 脏」时提交", () => {
  it("未就绪 / 不可保存 / 不脏 均不触发 submit", async () => {
    let ready = false;
    let canSave = true;
    let dirty = true;
    const submit = vi.fn(async () => {
      dirty = false;
    });
    const { wrapper } = mountHost(
      baseOptions({
        intervalMs: 1000,
        ready: () => ready,
        canSave: () => canSave,
        isDirty: () => dirty,
        submit,
      }),
    );

    await vi.advanceTimersByTimeAsync(1000); // 未就绪
    expect(submit).not.toHaveBeenCalled();

    ready = true;
    canSave = false;
    await vi.advanceTimersByTimeAsync(1000); // 不可保存
    expect(submit).not.toHaveBeenCalled();

    canSave = true;
    dirty = false;
    await vi.advanceTimersByTimeAsync(1000); // 不脏
    expect(submit).not.toHaveBeenCalled();

    dirty = true;
    await vi.advanceTimersByTimeAsync(1000); // 就绪 + 可保存 + 脏
    expect(submit).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it("卸载后不再触发定时器", async () => {
    const submit = vi.fn(async () => {});
    const { wrapper } = mountHost(baseOptions({ intervalMs: 1000, submit }));
    wrapper.unmount();
    await vi.advanceTimersByTimeAsync(5000);
    expect(submit).not.toHaveBeenCalled();
  });
});

describe("flush 语义", () => {
  it("在途失败：并发 flush 都返回 false 且不自动重发", async () => {
    let reject!: (e: Error) => void;
    const submit = vi.fn(() => new Promise<void>((_r, rj) => (reject = rj)));
    const { api, wrapper } = mountHost(baseOptions({ submit }));

    const p1 = api.flush(false, false);
    const p2 = api.flush(false, false);
    expect(submit).toHaveBeenCalledTimes(1);

    reject(new Error("后端炸了"));
    expect(await p1).toBe(false);
    expect(await p2).toBe(false);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(api.status.value).toBe("error");
    expect(api.error.value).toContain("保存失败");
    expect(api.error.value).toContain("后端炸了");
    wrapper.unmount();
  });

  it("已是最新（不脏）返回 true 且不提交", async () => {
    const submit = vi.fn(async () => {});
    const { api, wrapper } = mountHost(baseOptions({ isDirty: () => false, submit }));
    expect(await api.flush(true, true)).toBe(true);
    expect(submit).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it("未就绪或不可保存返回 false 且不提交", async () => {
    const submit = vi.fn(async () => {});
    let ready = false;
    const { api, wrapper } = mountHost(
      baseOptions({ ready: () => ready, canSave: () => false, submit }),
    );
    expect(await api.flush(true, false)).toBe(false);
    ready = true;
    expect(await api.flush(true, false)).toBe(false);
    expect(submit).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});

describe("hint 文案与 reset", () => {
  it("空闲 / 手动保存中 / 自动保存中 / 已保存 / 错误 / 标题为空", async () => {
    let dirty = true;
    let canSave = true;
    let rejectNext = false;
    const submit = vi.fn(async () => {
      if (rejectNext) throw new Error("写盘失败");
      dirty = false;
    });
    const { api, wrapper } = mountHost(
      baseOptions({ canSave: () => canSave, isDirty: () => dirty, submit }),
    );

    // 空闲：默认间隔 5 分钟
    expect(DEFAULT_AUTOSAVE_MS).toBe(5 * 60 * 1000);
    expect(api.hint.value).toBe("自动保存 · 每 5 分钟");

    // 手动保存中（start 同步置状态，await 前观察）
    dirty = true;
    const p = api.flush(true, true);
    expect(api.status.value).toBe("saving");
    expect(api.hint.value).toBe("保存中…");
    await p;
    // 假时钟固定在 09:05，落款时间可断言
    expect(api.hint.value).toBe("已自动保存 09:05");

    // 标题为空且脏：暂停自动保存
    api.reset();
    canSave = false;
    dirty = true;
    expect(api.hint.value).toBe("标题为空，自动保存已暂停");

    // 错误态不显示 hint
    canSave = true;
    dirty = true;
    rejectNext = true;
    await api.flush(false, false);
    expect(api.status.value).toBe("error");
    expect(api.hint.value).toBe("");
    wrapper.unmount();
  });

  it("自动保存中（非手动）显示「自动保存中…」", async () => {
    let release!: () => void;
    const submit = vi.fn(() => new Promise<void>((r) => (release = r)));
    const { api, wrapper } = mountHost(baseOptions({ submit }));
    const p = api.flush(false, false);
    expect(api.hint.value).toBe("自动保存中…");
    release();
    await p;
    wrapper.unmount();
  });

  it("reset 清理状态、错误与落款时间", async () => {
    const { api, wrapper } = mountHost(baseOptions());
    await api.flush(false, false);
    expect(api.status.value).toBe("saved");
    expect(api.lastSavedAt.value).not.toBeNull();

    api.reset();
    expect(api.status.value).toBe("idle");
    expect(api.error.value).toBe("");
    expect(api.lastSavedAt.value).toBeNull();
    expect(api.saving.value).toBe(false);
    wrapper.unmount();
  });
});

describe("beforeunload 拦截", () => {
  it("有未保存改动时用 isDirty(true) 判断并阻止默认行为", () => {
    const isDirty = vi.fn(() => true);
    const { wrapper } = mountHost(baseOptions({ isDirty }));
    const ev = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(ev);
    expect(isDirty).toHaveBeenCalledWith(true);
    expect(ev.defaultPrevented).toBe(true);
    wrapper.unmount();
  });

  it("没有未保存改动时不拦截", () => {
    const isDirty = vi.fn(() => false);
    const { wrapper } = mountHost(baseOptions({ isDirty }));
    const ev = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    wrapper.unmount();
  });
});

describe("isDirty(includeDeferred) 契约", () => {
  it("tick 传 false（不含延迟字段），flush/submit 透传 true", async () => {
    const isDirty = vi.fn((_includeDeferred: boolean) => true);
    const submit = vi.fn(async (_includeDeferred: boolean) => {});
    const { api, wrapper } = mountHost(
      baseOptions({ intervalMs: 1000, isDirty, submit }),
    );

    await vi.advanceTimersByTimeAsync(1000);
    expect(isDirty).toHaveBeenCalledWith(false);

    await api.flush(true, true);
    expect(isDirty).toHaveBeenCalledWith(true);
    expect(submit).toHaveBeenCalledWith(true);
    wrapper.unmount();
  });

  // B+C 迁移后：MemosView 不再自己实现 isDirty，而是整段委托 useDocSession。
  // 本用例从 A 步的「钉住漂移」改写为正向契约回归。
  it("MemosView 委托 useDocSession，不再自带无参 isDirty", () => {
    const src = readFileSync(resolve(process.cwd(), "src/views/MemosView.vue"), "utf-8");
    expect(src).toContain("useDocSession(MEMOS)");
    expect(src).not.toMatch(/function\s+isDirty\s*\(\s*\)/);
  });
});