import { computed, nextTick, ref, type ComputedRef, type Ref } from 'vue';
import type { RouteLocationNormalizedLoaded, Router } from 'vue-router';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useAppStore } from '../../stores/app';
import { useAuthStore } from '../../stores/auth';
import { useNotificationStore } from '../../stores/notifications';
import { useUserRelationsStore } from '../../stores/userRelations';
import { captureImageViewerAnchor } from '../../utils/imageViewerTransform';
import { clearMessageDraft } from '../../utils/messageDrafts';
import { requestConfirmation } from '../../utils/confirm';
import { showToast } from '../../utils/toast';
import {
  type ChatHistoryPaginationState,
  getChatHistoryItemId,
  getChatHistoryItemKey,
  getConversationKeyForSession,
  getNewestChatHistoryCursor,
  getOldestChatHistoryCursor,
  getPicUrl,
  getSessionKey,
  getSessionPartnerUid,
  getUsername,
  isFollowTipEntity,
  isSameSession,
  isSessionUnread,
  mergeChatHistory,
  sortChatHistory,
  withTimeout,
} from './messageFormatters';
import type { PendingImageItem } from './useMessagesEditorAndDraft';

// 会话历史缓存上限：按最近访问 LRU 淘汰，淘汰时同步清理 pagination 与滚动记录，避免状态错配。
const MAX_CACHED_CONVERSATIONS = 20;

export interface MessagesSharedContext {
  sessions: Ref<any[]>;
  currentSession: Ref<any>;
  mobileChatActive: Ref<boolean>;
  chatHistoryCache: Map<string, any[]>;
  chatHistoryPagination: Map<string, ChatHistoryPaginationState>;
  chatScrollMap: Map<string, { top: number; atBottom: boolean }>;
  removedChatMessages: Map<string, Set<string>>;
  historyRequestSequence: { value: number };
  messagePageActive: { value: boolean };
}

export interface UseMessagesChatOptions {
  shared: MessagesSharedContext;
  route: RouteLocationNormalizedLoaded;
  router: Router;
  currentUserUid: ComputedRef<string | number>;
  chatAreaRef: Ref<HTMLElement | null>;
  editorRef: Ref<HTMLDivElement | null>;
  sending: Ref<boolean>;
  sendingImage: Ref<boolean>;
  inputText: Ref<string>;
  draftSaved: Ref<boolean>;
  draftSaving: Ref<boolean>;
  pendingImages: Ref<PendingImageItem[]>;
  flushPendingDraftSave: () => Promise<void>;
  clearPendingImages: () => void;
  removePendingImage: (index: number, force?: boolean) => void;
  extractStrayImagesFromEditor: () => Promise<void>;
  restoreDraft: (session: any) => Promise<void>;
  goToChatMessage: (key: string) => Promise<void>;
  markSessionAndViewBadge: (session: any) => void;
  persistSessionsCache: () => void;
}

export function useMessagesChat(options: UseMessagesChatOptions) {
  const { shared } = options;
  const authStore = useAuthStore();
  const appStore = useAppStore();
  const notificationStore = useNotificationStore();
  const userRelations = useUserRelationsStore();

  const chatHistory = ref<any[]>([]);
  const loadingHistory = ref(false);
  const historyError = ref('');
  const loadingMoreHistory = ref(false);
  const historyLoadMoreError = ref('');
  const hasMoreHistory = ref(true);
  const isChatPositionReady = ref(false);
  const { sending, sendingImage } = options;
  const followingPartner = ref(false);
  const confirmingFollow = ref(false);

  const refreshingHistoryRequests = new Set<number>();

  const followTipEntity = computed(() => chatHistory.value.find(isFollowTipEntity) || null);
  const renderableChatHistory = computed(() => chatHistory.value.filter((item) => !isFollowTipEntity(item)));

  const getRouteTargetUid = () => String(options.route.query.uid || options.route.query.targetUid || '').trim();
  const getConversationKey = (session: any = shared.currentSession.value) =>
    getConversationKeyForSession(session, options.currentUserUid.value);

  function filterDeletedChatMessages(sessionKey: string, rows: any[]): any[] {
    const deleted = shared.removedChatMessages.get(sessionKey);
    return deleted ? rows.filter(row => !deleted.has(String(row?.id ?? ''))) : rows;
  }

  function evictChatHistoryCacheEntry(key: string) {
    shared.chatHistoryCache.delete(key);
    shared.chatHistoryPagination.delete(key);
    shared.chatScrollMap.delete(key);
  }

  function trimChatHistoryCaches(activeKey: string) {
    while (shared.chatHistoryCache.size > MAX_CACHED_CONVERSATIONS) {
      const oldestKey = [...shared.chatHistoryCache.keys()].find((key) => key !== activeKey);
      // 当前打开中的会话受保护不被淘汰；仅当缓存里只剩当前会话时保持现状。
      if (oldestKey === undefined) break;
      evictChatHistoryCacheEntry(oldestKey);
    }
  }

  function setChatHistoryCache(sessionKey: string, list: any[]) {
    if (!sessionKey) return;
    // Map 按插入序近似 LRU：重新插入把该会话移到最新端，再裁掉最旧的条目。
    shared.chatHistoryCache.delete(sessionKey);
    shared.chatHistoryCache.set(sessionKey, list);
    trimChatHistoryCaches(sessionKey);
  }

  function createChatHistoryPagination(items: any[] = [], nextPage = 2): ChatHistoryPaginationState {
    return { nextPage, firstItem: getOldestChatHistoryCursor(items), lastItem: '', hasMore: items.length > 0 };
  }

  function getChatHistoryPagination(sessionKey: string): ChatHistoryPaginationState {
    const cached = shared.chatHistoryPagination.get(sessionKey);
    if (cached) return cached;
    const created = createChatHistoryPagination(shared.chatHistoryCache.get(sessionKey) || []);
    shared.chatHistoryPagination.set(sessionKey, created);
    return created;
  }

  const handleChatScroll = () => {
    if (!shared.messagePageActive.value || !isChatPositionReady.value || !shared.currentSession.value || !options.chatAreaRef.value?.isConnected) return;
    const ukey = shared.currentSession.value.ukey || shared.currentSession.value.id;
    if (ukey) {
      const area = options.chatAreaRef.value;
      shared.chatScrollMap.set(String(ukey), { top: area.scrollTop, atBottom: area.scrollHeight - area.clientHeight - area.scrollTop <= 32 });
    }
    if (options.chatAreaRef.value.scrollTop <= 72) void loadMoreHistory();
  };

  const scrollToBottom = async () => {
    await nextTick();
    if (!shared.messagePageActive.value) return;
    const sessionKey = getSessionKey(shared.currentSession.value);
    if (sessionKey) shared.chatScrollMap.set(sessionKey, { top: 0, atBottom: true });
    if (options.chatAreaRef.value) {
      options.chatAreaRef.value.scrollTop = options.chatAreaRef.value.scrollHeight;
      requestAnimationFrame(() => {
        if (shared.messagePageActive.value && getSessionKey(shared.currentSession.value) === sessionKey && options.chatAreaRef.value?.isConnected) {
          options.chatAreaRef.value.scrollTop = options.chatAreaRef.value.scrollHeight;
          isChatPositionReady.value = true;
        }
      });
    } else {
      isChatPositionReady.value = true;
    }
  };

  const restoreScrollPositionOrBottom = async (ukey?: string) => {
    const saved = ukey ? shared.chatScrollMap.get(ukey) : undefined;
    if (!saved || saved.atBottom) return scrollToBottom();
    await nextTick();
    const restore = () => {
      if (!shared.messagePageActive.value || getSessionKey(shared.currentSession.value) !== ukey || !options.chatAreaRef.value?.isConnected) return;
      options.chatAreaRef.value.scrollTop = saved.top;
      isChatPositionReady.value = true;
    };
    restore();
    requestAnimationFrame(restore);
  };

  async function loadMoreHistory() {
    const session = shared.currentSession.value;
    const chatArea = options.chatAreaRef.value;
    if (!session || session.isNewConversation || !chatArea || loadingHistory.value || loadingMoreHistory.value || !hasMoreHistory.value || !chatHistory.value.length) return;

    const sessionKey = String(session.ukey || session.id || '').trim();
    if (!sessionKey) return;
    const pagination = getChatHistoryPagination(sessionKey);
    if (!pagination.hasMore || !pagination.firstItem) {
      pagination.hasMore = false;
      hasMoreHistory.value = false;
      return;
    }

    const requestSequence = shared.historyRequestSequence.value;
    const previousScrollTop = chatArea.scrollTop;
    const previousScrollHeight = chatArea.scrollHeight;
    loadingMoreHistory.value = true;
    historyLoadMoreError.value = '';

    try {
      const res = await withTimeout(
        CoolapkTauriAPI.listChatHistory(sessionKey, pagination.nextPage, pagination.firstItem, pagination.lastItem),
        15_000,
        '更早聊天记录请求超时，请重试',
      );
      if (requestSequence !== shared.historyRequestSequence.value || shared.currentSession.value !== session) return;
      if (!res?.data || !Array.isArray(res.data)) throw new Error('聊天记录返回格式不正确');

      const incoming = sortChatHistory(filterDeletedChatMessages(sessionKey, res.data));
      const existingKeys = new Set(chatHistory.value.map(getChatHistoryItemKey).filter(Boolean));
      const olderMessages = incoming.filter((item) => {
        const key = getChatHistoryItemKey(item);
        return !key || !existingKeys.has(key);
      });
      if (!olderMessages.length) {
        pagination.hasMore = false;
        hasMoreHistory.value = false;
      } else {
        chatHistory.value = mergeChatHistory(chatHistory.value, olderMessages, true);
        pagination.nextPage += 1;
        pagination.firstItem = getOldestChatHistoryCursor(chatHistory.value);
        pagination.hasMore = true;
        hasMoreHistory.value = true;
        setChatHistoryCache(sessionKey, [...chatHistory.value]);
      }

      await nextTick();
      if (requestSequence === shared.historyRequestSequence.value && shared.currentSession.value === session && options.chatAreaRef.value) {
        options.chatAreaRef.value.scrollTop = previousScrollTop + (options.chatAreaRef.value.scrollHeight - previousScrollHeight);
      }
    } catch (err) {
      if (requestSequence !== shared.historyRequestSequence.value || shared.currentSession.value !== session) return;
      console.error('加载更早聊天记录失败', err);
      historyLoadMoreError.value = err instanceof Error ? err.message : String(err);
    } finally {
      if (requestSequence === shared.historyRequestSequence.value && shared.currentSession.value === session) loadingMoreHistory.value = false;
    }
  }

  function retryLoadMoreHistory() {
    historyLoadMoreError.value = '';
    void loadMoreHistory();
  }

  /** 静默合并新消息，保留历史分页、输入草稿和用户正在阅读的位置。 */
  async function refreshCurrentChatHistory() {
    const session = shared.currentSession.value;
    const sessionKey = getSessionKey(session);
    const requestSequence = shared.historyRequestSequence.value;
    if (!shared.messagePageActive.value || !authStore.isLoggedIn || !sessionKey || session.isNewConversation || loadingHistory.value || refreshingHistoryRequests.has(requestSequence)) return;
    const isCurrentRequest = () => shared.messagePageActive.value && authStore.isLoggedIn && requestSequence === shared.historyRequestSequence.value && getSessionKey(shared.currentSession.value) === sessionKey;
    refreshingHistoryRequests.add(requestSequence);
    try {
      const res = await withTimeout(CoolapkTauriAPI.listChatHistory(sessionKey, 1, '', getNewestChatHistoryCursor(chatHistory.value)), 15_000, '同步聊天记录超时');
      if (!isCurrentRequest()) return;
      if (!Array.isArray(res?.data)) throw new Error('聊天记录返回格式不正确');
      const area = options.chatAreaRef.value;
      const atBottom = !area || area.scrollHeight - area.clientHeight - area.scrollTop <= 32;
      const previousTop = area?.scrollTop || 0;
      // 基于响应到达时的记录合并，避免覆盖同步期间发出的消息或加载的历史。
      const list = sortChatHistory(mergeChatHistory(chatHistory.value, filterDeletedChatMessages(sessionKey, res.data)));
      chatHistory.value = list;
      setChatHistoryCache(sessionKey, list);
      historyError.value = '';
      const pagination = getChatHistoryPagination(sessionKey);
      if (!pagination.firstItem && list.length) {
        pagination.firstItem = getOldestChatHistoryCursor(list);
        pagination.hasMore = true;
        hasMoreHistory.value = true;
      }
      await nextTick();
      if (!isCurrentRequest()) return;
      if (atBottom) await scrollToBottom();
      else if (options.chatAreaRef.value) options.chatAreaRef.value.scrollTop = previousTop;

      // 收到并展示记录后再清理新角标；同步失败时保留未读提示。
      const uid = options.currentUserUid.value;
      const hasUnread = isSessionUnread(session, uid) || shared.sessions.value.some((item) => isSameSession(item, session, uid) && isSessionUnread(item, uid));
      if (hasUnread) {
        const countVersion = notificationStore.notificationStateVersion;
        const readResult = await withTimeout(CoolapkTauriAPI.readMessage(sessionKey), 10_000, '标记已读请求超时');
        if (!isCurrentRequest()) return;
        if (countVersion === notificationStore.notificationStateVersion) {
          options.markSessionAndViewBadge(session);
          if (readResult?.data && typeof readResult.data === 'object') notificationStore.applyServerResponse(readResult);
          options.persistSessionsCache();
        }
      }
    } catch (err) {
      // 后台同步失败不遮挡已有聊天记录，下一轮通知或轮询会继续尝试。
      console.error('同步当前聊天记录失败', err);
    } finally {
      refreshingHistoryRequests.delete(requestSequence);
    }
  }

  /**
   * 聊天记录成功加载并渲染后再置为已读。
   * 加载失败/超时不能清角标，否则用户没看到的新消息会永久失去未读提示。
   */
  async function markConversationRead(session: any, requestSequence: number) {
    const sessionKey = String(session?.ukey || session?.id || '');
    if (!sessionKey || requestSequence !== shared.historyRequestSequence.value) return;
    const countVersion = notificationStore.notificationStateVersion;
    try {
      const readResult = await withTimeout(CoolapkTauriAPI.readMessage(sessionKey), 10_000, '标记已读请求超时');
      if (requestSequence !== shared.historyRequestSequence.value || countVersion !== notificationStore.notificationStateVersion) return;
      // 与 refreshCurrentChatHistory 同一口径：整会话未读可能 >1，固定 -1 会把角标留在 2、3 上。
      options.markSessionAndViewBadge(session);
      if (readResult?.data && typeof readResult.data === 'object') notificationStore.applyServerResponse(readResult);
      options.persistSessionsCache();
    } catch (err) {
      // 置读失败不影响阅读，下一轮同步或轮询会继续尝试。
      console.error('标记会话已读失败', err);
    }
  }

  const selectSession = async (session: any, focusMessageKey = '') => {
    // 先把上一个会话的延迟草稿落盘，再切换会话，避免草稿写到新会话上。
    await options.flushPendingDraftSave();
    options.clearPendingImages();
    const requestSequence = ++shared.historyRequestSequence.value;
    shared.currentSession.value = session;
    shared.mobileChatActive.value = true;
    isChatPositionReady.value = false;
    loadingMoreHistory.value = false;
    historyLoadMoreError.value = '';
    hasMoreHistory.value = false;
    // 进入会话立刻显示聊天区域（体验不变），但置读推迟到聊天记录成功加载之后。
    await options.restoreDraft(session);
    historyError.value = '';
    const partnerUid = getSessionPartnerUid(session, options.currentUserUid.value);
    if (partnerUid && getRouteTargetUid() !== String(partnerUid)) {
      options.router.replace({ path: '/messages', query: { uid: String(partnerUid) } });
    }

    if (session.isNewConversation) {
      loadingHistory.value = false;
      chatHistory.value = [];
      historyError.value = '';
      shared.chatHistoryPagination.delete(String(session.ukey || session.id || ''));
      isChatPositionReady.value = true;
      return;
    }

    const ukey = session.ukey || session.id;
    if (!ukey) {
      loadingHistory.value = false;
      chatHistory.value = [];
      historyError.value = '该会话缺少聊天标识，请刷新会话列表后重试';
      hasMoreHistory.value = false;
      isChatPositionReady.value = true;
      return;
    }
    const sessionKey = String(ukey);

    // 1. 如果缓存中已存在历史记录，直接使用，实现 0 延迟秒切无转圈
    const cachedHistory = shared.chatHistoryCache.get(sessionKey) || [];
    const hasCachedHistory = cachedHistory.length > 0;
    if (shared.chatHistoryCache.has(sessionKey)) {
      chatHistory.value = cachedHistory;
      const cachedPagination = getChatHistoryPagination(sessionKey);
      hasMoreHistory.value = cachedPagination.hasMore;
      loadingHistory.value = false;
      if (focusMessageKey) await options.goToChatMessage(focusMessageKey);
      else await scrollToBottom();
      isChatPositionReady.value = true;
    } else {
      shared.chatHistoryPagination.set(sessionKey, createChatHistoryPagination());
      hasMoreHistory.value = true;
      loadingHistory.value = true;
      chatHistory.value = [];
    }

    // 2. 静默发送 API 请求抓取最新记录并同步更新缓存
    let historyLoaded = false;
    try {
      const refreshLastItem = hasCachedHistory ? getNewestChatHistoryCursor(cachedHistory) : '';
      const res = await withTimeout(
        CoolapkTauriAPI.listChatHistory(sessionKey, 1, '', refreshLastItem),
        15_000,
        '聊天记录请求超时，请重试',
      );
      if (requestSequence !== shared.historyRequestSequence.value) return;
      if (res?.data && Array.isArray(res.data)) {
        const incoming = sortChatHistory(filterDeletedChatMessages(sessionKey, res.data));
        const existingHistory = hasCachedHistory ? chatHistory.value : [];
        const list = hasCachedHistory ? sortChatHistory(mergeChatHistory(existingHistory, incoming)) : incoming;
        chatHistory.value = list;
        setChatHistoryCache(sessionKey, list);
        const cachedPagination = hasCachedHistory ? shared.chatHistoryPagination.get(sessionKey) : null;
        const pagination = cachedPagination
          ? { ...cachedPagination, firstItem: getOldestChatHistoryCursor(list), lastItem: '' }
          : createChatHistoryPagination(list);
        shared.chatHistoryPagination.set(sessionKey, pagination);
        hasMoreHistory.value = pagination.hasMore;
        historyLoadMoreError.value = '';
        historyLoaded = true;
      } else {
        throw new Error('聊天记录返回格式不正确');
      }
    } catch (err) {
      if (requestSequence !== shared.historyRequestSequence.value) return;
      console.error('加载聊天记录失败', err);
      historyError.value = err instanceof Error ? err.message : String(err);
    } finally {
      if (requestSequence === shared.historyRequestSequence.value) {
        loadingHistory.value = false;
        if (!focusMessageKey) await scrollToBottom();
        else if (!hasCachedHistory) await options.goToChatMessage(focusMessageKey);
        isChatPositionReady.value = true;
        // 记录渲染完成后再置读；加载失败的会话保留未读角标，等待重试。
        if (historyLoaded) await markConversationRead(session, requestSequence);
      }
    }
  };

  async function openTargetConversation(uid: string) {
    const targetUid = String(uid || '').trim();
    if (!targetUid) return;

    const found = shared.sessions.value.find((session) => String(getSessionPartnerUid(session, options.currentUserUid.value)) === targetUid);
    if (found) {
      await selectSession(found);
      return;
    }

    // 优先使用路由传入的昵称，避免新会话名称先显示为默认占位符。
    const queryUsername = (options.route.query.username as string) || '';
    const queryAvatar = (options.route.query.avatar as string) || '';
    const defaultUsername = queryUsername || `酷友_${targetUid.slice(-4)}`;

    const tempSession = {
      id: `new-${targetUid}`,
      messageUid: targetUid,
      messageUsername: defaultUsername,
      messageUserAvatar: queryAvatar,
      lastMessage: '开始对话...',
      dateline: Math.floor(Date.now() / 1000),
      isNewConversation: true,
    };
    shared.sessions.value = [tempSession, ...shared.sessions.value.filter((session) => session.id !== tempSession.id)];
    await selectSession(tempSession);

    // 后台补充用户资料（如真实头像与最新昵称），平滑更新
    try {
      const userProf = await withTimeout(
        CoolapkTauriAPI.getPublicUserProfile(targetUid),
        15_000,
        '用户资料请求超时',
      );
      const userData = userProf?.data || {};
      if (userData.username) tempSession.messageUsername = userData.username;
      if (userData.userAvatar) tempSession.messageUserAvatar = userData.userAvatar;
    } catch {
      // 资料接口失败不影响打开空白会话，仍然可以直接发送私信。
    }
  }

  function showMobileSessionList() {
    shared.mobileChatActive.value = false;
  }

  const retryCurrentSession = () => {
    if (shared.currentSession.value) void selectSession(shared.currentSession.value);
  };

  function removeFollowTipFromSession(sessionKey: string) {
    if (!sessionKey) return;
    const cachedHistory = shared.chatHistoryCache.get(sessionKey);
    if (cachedHistory) setChatHistoryCache(sessionKey, cachedHistory.filter((item) => !isFollowTipEntity(item)));
    if (getSessionKey(shared.currentSession.value) === sessionKey) {
      chatHistory.value = chatHistory.value.filter((item) => !isFollowTipEntity(item));
      setChatHistoryCache(sessionKey, [...chatHistory.value]);
    }
  }

  const handleFollowPartner = async () => {
    if (!shared.currentSession.value || followingPartner.value || confirmingFollow.value || !followTipEntity.value) return;
    // 私信接口返回的 messageUid 可能是数字，Tauri 关注命令统一接收字符串 UID。
    const partnerUid = String(getSessionPartnerUid(shared.currentSession.value, options.currentUserUid.value) || '').trim();
    if (!partnerUid) return;
    const session = shared.currentSession.value;
    const sessionKey = getSessionKey(session);

    confirmingFollow.value = true;
    let confirmed = false;
    try {
      confirmed = await requestConfirmation({
        title: '关注用户',
        message: `是否关注用户『${getUsername(session)}』？关注对方即可让TA与你无限制聊天`,
        confirmText: '确认关注',
      });
    } finally {
      confirmingFollow.value = false;
    }
    if (!confirmed || shared.currentSession.value !== session || !followTipEntity.value) return;

    followingPartner.value = true;
    try {
      // 关注关系统一走 userRelations store：并发去重、乐观更新与失败回滚提示都由 store 负责。
      // 该提示只在未关注时出现，点击语义恒为「关注」，因此当前状态按 false 传入 toggle。
      const followed = await userRelations.toggle(partnerUid, false);
      if (!followed) return;
      // APK 关注成功后只移除当前会话的顶部提示，不改写历史消息，也不查询用户资料。
      removeFollowTipFromSession(sessionKey);
      showToast('关注成功', 'success');
    } finally {
      followingPartner.value = false;
    }
  };

  const sendImageFile = async (file?: File, existingUrl?: string, pendingItem?: PendingImageItem): Promise<boolean> => {
    if (!shared.currentSession.value) {
      alert('请先选择一个会话再发送图片');
      return false;
    }
    const targetUid = getSessionPartnerUid(shared.currentSession.value, options.currentUserUid.value);
    if (!targetUid) {
      alert('未识别到对方的合法酷安账号 UID');
      return false;
    }
    // owner 快照：上传/发送是两次 await，期间用户可能切换会话；与文本路径一致，
    // 不校验的话乐观气泡、摘要与会话置顶会写到切换后的新会话上。
    const ownerUid = String(options.currentUserUid.value);
    const ownerSession = shared.currentSession.value;
    const cacheKey = String(ownerSession.ukey || ownerSession.id || '');
    const isOwnerSession = () => (
      shared.currentSession.value === ownerSession
      && String(options.currentUserUid.value) === ownerUid
      && getConversationKey(shared.currentSession.value) === getConversationKey(ownerSession)
    );

    sendingImage.value = true;
    // picPath 提到 try 外：发送失败但已上传时，catch 里把地址回写待发送项以便重试复用。
    let picPath = existingUrl || '';
    try {
      if (!picPath) {
        if (!file) throw new Error('图片尚未准备好');
        // 本地图片才上传，收藏表情直接使用已有 URL。
        const bytes = new Uint8Array(await file.arrayBuffer());
        const contentType = file.type || 'image/jpeg';
        const ext = contentType.split('/')[1] || 'jpg';
        const fileName = file.name || `image_${Date.now()}.${ext}`;
        const res = await CoolapkTauriAPI.uploadImage(bytes, fileName, contentType, 'message', String(targetUid));
        const uploaded: any = res?.data || res;
        picPath = typeof uploaded === 'string' ? uploaded : (uploaded?.url || uploaded?.data || uploaded?.pic || '');

        // 新上传的私信图片使用 /message/ 相对路径，收藏 URL 保持原样。
        if (picPath && !picPath.startsWith('/')) {
          const idx = String(picPath).indexOf('/message/');
          picPath = idx >= 0 ? String(picPath).slice(idx) : String(picPath);
        }
      }
      if (!picPath) {
        throw new Error('图片上传成功但未获取到图片地址');
      }
      // 上传期间已切换会话：尚未发送，中断并把图片退回待发送状态（catch 里回写已上传地址）。
      if (!isOwnerSession()) {
        throw new Error('会话已切换，图片已退回待发送列表，请在目标会话重新发送');
      }

      // 发送图片私信（返回的真实消息带服务端 id，图片显示依赖真实 id）
      const sendRes = await CoolapkTauriAPI.sendPrivateImage(String(targetUid), picPath);
      const realMsg = sendRes?.data && Array.isArray(sendRes.data) ? sendRes.data[0] : null;

      const nowTimestamp = Math.floor(Date.now() / 1000);
      // 与酷安 API 字段一致：uid=接收者，fromuid=发送者
      const newMsg = {
        ...(realMsg && getChatHistoryItemId(realMsg) ? realMsg : { id: Date.now(), __localPending: true }),
        uid: targetUid,
        fromuid: ownerUid,
        message_pic: picPath,
        dateline: realMsg?.dateline || nowTimestamp,
      };

      if (isOwnerSession()) {
        // 乐观更新当前会话 UI；与文本路径一致先排序再合并，避免本地时钟偏差导致乱序。
        chatHistory.value = sortChatHistory(mergeChatHistory(chatHistory.value, [newMsg]));
      } else {
        // 发送期间切换了会话：消息已发出，不能写新会话视图，只更新原会话的缓存。
        const cached = cacheKey ? shared.chatHistoryCache.get(cacheKey) : null;
        if (cached) setChatHistoryCache(cacheKey, sortChatHistory(mergeChatHistory(cached, [newMsg])));
      }

      // 同步写入缓存
      if (cacheKey && isOwnerSession()) {
        setChatHistoryCache(cacheKey, [...chatHistory.value]);
      }

      // 更新左侧列表摘要与时间（始终写原会话快照，避免写错切换后的会话）。
      // 发送不是阅读：不动会话未读态与全局私信角标，服务端未置读的未读数
      // 交由下一次快照 reconcile，避免角标被永久压低。
      ownerSession.message = '[图片]';
      ownerSession.lastMessage = '[图片]';
      ownerSession.summary = '[图片]';
      ownerSession.last_message = '[图片]';
      ownerSession.dateline = nowTimestamp;
      ownerSession.lastupdate = nowTimestamp;

      // 将原会话置顶
      const idx = shared.sessions.value.findIndex(s => s === ownerSession || (s.ukey && s.ukey === ownerSession.ukey) || s.id === ownerSession.id);
      if (idx > 0) {
        const [s] = shared.sessions.value.splice(idx, 1);
        shared.sessions.value.unshift(s);
      }

      if (cacheKey) {
        shared.chatScrollMap.delete(cacheKey);
      }
      if (isOwnerSession()) scrollToBottom();
      return true;
    } catch (err: any) {
      // 发送失败但图片已上传：把已上传地址回写待发送项，重试时直接复用，不必重新上传。
      if (picPath && !existingUrl) {
        if (pendingItem) {
          if (!pendingItem.url) pendingItem.url = picPath;
        } else if (file) {
          options.pendingImages.value.push({
            id: `requeued_${Date.now()}`,
            file,
            url: picPath,
            previewUrl: URL.createObjectURL(file),
          });
        }
      }
      console.error('发送图片失败', err);
      const errMsg = typeof err === 'string'
        ? err
        : (err?.message || JSON.stringify(err) || '图片发送失败，请确认网络与账号权限状态');
      showToast(errMsg, 'error');
      return false;
    } finally {
      sendingImage.value = false;
    }
  };

  const openMessageImage = (msg: any, event?: MouseEvent) => {
    const url = getPicUrl(msg);
    if (!url) return;
    const sourceEl = event?.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    captureImageViewerAnchor(sourceEl, url);
    appStore.openImageViewer([url], 0);
  };

  const sendTextMessage = async (text: string): Promise<boolean> => {
    if (!shared.currentSession.value) return false;
    // 发送期间用户可能切到另一个会话：先快照 owner 会话与账号，写回前逐一校验，
    // 保证乐观气泡、摘要/置顶、草稿清除都只作用于发起发送的原会话。
    const ownerSession = shared.currentSession.value;
    const ownerUid = String(options.currentUserUid.value);
    const targetUid = getSessionPartnerUid(ownerSession, ownerUid);
    if (!targetUid) {
      throw new Error('未识别到对方的合法酷安账号 UID');
    }
    const cacheKey = String(ownerSession.ukey || ownerSession.id || '');
    const isOwnerSession = () => (
      shared.currentSession.value === ownerSession
      && String(options.currentUserUid.value) === ownerUid
      && getConversationKey(shared.currentSession.value) === getConversationKey(ownerSession)
    );

    // 调用后台原生 API 发送
    const sendRes = await CoolapkTauriAPI.sendPrivateMessage(String(targetUid), text);
    const realMsg = Array.isArray(sendRes?.data) ? sendRes.data[0] : null;

    // 乐观更新 UI（与酷安 API 字段一致：uid=接收者，fromuid=发送者）
    const nowTimestamp = Math.floor(Date.now() / 1000);
    const newMsg = {
      ...(realMsg && getChatHistoryItemId(realMsg) ? realMsg : { id: Date.now(), __localPending: true }),
      uid: targetUid,
      fromuid: ownerUid,
      message: text,
      dateline: realMsg?.dateline || nowTimestamp,
    };

    if (isOwnerSession()) {
      chatHistory.value = mergeChatHistory(chatHistory.value, [newMsg]);
      // 同步写入缓存
      if (cacheKey) setChatHistoryCache(cacheKey, [...chatHistory.value]);
    } else {
      // 发送期间已切换会话：消息已发出，不能写新会话视图，只更新原会话的缓存。
      const cached = cacheKey ? shared.chatHistoryCache.get(cacheKey) : null;
      if (cached) setChatHistoryCache(cacheKey, sortChatHistory(mergeChatHistory(cached, [newMsg])));
    }

    // 更新左侧列表的摘要和时间（始终写原会话快照，避免写错切换后的会话）。
    // 发送不是阅读：不动会话未读态与全局私信角标，服务端未置读的未读数
    // 交由下一次快照 reconcile，避免角标被永久压低。
    ownerSession.message = text;
    ownerSession.lastMessage = text;
    ownerSession.summary = text;
    ownerSession.last_message = text;
    ownerSession.dateline = nowTimestamp;
    ownerSession.lastupdate = nowTimestamp;

    // 将原会话置顶
    const idx = shared.sessions.value.findIndex(s => s === ownerSession || (s.ukey && s.ukey === ownerSession.ukey) || s.id === ownerSession.id);
    if (idx > 0) {
      const [s] = shared.sessions.value.splice(idx, 1);
      shared.sessions.value.unshift(s);
    }

    if (cacheKey) {
      shared.chatScrollMap.delete(cacheKey);
    }
    // 消息已发出，原会话的草稿必须清除（即使当前视图已是别的会话）。
    await clearMessageDraft(ownerUid, getConversationKey(ownerSession));
    if (isOwnerSession()) {
      options.inputText.value = '';
      if (options.editorRef.value) options.editorRef.value.innerHTML = '';
      options.draftSaved.value = false;
      options.draftSaving.value = false;
      scrollToBottom();
    }
    return true;
  };

  const sendMessage = async () => {
    if (sending.value || sendingImage.value) return;
    await options.extractStrayImagesFromEditor();
    const text = options.inputText.value.trim();
    if (!text && options.pendingImages.value.length === 0) return;
    if (!shared.currentSession.value) return;

    sending.value = true;
    try {
      const owner = `${options.currentUserUid.value}:${getConversationKey()}`;
      // 1. 发送待发送列表中的所有图片
      while (options.pendingImages.value.length > 0) {
        const item = options.pendingImages.value[0];
        // 传入待发送项：发送失败但已上传时，可直接把 picPath 回写到该项供重试复用。
        const success = await sendImageFile(item.file, item.url, item);
        if (success) {
          options.removePendingImage(0, true);
        } else {
          return;
        }
      }

      // 2. 发送文本消息
      if (text) {
        if (`${options.currentUserUid.value}:${getConversationKey()}` !== owner) throw new Error('会话或账号已切换，请在目标会话重试');
        await sendTextMessage(text);
      } else if (options.editorRef.value) {
        options.inputText.value = '';
        options.editorRef.value.innerHTML = '';
      }
    } catch (err: any) {
      console.error('发送消息失败', err);
      const errMsg = typeof err === 'string'
        ? err
        : (err?.message || JSON.stringify(err) || '消息发送失败，请确认网络与账号权限状态');
      showToast(errMsg, 'error');
    } finally {
      sending.value = false;
    }
  };

  function resetChatStateForAccountSwitch() {
    shared.chatHistoryCache.clear();
    shared.chatHistoryPagination.clear();
    shared.chatScrollMap.clear();
    // 递增序号后，isCurrentRequest() 对所有在途聊天记录响应返回 false，直接丢弃。
    shared.historyRequestSequence.value += 1;
    refreshingHistoryRequests.clear();
    options.clearPendingImages();
    sending.value = false;
    sendingImage.value = false;
    shared.currentSession.value = null;
    shared.mobileChatActive.value = false;
    chatHistory.value = [];
    loadingHistory.value = false;
    historyError.value = '';
    loadingMoreHistory.value = false;
    historyLoadMoreError.value = '';
    hasMoreHistory.value = true;
    isChatPositionReady.value = false;
  }

  return {
    chatHistory,
    loadingHistory,
    historyError,
    loadingMoreHistory,
    historyLoadMoreError,
    hasMoreHistory,
    isChatPositionReady,
    sending,
    sendingImage,
    followingPartner,
    confirmingFollow,
    followTipEntity,
    renderableChatHistory,
    filterDeletedChatMessages,
    evictChatHistoryCacheEntry,
    setChatHistoryCache,
    getChatHistoryPagination,
    handleChatScroll,
    scrollToBottom,
    restoreScrollPositionOrBottom,
    loadMoreHistory,
    retryLoadMoreHistory,
    refreshCurrentChatHistory,
    selectSession,
    openTargetConversation,
    showMobileSessionList,
    retryCurrentSession,
    handleFollowPartner,
    sendImageFile,
    openMessageImage,
    sendTextMessage,
    sendMessage,
    resetChatStateForAccountSwitch,
  };
}
