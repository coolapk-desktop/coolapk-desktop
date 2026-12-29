import { computed, nextTick, ref, watch, type Ref } from 'vue';
import { CoolapkTauriAPI } from '../../../api/coolapk';
import { loadStatisticsReplies } from '../../../utils/feedStatistics';
import { htmlToPlainText } from '../../../utils/htmlText';
import { trackInitialScrollAnchor } from '../../../utils/initialScrollAnchor';
import { routeNavigationIsHistory } from '../../../utils/routeScroll';
import {
  formatCommentAbsoluteTime,
  formatCommentTime,
  mergeReplies,
  sortComments,
  type CommentSortMode,
} from '../../../utils/commentList';
import { getCommentText, getEmbeddedSubReplies, itemKey } from './commentDisplayHelpers';

const RELATIVE_TIME_TICK_MS = 30_000;

function findScrollableParent(element: HTMLElement): HTMLElement | null {
  const markedRoot = element.closest<HTMLElement>('[data-resource-scroll-root]');
  if (markedRoot && markedRoot !== element) {
    return markedRoot;
  }
  let parent = element.parentElement;
  while (parent) {
    const style = window.getComputedStyle(parent);
    if (
      /(auto|scroll|overlay)/.test(`${style.overflowY} ${style.overflowX}`)
      && parent.scrollHeight > parent.clientHeight
    ) {
      return parent;
    }
    parent = parent.parentElement;
  }
  return null;
}

export interface UseCommentTreeAndSearchOptions {
  feedId: () => string | number | undefined;
  targetReplyId: () => string | undefined;
  preserveApiOrder: () => boolean;
  comments: () => any[];
  pinnedComments: () => any[];
  totalCommentCount: () => number | string | null | undefined;
  loading: () => boolean | undefined;
  error: () => string | undefined;
  hasMoreComments: () => boolean | undefined;
  loadingMoreComments: () => boolean | undefined;
  loadMoreError: () => string | undefined;
  sectionRef: Ref<HTMLElement | null>;
  commentSortMode: Ref<CommentSortMode>;
  authorOnly: Ref<boolean>;
  pinnedReplies: Ref<any[]>;
  releasedPinnedReplies: Ref<any[]>;
  deletedCommentIds: Ref<Set<string>>;
  hiddenReplyIds: Ref<Set<string>>;
  expandedFloorIds: Ref<Set<string>>;
  isAuthor: (item: any) => boolean;
  isPinnedComment: (item: any) => boolean;
  mergeReplyDetail: (item: any) => any;
  getSubReplyRows: (floor: any) => any[];
  getVisibleSubReplies: (floor: any) => any[];
  collectAuthorReplies: (items: any[]) => any[];
  onLoadMoreComments: () => void;
}

export function useCommentTreeAndSearch(options: UseCommentTreeAndSearchOptions) {
  const absoluteTimeIds = ref<Set<string>>(new Set());
  const nowSeconds = ref(Math.floor(Date.now() / 1000));
  let relativeTimeTimer: number | null = null;
  let sectionActive = false;

  function syncNowSeconds() {
    const next = Math.floor(Date.now() / 1000);
    if (next !== nowSeconds.value) nowSeconds.value = next;
  }

  function stopRelativeTimeTicker() {
    if (relativeTimeTimer !== null) {
      window.clearInterval(relativeTimeTimer);
      relativeTimeTimer = null;
    }
  }

  function startRelativeTimeTicker() {
    syncNowSeconds();
    stopRelativeTimeTicker();
    if (!sectionActive || document.visibilityState === 'hidden') return;
    relativeTimeTimer = window.setInterval(syncNowSeconds, RELATIVE_TIME_TICK_MS);
  }

  function handleRelativeTimeVisibilityChange() {
    if (document.visibilityState === 'hidden') stopRelativeTimeTicker();
    else startRelativeTimeTicker();
  }

  watch([options.comments, options.pinnedComments], syncNowSeconds);

  function isAbsoluteTimeVisible(item: any): boolean {
    return absoluteTimeIds.value.has(itemKey(item));
  }

  function displayCommentTime(item: any): string {
    return isAbsoluteTimeVisible(item)
      ? formatCommentAbsoluteTime(item)
      : formatCommentTime(item, nowSeconds.value);
  }

  function toggleCommentTime(item: any) {
    const key = itemKey(item);
    const nextSet = new Set(absoluteTimeIds.value);
    if (nextSet.has(key)) nextSet.delete(key);
    else nextSet.add(key);
    absoluteTimeIds.value = nextSet;
  }

  const loadMoreSentinel = ref<HTMLElement | null>(null);
  let loadMoreObserver: IntersectionObserver | null = null;

  function disconnectLoadMoreObserver() {
    loadMoreObserver?.disconnect();
    loadMoreObserver = null;
  }

  function refreshLoadMoreObserver() {
    disconnectLoadMoreObserver();
    if (
      !options.hasMoreComments() ||
      options.loadingMoreComments() ||
      options.loadMoreError() ||
      !loadMoreSentinel.value ||
      typeof IntersectionObserver === 'undefined'
    ) {
      return;
    }

    const root = findScrollableParent(loadMoreSentinel.value);
    loadMoreObserver = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        options.onLoadMoreComments();
      }
    }, { root, rootMargin: '0px 0px 200px 0px', threshold: 0 });
    loadMoreObserver.observe(loadMoreSentinel.value);
  }

  const targetComments = ref<any[]>([]);
  const targetReplyError = ref('');
  let targetRequest = 0;
  let scrolledTarget = '';
  let stopTargetAnchor: (() => void) | undefined;

  const commentSearchOpen = ref(false);
  const commentSearchInput = ref<HTMLInputElement>();
  const commentSearchQuery = ref('');
  const commentSearchTerms = computed(() => commentSearchQuery.value.toLowerCase().split(/\s+/).filter(Boolean));
  const commentSearchLoading = ref(false);
  const commentSearchComplete = ref(false);
  const commentSearchError = ref('');
  const searchFloors = ref<any[]>([]);
  let searchController: AbortController | undefined;

  function filterAuthorOnlyComments(comments: any[]): any[] {
    const result: any[] = [];
    comments.forEach((floor) => {
      const authorReplies = options.collectAuthorReplies(options.getSubReplyRows(floor));
      if (options.isAuthor(floor)) {
        result.push({ ...floor, replyRows: authorReplies, replyRowsCount: authorReplies.length });
      } else if (authorReplies.length > 0) {
        result.push({ ...floor, replyRows: authorReplies, replyRowsCount: authorReplies.length, authorOnlyContext: true });
      }
    });
    return result;
  }

  /**
   * 自动树形构建算法 (Tree Aggregation)：
   * 将平铺的回复数组聚合成真实的【一级楼层 -> 二级楼中楼 (replyRows)】嵌套树！
   */
  const nestedComments = computed(() => {
    // 官方 topReplyRows 独立于普通分页；置顶优先、按 ID 去重。
    const pinned = options.pinnedReplies.value.filter(item => !options.authorOnly.value || options.isAuthor(item));
    const local = mergeReplies(mergeReplies(options.comments() || [], targetComments.value), options.releasedPinnedReplies.value);
    const comments = mergeReplies(pinned, commentSearchTerms.value.length ? mergeReplies(local, searchFloors.value) : local)
      .filter(item => !options.deletedCommentIds.value.has(String(item.id)) && !options.hiddenReplyIds.value.has(String(item.id)));
    if (!comments.length) return [];

    const topMap = new Map<string, any>();
    const topList: any[] = [];
    const orphanSubs: any[] = [];

    // 第一遍扫描：识别一级楼层与已有 replyRows
    const feedIdStr = String(options.feedId() || '');

    comments.forEach((rawItem) => {
      const enrichedItem = options.mergeReplyDetail(rawItem);
      const item = {
        ...enrichedItem,
        replyRows: Array.isArray(rawItem.replyRows)
          ? rawItem.replyRows.map(options.mergeReplyDetail)
          : Array.isArray(rawItem.rlist)
            ? rawItem.rlist.map(options.mergeReplyDetail)
            : [],
      };

      const ridStr = String(item.rid || '0');
      const rridStr = String(item.rrid || '0');

      // 只有当 rid/rrid 既不为 '0' 也不等于原动态 feedId 时，才是楼中楼二层回复
      const isSub = Boolean(
        (rridStr !== '0' && rridStr !== feedIdStr) ||
        (ridStr !== '0' && ridStr !== feedIdStr)
      );

      if (!isSub) {
        topMap.set(String(item.id), item);
        topList.push(item);
      } else {
        orphanSubs.push(item);
      }
    });

    // 第二遍扫描：将游离的二级回复按 parent ID (rid/rrid) 挂载到父级楼层中
    orphanSubs.forEach((subItem) => {
      const parentId = String(subItem.rrid || subItem.rid || '');
      if (parentId && topMap.has(parentId)) {
        const parent = topMap.get(parentId);
        parent.replyRows = mergeReplies(parent.replyRows, [subItem]);
      } else {
        // 如果找不到父级，自身升格为楼层，但内嵌其回复关系
        topList.push({
          ...subItem,
          replyRows: subItem.replyRows || [],
        });
      }
    });

    // 保留原预览；完整分页由 getSubReplyRows 读取，避免展开污染收起后的显示。
    return topList;
  });

  const sortedComments = computed(() => {
    // 应用页通过官方 listType 请求排序，不能再按全局评论设置重排。
    const visibleComments = options.authorOnly.value ? filterAuthorOnlyComments(nestedComments.value) : nestedComments.value;
    // APK 的楼主筛选由 fromFeedAuthor=1 决定顺序，不叠加当前排序按钮的本地排序。
    const rows = options.preserveApiOrder() ? nestedComments.value
      : options.authorOnly.value ? visibleComments : sortComments(visibleComments, options.commentSortMode.value);
    // 切换最新/热门时，仍保留官方置顶区，普通楼层保持各自排序。
    const pinned = nestedComments.value.filter(item => options.isPinnedComment(item));
    const visibleById = new Map(rows.map(item => [String(item.id), item]));
    return [
      ...pinned.filter(item => visibleById.has(String(item.id))).map(item => visibleById.get(String(item.id))),
      ...rows.filter(item => !options.isPinnedComment(item)),
    ];
  });

  function closeCommentSearch() {
    commentSearchOpen.value = false;
    commentSearchQuery.value = '';
    commentSearchComplete.value = false;
    commentSearchLoading.value = false;
    commentSearchError.value = '';
    searchFloors.value = [];
    searchController?.abort();
  }

  async function toggleCommentSearch() {
    if (commentSearchOpen.value) return closeCommentSearch();
    commentSearchOpen.value = true;
    await nextTick();
    commentSearchInput.value?.focus();
  }

  watch(options.feedId, closeCommentSearch);

  async function loadAllCommentsForSearch() {
    if (commentSearchLoading.value) return;
    const signal = (searchController = new AbortController()).signal;
    commentSearchLoading.value = true;
    commentSearchError.value = '';
    try {
      await loadStatisticsReplies(
        { id: options.feedId() ?? '', replynum: Number(options.totalCommentCount()) || undefined, topReplyRows: options.pinnedReplies.value },
        signal,
        (_, floors) => { searchFloors.value = floors; },
      );
      if (!signal.aborted) commentSearchComplete.value = true;
    } catch (error) {
      if (!signal.aborted) commentSearchError.value = error instanceof Error ? error.message : '评论加载失败';
    } finally {
      if (!signal.aborted) commentSearchLoading.value = false;
    }
  }

  const searchMatches = computed(() => {
    const terms = commentSearchTerms.value;
    const matches = new Map<any, any[]>();
    if (!terms.length) return matches;
    const fetchedById = new Map(searchFloors.value.map(floor => [String(floor.id), floor]));
    function match(item: any) {
      const name = item.username || item.fromUserName || item.userInfo?.username || '';
      const text = `${name} ${htmlToPlainText(getCommentText(item), true, ' ')}`.toLowerCase();
      return terms.every(term => text.includes(term));
    }
    // 命中楼中楼时保留父评论，并用原列表渲染匹配的回复。
    for (const floor of sortedComments.value) {
      const fetched = fetchedById.get(String(floor.id));
      const extra = fetched ? getEmbeddedSubReplies(fetched) : [];
      const children = mergeReplies(options.getSubReplyRows(floor), extra)
        .filter(reply => !options.deletedCommentIds.value.has(String(reply.id)) && (!options.authorOnly.value || options.isAuthor(reply)));
      const matchingChildren = children.filter(match);
      if (match(floor) || matchingChildren.length) matches.set(floor, matchingChildren);
    }
    return matches;
  });

  const visibleComments = computed(() => commentSearchTerms.value.length ? [...searchMatches.value.keys()] : sortedComments.value);

  // 同一回复可能同时出现在楼中楼预览和完整楼层中，只突出更紧凑的楼中楼目标。
  const hasInlineTargetReply = computed(() => Boolean(options.targetReplyId()) && sortedComments.value.some(
    floor => options.getVisibleSubReplies(floor).some(reply => String(reply.id) === options.targetReplyId()),
  ));

  async function loadTargetReply() {
    stopTargetAnchor?.();
    stopTargetAnchor = undefined;
    const request = ++targetRequest;
    const replyId = options.targetReplyId();
    const feedId = String(options.feedId() || '');
    targetComments.value = [];
    targetReplyError.value = '';
    scrolledTarget = '';
    if (!replyId || !feedId) return;
    try {
      const response = await CoolapkTauriAPI.getReplyDetail(replyId);
      if (request !== targetRequest) return;
      const reply = response?.data;
      if (String(reply?.id || '') !== replyId) throw new Error('这条评论不存在或已被删除');
      const replyFeedId = String(reply.feedId || reply.feed_id || '');
      if (replyFeedId && replyFeedId !== feedId) throw new Error('这条评论不属于当前动态');
      // rrid 表示根楼层，rid 表示被回复的评论；根楼层不在首屏时单独补齐。
      const parentId = String(reply.rrid && String(reply.rrid) !== '0' ? reply.rrid : reply.rid || '');
      let parent: any = null;
      if (parentId && parentId !== '0' && parentId !== feedId && parentId !== replyId) {
        const parentResponse = await CoolapkTauriAPI.getReplyDetail(parentId);
        if (request !== targetRequest) return;
        parent = parentResponse?.data;
        if (String(parent?.id || '') !== parentId) throw new Error('评论所在楼层不存在或已被删除');
        options.expandedFloorIds.value = new Set([...options.expandedFloorIds.value, parentId]);
      }
      options.authorOnly.value = false;
      targetComments.value = parent ? [parent, reply] : [reply];
    } catch (error) {
      // Tauri 的后端错误可能直接以字符串返回，保留具体原因供用户判断和重试。
      if (request === targetRequest) {
        targetReplyError.value = error instanceof Error ? error.message : typeof error === 'string' && error.trim() ? error : '目标评论加载失败';
      }
    }
  }

  watch([options.feedId, options.targetReplyId], () => { void loadTargetReply(); }, { immediate: true });

  async function scrollToTargetReply() {
    const key = `${options.feedId()}:${options.targetReplyId()}`;
    if (routeNavigationIsHistory.value || !options.targetReplyId() || options.loading() || scrolledTarget === key) return;
    await nextTick();
    const target = options.sectionRef.value?.querySelector<HTMLElement>('.notification-comment-target');
    if (!target) return;
    target.scrollIntoView?.({ block: 'center', behavior: 'auto' });
    // 正文、图片和楼层高度随后变化时保持目标可见，用户开始操作后不再拉回。
    stopTargetAnchor?.();
    stopTargetAnchor = trackInitialScrollAnchor(target, () => target.scrollIntoView?.({ block: 'center', behavior: 'auto' }));
    scrolledTarget = key;
  }

  watch([sortedComments, options.loading, options.error], () => { void scrollToTargetReply(); }, { flush: 'post' });

  const commentCount = computed(() => {
    const total = options.totalCommentCount();
    if (total !== undefined && total !== null && total !== '') {
      const parsed = Number(total);
      if (Number.isFinite(parsed) && parsed >= 0) return parsed;
    }
    return nestedComments.value.length;
  });

  watch(
    [
      options.hasMoreComments,
      options.loadingMoreComments,
      options.loadMoreError,
      () => sortedComments.value.length,
      loadMoreSentinel,
    ],
    () => {
      void nextTick(refreshLoadMoreObserver);
    },
    { flush: 'post' },
  );

  function activate() {
    sectionActive = true;
    startRelativeTimeTicker();
    void nextTick(refreshLoadMoreObserver);
    scrolledTarget = '';
    void scrollToTargetReply();
  }

  function mount() {
    sectionActive = true;
    startRelativeTimeTicker();
    void nextTick(refreshLoadMoreObserver);
  }

  function deactivate() {
    sectionActive = false;
    stopRelativeTimeTicker();
    disconnectLoadMoreObserver();
    closeCommentSearch();
    stopTargetAnchor?.();
    stopTargetAnchor = undefined;
  }

  function unmount() {
    sectionActive = false;
    stopRelativeTimeTicker();
    disconnectLoadMoreObserver();
    searchController?.abort();
    targetRequest++;
    stopTargetAnchor?.();
  }

  return {
    isAbsoluteTimeVisible,
    displayCommentTime,
    toggleCommentTime,
    handleRelativeTimeVisibilityChange,
    loadMoreSentinel,
    targetComments,
    targetReplyError,
    loadTargetReply,
    commentSearchOpen,
    commentSearchInput,
    commentSearchQuery,
    commentSearchTerms,
    commentSearchLoading,
    commentSearchComplete,
    commentSearchError,
    closeCommentSearch,
    toggleCommentSearch,
    loadAllCommentsForSearch,
    nestedComments,
    sortedComments,
    searchMatches,
    visibleComments,
    hasInlineTargetReply,
    commentCount,
    mount,
    activate,
    deactivate,
    unmount,
  };
}
