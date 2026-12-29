import { computed, ref, shallowRef, type Ref } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useAuthStore } from '../../stores/auth';
import { requestConfirmation } from '../../utils/confirm';
import { getErrorMessage } from '../../utils/errors';
import { showToast } from '../../utils/toast';
import { triggerHapticFeedback } from '../../utils/haptics';
import { favoriteFeedCursorId, favoriteFeedId } from '../../utils/favoriteFeeds';
import { getFeedInteractionType } from '../../utils/feedInteractions';
import { getSearchEntityKind } from '../../utils/searchEntities';
import {
  normalizeFavoriteSearchText,
  removeFavoriteContentIndexEntry,
  searchFavoriteContentIndex,
  syncFavoriteContentIndex,
} from '../../utils/favoriteContentIndex';
import {
  collectionCover,
  collectionId,
  collectionItemId,
  collectionItemInfo,
  collectionOwnerUid,
  feedMatchesItemKey,
  firstValue,
  getCollectionFavoriteCount,
  getCollectionFollowerCount,
  getCollectionItemCount,
  isCollectionItemTop,
  isOwnerCollectionForUser,
  toBool,
} from './favoriteCollectionHelpers';

export interface UseFavoriteCollectionDetailOptions {
  collections: Ref<any[]>;
  activeCollectionId: Ref<string>;
  activeCollectionTitle: Ref<string>;
  collectionDetail: Ref<any>;
  collectionItemNum: Ref<number>;
  collectionMoreMenuOpen: Ref<boolean>;
  favoriteAccountId: () => string;
  fetchCollections: () => Promise<void>;
  deleteCollection: (collection: any) => Promise<void>;
}

export function useFavoriteCollectionDetail(options: UseFavoriteCollectionDetailOptions) {
  const authStore = useAuthStore();

  const collectionItems = ref<any[]>([]);
  const collectionItemsLoading = ref(false);
  const collectionItemsLoadingMore = ref(false);
  const collectionItemsError = ref('');
  const collectionItemsPage = ref(1);
  const collectionItemsNoMore = ref(false);
  const collectionItemsFirstItem = ref('');
  const collectionItemsLastItem = ref('');

  // 收藏单快速切换竞态：详情与条目请求各自递增序号，只有最新一次请求的响应允许回填。
  let collectionDetailRequestSequence = 0;
  let collectionItemsRequestSequence = 0;

  const collectionContentSearchKeyword = ref('');
  const collectionContentSearchIds = ref<Set<string>>(new Set());
  const collectionContentSearchLoading = ref(false);
  let collectionContentSearchTimer: ReturnType<typeof setTimeout> | null = null;
  let collectionContentSearchVersion = 0;

  const collectionFavnum = ref(0);
  const collectionFollownum = ref(0);
  const collectionFollowed = ref(false);
  const collectionLiked = ref(false);
  const collectionFollowPending = ref(false);
  const collectionLikePending = ref(false);
  const collectionCleanupPending = ref(false);
  const collectionItemActionId = ref('');
  const collectionPinRequest = shallowRef<{ itemId: string } | null>(null);
  const collectionMultiSelectMode = ref(false);
  const collectionSelectedIds = ref<Set<string>>(new Set());
  const collectionBatchRemoving = ref(false);
  const collectionTransferMode = ref<'copy' | 'move' | null>(null);
  const collectionTransferTarget = ref('');
  const collectionTransferBusy = ref(false);
  const collectionTransferError = ref('');

  const transferTargets = computed(() =>
    options.collections.value.filter(
      item => collectionId(item) && collectionId(item) !== options.activeCollectionId.value && isOwnerCollectionForUser(item, authStore.user?.uid),
    ),
  );

  const hasCollectionMoreActions = computed(() => Boolean(options.activeCollectionId.value));

  // 单条内容是否命中搜索：命中正文索引 id，或标题/摘要包含全部关键词。
  function itemMatchesContentSearch(item: any, rawKeyword: string): boolean {
    const keywords = normalizeFavoriteSearchText(rawKeyword).split(' ').filter(Boolean);
    if (keywords.length === 0) return true;
    // 正文索引按 favoriteFeedId 建键（id → feedId → entityId），这里必须用同一口径：
    // 实体包装条目只有 entityId 时，按 id/feedId 比对永远命中不了索引。
    const itemId = favoriteFeedId(item);
    if (itemId && collectionContentSearchIds.value.has(itemId)) return true;
    const summary = normalizeFavoriteSearchText(`${item?.title || ''}\n${item?.message || item?.description || ''}`);
    return keywords.every(keyword => summary.includes(keyword));
  }

  const filteredCollectionItems = computed(() => {
    const keyword = collectionContentSearchKeyword.value.trim();
    if (!keyword) return collectionItems.value;
    return collectionItems.value.filter((item) => itemMatchesContentSearch(item, keyword));
  });

  async function runCollectionContentSearch() {
    const keyword = collectionContentSearchKeyword.value.trim();
    const accountId = options.favoriteAccountId();
    const requestVersion = ++collectionContentSearchVersion;
    if (!keyword || !accountId) {
      collectionContentSearchIds.value = new Set();
      collectionContentSearchLoading.value = false;
      return;
    }
    collectionContentSearchLoading.value = true;
    try {
      const results = await searchFavoriteContentIndex(accountId, keyword, 10_000);
      if (requestVersion !== collectionContentSearchVersion) return;
      collectionContentSearchIds.value = new Set(results.map(entry => entry.feedId));
      // 历史收藏没有正文索引，搜索只覆盖已缓存索引与已加载条目；
      // 条目较多且一条都没命中时提示用户，避免误以为没有收藏。
      if (collectionItems.value.length >= 50 && !collectionItems.value.some(item => itemMatchesContentSearch(item, keyword))) {
        showToast('仅搜索已缓存内容，较早的历史收藏可能未包含在结果中', 'warning');
      }
    } catch (error) {
      if (requestVersion === collectionContentSearchVersion) console.warn('搜索收藏单正文索引失败:', error);
    } finally {
      if (requestVersion === collectionContentSearchVersion) collectionContentSearchLoading.value = false;
    }
  }

  function scheduleCollectionContentSearch() {
    if (collectionContentSearchTimer) clearTimeout(collectionContentSearchTimer);
    collectionContentSearchTimer = setTimeout(() => {
      collectionContentSearchTimer = null;
      void runCollectionContentSearch();
    }, 180);
  }

  function clearContentSearchTimer() {
    if (collectionContentSearchTimer) {
      clearTimeout(collectionContentSearchTimer);
      collectionContentSearchTimer = null;
    }
  }

  function removeCollectionItemsByKey(key: string | number): number {
    const before = collectionItems.value.length;
    collectionItems.value = collectionItems.value.filter((item: any) => !feedMatchesItemKey(item, key));
    return before - collectionItems.value.length;
  }

  /** 条目被移出列表后同步收藏单条目数（详情头部与收藏单列表共用），避免计数与列表不一致。 */
  function syncCollectionItemCount(removed: number) {
    if (removed <= 0) return;
    options.collectionItemNum.value = Math.max(0, options.collectionItemNum.value - removed);
    const current = options.collections.value.find(collection => collectionId(collection) === options.activeCollectionId.value);
    if (current) current.itemNum = options.collectionItemNum.value;
  }

  // 正文索引清理的失败可见性：这里处于热点路径（列表滚动逐条联动、批量删除连打），
  // 不能每条失败都弹 toast；策略是失败先重试一次，仍失败写诊断日志，只有连续多次
  // 失败（索引大概率整体不可用，如断网）才聚合提示一次，成功后复位计数与提示闸门。
  let contentIndexRemoveConsecutiveFailures = 0;
  let contentIndexRemoveFailureNotified = false;
  async function removeContentIndexEntryWithVisibility(accountId: string | number, feedId: string | number) {
    const reset = () => {
      contentIndexRemoveConsecutiveFailures = 0;
      contentIndexRemoveFailureNotified = false;
    };
    try {
      await removeFavoriteContentIndexEntry(accountId, feedId);
      reset();
    } catch {
      try {
        await removeFavoriteContentIndexEntry(accountId, feedId);
        reset();
      } catch (error) {
        contentIndexRemoveConsecutiveFailures += 1;
        console.error('[FavoritesPage] 收藏正文索引清理失败（已重试 1 次，内容可能残留在正文搜索中）:', { feedId: String(feedId), consecutiveFailures: contentIndexRemoveConsecutiveFailures }, error);
        if (!contentIndexRemoveFailureNotified && contentIndexRemoveConsecutiveFailures >= 3) {
          contentIndexRemoveFailureNotified = true;
          showToast('收藏正文索引清理失败，已移除的内容可能仍出现在正文搜索中', 'warning', 5000);
        }
      }
    }
  }

  function handleFeedDeleted(id: string | number) {
    // 删除动态与取消收藏都是「条目从收藏单消失」，计数口径必须一致。
    syncCollectionItemCount(removeCollectionItemsByKey(id));
    void removeContentIndexEntryWithVisibility(options.favoriteAccountId(), id);
  }

  function handleFavoriteChanged(payload: { id: string | number; favorited: boolean }) {
    if (payload.favorited) return;
    syncCollectionItemCount(removeCollectionItemsByKey(payload.id));
    void removeContentIndexEntryWithVisibility(options.favoriteAccountId(), payload.id);
  }

  // 全选只作用于当前可见（含搜索过滤后）的条目：隐藏条目被静默选中会让用户误删。
  const collectionMultiSelectTotal = computed(() => filteredCollectionItems.value.filter((item: any) => collectionItemId(item)).length);
  const allCollectionItemsSelected = computed(() => collectionMultiSelectTotal.value > 0 && collectionSelectedIds.value.size >= collectionMultiSelectTotal.value);

  /** 清空多选状态（含选择集合），切换单、刷新、退出详情时必须调用，避免选择跨收藏单残留。 */
  function clearCollectionMultiSelect() {
    collectionTransferMode.value = null;
    collectionMultiSelectMode.value = false;
    collectionSelectedIds.value = new Set();
    collectionBatchRemoving.value = false;
  }

  function enterCollectionMultiSelect() {
    options.collectionMoreMenuOpen.value = false;
    collectionMultiSelectMode.value = true;
  }

  function exitCollectionMultiSelect() {
    collectionMultiSelectMode.value = false;
    collectionSelectedIds.value = new Set();
  }

  function toggleCollectionItemSelect(item: any) {
    const id = collectionItemId(item);
    if (!id) return;
    const next = new Set(collectionSelectedIds.value);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    collectionSelectedIds.value = next;
  }

  function toggleAllCollectionItems() {
    if (allCollectionItemsSelected.value) {
      collectionSelectedIds.value = new Set();
      return;
    }
    collectionSelectedIds.value = new Set(
      filteredCollectionItems.value
        .map((item: any) => collectionItemId(item))
        .filter((id: string) => Boolean(id)),
    );
  }

  function canPinCollectionItem(item: any): boolean {
    const accountUid = String(authStore.user?.uid ?? '');
    const ownerUid = collectionOwnerUid(options.collectionDetail.value) || String(collectionItemInfo(item)?.uid ?? '');
    return authStore.isLoggedIn && !!accountUid && accountUid === ownerUid && /^[1-9]\d*$/.test(collectionItemId(item));
  }

  async function toggleCollectionItemTop(item: any) {
    if (!canPinCollectionItem(item) || collectionPinRequest.value || collectionItemActionId.value
      || collectionItemsLoading.value || collectionMultiSelectMode.value) return;
    const request = { itemId: collectionItemId(item) };
    const accountUid = String(authStore.user?.uid ?? '');
    const top = !isCollectionItemTop(item);
    collectionPinRequest.value = request;
    // 触屏滚到条目时可能刚好触发翻页。完成置顶后用更新后的游标重发，丢弃旧排序的分页响应。
    const resumePagination = collectionItemsLoadingMore.value;
    if (resumePagination) {
      collectionItemsRequestSequence += 1;
      collectionItemsLoadingMore.value = false;
    }
    const isCurrent = () => collectionPinRequest.value === request && authStore.isLoggedIn && String(authStore.user?.uid ?? '') === accountUid;
    try {
      const result = await CoolapkTauriAPI.setCollectionItemTop(request.itemId, top, accountUid);
      if (result?.code !== 200) throw new Error(result?.message || (top ? '置顶失败' : '取消置顶失败'));
      if (!isCurrent()) return;
      const rows = [...collectionItems.value];
      const index = rows.findIndex(row => collectionItemId(row) === request.itemId);
      if (index < 0) return;
      const [row] = rows.splice(index, 1);
      const firstUnpinned = rows.findIndex(row => !isCollectionItemTop(row));
      // 官方将新置顶条目放到最前，取消时放在其余置顶条目之后。
      rows.splice(top ? 0 : firstUnpinned < 0 ? rows.length : firstUnpinned, 0, {
        ...row,
        collectionItem: { ...collectionItemInfo(row), is_top: Number(top) },
      });
      collectionItems.value = rows;
      collectionItemsFirstItem.value = favoriteFeedCursorId(rows[0]);
      if (collectionItemsLastItem.value === favoriteFeedCursorId(row)) {
        collectionItemsLastItem.value = favoriteFeedCursorId(rows.at(-1));
      }
      showToast(top ? '已置顶到收藏单' : '已取消置顶', 'success');
    } catch (failure) {
      if (isCurrent()) showToast(getErrorMessage(failure, top ? '置顶失败' : '取消置顶失败'), 'error');
    } finally {
      if (collectionPinRequest.value === request) {
        const shouldResume = resumePagination && isCurrent();
        collectionPinRequest.value = null;
        if (shouldResume) void fetchCollectionItems(false);
      }
    }
  }

  async function clearInvalidCollectionItems() {
    if (!options.activeCollectionId.value || collectionCleanupPending.value) return;
    const confirmed = await requestConfirmation({ title: '清理失效内容', message: '确定清理这个收藏单中的失效内容吗？酷安会在后台处理，通常需要几分钟。', confirmText: '确认清理', danger: true });
    if (!confirmed) return;
    collectionCleanupPending.value = true;
    try {
      await CoolapkTauriAPI.clearCollectionInvalidItems(options.activeCollectionId.value);
      showToast('清理请求已提交', 'success');
      // 失效内容被服务端移出收藏后同样需要剪枝正文索引：复用全量同步的 removed 剪枝，聚合一次完成。
      void syncFavoriteContentIndex(options.favoriteAccountId()).catch((error) => console.warn('清理失效内容后同步正文索引失败:', error));
      await fetchCollectionItems(true);
    } catch (err) {
      showToast(getErrorMessage(err, '清理失效内容失败'), 'error');
    } finally {
      collectionCleanupPending.value = false;
    }
  }

  function handleMenuCleanup() {
    options.collectionMoreMenuOpen.value = false;
    void clearInvalidCollectionItems();
  }

  function handleMenuDelete() {
    options.collectionMoreMenuOpen.value = false;
    void options.deleteCollection(options.collectionDetail.value);
  }

  /** 单条移除核心：列表移除、计数同步与正文索引清理的唯一口径，单条与批量路径共用。 */
  async function removeCollectionItemCore(item: any): Promise<{ ok: boolean; error?: unknown }> {
    const itemId = collectionItemId(item);
    if (!itemId) return { ok: false, error: new Error('收藏内容缺少条目标识') };
    try {
      await CoolapkTauriAPI.removeCollectionItem(itemId);
      collectionItems.value = collectionItems.value.filter(current => collectionItemId(current) !== itemId);
      // 与取消收藏/删除动态共用同一条计数口径，避免三处各写一份。
      syncCollectionItemCount(1);
      // 与取消收藏/删除动态路径一致：移除条目后同步清理正文索引，避免搜索命中已移除内容。
      const feedKey = favoriteFeedId(item) || itemId;
      void removeContentIndexEntryWithVisibility(options.favoriteAccountId(), feedKey);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err };
    }
  }

  async function removeCollectionItem(item: any) {
    const itemId = collectionItemId(item);
    if (!itemId || collectionItemActionId.value || collectionPinRequest.value) return;
    const confirmed = await requestConfirmation({ title: '移除收藏内容', message: '确定只从当前收藏单移除这条内容吗？原内容不会被删除。', confirmText: '移除', danger: true });
    if (!confirmed || collectionPinRequest.value) return;
    collectionItemActionId.value = itemId;
    const result = await removeCollectionItemCore(item);
    if (result.ok) showToast('已从收藏单移除', 'success');
    else showToast(getErrorMessage(result.error, '移除收藏内容失败'), 'error');
    collectionItemActionId.value = '';
  }

  /** 批量移除：串行逐条复用单条核心逻辑，单条失败不中断，结束后统一汇报并退出多选。 */
  async function removeSelectedCollectionItems() {
    if (collectionBatchRemoving.value || collectionSelectedIds.value.size === 0) return;
    collectionBatchRemoving.value = true;
    const targetIds = Array.from(collectionSelectedIds.value);
    let removed = 0;
    let failed = 0;
    for (const itemId of targetIds) {
      const item = collectionItems.value.find(current => collectionItemId(current) === itemId);
      if (!item) {
        // 条目已不在列表（无法重试）：计入失败并取消其勾选。
        failed += 1;
        collectionSelectedIds.value.delete(itemId);
        continue;
      }
      const result = await removeCollectionItemCore(item);
      if (result.ok) {
        removed += 1;
        collectionSelectedIds.value.delete(itemId);
      } else {
        // 失败项保留勾选与多选模式，用户可直接重试，不必重新逐条勾选。
        failed += 1;
      }
    }
    if (failed === 0) {
      showToast('已移除 ' + removed + ' 条', 'success');
      clearCollectionMultiSelect();
      return;
    }
    collectionBatchRemoving.value = false;
    showToast('已移除 ' + removed + ' 条，失败 ' + failed + ' 条', 'error', 5000, [
      { label: '重试失败项', onClick: () => { void removeSelectedCollectionItems(); } },
    ]);
  }

  function openCollectionTransfer(mode: 'copy' | 'move') {
    if (collectionTransferBusy.value || !collectionSelectedIds.value.size || !transferTargets.value.length) return;
    collectionTransferTarget.value = '';
    collectionTransferError.value = '';
    collectionTransferMode.value = mode;
  }

  function closeCollectionTransfer() {
    if (!collectionTransferBusy.value) collectionTransferMode.value = null;
  }

  async function transferSelectedCollectionItems() {
    const mode = collectionTransferMode.value;
    const uid = options.favoriteAccountId();
    const source = options.activeCollectionId.value;
    const destination = collectionTransferTarget.value;
    if (!mode || !uid || !source || collectionTransferBusy.value || !transferTargets.value.some(item => collectionId(item) === destination)) return;
    collectionTransferBusy.value = true;
    collectionTransferError.value = '';
    const current = () => options.favoriteAccountId() === uid && options.activeCollectionId.value === source && collectionTransferMode.value === mode;
    let completed = 0;
    let failed = 0;
    try {
      for (const itemId of Array.from(collectionSelectedIds.value)) {
        if (!current()) return;
        const item = collectionItems.value.find(row => collectionItemId(row) === itemId);
        const feedId = favoriteFeedId(item);
        if (!/^[1-9]\d*$/.test(feedId) || !['feed', 'answer', 'question'].includes(getSearchEntityKind(item))) { failed++; continue; }
        try {
          const collectionOptions = await CoolapkTauriAPI.getFeedCollectionOptions(feedId);
          if (!current()) return;
          const alreadySaved = collectionOptions.some((option: any) => collectionId(option) === destination && toBool(option.isBeCollected ?? option.is_be_collected));
          const type = getFeedInteractionType(item);
          const trace = String(item.trace || '');
          if (!alreadySaved) {
            const result = await CoolapkTauriAPI.updateCollectionItem(feedId, destination, '', type, trace, uid);
            if (result?.code !== 200) throw new Error(result?.message || '无法保存到目标收藏单');
          }
          if (!current()) return;
          // 目标已有收藏或写入成功后才移出来源，失败可重试且保留原收藏。
          if (mode === 'move') {
            const result = await CoolapkTauriAPI.updateCollectionItem(feedId, '', source, type, trace, uid);
            if (result?.code !== 200) throw new Error(result?.message || '无法从原收藏单移出');
            if (!current()) return;
            collectionItems.value = collectionItems.value.filter(row => collectionItemId(row) !== itemId);
            syncCollectionItemCount(1);
          }
          collectionSelectedIds.value.delete(itemId);
          completed++;
        } catch { failed++; }
      }
      if (!current()) return;
      if (completed) {
        void syncFavoriteContentIndex(uid).catch(error => console.warn('转存后同步收藏正文索引失败', error));
        void options.fetchCollections();
        showToast('已' + (mode === 'move' ? '移动' : '复制') + ' ' + completed + ' 项', 'success');
      }
      if (failed) collectionTransferError.value = failed + ' 项未转存，仍保留在原收藏单。';
      else clearCollectionMultiSelect();
    } finally { collectionTransferBusy.value = false; }
  }

  function applyCollectionDetail(detail: any, fallback: any) {
    const source = detail && Object.keys(detail).length > 0 ? detail : fallback;
    // 只接受属于当前收藏单的详情数据，防止切号时旧响应覆盖新收藏单的标题/封面/条目数。
    const sourceCollectionId = collectionId(source) || collectionId(fallback);
    if (sourceCollectionId && options.activeCollectionId.value && sourceCollectionId !== String(options.activeCollectionId.value)) return;
    const fav = firstValue(source, ['fav_num', 'favnum', 'favNum', 'like_num', 'likeNum'])
      ?? firstValue(fallback, ['fav_num', 'favnum', 'favNum', 'like_num', 'likeNum']);
    if (fav !== undefined && fav !== null) {
      collectionFavnum.value = Number(fav);
    }

    const follow = firstValue(source, ['follow_num', 'follownum', 'followNum'])
      ?? firstValue(fallback, ['follow_num', 'follownum', 'followNum']);
    if (follow !== undefined && follow !== null) {
      collectionFollownum.value = Number(follow);
    }

    const itemNum = firstValue(source, ['item_num', 'itemNum', 'itemnum', 'feed_num', 'feedNum', 'count'])
      ?? firstValue(fallback, ['item_num', 'itemNum', 'itemnum', 'feed_num', 'feedNum', 'count']);
    if (itemNum !== undefined && itemNum !== null) {
      options.collectionItemNum.value = Number(itemNum);
    }

    collectionFollowed.value = toBool(
      firstValue(source, ['isFollowed', 'isFollow', 'is_followed'])
      ?? firstValue(source?.userAction, ['isFollowed', 'isFollow'])
      ?? firstValue(fallback, ['isFollowed', 'isFollow', 'is_followed']),
    );
    collectionLiked.value = toBool(
      firstValue(source, ['isLiked', 'isLike', 'is_liked'])
      ?? firstValue(source?.userAction, ['isLiked', 'isLike'])
      ?? firstValue(fallback, ['isLiked', 'isLike', 'is_liked']),
    );
    if (!options.collectionDetail.value.title && (source?.title || fallback?.title)) {
      options.collectionDetail.value = { ...options.collectionDetail.value, title: source?.title || fallback?.title };
    }
    if (!options.collectionDetail.value.description && (source?.description || fallback?.description)) {
      options.collectionDetail.value = { ...options.collectionDetail.value, description: source?.description || fallback?.description };
    }
    if (!collectionCover(options.collectionDetail.value) && (collectionCover(source) || collectionCover(fallback))) {
      options.collectionDetail.value = { ...options.collectionDetail.value, cover: collectionCover(source) || collectionCover(fallback) };
    }
  }

  async function fetchCollectionDetail() {
    const collectionIdValue = String(options.activeCollectionId.value || '');
    if (!collectionIdValue) return;
    const requestId = ++collectionDetailRequestSequence;
    const isStale = () => requestId !== collectionDetailRequestSequence || String(options.activeCollectionId.value || '') !== collectionIdValue;
    try {
      const res = await CoolapkTauriAPI.getCollectionDetail(collectionIdValue);
      if (isStale()) return;
      const detail = res && res.data ? res.data : {};
      options.collectionDetail.value = { ...options.collectionDetail.value, ...detail };
      applyCollectionDetail(detail, options.collections.value.find(c => collectionId(c) === collectionIdValue) || {});
    } catch (err) {
      if (isStale()) return;
      console.warn('获取收藏单详情失败', err);
      applyCollectionDetail({}, options.collections.value.find(c => collectionId(c) === collectionIdValue) || {});
    }
  }

  async function toggleFollowCollection() {
    const targetId = options.activeCollectionId.value;
    const targetUid = options.favoriteAccountId();
    if (!targetId || collectionFollowPending.value) return;
    const nextFollowed = !collectionFollowed.value;
    triggerHapticFeedback(nextFollowed ? 'medium' : 'light');
    collectionFollowPending.value = true;
    try {
      const action = nextFollowed ? CoolapkTauriAPI.followCollection : CoolapkTauriAPI.unfollowCollection;
      const res = await action(targetId);
      if (options.activeCollectionId.value !== targetId || options.favoriteAccountId() !== targetUid) return;
      if (res && res.code === 200) {
        if (collectionFollowed.value !== nextFollowed) {
          collectionFollowed.value = nextFollowed;
          collectionFollownum.value = Math.max(0, collectionFollownum.value + (nextFollowed ? 1 : -1));
        }
      } else {
        console.warn('关注操作失败', res);
        showToast('操作失败，请稍后重试', 'error');
      }
    } catch (err) {
      if (options.activeCollectionId.value !== targetId || options.favoriteAccountId() !== targetUid) return;
      console.warn('关注操作失败', err);
      showToast('操作失败，请检查网络', 'error');
    } finally {
      collectionFollowPending.value = false;
    }
  }

  async function toggleLikeCollection() {
    const targetId = options.activeCollectionId.value;
    const targetUid = options.favoriteAccountId();
    if (!targetId || collectionLikePending.value) return;
    const nextLiked = !collectionLiked.value;
    triggerHapticFeedback(nextLiked ? 'medium' : 'light');
    collectionLikePending.value = true;
    try {
      const action = nextLiked ? CoolapkTauriAPI.likeCollection : CoolapkTauriAPI.unlikeCollection;
      const res = await action(targetId);
      if (options.activeCollectionId.value !== targetId || options.favoriteAccountId() !== targetUid) return;
      if (res && res.code === 200) {
        if (collectionLiked.value !== nextLiked) {
          collectionLiked.value = nextLiked;
          collectionFavnum.value = Math.max(0, collectionFavnum.value + (nextLiked ? 1 : -1));
        }
      } else {
        console.warn('点赞操作失败', res);
        showToast('操作失败，请稍后重试', 'error');
      }
    } catch (err) {
      if (options.activeCollectionId.value !== targetId || options.favoriteAccountId() !== targetUid) return;
      console.warn('点赞操作失败', err);
      showToast('操作失败，请检查网络', 'error');
    } finally {
      collectionLikePending.value = false;
    }
  }

  async function fetchCollectionItems(isRefresh = false) {
    const collectionIdValue = String(options.activeCollectionId.value || '');
    if (!collectionIdValue || collectionPinRequest.value) return;

    if (isRefresh) {
      // 刷新（含切换收藏单）不再被进行中的旧请求阻塞，旧请求的响应会因序号过期被丢弃。
      // 刷新后列表会被替换，多选状态必须同步清空，避免残留选择指向新列表的条目。
      clearCollectionMultiSelect();
      collectionItemsPage.value = 1;
      collectionItemsNoMore.value = false;
      collectionItemsFirstItem.value = '';
      collectionItemsLastItem.value = '';
      collectionItems.value = [];
      collectionItemsLoading.value = true;
      collectionItemsLoadingMore.value = false;
    } else {
      if (collectionItemsLoading.value || collectionItemsLoadingMore.value || collectionItemsNoMore.value) return;
      collectionItemsLoadingMore.value = true;
    }
    collectionItemsError.value = '';

    const requestId = ++collectionItemsRequestSequence;
    const isStale = () => requestId !== collectionItemsRequestSequence || String(options.activeCollectionId.value || '') !== collectionIdValue;
    const page = collectionItemsPage.value;
    const firstItem = collectionItemsFirstItem.value;
    const lastItem = collectionItemsLastItem.value;

    try {
      const res = await CoolapkTauriAPI.getCollectionItemList(collectionIdValue, page, firstItem, lastItem);
      if (isStale()) return;
      const newItems = (res && res.data && Array.isArray(res.data)) ? res.data : [];
      if (newItems.length === 0) {
        collectionItemsNoMore.value = true;
      } else {
        if (isRefresh) {
          collectionItems.value = newItems;
        } else {
          // 去重键必须与分页游标用同一函数（favoriteFeedCursorId，entityId 优先）：
          // 实体包装条目只有 entityId 时 i.id 全为 undefined，按 id 去重会导致每页只剩 1 条。
          const existingIds = new Set(collectionItems.value.map((i: any) => favoriteFeedCursorId(i)));
          collectionItems.value.push(...newItems.filter((i: any) => {
            const key = favoriteFeedCursorId(i);
            // 键为空的条目无法判断重复，保留以免误删。
            return !key || !existingIds.has(key);
          }));
        }
        if (!collectionItemsFirstItem.value) collectionItemsFirstItem.value = favoriteFeedCursorId(collectionItems.value[0]);
        // 游标取本页原始 newItems 末条：若取去重后列表末条，服务端分页重叠时会游标回退、重复拉同一页。
        collectionItemsLastItem.value = favoriteFeedCursorId(newItems[newItems.length - 1]);
        collectionItemsPage.value = page + 1;
      }
    } catch (err: any) {
      if (isStale()) return;
      collectionItemsError.value = err?.message || '加载失败，请检查网络';
    } finally {
      // 过期请求不能改动当前收藏单的 loading 状态，否则新请求的转圈会被旧响应提前关掉。
      if (!isStale()) {
        collectionItemsLoading.value = false;
        collectionItemsLoadingMore.value = false;
      }
    }
  }

  function activateCollection(collection: any) {
    options.activeCollectionId.value = collectionId(collection);
    collectionContentSearchKeyword.value = '';
    collectionContentSearchIds.value = new Set();
    options.activeCollectionTitle.value = collection.title || '收藏单';
    options.collectionDetail.value = { ...collection };
    collectionFavnum.value = getCollectionFavoriteCount(collection);
    collectionFollownum.value = getCollectionFollowerCount(collection);
    options.collectionItemNum.value = getCollectionItemCount(collection);
    collectionFollowed.value = toBool(firstValue(collection, ['isFollowed', 'isFollow', 'is_followed']));
    collectionLiked.value = toBool(firstValue(collection, ['isLiked', 'isLike', 'is_liked']));
    // 切号时同步清空上一个收藏单的列表与分页状态，避免旧内容/旧 loading 影响新收藏单。
    collectionItems.value = [];
    collectionItemsPage.value = 1;
    collectionItemsNoMore.value = false;
    collectionItemsFirstItem.value = '';
    collectionItemsLastItem.value = '';
    collectionItemsError.value = '';
    collectionItemsLoading.value = false;
    collectionItemsLoadingMore.value = false;
    collectionItemActionId.value = '';
    clearCollectionMultiSelect();
    collectionPinRequest.value = null;
    void fetchCollectionDetail();
    void fetchCollectionItems(true);
  }

  function resetCollectionState() {
    collectionPinRequest.value = null;
    options.activeCollectionId.value = '';
    options.activeCollectionTitle.value = '';
    options.collectionDetail.value = {};
    collectionFavnum.value = 0;
    collectionFollownum.value = 0;
    options.collectionItemNum.value = 0;
    collectionFollowed.value = false;
    collectionLiked.value = false;
    collectionItems.value = [];
    collectionItemsPage.value = 1;
    collectionItemsNoMore.value = false;
    collectionItemsFirstItem.value = '';
    collectionItemsLastItem.value = '';
    collectionContentSearchKeyword.value = '';
    collectionContentSearchIds.value = new Set();
    options.collectionMoreMenuOpen.value = false;
    clearCollectionMultiSelect();
  }

  function handleScroll(e: Event) {
    const target = e.target as HTMLElement;
    const { scrollTop, clientHeight, scrollHeight } = target;
    if (scrollTop + clientHeight >= scrollHeight - 120) {
      if (options.activeCollectionId.value) {
        if (!collectionItemsLoading.value && !collectionItemsLoadingMore.value && !collectionItemsNoMore.value) {
          void fetchCollectionItems(false);
        }
      }
    }
  }

  // 移动端下拉刷新复用当前页面的数据加载，保留筛选与页面实例。
  const mobileRefreshBusy = computed(() => collectionItemsLoading.value || collectionItemsLoadingMore.value || !!collectionPinRequest.value);
  async function refreshMobilePage() {
    if (options.activeCollectionId.value) {
      await fetchCollectionDetail();
      await fetchCollectionItems(true);
    } else {
      await options.fetchCollections();
    }
  }

  return {
    collectionItems,
    collectionItemsLoading,
    collectionItemsLoadingMore,
    collectionItemsError,
    collectionItemsNoMore,
    collectionContentSearchKeyword,
    collectionContentSearchLoading,
    filteredCollectionItems,
    collectionFavnum,
    collectionFollownum,
    collectionFollowed,
    collectionLiked,
    collectionFollowPending,
    collectionLikePending,
    collectionCleanupPending,
    collectionItemActionId,
    collectionPinRequest,
    collectionMultiSelectMode,
    collectionSelectedIds,
    collectionBatchRemoving,
    collectionTransferMode,
    collectionTransferTarget,
    collectionTransferBusy,
    collectionTransferError,
    transferTargets,
    hasCollectionMoreActions,
    collectionMultiSelectTotal,
    allCollectionItemsSelected,
    scheduleCollectionContentSearch,
    clearContentSearchTimer,
    handleFeedDeleted,
    handleFavoriteChanged,
    clearCollectionMultiSelect,
    enterCollectionMultiSelect,
    exitCollectionMultiSelect,
    toggleCollectionItemSelect,
    toggleAllCollectionItems,
    canPinCollectionItem,
    toggleCollectionItemTop,
    handleMenuCleanup,
    handleMenuDelete,
    removeCollectionItem,
    removeSelectedCollectionItems,
    openCollectionTransfer,
    closeCollectionTransfer,
    transferSelectedCollectionItems,
    fetchCollectionDetail,
    toggleFollowCollection,
    toggleLikeCollection,
    fetchCollectionItems,
    activateCollection,
    resetCollectionState,
    handleScroll,
    mobileRefreshBusy,
    refreshMobilePage,
  };
}
