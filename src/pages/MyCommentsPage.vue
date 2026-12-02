<template>
  <div v-pull-refresh="{ refresh: refreshMobilePage, disabled: mobileRefreshBusy || !authStore.isLoggedIn }" :class="['page-container', { 'is-embedded': embedded }]" class="custom-scrollbar" @scroll.passive="handleScroll">
    <div v-if="!embedded" class="page-header">
      <div class="header-main">
        <div class="header-titles">
          <h2 class="page-title"><i class="far fa-comment-dots icon"></i> 我的评论</h2>
          <span class="page-subtitle">同步酷安账号发布过的评论</span>
        </div>
        <AppButton v-if="authStore.isLoggedIn" variant="secondary" size="sm" icon="fas fa-sync-alt" :loading="loading" @click="load(true)">刷新</AppButton>
      </div>
    </div>

    <div v-if="authStore.isLoggedIn" class="comment-list-switch" role="group" aria-label="评论记录">
      <button type="button" :aria-pressed="activeList === 'sent'" @click="selectList('sent')">发出的评论</button>
      <button type="button" :aria-pressed="activeList === 'received'" @click="selectList('received')">收到的回复</button>
    </div>

    <DemoLoginState v-if="authStore.isWebDemo && !authStore.isLoggedIn" />
    <div v-else-if="!authStore.isLoggedIn" class="empty-wrapper">
      <EmptyState title="登录后查看我的评论" description="登录酷安账号后，此处会读取真实的评论记录" />
      <AppButton variant="primary" size="sm" @click="authStore.openLoginModal()">立即登录</AppButton>
    </div>
    <template v-else>
      <LoadingState v-if="loading && !items.length" :text="received ? '正在读取收到的回复...' : '正在读取评论记录...'" />
      <ErrorState v-else-if="error && !items.length" :title="received ? '加载回复失败' : '加载评论记录失败'" :message="error" @retry="load(true)" />
      <EmptyState v-else-if="!items.length" :title="received ? '暂无收到的回复' : '暂无评论记录'"
        :description="received ? '酷友发来的回复会出现在这里' : '你发布过的评论会出现在这里'" />
      <div v-else :key="activeList" class="entity-list">
        <UserEntityCard v-for="(item, index) in items" :key="dedupeKey(item) || index" :entity="item" tab="reply" @deleted="removeItem" />
        <div class="pagination-footer">
          <LoadingState v-if="loadingMore" text="正在加载更多..." />
          <button v-else-if="loadMoreError" type="button" class="retry-inline" @click="load(false)">加载失败，点击重试</button>
          <div v-else-if="noMore" class="no-more">{{ received ? '已加载全部回复' : '已加载全部评论记录' }}</div>
          <button v-else-if="received || embedded" type="button" class="load-more-inline" @click="load(false)">加载更多</button>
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

const authStore = useAuthStore();
const { embedded = false } = defineProps<{ embedded?: boolean }>();
type CommentListKind = 'sent' | 'received';
const activeList = ref<CommentListKind>('sent');
const accountUid = computed(() => authStore.isLoggedIn ? String(authStore.user?.uid || '') : '');
function createList() {
  return { items: [] as any[], page: 1, loading: false, loadingMore: false, noMore: false, error: '', loadMoreError: '' };
}
const lists = ref({ sent: createList(), received: createList() });
const currentList = computed(() => lists.value[activeList.value]);
const items = computed(() => currentList.value.items);
const loading = computed(() => currentList.value.loading);
const loadingMore = computed(() => currentList.value.loadingMore);
const noMore = computed(() => currentList.value.noMore);
const error = computed(() => currentList.value.error);
const loadMoreError = computed(() => currentList.value.loadMoreError);
const received = computed(() => activeList.value === 'received');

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
    const res = kind === 'received'
      ? await CoolapkTauriAPI.getReceivedReplies(uid, state.page, firstItem, lastItem)
      : await CoolapkTauriAPI.getMyComments(uid, state.page);
    // 切换账号会替换两个列表，过期请求的结果不能写回新账号。
    if (state !== lists.value[kind] || uid !== accountUid.value) return;
    if (!Array.isArray(res?.data)) throw new Error('评论记录返回格式不正确');
    const seen = new Set(state.items.map(dedupeKey));
    const incoming: any[] = res.data;
    let added = 0;
    for (const row of incoming) {
      const item = kind === 'received' ? normalizeReceivedReply(row) : normalizeComment(row);
      if (!item) continue;
      const key = dedupeKey(item);
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      state.items.push(item);
      added += 1;
    }
    state.noMore = kind === 'received' ? added === 0 : incoming.length === 0;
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
  lists.value = { sent: createList(), received: createList() };
  if (accountUid.value) void load(true);
}, { immediate: true });

// 移动端下拉刷新复用当前页面的数据加载，保留筛选与页面实例。
const mobileRefreshBusy = computed(() => loading.value || loadingMore.value);
async function refreshMobilePage() { await load(true); }
</script>

<style scoped>
.page-container { width: 100%; height: 100%; overflow-y: auto; padding: var(--space-5); box-sizing: border-box; }
.page-container.is-embedded { height: auto; overflow: visible; padding: 0; }
.page-header { margin-bottom: var(--space-5); }
.header-main { display: flex; align-items: center; justify-content: space-between; gap: var(--space-4); }
.header-titles { display: flex; flex-direction: column; gap: 4px; }
.page-title { margin: 0; display: flex; align-items: center; gap: var(--space-3); color: var(--text-primary); font-size: var(--font-size-title-lg); }
.page-title .icon { color: var(--brand-primary); }
.page-subtitle { color: var(--text-tertiary); font-size: var(--font-size-sub); }
.comment-list-switch {
  display: flex;
  gap: 6px;
  max-width: var(--feed-max-width);
  margin: 0 auto var(--space-3);
  padding: 6px var(--space-3);
}
.is-embedded .comment-list-switch { max-width: none; padding-inline: 16px; }
.comment-list-switch button {
  min-height: 42px;
  padding-inline: 14px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  font-size: var(--font-size-sub);
  cursor: pointer;
}
.comment-list-switch button:hover { background: var(--surface-hover); color: var(--text-primary); }
.comment-list-switch button[aria-pressed="true"] { background: var(--brand-soft); color: var(--text-primary); font-weight: var(--font-weight-semibold); }
.comment-list-switch button:focus-visible { outline: 2px solid var(--brand-primary); outline-offset: -2px; }
.entity-list { width: 100%; max-width: var(--feed-max-width); margin: 0 auto; }
.empty-wrapper { display: flex; flex-direction: column; align-items: center; gap: var(--space-4); padding: var(--space-10) 0; }
.pagination-footer { padding: var(--space-5) 0; text-align: center; }
.no-more { color: var(--text-tertiary); font-size: var(--font-size-caption); }
.retry-inline,
.load-more-inline { min-height: 40px; padding-inline: 12px; border: 0; background: transparent; color: var(--brand-primary); cursor: pointer; font-size: var(--font-size-caption); }
</style>
