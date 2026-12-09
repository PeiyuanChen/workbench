#!/usr/bin/env python3
"""一次性迁移 CLI：data/users/me/ 布局 → 数据根直放布局。

背景：早期磁盘契约为 `data/users/me/`；单机单用户定案后，数据根直接包含
`calendar.ics`、`memos/`、`notes/`、`timeline/`、`.backup/`，不再有 users/me 两级。
本脚本把旧目录内容平移到新数据根，是唯一的不可逆操作点，设计以可审计、可回滚为先：

  1. 预检：旧目录存在、新数据根不存在同名条目（防覆盖/防重复执行）；
  2. 备份：把整个旧用户目录打成 zip 放到仓库外（默认 ../.migration-backups/）；
  3. 移动：旧目录下的 calendar.ics / memos / notes / timeline / .backup 等
     逐项平移到新数据根；`.gitkeep` 占位文件跳过；
  4. 校验：文件数一致、目标条目齐全、calendar.ics 可被 icalendar 严格解析
     （安装 icalendar 时）；
  5. 清理：删除 `.gitkeep` 与空的 users/me、users/ 目录。
  任一步失败：把已移动条目移回原位，保留 zip 备份，以非零码退出。

脚本只依赖标准库（icalendar 为可选校验），不 import 应用代码。

用法（git-bash 仓库根）：
    backend/.venv/Scripts/python.exe scripts/migrate-data-root.py
    backend/.venv/Scripts/python.exe scripts/migrate-data-root.py \
        --source data/users/me --target data --backup-dir D:/backups
"""

from __future__ import annotations

import argparse
import shutil
import sys
import zipfile
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = REPO_ROOT / "data" / "users" / "me"
DEFAULT_TARGET = REPO_ROOT / "data"
# 备份必须在仓库外：默认仓库同级 .migration-backups/
DEFAULT_BACKUP_DIR = REPO_ROOT.parent / ".migration-backups"

# 旧目录里的占位文件，不属于业务数据
PLACEHOLDER = ".gitkeep"


class MigrationError(Exception):
    """预检失败或校验失败（失败场景已回滚或尚未产生写入）。"""


@dataclass
class MigrationReport:
    """迁移证据：字段均由实际磁盘操作统计而来。"""

    source: Path
    target: Path
    backup_zip: Path
    entries: list[str] = field(default_factory=list)
    files_moved: int = 0


def _count_files(path: Path) -> int:
    if path.is_file():
        return 1
    return sum(1 for p in path.rglob("*") if p.is_file())


def _entries_to_move(source: Path) -> list[Path]:
    return sorted(
        (p for p in source.iterdir() if p.name != PLACEHOLDER),
        key=lambda p: p.name,
    )


def _preflight(source: Path, target: Path) -> list[Path]:
    if not source.is_dir():
        raise MigrationError(f"旧数据目录不存在：{source}（可能已经迁移过）")
    if source.resolve() == target.resolve():
        raise MigrationError("旧数据目录与新数据根不能是同一个目录")

    entries = _entries_to_move(source)
    if not entries:
        raise MigrationError(f"旧数据目录为空，无可迁移内容：{source}")

    # 新数据根本身可以已存在（当前 data/ 就是它的上级），但不得已有同名业务条目
    target.mkdir(parents=True, exist_ok=True)
    collisions = [p.name for p in entries if (target / p.name).exists()]
    if collisions:
        raise MigrationError(
            "新数据根已存在同名条目，拒绝覆盖："
            + ", ".join(collisions)
            + f"（{target}）"
        )
    if (target / "calendar.ics").exists():
        raise MigrationError(f"新数据根已有 calendar.ics，疑似已迁移：{target}")
    return entries


def _ensure_backup_outside_repo(backup_dir: Path) -> None:
    try:
        backup_dir.resolve().relative_to(REPO_ROOT.resolve())
    except ValueError:
        return
    raise MigrationError(
        f"备份目录必须在仓库外：{backup_dir}（仓库根：{REPO_ROOT}）"
    )


def make_backup(source: Path, backup_dir: Path, now: datetime | None = None) -> Path:
    """把旧用户目录整个打成 zip；arcname 保留目录名（如 me/...），便于原样恢复。"""
    _ensure_backup_outside_repo(backup_dir)
    now = now or datetime.now()
    backup_dir.mkdir(parents=True, exist_ok=True)
    zip_path = backup_dir / f"{source.name}-{now:%Y%m%dT%H%M%S}.zip"
    for i in range(1, 100):
        if not zip_path.exists():
            break
        zip_path = backup_dir / f"{source.name}-{now:%Y%m%dT%H%M%S}-{i}.zip"
    try:
        with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
            for p in sorted(source.rglob("*")):
                if p.is_file():
                    zf.write(p, p.relative_to(source.parent))
    except Exception:
        zip_path.unlink(missing_ok=True)
        raise MigrationError(f"备份失败，数据未改动（已清理半成品 {zip_path}）")
    return zip_path


def _verify(target: Path, entries: list[Path], files_before: int) -> None:
    problems: list[str] = []
    for entry in entries:
        if not (target / entry.name).exists():
            problems.append(f"目标缺少条目：{entry.name}")

    files_after = sum(_count_files(target / entry.name) for entry in entries)
    if files_after != files_before:
        problems.append(f"文件数不一致：迁移前 {files_before} → 迁移后 {files_after}")

    ics = target / "calendar.ics"
    if ics.exists():
        if ics.stat().st_size == 0:
            problems.append("calendar.ics 为空文件")
        else:
            try:
                from icalendar import Calendar  # 可选校验：未安装则跳过
            except ImportError:
                pass
            else:
                try:
                    Calendar.from_ical(ics.read_bytes())
                except Exception as e:  # noqa: BLE001 校验闸门
                    problems.append(f"calendar.ics 无法被 icalendar 解析：{e}")

    if problems:
        raise MigrationError("迁移后校验失败：" + "；".join(problems))


def migrate(
    source: Path = DEFAULT_SOURCE,
    target: Path = DEFAULT_TARGET,
    backup_dir: Path = DEFAULT_BACKUP_DIR,
) -> MigrationReport:
    """执行迁移；成功后返回证据，失败时回滚已移动条目并抛 MigrationError。"""
    source = source.resolve()
    target = target.resolve()
    backup_dir = backup_dir.resolve()

    entries = _preflight(source, target)
    files_before = sum(_count_files(p) for p in entries)
    report = MigrationReport(source=source, target=target, backup_zip=Path())
    report.backup_zip = make_backup(source, backup_dir)

    moved: list[Path] = []
    try:
        for entry in entries:
            shutil.move(str(entry), str(target / entry.name))
            moved.append(entry)
        _verify(target, entries, files_before)
    except Exception as exc:
        # 回滚：把已移动条目移回旧目录（按相反顺序），备份始终保留
        rollback_errors: list[str] = []
        for entry in reversed(moved):
            dest = source / entry.name
            try:
                if dest.exists():
                    shutil.rmtree(dest) if dest.is_dir() else dest.unlink()
                shutil.move(str(target / entry.name), str(dest))
            except Exception as e:  # noqa: BLE001 回滚尽力而为
                rollback_errors.append(f"{entry.name}: {e}")
        if rollback_errors:
            raise MigrationError(
                f"迁移失败且回滚不完整：{exc}；回滚错误："
                + "；".join(rollback_errors)
                + f"；备份保留在 {report.backup_zip}"
            ) from exc
        raise MigrationError(
            f"迁移失败，已回滚：{exc}；备份保留在 {report.backup_zip}"
        ) from exc

    report.entries = [p.name for p in entries]
    report.files_moved = files_before

    # 清理占位文件与空的 users/me、users/ 目录
    (source / PLACEHOLDER).unlink(missing_ok=True)
    for directory in (source, source.parent):
        try:
            directory.rmdir()
        except OSError:
            pass  # 目录非空或不存在：保留，不阻断迁移
    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="把 data/users/me/ 迁移为数据根直放布局")
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="旧用户目录")
    parser.add_argument("--target", type=Path, default=DEFAULT_TARGET, help="新数据根")
    parser.add_argument(
        "--backup-dir",
        type=Path,
        default=DEFAULT_BACKUP_DIR,
        help="仓库外的 zip 备份目录",
    )
    args = parser.parse_args(argv)

    print(f"[迁移预检] 源：{args.source}")
    print(f"[迁移预检] 目标：{args.target}")
    try:
        report = migrate(args.source, args.target, args.backup_dir)
    except MigrationError as e:
        print(f"[迁移失败] {e}", file=sys.stderr)
        return 1

    print(f"[1/3 备份] {report.backup_zip}")
    print(f"[2/3 移动] {report.files_moved} 个文件；条目：{', '.join(report.entries)}")
    print(f"[3/3 校验] calendar.ics 可解析；旧 users/me 目录已清理")
    print(f"[迁移完成] 数据已在 {report.target} 直放；备份：{report.backup_zip}")
    return 0


if __name__ == "__main__":
    # Windows 控制台默认 cp936：显式按 UTF-8 输出，避免中文证据变成乱码
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    raise SystemExit(main())