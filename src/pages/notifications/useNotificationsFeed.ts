import { computed, nextTick, ref, type ComputedRef, type Ref } from 'vue';
import type { RouteLocationNormalizedLoaded, Router } from 'vue-router';
import { CoolapkTauriAPI } from '../../api/coolapk';
import type { useAppStore } from '../../stores/app';
import type { useAuthStore } from '../../stores/auth';
import type { useNotificationStore } from '../../stores/notifications';
import { handleAnchorClick } from '../../utils/anchorClick';
import { requestConfirmation } from '../../utils/confirm';
import { normalizeCoolapkRoute } from '../../utils/coolapkRoute';
import { loadFeedFullText, loadPublicFeedText } from '../../utils/feedFullTextCache';
import { openFeedDetail } from '../../utils/feedNavigation';
import { htmlToPlainText } from '../../utils/htmlText';
import { captureImageViewerAnchor } from '../../utils/imageViewerTransform';
import { isLikeNotificationItem } from '../../utils/likeNotificationMute';
import { didNavigate, navigateBack } from '../../utils/navigation';
import type { NotificationCategory } from '../../utils/notificationCount';
import {
  getNotificationActionTarget,
  getNotificationDeleteTarget,
  getNotificationImage,
  getNotificationMuteTarget,
} from '../../utils/notificationItem';
import {
  getNotificationExternalUrl,
  getNotificationFeedId,
  getNotificationProductName,
  getNotificationReplyId,
  resolveNotificationTargetRoute,
} from '../../utils/notificationNavigation';
import { markNotificationRead } from '../../utils/notificationRead';
import { renderNotificationRichText } from '../../utils/richText';
import { showToast } from '../../utils/toast';
import {
  getNotificationCopyableLink,
  mergeNotificationRows,
  normalizeNotificationTab,
  resolveNotificationBodyRoute,
} from './notificationFormatters';
import type { NotificationReplyComposerTarget } from './useNotificationMenusAndMute';

// 动态标题摘要缓存上限：通知列表单页几十条，500 条足够覆盖多页浏览。
const FEED_SUMMARY_LIMIT = 500;

export interface UseNotificationsFeedOptions {
  router: Router;
  route: RouteLocationNormalizedLoaded;
  authStore: ReturnType<typeof useAuthStore>;
  appStore: ReturnType<typeof useAppStore>;
  notificationStore: ReturnType<typeof useNotificationStore>;
  pageContainerRef: Ref<HTMLElement | null>;
  currentTab: Ref<string>;
  subNoteType: Ref<string>;
  items: Ref<any[]>;
  loading: Ref<boolean>;
  hasMore: Ref<boolean>;
  clearingNotifications: Ref<boolean>;
  deletingNotifications: Ref<boolean>;
  isLikeMuted: ComputedRef<boolean>;
  pendingRowAction: Ref<symbol | undefined>;
  replyComposer: Ref<NotificationReplyComposerTarget | undefined>;
  deletedRows: Set<string>;
  muteChanges: Map<string, { revision: number; muted: boolean }>;
  getMuteRevision: () => number;
  closeRowMenu: (restoreFocus?: boolean) => void;
  closeReplyComposer: () => void;
  resetTargetLikeState: () => void;
  getCurrentCategory: () => NotificationCategory;
  getNote: (item: any) => string;
  getTarget: (item: any) => string;
  getMessage: (item: any) => string;
  getAdditionInfo: (item: any) => string;
  getActorUid: (item: any) => string;
}

export function useNotificationsFeed(options: UseNotificationsFeedOptions) {
  const {
    router,
    route,
    authStore,
    appStore,
    notificationStore,
    pageContainerRef,
    currentTab,
    subNoteType,
    items,
    loading,
    hasMore,
    clearingNotifications,
    deletingNotifications,
    isLikeMuted,
    pendingRowAction,
    replyComposer,
    deletedRows,
    muteChanges,
    getMuteRevision,
    closeRowMenu,
    closeReplyComposer,
    resetTargetLikeState,
    getCurrentCategory,
    getNote,
    getTarget,
    getMessage,
    getAdditionInfo,
    getActorUid,
  } = options;

  let notificationRequestId = 0;
  const feedSummaries = ref(new Map<string, string>());
  const page = ref(1);
  const notificationError = ref('');
  // 区分「首屏加载失败」与「翻页失败」：翻页失败不能清空已加载的 2+ 页内容。
  const loadMoreFailed = ref(false);

  const visibleItems = computed(() => {
    if (!isLikeMuted.value) return items.value;
    if (currentTab.value === 'feedLikeList') return [];
    if (currentTab.value === 'list' && !subNoteType.value) {
      return items.value.filter((item) => !isLikeNotificationItem(item));
    }
    return items.value;
  });

  const notificationCards = computed(() => visibleItems.value.map((item) => {
    const target = currentTab.value === 'list' ? getNotificationActionTarget(item) : null;
    const muteTarget = getNotificationMuteTarget(item);
    const deleteTarget = currentTab.value === 'list' ? getNotificationDeleteTarget(item, Boolean(subNoteType.value)) : null;
    return { item, target, actionKey: target ? `${target.type}:${target.id}` : '', muteTarget, deleteTarget };
  }));

  function openNotificationImage(item: any, event?: MouseEvent) {
    const url = getNotificationImage(item);
    if (!url) return;
    const sourceEl = event?.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    captureImageViewerAnchor(sourceEl, url);
    appStore.openImageViewer([url], 0);
  }

  function openActor(item: any) {
    const uid = getActorUid(item);
    if (uid) void router.push(`/user/${uid}`);
  }

  function goBack() {
    if (subNoteType.value) void closeNotificationGroup();
    else if (currentTab.value !== 'list') void switchTab('list');
    else navigateBack(router);
  }

  async function closeNotificationGroup() {
    subNoteType.value = '';
    resetTargetLikeState();
    page.value = 1;
    items.value = [];
    hasMore.value = true;
    await fetchNotifications();
  }

  // 切换 Tab
  async function switchTab(tabValue: string) {
    closeRowMenu();
    if (currentTab.value === tabValue && items.value.length > 0) {
      return;
    }
    closeReplyComposer();
    resetTargetLikeState();
    currentTab.value = tabValue;
    if (pageContainerRef.value) pageContainerRef.value.scrollTop = 0;
    subNoteType.value = '';
    page.value = 1;
    items.value = [];
    hasMore.value = true;
    await fetchNotifications();
  }

  // 加载更多
  async function loadMore() {
    if (loading.value || !hasMore.value) return;
    page.value += 1;
    await fetchNotifications();
  }

  /**
   * 通知页使用自身作为纵向滚动容器，不能依赖 window 的 scroll 事件。
   * 距离底部不足一张卡片高度时提前预取，按钮仍保留作键盘/兜底入口。
   */
  function handlePageScroll(event: Event) {
    closeRowMenu();
    const container = event.currentTarget as HTMLElement | null;
    loadMoreWhenNearBottom(container);
  }

  function loadMoreWhenNearBottom(container = pageContainerRef.value) {
    if (!container || loading.value || !hasMore.value || (currentTab.value === 'feedLikeList' && isLikeMuted.value)) return;
    const remaining = container.scrollHeight - container.scrollTop - container.clientHeight;
    if (remaining <= 240) void loadMore();
  }

  function renderNotificationText(text: string): string {
    return renderNotificationRichText(text, (feedId) => feedSummaries.value.get(feedId));
  }

  function loadNotificationFeedSummaries(rows: any[]) {
    const summaries = feedSummaries.value;
    // 长会话中下拉刷新/新通知刷新会反复带来新 feedId，Map 只增不减会无限增长；
    // 超过上限时按插入序（Map 保序）淘汰最早条目，等效一个简易 LRU。
    const trimSummaries = () => {
      while (summaries.size >= FEED_SUMMARY_LIMIT) {
        const oldest = summaries.keys().next().value;
        if (oldest === undefined) break;
        summaries.delete(oldest);
      }
    };
    const requestSummary = (feedId: string) => {
      if (!summaries.has(feedId)) {
        trimSummaries();
        // 同一列表只解析一次，失败时保留可点击的「【动态】」。
        summaries.set(feedId, '');
        void loadPublicFeedText(feedId).then((message) => {
          const text = htmlToPlainText(message, true).replace(/\s+/g, ' ').trim();
          const characters = Array.from(text);
          summaries.set(feedId, characters.length > 48 ? characters.slice(0, 48).join('') + '…' : text);
        }).catch(() => {});
      }
      return undefined;
    };
    for (const item of rows) {
      const addition = getNotificationImage(item) ? '' : getAdditionInfo(item);
      for (const text of [getNote(item), getTarget(item), getMessage(item), addition]) {
        if (text) renderNotificationRichText(text, requestSummary);
      }
    }
  }

  function markCurrentTabViewed(): number {
    const category = getCurrentCategory();
    const viewedCount = notificationStore.markCategoryViewed(category);
    // 分类计数为零时不从总数猜测扣减，避免吞掉其他尚未查看的通知。
    for (const item of items.value) item.isnew = item.isNew = item.unread_count = item.unreadCount = 0;
    return viewedCount;
  }

  // 获取数据
  async function fetchNotifications(fetchOptions: { mergeFirstPage?: boolean } = {}): Promise<boolean> {
    const requestId = ++notificationRequestId;
    loadMoreFailed.value = false;
    const requestedTab = currentTab.value;
    const requestedPage = page.value;
    const requestedUid = authStore.user?.uid;
    const requestedCountVersion = notificationStore.notificationStateVersion;
    const requestedMuteRevision = getMuteRevision();
    if (!authStore.isLoggedIn) {
      items.value = [];
      page.value = 1;
      hasMore.value = false;
      notificationError.value = '';
      return false;
    }
    loading.value = true;
    notificationError.value = '';
    let fetchSucceeded = false;
    try {
      const firstItem = requestedPage > 1 ? String(items.value[0]?.id || '') : '';
      const lastItem = requestedPage > 1 ? String(items.value[items.value.length - 1]?.id || '') : '';
      const res = await CoolapkTauriAPI.getNotifications(
        subNoteType.value ? 'subList' : requestedTab,
        requestedPage,
        firstItem,
        lastItem,
        subNoteType.value,
      );
      // 分类切换后丢弃旧请求，避免旧分类响应标记新分类已读。
      if (requestId !== notificationRequestId || requestedUid !== authStore.user?.uid) return false;
      if (!authStore.isLoggedIn) {
        items.value = [];
        page.value = 1;
        hasMore.value = false;
        return false;
      }
      const rows = res?.data || [];

      if (Array.isArray(rows)) {
        // 与官方一致，采用第一份完整 NotifyCount，不能把多个响应的字段取最大值再拼接。
        if (requestedCountVersion === notificationStore.notificationStateVersion) notificationStore.applyNotifyCount(res);
        // 请求发出后完成的操作优先于旧列表响应，避免恢复已经删除的卡片或回滚免打扰。
        const data = rows.filter((item) => requestedTab !== 'list'
          || !deletedRows.has(getNotificationDeleteTarget(item, Boolean(subNoteType.value))?.key ?? ''));
        for (const item of data) {
          const target = getNotificationMuteTarget(item);
          const change = target && muteChanges.get(target.key);
          if (change && change.revision > requestedMuteRevision) item.disallow_notify = change.muted ? 1 : 0;
        }

        if (rows.length === 0) {
          hasMore.value = false;
        } else {
          if (page.value === 1) {
            // 自动刷新（角标增长/回复成功）走增量合并：已有条目保留本地对象
            // （含本地已读态与滚动锚点），仅把服务端新通知插入头部。
            // 用户主动下拉刷新仍整表替换，以服务端为准并允许回到顶部。
            if (fetchOptions.mergeFirstPage && items.value.length > 0) {
              items.value = mergeNotificationRows(data, items.value);
            } else {
              items.value = data;
            }
          } else {
            items.value = [...items.value, ...data];
          }
        }
        loadNotificationFeedSummaries(data);
        // 官方仅在点赞、关注首屏成功后清除该分类，普通通知保留逐条未读。
        if (page.value === 1 && ['like', 'follow'].includes(getCurrentCategory())) markCurrentTabViewed();
        fetchSucceeded = true;
      } else {
        hasMore.value = false;
        fetchSucceeded = true;
      }
    } catch (err) {
      if (requestId !== notificationRequestId) return false;
      console.warn('Notifications fetch warning', err);
      notificationError.value = err instanceof Error ? err.message : String(err);
      if (requestedPage > 1) {
        // 翻页失败不等于「没有更多」：保留已加载的 2+ 页内容和 hasMore，
        // 回滚页码让「重试/加载更多」只重发当前页，而不是回第 1 页整表刷新。
        loadMoreFailed.value = true;
        if (page.value === requestedPage) page.value = requestedPage - 1;
      } else {
        // 首屏失败时没有已加载内容可保留；禁止 finally 里的自动 loadMore，
        // 否则会在无登录/网络错误时无限重试。
        hasMore.value = false;
      }
    } finally {
      if (requestId === notificationRequestId) loading.value = false;
      if (fetchSucceeded && requestId === notificationRequestId) {
        // “@ 提及”等分类可能只有一两条，首屏没有滚动条时不会触发 scroll。
        // DOM 更新后检查一次并继续加载，直到内容足以滚动或接口明确到底。
        await nextTick();
        loadMoreWhenNearBottom();
      }
    }
    return fetchSucceeded;
  }

  async function refreshNotifications(): Promise<boolean> {
    if (loading.value) return false;
    resetTargetLikeState();
    page.value = 1;
    hasMore.value = true;
    return await fetchNotifications();
  }

  /**
   * 自动刷新（角标增长/回复成功）：增量合并第 1 页，保留已有条目的已读态，
   * 并用插入前后的 scrollHeight 差值补偿 scrollTop，阅读位置不跳。
   * 只有用户主动下拉刷新（refreshNotifications）才整表替换、允许回顶。
   */
  async function mergeRefreshFirstPage(): Promise<void> {
    if (loading.value) return;
    const container = pageContainerRef.value;
    const previousHeight = container?.scrollHeight || 0;
    const previousTop = container?.scrollTop || 0;
    resetTargetLikeState();
    page.value = 1;
    await fetchNotifications({ mergeFirstPage: true });
    if (!container || previousTop <= 0) return;
    await nextTick();
    const delta = container.scrollHeight - previousHeight;
    if (delta > 0 && container.scrollTop === previousTop) container.scrollTop = previousTop + delta;
  }

  /**
   * 回复发送成功：关掉 composer，把来源通知置读，并在首屏时刷新列表，
   * 让用户立刻看到「已回复」后的通知状态（翻页后不整表重置，与角标增长同口径）。
   */
  function handleReplySent() {
    const sourceNotification = replyComposer.value?.item;
    closeReplyComposer();
    if (sourceNotification) markNotificationRead(sourceNotification, getCurrentCategory(), authStore.user?.uid);
    if (page.value === 1) void mergeRefreshFirstPage();
  }

  function handleNotificationCountIncrease() {
    // 角标计数已由事件派发方（TopBar）先行写入 store；第 1 页用增量合并，
    // 保留滚动位置与已读态，不整表替换。用户已翻到第 2+ 页时同样不重置，
    // 只保留角标更新，等用户回到首屏（下拉刷新/切分类）时再拉取最新列表。
    // 移动端下拉与桌面端刷新按钮仍走 refreshNotifications（整表替换，允许回顶）。
    if (page.value > 1) return;
    void mergeRefreshFirstPage();
  }

  /** 内联重试入口：翻页失败只重发当前页；首屏失败才整表回到第 1 页。 */
  async function retryFailedLoad() {
    if (loadMoreFailed.value) {
      notificationError.value = '';
      await loadMore();
      return;
    }
    await refreshNotifications();
  }

  async function resolveNotificationTarget(item: any): Promise<string | null> {
    return resolveNotificationTargetRoute(item, (name) => CoolapkTauriAPI.getProductDetailByName(name));
  }

  async function openNotificationComment(item: any, href?: string): Promise<boolean> {
    const replyId = getNotificationReplyId(item, href);
    if (!replyId) return false;
    let feedId = getNotificationFeedId(item);
    if (!feedId) {
      try {
        const response = await CoolapkTauriAPI.getReplyDetail(replyId);
        feedId = String(response?.data?.feedId || response?.data?.feed_id || '');
      } catch {
        return false;
      }
    }
    if (!/^\d+$/.test(feedId)) return false;
    return await openFeedAfterProbe(feedId, item, replyId);
  }

  /** 目标动态探活：被删除/屏蔽的动态在详情页只会得到加载失败，
   * 因此打开与置读前先确认能取到完整正文（复用带缓存与网页兜底的正文加载）。 */
  async function ensureFeedOpenable(feedId: string): Promise<boolean> {
    try {
      await loadFeedFullText(feedId);
      return true;
    } catch {
      return false;
    }
  }

  /** 打开动态前先探活；探活失败返回 false，由调用方保留未读并给出可行动提示。 */
  async function openFeedAfterProbe(feedId: string, context?: any, replyId?: string): Promise<boolean> {
    if (!(await ensureFeedOpenable(feedId))) return false;
    // 按调用方参数转发，保持 openFeedDetail 的既有上下文缓存行为。
    if (replyId !== undefined) return didNavigate(await openFeedDetail(router, feedId, context, replyId));
    if (context !== undefined) return didNavigate(await openFeedDetail(router, feedId, context));
    return didNavigate(await openFeedDetail(router, feedId));
  }

  async function openNotificationTarget(item: any): Promise<boolean> {
    const externalUrl = getNotificationExternalUrl(item);
    if (externalUrl) return await CoolapkTauriAPI.openUrl(externalUrl);
    if (await openNotificationComment(item)) return true;
    const feedId = getNotificationFeedId(item);
    // 已知动态 ID 时以探活结果为准：目标已删除不得回落到其它入口置读。
    if (feedId) return await openFeedAfterProbe(feedId, item);
    const targetRoute = await resolveNotificationTarget(item);
    if (targetRoute) return didNavigate(await router.push(targetRoute));
    // 活动/系统通知有时只在正文富文本里带唯一目标链接，可安全映射时才跳转。
    const bodyRoute = resolveNotificationBodyRoute(item);
    return bodyRoute ? didNavigate(await router.push(bodyRoute)) : false;
  }

  async function copyNotificationLink(link: string) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('当前环境不支持剪贴板');
      await navigator.clipboard.writeText(link);
      showToast('链接已复制', 'success');
    } catch {
      showToast('复制失败，请手动选择通知中的链接复制', 'warning');
    }
  }

  /** 解析失败或没有目标时保留未读，并给出明确反馈；通知带链接时可一键复制。 */
  function reportNotificationUnopenable(item: any, href?: string) {
    const link = getNotificationCopyableLink(item, href);
    if (!link) {
      showToast('该通知暂无法在客户端打开', 'info');
      return;
    }
    showToast('该通知暂无法在客户端打开，可复制其中的链接查看', 'info', 4000, {
      label: '复制链接',
      onClick: () => { void copyNotificationLink(link); },
    });
  }

  /** 打开通知目标；只有确实打开成功才置读，失败时保留未读并给出反馈。 */
  async function completeNotificationOpen(item: any, open: () => Promise<boolean>, href?: string): Promise<void> {
    const uid = authStore.user?.uid;
    const category = getCurrentCategory();
    const opened = await open().catch(() => false);
    if (authStore.user?.uid !== uid) return;
    if (!opened) {
      reportNotificationUnopenable(item, href);
      return;
    }
    markNotificationRead(item, category, uid);
  }

  /** 全部已读与官方一致包含私信，必须由用户确认后才发送请求。 */
  async function markAllViewed(): Promise<void> {
    if (clearingNotifications.value || deletingNotifications.value || pendingRowAction.value || !authStore.isLoggedIn) return;
    const accountUid = authStore.user?.uid;
    clearingNotifications.value = true;
    try {
      if (!await requestConfirmation({ title: '设为全部已读', message: '将点赞、关注、私信、回复、@、系统消息、活动消息的未读通知设为已读，该操作不可恢复，确定要操作吗？' })) return;
      if (!authStore.isLoggedIn || authStore.user?.uid !== accountUid) return;
      // 服务端清零成功后才推进 clearVersion：失败路径版本号与本地未读态原样保留，
      // 在途置读的 NotifyCount 回包也不会被版本闸作废，仅以 toast 提示失败。
      await CoolapkTauriAPI.clearNotificationCount('all');
      notificationStore.beginNotificationClear();
      if (!authStore.isLoggedIn || authStore.user?.uid !== accountUid) return;
      // 清除前发出的列表响应不能再把旧未读标记写回页面。
      notificationRequestId += 1;
      loading.value = false;
      notificationStore.markNotificationsCleared(true);
      for (const item of items.value) item.isnew = item.isNew = item.unread_count = item.unreadCount = 0;
    } catch (error) {
      showToast(`设置全部已读失败：${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally { clearingNotifications.value = false; }
  }

  /** 官方批量删除只清理通知列表，成功后从服务端重新加载列表和计数。 */
  async function deleteAllNotifications(): Promise<void> {
    if (deletingNotifications.value || clearingNotifications.value || pendingRowAction.value || !authStore.isLoggedIn) return;
    const accountUid = authStore.user?.uid;
    deletingNotifications.value = true;
    try {
      if (!await requestConfirmation({ title: '清除通知', message: '确定删除所有通知内容？（不包含点赞、关注、私信内容）' })) return;
      if (!authStore.isLoggedIn || authStore.user?.uid !== accountUid) return;
      await CoolapkTauriAPI.deleteAllNotifications();
      if (!authStore.isLoggedIn || authStore.user?.uid !== accountUid) return;
      // 让删除前发出的列表和角标请求失效，保留其他分类的计数。
      notificationStore.beginNotificationClear();
      const stateVersion = notificationStore.notificationStateVersion;
      items.value = [];
      page.value = 1;
      hasMore.value = true;
      const [, count] = await Promise.allSettled([fetchNotifications(), CoolapkTauriAPI.getNotificationCount()]);
      if (count.status === 'fulfilled' && count.value && authStore.user?.uid === accountUid && stateVersion === notificationStore.notificationStateVersion) {
        notificationStore.applyServerResponse(count.value);
      }
    } catch (error) {
      showToast(`删除通知失败：${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      deletingNotifications.value = false;
    }
  }

  // 通知内链接点击：动态链接携带通知上下文进入完整动态页，其余走统一处理。
  async function handleNotifyClick(e: Event, item: any) {
    const anchor = (e.target as HTMLElement).closest('a');
    const href = anchor?.getAttribute('href') || '';
    // 正文链接始终由应用处理，危险协议不得继续触发浏览器默认导航。
    if (anchor) e.preventDefault();
    // 官方系统账号的聚合卡片打开 noteType 分组，而不是把聚合 ID 当动态或评论 ID。
    const fromUid = String(item.fromuid ?? item.from_uid ?? '');
    if (!anchor && !subNoteType.value && /^\d+$/.test(fromUid) && Number(fromUid) < 9999 && item.note_type) {
      subNoteType.value = String(item.note_type);
      page.value = 1;
      items.value = [];
      hasMore.value = true;
      await fetchNotifications();
      return;
    }
    // 正文链接只打开其自身；空白正文点击才进入通知所属动态和评论。
    // 置读必须发生在确认能打开目标之后，无法打开的通知保留未读。
    if (!anchor?.href || !href || href === '#' || /^javascript:/i.test(href.trim())) {
      await completeNotificationOpen(item, () => openNotificationTarget(item));
      return;
    }
    // 使用链接自身的动态 ID，避免把所属通知的评论定位带到分享链接上。
    const feedRoute = normalizeCoolapkRoute(href);
    const linkedFeedId = feedRoute?.match(/^\/feed\/(\d+)(?:\?|$)/)?.[1];
    if (linkedFeedId) {
      await completeNotificationOpen(item, () => openFeedAfterProbe(linkedFeedId), href);
      return;
    }
    if (/(?:\/feed\/reply\/\d+|\/reply\/\d+)/i.test(href)) {
      await completeNotificationOpen(item, () => openNotificationComment(item, href), href);
      return;
    }
    const notification = {
      ...item,
      targetUrl: href,
      note: `${String(item?.note || '')} ${anchor.textContent || ''}`.trim(),
    };
    e.preventDefault();
    // 系统账号安全通知有时把“点击查看”渲染为普通 /u/:uid 链接。
    // 不能让该链接先走用户页路由，否则会落到“用户资料加载失败”。
    await completeNotificationOpen(item, async () => {
      const externalUrl = getNotificationExternalUrl(notification);
      if (externalUrl) return await CoolapkTauriAPI.openUrl(externalUrl);
      const targetRoute = await resolveNotificationTarget(notification);
      if (targetRoute) return didNavigate(await router.push(targetRoute));
      if (getNotificationProductName(notification)) return false;
      const result = await handleAnchorClick(router, e);
      return typeof result === 'boolean' ? result : didNavigate(result);
    }, href);
  }

  let entryTab: string | undefined;
  let entryNoteType: string | undefined;

  function loadNotificationEntry(restoreHistory = false) {
    closeRowMenu();
    const requestedTab = normalizeNotificationTab(route.query.tab);
    const requestedNoteType = typeof route.query.noteType === 'string' ? route.query.noteType : '';
    // 历史返回要保留分页和列表高度，供路由恢复滚动位置。
    if (restoreHistory && entryTab === requestedTab && entryNoteType === requestedNoteType
      && (loading.value || items.value.length > 0 || !hasMore.value && !notificationError.value)) return;

    entryTab = requestedTab;
    entryNoteType = requestedNoteType;
    if (!restoreHistory && pageContainerRef.value) pageContainerRef.value.scrollTop = 0;
    if (currentTab.value !== requestedTab || subNoteType.value !== requestedNoteType) {
      closeReplyComposer();
      items.value = [];
      notificationRequestId += 1;
      loading.value = false;
    }
    currentTab.value = requestedTab;
    subNoteType.value = requestedNoteType;
    if (!authStore.isLoggedIn) {
      items.value = [];
      page.value = 1;
      hasMore.value = false;
      notificationError.value = '';
      return;
    }
    void refreshNotifications();
  }

  function resetFeedForAccountSwitch(isLoggedIn: boolean) {
    feedSummaries.value = new Map();
    notificationRequestId += 1;
    loading.value = false;
    page.value = 1;
    items.value = [];
    notificationError.value = '';
    hasMore.value = isLoggedIn;
    if (isLoggedIn) {
      void refreshNotifications();
    }
  }

  // 移动端下拉刷新复用当前页面的数据加载，保留筛选与页面实例。
  const mobileRefreshBusy = computed(() => loading.value);
  async function refreshMobilePage() { await refreshNotifications(); }

  return {
    page,
    notificationError,
    loadMoreFailed,
    feedSummaries,
    visibleItems,
    notificationCards,
    openNotificationImage,
    openActor,
    goBack,
    closeNotificationGroup,
    switchTab,
    loadMore,
    handlePageScroll,
    loadMoreWhenNearBottom,
    renderNotificationText,
    fetchNotifications,
    refreshNotifications,
    mergeRefreshFirstPage,
    handleReplySent,
    handleNotificationCountIncrease,
    retryFailedLoad,
    markCurrentTabViewed,
    markAllViewed,
    deleteAllNotifications,
    handleNotifyClick,
    loadNotificationEntry,
    resetFeedForAccountSwitch,
    mobileRefreshBusy,
    refreshMobilePage,
  };
}
