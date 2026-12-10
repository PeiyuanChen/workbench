// 与后端 JSON 契约一一对应（见 backend/app/api/ 各路由 + SPEC-M2 §2）

export type Quadrant = "q1" | "q2" | "q3" | "q4";
export type TimeStage = "unscheduled" | "due" | "block" | "both";
// VTODO STATUS（RFC 5545；放弃 = CANCELLED，UI 文案"已放弃"——SPEC-M2 决策 #1）
export type TodoStatus = "NEEDS-ACTION" | "IN-PROCESS" | "COMPLETED" | "CANCELLED";

export interface Todo {
  uid: string;
  dtstamp: string | null; // RFC 修订时间；完成/放弃/恢复时刷新，归档排序回退键
  completed: string | null; // COMPLETED 时间（UTC ISO）；CANCELLED 时为 null
  summary: string;
  description: string;
  status: TodoStatus;
  priority: number | null;
  categories: string[];
  important: boolean;
  urgent: boolean;
  quadrant: Quadrant;
  has_time: TimeStage;
  overdue: boolean;
  dtstart: string | null;
  due: string | null;
  duration_minutes: number | null;
  all_day: boolean;
  parent_uid: string | null;
  progress: number | null;
  children_total: number; // 非 CANCELLED 子任务数（SPEC-M2 §1：放弃不计入分母）
  children_done: number;
  children_cancelled: number;
  created: string | null; // UTC ISO，用于视图排序
  children: Todo[];
}

export interface CalendarItem {
  type: "event" | "block" | "due";
  uid: string;
  summary: string;
  categories: string[];
  location: string;
  start_date: string;
  end_date: string;
  start_time: string | null;
  end_time: string | null;
  all_day: boolean;
  days_in_month: string[];
}

/** GET /api/events/{uid}：单条事件详情（编辑表单数据源；dtend 为 RFC 排他语义） */
export interface EventDetail {
  uid: string;
  dtstamp: string | null;
  summary: string;
  description: string;
  location: string;
  status: string;
  categories: string[];
  dtstart: string | null;
  dtend: string | null;
  all_day: boolean;
  alarms: { trigger: string; action: string; description: string }[];
}

export interface Memo {
  id: string;
  title: string;
  date: string | null;
  tags: string[];
  related: string[];
  created: string | null;
  excerpt: string;
  /** 已保存正文的字数（读时派生；编辑未保存时不刷新） */
  words: number;
  filename: string;
  content?: string; // 仅详情/写响应返回
}

/** 图片上传响应（POST /api/memos/assets 的 data） */
export interface AssetUpload {
  name: string;
  path: string; // 形如 assets/20261030-…png
  size: number;
  content_type: string;
}

// ---------------------------------------------------------------- 笔记（#4/#5，ADR-0001/0002）

/** 文件夹即真实子目录：path 为相对 notes/ 的斜杠路径，name 为末段名 */
export interface NoteFolder {
  path: string;
  name: string;
}

export interface Note {
  id: string;
  title: string;
  date: string | null;
  tags: string[];
  related: string[];
  created: string | null;
  excerpt: string;
  /** 已保存正文的字数（读时派生；编辑未保存时不刷新） */
  words: number;
  filename: string;
  /** 所属文件夹相对路径；根层散放为空串（不写进 md，仅由物理路径表达） */
  folder: string;
  content?: string; // 仅详情/写响应返回
}

/** GET /api/notes 的扁平响应（前端按 folder 字段组树） */
export interface NotesResp {
  count: number;
  folders: NoteFolder[];
  items: Note[];
}

// ---------------------------------------------------------------- 全局检索（B1，零索引）

export type SearchScope = "all" | "todos" | "memos" | "notes";
export type SearchHitType = "todo" | "memo" | "note";

/** GET /api/search 的单条命中：摘要级字段，不含正文 */
export interface SearchHit {
  type: SearchHitType;
  /** todo=uid；memo/note=文档 id */
  id: string;
  title: string;
  /** 首个命中点 ±40 字片段 */
  snippet: string;
  /** 待办取 DUE/DTSTART/CREATED 日期；文档取文件名日期 */
  date: string;
  /** 仅笔记有：所属文件夹相对路径（根层为空串） */
  folder?: string;
  /** 仅待办有：VTODO STATUS（检索含归档项） */
  status?: string;
  /** 命中字段名：summary/description/categories/title/content/tags */
  matched_fields: string[];
}

export interface SearchResp {
  count: number;
  items: SearchHit[];
}

/** POST /api/notes：folder 可选，须指向已存在文件夹（默认根层） */
export interface NoteCreate {
  title: string;
  content?: string;
  tags?: string[];
  related?: string[];
  folder?: string;
}

/** PUT /api/notes/{id}：folder 显式传入才触发移动（不传留在原目录） */
export interface NoteUpdate {
  title: string;
  content?: string;
  tags?: string[];
  related?: string[];
  folder?: string;
}

export interface TimelineResp {
  exists: boolean;
  message?: string;
  frontmatter?: Record<string, unknown>;
  body?: string;
}

// ---------------------------------------------------------------- 写请求 payload

/** POST /api/todos（时间为 ISO 字符串；naive 由后端按 Asia/Shanghai 解释） */
export interface TodoCreate {
  summary: string;
  description?: string;
  important?: boolean;
  urgent?: boolean;
  due?: string | null;
  dtstart?: string | null;
  duration_minutes?: number | null;
  all_day?: boolean;
  categories?: string[] | null;
  parent_uid?: string | null;
}

/** PATCH /api/todos/{uid}：没传的字段不动；显式 null = 清除；不接受 status */
export type TodoPatch = Partial<TodoCreate>;

/** POST /api/events（dtend 恒为 RFC 排他语义：全天结束日 = 用户选择日 +1 天） */
export interface EventCreate {
  summary: string;
  dtstart: string;
  dtend?: string | null;
  duration_minutes?: number | null;
  location?: string | null;
  description?: string | null;
  categories?: string[] | null;
  all_day?: boolean;
}

export type EventPatch = Partial<Omit<EventCreate, "dtstart">> & { dtstart?: string | null };

/** POST /api/memos（id/文件名服务端生成，SPEC-M2 §2.3） */
export interface MemoCreate {
  title: string;
  content?: string;
  tags?: string[];
  related?: string[];
}

/** PUT /api/memos/{id}：全文更新（tags/related 未传即重置为空） */
export interface MemoUpdate {
  title: string;
  content?: string;
  tags?: string[];
  related?: string[];
}
