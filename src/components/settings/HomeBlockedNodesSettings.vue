<template>
  <div class="setting-group node-block-settings" :aria-busy="blocked.loading || !!blocked.saving">
    <div class="node-group-header">
      <h4 class="group-title">首页节点屏蔽</h4>
      <span v-if="auth.isLoggedIn && blocked.nodes.length" class="node-count-badge">
        已屏蔽 {{ blocked.nodes.length }}
      </span>
    </div>
    <p class="row-sub node-block-caption">屏蔽的数码、话题和应用会从首页头条与热榜中隐藏，并同步至当前酷安账号。</p>

    <div v-if="!auth.isLoggedIn" class="node-notice-card">
      <div class="row-info">
        <span class="row-label">登录后管理首页节点屏蔽</span>
        <span class="row-sub">支持搜索并按数码、话题或应用维度云端屏蔽首页推荐内容</span>
      </div>
      <AppButton v-if="!auth.isWebDemo" size="sm" @click="auth.openLoginModal()">登录</AppButton>
    </div>

    <template v-else>
      <div v-if="blocked.loading" class="node-loading">
        <LoadingState text="正在读取已屏蔽节点..." />
      </div>

      <div v-else-if="blocked.error" class="node-alert is-error" role="alert">
        <i class="fas fa-exclamation-circle" aria-hidden="true"></i>
        <span class="node-alert-text">{{ blocked.error }}</span>
        <AppButton size="sm" variant="secondary" @click="blocked.load()">重试</AppButton>
      </div>

      <template v-else>
        <div v-if="blocked.nodes.length" class="blocked-node-chips">
          <span v-for="node in blocked.nodes" :key="node.id" class="blocked-node-chip">
            <span :class="['node-kind-pill', nodeKindClass(node.id)]">{{ homeBlockNodeLabel(node.id) }}</span>
            <span class="blocked-node-name" :title="node.title">{{ node.title }}</span>
            <button
              type="button"
              class="blocked-node-remove"
              :disabled="!!blocked.saving"
              :title="`解除屏蔽 ${node.title}`"
              :aria-label="`解除屏蔽 ${node.title}`"
              @click="setBlocked(node, false)"
            >
              <i :class="blocked.saving === node.id ? 'fas fa-circle-notch fa-spin' : 'fas fa-times'" aria-hidden="true"></i>
            </button>
          </span>
        </div>
        <p v-else class="tray-tip">
          <i class="fas fa-info-circle" aria-hidden="true"></i>
          <span>暂无已屏蔽节点，可在下方搜索数码、话题或应用后添加屏蔽。</span>
        </p>

        <div class="node-block-search">
          <span class="select-wrap">
            <select v-model="searchType" class="select-control" aria-label="节点类型">
              <option value="nodes">数码和话题</option>
              <option value="product">仅数码</option>
              <option value="feedTopic">仅话题</option>
              <option value="apk">仅应用</option>
            </select>
            <i class="fas fa-chevron-down select-arrow" aria-hidden="true"></i>
          </span>
          <div class="search-input-wrap">
            <i class="fas fa-search search-input-icon" aria-hidden="true"></i>
            <input
              v-model="query"
              type="text"
              class="search-input"
              aria-label="搜索要屏蔽的节点"
              :placeholder="searchPlaceholder"
              @keydown.esc="query = ''"
            />
            <button
              v-if="query"
              type="button"
              class="search-clear-btn"
              title="清空搜索"
              aria-label="清空搜索"
              @click="query = ''"
            >
              <i class="fas fa-times" aria-hidden="true"></i>
            </button>
          </div>
        </div>

        <div v-if="query.trim()" class="node-results-panel">
          <div class="node-results-header">
            <span class="node-results-status" role="status">
              <template v-if="searching">正在搜索「{{ query.trim() }}」...</template>
              <template v-else-if="searchError">搜索失败</template>
              <template v-else-if="!results.length">未找到匹配的节点</template>
              <template v-else-if="!selectableResults.length">匹配的 {{ results.length }} 个节点均已屏蔽</template>
              <template v-else>可屏蔽节点（{{ selectableResults.length }}）</template>
            </span>
            <button type="button" class="node-results-clear" @click="query = ''">清空</button>
          </div>

          <div v-if="searching" class="node-results-state">
            <LoadingState text="正在搜索节点..." />
          </div>
          <div v-else-if="searchError" class="node-alert is-error node-results-alert" role="alert">
            <i class="fas fa-exclamation-circle" aria-hidden="true"></i>
            <span class="node-alert-text">{{ searchError }}</span>
            <AppButton size="sm" variant="secondary" @click="search">重试</AppButton>
          </div>
          <div v-else-if="selectableResults.length" class="node-results-list custom-scrollbar">
            <div v-for="node in selectableResults" :key="node.id" class="node-block-row">
              <div class="node-row-info">
                <span :class="['node-kind-pill', nodeKindClass(node.id)]">{{ homeBlockNodeLabel(node.id) }}</span>
                <strong class="node-row-title">{{ node.title }}</strong>
              </div>
              <AppButton
                variant="soft"
                size="sm"
                :loading="blocked.saving === node.id"
                :disabled="!!blocked.saving"
                @click="setBlocked(node, true)"
              >
                屏蔽
              </AppButton>
            </div>
          </div>
        </div>
      </template>

      <div v-if="saveError" class="node-alert is-error" role="alert">
        <i class="fas fa-exclamation-circle" aria-hidden="true"></i>
        <span class="node-alert-text">{{ saveError }}</span>
      </div>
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
import LoadingState from '../common/LoadingState.vue';

const auth = useAuthStore();
const blocked = useHomeBlockedNodesStore();
const query = ref('');
const searchType = ref<'nodes' | 'product' | 'feedTopic' | 'apk'>('nodes');
const searchPlaceholder = computed(() => {
  if (searchType.value === 'apk') return '搜索要屏蔽的应用名称...';
  if (searchType.value === 'product') return '搜索要屏蔽的数码产品...';
  if (searchType.value === 'feedTopic') return '搜索要屏蔽的话题名称...';
  return '搜索要屏蔽的数码或话题...';
});
const results = ref<HomeBlockedNode[]>([]);
const selectableResults = computed(() => results.value.filter(node => !blocked.nodes.some(item => item.id === node.id)));
const searching = ref(false);
const searchError = ref('');
const saveError = ref('');
let revision = 0;

function nodeKindClass(id: string) {
  return id.startsWith('7') ? 'is-product' : id.startsWith('3') ? 'is-topic' : 'is-app';
}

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

function extractCandidates(result: any): HomeBlockedNode[] {
  if (result?.code !== 200 || !Array.isArray(result.data)) {
    throw new Error(result?.message || '搜索节点失败');
  }
  const rows: DiscoveryEntity[] = result.data;
  const nodes: HomeBlockedNode[] = [];
  for (const row of rows.flatMap(item => Array.isArray(item?.entities) && item.entities.length ? item.entities : item ? [item] : [])) {
    const node = toHomeBlockedCandidate(row);
    if (node) nodes.push(node);
  }
  return nodes;
}

async function search() {
  const text = query.value.trim();
  if (!text || !auth.isLoggedIn) return;
  const current = ++revision;
  searchError.value = '';
  searching.value = true;
  try {
    const lists: HomeBlockedNode[][] = [];
    if (searchType.value === 'nodes') {
      // 同时检索数码与全部话题，避免仅走点评搜索导致非点评话题（如兴趣小组、日常话题）搜不到。
      const settled = await Promise.allSettled([
        CoolapkTauriAPI.searchByType({ searchType: 'product', query: text }),
        CoolapkTauriAPI.searchByType({ searchType: 'feedTopic', query: text }),
      ]);
      if (current !== revision) return;
      let lastFailure: unknown = null;
      for (const entry of settled) {
        if (entry.status === 'fulfilled') {
          try { lists.push(extractCandidates(entry.value)); }
          catch (err) { lastFailure = err; }
        } else {
          lastFailure = entry.reason;
        }
      }
      if (!lists.length) throw lastFailure || new Error('搜索节点失败');
    } else {
      const result = await CoolapkTauriAPI.searchByType({ searchType: searchType.value, query: text });
      if (current !== revision) return;
      lists.push(extractCandidates(result));
    }
    const merged = new Map<string, HomeBlockedNode>();
    const lowerText = text.toLowerCase();
    for (const list of lists) {
      for (const node of list) {
        if (node.title.toLowerCase() === lowerText && !merged.has(node.id)) merged.set(node.id, node);
      }
    }
    const maxLen = lists.reduce((max, list) => Math.max(max, list.length), 0);
    for (let i = 0; i < maxLen; i += 1) {
      for (const list of lists) {
        const node = list[i];
        if (node && !merged.has(node.id)) merged.set(node.id, node);
      }
    }
    results.value = [...merged.values()];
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
.node-block-settings {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
}

.node-group-header {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.group-title {
  margin: 0;
  font-size: var(--font-size-title-sm);
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
}

.node-count-badge {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 8px;
  border-radius: var(--radius-pill);
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-size: 11.5px;
  font-weight: var(--font-weight-semibold);
  font-variant-numeric: tabular-nums;
}

.row-info {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1 1 200px;
  min-width: 0;
}

.row-label {
  font-size: var(--font-size-sub);
  font-weight: var(--font-weight-medium);
  color: var(--text-primary);
}

.row-sub {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.node-block-caption {
  margin: -4px 0 0;
}

.node-notice-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  flex-wrap: wrap;
  padding: 14px 16px;
  background: var(--background);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
}

.node-loading {
  padding: 16px 0;
}

.node-alert {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-radius: var(--radius-control);
  font-size: var(--font-size-caption);
  line-height: 1.5;
}

.node-alert.is-error {
  background: rgba(240, 68, 68, 0.08);
  border: 1px solid rgba(240, 68, 68, 0.24);
  color: var(--danger);
}

.node-alert-text {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.blocked-node-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.blocked-node-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 4px 6px 4px 8px;
  border-radius: var(--radius-pill);
  background: var(--background);
  border: 1px solid var(--border);
  color: var(--text-primary);
  font-size: var(--font-size-caption);
}

.blocked-node-name {
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: var(--font-weight-medium);
}

.blocked-node-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  color: var(--text-tertiary);
  font-size: 11px;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}

.blocked-node-remove:hover:not(:disabled) {
  background: rgba(240, 68, 68, 0.12);
  color: var(--danger);
}

.blocked-node-remove:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.tray-tip {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  line-height: 1.5;
  margin: 0;
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
}

.tray-tip i {
  margin-top: 2px;
  flex-shrink: 0;
}

.node-block-search {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.select-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex: 0 0 132px;
  max-width: 100%;
}

.select-control {
  appearance: none;
  -webkit-appearance: none;
  width: 100%;
  height: 36px;
  padding: 0 32px 0 12px;
  background-color: var(--background);
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  font-size: var(--font-size-sub);
  color: var(--text-primary);
  cursor: pointer;
  outline: none;
  transition: border-color var(--duration-fast) var(--ease-default),
              background-color var(--duration-fast) var(--ease-default),
              box-shadow var(--duration-fast) var(--ease-default);
}

.select-control:hover {
  border-color: var(--text-tertiary);
}

.select-control:focus {
  border-color: var(--brand-primary);
  background-color: var(--surface);
  box-shadow: 0 0 0 3px var(--brand-soft);
}

.select-control option {
  background-color: var(--surface);
  color: var(--text-primary);
}

.select-arrow {
  position: absolute;
  right: 11px;
  font-size: 11px;
  color: var(--text-tertiary);
  pointer-events: none;
}

.search-input-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1 1 220px;
  min-width: 0;
  height: 36px;
  padding: 0 10px 0 12px;
  background: var(--background);
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  transition: border-color var(--duration-fast) var(--ease-default),
              background-color var(--duration-fast) var(--ease-default),
              box-shadow var(--duration-fast) var(--ease-default);
}

.search-input-wrap:hover {
  border-color: var(--text-tertiary);
}

.search-input-wrap:focus-within {
  background: var(--surface);
  border-color: var(--brand-primary);
  box-shadow: 0 0 0 3px var(--brand-soft);
}

.search-input-icon {
  color: var(--text-tertiary);
  font-size: 13px;
  flex-shrink: 0;
}

.search-input {
  flex: 1;
  min-width: 0;
  width: 100%;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text-primary);
  font-size: var(--font-size-sub);
}

.search-input::placeholder {
  color: var(--text-tertiary);
}

.search-clear-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  color: var(--text-tertiary);
  font-size: 11px;
  flex-shrink: 0;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}

.search-clear-btn:hover {
  background: var(--surface-hover);
  color: var(--text-primary);
}

.node-results-panel {
  background: var(--background);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  overflow: hidden;
}

.node-results-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--border-light);
  background: var(--background-secondary);
}

.node-results-status {
  font-size: 12px;
  color: var(--text-secondary);
  font-weight: var(--font-weight-medium);
}

.node-results-clear {
  font-size: 12px;
  color: var(--text-tertiary);
  padding: 2px 6px;
  border-radius: var(--radius-xs);
  transition: color var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default);
}

.node-results-clear:hover {
  color: var(--brand-primary);
  background: var(--surface-hover);
}

.node-results-state {
  padding: 18px 12px;
}

.node-results-alert {
  margin: 10px 12px;
}

.node-results-list {
  max-height: 280px;
  overflow-y: auto;
  background: var(--surface);
}

.node-block-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 46px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--border-light);
  transition: background-color var(--duration-fast) var(--ease-default);
}

.node-block-row:last-child {
  border-bottom: 0;
}

.node-block-row:hover {
  background: var(--surface-hover);
}

.node-row-info {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
}

.node-row-title {
  font-size: var(--font-size-sub);
  font-weight: var(--font-weight-medium);
  color: var(--text-primary);
  overflow-wrap: anywhere;
}

.node-kind-pill {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 7px;
  border-radius: var(--radius-xs);
  font-size: 11px;
  font-weight: var(--font-weight-semibold);
  line-height: 1;
  flex-shrink: 0;
}

.node-kind-pill.is-product {
  background: var(--brand-soft);
  color: var(--brand-primary);
}

.node-kind-pill.is-topic {
  background: var(--background-secondary);
  color: var(--text-secondary);
  border: 1px solid var(--border-light);
}

.node-kind-pill.is-app {
  background: rgba(47, 128, 237, 0.12);
  color: var(--info);
}

@media (max-width: 600px) {
  .select-wrap {
    flex: 1 1 100%;
  }
  .select-control,
  .search-input-wrap {
    height: 40px;
  }
}
</style>
