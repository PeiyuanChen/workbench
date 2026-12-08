// 全局检索 composable：250 ms 防抖 + 过期响应丢弃。
//
// 后端每次请求现读现扫（B1 零索引），前端只做防抖与串行化展示；
// 无缓存、无 store——面板关闭即卸载，状态随组件释放。
import { onBeforeUnmount, ref, watch } from "vue";
import { getJson } from "../api/client";
import { errMsg } from "../lib/format";
import type { SearchHit, SearchResp, SearchScope } from "../types";

export const SEARCH_DEBOUNCE_MS = 250;

export function useSearch(getUser: () => string) {
  const q = ref("");
  const scope = ref<SearchScope>("all");
  const items = ref<SearchHit[]>([]);
  const loading = ref(false);
  const error = ref("");

  let timer: number | undefined;
  // 请求序号：每次输入/切范围都自增，过期响应回来时直接丢弃
  let seq = 0;

  function clearResults() {
    items.value = [];
    loading.value = false;
    error.value = "";
  }

  async function run(token: number) {
    const needle = q.value.trim();
    if (token !== seq) return;
    if (!needle) {
      clearResults();
      return;
    }
    loading.value = true;
    error.value = "";
    try {
      const resp = await getJson<SearchResp>("search", {
        q: needle,
        scope: scope.value,
        user: getUser(),
      });
      if (token !== seq) return; // 已有更新的输入：丢弃旧结果
      items.value = resp.items;
    } catch (e) {
      if (token !== seq) return;
      items.value = [];
      error.value = errMsg(e);
    } finally {
      if (token === seq) loading.value = false;
    }
  }

  function schedule() {
    const token = ++seq;
    window.clearTimeout(timer);
    if (!q.value.trim()) {
      clearResults();
      return;
    }
    loading.value = true;
    error.value = "";
    timer = window.setTimeout(() => void run(token), SEARCH_DEBOUNCE_MS);
  }

  /** 立即检索（Enter 用）：取消防抖，返回本次结果。 */
  async function runNow(): Promise<SearchHit[]> {
    const token = ++seq;
    window.clearTimeout(timer);
    if (!q.value.trim()) {
      clearResults();
      return [];
    }
    await run(token);
    return items.value;
  }

  watch([q, scope], schedule);
  onBeforeUnmount(() => window.clearTimeout(timer));

  return { q, scope, items, loading, error, runNow };
}