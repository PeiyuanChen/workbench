// 文档模块描述符（备忘 / 笔记同构，差异集中在此）。
//
// 备忘与笔记共用同一套 Markdown 数据契约与编辑会话；差异只有：
//   - resource：API 路径前缀与 store 归属；
//   - imageBase：相对 assets/ 图片的 HTTP 基址；
//   - fallbackName：空标题导出 HTML 时的兜底文件名；
//   - folders：是否支持真实文件夹（笔记 true），影响 PUT 的 folder 字段与上传归属。
// 视图、store、会话都从这里取值，禁止再各自写死缺省（历史上备忘/笔记两处
// 缺省相反，是隐患）。
import type { Memo, MemoCreate, MemoUpdate, Note, NoteCreate, NoteUpdate } from "../types";

/** 备忘 / 笔记共有的列表与详情字段（folder 仅笔记存在，可选） */
export interface DocItemBase {
  id: string;
  title: string;
  tags: string[];
  related: string[];
  content?: string;
  folder?: string;
}

export interface DocModuleDescriptor<
  TItem extends DocItemBase = DocItemBase,
  TCreate extends object = object,
  TUpdate extends object = object,
> {
  /** API 资源前缀，同时是 store 语义归属（"memos" / "notes"） */
  resource: string;
  /** 相对 assets/ 图片的 HTTP 基址（已含末尾 /assets） */
  imageBase: string;
  /** 空标题导出 HTML 的文件名兜底 */
  fallbackName: string;
  /** 是否支持真实文件夹（笔记 true；备忘 false，不写 folder 字段） */
  folders: boolean;
}

/** 备忘：随手快速记录，无文件夹 */
export const MEMOS: DocModuleDescriptor<Memo, MemoCreate, MemoUpdate> = {
  resource: "memos",
  imageBase: "/api/memos/assets",
  fallbackName: "未命名备忘",
  folders: false,
};

/** 笔记：长期知识沉淀，按真实文件夹组织 */
export const NOTES: DocModuleDescriptor<Note, NoteCreate, NoteUpdate> = {
  resource: "notes",
  imageBase: "/api/notes/assets",
  fallbackName: "未命名笔记",
  folders: true,
};