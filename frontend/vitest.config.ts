import { defineConfig } from "vitest/config";
import vue from "@vitejs/plugin-vue";

// 前端单测配置（A 步 vitest 基建）。
// - 与 vite.config.ts 分离：构建配置不掺测试字段，避免 vite build 受测试依赖影响。
// - happy-dom 提供 DOM；Vue 组件用 @vue/test-utils 挂载。
// - 测试与源码同目录 `*.test.ts`，测试名与注释用中文。
export default defineConfig({
  plugins: [vue()],
  test: {
    environment: "happy-dom",
    include: ["src/**/*.test.ts"],
    // 不开启 globals：测试文件显式 import { describe, it, expect, vi }
    globals: false,
    restoreMocks: true,
  },
});