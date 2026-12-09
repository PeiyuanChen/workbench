// useSearch：250 ms 防抖、过期响应丢弃、清空即清结果、Enter 立即检索。
// 该组合式函数有 onBeforeUnmount，故用最小宿主组件跑生命周期。
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import type { Mock } from "vitest";
import { getJson } from "../api/client";
import type { SearchHit, SearchResp } from "../types";
import { SEARCH_DEBOUNCE_MS, useSearch } from "./useSearch";

vi.mock("../api/client", () => ({ getJson: vi.fn() }));

const mockedGetJson = getJson as unknown as Mock;

const HIT: SearchHit = {
  type: "note",
  id: "note-pagecache",
  title: "PageCache",
  snippet: "数据先写入 PageCache",
  date: "2026-12-01",
  matched_fields: ["content"],
};

function resp(items: SearchHit[]): SearchResp {
  return { count: items.length, items };
}

function mountHost() {
  let api!: ReturnType<typeof useSearch>;
  const Host = defineComponent({
    setup() {
      api = useSearch(() => "me");
      return () => h("div");
    },
  });
  const wrapper = mount(Host);
  return { api, wrapper };
}

beforeEach(() => {
  vi.useFakeTimers();
  mockedGetJson.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("防抖与请求契约", () => {
  it("输入后 250 ms 才请求；参数带 q/scope/user", async () => {
    mockedGetJson.mockResolvedValueOnce(resp([HIT]));
    const { api, wrapper } = mountHost();

    api.q.value = "pagecache";
    await nextTick();
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS - 1);
    expect(mockedGetJson).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await flushPromises();
    expect(mockedGetJson).toHaveBeenCalledWith("search", {
      q: "pagecache",
      scope: "all",
      user: "me",
    });
    expect(api.items.value).toEqual([HIT]);
    expect(api.loading.value).toBe(false);
    wrapper.unmount();
  });

  it("清空关键词立即清结果并取消待发请求", async () => {
    mockedGetJson.mockResolvedValueOnce(resp([HIT]));
    const { api, wrapper } = mountHost();

    api.q.value = "pagecache";
    await nextTick();
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS);
    await flushPromises();
    expect(api.items.value).toHaveLength(1);

    api.q.value = "";
    await nextTick();
    expect(api.items.value).toEqual([]);
    expect(api.loading.value).toBe(false);

    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS);
    expect(mockedGetJson).toHaveBeenCalledTimes(1); // 清空后没有新请求
    wrapper.unmount();
  });
});

describe("竞态：只采纳最后一次输入的响应", () => {
  it("旧请求后回来也不覆盖新结果", async () => {
    let resolveOld!: (v: SearchResp) => void;
    let resolveNew!: (v: SearchResp) => void;
    const oldPromise = new Promise<SearchResp>((r) => (resolveOld = r));
    const newPromise = new Promise<SearchResp>((r) => (resolveNew = r));
    mockedGetJson.mockReturnValueOnce(oldPromise).mockReturnValueOnce(newPromise);

    const { api, wrapper } = mountHost();
    api.q.value = "page";
    await nextTick();
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS);
    expect(mockedGetJson).toHaveBeenCalledTimes(1);

    api.q.value = "cache";
    await nextTick();
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS);
    expect(mockedGetJson).toHaveBeenCalledTimes(2);

    const newer = { ...HIT, id: "note-cache", title: "Cache 新结果" };
    resolveNew(resp([newer]));
    await flushPromises();
    expect(api.items.value).toEqual([newer]);

    resolveOld(resp([HIT]));
    await flushPromises();
    expect(api.items.value).toEqual([newer]); // 旧响应被丢弃
    wrapper.unmount();
  });
});

describe("runNow：Enter 立即检索", () => {
  it("取消防抖等待，直接返回本次结果", async () => {
    mockedGetJson.mockResolvedValueOnce(resp([HIT]));
    const { api, wrapper } = mountHost();

    api.q.value = "pagecache";
    await nextTick();
    const result = await api.runNow();

    expect(result).toEqual([HIT]);
    expect(mockedGetJson).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });
});