// 文档编辑会话（DocSession）深模块：备忘 / 笔记共用的编辑期编排。
//
// 职责（接缝后面）：
// - hydration 守卫（hydratedId）：open() 已设 current、回填尚未发生的窗口不许写；
// - 规范化快照 / 脏基线（发送前捕获，避免服务端归一化导致「永远脏」）；
// - 自动保存（useAutoSave 降为内部实现）+ 单飞 + 空闲不写；
// - 显式保存（留在详情）/ 返回列表 / 路由离开三件套（守卫在此注册），window.confirm 内化；
// - 两段式删除 + 写删竞态守卫（保存/删除在途不删）；
// - 导出 HTML（所见即所得，含未保存修改；不写 data/）；
// - 图片上传（folders 模块自动归属当前草稿文件夹）。
//
// 接缝外面（留在视图/列表级）：列表渲染、快速记录/新建弹层（创建不进会话）、
// viewMode 的 localStorage、文件夹树选择与文件夹三操作、模板。
//
// folder 延迟提交（行为零回退）：自动保存（tick）不含 folder；显式保存/离开/路由
// 离开才把 folder 放进 payload，服务端才移动文件并按深度改写资产链接。
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { onBeforeRouteLeave } from "vue-router";
import { errMsg } from "../lib/format";
import { composeDocBody, composePreview, parseTagsInput, stripLeadH1 } from "../lib/mdedit";
import { exportNoteHtml } from "../lib/exportHtml";
import type { DocItemBase, DocModuleDescriptor } from "../lib/modules";
import { useMemosStore } from "../stores/memos";
import { useNotesStore } from "../stores/notes";
import type { DocStore } from "../stores/docStore";
import { useAutoSave } from "./useAutoSave";

export interface DocDraft {
  title: string;
  tags: string;
  content: string;
  /** 仅 folders:true 的描述符存在（笔记）；备忘为 undefined */
  folder?: string;
}

export interface DocSessionOptions<
  TItem extends DocItemBase,
  TCreate extends object,
  TUpdate extends object,
> {
  /** 测试注入 fake store；缺省按描述符解析真实 Pinia store */
  store?: DocStore<TItem, TCreate, TUpdate>;
}

/** 按描述符解析真实 store（备忘/笔记同一套接口） */
function resolveStore<
  TItem extends DocItemBase,
  TCreate extends object,
  TUpdate extends object,
>(descriptor: DocModuleDescriptor<TItem, TCreate, TUpdate>): DocStore<TItem, TCreate, TUpdate> {
  const store = descriptor.resource === NOTES_RESOURCE ? useNotesStore() : useMemosStore();
  return store as unknown as DocStore<TItem, TCreate, TUpdate>;
}

// 避免在模块顶层 import NOTES 造成描述符与 store 的循环依赖，只比字符串。
const NOTES_RESOURCE = "notes";

export function useDocSession<
  TItem extends DocItemBase,
  TCreate extends object,
  TUpdate extends object,
>(
  descriptor: DocModuleDescriptor<TItem, TCreate, TUpdate>,
  options: DocSessionOptions<TItem, TCreate, TUpdate> = {},
) {
  const store = options.store ?? resolveStore(descriptor);

  // ------------------------------------------------------------ 草稿与预览
  const draft = reactive<DocDraft>({
    title: "",
    tags: "",
    content: "",
    ...(descriptor.folders ? { folder: "" } : {}),
  });

  /** 预览源：标题以 H1 合成（仅渲染，从不入库）；编辑区不出现 H1 */
  const previewSource = computed(() => composePreview(draft.title, draft.content));

  // ------------------------------------------------------------ 内部状态
  const hydratedId = ref<string | null>(null);
  /** 最近一次成功提交的规范化快照（发送前捕获） */
  const lastSavedBase = ref("");

  const deleting = ref(false);
  const confirmDelete = ref(false);
  const deleteError = ref("");

  const exporting = ref(false);
  const exportMsg = ref("");
  const exportError = ref("");

  // ------------------------------------------------------------ 脏基线
  /** 详情是否已完成回填（删除进行中也不许自动保存，避免 PUT 与 DELETE 竞态） */
  function ready(): boolean {
    return !!store.current && store.current.id === hydratedId.value && !deleting.value;
  }

  /** 规范化快照：与服务端写入形态一致（标题去空白、正文由 composeDocBody 归一） */
  function snapshot(): string {
    const title = draft.title.trim();
    // 只含用户可编辑字段：related 由 store 维护，不进快照（否则可能永远脏）
    return JSON.stringify({
      title,
      content: composeDocBody(title, draft.content),
      tags: parseTagsInput(draft.tags),
    });
  }

  /** 是否有未保存改动；includeDeferred=true 时把「仅显式提交」的 folder 也算上 */
  function isDirty(includeDeferred: boolean): boolean {
    if (!ready()) return false;
    if (snapshot() !== lastSavedBase.value) return true;
    if (!includeDeferred || !descriptor.folders) return false;
    return draft.folder !== store.current?.folder;
  }

  /** 真正提交；自动保存不带 folder，显式保存/离开才允许移动文件 */
  async function submit(includeDeferred: boolean): Promise<void> {
    const doc = store.current;
    if (!doc) throw new Error("没有打开的文档");
    const title = draft.title.trim();
    const payload = {
      title,
      content: composeDocBody(title, draft.content),
      tags: parseTagsInput(draft.tags),
      related: doc.related,
    } as unknown as TUpdate;
    if (includeDeferred && descriptor.folders) {
      (payload as Record<string, unknown>).folder = draft.folder ?? "";
    }
    // 发送前捕获快照：等待响应期间的新输入仍算脏，不会被误标为已保存
    const sent = snapshot();
    await store.update(doc.id, payload);
    lastSavedBase.value = sent;
  }

  // ------------------------------------------------------------ 自动保存（内部实现）
  const auto = useAutoSave({
    ready,
    canSave: () => !!draft.title.trim(),
    isDirty,
    submit,
  });

  // 打开/切换文档时回填表单。immediate 修复「离开再回来编辑框为空」；
  // hydratedId 守卫保证自动保存成功后 store 重设 current 时不会覆盖正在输入的内容。
  watch(
    () => store.current,
    (doc) => {
      if (!doc) {
        hydratedId.value = null;
        lastSavedBase.value = "";
        auto.reset();
        confirmDelete.value = false;
        deleteError.value = "";
        exportMsg.value = "";
        exportError.value = "";
        return;
      }
      if (doc.id === hydratedId.value) return;
      hydratedId.value = doc.id;
      draft.title = doc.title;
      draft.tags = doc.tags.join(", ");
      // 服务端把标题维护为正文首行 H1；编辑区剥掉它，由标题框承载
      draft.content = stripLeadH1(doc.content ?? "");
      draft.folder = descriptor.folders ? (doc.folder ?? "") : undefined;
      lastSavedBase.value = snapshot();
      auto.reset();
      confirmDelete.value = false;
      deleteError.value = "";
      exportMsg.value = "";
      exportError.value = "";
    },
    { immediate: true },
  );

  // ------------------------------------------------------------ 动作

  /** 打开详情；失败保持列表（错误由列表自身的加载态呈现） */
  function open(id: string) {
    void store.open(id).catch(() => {
      /* 详情加载失败保持列表 */
    });
  }

  /**
   * 由全局检索等外部入口切换文档：当前有未保存内容先落盘，成功后再打开。
   * 与「返回列表」同口径（空标题需确认），避免跨视图/同视图跳转丢草稿。
   */
  async function openOther(id: string): Promise<boolean> {
    if (store.current?.id === id) return true;
    if (store.current) {
      if (!draft.title.trim()) {
        if (isDirty(true) && !window.confirm("标题为空，修改不会保存，仍要打开检索结果？")) {
          return false;
        }
        store.close();
      } else if (!(await auto.flush(true, true))) {
        return false;
      }
    }
    open(id);
    return true;
  }

  /** 显式保存 = 提交全部字段（含 folder），成功后留在详情；单飞由 flush 保证 */
  async function save() {
    if (!store.current) return;
    await auto.flush(true, true);
  }

  /**
   * Ctrl/Cmd+S = 保存当前文档（与「保存」按钮同一入口）。
   * 浏览器默认的「另存网页」在工作台里没有意义，且会被误认成导出；
   * 没有打开文档时不拦截，保留浏览器默认行为。
   */
  function onSaveShortcut(e: KeyboardEvent) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    if (e.key.toLowerCase() !== "s") return;
    if (!store.current) return;
    e.preventDefault();
    void save();
  }

  onMounted(() => window.addEventListener("keydown", onSaveShortcut));
  onBeforeUnmount(() => window.removeEventListener("keydown", onSaveShortcut));

  /** 返回列表：有未保存内容先落盘，失败则留在详情并展示错误 */
  async function leaveToList() {
    if (!store.current) return;
    if (!draft.title.trim()) {
      if (window.confirm("标题为空，修改不会保存，仍要返回列表？")) store.close();
      return;
    }
    if (await auto.flush(true, true)) store.close();
  }

  // 路由离开（点侧栏其他视图）：同样先落盘；失败给「仍要离开」的逃生口。
  // 统一用 isDirty(true)：备忘没有延迟字段，与旧实现等价；笔记含 folder。
  onBeforeRouteLeave(async () => {
    if (!store.current) return true;
    if (!isDirty(true)) return true;
    if (!draft.title.trim()) {
      return window.confirm("标题为空，修改不会保存，仍要离开？");
    }
    if (await auto.flush(true, true)) return true;
    return window.confirm("保存失败，仍要离开并丢弃未保存修改？");
  });

  /** 物理删除（两段式确认；服务端删除前已备份到 .backup/） */
  async function doDelete() {
    // 自动保存在途时不删，避免「刚写完就删」的写删竞态
    if (!store.current || auto.saving.value || deleting.value) return;
    if (!confirmDelete.value) {
      confirmDelete.value = true;
      return;
    }
    deleting.value = true;
    deleteError.value = "";
    try {
      await store.remove(store.current.id);
    } catch (e) {
      deleteError.value = errMsg(e);
      confirmDelete.value = false;
    } finally {
      deleting.value = false;
    }
  }

  /**
   * 导出当前文档为单个自包含 HTML（图片 base64 内嵌，离线可看）。
   * 以编辑区当前内容为准（含未保存修改）——导出所见即所得；导出不写 data/。
   */
  async function exportHtml() {
    if (!store.current || exporting.value) return;
    exporting.value = true;
    exportMsg.value = "";
    exportError.value = "";
    try {
      const res = await exportNoteHtml({
        title: draft.title,
        markdown: previewSource.value,
        imageBase: descriptor.imageBase,
        fallbackName: descriptor.fallbackName,
      });
      const failedNote = res.failed.length ? `，${res.failed.length} 张图片内嵌失败` : "";
      exportMsg.value = `已导出 ${res.fileName}（内嵌 ${res.inlined} 张图${failedNote}）`;
    } catch (e) {
      exportError.value = errMsg(e);
    } finally {
      exporting.value = false;
    }
  }

  /** 图片上传：folders 模块自动归属当前草稿文件夹（保存时服务端按最终深度归一） */
  function uploadImage(file: File) {
    return store.uploadAsset(file, descriptor.folders ? draft.folder : undefined);
  }

  // reactive 包装让模板可写 `s.saving`（顶层 ref 自动解包），视图只需一行
  // `const s = useDocSession(MEMOS)`。
  return reactive({
    draft,
    previewSource,
    // 自动保存面
    saving: auto.saving,
    manualSaving: auto.manualSaving,
    status: auto.status,
    error: auto.error,
    hint: auto.hint,
    // 删除面
    deleting,
    confirmDelete,
    deleteError,
    // 导出面
    exporting,
    exportMsg,
    exportError,
    // 动作 + 只读契约（isDirty 供测试与守卫语义对照）
    open,
    openOther,
    save,
    leaveToList,
    doDelete,
    exportHtml,
    uploadImage,
    isDirty,
  });
}