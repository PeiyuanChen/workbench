import { defineStore } from "pinia";
import { MEMOS } from "../lib/modules";
import type { Memo, MemoCreate, MemoUpdate } from "../types";
import { createDocStore } from "./docStore";

// 备忘 store = 文档 store 公共部分（load/open/close/create/update/remove + uploadAsset）。
// 与笔记同构，差异在 lib/modules 的描述符里。
export const useMemosStore = defineStore(
  "memos",
  createDocStore<Memo, MemoCreate, MemoUpdate>(MEMOS),
);