import { computed, ref, watch, type ComputedRef, type Ref } from 'vue';
import type { RouteLocationNormalizedLoaded, Router } from 'vue-router';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useAuthStore } from '../../stores/auth';
import { useNotificationStore } from '../../stores/notifications';
import { getRawMessageUnreadCount, isMessageSentByCurrentUser } from '../../utils/messageUnread';
import { requestConfirmation } from '../../utils/confirm';
import { showToast } from '../../utils/toast';
import {
  clearSessionUnreadState,
  getBatchSessionKey,
  getDeletableChatMessageId,
  getOldestChatHistoryCursor,
  getPinKey,
  getPinSortTime,
  getSessionKey,
  getSessionPartnerUid,
  getSessionUnreadCount,
  getUsername,
  isSameSession,
  isSessionPinned,
  isSessionUnread,
  mergeSessionsByKey,
  normalizeSessionUnreadState,
  withTimeout,
} from './messageFormatters';
import type { MessagesSharedContext } from './useMessagesChat';

const MESSAGE_POLL_INTERVAL_MS = 10_000;

export interface UseMessagesSessionsOptions {
  shared: MessagesSharedContext;
  route: RouteLocationNormalizedLoaded;
  router: Router;
  currentUserUid: ComputedRef<string | number>;
  getFilteredInboxSessions: () => any[];
  chatHistory: Ref<any[]>;
  loadingHistory: Ref<boolean>;
  historyError: Ref<string>;
  filterDeletedChatMessages: (sessionKey: string, rows: any[]) => any[];
  evictChatHistoryCacheEntry: (key: string) => void;
  setChatHistoryCache: (sessionKey: string, list: any[]) => void;
  getChatHistoryPagination: (sessionKey: string) => { firstItem: string };
  refreshCurrentChatHistory: () => Promise<void>;
  openTargetConversation: (uid: string) => Promise<void>;
  resetChatStateForAccountSwitch: () => void;
}

export function useMessagesSessions(options: UseMessagesSessionsOptions) {
  const { shared } = options;
  const authStore = useAuthStore();
  const notificationStore = useNotificationStore();

  const pinRequests = new Set<string>();
  const confirmedPins = new Map<string, { pinned: boolean; revision: number }>();
  const selectingSessions = ref(false);
  const selectedSessions = ref(new Set<string>());
  const managingMessages = ref(false);
  const hasUnreadMessages = computed(() =>
    notificationStore.messageCount > 0 || shared.sessions.value.some(s => isSessionUnread(s, options.currentUserUid.value)),
  );

  let messageManagementRevision = 0;
  let allChatsReadRevision = 0;
  const removedSessions = new Map<string, number>();
  let pinRevision = 0;
  let messageAccountRevision = 0;

  // 只调整显示顺序，分页继续沿用服务端返回的会话顺序。
  const displayedSessions = computed(() => [...shared.sessions.value].sort((left, right) => {
    const transient = Number(!!right.isNewConversation) - Number(!!left.isNewConversation);
    if (transient) return transient;
    return Number(isSessionPinned(right)) - Number(isSessionPinned(left)) || getPinSortTime(right) - getPinSortTime(left);
  }));

  const loadingSessions = ref(false);
  const loadingMoreSessions = ref(false);
  const hasMoreSessions = ref(true);
  const sessionsMoreError = ref('');
  let sessionsNextPage = 2;
  const sessionsError = ref('');

  const isNotLoggedIn = computed(() => {
    if (!authStore.isLoggedIn) return true;
    const err = sessionsError.value.toLowerCase();
    return err.includes('login') || err.includes('登录') || err.includes('forwardurl') || err.includes('未登录');
  });

  const displaySessionsError = computed(() => {
    if (!sessionsError.value || isNotLoggedIn.value) return '';
    const err = sessionsError.value;
    if (err.includes('timeout') || err.includes('超时')) return '网络连接超时，请检查网络后重试';
    if (err.startsWith('{') && err.endsWith('}')) {
      try {
        const parsed = JSON.parse(err);
        return parsed.message || parsed.error || '会话列表加载失败';
      } catch {}
    }
    return err;
  });

  const getRouteTargetUid = () => String(options.route.query.uid || options.route.query.targetUid || '').trim();

  function sessionsCacheKey() {
    return `coolapk_message_sessions_${options.currentUserUid.value || 'guest'}`;
  }

  function sessionsPaginationCacheKey() {
    return `coolapk_message_sessions_pagination_${options.currentUserUid.value || 'guest'}`;
  }

  function restoreSessionsCache() {
    try {
      const cached = sessionStorage.getItem(sessionsCacheKey());
      if (!cached) return;
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed)) {
        const uid = options.currentUserUid.value;
        shared.sessions.value = mergeSessionsByKey(parsed.map(s => normalizeSessionUnreadState(s, uid)), [], uid);
        const pagination = JSON.parse(sessionStorage.getItem(sessionsPaginationCacheKey()) || 'null');
        sessionsNextPage = Number.isInteger(pagination?.nextPage) && pagination.nextPage >= 2 ? pagination.nextPage : 2;
        hasMoreSessions.value = typeof pagination?.hasMore === 'boolean' ? pagination.hasMore : parsed.length > 0;
      }
    } catch {
      sessionStorage.removeItem(sessionsCacheKey());
      sessionStorage.removeItem(sessionsPaginationCacheKey());
    }
  }

  function persistSessionsCache() {
    try {
      sessionStorage.setItem(sessionsCacheKey(), JSON.stringify(shared.sessions.value));
      sessionStorage.setItem(sessionsPaginationCacheKey(), JSON.stringify({ nextPage: sessionsNextPage, hasMore: hasMoreSessions.value }));
    } catch {
      // 会话缓存写入失败时继续使用内存数据，不影响私信功能。
    }
  }

  function prepareSessionRows(rows: any[], requestedRevision: number): any[] {
    // 旧列表响应可能在操作成功后才返回。保留新请求带来的真实未读和重新建立的会话。
    const surviving = rows.filter(item => (removedSessions.get(getSessionKey(item)) ?? 0) <= requestedRevision);
    if (allChatsReadRevision <= requestedRevision) return surviving;
    return surviving.map(item => {
      const read = { ...item };
      clearSessionUnreadState(read);
      return read;
    });
  }

  /** 同时清理接口对象、当前会话和列表中的同一会话，避免轮询替换对象后角标残留。 */
  const markSessionRead = (session: any) => {
    if (!session) return false;
    const uid = options.currentUserUid.value;
    const relatedSessions = new Set<any>([session]);
    if (isSameSession(session, shared.currentSession.value, uid)) relatedSessions.add(shared.currentSession.value);
    for (const item of shared.sessions.value) {
      if (isSameSession(session, item, uid)) relatedSessions.add(item);
    }
    const wasUnread = Array.from(relatedSessions).some((item) => isSessionUnread(item, uid));
    relatedSessions.forEach(clearSessionUnreadState);
    return wasUnread;
  };

  /**
   * 置读成功后按会话实际未读数扣减全局私信角标：整会话未读可能 >1，固定 -1 会少扣。
   * 同一会话可能同时存在接口对象、currentSession 与列表多份副本且未读数不同步，
   * 扣减值取所有同会话副本中的最大未读：只看传入副本会少扣，固定 1 会把
   * 「副本已清零但列表仍有 2 条未读」的场景从 2 错减到 1。
   */
  const markSessionAndViewBadge = (session: any) => {
    if (!session) return;
    const uid = options.currentUserUid.value;
    const related = [session];
    if (shared.currentSession.value && shared.currentSession.value !== session && isSameSession(session, shared.currentSession.value, uid)) {
      related.push(shared.currentSession.value);
    }
    for (const item of shared.sessions.value) {
      if (item !== session && !related.includes(item) && isSameSession(session, item, uid)) related.push(item);
    }
    const unread = related.reduce((max, item) => Math.max(max, getSessionUnreadCount(item, uid)), 0);
    if (markSessionRead(session)) notificationStore.markMessagesViewed(unread);
  };

  const loadSessions = async () => {
    if (!authStore.isLoggedIn) {
      loadingSessions.value = false;
      shared.sessions.value = [];
      hasMoreSessions.value = false;
      sessionsNextPage = 2;
      shared.currentSession.value = null;
      shared.mobileChatActive.value = false;
      return;
    }
    if (loadingSessions.value) return;
    if (!shared.sessions.value.length) {
      loadingSessions.value = true;
    }
    sessionsError.value = '';
    const accountRevision = messageAccountRevision;
    const startedAtPinRevision = pinRevision;
    const requestedRevision = messageManagementRevision;
    try {
      const res = await withTimeout(
        CoolapkTauriAPI.listMessages(1),
        15_000,
        '会话列表请求超时，请检查网络后重试',
      );
      if (accountRevision !== messageAccountRevision) return;
      if (res?.data && Array.isArray(res.data)) {
        const uid = options.currentUserUid.value;
        const rawServerSessions: any[] = prepareSessionRows(res.data, requestedRevision).map((session: any) => {
          const pending = confirmedPins.get(getPinKey(session));
          if (pending && pending.revision > startedAtPinRevision) return { ...session, is_top: Number(pending.pinned) };
          return session;
        });
        // 只抵消列表中明确标记为自己发送的未读数量，且按会话键幂等：
        // 轮询每轮拿到同一份服务端数据时不再重复扣减，未读增加才补扣差值。
        notificationStore.suppressMessageCounts(rawServerSessions.map((item) => ({
          key: String(item?.ukey || item?.id || getSessionPartnerUid(item, uid) || ''),
          count: isMessageSentByCurrentUser(item, uid) ? getRawMessageUnreadCount(item) : 0,
        })));
        const serverSessions: any[] = rawServerSessions.map(s => normalizeSessionUnreadState(s, uid));
        const hadSessions = shared.sessions.value.length > 0;
        if (!hadSessions) hasMoreSessions.value = serverSessions.length > 0;
        const mergedSessions = mergeSessionsByKey(serverSessions, shared.sessions.value, uid);

        // 检查当前是否有正在活跃打开的临时未建联会话（例如一键反馈）
        const isCurrentTemp = Boolean(shared.currentSession.value?.isNewConversation);
        const targetQueryUid = getRouteTargetUid();

        if (isCurrentTemp || targetQueryUid) {
          const activeTemp = isCurrentTemp ? shared.currentSession.value : shared.sessions.value.find((s) => s?.isNewConversation);
          if (activeTemp) {
            const partnerUid = String(getSessionPartnerUid(activeTemp, uid) || '');
            const serverMatch = serverSessions.find((s) => String(getSessionPartnerUid(s, uid)) === partnerUid);
            if (serverMatch) {
              if (isCurrentTemp) shared.currentSession.value = serverMatch;
              shared.sessions.value = mergedSessions;
            } else {
              shared.sessions.value = [activeTemp, ...mergedSessions.filter((s) => !isSameSession(s, activeTemp, uid))];
            }
          } else {
            shared.sessions.value = mergedSessions;
          }
        } else {
          // 轮询只刷新第一页；已加载的旧会话继续保留在其后。
          shared.sessions.value = mergedSessions;
        }

        persistSessionsCache();

        const queryUid = getRouteTargetUid();
        if (queryUid && String(getSessionPartnerUid(shared.currentSession.value, uid)) !== queryUid) {
          await options.openTargetConversation(queryUid);
        }
        // 通知和定时轮询都要同步当前聊天，不能只更新左侧摘要。
        void options.refreshCurrentChatHistory();
      } else {
        throw new Error('会话列表返回格式不正确');
      }
    } catch (err) {
      if (accountRevision !== messageAccountRevision) return;
      console.error('加载会话列表失败', err);
      sessionsError.value = err instanceof Error ? err.message : String(err);
    } finally {
      if (accountRevision === messageAccountRevision) loadingSessions.value = false;
    }
  };

  async function loadMoreSessions() {
    if (!authStore.isLoggedIn || loadingSessions.value || loadingMoreSessions.value || !hasMoreSessions.value) return;
    const lastItem = String([...shared.sessions.value].reverse().find((session) => !session.isNewConversation)?.ukey || '');
    if (!lastItem) {
      hasMoreSessions.value = false;
      return;
    }
    loadingMoreSessions.value = true;
    sessionsMoreError.value = '';
    const accountRevision = messageAccountRevision;
    const requestedRevision = messageManagementRevision;
    try {
      const res = await withTimeout(
        CoolapkTauriAPI.listMessages(sessionsNextPage, '', lastItem),
        15_000,
        '更多会话请求超时，请重试',
      );
      if (accountRevision !== messageAccountRevision) return;
      if (!Array.isArray(res?.data)) throw new Error('会话列表返回格式不正确');
      const uid = options.currentUserUid.value;
      const incoming = prepareSessionRows(res.data, requestedRevision).map(s => normalizeSessionUnreadState(s, uid));
      const previousCount = shared.sessions.value.length;
      const merged = mergeSessionsByKey(shared.sessions.value, incoming, uid);
      const nextLastItem = String([...merged].reverse().find((session) => !session.isNewConversation)?.ukey || '');
      shared.sessions.value = merged;
      if (!incoming.length || merged.length === previousCount || nextLastItem === lastItem) {
        hasMoreSessions.value = false;
      } else {
        sessionsNextPage += 1;
      }
      persistSessionsCache();
    } catch (error) {
      if (accountRevision === messageAccountRevision) sessionsMoreError.value = error instanceof Error ? error.message : String(error);
    } finally {
      if (accountRevision === messageAccountRevision) loadingMoreSessions.value = false;
    }
  }

  function handleSessionScroll(event: Event) {
    const list = event.target as HTMLElement;
    if (list.scrollTop + list.clientHeight >= list.scrollHeight - 100) void loadMoreSessions();
  }

  let messagePollTimer: number | null = null;
  let messagePollingActive = false;

  function stopMessagePolling() {
    messagePollingActive = false;
    if (messagePollTimer !== null) {
      window.clearTimeout(messagePollTimer);
      messagePollTimer = null;
    }
  }

  function scheduleMessagePolling() {
    if (!messagePollingActive || messagePollTimer !== null) return;
    messagePollTimer = window.setTimeout(async () => {
      messagePollTimer = null;
      if (messagePollingActive && !document.hidden && authStore.isLoggedIn) {
        await loadSessions();
      }
      scheduleMessagePolling();
    }, MESSAGE_POLL_INTERVAL_MS);
  }

  function startMessagePolling() {
    if (messagePollingActive) return;
    messagePollingActive = true;
    scheduleMessagePolling();
  }

  const selectableSessionKeys = computed(() =>
    options.getFilteredInboxSessions().map(getBatchSessionKey).filter(Boolean),
  );
  const allSessionsSelected = computed(() =>
    selectableSessionKeys.value.length > 0
    && selectableSessionKeys.value.every(key => selectedSessions.value.has(key)),
  );

  function toggleSelectAllSessions() {
    if (managingMessages.value) return;
    if (allSessionsSelected.value) {
      selectedSessions.value.clear();
    } else {
      for (const key of selectableSessionKeys.value) selectedSessions.value.add(key);
    }
  }

  function finishSessionSelection() {
    selectingSessions.value = false;
    selectedSessions.value.clear();
  }

  function toggleSessionSelection(session: any) {
    const key = getBatchSessionKey(session);
    if (!key || managingMessages.value) return;
    if (selectedSessions.value.has(key)) selectedSessions.value.delete(key);
    else selectedSessions.value.add(key);
  }

  async function runMessageManagement(action: (uid: string, isCurrent: () => boolean) => Promise<void>) {
    const uid = options.currentUserUid.value;
    if (managingMessages.value || !authStore.isLoggedIn || !uid) return;
    const revision = messageAccountRevision;
    const isCurrent = () => revision === messageAccountRevision && options.currentUserUid.value === uid && authStore.isLoggedIn;
    managingMessages.value = true;
    try {
      await action(String(uid), isCurrent);
    } catch (error) {
      if (isCurrent()) showToast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      if (isCurrent()) managingMessages.value = false;
    }
  }

  function markAllChatsRead() {
    return runMessageManagement(async (uid, isCurrent) => {
      if (!await requestConfirmation({ title: '私信全部已读', message: '将全部私信会话设为已读？' }) || !isCurrent()) return;
      await CoolapkTauriAPI.readAllMessageChats(uid);
      if (!isCurrent()) return;
      allChatsReadRevision = ++messageManagementRevision;
      notificationStore.beginNotificationClear();
      notificationStore.markCategoryViewed('message');
      shared.sessions.value.forEach(clearSessionUnreadState);
      clearSessionUnreadState(shared.currentSession.value);
      persistSessionsCache();
    });
  }

  function deleteSelectedSessions() {
    const keys = [...selectedSessions.value];
    if (!keys.length) return;
    return runMessageManagement(async (uid, isCurrent) => {
      if (!await requestConfirmation({ title: '批量删除会话', message: `确定删除选中的 ${keys.length} 个私信会话？`, confirmText: '删除', danger: true }) || !isCurrent()) return;
      const response = await CoolapkTauriAPI.deleteMessageChats(keys, uid);
      if (!isCurrent()) return;
      const returned: unknown = response?.data;
      const confirmed = new Set<string>(Array.isArray(returned) ? returned.map(String).filter(key => keys.includes(key)) : []);
      if (!confirmed.size) throw new Error('服务端未确认删除会话，请刷新后重试');
      const removed = shared.sessions.value.filter(session => confirmed.has(getBatchSessionKey(session)));
      const revision = ++messageManagementRevision;
      const closeChat = removed.some(session => isSameSession(shared.currentSession.value, session, uid));
      notificationStore.beginNotificationClear();
      notificationStore.markMessagesViewed(removed.reduce((count, session) => count + getSessionUnreadCount(session, uid), 0));
      for (const session of removed) {
        const key = getSessionKey(session);
        removedSessions.set(key, revision);
        options.evictChatHistoryCacheEntry(key);
        confirmedPins.delete(getPinKey(session));
      }
      shared.sessions.value = shared.sessions.value.filter(session => !confirmed.has(getBatchSessionKey(session)));
      if (closeChat) {
        shared.historyRequestSequence.value += 1;
        shared.currentSession.value = null;
        shared.mobileChatActive.value = false;
        options.chatHistory.value = [];
        options.historyError.value = '';
        options.loadingHistory.value = false;
        await options.router.replace({ path: '/messages' });
      }
      if (!isCurrent()) return;
      persistSessionsCache();
      for (const key of confirmed) selectedSessions.value.delete(key);
      if (selectedSessions.value.size === 0) finishSessionSelection();
      showToast(confirmed.size === keys.length ? '会话已删除' : `已删除 ${confirmed.size} 个会话，其余可重试`, confirmed.size === keys.length ? 'success' : 'warning');
      if (shared.sessions.value.length === 0) { sessionsNextPage = 2; void loadSessions(); }
    });
  }

  function handleDeleteChatMessageContext(event: Event) {
    const { key, id } = (event as CustomEvent<{ key: string; id: string }>).detail ?? {};
    if (!key || key !== getSessionKey(shared.currentSession.value) || shared.currentSession.value?.isNewConversation
      || !options.chatHistory.value.some(message => getDeletableChatMessageId(message) === id)) return;
    void runMessageManagement(async (uid, isCurrent) => {
      if (!await requestConfirmation({ title: '删除此消息', message: '确定删除这条私信？', confirmText: '删除', danger: true })
        || !isCurrent() || key !== getSessionKey(shared.currentSession.value)) return;
      await CoolapkTauriAPI.deleteChatMessage(key, id, uid);
      if (!isCurrent()) return;
      const deleted = shared.removedChatMessages.get(key) ?? new Set<string>();
      deleted.add(id);
      shared.removedChatMessages.set(key, deleted);
      const active = key === getSessionKey(shared.currentSession.value);
      const history = options.filterDeletedChatMessages(key, active ? options.chatHistory.value : (shared.chatHistoryCache.get(key) || []));
      if (active) options.chatHistory.value = history;
      if (active || shared.chatHistoryCache.has(key)) {
        const pagination = options.getChatHistoryPagination(key);
        pagination.firstItem = getOldestChatHistoryCursor(history);
        options.setChatHistoryCache(key, history);
      }
      showToast('消息已删除', 'success');
      void loadSessions();
    });
  }

  async function deleteSession(detail: { ukey?: string; id?: string; isNew?: boolean }) {
    const accountRevision = messageAccountRevision;
    const session = shared.sessions.value.find((item) => (
      (detail.ukey && String(item.ukey || item.id) === String(detail.ukey))
      || (detail.id && String(item.id) === String(detail.id))
    ));
    if (!session) return;

    const username = getUsername(session);
    const confirmed = await requestConfirmation({
      title: '删除聊天',
      message: `确定删除与“${username}”的聊天吗？删除后将从私信列表移除。`,
      confirmText: '删除',
      danger: true,
    });
    if (!confirmed || accountRevision !== messageAccountRevision) return;

    // 仅当删除的是当前会话时，才提前递增请求序号使当前会话在途拉取/置读失效，
    // 避免删除侧边栏其他会话或删除失败时阻断当前会话的 loadingHistory 复位。
    const sessionKey = String(session.ukey || session.id || detail.ukey || '').trim();
    try {
      if (!session.isNewConversation && !detail.isNew) {
        if (!sessionKey) throw new Error('该会话缺少删除标识');
        await CoolapkTauriAPI.deleteMessageChat(sessionKey);
      }
      if (accountRevision !== messageAccountRevision) return;

      const index = shared.sessions.value.indexOf(session);
      if (index >= 0) shared.sessions.value.splice(index, 1);
      if (sessionKey) {
        shared.chatHistoryCache.delete(sessionKey);
        shared.chatHistoryPagination.delete(sessionKey);
        shared.chatScrollMap.delete(sessionKey);
      }
      if (shared.currentSession.value === session) {
        shared.historyRequestSequence.value += 1;
        shared.currentSession.value = null;
        shared.mobileChatActive.value = false;
        options.loadingHistory.value = false;
        options.chatHistory.value = [];
        options.historyError.value = '';
        await options.router.replace({ path: '/messages' });
      }
      if (accountRevision !== messageAccountRevision) return;
      persistSessionsCache();
      showToast('聊天已删除', 'success');
    } catch (err: any) {
      if (accountRevision === messageAccountRevision) showToast(err?.message || '删除聊天失败，请稍后重试', 'error');
    }
  }

  async function setSessionPinned(ukey: string) {
    const accountRevision = messageAccountRevision;
    const session = shared.sessions.value.find(item => getPinKey(item) === ukey);
    if (!session || !options.currentUserUid.value || !authStore.isLoggedIn || !ukey || pinRequests.has(ukey)) return;
    const pinned = !isSessionPinned(session);
    pinRequests.add(ukey);
    try {
      const response = await CoolapkTauriAPI.setMessageChatTop(ukey, pinned);
      if (accountRevision !== messageAccountRevision) return;
      if (response?.code !== 200) throw new Error(response?.message || '更新置顶状态失败');
      confirmedPins.set(ukey, { pinned, revision: ++pinRevision });
      const latest = shared.sessions.value.find(item => getPinKey(item) === ukey);
      if (latest) latest.is_top = Number(pinned);
      if (getPinKey(shared.currentSession.value) === ukey) shared.currentSession.value.is_top = Number(pinned);
      persistSessionsCache();
      showToast(pinned ? '会话已置顶' : '已取消置顶', 'success');
    } catch (error) {
      if (accountRevision === messageAccountRevision) showToast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      if (accountRevision === messageAccountRevision) pinRequests.delete(ukey);
    }
  }

  function handlePinMessageContext(event: Event) {
    const key = (event as CustomEvent<{ ukey?: string }>).detail?.ukey;
    if (key) void setSessionPinned(key);
  }

  function handleDeleteMessageContext(event: Event) {
    const detail = (event as CustomEvent<{ ukey?: string; id?: string; isNew?: boolean }>).detail;
    if (detail) void deleteSession(detail);
  }

  function handleMessageCountIncrease() {
    if (authStore.isLoggedIn) void loadSessions();
  }

  watch(
    () => `${getRouteTargetUid()}|${String(options.route.query.open || '')}`,
    (value, previousValue) => {
      if (!value || value === previousValue) return;
      const [uid, openToken] = value.split('|');
      if (!uid || (!openToken && String(getSessionPartnerUid(shared.currentSession.value, options.currentUserUid.value)) === uid)) return;
      void options.openTargetConversation(uid);
    },
  );

  /**
   * 切号防线：chatHistoryCache / chatHistoryPagination / chatScrollMap 都是
   * 以会话 ukey 为 key 的页面级 Map，不含账号维度；authStore 的全局清理够不到这里。
   * uid 变化时必须清空三份 Map、作废在途聊天记录请求、清掉待发图片与发送态，
   * 并重置当前会话后重新加载会话列表，否则 A 账号的私信数据会呈现给 B 账号。
   */
  function resetMessagesPageForAccountSwitch() {
    finishSessionSelection();
    managingMessages.value = false;
    removedSessions.clear();
    shared.removedChatMessages.clear();
    options.resetChatStateForAccountSwitch();
    sessionsError.value = '';
  }

  watch(options.currentUserUid, (uid, previousUid) => {
    if (uid === previousUid) return;
    messageAccountRevision += 1;
    pinRequests.clear();
    confirmedPins.clear();
    shared.sessions.value = [];
    loadingSessions.value = false;
    loadingMoreSessions.value = false;
    sessionsMoreError.value = '';
    hasMoreSessions.value = false;
    sessionsNextPage = 2;
    resetMessagesPageForAccountSwitch();
    // loadSessions 内部对未登录（清空列表）与已登录（重新拉取）都有对应路径；
    // keep-alive 的 onActivated 行为不受影响，重新激活时仍按原逻辑恢复。
    void loadSessions();
  });

  // 下拉仅刷新当前栏目，不切换筛选、路由或页面实例。
  async function refreshMobilePage() {
    await loadSessions();
  }

  return {
    selectingSessions,
    selectedSessions,
    managingMessages,
    hasUnreadMessages,
    displayedSessions,
    loadingSessions,
    loadingMoreSessions,
    hasMoreSessions,
    sessionsMoreError,
    sessionsError,
    isNotLoggedIn,
    displaySessionsError,
    selectableSessionKeys,
    allSessionsSelected,
    restoreSessionsCache,
    persistSessionsCache,
    markSessionRead,
    markSessionAndViewBadge,
    loadSessions,
    loadMoreSessions,
    handleSessionScroll,
    stopMessagePolling,
    startMessagePolling,
    toggleSelectAllSessions,
    finishSessionSelection,
    toggleSessionSelection,
    markAllChatsRead,
    deleteSelectedSessions,
    handleDeleteChatMessageContext,
    deleteSession,
    setSessionPinned,
    handlePinMessageContext,
    handleDeleteMessageContext,
    handleMessageCountIncrease,
    refreshMobilePage,
  };
}
