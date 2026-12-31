# frontend/CLAUDE.md — 前端工作守则

> 全局守则见仓库根 `CLAUDE.md`；数据契约见 `.claude/rules/data-contract.md`。
> 本文件只管 frontend/ 工程内的技术栈决策与界面基准。

## 技术栈（已拍板，不要更换）

- Vue 3（Composition API + `<script setup>`）+ TypeScript + Vite + Tailwind CSS
- 状态管理：Pinia
- PWA：`vite-plugin-pwa`
- 拖拽：VueDraggable
- M1 前端可先用 `prototype/index.html` 的静态版对照

## 测试约定（A 步起）

- **栈**：vitest@^3.2 + happy-dom + @vue/test-utils。Vite 固定 5.4 **不升级**
  （vitest 4 需要 Vite 6+，禁用）。
- **放置**：测试与源码同目录 `*.test.ts`（如 `lib/folders.test.ts`、
  `composables/useAutoSave.test.ts`）；测试名与注释用**中文**。
- **命令**：`npm test`（= `vitest run`），已接进 `scripts/accept-notes.sh` 前端段
  （与 vue-tsc/build 并列，任一失败即脚本失败）。
- **纯函数优先**：lib/ 下的解析、组树、URL 改写、文件名清洗用表驱动用例；
  有生命周期的 composable 用 @vue/test-utils 挂最小宿主 + `vi.useFakeTimers()`。
- 不开启 vitest globals，测试文件显式 `import { describe, it, expect, vi } from "vitest"`。

## 文档编辑会话（DocSession）

- 备忘/笔记共用 `composables/useDocSession.ts`：视图 setup 一行
  `const s = useDocSession(MEMOS)`（或 `NOTES`），模板绑 `s.*`。会话内收草稿、
  脏基线、自动保存、保存/离开/路由守卫、两段式删除、导出、图片上传；
  列表渲染、快速记录/新建弹层、viewMode、文件夹树选择留在视图。
- 模块差异只写在 `lib/modules.ts` 的描述符
  `{ resource, imageBase, fallbackName, folders }`；组件/store/session 禁止再写死
  资产基址或导出兜底名（历史上备忘/笔记两处缺省相反）。
- 公共 store 动作（load/open/close/create/update/remove + uploadAsset）由
  `stores/docStore.ts` 的 `createDocStore(descriptor)` 生成；笔记的文件夹三操作 +
  folderTree 是工厂外扩展（ADR-0002）。
- **folder 延迟提交**：自动保存（tick）不带 folder；显式保存/离开/路由离开才 PUT
  folder（服务端此时才移动文件并按深度改写资产链接）。
- `useAutoSave` 是会话内部实现，视图不再直接 import；单飞语义（后端 tmp 文件名
  确定性）必须保留。
- **Ctrl/Cmd+S = 保存当前文档**（与「保存」按钮同一入口，拦截浏览器「另存网页」；
  无打开文档时不拦截）。工具栏「链接」插入标准 Markdown `[文字](URL)`
  （无协议自动补 `https://`）；图片插入独占一行、上下不额外补空行。
- **嵌套（二级）列表**：Tab/Shift+Tab 缩进/反缩进（`mdedit.indentList`，步长对齐父项
  内容列：无序 2 空格/有序 3 空格；仅列表行拦截，其余保持 Tab 焦点导航）；空子项回车
  退一级、空一级项回车退出列表；工具栏列表按钮缩进感知（摘除连缩进、有序编号按层计数）。
  渲染侧 markdown-it 原生支持，`.md-body` 与 `EXPORT_CSS` 已有嵌套样式，勿重复造。

## 全局检索（Search）

- 入口：侧栏「检索」+ `Ctrl+K`（`App.vue` 最小全局 keydown；面板 Esc 关闭复用
  `BaseModal.vue` 的监听）。
- 组成：`components/SearchPanel.vue`（弹层、scope 切换、分组结果与高亮）、
  `composables/useSearch.ts`（250 ms 防抖 + 请求序号丢弃过期响应，**无 store、无缓存**，
  面板关闭即卸载）、`lib/search.ts`（纯展示逻辑：高亮切片、分组顺序、字段文案）。
- 后端 `GET /api/search` 是 **B1 按需全量扫描（ADR-0003）**：不建索引、不缓存、不落盘，
  结果必须与磁盘实时一致。**禁止**为检索引入客户端或服务端索引/搜索库。
- 结果为摘要级（snippet），点击跳转：待办 `?focus=<uid>`，备忘/笔记 `?open=<id>`；
  跳转前由视图侧落盘未保存内容（`useDocSession` 负责）。
- 匹配语义：大小写不敏感子串（`page`/`cache` 均命中 `pagecache`）；待办检索含
  已完成/已放弃状态（检索 ≠ 列表视图）。
- 静态原型 `prototype/index.html` 早于本功能，未包含检索面板；视觉基准以
  `SearchPanel.vue` + `app.css` 的 `.search-*` 为准。

## 界面基准（见 prototype/index.html）

- 左侧导航：检索（Ctrl+K 弹层，非视图）/ 四象限 / 待办 / 日历 / 时间线 / 备忘 / 笔记（#5 起六视图；📓笔记紧邻 📝备忘，不走 QuickAdd）。
- 侧栏可收起为 56px 图标窄栏（品牌行右侧箭头，键 `workbench.sidebarCollapsed`，状态在 `stores/ui.ts`）：收起时隐藏主题三态控件、图标保留 `title` 与可访问名称，宽度 180ms 过渡。
- 详情顶部可收起（备忘/笔记编辑/预览）：操作行返回按钮右侧箭头（`.chrome-toggle`，chevron-up/down）收起 **App 顶栏+标题框+元信息行**，操作行（保存/删除/导出/提示）与 Markdown 工具栏常驻。状态在 `stores/ui.ts` 的 `detailChromeCollapsed`：**仅会话态，不读不写 localStorage**（刷新恢复展开，与侧栏持久化相区分）；顶栏显隐由 `App.vue` 派生门控（详情打开且收起才隐藏），视图无需生命周期重置。即时显隐不做高度动画；正文长高后 MarkdownEditor 既有 ResizeObserver 自动重算光标留白与分屏同步（编辑器零改动）。
- 备忘与笔记共用 `components/MarkdownEditor.vue`（三模式：纯编辑/分屏/纯预览，模式仅组件本地态）；资产 URL 改写基址按模块参数化（`/api/memos/assets`、`/api/notes/assets`）。
- 备忘/笔记列表卡片与详情次信息行显示字数（`1,234 字`）：后端 `words` 读时派生（汉字逐字 + 英文/数字按词，URL/标点/Markdown 符号不计），前端仅用 `lib/format.ts` 的 `wordCountText()` 格式化；详情显示已保存版本，保存/自动保存后随 PUT 响应刷新。详情次信息行左半为文件夹/标签控件，右半为日期·字数·文件名·文件夹徽标，两半等分，≤900px 上下堆叠。
- Markdown 渲染内核统一在 `lib/markdown.ts`（预览与 HTML 导出共用，改渲染规则只改这一处）；笔记/备忘详情可「导出 HTML」为单文件、图片 base64 内嵌（`lib/exportHtml.ts`）。导出页样式是 `app.css` 中 `.md-body` 的副本（导出页独立打开无法继承全局样式），改 `.md-body` 视觉时须同步 `exportHtml.ts` 顶部 `EXPORT_CSS`。
- 四象限 2×2：红=重要紧急、蓝=重要不紧急、橙=紧急不重要、灰=都不；卡片显示标签、截止/时间块、未排期标记、子任务进度。
- 待办视图分"未排期·最近要做"与"已排期·近期"（未排期分组在界面上只能叫"未排期"，禁止使用"收件箱/inbox"字样）；复杂事项可展开子任务 + 进度条。
- 日历月视图：执行块=▸色块、跨多天=▣横跨、截止=⚑小旗、普通事件=●。
- 时间线：顶部范围切换（月/季/半年/年/自定义）+ "✨LLM 生成/重新生成"徽标；正文按主线/决策组织。
- "＋快速记录"框**仅出现在四象限、待办、备忘**三视图（待办/四象限记事，备忘记笔记）；时间线、日历无此框；
  备忘详情（编辑/预览）里隐藏，只在备忘列表出现。
- 双主题：浅色「档案纸」/ 深色「磁青」（靛蓝染纸 + 矿物颜料提亮，结构同构）。`<html data-theme>`
  只翻转 `app.css` 的 `:root` token；三态切换（系统/浅色/深色）在侧栏品牌区 `.brand .theme-switch`，状态在
  `stores/ui.ts`（键 `workbench.theme`，`index.html` 内联脚本防首帧闪变，`color-scheme` 带原生控件）。
  新颜色一律进 token（含 `--on-accent`/`--mask`/`--shadow`/`--selection` 等实心面与覆盖层），
  组件内禁止写死色值；`exportHtml.ts` 的 `EXPORT_CSS` 是双主题副本（跟随读者系统、打印强制浅色），
  改 `.md-body` 视觉时同步。
