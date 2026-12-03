<template>
  <div v-pull-refresh="{ refresh: refreshMobilePage, disabled: mobileRefreshBusy || !authStore.isLoggedIn }" :class="['page-container', { 'is-embedded': embedded }]" class="custom-scrollbar" @scroll.passive="handleScroll">
    <div v-if="!embedded" class="page-header">
      <div class="header-main">
        <div class="header-titles">
          <h2 class="page-title"><i class="fas fa-stream icon"></i> 我的动态</h2>
          <span class="page-subtitle">同步酷安账号发布过的动态</span>
        </div>
        <AppButton v-if="authStore.isLoggedIn" variant="secondary" size="sm" icon="fas fa-sync-alt" :loading="loading" @click="load(true)">刷新</AppButton>
      </div>
    </div>

    <DemoLoginState v-if="authStore.isWebDemo && !authStore.isLoggedIn" />
    <div v-else-if="!authStore.isLoggedIn" class="empty-wrapper">
      <EmptyState title="登录后查看我的动态" description="登录酷安账号后，此处会读取真实的动态记录" />
      <AppButton variant="primary" size="sm" @click="authStore.openLoginModal()">立即登录</AppButton>
    </div>
    <template v-else>
      <div class="my-feed-filters" aria-label="筛选我的动态">
        <label>类型 <select v-model="contentType"><option value="all">全部</option><option value="feed">动态</option><option value="article">图文</option><option value="video">视频</option><option value="question">问答</option><option value="other">其他</option></select></label>
        <label>可见范围 <select v-model="visibility"><option value="all">全部</option><option value="public">所有人可见</option><option value="private">仅自己可见</option></select></label>
        <label>起始日期 <input v-model="fromDate" type="date" /></label>
        <label>结束日期 <input v-model="untilDate" type="date" /></label>
        <AppButton v-if="filtersActive" size="sm" variant="ghost" @click="resetFilters">清除筛选</AppButton>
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
const { embedded = false } = defineProps<{ embedded?: boolean }>();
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
.my-feed-filters { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; padding: 10px 12px; color: var(--text-secondary); font-size: 13px; }
.my-feed-filters label { display: flex; align-items: center; gap: 5px; }
.my-feed-filters input, .my-feed-filters select { min-height: 34px; max-width: 150px; border: 1px solid var(--border); border-radius: 6px; color: var(--text-primary); background: var(--surface); padding: 4px 6px; }
@media (pointer: coarse) { .my-feed-filters input, .my-feed-filters select { min-height: 40px; } }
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
