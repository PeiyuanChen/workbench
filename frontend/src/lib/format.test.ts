// 字数展示：千分位 + 单位；纯展示，不参与业务计数。
import { describe, expect, it } from "vitest";
import { wordCountText } from "./format";

describe("wordCountText", () => {
  it("千分位与单位", () => {
    expect(wordCountText(0)).toBe("0 字");
    expect(wordCountText(7)).toBe("7 字");
    expect(wordCountText(1234)).toBe("1,234 字");
    expect(wordCountText(1234567)).toBe("1,234,567 字");
  });

  it("非法输入兜底为 0", () => {
    expect(wordCountText(Number.NaN)).toBe("0 字");
    expect(wordCountText(-3)).toBe("0 字");
    expect(wordCountText(12.9)).toBe("12 字");
  });
});