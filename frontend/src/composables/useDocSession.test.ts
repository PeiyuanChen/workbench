// useDocSession：文档编辑会话编排测试（注入 fake store，无需真后端/Pinia）。
// 覆盖：hydration 守卫、发送前快照、folder 延迟提交、保存/返回/路由离开三件套、
// 两段式删除与写删竞态、导出所见即所得、上传归属、isDirty(includeDeferred) 契约。
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick, reactive } from "vue";
import { mount } from "@vue/test-utils";
import { DEFAULT_AUTOSAVE_MS } from "./useAutoSave";
import { useDocSession } from "./useDocSession";
import { MEMOS, NOTES, type DocItemBase } from "../lib/modules";
import type { AssetUpload, Memo, MemoCreate, MemoUpdate, Note, NoteCreate, NoteUpdate } from "../types";

// 路由守卫：composable 在 setup 期注册，测试捕获后手动触发。
const routeMock = vi.hoisted(() => ({
  guard: undefined as undefined | (() => boolean | Promise<boolean>),
}));
vi.mock("vue-router", () => ({
  onBeforeRouteLeave: (g: () => boolean | Promise<boolean>) => {
    routeMock.guard = g;
  },
}));

// 导出走纯前端构建；测试只验证「传给导出的内容所见即所得」。
vi.mock("../lib/exportHtml", () => ({
  exportNoteHtml: vi.fn(async () => ({ fileName: "导出.html", inlined: 2, failed: [] })),
}));
import { exportNoteHtml } from "../lib/exportHtml";

type TestWrapper = ReturnType<typeof mount>;
const wrappers: TestWrapper[] = [];

function makeMemo(overrides: Partial<Memo> = {}): Memo {
  return {
    id: "memo-1",
    title: "原标题",
    date: "2026-01-01",
    tags: ["旧标签"],
    related: ["memo-0"],
    created: null,
    excerpt: "",
    words: 0,
    filename: "2026-01-01-原标题.md",
    content: "# 原标题\n\n原正文",
    ...overrides,
  };
}

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: "note-1",
    title: "原笔记",
    date: "2026-01-01",
    tags: [],
    related: [],
    created: null,
    excerpt: "",
    words: 0,
    filename: "2026-01-01-原笔记.md",
    folder: "k8s",
    content: "# 原笔记\n\n原笔记正文",
    ...overrides,
  };
}

/** 最小 fake store：方法与状态都带响应式，方法可被断言/改写。 */
function makeStore<TItem extends DocItemBase, TCreate extends object, TUpdate extends object>(
  initial: TItem | null,
) {
  // any：响应式 fake store 自引用（close/remove 里写 store.current）会让 TS 循环推断
  const store: any = reactive({
    items: [] as TItem[],
    current: initial as TItem | null,
    loading: false,
    error: "",
    load: vi.fn(async () => undefined),
    open: vi.fn(async () => {}),
    close: vi.fn(() => {
      store.current = null;
    }),
    create: vi.fn(async () => store.current as TItem),
    update: vi.fn(async (id: string, payload: TUpdate) => {
      store.current = { ...(store.current as TItem), ...payload, id } as TItem;
      return store.current;
    }),
    remove: vi.fn(async () => {
      store.current = null;
    }),
    uploadAsset: vi.fn(async (): Promise<AssetUpload> => ({
      name: "x.png",
      path: "assets/x.png",
      size: 1,
      content_type: "image/png",
    })),
  });
  return store;
}

function mountSession(descriptor: typeof MEMOS | typeof NOTES, store: unknown) {
  // 测试内用 any 简化多描述符泛型；生产代码仍受严格类型约束。
  let s!: ReturnType<typeof useDocSession<any, any, any>>;
  const Host = defineComponent({
    setup() {
      s = useDocSession(descriptor as any, { store: store as any });
      return () => h("div");
    },
  });
  const wrapper = mount(Host);
  wrappers.push(wrapper);
  return { s, wrapper };
}

let confirmMock: ReturnType<typeof vi.fn>;

/** 等异步保存链路完全收尾（submit → start 的 finally 至少两跳微任务）。 */
async function settle(turns = 6) {
  for (let i = 0; i < turns; i += 1) await Promise.resolve();
  await nextTick();
}

beforeEach(() => {
  vi.useFakeTimers();
  routeMock.guard = undefined;
  confirmMock = vi.fn(() => true);
  vi.stubGlobal("confirm", confirmMock);
});

afterEach(() => {
  for (const w of wrappers.splice(0)) w.unmount();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("hydration 守卫", () => {
  it("打开即回填；store 重设同 id 不覆盖草稿；切文档才重新回填", async () => {
    const store = makeStore<Memo, MemoCreate, MemoUpdate>(makeMemo());
    const { s } = mountSession(MEMOS, store);

    expect(s.draft.title).toBe("原标题");
    expect(s.draft.content).toBe("原正文"); // 首行 H1 已剥离
    expect(s.draft.tags).toBe("旧标签");

    s.draft.content = "用户正在输入";
    // 自动保存成功后 store 用服务端对象重设 current（同 id）
    store.current = makeMemo({ content: "# 原标题\n\n服务端归一内容" });
    await nextTick();
    expect(s.draft.content).toBe("用户正在输入");

    store.current = makeMemo({ id: "memo-2", title: "第二篇", content: "# 第二篇\n\n第二正文" });
    await nextTick();
    expect(s.draft.title).toBe("第二篇");
    expect(s.draft.content).toBe("第二正文");
  });

  it("未回填或删除中时 isDirty 恒为 false", async () => {
    const store = makeStore<Memo, MemoCreate, MemoUpdate>(null);
    const { s } = mountSession(MEMOS, store);
    expect(s.isDirty(true)).toBe(false);
  });
});

describe("脏基线与 folder 延迟提交", () => {
  it("备忘：includeDeferred 不影响判断（无 folder 字段）", () => {
    const store = makeStore<Memo, MemoCreate, MemoUpdate>(makeMemo());
    const { s } = mountSession(MEMOS, store);
    expect(s.isDirty(false)).toBe(false);
    expect(s.isDirty(true)).toBe(false);
    s.draft.content = "改一下";
    expect(s.isDirty(false)).toBe(true);
    expect(s.isDirty(true)).toBe(true);
  });

  it("笔记：自动保存不含 folder，显式保存才携带（延迟移动文件）", async () => {
    const store = makeStore<Note, NoteCreate, NoteUpdate>(makeNote({ folder: "k8s" }));
    const { s } = mountSession(NOTES, store);

    s.draft.content = "改了正文";
    s.draft.folder = "读书";
    expect(s.isDirty(false)).toBe(true); // 正文脏
    expect(s.isDirty(true)).toBe(true); // folder 也算

    // 自动保存 tick：只提交 title/content/tags，不带 folder
    await vi.advanceTimersByTimeAsync(DEFAULT_AUTOSAVE_MS);
    expect(store.update).toHaveBeenCalledTimes(1);
    expect(store.update.mock.calls[0][1]).not.toHaveProperty("folder");
    expect(s.isDirty(false)).toBe(false);
    expect(s.isDirty(true)).toBe(true); // folder 仍未提交

    // 显式保存：携带 folder（服务端此时才移动文件）
    await s.save();
    expect(store.update).toHaveBeenCalledTimes(2);
    expect(store.update.mock.calls[1][1]).toMatchObject({ folder: "读书" });
    expect(store.current).not.toBeNull(); // 显式保存不再返回列表
    expect(s.isDirty(true)).toBe(false);
  });

  it("发送前捕获快照：在途期间的新输入仍算脏，路由离开会再次落盘", async () => {
    const store = makeStore<Memo, MemoCreate, MemoUpdate>(makeMemo());
    let release!: () => void;
    store.update.mockImplementationOnce(
      (id: string, payload: MemoUpdate) =>
        new Promise((resolve) => {
          release = () => {
            store.current = { ...(store.current as Memo), ...payload, id };
            resolve(store.current);
          };
        }),
    );
    const { s } = mountSession(MEMOS, store);

    s.draft.content = "第一次修改";
    await vi.advanceTimersByTimeAsync(DEFAULT_AUTOSAVE_MS); // 自动保存在途
    expect(store.update).toHaveBeenCalledTimes(1);

    s.draft.content = "第二次修改"; // 在途期间继续输入
    release();
    await nextTick();
    expect(s.isDirty(true)).toBe(true); // 基线是「第一次修改」的发送前快照

    expect(await routeMock.guard!()).toBe(true);
    expect(store.update).toHaveBeenCalledTimes(2);
    expect((store.update.mock.calls[1][1] as MemoUpdate).content).toContain("第二次修改");
  });
});

describe("保存 / 返回 / 路由离开三件套", () => {
  it("单飞：自动保存与显式保存并发时不重叠提交，已最新则直接放行", async () => {
    const store = makeStore<Memo, MemoCreate, MemoUpdate>(makeMemo());
    let release!: () => void;
    store.update.mockImplementationOnce(
      () => new Promise<void>((resolve) => (release = resolve)),
    );
    const { s } = mountSession(MEMOS, store);

    s.draft.content = "改动";
    await vi.advanceTimersByTimeAsync(DEFAULT_AUTOSAVE_MS); // 自动保存在途
    expect(store.update).toHaveBeenCalledTimes(1);

    const saveP = s.save(); // 显式保存加入同一在途请求，不另起一次 PUT
    expect(store.update).toHaveBeenCalledTimes(1);

    release();
    await saveP;
    expect(store.update).toHaveBeenCalledTimes(1); // 不重复提交
    expect(store.current).not.toBeNull(); // 保存完成仍留在详情
  });

  it("save：显式保存成功后留在详情且回到干净状态", async () => {
    const store = makeStore<Memo, MemoCreate, MemoUpdate>(makeMemo());
    const { s } = mountSession(MEMOS, store);
    s.draft.content = "新正文";
    await s.save();
    expect(store.update).toHaveBeenCalledTimes(1);
    expect(store.current).not.toBeNull();
    expect(s.isDirty(true)).toBe(false);
  });

  it("Ctrl+S：显式保存当前文档并拦截浏览器「另存网页」", async () => {
    const store = makeStore<Memo, MemoCreate, MemoUpdate>(makeMemo());
    const { s } = mountSession(MEMOS, store);
    s.draft.content = "Ctrl+S 正文";

    const ev = new KeyboardEvent("keydown", { key: "s", ctrlKey: true, cancelable: true });
    window.dispatchEvent(ev);
    await settle();

    expect(ev.defaultPrevented).toBe(true);
    expect(store.update).toHaveBeenCalledTimes(1);
    expect((store.update.mock.calls[0][1] as MemoUpdate).content).toContain("Ctrl+S 正文");
    expect(s.isDirty(true)).toBe(false);
  });

  it("Ctrl+S：没有打开文档时不拦截（保留浏览器默认行为）", () => {
    const store = makeStore<Memo, MemoCreate, MemoUpdate>(null);
    mountSession(MEMOS, store);

    const ev = new KeyboardEvent("keydown", { key: "s", ctrlKey: true, cancelable: true });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
  });

  it("leaveToList：标题为空时由 confirm 决定放弃还是留下", async () => {
    const store = makeStore<Memo, MemoCreate, MemoUpdate>(makeMemo());
    const { s } = mountSession(MEMOS, store);
    s.draft.title = "   ";

    confirmMock.mockReturnValueOnce(false);
    await s.leaveToList();
    expect(store.current).not.toBeNull();

    confirmMock.mockReturnValueOnce(true);
    await s.leaveToList();
    expect(store.current).toBeNull();
    expect(store.update).not.toHaveBeenCalled();
  });

  it("路由离开：不脏直接放行；脏则先落盘", async () => {
    const store = makeStore<Memo, MemoCreate, MemoUpdate>(makeMemo());
    const { s } = mountSession(MEMOS, store);

    expect(await routeMock.guard!()).toBe(true);
    expect(store.update).not.toHaveBeenCalled();

    s.draft.content = "改动";
    expect(await routeMock.guard!()).toBe(true);
    expect(store.update).toHaveBeenCalledTimes(1);
  });

  it("路由离开：保存失败给「仍要离开」的逃生口", async () => {
    const store = makeStore<Memo, MemoCreate, MemoUpdate>(makeMemo());
    const { s } = mountSession(MEMOS, store);
    s.draft.content = "改动";
    store.update.mockRejectedValue(new Error("写盘失败"));

    confirmMock.mockReturnValueOnce(false);
    expect(await routeMock.guard!()).toBe(false);
    expect(s.status).toBe("error");
    expect(s.error).toContain("写盘失败");

    confirmMock.mockReturnValueOnce(true);
    expect(await routeMock.guard!()).toBe(true);
  });
});

describe("删除：两段式确认 + 写删竞态守卫", () => {
  it("保存/删除在途时不删；两段式确认后才物理删除", async () => {
    const store = makeStore<Memo, MemoCreate, MemoUpdate>(makeMemo());
    let release!: () => void;
    store.update.mockImplementationOnce(
      () => new Promise<void>((resolve) => (release = resolve)),
    );
    const { s } = mountSession(MEMOS, store);

    s.draft.content = "改动";
    await vi.advanceTimersByTimeAsync(DEFAULT_AUTOSAVE_MS); // 自动保存在途
    await s.doDelete();
    expect(s.confirmDelete).toBe(false);
    expect(store.remove).not.toHaveBeenCalled();

    release();
    await settle();

    await s.doDelete(); // 第一段：进入确认态
    expect(s.confirmDelete).toBe(true);
    expect(store.remove).not.toHaveBeenCalled();

    await s.doDelete(); // 第二段：真正删除
    expect(store.remove).toHaveBeenCalledTimes(1);
  });

  it("删除失败回退确认态并展示中文错误", async () => {
    const store = makeStore<Memo, MemoCreate, MemoUpdate>(makeMemo());
    store.remove.mockRejectedValueOnce(new Error("磁盘写保护"));
    const { s } = mountSession(MEMOS, store);

    await s.doDelete();
    await s.doDelete();
    expect(s.confirmDelete).toBe(false);
    expect(s.deleteError).toContain("磁盘写保护");
  });
});

describe("导出与上传", () => {
  it("导出所见即所得：用草稿当前内容（含未保存修改）与描述符基址", async () => {
    const store = makeStore<Memo, MemoCreate, MemoUpdate>(makeMemo());
    const { s } = mountSession(MEMOS, store);

    s.draft.title = "未保存标题";
    s.draft.content = "未保存正文";
    await s.exportHtml();

    expect(vi.mocked(exportNoteHtml)).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "未保存标题",
        markdown: expect.stringContaining("未保存正文"),
        imageBase: MEMOS.imageBase,
        fallbackName: MEMOS.fallbackName,
      }),
    );
    expect(s.exportMsg).toContain("导出.html");
  });

  it("上传：笔记带当前草稿 folder，备忘不带", async () => {
    const noteStore = makeStore<Note, NoteCreate, NoteUpdate>(makeNote({ folder: "k8s" }));
    const notesSession = mountSession(NOTES, noteStore).s;
    notesSession.draft.folder = "读书";
    const file = new File(["x"], "x.png", { type: "image/png" });
    await notesSession.uploadImage(file);
    expect(noteStore.uploadAsset).toHaveBeenCalledWith(file, "读书");

    const memoStore = makeStore<Memo, MemoCreate, MemoUpdate>(makeMemo());
    const memosSession = mountSession(MEMOS, memoStore).s;
    await memosSession.uploadImage(file);
    expect(memoStore.uploadAsset).toHaveBeenCalledWith(file, undefined);
  });
});