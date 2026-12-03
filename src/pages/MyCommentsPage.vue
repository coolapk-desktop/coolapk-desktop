<template>
  <div v-pull-refresh="{ refresh: refreshMobilePage, disabled: mobileRefreshBusy || !authStore.isLoggedIn }" :class="['page-container', { 'is-embedded': embedded }]" class="custom-scrollbar" @scroll.passive="handleScroll">
    <div v-if="!embedded" class="page-header">
      <div class="header-main">
        <div class="header-titles">
          <h2 class="page-title"><i class="far fa-comment-dots icon"></i> 我的评论</h2>
          <span class="page-subtitle">{{ received ? '同步酷安账号收到的回复，点击可定位原楼层' : apkComments ? '查看发表在应用详情页的短评' : '同步酷安账号发布过的评论' }}</span>
        </div>
        <AppButton v-if="authStore.isLoggedIn" variant="secondary" size="sm" icon="fas fa-sync-alt" :loading="loading" @click="load(true)">刷新</AppButton>
      </div>
    </div>

    <div v-if="authStore.isLoggedIn" class="comment-list-bar">
      <div class="comment-list-switch" role="group" aria-label="评论记录">
        <button type="button" :aria-pressed="activeList === 'sent'" @click="selectList('sent')">
          <i class="far fa-paper-plane" aria-hidden="true"></i>
          <span>发出的评论</span>
        </button>
        <button type="button" :aria-pressed="activeList === 'received'" @click="selectList('received')">
          <i class="fas fa-reply" aria-hidden="true"></i>
          <span>收到的回复</span>
        </button>
        <button type="button" :aria-pressed="apkComments" @click="selectList('apk')">
          <i class="fas fa-cube" aria-hidden="true"></i>
          <span>应用评论</span>
        </button>
      </div>
      <div class="comment-list-bar-meta">
        <span v-if="received" class="comment-list-hint">点击回复卡片可定位原楼层</span>
        <button v-if="embedded" type="button" class="comment-refresh-btn" :disabled="loading" title="刷新当前列表" aria-label="刷新当前列表" @click="load(true)">
          <i :class="['fas', loading ? 'fa-spinner fa-spin' : 'fa-sync-alt']" aria-hidden="true"></i>
          <span>刷新</span>
        </button>
      </div>
    </div>

    <div v-if="authStore.isLoggedIn" class="my-comment-filters" aria-label="筛选我的评论">
      <input v-model.trim="filterKeyword" type="search" placeholder="搜索评论正文、昵称或应用" aria-label="搜索我的评论" />
      <label>起始日期 <input v-model="fromDate" type="date" /></label>
      <label>结束日期 <input v-model="untilDate" type="date" /></label>
      <AppButton v-if="filtersActive" size="sm" variant="ghost" @click="resetFilters">清除筛选</AppButton>
    </div>

    <DemoLoginState v-if="authStore.isWebDemo && !authStore.isLoggedIn" />
    <div v-else-if="!authStore.isLoggedIn" class="empty-wrapper">
      <EmptyState title="登录后查看我的评论" description="登录酷安账号后，此处会读取真实的评论记录" />
      <AppButton variant="primary" size="sm" @click="authStore.openLoginModal()">立即登录</AppButton>
    </div>
    <template v-else>
      <LoadingState v-if="loading && !items.length" :text="received ? '正在读取收到的回复...' : '正在读取评论记录...'" />
      <ErrorState v-else-if="error && !items.length" :title="received ? '加载回复失败' : '加载评论记录失败'" :message="error" @retry="load(true)" />
      <EmptyState v-else-if="!items.length" :title="received ? '暂无收到的回复' : apkComments ? '暂无应用评论' : '暂无评论记录'"
        :description="received ? '酷友发来的回复会出现在这里' : apkComments ? undefined : '你发布过的评论会出现在这里'" />
      <div v-else :key="activeList" class="entity-list">
        <p v-if="!visibleItems.length" class="no-more">已加载的评论中暂无符合条件的内容</p>
        <template v-if="apkComments">
          <article v-for="(item, index) in visibleItems" :key="dedupeKey(item) || index" class="apk-comment-row">
            <header>
              <RouterLink v-if="item.appRoute" :to="{ path: item.appRoute, query: { tab: 'comments' } }">{{ item.appTitle }}</RouterLink>
              <span v-else>{{ item.appTitle }}</span>
              <time v-if="item.time">{{ item.time }}</time>
            </header>
            <p v-html="highlightApkComment(item.message)"></p>
          </article>
        </template>
        <template v-else>
          <UserEntityCard v-for="(item, index) in visibleItems" :key="dedupeKey(item) || index" :entity="item" tab="reply" :highlight-keyword="filterKeyword" @deleted="removeItem" />
        </template>
        <div class="pagination-footer">
          <LoadingState v-if="loadingMore" text="正在加载更多..." />
          <button v-else-if="loadMoreError" type="button" class="retry-inline" @click="load(false)">加载失败，点击重试</button>
          <div v-else-if="noMore" class="no-more">{{ received ? '已加载全部回复' : apkComments ? '已加载全部应用评论' : '已加载全部评论记录' }}</div>
          <button v-else-if="received || apkComments || embedded || filtersActive" type="button" class="load-more-inline" @click="load(false)">加载更多</button>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import DemoLoginState from '../components/common/DemoLoginState.vue';
import { vPullRefresh } from '../directives/pullRefresh';
import { computed, ref, watch } from 'vue';
import UserEntityCard from '../components/user/UserEntityCard.vue';
import AppButton from '../components/common/AppButton.vue';
import LoadingState from '../components/common/LoadingState.vue';
import EmptyState from '../components/common/EmptyState.vue';
import ErrorState from '../components/common/ErrorState.vue';
import { CoolapkTauriAPI } from '../api/coolapk';
import { useAuthStore } from '../stores/auth';
import { normalizeCoolapkFeedLink } from '../utils/coolapkRoute';
import { getErrorMessage } from '../utils/errors';
import { getAppEntityRoute } from '../utils/searchEntities';
import { htmlToPlainText } from '../utils/htmlText';
import { highlightRenderedHtml } from '../utils/sanitizeHtml';
import { formatFeedInteractionDate } from '../utils/feedInteractions';

const authStore = useAuthStore();
const { embedded = false } = defineProps<{ embedded?: boolean }>();
type CommentListKind = 'sent' | 'received' | 'apk';
const activeList = ref<CommentListKind>('sent');
const accountUid = computed(() => authStore.isLoggedIn ? String(authStore.user?.uid || '') : '');
function createList() {
  return { items: [] as any[], page: 1, loading: false, loadingMore: false, noMore: false, error: '', loadMoreError: '' };
}
function createLists() { return { sent: createList(), received: createList(), apk: createList() }; }
const lists = ref(createLists());
const currentList = computed(() => lists.value[activeList.value]);
const items = computed(() => currentList.value.items);
const filterKeyword = ref('');
const fromDate = ref('');
const untilDate = ref('');
const filtersActive = computed(() => Boolean(filterKeyword.value || fromDate.value || untilDate.value));
const visibleItems = computed(() => {
  if (!filtersActive.value) return items.value;
  const query = filterKeyword.value.toLowerCase();
  const start = fromDate.value ? new Date(fromDate.value + 'T00:00:00').getTime() : 0;
  const end = untilDate.value ? new Date(untilDate.value + 'T00:00:00') : null;
  // 结束日期包含选中当天，按本地时区的次日零点截断。
  if (end) end.setDate(end.getDate() + 1);
  return items.value.filter(item => {
    if (start || end) {
      const timestamp = item.dateline ?? item.created_at;
      const numeric = Number(timestamp);
      const time = numeric > 0 ? (numeric >= 1e12 ? numeric : numeric * 1000) : Date.parse(String(timestamp ?? ''));
      if (!Number.isFinite(time) || time < start || (end && time >= end.getTime())) return false;
    }
    if (!query) return true;
    return [item.message, item.username, item.appTitle, item.targetRow?.title, item.targetRow?.message]
      .some(value => htmlToPlainText(String(value || '')).toLowerCase().includes(query));
  });
});

function resetFilters() { filterKeyword.value = ''; fromDate.value = ''; untilDate.value = ''; }

function highlightApkComment(text: string) {
  const node = document.createElement('span');
  node.textContent = text;
  return highlightRenderedHtml(node.innerHTML, [filterKeyword.value]);
}
const loading = computed(() => currentList.value.loading);
const loadingMore = computed(() => currentList.value.loadingMore);
const noMore = computed(() => currentList.value.noMore);
const error = computed(() => currentList.value.error);
const loadMoreError = computed(() => currentList.value.loadMoreError);
const received = computed(() => activeList.value === 'received');
const apkComments = computed(() => activeList.value === 'apk');

function selectList(kind: CommentListKind) {
  if (kind === activeList.value) return;
  activeList.value = kind;
  if (lists.value[kind].page === 1 && !lists.value[kind].noMore) void load(true);
}

async function load(refresh: boolean) {
  const uid = accountUid.value;
  const kind = activeList.value;
  const state = lists.value[kind];
  if (!uid || state.loading || state.loadingMore) return;
  if (refresh) {
    Object.assign(state, createList(), { loading: true });
  } else {
    if (state.noMore) return;
    state.loadingMore = true;
    state.loadMoreError = '';
  }
  try {
    const firstItem = state.items[0]?.id || '';
    const lastItem = state.items[state.items.length - 1]?.id || '';
    const res = await requestComments(kind, uid, state.page, firstItem, lastItem);
    // 切换账号会替换列表，过期请求的结果不能写回新账号。
    if (state !== lists.value[kind] || uid !== accountUid.value) return;
    if (!Array.isArray(res?.data)) throw new Error('评论记录返回格式不正确');
    const seen = new Set(state.items.map(dedupeKey));
    const incoming: any[] = res.data;
    let added = 0;
    for (const row of incoming) {
      const item = normalizeRow(kind, row);
      if (!item) continue;
      const key = dedupeKey(item);
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      state.items.push(item);
      added += 1;
    }
    state.noMore = kind === 'sent' ? incoming.length === 0 : added === 0;
    if (!state.noMore) state.page += 1;
  } catch (err) {
    if (state !== lists.value[kind] || uid !== accountUid.value) return;
    const message = getErrorMessage(err, '加载失败，请检查网络');
    if (refresh) state.error = message;
    else state.loadMoreError = message;
  } finally {
    state.loading = false;
    state.loadingMore = false;
  }
}

function requestComments(kind: CommentListKind, uid: string, page: number, firstItem: string, lastItem: string) {
  if (kind === 'received') return CoolapkTauriAPI.getReceivedReplies(uid, page, firstItem, lastItem);
  if (kind === 'apk') return CoolapkTauriAPI.getMyApkComments(uid, page, firstItem, lastItem);
  return CoolapkTauriAPI.getMyComments(uid, page);
}

function normalizeRow(kind: CommentListKind, item: any) {
  if (kind === 'received') return normalizeReceivedReply(item);
  if (kind === 'apk') return normalizeApkComment(item);
  return normalizeComment(item);
}

function normalizeApkComment(item: any) {
  const id = String(item?.id ?? item?.entityId ?? '');
  if (!/^[1-9]\d*$/.test(id) || String(item?.entityType ?? '').startsWith('card')) return null;
  const app = item.apk ?? item.app ?? item.targetRow ?? {};
  const appRoute = getAppEntityRoute(app) ?? getAppEntityRoute(item);
  return {
    id,
    appRoute,
    appTitle: String(app.title || app.appName || item.appName || item.apkTitle || '应用详情'),
    message: htmlToPlainText(String(item.message ?? item.content ?? ''), true),
    dateline: item.dateline ?? item.created_at,
    time: formatFeedInteractionDate(item.dateline ?? item.created_at),
  };
}

function normalizeComment(item: any) {
  const url = String(item?.url || '');
  const feedId = item?.feedId ?? item?.feed_id ?? url.match(/\/feed\/(\d+)/)?.[1];
  return { ...item, feedId };
}

function normalizeReceivedReply(item: any) {
  const id = String(item?.id ?? item?.entityId ?? '');
  const entityType = String(item?.entityType ?? item?.entity_type ?? '').toLowerCase();
  // 分页游标采用服务端的回复 ID，列表中的标题或提示卡不参与分页。
  if (!/^[1-9]\d*$/.test(id) || (entityType && !['feed_reply', 'feedreply', 'reply'].includes(entityType))) return null;
  const original = item.feed ?? item.replyFeed;
  const link = normalizeCoolapkFeedLink(String(item.url || ''));
  const candidateIds = [item.fid, item.feedId, item.feed_id, original?.id, link?.match(/^\/feed\/(\d+)/)?.[1]];
  const feedId = candidateIds.map(id => String(id ?? '')).find(id => /^[1-9]\d*$/.test(id)) || '';
  return {
    ...item,
    id,
    feedId,
    entityType: 'feed_reply',
    ...(original && typeof original === 'object' && !Array.isArray(original)
      ? { targetRow: { ...original, entityType: 'feed', ...(feedId ? { id: feedId } : {}) } }
      : {}),
  };
}

// 与 HistoryPage 口径一致：无稳定键（id/entityId 均缺失）的条目不参与去重，也不生成 "undefined" 键。
function dedupeKey(item: any): string | null {
  const k = item?.id ?? item?.entityId;
  if (k === undefined || k === null || k === '') return null;
  return String(k);
}

function removeItem(id: string | number) {
  currentList.value.items = items.value.filter(item => dedupeKey(item) !== String(id));
}

function handleScroll(event: Event) {
  if (loadMoreError.value) return;
  const target = event.target as HTMLElement;
  if (target.scrollTop + target.clientHeight >= target.scrollHeight - 180) void load(false);
}

watch(accountUid, () => {
  resetFilters();
  lists.value = createLists();
  if (accountUid.value) void load(true);
}, { immediate: true });

// 移动端下拉刷新复用当前页面的数据加载，保留筛选与页面实例。
const mobileRefreshBusy = computed(() => loading.value || loadingMore.value);
async function refreshMobilePage() { await load(true); }
</script>

<style scoped>
.my-comment-filters { max-width: var(--feed-max-width); margin: 0 auto 12px; display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.my-comment-filters label { display: flex; align-items: center; gap: 5px; font-size: 13px; }
.my-comment-filters input { min-width: 0; min-height: 36px; padding: 6px 8px; border: 1px solid var(--border); border-radius: var(--radius-control); color: var(--text-primary); background: var(--surface); }
.my-comment-filters input[type="search"] { flex: 1 1 220px; }
@media (pointer: coarse) { .my-comment-filters input { min-height: 40px; } }
.apk-comment-row { padding: 14px; border-bottom: 1px solid var(--border-light); background: var(--surface); overflow-wrap: anywhere; }
.apk-comment-row header { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px; font-weight: 600; }
.apk-comment-row a { color: var(--brand-primary); }
.apk-comment-row time { color: var(--text-secondary); font-size: 12px; font-weight: 400; }
.apk-comment-row p { margin: 8px 0 0; white-space: pre-wrap; }
.page-container { width: 100%; height: 100%; overflow-y: auto; padding: var(--space-5); box-sizing: border-box; }
.page-container.is-embedded { height: auto; overflow: visible; padding: var(--space-3) var(--space-4) var(--space-5); }
.page-header { max-width: var(--feed-max-width); margin: 0 auto var(--space-4); }
.header-main { display: flex; align-items: center; justify-content: space-between; gap: var(--space-4); }
.header-titles { display: flex; flex-direction: column; gap: 4px; }
.page-title { margin: 0; display: flex; align-items: center; gap: var(--space-3); color: var(--text-primary); font-size: var(--font-size-title-lg); }
.page-title .icon { color: var(--brand-primary); }
.page-subtitle { color: var(--text-tertiary); font-size: var(--font-size-sub); }
.comment-list-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  max-width: var(--feed-max-width);
  margin: 0 auto var(--space-3);
}
.page-container.is-embedded .comment-list-bar {
  max-width: none;
  margin: 0;
  padding: 12px 16px 0;
}
.comment-list-switch {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--surface);
}
.comment-list-switch button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 34px;
  padding: 0 14px;
  border: 0;
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  font-size: 13.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}
.comment-list-switch button i { font-size: 12px; }
.comment-list-switch button:hover { color: var(--text-primary); }
.comment-list-switch button[aria-pressed="true"] {
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-weight: var(--font-weight-semibold);
}
.comment-list-switch button:focus-visible { outline: 2px solid var(--brand-primary); outline-offset: -2px; }
.comment-list-bar-meta {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}
.comment-list-hint {
  color: var(--text-tertiary);
  font-size: 12.5px;
}
.comment-refresh-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 32px;
  padding: 0 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--surface);
  color: var(--text-secondary);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: border-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default);
}
.comment-refresh-btn:hover:not(:disabled) { border-color: var(--brand-primary); color: var(--brand-primary); background: var(--brand-soft); }
.comment-refresh-btn:disabled { opacity: 0.55; cursor: not-allowed; }
.comment-refresh-btn:focus-visible { outline: 2px solid var(--brand-primary); outline-offset: 2px; }
.entity-list { width: 100%; max-width: var(--feed-max-width); margin: 0 auto; }
.empty-wrapper { display: flex; flex-direction: column; align-items: center; gap: var(--space-4); padding: var(--space-10) 0; }
.pagination-footer { padding: var(--space-5) 0; text-align: center; }
.no-more { color: var(--text-tertiary); font-size: var(--font-size-caption); }
.retry-inline,
.load-more-inline {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 36px;
  padding: 0 18px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--surface);
  color: var(--brand-primary);
  cursor: pointer;
  font-size: 13px;
  font-weight: 500;
  transition: background-color var(--duration-fast) var(--ease-default), border-color var(--duration-fast) var(--ease-default);
}
.retry-inline:hover,
.load-more-inline:hover { background: var(--brand-soft); border-color: var(--brand-primary); }
.retry-inline:focus-visible,
.load-more-inline:focus-visible { outline: 2px solid var(--brand-primary); outline-offset: 2px; }

@media (max-width: 720px) {
  .page-container { padding: var(--space-3); }
  .page-container.is-embedded { padding: 0; }
  .page-container.is-embedded .comment-list-bar { padding: 10px 16px 0; }
  .comment-list-hint { display: none; }
  .comment-list-switch button { min-height: 38px; padding: 0 14px; font-size: 13.5px; }
  .comment-refresh-btn { min-height: 38px; padding: 0 12px; }
  .retry-inline,
  .load-more-inline { min-height: 40px; }
}
</style>
