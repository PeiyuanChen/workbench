"""配置与数据根路径解析。

纪律：所有文件访问必须经过 data_root()，代码中禁止写死数据路径。
将来支持多用户时，仅需在认证后把 user 换成用户 id（data/users/{uid}/）。
"""

import os
import re
from pathlib import Path

from app.core.errors import ValidationFailed

# 默认用户目录名（M1 单用户；example 为示例数据目录）
DEFAULT_USER = os.environ.get("WORKBENCH_USER", "me")

# 仓库根目录 = backend/ 的上一级
_REPO_ROOT = Path(__file__).resolve().parents[3]

# 用户目录名白名单：只允许一段简单名字（无点、无斜杠、无绝对路径），
# 防止 ?user=../../x 或绝对路径改变数据根（Path join 绝对路径会整体重置）。
_USER_NAME_RE = re.compile(r"^[A-Za-z0-9_-]+$")


def data_root(user: str | None = None) -> Path:
    """解析某用户的数据根目录：{仓库根}/data/users/{user}。

    可用环境变量 WORKBENCH_DATA 覆盖数据总根（仍按 users/{user} 组织）。
    本函数只负责解析路径，不保证目录存在（容错交给调用方）。

    用户段在此处统一校验（所有文件访问都经过本函数，收口一处）：
    仅允许 ``[A-Za-z0-9_-]+``；非法值抛 422 业务异常，绝不拼接进路径。
    显式空串视为非法（不静默回退默认用户），None 才使用默认用户。
    """
    name = DEFAULT_USER if user is None else user
    if not _USER_NAME_RE.fullmatch(name):
        raise ValidationFailed("用户标识非法：仅允许字母、数字、下划线和连字符")
    base = os.environ.get("WORKBENCH_DATA")
    root = Path(base) if base else _REPO_ROOT / "data"
    return root / "users" / name
