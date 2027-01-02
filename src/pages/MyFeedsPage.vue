<template>
  <div v-pull-refresh="{ refresh: refreshMobilePage, disabled: mobileRefreshBusy || !authStore.isLoggedIn }" :data-reading-scroll="!embedded ? '' : undefined" :class="['page-container', { 'is-embedded': embedded }]" class="custom-scrollbar" @scroll.passive="handleScroll">
    <div v-if="!embedded" class="page-header">
      <div class="header-main">
        <div class="header-titles">
          <h2 class="page-title"><i class="fas fa-stream icon"></i> 我的动态</h2>
          <span class="page-subtitle">同步酷安账号发布过的动态</span>
        </div>
        <div class="header-actions">
          <button
            v-if="authStore.isLoggedIn"
            type="button"
            class="header-filter-btn"
            :class="{ 'is-open': isFilterOpen, 'is-active': filtersActive }"
            :aria-expanded="isFilterOpen"
            aria-label="筛选我的动态"
            title="筛选我的动态"
            @click="toggleFilterPanel"
          >
            <i class="fas fa-search" aria-hidden="true"></i>
            <span v-if="filtersActive" class="header-filter-dot" aria-hidden="true"></span>
          </button>
          <AppButton v-if="authStore.isLoggedIn" variant="secondary" size="sm" icon="fas fa-sync-alt" :loading="loading" @click="load(true)">刷新</AppButton>
        </div>
      </div>
    </div>

    <DemoLoginState v-if="authStore.isWebDemo && !authStore.isLoggedIn" />
    <div v-else-if="!authStore.isLoggedIn" class="empty-wrapper">
      <EmptyState title="登录后查看我的动态" description="登录酷安账号后，此处会读取真实的动态记录" />
      <AppButton variant="primary" size="sm" @click="authStore.openLoginModal()">立即登录</AppButton>
    </div>
    <template v-else>
      <div v-if="isFilterOpen" class="my-feed-filters" role="region" aria-label="筛选我的动态">
        <div class="filter-row">
          <span class="filter-label">类型</span>
          <div class="filter-chips" role="group" aria-label="按类型筛选">
            <button
              v-for="opt in contentTypeOptions"
              :key="opt.value"
              type="button"
              class="filter-chip"
              :class="{ 'is-active': contentType === opt.value }"
              :aria-pressed="contentType === opt.value"
              @click="contentType = opt.value"
            >{{ opt.label }}</button>
          </div>
        </div>

        <div class="filter-row">
          <span class="filter-label">可见范围</span>
          <div class="filter-chips" role="group" aria-label="按可见范围筛选">
            <button
              v-for="opt in visibilityOptions"
              :key="opt.value"
              type="button"
              class="filter-chip"
              :class="{ 'is-active': visibility === opt.value }"
              :aria-pressed="visibility === opt.value"
              @click="visibility = opt.value"
            >{{ opt.label }}</button>
          </div>
        </div>

        <div class="filter-row filter-row-date">
          <span class="filter-label">发布日期</span>
          <div class="filter-date-range">
            <input v-model="fromDate" type="date" aria-label="起始日期" />
            <span class="filter-date-sep" aria-hidden="true">至</span>
            <input v-model="untilDate" type="date" aria-label="结束日期" />
          </div>
          <div class="filter-actions">
            <span v-if="filtersActive" class="filter-count">匹配 {{ visibleItems.length }} / {{ items.length }} 条</span>
            <AppButton v-if="filtersActive" size="sm" variant="ghost" @click="resetFilters">重置</AppButton>
            <AppButton size="sm" variant="ghost" @click="setFilterOpen(false)">收起</AppButton>
          </div>
        </div>
      </div>

      <div v-else-if="filtersActive" class="my-feed-active-bar">
        <span class="active-filter-text">
          <i class="fas fa-filter" aria-hidden="true"></i>
          <span>{{ activeFilterSummary }} · 匹配 {{ visibleItems.length }} / {{ items.length }} 条</span>
        </span>
        <div class="active-filter-actions">
          <button type="button" class="active-filter-btn" @click="setFilterOpen(true)">调整</button>
          <button type="button" class="active-filter-btn is-reset" @click="resetFilters">清除</button>
        </div>
      </div>
      <LoadingState v-if="loading && items.length === 0" text="正在读取动态记录..." />
      <ErrorState v-else-if="error && items.length === 0" title="加载动态记录失败" :message="error" @retry="load(true)" />
      <EmptyState v-else-if="!items.length" title="暂无动态记录" description="你发布过的动态会出现在这里" />
      <div v-else class="feed-list">
        <EmptyState v-if="!visibleItems.length" title="已加载的动态中暂无符合条件的内容" />
        <FeedCard v-for="(item, index) in visibleItems" :key="item.id || item.entityId || index" :feed="item" :profile-uid="authStore.user?.uid" @pin-changed="handlePinChanged" @deleted="removeItem" />
        <div class="pagination-footer">
          <LoadingState v-if="loadingMore" text="正在加载更多..." />
          <button v-else-if="loadMoreError" class="retry-inline" @click="retryLoadMore">加载失败，点击重试</button>
          <button v-else-if="filtersActive && !noMore" class="retry-inline" @click="load()">加载更早的动态</button>
          <div v-else-if="noMore" class="no-more">已加载全部动态记录</div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import DemoLoginState from '../components/common/DemoLoginState.vue';
import { vPullRefresh } from '../directives/pullRefresh';
import { computed, onMounted, ref, watch } from 'vue';
import FeedCard from '../components/feed/FeedCard.vue';
import AppButton from '../components/common/AppButton.vue';
import LoadingState from '../components/common/LoadingState.vue';
import EmptyState from '../components/common/EmptyState.vue';
import ErrorState from '../components/common/ErrorState.vue';
import { CoolapkTauriAPI } from '../api/coolapk';
import { useAuthStore } from '../stores/auth';
import { getFeedVideo } from '../utils/feedMedia';
import { getFeedInteractionType } from '../utils/feedInteractions';
import { isQuestionFeedEntity } from '../utils/question';
import { isAnswerSearchEntity } from '../utils/searchEntities';

const authStore = useAuthStore();
const props = withDefaults(defineProps<{ embedded?: boolean; filterOpen?: boolean }>(), {
  embedded: false,
  filterOpen: undefined,
});
const emit = defineEmits<{
  (e: 'update:filterOpen', value: boolean): void;
  (e: 'update:filtersActive', value: boolean): void;
}>();
const localFilterOpen = ref(false);
const isFilterOpen = computed(() => props.filterOpen !== undefined ? props.filterOpen : localFilterOpen.value);
function setFilterOpen(next: boolean) {
  localFilterOpen.value = next;
  emit('update:filterOpen', next);
}
function toggleFilterPanel() {
  setFilterOpen(!isFilterOpen.value);
}

const contentTypeOptions = [
  { value: 'all', label: '全部' },
  { value: 'feed', label: '动态' },
  { value: 'article', label: '图文' },
  { value: 'video', label: '视频' },
  { value: 'question', label: '问答' },
  { value: 'other', label: '其他' },
] as const;
const visibilityOptions = [
  { value: 'all', label: '全部' },
  { value: 'public', label: '所有人可见' },
  { value: 'private', label: '仅自己可见' },
] as const;
const items = ref<any[]>([]);
const page = ref(1);
const loading = ref(false);
const loadingMore = ref(false);
const noMore = ref(false);
const error = ref('');
// 翻页（加载更多）失败单独呈现：列表级 error 只表达首页加载失败。
const loadMoreError = ref('');
const contentType = ref('all'), visibility = ref('all'), fromDate = ref(''), untilDate = ref('');
const filtersActive = computed(() => contentType.value !== 'all' || visibility.value !== 'all' || Boolean(fromDate.value || untilDate.value));
watch(filtersActive, (active) => emit('update:filtersActive', active), { immediate: true });

const activeFilterSummary = computed(() => {
  const parts: string[] = [];
  if (contentType.value !== 'all') parts.push(contentTypeOptions.find(o => o.value === contentType.value)?.label || contentType.value);
  if (visibility.value !== 'all') parts.push(visibilityOptions.find(o => o.value === visibility.value)?.label || visibility.value);
  if (fromDate.value || untilDate.value) parts.push(`${fromDate.value || '不限'} ~ ${untilDate.value || '至今'}`);
  return parts.join(' · ');
});

function feedKind(item: any) {
  const type = getFeedInteractionType(item).toLowerCase();
  if (type === 'feedarticle' || type === 'article' || Number(item?.isHtmlArticle ?? item?.is_html_article) === 1) return 'article';
  if (type === 'feedvideo' || type === 'video' || getFeedVideo(item)) return 'video';
  if (isQuestionFeedEntity(item) || isAnswerSearchEntity(item)) return 'question';
  return type === 'feed' || type === 'feedtext' ? 'feed' : 'other';
}

const visibleItems = computed(() => {
  const from = fromDate.value ? new Date(fromDate.value + 'T00:00:00').getTime() : 0;
  const end = untilDate.value ? new Date(untilDate.value + 'T00:00:00') : null;
  if (end) end.setDate(end.getDate() + 1);
  return items.value.filter(item => {
    if (contentType.value !== 'all' && feedKind(item) !== contentType.value) return false;
    const publication = Number(item?.publishStatus ?? item?.publish_status ?? 0);
    if ((visibility.value === 'private' && publication !== 1) || (visibility.value === 'public' && publication !== 0)) return false;
    if (from || end) {
      // 日期控件使用本地时间，结束日期按下一天的零点计算。
      const recorded = Number(item?.dateline || item?.created_at || 0);
      const time = recorded > 1e12 ? recorded : recorded * 1000;
      if (!time || time < from || (end && time >= end.getTime())) return false;
    }
    return true;
  });
});

function resetFilters() { contentType.value = 'all'; visibility.value = 'all'; fromDate.value = ''; untilDate.value = ''; }

async function retryLoadMore() {
  if (loadMoreError.value) {
    loadMoreError.value = '';
    await load(false);
  }
}

async function load(refresh = false) {
  if (!authStore.user?.uid || loading.value || loadingMore.value) return;
  if (refresh) {
    page.value = 1;
    noMore.value = false;
    items.value = [];
    error.value = '';
    loading.value = true;
  } else {
    if (noMore.value) return;
    loadingMore.value = true;
    loadMoreError.value = '';
  }
  try {
    const res = await CoolapkTauriAPI.getUserFeeds(String(authStore.user.uid), page.value, 'feed');
    const incoming = Array.isArray(res?.data) ? res.data : [];
    if (!incoming.length) noMore.value = true;
    else {
      const seen = new Set(items.value.map(dedupeKey).filter((k): k is string => k !== null));
      items.value.push(...incoming.filter((item: any) => { const k = dedupeKey(item); return k === null || !seen.has(k); }));
      page.value++;
    }
  } catch (err: any) {
    const message = err?.message || '加载失败，请检查网络';
    if (loadingMore.value) loadMoreError.value = message;
    else error.value = message;
  } finally {
    loading.value = false;
    loadingMore.value = false;
  }
}

// 与 HistoryPage 口径一致：无稳定键（id/entityId 均缺失）的条目不参与去重，也不生成 "undefined" 键。
function dedupeKey(item: any): string | null {
  const k = item?.id ?? item?.entityId;
  if (k === undefined || k === null || k === '') return null;
  return String(k);
}

// 置顶/取消置顶由 FeedCard 原地更新该条目的 isStickTop 字段并自行 toast，
// 这里不再整表刷新，避免清空已加载分页与滚动位置。
function handlePinChanged() {}

function removeItem(id: string | number) {
  items.value = items.value.filter((item) => String(item.id) !== String(id));
}

function handleScroll(event: Event) {
  const target = event.target as HTMLElement;
  if (target.scrollTop + target.clientHeight >= target.scrollHeight - 180) void load(false);
}

watch(() => authStore.user?.uid, () => void load(true));
onMounted(() => { if (authStore.isLoggedIn) void load(true); });

// 移动端下拉刷新复用当前页面的数据加载，保留筛选与页面实例。
const mobileRefreshBusy = computed(() => loading.value || loadingMore.value);
async function refreshMobilePage() { await load(true); }
</script>

<style scoped>
.header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.header-filter-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  color: var(--text-secondary);
  font-size: 13.5px;
  cursor: pointer;
  transition: border-color var(--duration-fast) var(--ease-default), background var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}
.header-filter-btn:hover,
.header-filter-btn.is-open,
.header-filter-btn.is-active {
  border-color: var(--brand-primary);
  background: var(--brand-soft, rgba(15, 157, 88, 0.1));
  color: var(--brand-primary);
}
.header-filter-dot {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--brand-primary);
}
.my-feed-filters {
  width: 100%;
  box-sizing: border-box;
  margin: 0 0 12px;
  padding: 12px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: var(--surface);
  border-bottom: 1px solid var(--border-light, var(--border));
  font-size: 13px;
}
.page-container:not(.is-embedded) .my-feed-filters {
  max-width: var(--feed-max-width);
  margin: 0 auto 14px;
  border: 1px solid var(--border-light, var(--border));
  border-radius: 12px;
}
.filter-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
}
.filter-label {
  width: 56px;
  flex-shrink: 0;
  font-size: 12.5px;
  color: var(--text-secondary);
  white-space: nowrap;
}
.filter-chips {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  flex: 1;
  min-width: 0;
}
.filter-chip {
  height: 28px;
  padding: 0 11px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: var(--background-secondary);
  color: var(--text-secondary);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default), border-color var(--duration-fast) var(--ease-default);
}
.filter-chip:hover {
  color: var(--text-primary);
  background: var(--surface-hover);
}
.filter-chip.is-active {
  background: var(--brand-soft, rgba(15, 157, 88, 0.12));
  border-color: var(--brand-primary);
  color: var(--brand-primary);
}
.filter-row-date {
  padding-top: 2px;
}
.filter-date-range {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.filter-date-sep {
  font-size: 12px;
  color: var(--text-tertiary);
}
.my-feed-filters input[type="date"] {
  height: 30px;
  box-sizing: border-box;
  border: 1px solid var(--border);
  border-radius: 8px;
  color: var(--text-primary);
  background: var(--background-secondary);
  padding: 0 8px;
  font-size: 12.5px;
  outline: none;
  color-scheme: light;
  transition: border-color var(--duration-fast) var(--ease-default), box-shadow var(--duration-fast) var(--ease-default);
}
:global([data-theme="dark"] .my-feed-filters input[type="date"]) {
  color-scheme: dark;
}
.my-feed-filters input[type="date"]:focus {
  border-color: var(--brand-primary);
  box-shadow: 0 0 0 2px var(--brand-soft, rgba(15, 157, 88, 0.12));
}
.filter-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}
.filter-count {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--brand-soft, rgba(15, 157, 88, 0.12));
  color: var(--brand-primary);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
}
.my-feed-active-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 14px;
  background: var(--surface);
  border-bottom: 1px solid var(--border-light, var(--border));
  font-size: 12.5px;
  color: var(--text-secondary);
}
.page-container:not(.is-embedded) .my-feed-active-bar {
  max-width: var(--feed-max-width);
  margin: 0 auto 12px;
  border: 1px solid var(--border-light, var(--border));
  border-radius: 10px;
}
.active-filter-text {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.active-filter-text i {
  color: var(--brand-primary);
  font-size: 11.5px;
  flex-shrink: 0;
}
.active-filter-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.active-filter-btn {
  border: 0;
  background: transparent;
  padding: 2px 6px;
  border-radius: 6px;
  color: var(--brand-primary);
  font-size: 12.5px;
  cursor: pointer;
}
.active-filter-btn:hover {
  background: var(--brand-soft, rgba(15, 157, 88, 0.1));
}
.active-filter-btn.is-reset {
  color: var(--text-secondary);
}
.active-filter-btn.is-reset:hover {
  background: var(--surface-hover);
  color: var(--text-primary);
}
@media (max-width: 720px) {
  .my-feed-filters {
    padding: 10px 12px;
    gap: 8px;
  }
  .filter-label {
    width: auto;
  }
  .filter-row {
    align-items: flex-start;
    flex-direction: column;
    gap: 6px;
  }
  .filter-date-range {
    width: 100%;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  }
  .my-feed-filters input[type="date"] {
    width: 100%;
    height: 34px;
  }
  .filter-actions {
    width: 100%;
    justify-content: flex-end;
    margin-left: 0;
    padding-top: 4px;
    border-top: 1px solid var(--border-light, var(--border));
  }
}
.page-container { width: 100%; height: 100%; overflow-y: auto; padding: var(--space-5); box-sizing: border-box; }
.page-container.is-embedded { height: auto; overflow: visible; padding: 0; }
.page-header { margin-bottom: var(--space-5); }
.header-main { display: flex; align-items: center; justify-content: space-between; gap: var(--space-4); }
.header-titles { display: flex; flex-direction: column; gap: 4px; }
.page-title { margin: 0; display: flex; align-items: center; gap: var(--space-3); color: var(--text-primary); font-size: var(--font-size-title-lg); }
.page-title .icon { color: var(--brand-primary); }
.page-subtitle { color: var(--text-tertiary); font-size: var(--font-size-sub); }
.feed-list { width: min(100%, var(--feed-max-width)); margin: 0 auto; }
.empty-wrapper { display: flex; flex-direction: column; align-items: center; gap: var(--space-4); padding: var(--space-10) 0; }
.pagination-footer { padding: var(--space-5) 0; text-align: center; }
.no-more { color: var(--text-tertiary); font-size: var(--font-size-caption); }
.retry-inline { border: 0; background: transparent; color: var(--brand-primary); cursor: pointer; font-size: var(--font-size-caption); }
</style>
