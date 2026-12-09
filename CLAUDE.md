# CLAUDE.md — 个人工作台（Local-First Workbench）

> 本文件是 Claude Code 在本仓库的最高工作守则。动手前务必通读。
> 完整背景见同目录 `概要设计-v1.md`、`技术方案-v1.md`、`data-samples/`、`prototype/index.html`。

## 项目是什么

一个**本地优先（local-first）的单用户个人工作台**，包含五个视图：
**四象限（艾森豪威尔优先级）、待办、日历、时间线、备忘**。
Web 先行（PWA），未来 iOS/Android 复用同一后端。

## 🚨 第一性原则：数据主权（不可违背）

1. **所有业务数据只能是开放纯文本格式**：
   - 待办 + 日历事件 → **iCalendar `.ics`**（RFC 5545，CalDAV 可同步）。
   - 备忘 + 时间线 → **Markdown**（带 YAML frontmatter）。
2. **禁止引入任何数据库**（不得用 SQLite/Postgres/MySQL 等）存储业务数据。
   后端只读写 `data/` 目录下的 `.ics`/`.md` 文件，**不持有私有数据模型**。
3. 数据必须在**没有本应用**时也能被通用工具打开（记事本、Obsidian、Google/Apple 日历、任意 CalDAV 客户端）。
4. **视图 ≠ 数据**：四象限、时间线是从基础数据现场计算/生成的视图，不是独立存储结构。
5. 数据文件格式（字段、目录结构）如需变更，必须先停下来问用户，不得自行更改。

## 技术栈（已拍板，不要更换）

- **后端**：Python 3.11+ / FastAPI / Type hints。iCalendar 读写用 `icalendar` 库；Markdown frontmatter 用 `python-frontmatter`。
- **CalDAV 服务器**：Radicale（第三方，**M3 才接入**；M2 直读直写文件，见 SPEC-M2 决策 #7）。
- **前端**：Vue 3 + TypeScript + Vite（决策细节见 `frontend/CLAUDE.md`）。
- **不做**：用户注册/登录/权限/多租户（单用户）。微服务、消息队列等一律不要。

## 依赖纪律（后端单向依赖）

`api → service → datastore → 文件系统`，`core` 被各层引用。
下层不得 import 上层。所有文件访问必须经过 `core.data_root()`，**代码中禁止写死数据路径**。

## 数据契约

字段级契约（VTODO / VEVENT / Markdown / 时区）已移至 `.claude/rules/data-contract.md`（编辑 `backend/**` 时自动加载）；样例与校验器见 `data-samples/`。契约变更必须先问用户（见第一性原则第 5 条）。

## API（M2 可写，M3 加生成；M1 只读 GET 已完成）

M2 写：`POST/PATCH/DELETE /api/todos`（含 parent、DUE、DTSTART+DURATION、象限标签）、`POST/PATCH/DELETE /api/events`、`PUT/POST /api/memos`（备忘；物理目录 `memos/`、id 前缀 `memo-`、资产端点 `/api/memos/assets`）、`/api/notes`（T3 起为「笔记」模块：真实文件夹 CRUD + 笔记 CRUD + `/api/notes/assets`，ADR-0001/0002）。
> 迁移状态（#2/T1、#3/T2 均已完成）：全链路已切到 memos；真实数据已由 `scripts/migrate-notes-to-memos.py` 一次性迁到 `memos/`（仓外 zip 备份、冷备份不重写、失败自动回滚）。该脚本带防重复执行预检，勿对已迁移目录再跑。
> 目录布局（2026-12-09）：已由 `scripts/migrate-data-root.py` 把 `data/users/me/` 平移到数据根 `data/`；数据根直接包含 `calendar.ics`、`memos/`、`notes/`、`timeline/`、`.backup/`，不再有 `users/me` 两级。`WORKBENCH_DATA` 指数据根本身（如 `E:/jack`），默认 `<仓库>/data`。
M3：`POST /api/timeline/generate?range=2026-03`（LLM 基于该范围待办+事件+备忘，用固定模板 prompt 生成，**落盘为 timeline md**，可重新生成、可手改）。

## 界面基准

五视图布局/交互基准已移至 `frontend/CLAUDE.md`（静态原型见 `prototype/index.html`）。

## 开发方式 / 质量要求

- **小步快跑**：一次做一个 package 或一个接口，跑通测试再下一步；不要一次性写完全部。
- 每个里程碑开工前先给实现计划（Plan），经确认再写。
- **测试**：pytest 覆盖 datastore（.ics/.md 读写往返不丢字段）与 service（象限归位、进度、时间线聚合）。
  关键校验：写出的 .ics 必须能被 `icalendar` 库重新解析（参考 data-samples/validate.py），Markdown frontmatter 往返一致。
- 时间线 LLM 生成在 M3，接口先留位但 M1/M2 不接外部模型。
- 代码注释与文档用**中文**（用户偏好）。
- Windows 环境；shell 是 git-bash（POSIX），但给原生 Windows 程序传路径用 `C:/...` 正斜杠。

## 验收纪律（不可跳过）

1. **"测试通过" ≠ 任务完成**。每个里程碑/功能的完成定义 = 功能正确（pytest 绿）**且**交付验收通过：真实数据走通默认使用路径（`data/`）。
2. **样例数据只放 `data-samples/`**，验收脚本播种到临时沙箱数据根 `data/`；禁止用样例数据宣告验收。
3. **完成声明必须附证据**：验收命令、实际输出（count/关键字段），而非"已验证"。
4. **每个里程碑在 CLAUDE.md 里写明一条可执行的验收命令**（curl/脚本 + 断言 + 期望输出）。

## 里程碑

- **M1**：FastAPI 读 `data/` 开放文件 → 返回只读 JSON；前端渲染五视图（可先对照静态原型用真实数据）。验收：能看到自己真实数据。
  - 验收命令（后端启动后执行）：
    ```bash
    curl -s "http://127.0.0.1:8000/api/todos" | python -c "
    import sys, json
    d = json.load(sys.stdin)
    assert d['count'] >= 3, f'待办数不足: {d[\"count\"]}'
    summaries = [t['summary'] for t in d['items']]
    assert any('Agent' in s for s in summaries), f'缺少真实待办: {summaries}'
    print(f'[M1 OK] count={d[\"count\"]}, 含子任务={sum(t[\"children_total\"] for t in d[\"items\"])}')
    "
    ```
    期望：退出码 0，输出 `[M1 OK] count=…, 含子任务=…`（count≥3 且含真实待办；数字随真实数据演进）。退出码非 0 即验收失败。
- **M2**：待办/事件/备忘可增删改（直读直写 .ics/.md，含原子写、备份、回读闸门，规格见 `SPEC-M2.md`）；父子任务、三阶段时间可写。Radicale 不在 M2。
  - 验收命令（后端启动后，git-bash 仓库根执行）：
    ```bash
    bash scripts/accept-m2.sh
    ```
    期望：全脚本退出码 0，末行输出 `[M2 验收通过]`。覆盖 SPEC-M2 §5 全部 7 步（新建→complete→
    scope=archived 归档区→数据主权闸门 validate.py→旧数据无损→备份滚动→备忘链→事件全天排他）
    + 自动清理验收临时数据。
    ⚠ 勿破坏脚本内两个 Windows 编码对策（实测踩坑）：`export PYTHONUTF8=1`（python 管道默认
    gbk 会把 UTF-8 响应解码成 mojibake）；中文 payload 一律 heredoc→stdin（`curl -d @-`，原生
    Windows curl 会按 GBK 转码命令行参数）。
- **M3**：时间线 LLM 生成 + 旧数据（TickTick 等）AI 迁入脚本；Radicale/CalDAV 接入、拖拽排期等 M2 未尽完善项。
- **M4**：自托管 + PWA 手机端 + 可选日历双向同步。

## 笔记模块验收（T1–T5，issues #1–#6）

- 验收命令（git-bash 仓库根；后端无需预启动，脚本自起沙箱 uvicorn:8767，结束自动清理）：
  ```bash
  bash scripts/accept-notes.sh
  ```
  期望：退出码 0，末行输出 `[笔记模块验收通过]`。覆盖笔记 API 全链（CRUD、真实文件夹
  新建/重命名/守卫、跨文件夹移动、图片资产与移动后链接按深度改写）、数据主权闸门
  （validate.py + 纯文本 .md 固定四键 frontmatter）、T2 迁移 CLI 沙箱复演（notes→memos、
  冷备份不动、仓库外 zip、防重复执行预检拒绝）、pytest 全绿与前端 vitest/vue-tsc/build。
  浏览器人工走查清单（五视图导航、备忘零回退、笔记三模式、文件夹与窄屏）见
  `docs/acceptance/notes-browser-walkthrough.md`，人工项由用户自查并记录。

## 全局检索验收（B1：按需全量扫描，零索引）

- 实现：`GET /api/search?q=&scope=all|todos|memos|notes&limit=50`；
  每次请求现读 `data/` 下 `.ics`/`.md`，不建索引、不缓存、不引入数据库；
  大小写不敏感子串匹配，默认搜全部状态（含已完成/已放弃待办）。
- 入口：侧栏「检索」+ `Ctrl+K`（全局面板），结果分 待办/备忘/笔记，点击跳转并打开详情。
- 验收命令（后端启动后，git-bash 仓库根；Windows 编码对策同 M2）：
  ```bash
  export PYTHONUTF8=1
  curl -s "http://127.0.0.1:8000/api/search?q=pagecache" | python -c "
  import sys, json
  d = json.load(sys.stdin)
  assert d['count'] >= 1, f'pagecache 应命中真实笔记: {d}'
  assert d['items'][0]['type'] == 'note'
  print(f'[检索 OK] count={d[\"count\"]}, 首条={d[\"items\"][0][\"title\"]}')
  "
  ```
  期望：退出码 0，输出 `[检索 OK] count=…, 首条=…`（2026-12-08 真实数据实测 count=1）。
- 语义复核：`q=架构` 同时命中待办与文档；`q=page` 与 `q=cache` 命中同一篇 `pagecache`
  （子串而非分词）。自动化：`backend/tests/test_search.py` + `frontend/src/lib/search.test.ts`。

## 多用户扩展预留（现在单用户，但别埋雷）

- 不写登录/权限；当前固定单用户，所有数据路径走无参 `core.data_root()`，默认落到 `<仓库>/data/`，可用 `WORKBENCH_DATA` 指向任意数据根（如 `E:/jack`）。
- 将来加"每人私有工作台"只需：加认证 + 给 `data_root` 加身份参数 + 查询过滤；业务逻辑不变。**协作式多用户不做、不预埋。**

## Agent skills

### Issue tracker

Issue 与 spec 追踪在 GitHub Issues，统一用 `gh` CLI 操作。见 `docs/agents/issue-tracker.md`。

### Triage labels

使用五个默认 triage 标签：`needs-triage`、`needs-info`、`ready-for-agent`、`ready-for-human`、`wontfix`。见 `docs/agents/triage-labels.md`。

### Domain docs

单一上下文（single-context）：根目录 `GLOSSARY.md` + `docs/adr/`（已创建，由 /domain-modeling 按需增补）。见 `docs/agents/domain.md`。
