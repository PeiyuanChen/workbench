// 文档 store 工厂：备忘 / 笔记共用的六个基础动作 + 资产上传。
//
// 与 composables/useDocSession 的分工：
// - store 只管「列表与当前文档的服务端状态」（load/open/close/create/update/remove）；
// - 会话编排（草稿、脏基线、自动保存、离开/删除/导出）在 useDocSession 内收；
// - 文件夹三操作与 folderTree 是笔记侧的扩展，留在 stores/notes.ts（ADR-0002）。
//
// 返回的是 setup 用 composable，而不是直接 defineStore：这样备忘 store 可一行
// defineStore(..., createDocStore(MEMOS))，笔记 store 可在其返回值上叠加扩展。
import { ref, type Ref } from "vue";
import { delJson, getJson, postForm, postJson, putJson } from "../api/client";
import type { DocItemBase, DocModuleDescriptor } from "../lib/modules";
import type { AssetUpload } from "../types";

export interface DocListResponse<TItem> {
  count: number;
  items: TItem[];
}

/** 会话只依赖这些字段/动作，便于测试注入 fake store。 */
export interface DocStore<TItem extends DocItemBase, TCreate extends object, TUpdate extends object> {
  items: TItem[];
  current: TItem | null;
  loading: boolean;
  error: string;
  load(user: string): Promise<DocListResponse<TItem> | undefined>;
  open(id: string, user: string): Promise<void>;
  close(): void;
  create(payload: TCreate, user: string): Promise<TItem>;
  update(id: string, payload: TUpdate, user: string): Promise<TItem>;
  remove(id: string, user: string): Promise<void>;
  /** 图片上传：folders 模块带 folder 表单字段（归属当前草稿文件夹） */
  uploadAsset(file: File, user: string, folder?: string): Promise<AssetUpload>;
}

/**
 * 按描述符生成文档 store 的公共部分。
 * TList 用于笔记：GET /api/notes 的响应额外带 folders，外层 wrapper 需要读它。
 */
export function createDocStore<
  TItem extends DocItemBase,
  TCreate extends object,
  TUpdate extends object,
  TList extends DocListResponse<TItem> = DocListResponse<TItem>,
>(descriptor: DocModuleDescriptor<TItem, TCreate, TUpdate>) {
  return function useDocStoreCore() {
    const items = ref([]) as Ref<TItem[]>;
    const current = ref(null) as Ref<TItem | null>; // 详情（含 content），编辑态数据源
    const loading = ref(false);
    const error = ref("");

    async function load(user: string): Promise<TList | undefined> {
      loading.value = true;
      error.value = "";
      try {
        const resp = await getJson<TList>(descriptor.resource, { user });
        items.value = resp.items;
        return resp;
      } catch (e) {
        error.value = String(e);
        items.value = [];
        return undefined;
      } finally {
        loading.value = false;
      }
    }

    async function open(id: string, user: string) {
      current.value = await getJson<TItem>(
        `${descriptor.resource}/${encodeURIComponent(id)}`,
        { user },
      );
    }

    function close() {
      current.value = null;
    }

    /** POST：建文档（id/文件名服务端生成），写后重拉列表、不跳详情 */
    async function create(payload: TCreate, user: string): Promise<TItem> {
      const item = await postJson<TItem>(descriptor.resource, payload, { user });
      await load(user);
      return item;
    }

    /** PUT：全文更新（标题变更时服务端重命名文件，id 不变） */
    async function update(id: string, payload: TUpdate, user: string): Promise<TItem> {
      const item = await putJson<TItem>(
        `${descriptor.resource}/${encodeURIComponent(id)}`,
        payload,
        { user },
      );
      const i = items.value.findIndex((m) => m.id === id);
      if (i >= 0) items.value[i] = item;
      if (current.value?.id === id) current.value = item;
      return item;
    }

    /** DELETE：物理删除（服务端删除前已备份到 <集合>/.backup/） */
    async function remove(id: string, user: string) {
      await delJson<{ id: string }>(`${descriptor.resource}/${encodeURIComponent(id)}`, {
        user,
      });
      items.value = items.value.filter((m) => m.id !== id);
      if (current.value?.id === id) current.value = null;
    }

    /** POST <resource>/assets：multipart 上传；笔记带 folder 字段 */
    async function uploadAsset(file: File, user: string, folder?: string): Promise<AssetUpload> {
      const form = new FormData();
      form.append("file", file);
      if (descriptor.folders) form.append("folder", folder ?? "");
      return postForm<AssetUpload>(`${descriptor.resource}/assets`, form, { user });
    }

    return { items, current, loading, error, load, open, close, create, update, remove, uploadAsset };
  };
}