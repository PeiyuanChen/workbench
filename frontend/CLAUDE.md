# frontend/CLAUDE.md — 前端工作守则

> 全局守则见仓库根 `CLAUDE.md`；数据契约见 `.claude/rules/data-contract.md`。
> 本文件只管 frontend/ 工程内的技术栈决策与界面基准。

## 技术栈（已拍板，不要更换）

- Vue 3（Composition API + `<script setup>`）+ TypeScript + Vite + Tailwind CSS
- 状态管理：Pinia
- PWA：`vite-plugin-pwa`
- 拖拽：VueDraggable
- M1 前端可先用 `prototype/index.html` 的静态版对照

## 界面基准（见 prototype/index.html）

- 左侧导航：四象限 / 待办 / 日历 / 时间线 / 备忘 / 笔记（#5 起六视图；📓笔记紧邻 📝备忘，不走 QuickAdd）。
- 备忘与笔记共用 `components/MarkdownEditor.vue`（三模式：纯编辑/分屏/纯预览，模式仅组件本地态）；资产 URL 改写基址按模块参数化（`/api/memos/assets`、`/api/notes/assets`）。
- Markdown 渲染内核统一在 `lib/markdown.ts`（预览与 HTML 导出共用，改渲染规则只改这一处）；笔记/备忘详情可「导出 HTML」为单文件、图片 base64 内嵌（`lib/exportHtml.ts`）。导出页样式是 `app.css` 中 `.md-body` 的副本（导出页独立打开无法继承全局样式），改 `.md-body` 视觉时须同步 `exportHtml.ts` 顶部 `EXPORT_CSS`。
- 四象限 2×2：红=重要紧急、蓝=重要不紧急、橙=紧急不重要、灰=都不；卡片显示标签、截止/时间块、未排期标记、子任务进度。
- 待办视图分"未排期·最近要做"与"已排期·近期"（未排期分组在界面上只能叫"未排期"，禁止使用"收件箱/inbox"字样）；复杂事项可展开子任务 + 进度条。
- 日历月视图：执行块=▸色块、跨多天=▣横跨、截止=⚑小旗、普通事件=●。
- 时间线：顶部范围切换（月/季/半年/年/自定义）+ "✨LLM 生成/重新生成"徽标；正文按主线/决策组织。
- "＋快速记录"框**仅出现在四象限、待办、备忘**三视图（待办/四象限记事，备忘记笔记）；时间线、日历无此框；
  备忘详情（编辑/预览）里隐藏，只在备忘列表出现。
- 双主题：浅色「档案纸」/ 深色「磁青」（靛蓝染纸 + 矿物颜料提亮，结构同构）。`<html data-theme>`
  只翻转 `app.css` 的 `:root` token；三态切换（系统/浅色/深色）在侧栏 `.sidebar-foot`，状态在
  `stores/ui.ts`（键 `workbench.theme`，`index.html` 内联脚本防首帧闪变，`color-scheme` 带原生控件）。
  新颜色一律进 token（含 `--on-accent`/`--mask`/`--shadow`/`--selection` 等实心面与覆盖层），
  组件内禁止写死色值；`exportHtml.ts` 的 `EXPORT_CSS` 是双主题副本（跟随读者系统、打印强制浅色），
  改 `.md-body` 视觉时同步。
