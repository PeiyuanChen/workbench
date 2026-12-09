"""数据根目录迁移 CLI 测试：data/users/me/ → 数据根直放。

接缝：独立 CLI 脚本 scripts/migrate-data-root.py（仅标准库，icalendar 可选），
用 importlib 按文件路径加载，全程在 tmp_path 运行，不碰真实 data/。
覆盖：成功路径、预检拒绝覆盖、仓库内备份拒绝、校验失败自动回滚、CLI 入口。
"""

import importlib.util
import sys
import zipfile
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
SCRIPT = REPO_ROOT / "scripts" / "migrate-data-root.py"

VALID_ICS = (
    b"BEGIN:VCALENDAR\r\n"
    b"VERSION:2.0\r\n"
    b"BEGIN:VTODO\r\n"
    b"UID:20260101T000000-aaaa@workbench.local\r\n"
    b"DTSTAMP:20260101T000000Z\r\n"
    b"SUMMARY:test-todo\r\n"
    b"END:VTODO\r\n"
    b"END:VCALENDAR\r\n"
)


@pytest.fixture(scope="module")
def mod():
    spec = importlib.util.spec_from_file_location("migrate_data_root", SCRIPT)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def _build_source(tmp_path: Path) -> tuple[Path, Path, Path]:
    """搭迷你旧布局：{tmp}/data/users/me/{calendar.ics,memos,notes,.backup,.gitkeep}。"""
    data = tmp_path / "data"
    source = data / "users" / "me"
    (source / "memos").mkdir(parents=True)
    (source / "notes").mkdir(parents=True)
    (source / ".backup").mkdir()
    (source / "calendar.ics").write_bytes(VALID_ICS)
    (source / "memos" / "a.md").write_text("# a\n", encoding="utf-8")
    (source / "notes" / "b.md").write_text("# b\n", encoding="utf-8")
    (source / ".backup" / "calendar-old.ics").write_bytes(VALID_ICS)
    (source / ".gitkeep").write_text("", encoding="utf-8")
    return data, source, tmp_path / "backups"


def test_migrate_success_moves_files_and_cleans_old_tree(mod, tmp_path: Path) -> None:
    data, source, backups = _build_source(tmp_path)

    report = mod.migrate(source, data, backups)

    assert report.files_moved == 4  # .gitkeep 不计
    assert (data / "calendar.ics").read_bytes() == VALID_ICS
    assert (data / "memos" / "a.md").is_file()
    assert (data / "notes" / "b.md").is_file()
    assert (data / ".backup" / "calendar-old.ics").is_file()
    assert not source.exists()
    assert not (data / "users").exists(), "空的 users/ 应被清理"
    assert report.backup_zip.is_file()
    with zipfile.ZipFile(report.backup_zip) as zf:
        assert "me/calendar.ics" in zf.namelist()
        assert "me/memos/a.md" in zf.namelist()


def test_refuses_when_target_already_has_calendar(mod, tmp_path: Path) -> None:
    data, source, backups = _build_source(tmp_path)
    (data / "calendar.ics").write_bytes(VALID_ICS)

    with pytest.raises(mod.MigrationError, match="同名条目|已有 calendar.ics"):
        mod.migrate(source, data, backups)

    assert (source / "calendar.ics").exists(), "预检失败不得改动旧数据"
    assert not list(backups.glob("*.zip")), "预检失败不应产生备份"


def test_refuses_collision_on_other_entry(mod, tmp_path: Path) -> None:
    data, source, backups = _build_source(tmp_path)
    (data / "memos").mkdir(parents=True)

    with pytest.raises(mod.MigrationError, match="memos"):
        mod.migrate(source, data, backups)

    assert (source / "memos" / "a.md").exists()


def test_refuses_backup_dir_inside_repo(mod, tmp_path: Path) -> None:
    data, source, _ = _build_source(tmp_path)

    with pytest.raises(mod.MigrationError, match="仓库外"):
        mod.migrate(source, data, REPO_ROOT / ".tmp-test-backups")

    assert (source / "calendar.ics").exists()


def test_rolls_back_when_verify_fails(mod, tmp_path: Path, monkeypatch) -> None:
    data, source, backups = _build_source(tmp_path)

    def boom(*_args, **_kwargs):
        raise mod.MigrationError("模拟校验失败")

    monkeypatch.setattr(mod, "_verify", boom)
    with pytest.raises(mod.MigrationError, match="已回滚"):
        mod.migrate(source, data, backups)

    # 全部条目回到旧目录，目标不残留业务文件
    assert (source / "calendar.ics").is_file()
    assert (source / "memos" / "a.md").is_file()
    assert (source / "notes" / "b.md").is_file()
    assert (source / ".backup" / "calendar-old.ics").is_file()
    assert not (data / "calendar.ics").exists()
    assert not (data / "memos").exists()
    assert len(list(backups.glob("*.zip"))) == 1, "回滚后备份仍保留"


def test_cli_entry(mod, tmp_path: Path) -> None:
    data, source, backups = _build_source(tmp_path)
    rc = mod.main(
        [
            "--source",
            str(source),
            "--target",
            str(data),
            "--backup-dir",
            str(backups),
        ]
    )
    assert rc == 0
    assert (data / "calendar.ics").is_file()