"""文本字数统计（纯函数，无 I/O、无缓存）。

计数口径（笔记 / 备忘共用，前端不重复实现）：
- 每个汉字记 1：〇、扩展 A、基本区、兼容表意文字、扩展 B–F / 兼容补充；
- 连续的拉丁字母 / 数字记 1 个词，含全角 Ａ-Ｚ ａ-ｚ ０-９；
- 标点、空白、Markdown 符号不计；
- H1 标题与代码块正文计入；代码围栏行、链接 / 图片目标 URL 不计，
  链接文字与图片 alt 保留。

说明：这是轻量文本清洗，不是完整 Markdown 解析；代码块内的 URL 同样会被剥离。
"""

from __future__ import annotations

import re

# 汉字：〇 + 扩展 A + 基本区 + 兼容表意文字 + 扩展 B–F / 兼容补充
_HAN_RE = re.compile(
    r"[〇㐀-䶿一-鿿豈-﫿"
    r"\U00020000-\U0002FA1F]"
)

# 拉丁词：ASCII 字母 / 数字 + 全角字母 / 数字；连续串算 1 个词
_WORD_RE = re.compile(
    r"[A-Za-z0-9０-９Ａ-Ｚａ-ｚ]+"
)

# Markdown 噪声：围栏行、引用式链接定义、引用式链接、行内链接 / 图片目标、裸 URL
_FENCE_RE = re.compile(r"^[ \t]*(```|~~~).*$", re.MULTILINE)
_LINK_DEF_RE = re.compile(r"^\[[^\]]+\]:\s+\S+.*$", re.MULTILINE)
_REF_LINK_RE = re.compile(r"!?\[([^\]]*)\]\[[^\]]*\]")
_INLINE_LINK_RE = re.compile(r"!?\[([^\]]*)\]\([^)]*\)")
_BARE_URL_RE = re.compile(r"https?://[!-~]+")  # 到空白或非 ASCII（中文）即止


def _clean_markdown(text: str) -> str:
    """剥离不可见目标，保留链接文字 / 图片 alt；不做完整 Markdown 解析。

    每个前置 `in` 判断都是对应正则命中的必要条件（纯性能优化，语义不变）：
    多数文档没有围栏 / 引用式链接，可省掉整趟正则扫描。
    """
    if "```" in text or "~~~" in text:
        text = _FENCE_RE.sub("", text)
    if "]:" in text:
        text = _LINK_DEF_RE.sub("", text)
    if "][" in text:
        text = _REF_LINK_RE.sub(r"\1", text)
    if "](" in text:
        text = _INLINE_LINK_RE.sub(r"\1", text)
    if "http://" in text or "https://" in text:
        text = _BARE_URL_RE.sub("", text)
    return text


def count_words(text: str) -> int:
    """字数 = 汉字逐字 + 连续拉丁字母 / 数字按词；空文本返回 0。"""
    if not text:
        return 0
    cleaned = _clean_markdown(text)
    # 长度差统计汉字（比 findall 建列表快约 25%）；汉字均为单码位，长度差即个数
    han = len(cleaned) - len(_HAN_RE.sub("", cleaned))
    return han + len(_WORD_RE.findall(cleaned))