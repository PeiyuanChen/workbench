"""core.config.data_root 的用户段校验闸门。

所有文件访问都经过 data_root()，用户段在此收口校验：
仅允许 [A-Za-z0-9_-]+，杜绝 ../ 穿越与绝对路径重置数据根。
"""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import data_root
from app.core.errors import ValidationFailed
from app.main import app


@pytest.mark.parametrize(
    "bad",
    [
        "../../x",  # 相对穿越
        "..\\..\\x",  # Windows 反斜杠穿越
        "a/b",  # 含斜杠（路径段）
        "a\\b",  # 含反斜杠
        "..",  # 上级目录
        ".",  # 当前目录
        "a.b",  # 含点（隐藏/伪扩展名）
        "C:/tmp/x",  # Windows 绝对路径（Path join 会整体重置）
        "/tmp/x",  # POSIX 绝对路径
        "",  # 显式空串（不静默回退默认用户）
        " ",  # 空白
        "user name",  # 空格
        "用户",  # 非白名单字符
    ],
)
def test_data_root_rejects_invalid_user(bad: str) -> None:
    with pytest.raises(ValidationFailed):
        data_root(bad)


@pytest.mark.parametrize("good", ["me", "example", "tester", "notesaccept", "a_b-c9"])
def test_data_root_accepts_whitelisted_user(good: str, monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("WORKBENCH_DATA", str(tmp_path))
    assert data_root(good) == tmp_path / "users" / good


def test_data_root_none_uses_default(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("WORKBENCH_DATA", str(tmp_path))
    assert data_root() == tmp_path / "users" / "me"


def test_api_rejects_illegal_user_with_chinese_422() -> None:
    """API 层经统一异常处理器返回 422 + 中文 detail（不只 core 层抛错）。"""
    client = TestClient(app)
    resp = client.get("/api/todos", params={"user": "../../x"})
    assert resp.status_code == 422
    assert "用户标识非法" in resp.json()["detail"]