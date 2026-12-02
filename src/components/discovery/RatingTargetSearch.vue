<template>
  <section class="rating-search-results" aria-label="点评对象搜索结果" :aria-busy="loading">
    <div class="rating-search-header">
      <div class="rating-search-summary">
        <span class="rating-search-title">搜索「{{ query }}」</span>
        <span v-if="!loading && items.length" class="rating-search-count">已加载 {{ items.length }} 项</span>
      </div>
      <AppButton variant="ghost" size="sm" @click="emit('clear')">返回广场</AppButton>
    </div>

    <div v-if="loading && !items.length" class="rating-search-state-card">
      <LoadingState text="正在搜索点评对象..." />
    </div>
    <div v-else-if="error && !items.length" class="rating-search-state-card">
      <ErrorState title="搜索失败" :message="error" @retry="loadMore" />
    </div>
    <div v-else-if="!items.length && !hasMore" class="rating-search-state-card">
      <EmptyState title="未找到对应的点评对象" description="试试更换产品型号或话题名称关键词" />
    </div>
    <template v-else>
      <div class="rating-search-card">
        <RouterLink v-for="item in items" :key="item.path" class="rating-search-row" :to="item.path">
          <div class="rating-search-thumb">
            <AppImage v-if="item.logo" :src="item.logo" fit="contain" class="rating-search-image" />
            <span v-else class="rating-search-placeholder">
              <i :class="item.kind === 'product' ? 'fas fa-mobile-screen-button' : 'fas fa-hashtag'" aria-hidden="true"></i>
            </span>
          </div>
          <div class="rating-search-copy">
            <strong class="rating-search-name">{{ item.title }}</strong>
            <div class="rating-search-meta">
              <span :class="['rating-kind-badge', `is-${item.kind}`]">{{ item.kind === 'product' ? '数码' : '话题' }}</span>
              <span class="rating-search-hint">查看评分与酷友点评</span>
            </div>
          </div>
          <span class="rating-search-action">
            <span class="rating-search-go">去查看</span>
            <i class="fas fa-chevron-right" aria-hidden="true"></i>
          </span>
        </RouterLink>
      </div>

      <div v-if="loading && items.length" class="rating-search-more-wrap">
        <LoadingState text="正在加载更多..." />
      </div>
      <div v-else-if="error && items.length" class="rating-search-more-wrap">
        <span class="rating-search-inline-error">{{ error }}</span>
        <AppButton variant="secondary" size="sm" @click="loadMore">重试</AppButton>
      </div>
      <div v-else-if="items.length && hasMore" class="rating-search-more-wrap">
        <AppButton class="rating-search-more" variant="secondary" size="sm" @click="loadMore">加载更多</AppButton>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import type { DiscoveryEntity } from '../../types/discovery';
import { getEntityImage, resolveDiscoveryRoute } from '../../utils/discovery';
import { normalizeCoolapkRoute } from '../../utils/coolapkRoute';
import { getErrorMessage } from '../../utils/errors';
import AppButton from '../common/AppButton.vue';
import AppImage from '../common/AppImage.vue';
import EmptyState from '../common/EmptyState.vue';
import ErrorState from '../common/ErrorState.vue';
import LoadingState from '../common/LoadingState.vue';

interface RatingSearchItem {
  id: string;
  path: string;
  title: string;
  logo: string;
  kind: 'product' | 'topic';
}

const props = defineProps<{ query: string }>();
const emit = defineEmits<{ (e: 'clear'): void }>();

const items = ref<RatingSearchItem[]>([]);
const loading = ref(false);
const error = ref('');
const hasMore = ref(true);
let nextPage = 1;
let revision = 0;

watch(() => props.query, (_, __, onCleanup) => {
  revision += 1;
  nextPage = 1;
  items.value = [];
  hasMore.value = true;
  loading.value = true;
  error.value = '';
  const timer = setTimeout(() => {
    loading.value = false;
    void loadMore();
  }, 250);
  onCleanup(() => clearTimeout(timer));
}, { immediate: true });
onBeforeUnmount(() => { revision += 1; });

function ratingTarget(entity: DiscoveryEntity): { path: string; kind: 'product' | 'topic' } | null {
  const route = resolveDiscoveryRoute(entity);
  const native = route?.target && normalizeCoolapkRoute(route.target);
  if (!native) return null;
  if (/^\/product\/\d+(?:\?.*)?$/i.test(native)) return { path: native.split('?')[0] + '?tab=rating', kind: 'product' };
  if (/^\/topic\/[^/?#]+(?:\?.*)?$/i.test(native)) return { path: native.split('?')[0] + '?ratingDetail=1', kind: 'topic' };
  return null;
}

async function loadMore() {
  if (loading.value || !hasMore.value) return;
  const current = revision;
  const query = props.query;
  error.value = '';
  loading.value = true;
  try {
    const response = await CoolapkTauriAPI.searchRatingTargets(query, nextPage, items.value[0]?.id, items.value.at(-1)?.id);
    if (current !== revision) return;
    if (response?.code !== 200 || !Array.isArray(response.data)) throw new Error(response?.message || '点评搜索返回格式不正确');
    const rows: DiscoveryEntity[] = response.data;
    const seen = new Set(items.value.map(item => item.path));
    const next: RatingSearchItem[] = [];
    for (const entity of rows.flatMap(row => Array.isArray(row?.entities) && row.entities.length ? row.entities : row ? [row] : [])) {
      const target = ratingTarget(entity);
      if (!target || seen.has(target.path)) continue;
      seen.add(target.path);
      const title = String(entity.title || entity.entityTitle || entity.name || '');
      if (!title) continue;
      next.push({ id: String(entity.entityId || entity.id || ''), path: target.path, kind: target.kind, title, logo: getEntityImage(entity) });
    }
    items.value.push(...next);
    hasMore.value = next.length > 0;
    nextPage += 1;
  } catch (failure) {
    if (current === revision) error.value = getErrorMessage(failure, '搜索点评对象失败');
  } finally {
    if (current === revision) loading.value = false;
  }
}
</script>

<style scoped>
.rating-search-results {
  width: min(100%, 780px);
  margin: 0 auto;
  padding: 16px 20px 28px;
}

.rating-search-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.rating-search-summary {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex-wrap: wrap;
}

.rating-search-title {
  font-size: var(--font-size-sub);
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
  overflow-wrap: anywhere;
}

.rating-search-count {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border-radius: var(--radius-pill);
  background: var(--surface);
  border: 1px solid var(--border);
  color: var(--text-tertiary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.rating-search-state-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  padding: 24px 16px;
}

.rating-search-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  overflow: hidden;
}

.rating-search-row {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border-light);
  color: var(--text-primary);
  text-decoration: none;
  transition: background-color var(--duration-fast) var(--ease-default);
}

.rating-search-row:last-child {
  border-bottom: 0;
}

.rating-search-row:hover,
.rating-search-row:focus-visible {
  background: var(--surface-hover);
  text-decoration: none;
}

.rating-search-row:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: -2px;
}

.rating-search-thumb {
  width: 44px;
  height: 44px;
  flex: 0 0 44px;
  border-radius: 10px;
  border: 1px solid var(--border-light);
  background: var(--background);
  overflow: hidden;
  display: grid;
  place-items: center;
}

.rating-search-image {
  width: 100%;
  height: 100%;
}

.rating-search-placeholder {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-size: 16px;
}

.rating-search-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.rating-search-name {
  font-size: var(--font-size-sub);
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.rating-search-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.rating-kind-badge {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 7px;
  border-radius: var(--radius-xs);
  font-size: 11px;
  font-weight: var(--font-weight-semibold);
  line-height: 1;
}

.rating-kind-badge.is-product {
  background: var(--brand-soft);
  color: var(--brand-primary);
}

.rating-kind-badge.is-topic {
  background: var(--background-secondary);
  color: var(--text-secondary);
  border: 1px solid var(--border-light);
}

.rating-search-hint {
  font-size: 12px;
  color: var(--text-tertiary);
}

.rating-search-action {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  color: var(--text-tertiary);
  font-size: 12px;
  transition: color var(--duration-fast) var(--ease-default), transform var(--duration-fast) var(--ease-default);
}

.rating-search-row:hover .rating-search-action {
  color: var(--brand-primary);
  transform: translateX(2px);
}

.rating-search-more-wrap {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  margin-top: 14px;
}

.rating-search-inline-error {
  font-size: var(--font-size-caption);
  color: var(--danger);
}

@media (max-width: 600px) {
  .rating-search-results {
    padding: 12px;
  }

  .rating-search-row {
    padding: 10px 12px;
    gap: 12px;
  }

  .rating-search-go {
    display: none;
  }
}
</style>
