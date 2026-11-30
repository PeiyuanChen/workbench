// 图片尺寸 alt 约定解析（渲染层纯函数）。
import { describe, expect, it } from "vitest";
import { parseImageSizeAlt } from "./imgSize";

describe("parseImageSizeAlt：命中形态", () => {
  const cases: {
    name: string;
    alt: string;
    style: string;
    rest: string;
  }[] = [
    { name: "像素宽", alt: "w=300", style: "width:300px", rest: "" },
    { name: "显式 px", alt: "w=300px", style: "width:300px", rest: "" },
    { name: "百分比", alt: "w=50%", style: "width:50%", rest: "" },
    { name: "小数百分比", alt: "w=1.5%", style: "width:1.5%", rest: "" },
    { name: "尺寸 + 真实 alt", alt: "w=300 架构图", style: "width:300px", rest: "架构图" },
    { name: "前后空白被裁", alt: "  w=300 架构图  ", style: "width:300px", rest: "架构图" },
  ];
  for (const c of cases) {
    it(c.name, () => expect(parseImageSizeAlt(c.alt)).toEqual({ style: c.style, alt: c.rest }));
  }
});

describe("parseImageSizeAlt：不命中返回 null", () => {
  const cases: { name: string; alt: string }[] = [
    { name: "普通 alt", alt: "架构图" },
    { name: "指令不在开头", alt: "截图 w=300" },
    { name: "零宽", alt: "w=0" },
    { name: "负数", alt: "w=-5" },
    { name: "空串", alt: "" },
    { name: "缺数字", alt: "w=px" },
    { name: "非法单位", alt: "w=300em" },
  ];
  for (const c of cases) {
    it(c.name, () => expect(parseImageSizeAlt(c.alt)).toBeNull());
  }
});