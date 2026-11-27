// 笔记 / 备忘自动保存（共享组合式函数）。
//
// 职责边界：
// - 本函数只管「何时保存、能否并发、状态文案与关闭确认」；
//   payload 归一化、脏判断由调用方提供（笔记有 folder、备忘没有）。
// - 单飞：同一标签页内所有写请求共用 inFlight，绝不并发 PUT。
//   后端临时文件名是确定性的 <名>.md.tmp（datastore/atomic.py），
//   重叠写入会互相踩。
// - 空闲不写：定时器只在「已就绪 + 有改动」时触发，不产生空请求与备份。
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { errMsg } from "../lib/format";

export type AutoSaveStatus = "idle" | "saving" | "saved" | "error";

export interface UseAutoSaveOptions {
  /** 自动保存间隔（毫秒）；默认 5 分钟，集中一处便于调整 */
  intervalMs?: number;
  /** 详情已加载且表单已回填 */
  ready: () => boolean;
  /** 当前内容允许保存（标题非空等） */
  canSave: () => boolean;
  /** 是否有未保存改动；includeDeferred 为 true 时把 folder 等延迟提交字段也算上 */
  isDirty: (includeDeferred: boolean) => boolean;
  /** 提交一次；失败直接抛错（错误文案取后端中文 detail） */
  submit: (includeDeferred: boolean) => Promise<void>;
}

export const DEFAULT_AUTOSAVE_MS = 5 * 60 * 1000;

function hhmm(d: Date): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function useAutoSave(opts: UseAutoSaveOptions) {
  const intervalMs = opts.intervalMs ?? DEFAULT_AUTOSAVE_MS;

  const saving = ref(false); // 任一次保存（自动/手动）在途
  const manualSaving = ref(false); // 手动「保存」按钮文案
  const status = ref<AutoSaveStatus>("idle");
  const error = ref("");
  const lastSavedAt = ref<Date | null>(null);

  // 单飞：检查与赋值之间不能有 await，保证并发调用看到同一个在途请求
  let inFlight: Promise<boolean> | null = null;
  let timer: number | undefined;

  function start(includeDeferred: boolean, manual: boolean): Promise<boolean> {
    if (inFlight) return inFlight;
    saving.value = true;
    manualSaving.value = manual;
    status.value = "saving";
    const p = (async () => {
      try {
        await opts.submit(includeDeferred);
        status.value = "saved";
        lastSavedAt.value = new Date();
        error.value = "";
        return true;
      } catch (e) {
        status.value = "error";
        error.value = `保存失败：${errMsg(e)}`;
        return false;
      } finally {
        inFlight = null;
        saving.value = false;
        manualSaving.value = false;
      }
    })();
    inFlight = p;
    return p;
  }

  /**
   * 保存入口：先等掉在途请求，再按当前状态决定是否真正提交。
   * - 在途失败：直接返回 false（不自动重发，交给下一次用户动作/周期）
   * - 已是最新：返回 true
   */
  async function flush(includeDeferred: boolean, manual: boolean): Promise<boolean> {
    if (inFlight) {
      const ok = await inFlight;
      if (!ok) return false;
    }
    if (!opts.ready() || !opts.canSave()) return false;
    if (!opts.isDirty(includeDeferred)) return true;
    return start(includeDeferred, manual);
  }

  function tick() {
    if (!opts.ready() || !opts.canSave() || !opts.isDirty(false)) return;
    void flush(false, false);
  }

  function onBeforeUnload(e: BeforeUnloadEvent) {
    // 只在还有未保存改动时弹浏览器原生确认；unload 期间不做异步保存（不可靠）
    if (!opts.isDirty(true)) return;
    e.preventDefault();
    e.returnValue = "";
  }

  /** 切换/关闭详情时清掉上一份文档的保存状态 */
  function reset() {
    status.value = "idle";
    error.value = "";
    lastSavedAt.value = null;
  }

  const hint = computed(() => {
    if (status.value === "error") return "";
    if (status.value === "saving") return manualSaving.value ? "保存中…" : "自动保存中…";
    if (status.value === "saved" && lastSavedAt.value) {
      return `已自动保存 ${hhmm(lastSavedAt.value)}`;
    }
    if (!opts.canSave() && opts.isDirty(true)) return "标题为空，自动保存已暂停";
    return `自动保存 · 每 ${Math.round(intervalMs / 60000)} 分钟`;
  });

  onMounted(() => {
    timer = window.setInterval(tick, intervalMs);
    window.addEventListener("beforeunload", onBeforeUnload);
  });
  onBeforeUnmount(() => {
    if (timer !== undefined) window.clearInterval(timer);
    window.removeEventListener("beforeunload", onBeforeUnload);
  });

  return { saving, manualSaving, status, error, lastSavedAt, hint, flush, reset };
}