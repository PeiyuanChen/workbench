"""字数统计纯函数测试（口径见 app/core/text.py）。"""

import pytest

from app.core.text import count_words


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("", 0),
        ("   \n\t", 0),
        ("你好，世界！", 4),                      # 标点不计
        ("hello world", 2),                     # 英文按词
        ("Hello,world!123", 3),                 # 标点分词
        ("中文 mixed 123 测试", 6),               # 中英数字混排
        ("# 一级标题", 4),                        # H1 计入
        ("**加粗** 与 `代码`", 5),                # Markdown 符号不计
        ("```python\nprint('hi')\n```", 2),     # 围栏与语言名不计，代码内容计入
        ("[点击这里](https://example.com/page) 后面的字", 8),  # 链接文字计入，URL 不计
        ("![](assets/2026-01-x.png)", 0),        # 图片资产名不计
        ("![封面](assets/a.png)", 2),             # 图片 alt 保留
        ("见 https://example.com/a 结束", 3),      # 裸 URL 不计
        ("[文档]: https://example.com/x\n正文", 2),  # 引用式定义行不计
        ("ＡＢＣ１２３", 1),                        # 全角连续串算 1 个词
        ("㐀豈\U00020000", 3),           # 扩展 A / 兼容区 / 扩展 B
        ("〇", 1),                               # 汉字数字〇
        ("foo_bar-baz", 3),                     # 下划线 / 连字符分词
    ],
)
def test_count_words_口径(text: str, expected: int) -> None:
    assert count_words(text) == expected