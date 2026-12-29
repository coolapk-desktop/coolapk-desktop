import { onMounted, onUnmounted, ref, watch } from 'vue';
import type { Router } from 'vue-router';
import { htmlToPlainText } from '../../../utils/htmlText';
import { CoolapkTauriAPI } from '../../../api/coolapk';
import { androidNotificationContent } from '../../../utils/androidNotificationContent';
import { desktopNotify } from '../../../utils/desktopNotify';
import { isLikeNotificationItem, isLikeNotificationMuted } from '../../../utils/likeNotificationMute';
import {
  hasNotificationCountIncreased,
  type NotificationCategory,
} from '../../../utils/notificationCount';
import { getMessageUnreadCount, getSelfMessageUnreadCount } from '../../../utils/messageUnread';
import { getNotificationActor } from '../../../utils/notificationItem';
import { markNotificationRead } from '../../../utils/notificationRead';
import {
  getNotificationExternalUrl,
  getNotificationFeedId,
  resolveNotificationTargetRoute,
} from '../../../utils/notificationNavigation';
import { syncWindowsNotificationIcons } from '../../../utils/taskbarNotificationDot';
import { showToast } from '../../../utils/toast';
import { didNavigate } from '../../../utils/navigation';
import { useAppStore } from '../../../stores/app';
import { useAuthStore } from '../../../stores/auth';
import { useNotificationStore } from '../../../stores/notifications';
import { useSettingsStore } from '../../../stores/settings';
import type { SidebarPreview } from '../sidebarPreview';

export interface NotificationPreview {
  key: string;
  apiType: string;
  category: NotificationCategory;
  label: string;
  item: any;
}

export interface MessagePreview {
  key: string;
  item: any;
  unreadCount: number;
}

const NOTIFICATION_POLL_MIN_INTERVAL_MS = 60 * 1000;
const NOTIFICATION_POLL_MAX_BACKOFF_MS = 10 * 60 * 1000;

const notificationPreviewSources: Array<{
  apiType: string;
  category: NotificationCategory;
  label: string;
}> = [
  { apiType: 'list', category: 'notification', label: '通知' },
  { apiType: 'feedLikeList', category: 'like', label: '收到的赞' },
  { apiType: 'contactsFollowList', category: 'follow', label: '新关注' },
];

export function getNotificationItemTime(item: any): number {
  const value = Number(item?.likeTime ?? item?.dateline ?? item?.createTime ?? 0);
  return Number.isFinite(value) ? value : 0;
}

export function stripNotificationHtml(value: unknown): string {
  return htmlToPlainText(String(value || '')).trim();
}

export function getNotificationPreviewAvatar(preview: NotificationPreview): string {
  return getNotificationActor(preview.item, preview.category).avatar;
}

export function getNotificationPreviewUsername(preview: NotificationPreview): string {
  return getNotificationActor(preview.item, preview.category).username;
}

export function getNotificationPreviewText(preview: NotificationPreview): string {
  const item = preview.item;
  if (preview.category === 'like') {
    const target = stripNotificationHtml(item?.feedTypeName || item?.infoHtml || '动态');
    return `赞了你的${target}`;
  }
  return stripNotificationHtml(
    item?.note
    || item?.message
    || item?.message_title
    || item?.feedInfo?.message_title
    || item?.feedInfo?.message
    || '点击查看通知详情'
  );
}

export function getMessagePreviewPartnerUid(preview: MessagePreview): string {
  const item = preview.item;
  return String(item?.messageUid || item?.fromuid || item?.uid || '').trim();
}

export function getMessagePreviewUsername(preview: MessagePreview): string {
  const item = preview.item;
  return item?.messageUsername
    || item?.fromusername
    || item?.username
    || item?.messageUserInfo?.username
    || '未知酷友';
}

export function getMessagePreviewAvatar(preview: MessagePreview): string {
  const item = preview.item;
  return item?.messageUserAvatar
    || item?.fromUserAvatar
    || item?.messageUserInfo?.userAvatar
    || item?.fromUserInfo?.userAvatar
    || item?.userAvatar
    || '';
}

export function getMessagePreviewText(preview: MessagePreview): string {
  const item = preview.item;
  return stripNotificationHtml(item?.message || item?.lastMessage || item?.summary || item?.last_message || '暂无消息');
}

export function getMessagePreviewUnreadLabel(preview: MessagePreview): string {
  return preview.unreadCount > 99 ? '99+' : String(preview.unreadCount);
}

export function getMessagePreviewTime(preview: MessagePreview): string {
  const timestamp = getNotificationItemTime(preview.item);
  if (!timestamp) return '';
  const date = new Date(timestamp > 9_999_999_999 ? timestamp : timestamp * 1000);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
}

export interface UseTopBarNotificationsOptions {
  router: Router;
  sidebarMode: () => boolean;
  getSidebarPanel: (key: SidebarPreview) => HTMLElement | undefined;
}

export function useTopBarNotifications(options: UseTopBarNotificationsOptions) {
  const appStore = useAppStore();
  const authStore = useAuthStore();
  const notificationStore = useNotificationStore();
  const settingsStore = useSettingsStore();

  let notifTimer: ReturnType<typeof setTimeout> | null = null;
  let notificationRequestRunning = false;
  let notificationPollFailureCount = 0;
  let notificationPollingActive = false;

  const isNotificationPopoverVisible = ref(false);
  const notificationPreviewLoading = ref(false);
  const notificationPreviews = ref<NotificationPreview[]>([]);
  let notificationPopoverHideTimer: ReturnType<typeof setTimeout> | null = null;
  let notificationPreviewLoadedAt = 0;

  const isMessagePopoverVisible = ref(false);
  const messagePreviewLoading = ref(false);
  const messagePreviews = ref<MessagePreview[]>([]);
  let messagePopoverHideTimer: ReturnType<typeof setTimeout> | null = null;
  let messagePreviewLoadedAt = 0;

  function isDesktopNotificationEnabledFor(categories: NotificationCategory[]): boolean {
    if (!settingsStore.settings.desktopNotifications) return false;
    const likeMuted = isLikeNotificationMuted(settingsStore.settings.likeNotificationMuteUntil);
    if (categories.length === 0) {
      return settingsStore.settings.notifyReplies
        || settingsStore.settings.notifyAt
        || settingsStore.settings.notifyPm;
    }
    return categories.some((category) => {
      if (category === 'notification') return settingsStore.settings.notifyReplies || settingsStore.settings.notifyAt;
      if (category === 'comment') return settingsStore.settings.notifyReplies;
      if (category === 'atMe' || category === 'atComment') return settingsStore.settings.notifyAt;
      if (category === 'message') return settingsStore.settings.notifyPm;
      if (category === 'like') return !likeMuted;
      return category === 'follow';
    });
  }

  async function fetchNotificationCount(): Promise<boolean | null> {
    if (!authStore.isLoggedIn) {
      notificationStore.reset();
      return true;
    }
    if (notificationRequestRunning) return null;
    notificationRequestRunning = true;
    const requestStateVersion = notificationStore.notificationStateVersion;
    const requestUid = authStore.user?.uid;
    try {
      const res: any = await CoolapkTauriAPI.getNotificationCount();
      // 清除通知期间返回的旧 checkCount 不能再写回红点，否则本地刚消失的角标会被竞态恢复。
      if (requestStateVersion !== notificationStore.notificationStateVersion || requestUid !== authStore.user?.uid) return true;
      const previousMessageCount = notificationStore.messageCount;
      const applied = notificationStore.applyServerResponse(res);
      let { previous, count, increasedCategories } = applied;

      if (requestStateVersion !== notificationStore.notificationStateVersion) return true;
      count = notificationStore.unreadCount;

      // checkCount 只返回数量，服务端偶尔会把自己发出的最后一条私信也算进去。
      // 用会话列表中的发送者字段校正 message 分类后，再决定是否弹桌面提醒。
      if (notificationStore.messageCount > 0) {
        try {
          const messageResponse = await CoolapkTauriAPI.listMessages(1);
          if (requestUid !== authStore.user?.uid || requestStateVersion !== notificationStore.notificationStateVersion) return true;
          const messageSessions = Array.isArray(messageResponse?.data) ? messageResponse.data : [];
          notificationStore.suppressMessageCount(
            getSelfMessageUnreadCount(messageSessions, authStore.user?.uid),
          );
          if (notificationStore.messageCount <= previousMessageCount) {
            increasedCategories = increasedCategories.filter((category) => category !== 'message');
          }
          count = notificationStore.unreadCount;
        } catch (error) {
          // 会话列表失败时保留服务端原始计数，避免误把真实私信吞掉。
          console.warn('校正私信未读方向失败:', error);
        }
      }

      const countIncreased = hasNotificationCountIncreased(previous, count);
      // 首次请求只建立基线；之后即使基线为零，第一条新通知也会触发提醒。
      if (
        countIncreased &&
        isDesktopNotificationEnabledFor(increasedCategories)
      ) {
        const content = /android/i.test(navigator.userAgent)
          ? await androidNotificationContent(increasedCategories.filter(category => isDesktopNotificationEnabledFor([category])), String(requestUid || ''), count, previous !== null && count - previous === 1 && increasedCategories.length === 1)
          : {
            title: '酷安新通知',
            body: `你有 ${count} 条未读通知，点击查看详情。`,
          };
        if (requestUid !== authStore.user?.uid || requestStateVersion !== notificationStore.notificationStateVersion) return true;
        void desktopNotify(content, settingsStore.settings.notificationSound);
      }
      if (countIncreased) {
        notificationPreviewLoadedAt = 0;
        if (increasedCategories.includes('message')) {
          messagePreviewLoadedAt = 0;
          if (isMessagePopoverVisible.value) void fetchMessagePreviews(true);
        }
        const detail = { previous, count, increasedCategories };
        window.dispatchEvent(new CustomEvent('coolapk-notification-count-increased', { detail }));
        if (increasedCategories.includes('message')) {
          window.dispatchEvent(new CustomEvent('coolapk-message-count-increased', { detail }));
        }
      }
      return true;
    } catch (e) {
      console.warn('获取通知未读数失败:', e);
      return false;
    } finally {
      notificationRequestRunning = false;
    }
  }

  async function fetchNotificationPreviews(force = false) {
    if (!authStore.isLoggedIn || notificationPreviewLoading.value) return;
    if (!force && Date.now() - notificationPreviewLoadedAt < 30_000) return;
    notificationPreviewLoading.value = true;
    const requestUid = authStore.user?.uid;
    const requestStateVersion = notificationStore.notificationStateVersion;
    try {
      const likeMuted = isLikeNotificationMuted(settingsStore.settings.likeNotificationMuteUntil);
      const activeSources = likeMuted
        ? notificationPreviewSources.filter((source) => source.category !== 'like')
        : notificationPreviewSources;
      const sourcesWithUnread = activeSources.filter(
        (source) => notificationStore.categoryCounts[source.category] > 0
      );
      const sources = sourcesWithUnread.length > 0
        ? sourcesWithUnread
        : notificationStore.notificationCount > 0
          ? activeSources
          : [];
      const responses = await Promise.all(sources.map(async (source) => {
        try {
          const response = await CoolapkTauriAPI.getNotifications(source.apiType, 1);
          if (!authStore.isLoggedIn || requestUid !== authStore.user?.uid || requestStateVersion !== notificationStore.notificationStateVersion) return [];
          const rawData = Array.isArray(response?.data) ? response.data : [];
          const data = likeMuted && source.category === 'notification'
            ? rawData.filter((item: any) => !isLikeNotificationItem(item))
            : rawData;
          notificationStore.applyNotifyCount(response);
          const limit = Math.max(1, Math.min(notificationStore.categoryCounts[source.category] || 1, 3));
          return data.slice(0, limit).map((item: any, index: number): NotificationPreview => ({
            key: `${source.apiType}:${item?.id || item?.likeTime || item?.dateline || index}`,
            ...source,
            item,
          }));
        } catch {
          return [];
        }
      }));
      if (!authStore.isLoggedIn || requestUid !== authStore.user?.uid || requestStateVersion !== notificationStore.notificationStateVersion) return;
      const previewLimit = Math.max(1, Math.min(notificationStore.notificationCount, 5));
      notificationPreviews.value = responses
        .flat()
        .sort((a, b) => getNotificationItemTime(b.item) - getNotificationItemTime(a.item))
        .slice(0, previewLimit);

      notificationPreviewLoadedAt = Date.now();
    } finally {
      notificationPreviewLoading.value = false;
    }
  }

  function getMessagePreviewUnreadCount(item: any): number {
    return getMessageUnreadCount(item, authStore.user?.uid);
  }

  async function fetchMessagePreviews(force = false) {
    if (!authStore.isLoggedIn || messagePreviewLoading.value) return;
    if (!force && Date.now() - messagePreviewLoadedAt < 10_000) return;
    const requestUid = authStore.user?.uid;
    messagePreviewLoading.value = true;
    try {
      const response = await CoolapkTauriAPI.listMessages(1);
      if (!authStore.isLoggedIn || authStore.user?.uid !== requestUid) return;
      const data = Array.isArray(response?.data) ? response.data : [];
      notificationStore.suppressMessageCount(
        getSelfMessageUnreadCount(data, authStore.user?.uid),
      );
      const previews: MessagePreview[] = data
        .map((item: any, index: number): MessagePreview => ({
          key: String(item?.messageUid || item?.fromuid || item?.uid || item?.ukey || item?.id || index),
          item,
          unreadCount: getMessagePreviewUnreadCount(item),
        }));
      messagePreviews.value = previews
        .filter((preview: MessagePreview) => preview.unreadCount > 0)
        .sort((a: MessagePreview, b: MessagePreview) => getNotificationItemTime(b.item) - getNotificationItemTime(a.item))
        .slice(0, 6);
      messagePreviewLoadedAt = Date.now();
    } catch (error) {
      if (!authStore.isLoggedIn || authStore.user?.uid !== requestUid) return;
      console.warn('获取私信预览失败:', error);
      messagePreviews.value = [];
    } finally {
      messagePreviewLoading.value = false;
    }
  }

  function handleNotificationMouseEnter() {
    if (notificationPopoverHideTimer) clearTimeout(notificationPopoverHideTimer);
    isNotificationPopoverVisible.value = true;
    void fetchNotificationPreviews();
  }

  function handleNotificationMouseLeave() {
    if (notificationPopoverHideTimer) clearTimeout(notificationPopoverHideTimer);
    notificationPopoverHideTimer = setTimeout(() => {
      if (options.sidebarMode() && options.getSidebarPanel('notifications')?.contains(document.activeElement)) return;
      isNotificationPopoverVisible.value = false;
    }, 220);
  }

  function handleMessageMouseEnter() {
    if (messagePopoverHideTimer) clearTimeout(messagePopoverHideTimer);
    isMessagePopoverVisible.value = true;
    void fetchMessagePreviews();
  }

  function handleMessageMouseLeave() {
    if (messagePopoverHideTimer) clearTimeout(messagePopoverHideTimer);
    messagePopoverHideTimer = setTimeout(() => {
      if (options.sidebarMode() && options.getSidebarPanel('messages')?.contains(document.activeElement)) return;
      isMessagePopoverVisible.value = false;
    }, 220);
  }

  function openMessagesPage() {
    isMessagePopoverVisible.value = false;
    void options.router.push('/messages');
  }

  function openMessagePreview(preview: MessagePreview) {
    const uid = getMessagePreviewPartnerUid(preview);
    isMessagePopoverVisible.value = false;
    if (!uid) {
      void options.router.push('/messages');
      return;
    }
    void options.router.push({ path: '/messages', query: { uid, open: String(Date.now()) } });
  }

  function openNotificationCenter() {
    isNotificationPopoverVisible.value = false;
    void options.router.push('/notifications');
  }

  async function openNotificationPreview(preview: NotificationPreview) {
    const viewerUid = authStore.user?.uid;
    const fromUid = String(preview.item.fromuid ?? preview.item.from_uid ?? '');
    const externalUrl = getNotificationExternalUrl(preview.item);
    const feedId = getNotificationFeedId(preview.item);
    try {
      let target: Parameters<typeof options.router.push>[0] | null = null;
      if (/^\d+$/.test(fromUid) && Number(fromUid) < 9999 && preview.item.note_type) {
        target = { path: '/notifications', query: { noteType: String(preview.item.note_type) } };
      } else if (externalUrl) {
        if (!await CoolapkTauriAPI.openUrl(externalUrl)) throw new Error('链接打开失败');
      } else if (feedId) {
        // 路由存在也可能对应已删除的动态，先确认接口还能返回详情。
        const response = await CoolapkTauriAPI.getFeedDetail(feedId);
        if (!response?.data) throw new Error('动态详情不可用');
        if (authStore.user?.uid !== viewerUid) return;
        appStore.setFeedDetailContext(feedId, preview.item);
        target = `/feed/${feedId}`;
      } else {
        target = await resolveNotificationTargetRoute(
          preview.item,
          (name) => CoolapkTauriAPI.getProductDetailByName(name),
        );
        if (!target) {
          if (authStore.user?.uid === viewerUid) {
            await options.router.push({ path: '/notifications', query: { tab: preview.apiType } });
            isNotificationPopoverVisible.value = false;
          }
          return;
        }
      }
      if (authStore.user?.uid !== viewerUid) return;
      if (target) {
        const failure = await options.router.push(target);
        if (!didNavigate(failure)) throw failure;
      }
    } catch (error) {
      console.warn('打开通知失败:', error);
      if (authStore.user?.uid === viewerUid) showToast('打开通知失败', 'error');
      return;
    }
    if (authStore.user?.uid !== viewerUid) return;
    markNotificationRead(preview.item, preview.category, viewerUid, true);
    notificationPreviews.value = notificationPreviews.value.filter((item) => item.key !== preview.key);
    isNotificationPopoverVisible.value = false;
  }

  function getNotificationPollIntervalMs(): number {
    if (!settingsStore.settings.desktopNotifications) return NOTIFICATION_POLL_MIN_INTERVAL_MS;
    const minutes = Math.max(1, Math.min(settingsStore.settings.notificationPollInterval || 1, 60));
    return minutes * NOTIFICATION_POLL_MIN_INTERVAL_MS;
  }

  function getNextNotificationPollDelayMs(): number {
    const baseInterval = getNotificationPollIntervalMs();
    const maxDelay = Math.max(baseInterval, NOTIFICATION_POLL_MAX_BACKOFF_MS);
    const backoffFactor = 2 ** Math.min(notificationPollFailureCount, 3);
    return Math.min(baseInterval * backoffFactor, maxDelay);
  }

  function clearNotificationPollTimer() {
    if (!notifTimer) return;
    clearTimeout(notifTimer);
    notifTimer = null;
  }

  function scheduleNotificationPoll(delayMs = getNextNotificationPollDelayMs()) {
    clearNotificationPollTimer();
    if (!notificationPollingActive || document.visibilityState !== 'visible') return;
    notifTimer = setTimeout(() => {
      notifTimer = null;
      void runScheduledNotificationPoll();
    }, Math.max(0, delayMs));
  }

  async function runScheduledNotificationPoll() {
    const result = await fetchNotificationCount();
    if (result === false) notificationPollFailureCount += 1;
    if (result === true) notificationPollFailureCount = 0;
    scheduleNotificationPoll();
  }

  async function pollNotificationCountNow() {
    if (!notificationPollingActive || document.visibilityState !== 'visible') return;
    clearNotificationPollTimer();
    const result = await fetchNotificationCount();
    if (result === false) notificationPollFailureCount += 1;
    if (result === true) notificationPollFailureCount = 0;
    scheduleNotificationPoll();
  }

  function startPolling() {
    notificationPollFailureCount = 0;
    scheduleNotificationPoll();
  }

  function handleWindowFocus() {
    void pollNotificationCountNow();
  }

  function handleVisibilityChange() {
    if (document.visibilityState === 'visible') {
      void pollNotificationCountNow();
      return;
    }
    clearNotificationPollTimer();
  }

  onMounted(() => {
    notificationPollingActive = true;
    startPolling();
    void pollNotificationCountNow();
    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
  });

  onUnmounted(() => {
    notificationPollingActive = false;
    clearNotificationPollTimer();
    if (notificationPopoverHideTimer) clearTimeout(notificationPopoverHideTimer);
    if (messagePopoverHideTimer) clearTimeout(messagePopoverHideTimer);
    window.removeEventListener('focus', handleWindowFocus);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
  });

  watch(
    () => [authStore.isLoggedIn, authStore.user?.uid] as const,
    () => {
      notificationPreviews.value = [];
      notificationPreviewLoadedAt = 0;
      messagePreviews.value = [];
      messagePreviewLoadedAt = 0;
      isMessagePopoverVisible.value = false;
      if (!authStore.isLoggedIn) notificationStore.reset();
      void pollNotificationCountNow();
    }
  );

  watch(
    () => [
      settingsStore.settings.notificationPollInterval,
      settingsStore.settings.desktopNotifications,
    ],
    () => startPolling()
  );

  watch(
    () => settingsStore.settings.likeNotificationMuteUntil,
    (muteUntil) => {
      notificationPreviewLoadedAt = 0;
      if (isLikeNotificationMuted(muteUntil)) {
        notificationPreviews.value = notificationPreviews.value.filter(
          (preview) => preview.category !== 'like' && !isLikeNotificationItem(preview.item),
        );
      }
    }
  );

  watch(
    () => notificationStore.unreadCount,
    (unreadCount) => {
      void syncWindowsNotificationIcons(unreadCount);
    },
    { immediate: true }
  );

  return {
    isNotificationPopoverVisible,
    notificationPreviewLoading,
    notificationPreviews,
    isMessagePopoverVisible,
    messagePreviewLoading,
    messagePreviews,
    handleNotificationMouseEnter,
    handleNotificationMouseLeave,
    handleMessageMouseEnter,
    handleMessageMouseLeave,
    openMessagesPage,
    openMessagePreview,
    openNotificationCenter,
    openNotificationPreview,
    getNotificationPreviewAvatar,
    getNotificationPreviewUsername,
    getNotificationPreviewText,
    getMessagePreviewAvatar,
    getMessagePreviewUsername,
    getMessagePreviewTime,
    getMessagePreviewText,
    getMessagePreviewUnreadLabel,
  };
}
