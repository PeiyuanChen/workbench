"""全局检索路由（B1：按需全量扫描，零索引）。

- GET /api/search?q=&scope=all|todos|memos|notes&limit=50&user=
- 响应 {count, items}；q 空白 → 422 中文契约（main.py 统一 handler）；
- 每次请求现读 data/ 下 .ics/.md，不建索引，外部编辑立即可搜。
"""

from fastapi import APIRouter, Query

from app.core.config import data_root
from app.service import search_service

router = APIRouter(prefix="/api/search", tags=["search"])


@router.get("")
def search(
    q: str,
    scope: str = Query("all", pattern="^(all|todos|memos|notes)$"),
    limit: int = Query(search_service.DEFAULT_LIMIT, ge=1, le=search_service.MAX_LIMIT),
    user: str | None = None,
) -> dict:
    items = search_service.search(data_root(user), q, scope, limit)
    return {"count": len(items), "items": items}