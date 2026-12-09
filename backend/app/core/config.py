"""配置与数据根路径解析。

纪律：所有文件访问必须经过 data_root()，代码中禁止写死数据路径。
单机单用户：数据根目录直接包含 calendar.ics / memos / notes / timeline，
不再有 users/{user} 两级目录。
"""

import os
from pathlib import Path

# 仓库根目录 = backend/ 的上一级
_REPO_ROOT = Path(__file__).resolve().parents[3]
_DEFAULT_DATA_DIR = _REPO_ROOT / "data"


def data_root() -> Path:
    """解析数据根目录。

    - 未设置 WORKBENCH_DATA：使用 <仓库>/data；
    - 设置 WORKBENCH_DATA（如 E:/jack）：该目录即数据根本身，
      其下直接放 calendar.ics、memos/、notes/、timeline/。

    本函数只负责解析路径，不保证目录存在：
    读取时目录缺失返回空结果，写入时由 datastore 自动建目录。
    """
    base = os.environ.get("WORKBENCH_DATA")
    return Path(base) if base else _DEFAULT_DATA_DIR