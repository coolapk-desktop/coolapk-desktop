import { computed, ref, watch } from 'vue';
import { defineStore } from 'pinia';
import { CoolapkTauriAPI } from '../api/coolapk';
import { homeBlockedNodePaths, matchesHomeBlockedNode, normalizeHomeBlockedNode, type HomeBlockedNode } from '../utils/homeBlockedNodes';
import { getErrorMessage } from '../utils/errors';
import { useAuthStore } from './auth';

export const useHomeBlockedNodesStore = defineStore('homeBlockedNodes', () => {
  const auth = useAuthStore();
  const nodes = ref<HomeBlockedNode[]>([]);
  const loading = ref(false);
  const saving = ref('');
  const error = ref('');
  const ids = computed(() => new Set(nodes.value.map(node => node.id)));
  const paths = computed(() => homeBlockedNodePaths(nodes.value));
  let revision = 0;

  watch([() => auth.user?.uid, () => auth.isLoggedIn], () => {
    revision += 1;
    loading.value = false;
    saving.value = '';
    nodes.value = [];
    error.value = '';
    if (auth.isLoggedIn) void load();
  }, { immediate: true });

  async function load() {
    if (!auth.isLoggedIn || loading.value || saving.value) return;
    const current = revision;
    loading.value = true;
    error.value = '';
    try {
      const result = await CoolapkTauriAPI.getHomeBlockedNodes();
      if (current !== revision) return;
      if (result?.code !== 200 || !Array.isArray(result.data)) throw new Error(result?.message || '读取节点屏蔽列表失败');
      const incoming = new Map<string, HomeBlockedNode>();
      for (const row of result.data) {
        const node = normalizeHomeBlockedNode(row);
        if (node) incoming.set(node.id, node);
      }
      nodes.value = [...incoming.values()];
    } catch (failure) {
      if (current === revision) error.value = getErrorMessage(failure, '读取节点屏蔽列表失败');
    } finally {
      if (current === revision) loading.value = false;
    }
  }

  async function setBlocked(node: HomeBlockedNode, blocked: boolean) {
    if (!auth.isLoggedIn || saving.value || loading.value || ids.value.has(node.id) === blocked) return false;
    const current = revision;
    saving.value = node.id;
    try {
      const result = await CoolapkTauriAPI.setHomeBlockedNode(node.id, node.title, blocked);
      if (current !== revision) return false;
      if (result?.code !== 200) throw new Error(result?.message || '更新节点屏蔽失败');
      nodes.value = blocked ? [...nodes.value, node] : nodes.value.filter(item => item.id !== node.id);
      return true;
    } finally {
      if (current === revision) saving.value = '';
    }
  }

  function shouldHide(feed: unknown) { return matchesHomeBlockedNode(feed, ids.value, paths.value); }
  return { nodes, loading, saving, error, load, setBlocked, shouldHide };
});
