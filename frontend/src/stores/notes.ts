import { defineStore } from "pinia";
import { computed, ref } from "vue";
import { delJson, postJson, putJson } from "../api/client";
import { buildFolderTree, type FolderNode } from "../lib/folders";
import { NOTES } from "../lib/modules";
import type { Note, NoteCreate, NoteFolder, NoteUpdate, NotesResp } from "../types";
import { createDocStore } from "./docStore";

// 笔记 store = 文档 store 公共部分 + 文件夹扩展（ADR-0002：后端只给扁平 folders，
// 树在视图层现算）。文件夹三操作与 folderTree 属于笔记侧扩展，不进公共工厂。
const useDocCore = createDocStore<Note, NoteCreate, NoteUpdate, NotesResp>(NOTES);

export const useNotesStore = defineStore("notes", () => {
  const core = useDocCore();
  const folders = ref<NoteFolder[]>([]);
  /** 视图层直接可用的文件夹树（后端只给扁平列表） */
  const folderTree = computed<FolderNode[]>(() => buildFolderTree(folders.value));

  /** 列表响应额外带 folders；包装公共 load 同步文件夹状态。 */
  async function load(user: string) {
    const resp = await core.load(user);
    folders.value = resp?.folders ?? [];
  }

  // ------------------------------------------------------------- 文件夹三操作

  /** POST /api/notes/folders：支持多层嵌套（中间层一并创建） */
  async function createFolder(path: string, user: string): Promise<NoteFolder> {
    const folder = await postJson<NoteFolder>("notes/folders", { path }, { user });
    await load(user);
    return folder;
  }

  /** PUT /api/notes/folders：同父目录重命名（跨父移动后端 422，中文 detail 原样抛出） */
  async function renameFolder(path: string, newPath: string, user: string): Promise<NoteFolder> {
    const folder = await putJson<NoteFolder>(
      "notes/folders",
      { path, new_path: newPath },
      { user },
    );
    await load(user);
    return folder;
  }

  /** DELETE /api/notes/folders：仅空文件夹可删，非空后端 422 中文提示 */
  async function deleteFolder(path: string, user: string) {
    await delJson<{ path: string }>("notes/folders", { path, user });
    await load(user);
  }

  return {
    // 公共六方法 + 资产上传（load 由下方包装覆盖，额外同步 folders）
    ...core,
    load,
    folders,
    folderTree,
    createFolder,
    renameFolder,
    deleteFolder,
  };
});