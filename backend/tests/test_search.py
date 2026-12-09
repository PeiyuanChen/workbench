"""全局检索 API 测试（B1：按需全量扫描，零索引）。

覆盖：大小写不敏感、中文子串、page/cache 均命中 pagecache、scope 过滤、
snippet 与命中字段、标题命中优先排序、归档待办可搜、坏文件跳过、空 q 422。
"""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient


def _get(client: TestClient, q: str | None = None, **params):
    """统一带 user；q 为 None 时不传（用于缺参用例）。"""
    query = {"user": "tester", **params}
    if q is not None:
        query["q"] = q
    return client.get("/api/search", params=query)


def _write_note(
    base: Path,
    filename: str,
    *,
    note_id: str,
    title: str,
    body: str,
    created: str = "2026-12-01",
) -> None:
    """在沙箱 notes/ 根层写一篇合法笔记（固定四键 frontmatter）。"""
    path = base / "notes" / filename
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        "---\n"
        f"id: {note_id}\n"
        f"created: {created}\n"
        "tags: []\n"
        "related: []\n"
        "---\n\n"
        f"# {title}\n\n{body}\n",
        encoding="utf-8",
    )


def test_search_case_insensitive(client: TestClient) -> None:
    lower = _get(client, "kubernetes").json()
    upper = _get(client, "KUBERNETES").json()
    assert lower["count"] >= 1
    assert {i["id"] for i in lower["items"]} == {i["id"] for i in upper["items"]}


def test_search_chinese_substring(client: TestClient) -> None:
    """中文子串匹配（无分词）：架构 同时命中待办与备忘。"""
    body = _get(client, "架构").json()
    types = {i["type"] for i in body["items"]}
    assert {"todo", "memo"} <= types
    assert all(i["snippet"] for i in body["items"])


def test_page_and_cache_both_hit_pagecache(client: TestClient, tester_dir: Path) -> None:
    """任意子串语义：page / cache / PageCache 都命中同一篇。"""
    _write_note(
        tester_dir,
        "2026-12-01-pagecache.md",
        note_id="20261201-note-pagecache",
        title="PageCache 笔记",
        body="数据先写入 PageCache，再批量刷到硬盘。",
    )
    for q in ("page", "cache", "PAGECACHE"):
        body = _get(client, q).json()
        ids = {i["id"] for i in body["items"]}
        assert "20261201-note-pagecache" in ids, f"{q} 应命中 pagecache 笔记"
        hit = next(i for i in body["items"] if i["id"] == "20261201-note-pagecache")
        assert hit["type"] == "note"
        assert hit["snippet"]


def test_search_scope_filter(client: TestClient) -> None:
    for scope, expected in (
        ("todos", "todo"),
        ("memos", "memo"),
        ("notes", "note"),
    ):
        body = _get(client, "架构", scope=scope).json()
        assert all(i["type"] == expected for i in body["items"]), scope
    # scope=all 至少覆盖待办与备忘两类
    assert len({i["type"] for i in _get(client, "架构", scope="all").json()["items"]}) >= 2
    assert _get(client, "架构", scope="bogus").status_code == 422


def test_search_snippet_fields_and_date(client: TestClient) -> None:
    body = _get(client, "开放格式").json()
    hit = next(i for i in body["items"] if i["type"] == "memo")
    assert "开放格式" in hit["snippet"]
    assert "content" in hit["matched_fields"]
    assert hit["date"] == "2026-09-03"
    assert "_title_hit" not in hit and "_hits" not in hit


def test_search_title_hit_ranks_first(client: TestClient, tester_dir: Path) -> None:
    """标题命中优先于正文命中，日期更晚也不能反超。"""
    _write_note(
        tester_dir,
        "2026-12-02-zzunique-body.md",
        note_id="20261202-note-zzunique-body",
        title="正文命中",
        body="这里出现 zzunique 关键字。",
        created="2026-12-02",
    )
    _write_note(
        tester_dir,
        "2020-01-01-zzunique-title.md",
        note_id="20200101-note-zzunique-title",
        title="zzunique 标题",
        body="正文没有关键词。",
        created="2020-01-01",
    )
    items = _get(client, "zzunique").json()["items"]
    assert [i["id"] for i in items[:2]] == [
        "20200101-note-zzunique-title",
        "20261202-note-zzunique-body",
    ]


def test_search_includes_archived_todos(client: TestClient) -> None:
    """检索 ≠ 列表视图：默认搜全部状态，已完成子任务也能命中。"""
    items = _get(client, "撰写复盘 PPT").json()["items"]
    hit = next(i for i in items if i["type"] == "todo")
    assert hit["id"] == "20260904-task-q3-review-child2@workbench.local"
    assert hit["status"] == "COMPLETED"


def test_search_reflects_external_edits(client: TestClient, tester_dir: Path) -> None:
    """B1 的核心保证：不缓存、不建索引，外部改文件后下一次查询立即可见。"""
    filename = "2026-12-03-freshness.md"
    path = tester_dir / "notes" / filename
    _write_note(
        tester_dir,
        filename,
        note_id="20261203-note-freshness",
        title="外部编辑验证",
        body="初始内容没有关键词。",
    )
    assert _get(client, "fresh-token").json()["count"] == 0

    # 模拟 Obsidian/记事本直接改文件（绕过 API）
    path.write_text(
        path.read_text(encoding="utf-8").replace("初始内容没有关键词。", "追加 fresh-token 内容。"),
        encoding="utf-8",
    )
    edited = _get(client, "fresh-token").json()
    assert edited["count"] == 1
    assert edited["items"][0]["id"] == "20261203-note-freshness"

    # 外部删除后同样立即消失
    path.unlink()
    assert _get(client, "fresh-token").json()["count"] == 0


def test_search_bad_markdown_skipped(client: TestClient, tester_dir: Path) -> None:
    """坏文件（非法 UTF-8）跳过，不影响其它命中，也不返回 500。"""
    bad = tester_dir / "notes" / "bad.md"
    bad.write_bytes(b"\xff\xfe\x00broken")
    res = _get(client, "架构")
    assert res.status_code == 200
    assert res.json()["count"] >= 1


@pytest.mark.parametrize("q", ["", "   "])
def test_search_blank_q_422(client: TestClient, q: str) -> None:
    res = _get(client, q)
    assert res.status_code == 422
    assert "搜索关键词" in res.json()["detail"]


def test_search_missing_q_422(client: TestClient) -> None:
    res = _get(client)
    assert res.status_code == 422


def test_search_limit_and_bad_limit(client: TestClient) -> None:
    full = _get(client, "架构").json()
    assert full["count"] > 1
    limited = _get(client, "架构", limit=1).json()
    assert limited["count"] == 1 and len(limited["items"]) == 1
    assert _get(client, "架构", limit=0).status_code == 422
    assert _get(client, "架构", limit=201).status_code == 422