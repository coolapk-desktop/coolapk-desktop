import { nextTick, onUnmounted, ref, watch, type Ref } from 'vue';
import type { Router } from 'vue-router';
import type { FeedItem } from '../../../types/feed';
import { CoolapkTauriAPI } from '../../../api/coolapk';
import { useSettingsStore } from '../../../stores/settings';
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
} from '../../../utils/commentList';
import { isCommentHostVisible, registerOpenComments } from '../../../utils/activeCommentTracker';

/** 后续页回包可能带上刚就地插入的评论，合并时按 id 去重，避免同一评论在下一页重复出现。 */
export function dedupeCommentsById(list: any[]): any[] {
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

function findScrollContainer(element: HTMLElement): HTMLElement | null {
  let parent = element.parentElement;
  while (parent) {
    if (parent.classList.contains('feed-scroll-container')) return parent;
    const overflowY = window.getComputedStyle(parent).overflowY;
    if (/(auto|scroll|overlay)/.test(overflowY) && parent.scrollHeight > parent.clientHeight) return parent;
    parent = parent.parentElement;
  }
  return null;
}

function keepCollapsedCardVisible(card: HTMLElement, scrollContainer: HTMLElement | null) {
  const cardRect = card.getBoundingClientRect();
  const viewportTop = scrollContainer ? scrollContainer.getBoundingClientRect().top : 0;
  const viewportBottom = viewportTop + (scrollContainer ? scrollContainer.clientHeight : window.innerHeight);
  if (cardRect.bottom > viewportTop && cardRect.top < viewportBottom) return;

  const currentScrollTop = scrollContainer
    ? scrollContainer.scrollTop
    : (window.scrollY || document.documentElement.scrollTop || document.body.scrollTop);
  const targetScrollTop = cardRect.bottom <= viewportTop
    ? currentScrollTop + cardRect.bottom - viewportBottom
    : currentScrollTop + cardRect.top - viewportTop;
  if (scrollContainer) {
    const maxScrollTop = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);
    scrollContainer.scrollTop = Math.max(0, Math.min(targetScrollTop, maxScrollTop));
    return;
  }

  const documentHeight = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
  const maxScrollTop = Math.max(0, documentHeight - window.innerHeight);
  window.scrollTo({ top: Math.max(0, Math.min(targetScrollTop, maxScrollTop)), behavior: 'auto' });
}

export interface UseFeedCardInlineCommentsOptions {
  feed: () => FeedItem;
  detailMode: () => boolean | undefined;
  replyMode: () => boolean | undefined;
  autoOpenComments: () => boolean | undefined;
  disableInlineComments: () => boolean | undefined;
  cardRef: Ref<HTMLElement | null>;
  componentActive: Ref<boolean>;
  pageVisible: Ref<boolean>;
  hasBlockingOverlay: Ref<boolean>;
  mobileLayout: Ref<boolean>;
  mobileOfficialEnabled: Ref<boolean>;
  opensDetailOnClick: Ref<boolean>;
  isQuestionCard: Ref<boolean>;
  isAnswerCard: Ref<boolean>;
  router: Router;
  openDesktopFeedComments: ((feed: FeedItem) => boolean) | null;
  openQuestionDetail: (atAnswers?: boolean) => boolean;
  openAnswerDetail: (scrollTo?: 'top' | 'comments') => boolean;
  openReplyDetail: () => Promise<void>;
  navigateToOfficialDetail: (scrollTo: 'top' | 'comments') => void;
  onEmitOpenComment: (feed: FeedItem) => void;
}

export function useFeedCardInlineComments(options: UseFeedCardInlineCommentsOptions) {
  const settingsStore = useSettingsStore();

  const showComments = ref(false);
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

  /** 本地就地插入过的评论 id：首次拉第 1 页时服务端可能还没带上它，合并时保留在最前。 */
  const locallyInsertedCommentIds = new Set<string>();

  /** 把本地就地插入、但服务端第 1 页还没返回的评论并回列表最前面。 */
  function mergeLocalComments(pageReplies: any[]): any[] {
    const rows = dedupeCommentsById(pageReplies);
    const pageIds = new Set(rows.map(commentRowId));
    const localRows = comments.value.filter((item: any) => {
      const id = commentRowId(item);
      return Boolean(id) && locallyInsertedCommentIds.has(id) && !pageIds.has(id);
    });
    return [...localRows, ...rows];
  }

  function removeComment(id: string | number) {
    const existed = comments.value.some((c: any) => String(c.id) === String(id));
    comments.value = comments.value.filter((c: any) => String(c.id) !== String(id));
    // 删除成功后回减计数，与发表评论时的 +1 对称，避免总评论数只增不减。
    if (existed) options.feed().replynum = Math.max(0, Number(options.feed().replynum) || 0) - 1;
  }

  /** 评论发表成功后本地累加计数，标题与底栏立即一致，不做整页重拉。 */
  function handleSendComment() {
    options.feed().replynum = Math.max(0, Number(options.feed().replynum) || 0) + 1;
  }

  /**
   * 就地插入接口返回的新评论，保留已加载的分页、置顶区和滚动位置。
   * 楼中楼回复（payload.replyId 有值）只更新计数，其楼层由 FeedCommentSection 自行补齐；
   * 排序由 FeedCommentSection 计算（置顶恒在最前，最新/热门各自重排），这里只放到原始列表最前面。
   */
  function handleCommentCreated(payload: { comment?: any; replyId?: string } = {}) {
    if (payload?.replyId) return;
    const raw = payload?.comment;
    const row = Array.isArray(raw) ? raw[0] : raw;
    const id = row && typeof row === 'object' ? commentRowId(row) : '';
    if (!row || typeof row !== 'object' || !id) return;
    if (comments.value.some((item: any) => commentRowId(item) === id)) return;
    locallyInsertedCommentIds.add(id);
    comments.value = [row, ...comments.value];
    // 分页游标只由服务端已加载页的首尾 ID 维护，本地插入不参与：
    // 第 1 页还没取过时保持 commentsPage 为 0，展开评论区照常取第 1 页再合并本地评论。
  }

  function isCurrentCommentRequest(requestedFeedId: string, currentRequest: number): boolean {
    return currentRequest === commentsRequestVersion
      && requestedFeedId === String(options.feed().id || '');
  }

  async function loadCommentPage(
    requestedFeedId: string,
    page: number,
    cursor?: { firstItem?: string; lastItem?: string },
  ): Promise<any[]> {
    const response = await CoolapkTauriAPI.getFeedReplies(requestedFeedId, page, {
      ...getCommentReplyRequestOptions(commentsSortMode.value, commentsAuthorOnly.value),
      ...cursor,
    });
    return getReplyData(response);
  }

  function updateCommentCursor(pageReplies: any[], resetFirst = false) {
    const cursor = getReplyPageCursor(pageReplies);
    if (resetFirst || !commentsFirstItem) commentsFirstItem = cursor.firstItem;
    if (cursor.lastItem) commentsLastItem = cursor.lastItem;
  }

  async function loadMoreComments() {
    if (
      // 用户已收起评论（可能发生在第 1 页请求进行中）就不继续请求和写入隐藏列表，
      // 重新展开时 openComments 会按当前页码继续拉取。
      !showComments.value ||
      !hasMoreComments.value ||
      commentsLoading.value ||
      commentsLoadingMore.value
    ) {
      return;
    }

    const requestedFeedId = String(options.feed().id || '');
    if (!requestedFeedId) return;

    const currentRequest = commentsRequestVersion;
    const page = commentsPage.value + 1;
    commentsLoadingMore.value = true;
    commentsLoadMoreError.value = '';

    try {
      const pageReplies = await loadCommentPage(requestedFeedId, page, {
        firstItem: commentsFirstItem,
        lastItem: commentsLastItem,
      });
      if (!isCurrentCommentRequest(requestedFeedId, currentRequest)) return;

      updateCommentCursor(pageReplies);
      const previousReplies = comments.value;
      // 服务端可能把刚发表的新评论又塞进后续页，按 id 去重后再判断是否有增长。
      const mergedReplies = dedupeCommentsById(mergeReplies(previousReplies, pageReplies));
      if (mergedReplies.length > previousReplies.length) {
        comments.value = mergedReplies;
        commentsPage.value = page;
      }
      hasMoreComments.value = hasMoreReplyPages(
        pageReplies,
        previousReplies,
        mergedReplies,
        getExpectedCommentCount(options.feed().replynum),
      );
    } catch (err) {
      if (isCurrentCommentRequest(requestedFeedId, currentRequest)) {
        console.error('Failed to load more comments', err);
        commentsLoadMoreError.value = err instanceof Error ? err.message : String(err);
      }
    } finally {
      if (isCurrentCommentRequest(requestedFeedId, currentRequest)) {
        commentsLoadingMore.value = false;
      }
    }
  }

  async function openComments(force = false) {
    showComments.value = true;
    if (
      !force &&
      (commentsLoading.value || commentsLoadingMore.value || commentsPage.value > 0)
    ) {
      return;
    }

    const requestedFeedId = String(options.feed().id || '');
    if (!requestedFeedId) return;

    const currentRequest = ++commentsRequestVersion;
    if (force) {
      comments.value = [];
      // 整页重拉后以服务端结果为准，不再保留本地插入标记。
      locallyInsertedCommentIds.clear();
    }
    commentsPage.value = 0;
    hasMoreComments.value = false;
    commentsFirstItem = '';
    commentsLastItem = '';
    commentsError.value = '';
    commentsLoadMoreError.value = '';
    commentsLoadingMore.value = false;
    commentsLoading.value = true;

    try {
      const pageReplies = await loadCommentPage(requestedFeedId, 1);

      if (!isCurrentCommentRequest(requestedFeedId, currentRequest)) return;

      updateCommentCursor(pageReplies, true);
      comments.value = mergeLocalComments(pageReplies);
      commentsPage.value = comments.value.length > 0 ? 1 : 0;
      hasMoreComments.value = hasMoreReplyPages(
        pageReplies,
        [],
        pageReplies,
        getExpectedCommentCount(options.feed().replynum),
      );

      // 第 1 页返回即结束首屏 loading。若确实还有评论，第 2 页在底部以“加载更多”状态补齐，
      // 不再让用户等待两页请求都完成后才看到第一批评论。
      commentsLoading.value = false;
      if (hasMoreComments.value) void loadMoreComments();
    } catch (err) {
      if (isCurrentCommentRequest(requestedFeedId, currentRequest)) {
        console.error('Failed to load comments', err);
        commentsError.value = err instanceof Error ? err.message : String(err);
      }
    } finally {
      if (isCurrentCommentRequest(requestedFeedId, currentRequest)) {
        commentsLoading.value = false;
      }
    }
  }

  function handleCommentSortChange(selection: CommentSortSelection) {
    commentsSortMode.value = selection.mode;
    commentsAuthorOnly.value = selection.authorOnly;
    void openComments(true);
  }

  watch(() => settingsStore.settings.commentDefaultSortMode, (sortMode) => {
    commentsSortMode.value = sortMode;
    commentsAuthorOnly.value = false;
    if (showComments.value) void openComments(true);
  });

  const isCommentsFloatingVisible = ref(false);
  const floatingCollapseStyle = ref<{ bottom: string; right: string }>({ bottom: '32px', right: '32px' });

  function updateFloatingCollapse() {
    if (
      !options.pageVisible.value || !options.componentActive.value ||
      options.hasBlockingOverlay.value ||
      !showComments.value ||
      options.detailMode() ||
      !options.cardRef.value ||
      !options.cardRef.value.isConnected ||
      !comments.value.length
    ) {
      isCommentsFloatingVisible.value = false;
      return;
    }
    const rect = options.cardRef.value.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      isCommentsFloatingVisible.value = false;
      return;
    }
    const windowHeight = window.innerHeight;
    const windowWidth = window.innerWidth;

    // 只要动态卡片或评论区正在当前视口中展示
    const isInViewport = isCommentHostVisible(options.cardRef.value) && rect.top < windowHeight - 80 && rect.bottom > 120;

    if (isInViewport) {
      isCommentsFloatingVisible.value = true;
      // 水平对齐到卡片右内侧边缘，当卡片靠右（rightOffset < 96px）时进入右下角回到顶部悬浮球区域，
      // 将收起评论按钮上移到回到顶部上方（bottom: 84px），防止两按钮重叠冲突；空间充足时固定在底部 32px
      const rightOffset = Math.max(28, windowWidth - rect.right + 24);
      const isOverlappingFabZone = rightOffset < 96;
      floatingCollapseStyle.value = {
        bottom: isOverlappingFabZone ? '84px' : '32px',
        right: `${rightOffset}px`,
      };
    } else {
      isCommentsFloatingVisible.value = false;
    }
  }

  let scrollListenerAttached = false;
  let floatingUpdateFrame = 0;
  let floatingUpdatePending = false;

  function scheduleFloatingCollapseUpdate() {
    if (floatingUpdateFrame) {
      floatingUpdatePending = true;
      return;
    }
    updateFloatingCollapse();
    if (typeof requestAnimationFrame === 'undefined') return;
    floatingUpdateFrame = requestAnimationFrame(() => {
      floatingUpdateFrame = 0;
      if (floatingUpdatePending) {
        floatingUpdatePending = false;
        updateFloatingCollapse();
      }
    });
  }

  function handleFloatingResize() {
    floatingUpdatePending = false;
    if (floatingUpdateFrame) {
      cancelAnimationFrame(floatingUpdateFrame);
      floatingUpdateFrame = 0;
    }
    updateFloatingCollapse();
  }

  function bindScrollListener() {
    if (scrollListenerAttached) return;
    scrollListenerAttached = true;
    window.addEventListener('scroll', scheduleFloatingCollapseUpdate, { capture: true, passive: true });
    window.addEventListener('resize', handleFloatingResize, { passive: true });
  }

  function unbindScrollListener() {
    if (!scrollListenerAttached) return;
    scrollListenerAttached = false;
    floatingUpdatePending = false;
    if (floatingUpdateFrame) {
      cancelAnimationFrame(floatingUpdateFrame);
      floatingUpdateFrame = 0;
    }
    window.removeEventListener('scroll', scheduleFloatingCollapseUpdate, true);
    window.removeEventListener('resize', handleFloatingResize);
  }

  async function toggleComments() {
    // 提问的评论入口实际是回答列表，不调用普通回复接口或右侧评论面板。
    if (options.openQuestionDetail(true)) return;
    if (!options.detailMode() && options.mobileOfficialEnabled.value && options.openAnswerDetail('comments')) return;
    if (options.replyMode() && !options.detailMode()) { await options.openReplyDetail(); return; }
    if (!options.detailMode() && options.opensDetailOnClick.value && !options.isQuestionCard.value && !options.isAnswerCard.value) {
      options.navigateToOfficialDetail('comments');
      return;
    }
    if (options.disableInlineComments()) {
      options.onEmitOpenComment(options.feed());
      return;
    }
    // 详情入口关闭时，普通动态列表也能独立使用右侧评论，不再落到内联展开。
    if (!options.detailMode() && !options.mobileLayout.value && settingsStore.settings.desktopCommentsOnRight && options.openDesktopFeedComments?.(options.feed())) {
      return;
    }
    if (showComments.value) {
      showComments.value = false;
      return;
    }
    await openComments();
  }

  function handleCollapseComments() {
    // 收起只改变当前动态的展开状态，保持用户当前视口，下一条动态自然露出。
    const card = options.cardRef.value;
    const scrollContainer = card ? findScrollContainer(card) : null;
    showComments.value = false;
    isCommentsFloatingVisible.value = false;
    unbindScrollListener();
    if (card) {
      void nextTick(() => keepCollapsedCardVisible(card, scrollContainer));
    }
  }

  watch(
    () => options.disableInlineComments(),
    (disabled) => {
      if (disabled && showComments.value) {
        showComments.value = false;
      }
    },
    { immediate: true }
  );

  let activeCommentsUnregister: (() => void) | null = null;

  watch(
    showComments,
    (isOpen) => {
      if (isOpen) {
        activeCommentsUnregister?.();
        activeCommentsUnregister = registerOpenComments(
          options.feed().id,
          handleCollapseComments,
          () => options.pageVisible.value && options.componentActive.value && isCommentHostVisible(options.cardRef.value),
        );
        if (!options.detailMode()) {
          bindScrollListener();
          void nextTick(updateFloatingCollapse);
        }
      } else {
        activeCommentsUnregister?.();
        activeCommentsUnregister = null;
        isCommentsFloatingVisible.value = false;
        unbindScrollListener();
      }
    },
    { immediate: true }
  );

  watch(options.hasBlockingOverlay, (isBlocked) => {
    if (isBlocked) {
      isCommentsFloatingVisible.value = false;
    } else if (showComments.value) {
      void nextTick(updateFloatingCollapse);
    }
  });

  watch(
    () => options.router?.currentRoute?.value?.fullPath,
    () => {
      // 路由切换时立即隐藏浮动收起按钮
      isCommentsFloatingVisible.value = false;
      unbindScrollListener();
    }
  );

  watch(options.pageVisible, (visible) => {
    if (!visible) {
      isCommentsFloatingVisible.value = false;
      unbindScrollListener();
    } else if (options.componentActive.value && showComments.value && !options.detailMode()) {
      bindScrollListener();
      void nextTick(updateFloatingCollapse);
    }
  });

  onUnmounted(() => {
    activeCommentsUnregister?.();
    activeCommentsUnregister = null;
    isCommentsFloatingVisible.value = false;
    unbindScrollListener();
  });

  watch(
    () => options.autoOpenComments(),
    (shouldOpen) => {
      // 详情页决定何时具备足够的动态信息；已加载过的评论不会重复请求。
      if (shouldOpen) void openComments();
    },
    { immediate: true }
  );

  watch(
    () => String(options.feed().id || ''),
    (nextFeedId, previousFeedId) => {
      if (nextFeedId === previousFeedId) return;
      commentsRequestVersion += 1;
      comments.value = [];
      commentsPage.value = 0;
      commentsFirstItem = '';
      commentsLastItem = '';
      commentsLoading.value = false;
      hasMoreComments.value = false;
      commentsLoadingMore.value = false;
      commentsError.value = '';
      commentsLoadMoreError.value = '';
      if (options.autoOpenComments()) void openComments();
    }
  );

  function handleDeactivated() {
    // 页面离开 / 被 keep-alive 缓存休眠时隐藏
    isCommentsFloatingVisible.value = false;
    unbindScrollListener();
  }

  function handleActivated() {
    // 页面重新恢复显示时如果评论仍然打开则重新计算
    if (options.pageVisible.value && showComments.value && !options.detailMode()) {
      bindScrollListener();
      void nextTick(updateFloatingCollapse);
    }
  }

  return {
    showComments,
    comments,
    commentsLoading,
    commentsError,
    commentsPage,
    hasMoreComments,
    commentsLoadingMore,
    commentsLoadMoreError,
    commentsSortMode,
    commentsAuthorOnly,
    isCommentsFloatingVisible,
    floatingCollapseStyle,
    openComments,
    loadMoreComments,
    handleCommentSortChange,
    removeComment,
    handleSendComment,
    handleCommentCreated,
    toggleComments,
    handleCollapseComments,
    handleActivated,
    handleDeactivated,
  };
}
