"""单用户数据根契约（core.config.data_root）与 OpenAPI 回归。

- 单机单用户：data_root() 无参；
- WORKBENCH_DATA 即数据根本身（如 E:/jack），业务文件直接放其下；
- 未设置时默认 <仓库>/data，不再有 users/{user} 两级目录；
- 任何接口都不得再声明 user 查询参数（防回退）。
"""

import inspect
from pathlib import Path

import pytest

from app.core.config import data_root
from app.main import app


def test_data_root_resolves_workbench_data_dir(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    """WORKBENCH_DATA 就是数据根（如 E:/jack），不再追加 users/me。"""
    data_dir = tmp_path / "jack"
    monkeypatch.setenv("WORKBENCH_DATA", str(data_dir))
    assert data_root() == data_dir


def test_data_root_defaults_to_repo_data(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("WORKBENCH_DATA", raising=False)
    repo_root = Path(__file__).resolve().parents[2]
    assert data_root() == repo_root / "data"


def test_data_root_takes_no_user_argument() -> None:
    assert len(inspect.signature(data_root).parameters) == 0


def test_openapi_declares_no_user_parameter() -> None:
    """回归闸门：任何操作（含路径级参数）都不得重新声明 user 查询参数。"""
    spec = app.openapi()
    for path, item in spec["paths"].items():
        path_params = {
            p.get("name") for p in item.get("parameters", []) if isinstance(p, dict)
        }
        assert "user" not in path_params, f"路径级 {path} 仍声明 user 参数"
        for method, op in item.items():
            if not isinstance(op, dict):
                continue
            op_params = {
                p.get("name") for p in op.get("parameters", []) if isinstance(p, dict)
            }
            assert "user" not in op_params, f"{method.upper()} {path} 仍声明 user 参数"