"""全局检索（B1：按需全量扫描，grep 式零索引）。

设计要点（见 docs 检索方案对比）：
- 每次查询现读现扫 `data/` 下开放文件，不建索引、不缓存、不写盘，
  天然与磁盘实时一致——外部编辑（Obsidian/记事本）立即可搜；
- 待办复用 `ics_store.read_calendar`（含 COMPLETED/CANCELLED 归档项：
  检索 ≠ 列表视图，默认搜全部状态）；备忘/笔记复用 `md_store.iter_documents`；
- 匹配语义：大小写不敏感子串（grep 式），中英文同规则，`page`/`cache`
  都能命中 `pagecache`；
- 命中返回首个匹配点 ±40 字片段；排序：标题命中优先 → 命中次数 → 日期倒序。

本模块只读文件、返回派生视图，不修改任何业务数据。
"""

from __future__ import annotations

import re
from pathlib import Path

from app.core.errors import ValidationFailed
from app.datastore import ics_store, md_store
from app.datastore.md_store import MEMOS, NOTES

SCOPES = ("all", "todos", "memos", "notes")
DEFAULT_LIMIT = 50
MAX_LIMIT = 200
SNIPPET_RADIUS = 40
# 片段内换行/连续空白折叠为单个空格，保证单行展示
_WS_RE = re.compile(r"\s+")


def _normalize_query(q: str) -> str:
    """去首尾空白并小写；空查询 → 422 中文契约。"""
    needle = (q or "").strip().lower()
    if not needle:
        raise ValidationFailed("搜索关键词不能为空")
    return needle


def _count(text: str, needle: str) -> int:
    """大小写不敏感子串出现次数。"""
    return text.lower().count(needle) if text else 0


def _snippet(text: str, needle: str) -> str:
    """截取首个命中点前后各 SNIPPET_RADIUS 字；首尾截断时加省略号。"""
    if not text:
        return ""
    idx = text.lower().find(needle)
    if idx < 0:
        return ""
    start = max(0, idx - SNIPPET_RADIUS)
    end = min(len(text), idx + len(needle) + SNIPPET_RADIUS)
    body = _WS_RE.sub(" ", text[start:end]).strip()
    return f"{'…' if start > 0 else ''}{body}{'…' if end < len(text) else ''}"


def _todo_date(todo: dict) -> str:
    """待办展示/排序日期：DUE → DTSTART → CREATED，取日期部分。"""
    raw = todo.get("due") or todo.get("dtstart") or todo.get("created") or ""
    return str(raw)[:10]


def _first_hit_text(fields: list[dict], priority: tuple[str, ...], needle: str) -> str:
    """按展示优先级取第一个命中字段的原文（用于生成片段）。"""
    for name in priority:
        for field in fields:
            if field["name"] == name and _count(field["text"], needle):
                return field["text"]
    return ""


def _search_todos(base_dir: Path, needle: str) -> list[dict]:
    """扫全部 VTODO（不限状态）：匹配 summary / description / categories。"""
    calendar = ics_store.read_calendar(base_dir)
    hits: list[dict] = []
    for todo in calendar["todos"]:
        fields: list[dict] = [
            {"name": "summary", "text": str(todo.get("summary") or "")},
            {"name": "description", "text": str(todo.get("description") or "")},
            {
                "name": "categories",
                "text": " · ".join(str(c) for c in (todo.get("categories") or [])),
            },
        ]
        matched = [f for f in fields if _count(f["text"], needle)]
        if not matched:
            continue
        # 片段优先取描述（标题已单独展示），其次标题/分类
        source = _first_hit_text(fields, ("description", "summary", "categories"), needle)
        hits.append(
            {
                "type": "todo",
                "id": todo["uid"],
                "title": str(todo.get("summary") or "（无标题待办）"),
                "snippet": _snippet(source, needle),
                "date": _todo_date(todo),
                "status": todo.get("status"),
                "matched_fields": [f["name"] for f in matched],
                "_title_hit": any(f["name"] == "summary" for f in matched),
                "_hits": sum(_count(f["text"], needle) for f in matched),
            }
        )
    return hits


def _search_docs(
    base_dir: Path, collection, doc_type: str, needle: str
) -> list[dict]:
    """扫一个 Markdown 集合（memos/notes）：匹配 title / content / tags。"""
    hits: list[dict] = []
    for doc in md_store.iter_documents(base_dir, collection):
        fields = [
            {"name": "title", "text": doc["title"]},
            {"name": "content", "text": doc.get("content") or ""},
            {"name": "tags", "text": " · ".join(doc["tags"])},
        ]
        matched = [f for f in fields if _count(f["text"], needle)]
        if not matched:
            continue
        # 片段优先取正文（标题已单独展示），其次标题/标签
        source = _first_hit_text(fields, ("content", "title", "tags"), needle)
        hit = {
            "type": doc_type,
            "id": doc["id"],
            "title": doc["title"],
            "snippet": _snippet(source, needle),
            "date": doc.get("date") or "",
            "matched_fields": [f["name"] for f in matched],
            "_title_hit": any(f["name"] == "title" for f in matched),
            "_hits": sum(_count(f["text"], needle) for f in matched),
        }
        if doc_type == "note":
            hit["folder"] = doc.get("folder") or ""
        hits.append(hit)
    return hits


def search(
    base_dir: Path,
    q: str,
    scope: str = "all",
    limit: int = DEFAULT_LIMIT,
) -> list[dict]:
    """按需全量扫描并返回命中列表（不含内部排序键）。

    - scope：all | todos | memos | notes；非法值 → 422；
    - limit：最多返回条数（1..200，越界收敛，不报错）；
    - 排序：标题命中优先 → 命中次数倒序 → 日期倒序。
    """
    if scope not in SCOPES:
        raise ValidationFailed(f"检索范围非法：{scope}（可选 all/todos/memos/notes）")
    needle = _normalize_query(q)
    limit = max(1, min(int(limit), MAX_LIMIT))

    items: list[dict] = []
    if scope in ("all", "todos"):
        items.extend(_search_todos(base_dir, needle))
    if scope in ("all", "memos"):
        items.extend(_search_docs(base_dir, MEMOS, "memo", needle))
    if scope in ("all", "notes"):
        items.extend(_search_docs(base_dir, NOTES, "note", needle))

    # 稳定排序三次（Python sort 稳定）：日期倒序 → 命中次数倒序 → 标题命中优先
    items.sort(key=lambda h: h["date"], reverse=True)
    items.sort(key=lambda h: h["_hits"], reverse=True)
    items.sort(key=lambda h: not h["_title_hit"])

    for item in items:
        item.pop("_title_hit", None)
        item.pop("_hits", None)
    return items[:limit]