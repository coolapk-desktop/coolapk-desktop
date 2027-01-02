<template>
  <div v-pull-refresh="{ refresh: refreshMobilePage, disabled: loading || commentsLoading || commentsLoadingMore }" data-reading-scroll class="page-container custom-scrollbar" :class="{ 'is-ranking': kind === 'ranking' }" @scroll.passive="handleScroll">
    <div v-if="loading && !feed" class="state-wrapper">
      <LoadingState text="正在加载好物详情..." />
    </div>

    <div v-else-if="error && !feed" class="state-wrapper">
      <ErrorState title="加载失败" :message="error" @retry="loadAll(true)" />
    </div>

    <template v-else-if="feed">
      <div class="detail-card">
        <div class="detail-cover">
          <AppImage
            v-if="coverUrl"
            :src="coverUrl"
            image-class="detail-cover-img"
            fit="cover"
          />
          <div v-else class="detail-cover-fallback">
            <i class="fas fa-gift"></i>
          </div>
        </div>

        <div class="detail-info">
          <div class="detail-badges">
            <span class="kind-badge">
              <i :class="kind === 'ranking' ? 'fas fa-trophy' : 'fas fa-gift'"></i>
              {{ kind === 'ranking' ? '好物榜' : '好物清单' }}
            </span>
            <span v-if="openVote" class="vote-badge">
              <i class="fas fa-poll"></i> 公开投票
            </span>
          </div>
          <h2 class="detail-title">{{ infoTitle || '未命名好物' }}</h2>
          <div v-if="infoMessage" class="detail-message" v-html="formattedMessage" @click="handleAnchorClick(router, $event)"></div>

          <FeedHeader :is-edited="isFeedEdited(feed)" :edit-history-available="false"
            :uid="feedUid"
            :avatar="feedAvatar"
            :username="feedUsername"
            :level="feedUserInfo?.level"
            :verify-title="feedUserInfo?.verify_title"
            :dateline="feed.dateline"
            :show-device-info="false"
          />

          <div class="detail-meta-bar">
            <div class="detail-stats">
              <span v-if="itemNum > 0"><i class="fas fa-box-open"></i> {{ itemNum }} 件好物</span>
              <span v-if="voteNum > 0"><i class="fas fa-thumbs-up"></i> {{ voteNum }} 票</span>
              <span v-if="votePersonNum > 0"><i class="far fa-user"></i> {{ votePersonNum }} 人投过</span>
              <span v-if="followNum > 0"><i class="far fa-heart"></i> {{ followNum }} 关注</span>
              <span v-if="replyNum > 0"><i class="far fa-comment"></i> {{ replyNum }} 回复</span>
            </div>

            <div v-if="isOwner || kind === 'ranking'" class="detail-actions">
              <AppButton v-if="isOwner" size="sm" variant="secondary" icon="fas fa-pen" @click="openEdit">
                编辑
              </AppButton>
              <AppButton v-if="isOwner" size="sm" variant="soft" icon="fas fa-plus" @click="pickerOpen = true">
                添加好物
              </AppButton>
              <AppButton v-if="canOrder" size="sm" variant="secondary" icon="fas fa-arrow-up-wide-short" :disabled="loading" @click="openOrder">
                调整顺序
              </AppButton>
              <AppButton v-if="kind === 'ranking'" size="sm" variant="secondary" icon="fas fa-user-plus" @click="openInvite">
                邀请推荐
              </AppButton>
            </div>
          </div>
        </div>
      </div>

      <div class="items-section">
        <div class="section-header">
          <h3 class="section-title">榜单内容</h3>
          <span class="section-count">{{ items.length }} 件</span>
        </div>

        <div v-if="loading && items.length === 0" class="state-wrapper is-small">
          <LoadingState text="正在加载榜单内容..." />
        </div>

        <div v-else-if="error && items.length === 0" class="state-wrapper is-small">
          <ErrorState title="榜单内容加载失败" :message="error" @retry="loadItems()" />
        </div>

        <div v-else-if="items.length === 0" class="state-wrapper is-small">
          <EmptyState title="清单还没有内容" description="点击右上角添加好物，收录第一件好物" />
        </div>

        <div v-else class="items-list">
          <GoodsListItemCard
            v-for="(item, index) in items"
            :key="itemKey(item)"
            :item="item"
            :rank="kind === 'ranking' ? index + 1 : undefined"
            :goods-list-id="goodsListId"
            :can-manage="isOwner"
            :can-vote="kind === 'ranking'"
            @vote="handleVote"
            @edit="openItemEdit"
            @delete="removeItem"
          />
        </div>
      </div>

      <div ref="repliesElement" class="replies-section">
        <div v-if="kind !== 'ranking'" class="section-header">
          <h3 class="section-title">回复</h3>
        </div>
        <FeedCommentSection
          ref="commentSection"
          :official-detail="kind === 'ranking'"
          :feed-id="feedId"
          :feed-uid="feedUid"
          :feed-username="feedUsername"
          :default-sort-mode="commentsSortMode"
          :comments="comments"
          :loading="commentsLoading"
          :error="commentsError"
          :total-comment-count="replyNum"
          :has-more-comments="hasMoreComments"
          :loading-more-comments="commentsLoadingMore"
          :load-more-error="commentsLoadMoreError"
          :normalize-img="(u) => u"
          :format-rich-text="formatRichText"
          @comment-created="handleCommentCreated"
          @retry-comments="loadComments(true)"
          @load-more-comments="loadMoreComments"
          @retry-more-comments="loadMoreComments"
          @comment-sort-change="handleCommentSortChange"
          @send-comment="commentPosted"
        />
      </div>
    </template>

    <div v-if="feed && kind === 'ranking'" class="ranking-bottom-actions">
      <FeedActionBar :feed-id="feedId" official-detail :likenum="Number(feed.likenum || 0)" :replynum="replyNum" :favnum="Number(feed.favnum || 0)" :sharenum="Number(feed.forwardnum || 0)" :user-action="feed.userAction" :favorited="favorite" @write-comment="commentSection?.openComposer()" @open-comment="openComments" @toggle-fav="toggleFavorite" @forward="forwardOpen = true" />
    </div>
    <ForwardDialog v-if="feed && forwardOpen" v-model:show="forwardOpen" :feed="feed" @success="loadFeed" />
    <PublishMentionPicker v-if="inviteTarget" :uid="inviteTarget.uid" inviting :submitting="invitePending" :submit-error="inviteError" @close="inviteTarget = null" @select="sendInvite" />
    <GoodsSearchPickerDialog
      :is-open="pickerOpen"
      @close="pickerOpen = false"
      @pick="handlePickGoods"
    />

    <AppDialog :is-open="itemEditOpen" title="编辑商品备注" :width="420" @close="closeItemEdit">
      <div class="item-edit-body">
        <textarea
          v-model="itemEditNote"
          class="text-area"
          rows="3"
          placeholder="为这件好物写点备注"
          maxlength="200"
        ></textarea>
      </div>
      <template #footer>
        <AppButton variant="ghost" :disabled="itemEditSaving" @click="closeItemEdit">取消</AppButton>
        <AppButton variant="primary" :loading="itemEditSaving" @click="saveItemEdit">保存</AppButton>
      </template>
    </AppDialog>

    <CreateGoodsListDialog
      :is-open="editListOpen"
      :kind="kind"
      :editing="feed?.goodsListInfo"
      @close="editListOpen = false"
      @created="handleListEdited"
    />
    <AppDialog :is-open="orderOpen" title="调整好物顺序" :width="480" @close="!orderSaving && (orderOpen = false)">
      <ManualOrderList :items="orderDraft" :disabled="orderSaving" @move="moveGoods" />
      <p v-if="orderError" role="alert" class="goods-order-error">{{ orderError }}</p>
      <template #footer><AppButton variant="ghost" :disabled="orderSaving" @click="orderOpen = false">取消</AppButton><AppButton :loading="orderSaving" :disabled="!orderChanged" @click="saveOrder">保存顺序</AppButton></template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router';
import { vPullRefresh } from '../../directives/pullRefresh';
import { isFeedEdited } from '../../utils/feedEditStatus';
import { ref, computed, watch } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import AppButton from '../common/AppButton.vue';
import AppImage from '../common/AppImage.vue';
import AppDialog from '../common/AppDialog.vue';
import ManualOrderList from '../common/ManualOrderList.vue';
import { getRankingProduct } from '../../utils/goodsRanking';
import LoadingState from '../common/LoadingState.vue';
import ErrorState from '../common/ErrorState.vue';
import EmptyState from '../common/EmptyState.vue';
import FeedHeader from '../feed/FeedHeader.vue';
import FeedActionBar from '../feed/FeedActionBar.vue';
import ForwardDialog from '../overlays/ForwardDialog.vue';
import PublishMentionPicker, { type MentionUser } from '../overlays/PublishMentionPicker.vue';
import FeedCommentSection from '../feed/FeedCommentSection.vue';
import GoodsListItemCard from './GoodsListItemCard.vue';
import GoodsSearchPickerDialog from './GoodsSearchPickerDialog.vue';
import CreateGoodsListDialog from './CreateGoodsListDialog.vue';
import { renderCoolapkRichText } from '../../utils/richText';
import { handleAnchorClick } from '../../utils/anchorClick';
import {
  getCommentReplyRequestOptions,
  getExpectedCommentCount,
  // 复用 commentList 的统一标识：楼中楼/游标/合并共用同一优先级，避免宿主各自实现互相矛盾
  getReplyEntityId as commentRowId,
  getReplyData,
  getReplyPageCursor,
  hasMoreReplyPages,
  mergeReplies,
  type CommentSortMode,
  type CommentSortSelection,
} from '../../utils/commentList';
import { useAuthStore } from '../../stores/auth';
import { setGoodsRowState } from '../../stores/goodsRows';
import { useSettingsStore } from '../../stores/settings';
import { showToast } from '../../utils/toast';
import { getErrorMessage } from '../../utils/errors';
import { syncFavoriteToFeed } from '../../utils/feedFavorite';
import { triggerHapticFeedback } from '../../utils/haptics';

const router = useRouter();

const props = withDefaults(
  defineProps<{
    feedId: string;
    kind?: 'lists' | 'ranking';
  }>(),
  {
    kind: 'lists',
  },
);

const authStore = useAuthStore();
const settingsStore = useSettingsStore();
const feed = ref<any>(null);
const loading = ref(false);
const error = ref('');

const items = ref<any[]>([]);

const comments = ref<any[]>([]);
const commentsLoading = ref(false);
const commentsError = ref('');
const commentsPage = ref(0);
const hasMoreComments = ref(false);
const commentsLoadingMore = ref(false);
const commentsLoadMoreError = ref('');
const commentsSortMode = ref<CommentSortMode>(settingsStore.settings.commentDefaultSortMode);
const commentsAuthorOnly = ref(false);
let commentsFirstItem = '';
let commentsLastItem = '';
let commentsRequestVersion = 0;

const pickerOpen = ref(false);
const inviteTarget = ref<{ feedId: string; uid: string } | null>(null);
const invitePending = ref(false);
const inviteError = ref('');
const accountUid = computed(() => authStore.isLoggedIn ? String(authStore.user?.uid || '') : '');
const itemEditOpen = ref(false);
const itemEditNote = ref('');
const itemEditTarget = ref<any>(null);
const itemEditSaving = ref(false);
const editListOpen = ref(false);

const info = computed(() => feed.value?.goodsListInfo || feed.value || {});

const goodsListId = computed(() => String(info.value?.id ?? props.feedId));

const coverUrl = computed(() =>
  info.value?.cover
    || info.value?.coverPic
    || info.value?.logo
    || info.value?.pic
    || feed.value?.pic
    || '',
);

const infoTitle = computed(() => info.value?.title || feed.value?.title || '');

const infoMessage = computed(() =>
  info.value?.message
    || info.value?.description
    || info.value?.sort_message
    || '',
);

const feedUid = computed(() => feed.value?.uid || feed.value?.userInfo?.uid || '');
const feedUsername = computed(() => feed.value?.username || feed.value?.userInfo?.username || '');
const feedAvatar = computed(() => feed.value?.userAvatar || feed.value?.userInfo?.userAvatar || '');
const feedUserInfo = computed(() => feed.value?.userInfo || {});

const itemNum = computed(() => Number(info.value?.item_num || 0));
const voteNum = computed(() => Number(info.value?.vote_num || 0));
const votePersonNum = computed(() => Number(info.value?.vote_person_num || 0));
const followNum = computed(() => Number(info.value?.follow_num || 0));
const replyNum = computed(() => Number(feed.value?.replynum ?? info.value?.reply_num ?? 0));
const commentSection = ref<InstanceType<typeof FeedCommentSection> | null>(null);
const forwardOpen = ref(false);
const favorite = ref(false);
const favoriteBusy = ref(false);
const repliesElement = ref<HTMLElement | null>(null);
async function openComments() {
  await loadComments();
  repliesElement.value?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
/**
 * 发表评论成功后只在本地累加回复数，不再整页 loadFeed()：
 * 评论列表由 comment-created 就地插入，条目（goodsListItem）与 goodsListInfo 的
 * item_num / vote_num / follow_num 都是好物相关统计，与发表评论无关，重拉只会浪费一次
 * 请求并打断已加载的分页与滚动位置。reply_num 走 replyNum 计算属性（本处已更新 feed.replynum），
 * 清单页列表卡片持有的是另一份对象，这里重拉也刷不到它。
 */
async function commentPosted() {
  if (!feed.value) return;
  feed.value.replynum = Math.max(0, replyNum.value) + 1;
  // 同一份回复数要同步给列表页那份副本，否则返回榜单还是旧数字。
  setGoodsRowState(String(props.feedId), { replynum: feed.value.replynum });
}

/** 合并后续页时按 id 去重：本地插入的评论可能又出现在服务端回包里。 */
function dedupeCommentsById(list: any[]): any[] {
  const seen = new Set<string>();
  const result: any[] = [];
  for (const item of list) {
    const id = commentRowId(item);
    if (id) {
      if (seen.has(id)) continue;
      seen.add(id);
    }
    result.push(item);
  }
  return result;
}

/**
 * 就地插入接口返回的新评论，保留已加载的分页和滚动位置。
 * 楼中楼回复（payload.replyId 有值）的楼层由 FeedCommentSection 自己补齐，这里不再插入主列表。
 */
function handleCommentCreated(payload: { comment?: any; replyId?: string } = {}) {
  if (payload?.replyId) return;
  const raw = payload?.comment;
  const row = Array.isArray(raw) ? raw[0] : raw;
  const id = row && typeof row === 'object' ? commentRowId(row) : '';
  if (!row || typeof row !== 'object' || !id) return;
  if (comments.value.some((c: any) => commentRowId(c) === id)) return;
  comments.value = [row, ...comments.value];
  // 分页游标仍由服务端已加载页的首尾 ID 维护，本地插入不参与。
}
async function toggleFavorite() {
  if (!authStore.isLoggedIn) { authStore.openLoginModal(); return; }
  if (favoriteBusy.value) return;
  const target = !favorite.value;
  triggerHapticFeedback(target ? 'medium' : 'light');
  favoriteBusy.value = true;
  try {
    const response: any = await CoolapkTauriAPI.setFeedCloudFavorite(props.feedId, target, 'goodsList');
    favorite.value = target;
    // 服务端返回真实计数时以它为准：重复收藏/取消会被服务端去重，纯本地 ±1 会长期漂移。
    const serverFavnum = Number(response?.data?.favnum ?? response?.data?.fav_num ?? response?.favnum);
    // 回写详情实体：动作栏的收藏态与 favnum 都从 feed 读，收藏后必须同步计数。
    // 注意：本页只拿到 feedId，feed 详情是自己拉的一份副本（清单页列表持有另一份对象），
    // 因此这里只能保证本页一致，跨页面同步需列表页自身刷新。
    if (feed.value) {
      const nextFavnum = Number.isFinite(serverFavnum) && serverFavnum >= 0
        ? serverFavnum
        : Math.max(0, Number(feed.value.favnum || 0) + (target ? 1 : -1));
      syncFavoriteToFeed(feed.value, { favorited: target, favnum: nextFavnum });
      // 跨页同步：清单/榜单页持有另一份行对象，经行状态注册表按 id 共享最新收藏态与计数，
      // 返回列表时不必等静默刷新落地就能看到正确状态。
      setGoodsRowState(String(props.feedId), {
        favorited: target,
        favnum: Number(feed.value.favnum || 0),
      });
    }
  } catch (err) { showToast(getErrorMessage(err, '收藏失败'), 'error'); }
  finally { favoriteBusy.value = false; }
}

function updateCommentCursor(pageReplies: any[], resetFirst = false) {
  const cursor = getReplyPageCursor(pageReplies);
  if (resetFirst || !commentsFirstItem) commentsFirstItem = cursor.firstItem;
  if (cursor.lastItem) commentsLastItem = cursor.lastItem;
}

const openVote = computed(() => {
  const value = info.value?.is_open_vote;
  return value === true || value === 1 || value === '1';
});

const isOwner = computed(() => Boolean(accountUid.value) && String(feedUid.value) === accountUid.value);
const orderableItems = computed(() => items.value.map(item => {
  const product = getRankingProduct(item);
  const price = String(item?.price || product.price || '').trim();
  const icon = String(item?.cover || item?.pic || product.cover || '').trim();
  return {
    id: String(item?.id ?? ''),
    title: product.title || item?.goods_title || '未知商品',
    subtitle: price ? (/^[¥￥]/.test(price) ? price : `¥${price}`) : '',
    icon,
  };
}));
const canOrder = computed(() => {
  const ids = orderableItems.value.map(item => item.id);
  return isOwner.value && props.kind === 'lists' && ids.length > 1 && ids.every(id => /^[1-9]\d*$/.test(id)) && new Set(ids).size === ids.length;
});
const orderOpen = ref(false);
const orderDraft = ref<{ id: string; title: string; subtitle?: string; icon?: string }[]>([]);
const originalOrder = ref<string[]>([]);
const orderSaving = ref(false);
const orderError = ref('');
let orderRevision = 0;
const orderChanged = computed(() => orderDraft.value.some((item, index) => item.id !== originalOrder.value[index]));

function openOrder() {
  if (!canOrder.value) return;
  orderDraft.value = [...orderableItems.value];
  originalOrder.value = orderDraft.value.map(item => item.id);
  orderError.value = '';
  orderOpen.value = true;
}

function moveGoods(from: number, to: number) {
  const [item] = orderDraft.value.splice(from, 1);
  if (item) orderDraft.value.splice(to, 0, item);
}

async function saveOrder() {
  if (!canOrder.value || !orderChanged.value || orderSaving.value) return;
  const revision = ++orderRevision;
  const ids = orderDraft.value.map(item => item.id);
  orderSaving.value = true;
  orderError.value = '';
  try {
    await CoolapkTauriAPI.setGoodsListOrder(props.feedId, ids, accountUid.value);
    if (revision !== orderRevision) return;
    orderOpen.value = false;
    // 保存后读取服务端顺序，兼容清单在其他客户端同时更新。
    await loadFeed();
    if (revision === orderRevision) showToast('已保存好物顺序', 'success');
  } catch (failure) {
    if (revision === orderRevision) orderError.value = getErrorMessage(failure, '保存好物顺序失败');
  } finally {
    if (revision === orderRevision) orderSaving.value = false;
  }
}

function openInvite() {
  if (!accountUid.value) {
    authStore.openLoginModal();
    return;
  }
  invitePending.value = false;
  inviteError.value = '';
  inviteTarget.value = { feedId: props.feedId, uid: accountUid.value };
}

async function sendInvite(users: MentionUser[]) {
  const target = inviteTarget.value;
  if (!target || invitePending.value || target.uid !== accountUid.value || target.feedId !== props.feedId) return;
  invitePending.value = true;
  inviteError.value = '';
  try {
    const result = await CoolapkTauriAPI.inviteGoodsRankingUsers(target.feedId, users.map(user => user.uid), target.uid);
    if (result?.code !== 200) throw new Error(result?.message || '邀请发送失败');
    // 切换账号或榜单时，旧请求返回后不关闭新页面的选择器。
    if (inviteTarget.value !== target) return;
    inviteTarget.value = null;
    showToast(typeof result.data === 'string' && result.data.trim() ? result.data : '已发送邀请', 'success');
  } catch (failure) {
    if (inviteTarget.value === target) inviteError.value = getErrorMessage(failure, '邀请发送失败');
  } finally {
    if (inviteTarget.value === target) invitePending.value = false;
  }
}

watch([accountUid, () => props.feedId, () => props.kind], () => {
  inviteTarget.value = null;
  ++orderRevision;
  orderOpen.value = orderSaving.value = false;
});

const formattedMessage = computed(() => {
  if (!infoMessage.value) return '';
  return renderCoolapkRichText(infoMessage.value);
});

function itemKey(item: any): string {
  return String(item?.id ?? item?.entityId ?? item?.feed_id ?? `${item?.product_goods_id}-${item?.dateline}`);
}

function sortedItems(list: any[]): any[] {
  // Keep the server ranking, including recommendation Feed entries.
  return list;
}

let feedRequest = 0;

async function loadFeed() {
  const request = ++feedRequest;
  loading.value = true;
  error.value = '';
  try {
    const res = await CoolapkTauriAPI.getFeedDetail(props.feedId);
    if (request !== feedRequest) return;
    const detail = res?.data || res || null;
    feed.value = detail;
    favorite.value = Number(detail?.userAction?.collect ?? detail?.userAction?.favorite ?? 0) === 1;
    // 好物清单/好物榜的商品条目随 Feed 详情返回（Feed.goodsListItem）。
    // 注意：不要使用 goodsList/list 兜底，该接口忽略 goodsId，返回的是全局好物清单列表，
    // 会导致榜单内容显示成其他榜单（与当前清单无关）。
    const embedded = Array.isArray((detail as any)?.goodsListItem) ? (detail as any).goodsListItem : [];
    items.value = sortedItems(embedded);
  } catch (err: any) {
    if (request === feedRequest) error.value = err?.message || '好物详情加载失败';
  } finally {
    if (request === feedRequest) loading.value = false;
  }
}

async function loadItems() {
  // 商品条目随 Feed 详情返回；重新拉取详情以刷新投票最新数值。
  return loadFeed();
}

function isCurrentCommentRequest(currentRequest: number): boolean {
  return currentRequest === commentsRequestVersion;
}

async function loadMoreComments() {
  if (!hasMoreComments.value || commentsLoading.value || commentsLoadingMore.value) return;
  const currentRequest = commentsRequestVersion;
  const page = commentsPage.value + 1;
  commentsLoadingMore.value = true;
  commentsLoadMoreError.value = '';
  try {
    const pageReplies = getReplyData(await CoolapkTauriAPI.getFeedReplies(props.feedId, page, {
      ...getCommentReplyRequestOptions(commentsSortMode.value, commentsAuthorOnly.value),
      firstItem: commentsFirstItem,
      lastItem: commentsLastItem,
    }));
    if (!isCurrentCommentRequest(currentRequest)) return;
    updateCommentCursor(pageReplies);
    const previousReplies = comments.value;
    // 后续页回包可能带上刚就地插入的新评论，按 id 去重避免重复显示。
    const mergedReplies = dedupeCommentsById(mergeReplies(previousReplies, pageReplies));
    if (mergedReplies.length > previousReplies.length) {
      comments.value = mergedReplies;
      commentsPage.value = page;
    }
    hasMoreComments.value = hasMoreReplyPages(
      pageReplies,
      previousReplies,
      mergedReplies,
      getExpectedCommentCount(replyNum.value),
    );
  } catch (err: any) {
    if (isCurrentCommentRequest(currentRequest)) {
      commentsLoadMoreError.value = err?.message || '获取更多回复失败';
    }
  } finally {
    if (isCurrentCommentRequest(currentRequest)) commentsLoadingMore.value = false;
  }
}

async function loadComments(force = false) {
  if (!force && (commentsLoading.value || commentsLoadingMore.value || commentsPage.value > 0)) return;
  const currentRequest = ++commentsRequestVersion;
  if (force) comments.value = [];
  commentsPage.value = 0;
  hasMoreComments.value = false;
  commentsFirstItem = '';
  commentsLastItem = '';
  commentsError.value = '';
  commentsLoadMoreError.value = '';
  commentsLoading.value = true;
  try {
    const pageReplies = getReplyData(await CoolapkTauriAPI.getFeedReplies(props.feedId, 1, {
      ...getCommentReplyRequestOptions(commentsSortMode.value, commentsAuthorOnly.value),
    }));
    if (!isCurrentCommentRequest(currentRequest)) return;
    updateCommentCursor(pageReplies, true);
    comments.value = pageReplies;
    commentsPage.value = pageReplies.length > 0 ? 1 : 0;
    hasMoreComments.value = hasMoreReplyPages(
      pageReplies,
      [],
      pageReplies,
      getExpectedCommentCount(replyNum.value),
    );
    commentsLoading.value = false;
    if (hasMoreComments.value) void loadMoreComments();
  } catch (err: any) {
    if (isCurrentCommentRequest(currentRequest)) {
      commentsError.value = err?.message || '加载回复失败';
    }
  } finally {
    if (isCurrentCommentRequest(currentRequest)) commentsLoading.value = false;
  }
}

function handleCommentSortChange(selection: CommentSortSelection) {
  commentsSortMode.value = selection.mode;
  commentsAuthorOnly.value = selection.authorOnly;
  void loadComments(true);
}

// 同一组件复用于 /goods/lists/:feedId：路由参数变化时 Vue 会复用实例，
// 不监听 feedId 会让页面继续显示上一个清单的内容而地址栏已变成新清单。
watch(() => props.feedId, () => {
  feed.value = null;
  items.value = [];
  loadAll(true);
});

watch(() => settingsStore.settings.commentDefaultSortMode, (sortMode) => {
  commentsSortMode.value = sortMode;
  commentsAuthorOnly.value = false;
  void loadComments(true);
});

function loadAll(isRefresh = false) {
  void loadFeed();
  void loadComments(isRefresh);
}

function handleScroll() {
  // 商品条目随 Feed 详情一次性返回，无需滚动分页。
}

function handleVote(_item: any, _value: number) {
  // 投票成功后的本地刷新，确保 isVote/vote_num 与后台一致
  void loadItems();
}

async function removeItem(item: any) {
  const goodsId = String(item?.product_goods_id ?? '');
  const cancelFeedId = String(item?.feed_id ?? props.feedId);
  if (!goodsId) {
    showToast('缺少商品参数', 'error');
    return;
  }
  try {
    await CoolapkTauriAPI.deleteGoodsListItems(cancelFeedId, goodsId);
    items.value = items.value.filter((i) => itemKey(i) !== itemKey(item));
    // 顶部「N 件好物」读的是 goodsListInfo.item_num，列表卡片读的是行注册表：
    // 只改本地 items 会让两处都停在移除前的数字，直到下一次静默刷新。
    const nextCount = Math.max(0, itemNum.value - 1);
    if (feed.value) {
      const stats: any = feed.value.goodsListInfo || feed.value;
      if (stats && typeof stats === 'object') stats.item_num = nextCount;
    }
    setGoodsRowState(String(props.feedId), { itemNum: nextCount });
    showToast('已移除该好物', 'success');
  } catch (err) {
    showToast(getErrorMessage(err, '移除失败'), 'error');
  }
}

function openItemEdit(item: any) {
  itemEditTarget.value = item;
  itemEditNote.value = item?.note || '';
  itemEditOpen.value = true;
}

function closeItemEdit() {
  if (itemEditSaving.value) return;
  itemEditOpen.value = false;
  itemEditTarget.value = null;
  itemEditNote.value = '';
}

async function saveItemEdit() {
  if (itemEditSaving.value) return;
  const item = itemEditTarget.value;
  if (!item) return;
  itemEditSaving.value = true;
  try {
    await CoolapkTauriAPI.editGoodsListItem({
      feedId: String(item?.feed_id ?? props.feedId),
      goodsId: String(item?.product_goods_id ?? ''),
      note: itemEditNote.value.trim(),
      pic: item?.product_goods_cover || item?.pic || '',
    });
    item.note = itemEditNote.value.trim();
    closeItemEdit();
    showToast('已保存', 'success');
  } catch (err) {
    showToast(getErrorMessage(err, '保存失败'), 'error');
  } finally {
    itemEditSaving.value = false;
  }
}

async function handlePickGoods(goods: any) {
  const goodsId = String(goods?.id ?? '');
  if (!goodsId) {
    showToast('商品 ID 缺失', 'error');
    return;
  }
  try {
    await CoolapkTauriAPI.addGoodsToGoodsList({
      feedId: goodsListId.value,
      goodsId,
      note: '',
      pic: goods?.goods_pic || '',
    });
    pickerOpen.value = false;
    showToast('已添加好物', 'success');
    void loadItems();
  } catch (err) {
    showToast(getErrorMessage(err, '添加失败'), 'error');
  }
}

function openEdit() {
  editListOpen.value = true;
}

function handleListEdited() {
  editListOpen.value = false;
  void loadFeed();
}

function formatRichText(text: string) {
  if (!text) return '';
  return renderCoolapkRichText(text);
}

void loadAll(true);

// 下拉仅刷新当前栏目，不切换筛选、路由或页面实例。
async function refreshMobilePage() { await loadFeed(); await loadComments(true); }
</script>

<style scoped>
.page-container {
  width: 100%;
  max-width: var(--feed-max-width);
  height: 100%;
  overflow-y: auto;
  padding: var(--space-5);
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.state-wrapper {
  padding: var(--space-10) 0;
}

.state-wrapper.is-small {
  padding: var(--space-6) 0;
}

.detail-card {
  background-color: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.detail-cover {
  width: 100%;
  height: 200px;
  background-color: var(--background-secondary);
  position: relative;
}

.detail-cover-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.detail-cover-fallback {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-tertiary);
  font-size: 48px;
}

.detail-info {
  padding: var(--space-4);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.detail-badges {
  display: flex;
  gap: var(--space-2);
  flex-wrap: wrap;
}

.kind-badge,
.vote-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: var(--font-size-caption);
  padding: 3px 10px;
  border-radius: var(--radius-pill);
}

.kind-badge {
  background-color: var(--brand-soft);
  color: var(--brand-primary);
  font-weight: var(--font-weight-semibold);
}

.vote-badge {
  background-color: var(--background-secondary);
  color: var(--text-secondary);
}

.detail-title {
  font-size: var(--font-size-title-md);
  font-weight: var(--font-weight-bold);
  color: var(--text-primary);
  margin: 0;
}

.detail-message {
  font-size: var(--font-size-body);
  color: var(--text-primary);
  line-height: var(--line-height-body);
}

.detail-meta-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-3);
  padding-top: var(--space-3);
  border-top: 1px solid var(--border-light);
}

.detail-stats {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
}

.detail-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.goods-order-error { margin: 10px 0 0; padding: 8px 12px; border-radius: var(--radius-control); background: rgba(239, 68, 68, 0.08); color: var(--danger); font-size: 13px; }

.items-section,
.replies-section {
  background-color: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  padding: var(--space-4);
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-3);
}

.section-title {
  font-size: var(--font-size-body);
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
  margin: 0;
}

.section-count {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}

.items-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.item-edit-body {
  padding: var(--space-2) 0;
}

.text-area {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background-color: var(--surface);
  color: var(--text-primary);
  font-size: var(--font-size-sub);
  padding: 8px 12px;
  outline: none;
  resize: vertical;
  font-family: inherit;
}

.text-area:focus {
  border-color: var(--brand-primary);
}

.is-ranking .detail-card { position:relative; border:0; background:#101010; }
.is-ranking .detail-cover { position:absolute; inset:0; height:100%; opacity:.22; }
.is-ranking .detail-cover::after { content:''; position:absolute; inset:0; background:linear-gradient(transparent,#101010); }
.is-ranking .detail-info { position:relative; padding:64px 24px 24px; }
.is-ranking .detail-title { text-align:center; font-size:26px; font-weight:500; color:white; }
.is-ranking .detail-message { text-align:center; color:#ccc; line-height:1.8; padding:8px 0 20px; }
.is-ranking .detail-badges { display:none; }
.is-ranking .detail-meta-bar { border-top-color: rgba(255, 255, 255, 0.14); }
.is-ranking .detail-stats { color: rgba(255, 255, 255, 0.78); }
.is-ranking .detail-actions :deep(.app-button) {
  background: rgba(255, 255, 255, 0.12);
  border: 1px solid rgba(255, 255, 255, 0.22);
  color: #f4f6f8;
  border-radius: var(--radius-pill);
}
.is-ranking .detail-actions :deep(.app-button:hover:not(:disabled)) {
  background: rgba(255, 255, 255, 0.22);
  border-color: rgba(255, 255, 255, 0.36);
  color: #ffffff;
}
.is-ranking .detail-info :deep(.feed-header) { --text-primary:#ccc; --text-secondary:#ccc; --text-tertiary:#aaa; }
.is-ranking .items-section { border-radius:18px; }
.page-container > .detail-card, .page-container > .items-section, .page-container > .replies-section { flex-shrink: 0; }
@media(max-width:720px) {
  .page-container.is-ranking { padding:0 0 24px; gap:0; max-width:none; }
  .is-ranking .detail-card { border-radius:0; }
  .is-ranking .detail-info { padding:90px 20px 24px; }
  .is-ranking .detail-title { font-size:24px; }
  .is-ranking .items-section { margin-top:-1px; z-index:1; }
}

.ranking-bottom-actions { position:sticky; bottom:12px; z-index:3; margin-top:auto; flex-shrink:0; }
.ranking-bottom-actions :deep(.feed-action-bar) { border:0; padding:0; background:transparent; }
.ranking-bottom-actions :deep(.feed-action-bar.official-detail-actions) { position:relative; inset:auto; width:100%; max-width:640px; margin-inline:auto; }
@media(max-width:720px) { .ranking-bottom-actions { margin-inline:16px; } }

.is-ranking .replies-section { padding:12px 0 80px; border:0; }
.is-ranking .replies-section :deep(.comment-toolbar) { top:0; }
</style>
