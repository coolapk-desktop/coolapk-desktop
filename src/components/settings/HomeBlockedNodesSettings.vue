<template>
  <div class="node-block-settings">
    <h4>首页节点屏蔽</h4>
    <p class="node-block-caption">屏蔽的数码、话题和应用会从头条与热榜中隐藏。</p>
    <AppButton v-if="!auth.isLoggedIn && !auth.isWebDemo" size="sm" variant="soft" @click="auth.openLoginModal()">登录后管理</AppButton>
    <template v-else-if="auth.isLoggedIn">
      <p v-if="blocked.loading" class="node-block-caption" role="status">正在读取已屏蔽节点…</p>
      <div v-else-if="blocked.error" class="node-block-status" role="alert">
        <span>{{ blocked.error }}</span><AppButton size="sm" variant="ghost" @click="blocked.load()">重试</AppButton>
      </div>
      <template v-else>
        <div v-for="node in blocked.nodes" :key="node.id" class="node-block-row">
          <div><strong>{{ node.title }}</strong><small>{{ homeBlockNodeLabel(node.id) }}</small></div>
          <AppButton variant="ghost" size="sm" :disabled="!!blocked.saving" @click="setBlocked(node, false)">解除屏蔽</AppButton>
        </div>
        <div class="node-block-search">
          <select v-model="searchType" aria-label="节点类型">
            <option value="nodes">数码和话题</option>
            <option value="apk">应用</option>
          </select>
          <input v-model="query" type="search" aria-label="搜索要屏蔽的节点" placeholder="搜索节点" />
        </div>
        <p v-if="searching" class="node-block-caption" role="status">正在搜索…</p>
        <div v-else-if="searchError" class="node-block-status" role="alert">
          <span>{{ searchError }}</span><AppButton size="sm" variant="ghost" @click="search">重试</AppButton>
        </div>
        <p v-else-if="query.trim() && !results.length" class="node-block-caption">没有匹配的节点</p>
        <div v-for="node in selectableResults" :key="node.id" class="node-block-row">
          <div><strong>{{ node.title }}</strong><small>{{ homeBlockNodeLabel(node.id) }}</small></div>
          <AppButton variant="soft" size="sm" :disabled="!!blocked.saving" @click="setBlocked(node, true)">屏蔽</AppButton>
        </div>
      </template>
      <p v-if="saveError" class="node-block-error" role="alert">{{ saveError }}</p>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, ref, watch } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useAuthStore } from '../../stores/auth';
import { useHomeBlockedNodesStore } from '../../stores/homeBlockedNodes';
import { getErrorMessage } from '../../utils/errors';
import { homeBlockNodeLabel, toHomeBlockedCandidate, type HomeBlockedNode } from '../../utils/homeBlockedNodes';
import { showToast } from '../../utils/toast';
import type { DiscoveryEntity } from '../../types/discovery';
import AppButton from '../common/AppButton.vue';

const auth = useAuthStore();
const blocked = useHomeBlockedNodesStore();
const query = ref('');
const searchType = ref<'nodes' | 'apk'>('nodes');
const results = ref<HomeBlockedNode[]>([]);
const selectableResults = computed(() => results.value.filter(node => !blocked.nodes.some(item => item.id === node.id)));
const searching = ref(false);
const searchError = ref('');
const saveError = ref('');
let revision = 0;

watch([query, searchType, () => auth.user?.uid], (_, __, onCleanup) => {
  revision += 1;
  results.value = [];
  searchError.value = '';
  saveError.value = '';
  searching.value = false;
  if (!query.value.trim() || !auth.isLoggedIn) return;
  searching.value = true;
  const timer = setTimeout(() => { void search(); }, 250);
  onCleanup(() => clearTimeout(timer));
});
onActivated(() => { void blocked.load(); });
onBeforeUnmount(() => { revision += 1; });

async function search() {
  const text = query.value.trim();
  if (!text || !auth.isLoggedIn) return;
  const current = ++revision;
  searchError.value = '';
  searching.value = true;
  try {
    const result = searchType.value === 'apk'
      ? await CoolapkTauriAPI.searchByType({ searchType: 'apk', query: text })
      : await CoolapkTauriAPI.searchRatingTargets(text);
    if (current !== revision) return;
    if (result?.code !== 200 || !Array.isArray(result.data)) throw new Error(result?.message || '搜索节点失败');
    const rows: DiscoveryEntity[] = result.data;
    const nodes = new Map<string, HomeBlockedNode>();
    for (const row of rows.flatMap(row => Array.isArray(row?.entities) && row.entities.length ? row.entities : row ? [row] : [])) {
      const node = toHomeBlockedCandidate(row);
      if (node) nodes.set(node.id, node);
    }
    results.value = [...nodes.values()];
  } catch (failure) {
    if (current === revision) searchError.value = getErrorMessage(failure, '搜索节点失败');
  } finally {
    if (current === revision) searching.value = false;
  }
}

async function setBlocked(node: HomeBlockedNode, next: boolean) {
  saveError.value = '';
  try {
    if (await blocked.setBlocked(node, next)) showToast(next ? '已屏蔽节点' : '已解除屏蔽', 'success');
  } catch (failure) {
    saveError.value = getErrorMessage(failure, '更新节点屏蔽失败');
  }
}
</script>

<style scoped>
.node-block-settings { display: grid; gap: 10px; }
.node-block-settings h4 { color: var(--text-primary); font-size: var(--font-size-title-sm); font-weight: 600; }
.node-block-caption { color: var(--text-secondary); font-size: 13px; }
.node-block-search, .node-block-row, .node-block-status { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.node-block-search :is(input, select) { min-height: 42px; min-width: 0; background: var(--background); border: 1px solid var(--border); border-radius: var(--radius-control); padding: 6px 8px; color: var(--text-primary); font-size: 16px; }
.node-block-search input { flex: 1; }
.node-block-search :is(input, select):focus-visible { outline: 2px solid var(--brand-primary); }
.node-block-row { min-height: 48px; padding: 4px 0; border-bottom: 1px solid var(--border-light); }
.node-block-row strong { display: block; overflow-wrap: anywhere; font-size: 14px; }
.node-block-row small { color: var(--text-secondary); font-size: 12px; }
.node-block-error { color: var(--danger, #c13030); }
</style>
