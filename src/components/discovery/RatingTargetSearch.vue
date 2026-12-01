<template>
  <section class="rating-search-results" aria-label="点评对象搜索结果" :aria-busy="loading">
    <RouterLink v-for="item in items" :key="item.path" class="rating-search-row" :to="item.path">
      <AppImage v-if="item.logo" :src="item.logo" fit="contain" class="rating-search-image" />
      <span v-else class="rating-search-image rating-search-placeholder"><i class="far fa-star" aria-hidden="true"></i></span>
      <strong>{{ item.title }}</strong>
      <i class="fas fa-chevron-right" aria-hidden="true"></i>
    </RouterLink>
    <LoadingState v-if="loading" text="正在搜索…" />
    <ErrorState v-else-if="error && !items.length" title="搜索失败" :message="error" @retry="loadMore" />
    <EmptyState v-else-if="!items.length && !hasMore" title="未找到对应的点评对象" />
    <AppButton v-else-if="items.length && hasMore" class="rating-search-more" variant="ghost" @click="loadMore">{{ error ? '重试' : '加载更多' }}</AppButton>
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

const props = defineProps<{ query: string }>();
const items = ref<{ id: string; path: string; title: string; logo: string }[]>([]);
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

function ratingPath(entity: DiscoveryEntity) {
  const route = resolveDiscoveryRoute(entity);
  const native = route?.target && normalizeCoolapkRoute(route.target);
  if (!native) return '';
  if (/^\/product\/\d+(?:\?.*)?$/i.test(native)) return native.split('?')[0] + '?tab=rating';
  if (/^\/topic\/[^/?#]+(?:\?.*)?$/i.test(native)) return native.split('?')[0] + '?ratingDetail=1';
  return '';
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
    const next = [];
    for (const entity of rows.flatMap(row => Array.isArray(row?.entities) && row.entities.length ? row.entities : row ? [row] : [])) {
      const path = ratingPath(entity);
      if (!path || seen.has(path)) continue;
      seen.add(path);
      const title = String(entity.title || entity.entityTitle || entity.name || '');
      if (!title) continue;
      next.push({ id: String(entity.entityId || entity.id || ''), path, title, logo: getEntityImage(entity) });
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
.rating-search-results { width: min(100%, 760px); margin: 0 auto; padding: 0 12px 12px; }
.rating-search-row { display: flex; align-items: center; gap: 12px; min-height: 60px; padding: 8px; border-bottom: 1px solid var(--border-light); color: var(--text-primary); }
.rating-search-row:hover, .rating-search-row:focus-visible { background: var(--surface-hover); }
.rating-search-row strong { flex: 1; min-width: 0; overflow-wrap: anywhere; font-size: 14px; }
.rating-search-row > i { color: var(--text-secondary); font-size: 12px; }
.rating-search-image { width: 40px; height: 40px; flex: 0 0 40px; border-radius: 8px; overflow: hidden; }
.rating-search-placeholder { display: grid; place-items: center; background: var(--surface-hover); color: var(--brand-primary); }
.rating-search-more { display: flex; margin: 12px auto; }
</style>
