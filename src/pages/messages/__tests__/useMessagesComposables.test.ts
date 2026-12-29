import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { computed, defineComponent, h, KeepAlive, nextTick, reactive, ref } from 'vue';

const mocks = vi.hoisted(() => ({
  listMessages: vi.fn(),
  listChatHistory: vi.fn(),
  sendPrivateMessage: vi.fn(),
  sendPrivateImage: vi.fn(),
  uploadImage: vi.fn(),
  readMessage: vi.fn(),
  readAllMessageChats: vi.fn(),
  deleteMessageChats: vi.fn(),
  deleteChatMessage: vi.fn(),
  deleteMessageChat: vi.fn(),
  setMessageChatTop: vi.fn(),
  getPublicUserProfile: vi.fn(),
  followUser: vi.fn(),
  unfollowUser: vi.fn(),
  openUrl: vi.fn(),
  showToast: vi.fn(),
  requestConfirmation: vi.fn(),
  draftStore: new Map<string, string>(),
  saveMessageDraft: vi.fn(),
  loadMessageDraft: vi.fn(),
  clearMessageDraft: vi.fn(),
  listMessageDraftKeys: vi.fn(),
}));

vi.mock('../../../api/coolapk', () => ({
  CoolapkTauriAPI: {
    listMessages: mocks.listMessages,
    listChatHistory: mocks.listChatHistory,
    sendPrivateMessage: mocks.sendPrivateMessage,
    sendPrivateImage: mocks.sendPrivateImage,
    uploadImage: mocks.uploadImage,
    readMessage: mocks.readMessage,
    readAllMessageChats: mocks.readAllMessageChats,
    deleteMessageChats: mocks.deleteMessageChats,
    deleteChatMessage: mocks.deleteChatMessage,
    deleteMessageChat: mocks.deleteMessageChat,
    setMessageChatTop: mocks.setMessageChatTop,
    getPublicUserProfile: mocks.getPublicUserProfile,
    followUser: mocks.followUser,
    unfollowUser: mocks.unfollowUser,
    openUrl: mocks.openUrl,
  },
}));

vi.mock('../../../utils/toast', () => ({
  showToast: mocks.showToast,
}));

vi.mock('../../../utils/confirm', () => ({
  requestConfirmation: mocks.requestConfirmation,
}));

vi.mock('../../../utils/messageDrafts', () => ({
  saveMessageDraft: mocks.saveMessageDraft,
  loadMessageDraft: mocks.loadMessageDraft,
  clearMessageDraft: mocks.clearMessageDraft,
  listMessageDraftKeys: mocks.listMessageDraftKeys,
}));

import MessagesPage from '../../MessagesPage.vue';
import {
  clearSessionUnreadState,
  formatMessageTime,
  formatSessionTime,
  getBatchSessionKey,
  getChatHistoryItemId,
  getChatHistoryItemKey,
  getConversationKeyForSession,
  getDateline,
  getDeletableChatMessageId,
  getLastMessage,
  getMessageText,
  getNewestChatHistoryCursor,
  getOldestChatHistoryCursor,
  getPicUrl,
  getPinKey,
  getPinSortTime,
  getSessionKey,
  getSessionPartnerAvatar,
  getSessionPartnerUid,
  getSessionUnreadCount,
  getSessionUnreadLabel,
  getSystemNoticeText,
  getUsername,
  isFollowTipEntity,
  isSameSession,
  isSelfMessage,
  isSessionPinned,
  isSessionUnread,
  isWarningNotice,
  mergeChatHistory,
  mergeSessionsByKey,
  normalizeSessionUnreadState,
  sortChatHistory,
  withTimeout,
} from '../messageFormatters';
import {
  DEFAULT_INPUT_HEIGHT,
  DEFAULT_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_INPUT_HEIGHT,
  MIN_SIDEBAR_WIDTH,
  useMessagesLayoutResize,
} from '../useMessagesLayoutResize';
import {
  getEditorText,
  useMessagesEditorAndDraft,
  type PendingImageItem,
} from '../useMessagesEditorAndDraft';
import { useMessagesSearchIndex } from '../useMessagesSearchIndex';
import { useMessagesChat, type MessagesSharedContext } from '../useMessagesChat';
import { useMessagesSessions } from '../useMessagesSessions';
import { useAuthStore } from '../../../stores/auth';
import { useAppStore } from '../../../stores/app';
import { useNotificationStore } from '../../../stores/notifications';
import { useSettingsStore } from '../../../stores/settings';
import { useUserRelationsStore } from '../../../stores/userRelations';

function captureFlag(options?: boolean | AddEventListenerOptions): boolean {
  if (typeof options === 'boolean') return options;
  return Boolean(options?.capture);
}

function createResourceTracker() {
  const activeListeners = new Map<string, { target: string; type: string }>();
  const origWinAdd = window.addEventListener.bind(window);
  const origWinRemove = window.removeEventListener.bind(window);
  const origDocAdd = document.addEventListener.bind(document);
  const origDocRemove = document.removeEventListener.bind(document);
  const ids = new WeakMap<EventListenerOrEventListenerObject, number>();
  let nextListenerId = 1;
  const getId = (fn: EventListenerOrEventListenerObject) => {
    let id = ids.get(fn);
    if (!id) {
      id = nextListenerId++;
      ids.set(fn, id);
    }
    return id;
  };

  const trackAdd = (
    target: string,
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions,
  ) => {
    if (!listener) return;
    activeListeners.set(`${target}:${type}:${getId(listener)}:${captureFlag(options)}`, { target, type });
  };
  const trackRemove = (
    target: string,
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions,
  ) => {
    if (!listener) return;
    activeListeners.delete(`${target}:${type}:${getId(listener)}:${captureFlag(options)}`);
  };

  const winAddSpy = vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
    trackAdd('window', type, listener, options);
    return origWinAdd(type, listener, options);
  });
  const winRemSpy = vi.spyOn(window, 'removeEventListener').mockImplementation((type, listener, options) => {
    trackRemove('window', type, listener, options);
    return origWinRemove(type, listener, options);
  });
  const docAddSpy = vi.spyOn(document, 'addEventListener').mockImplementation((type, listener, options) => {
    trackAdd('document', type, listener, options);
    return origDocAdd(type, listener, options);
  });
  const docRemSpy = vi.spyOn(document, 'removeEventListener').mockImplementation((type, listener, options) => {
    trackRemove('document', type, listener, options);
    return origDocRemove(type, listener, options);
  });

  // 追踪活跃 Blob URL（createObjectURL / revokeObjectURL 配对）
  const activeBlobs = new Set<string>();
  let blobSeq = 1;
  const origCreateObj = URL.createObjectURL;
  const origRevokeObj = URL.revokeObjectURL;
  URL.createObjectURL = vi.fn(() => {
    const url = `blob:http://localhost/test-${blobSeq++}`;
    activeBlobs.add(url);
    return url;
  });
  URL.revokeObjectURL = vi.fn((url: string) => {
    activeBlobs.delete(url);
  });

  return {
    getActiveListeners: () => [...activeListeners.values()],
    getActiveBlobs: () => [...activeBlobs],
    restore() {
      winAddSpy.mockRestore();
      winRemSpy.mockRestore();
      docAddSpy.mockRestore();
      docRemSpy.mockRestore();
      URL.createObjectURL = origCreateObj;
      URL.revokeObjectURL = origRevokeObj;
    },
  };
}

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/messages', component: { template: '<div />' } },
      { path: '/user/:uid', component: { template: '<div />' } },
      { path: '/settings/diagnostics', component: { template: '<div />' } },
    ],
  });
}

function makeShared(): MessagesSharedContext {
  return {
    sessions: ref<any[]>([]),
    currentSession: ref<any>(null),
    mobileChatActive: ref(false),
    chatHistoryCache: new Map(),
    chatHistoryPagination: new Map(),
    chatScrollMap: new Map(),
    removedChatMessages: new Map(),
    historyRequestSequence: { value: 0 },
    messagePageActive: { value: true },
  };
}

function makeSession(index: number, overrides: Record<string, unknown> = {}) {
  const partnerUid = 20000 + index;
  return {
    ukey: `10001_${partnerUid}`,
    id: `10001_${partnerUid}`,
    uid: 10001,
    fromuid: partnerUid,
    entityId: partnerUid,
    messageUid: partnerUid,
    messageUsername: `酷友_${index}`,
    username: `酷友_${index}`,
    message: `你好_${index}`,
    dateline: 1700000000 + index * 10,
    isNewConversation: false,
    ...overrides,
  };
}

function createFakeRoute(initialQuery: Record<string, string> = {}) {
  return reactive({
    path: '/messages',
    query: reactive({ ...initialQuery }) as Record<string, string>,
  }) as any;
}

function createFakeRouter(routeObj?: { query: Record<string, string> }) {
  return {
    push: vi.fn().mockResolvedValue(undefined),
    replace: vi.fn().mockImplementation(async (loc: { query?: Record<string, string> }) => {
      if (routeObj && loc?.query) {
        for (const k of Object.keys(routeObj.query)) delete routeObj.query[k];
        Object.assign(routeObj.query, loc.query);
      }
    }),
  } as any;
}

function setupDefaultMocks() {
  mocks.draftStore.clear();
  mocks.saveMessageDraft.mockImplementation(async (uid: string, key: string, text: string) => {
    const full = `${uid || 'guest'}:${key}`;
    if (text.trim()) mocks.draftStore.set(full, text);
    else mocks.draftStore.delete(full);
  });
  mocks.loadMessageDraft.mockImplementation(async (uid: string, key: string) => {
    return mocks.draftStore.get(`${uid || 'guest'}:${key}`) || '';
  });
  mocks.clearMessageDraft.mockImplementation(async (uid: string, key: string) => {
    mocks.draftStore.delete(`${uid || 'guest'}:${key}`);
  });
  mocks.listMessageDraftKeys.mockImplementation(async (uid: string) => {
    const prefix = `${uid || 'guest'}:`;
    return new Set(
      [...mocks.draftStore.keys()]
        .filter((k) => k.startsWith(prefix))
        .map((k) => k.slice(prefix.length)),
    );
  });
  mocks.listMessages.mockResolvedValue({ data: [] });
  mocks.listChatHistory.mockResolvedValue({ data: [] });
  mocks.sendPrivateMessage.mockResolvedValue({ data: [{ id: 1000, message: 'ok' }] });
  mocks.sendPrivateImage.mockResolvedValue({ data: [{ id: 1001, message_pic: '/message/a.jpg' }] });
  mocks.uploadImage.mockResolvedValue({ data: 'https://image.coolapk.com/message/2026/a.jpg' });
  mocks.readMessage.mockResolvedValue({ code: 200 });
  mocks.readAllMessageChats.mockResolvedValue({ code: 200 });
  mocks.deleteMessageChats.mockResolvedValue({ data: [] });
  mocks.deleteChatMessage.mockResolvedValue({ code: 200 });
  mocks.deleteMessageChat.mockResolvedValue({ code: 200 });
  mocks.setMessageChatTop.mockResolvedValue({ code: 200 });
  mocks.getPublicUserProfile.mockResolvedValue({ data: { username: '真实昵称', userAvatar: 'https://a/b.png' } });
  mocks.requestConfirmation.mockResolvedValue(true);
}

beforeEach(() => {
  vi.clearAllMocks();
  setActivePinia(createPinia());
  localStorage.clear();
  sessionStorage.clear();
  setupDefaultMocks();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
});

describe('messageFormatters 纯函数边界测试', () => {
  it('置顶标识、排序时间与对方 UID 提取兼容各类字段', () => {
    expect(getPinKey({ ukey: '1_2', isNewConversation: true })).toBe('');
    expect(getPinKey({ ukey: ' 1_2 ' })).toBe('1_2');
    expect(isSessionPinned({ ukey: '1_2', is_top: 1 })).toBe(true);
    expect(isSessionPinned({ ukey: '1_2', isTop: '1' })).toBe(true);
    expect(isSessionPinned({ ukey: '1_2', is_top: 1, isNewConversation: true })).toBe(false);
    expect(getPinSortTime({ dateline: 1700000000 })).toBe(1700000000000);
    expect(getPinSortTime({ dateline: 1700000000000 })).toBe(1700000000000);
    expect(getDateline({ lastupdate: 99 })).toBe(99);

    // 缺少 messageUid 时排除当前账号，正确提取对方 UID
    expect(getSessionPartnerUid({ messageUid: 20002, fromuid: 10001, uid: 10001 }, '10001')).toBe(20002);
    expect(getSessionPartnerUid({ fromuid: '10001', uid: '20002' }, '10001')).toBe('20002');
    expect(getSessionPartnerUid({ fromuid: '20002', uid: '10001' }, '10001')).toBe('20002');
    expect(getSessionPartnerUid({ fromuid: '20002', to_uid: '10001' }, '10001')).toBe('20002');
    expect(getSessionPartnerUid(null, '10001')).toBe('');
  });

  it('会话标识、批量删除键、可删除消息 ID 与未读归一', () => {
    expect(getSessionKey({ ukey: ' 1_2 ' })).toBe('1_2');
    expect(getConversationKeyForSession({ messageUid: 20002 }, '10001')).toBe('20002');
    expect(getBatchSessionKey({ ukey: '1_2', isNewConversation: true })).toBe('');
    expect(getBatchSessionKey({ entityId: '888', ukey: '1_2' })).toBe('888');
    expect(getDeletableChatMessageId({ id: '123' })).toBe('123');
    expect(getDeletableChatMessageId({ id: '123', __localPending: true })).toBe('');
    expect(getDeletableChatMessageId({ id: '0' })).toBe('');
    expect(getDeletableChatMessageId({ id: 'abc' })).toBe('');

    const selfUnread = { ukey: '1_2', fromuid: '10001', unreadNum: 5, isnew: 1 };
    const normalized = normalizeSessionUnreadState(selfUnread, '10001');
    expect(normalized).not.toBe(selfUnread);
    expect(normalized.unreadNum).toBe(0);
    expect(normalized.isnew).toBe(0);
    expect(selfUnread.unreadNum).toBe(5);

    const partnerUnread = { ukey: '1_2', fromuid: '20002', unreadNum: 120, isnew: 1 };
    expect(getSessionUnreadCount(partnerUnread, '10001')).toBe(120);
    expect(getSessionUnreadLabel(partnerUnread, '10001')).toBe('99+');
    expect(isSessionUnread(partnerUnread, '10001')).toBe(true);
    clearSessionUnreadState(partnerUnread);
    expect(isSessionUnread(partnerUnread, '10001')).toBe(false);
  });

  it('同会话判定、文本/图片提取、警告提示与时间格式化', () => {
    expect(isSameSession({ ukey: 'a', messageUid: 2 }, { ukey: 'b', messageUid: 2 }, '1')).toBe(true);
    expect(isSameSession({ ukey: 'a', messageUid: 2 }, { ukey: 'b', messageUid: 3 }, '1')).toBe(false);
    expect(getUsername(null)).toBe('未知酷友');
    expect(getSessionPartnerAvatar({ messageUserInfo: { userAvatar: 'https://a/1.png' } })).toBe('https://a/1.png');
    expect(getLastMessage({ message: '<b>你好</b> 世界' })).toBe('你好 世界');
    expect(getMessageText({ content: '备选文本' })).toBe('备选文本');
    expect(getPicUrl({ id: '55', message_pic: '/message/x.jpg' })).toBe('https://api.coolapk.com/v6/message/showImage?id=55&type=n');
    expect(getPicUrl({ pic: '/upload/x.jpg' })).toBe('https://image.coolapk.com/upload/x.jpg');
    expect(getPicUrl({ image: 'https://cdn.example/x.jpg' })).toBe('https://cdn.example/x.jpg');
    expect(getSystemNoticeText({ title: '防骗提醒' })).toBe('防骗提醒');
    expect(isWarningNotice({ title: '注意防范陌生人交易风险' })).toBe(true);
    expect(isWarningNotice({ title: '普通通知' })).toBe(false);
    expect(isFollowTipEntity({ entityType: 'messageExtra', entityTemplate: 'float' })).toBe(true);
    expect(isFollowTipEntity({ entityType: 'messageExtra', entityTemplate: 'time' })).toBe(false);
    expect(isSelfMessage({ fromuid: 10001 }, '10001')).toBe(true);
    expect(isSelfMessage({ fromuid: 20002 }, '10001')).toBe(false);

    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 6, 15, 16, 30, 0));
    const todayTs = Math.floor(new Date(2026, 6, 15, 9, 5, 0).getTime() / 1000);
    const yesterdayTs = Math.floor(new Date(2026, 6, 14, 21, 8, 0).getTime() / 1000);
    const sameYearTs = Math.floor(new Date(2026, 1, 3, 7, 4, 0).getTime() / 1000);
    const prevYearTs = Math.floor(new Date(2024, 11, 25, 18, 9, 0).getTime() / 1000);

    expect(formatSessionTime(todayTs)).toBe('09:05');
    expect(formatSessionTime(yesterdayTs)).toBe('昨天');
    expect(formatSessionTime(sameYearTs)).toBe('02-03');
    expect(formatSessionTime(prevYearTs)).toBe('2024-12-25');
    expect(formatSessionTime(0)).toBe('');
    expect(formatSessionTime('invalid-date')).toBe('');

    expect(formatMessageTime(todayTs)).toBe('09:05');
    expect(formatMessageTime(yesterdayTs)).toBe('昨天 21:08');
    expect(formatMessageTime(sameYearTs)).toBe('02-03 07:04');
    expect(formatMessageTime(prevYearTs)).toBe('2024-12-25 18:09');
  });

  it('历史记录合并：本地临时气泡 1 对 1 替换、去重、游标跳过浮层与超时清理', async () => {
    const pending1 = { id: 9991, __localPending: true, fromuid: '10001', message: '重复内容', dateline: 1000 };
    const pending2 = { id: 9992, __localPending: true, fromuid: '10001', message: '重复内容', dateline: 1005 };
    const serverOne = { id: '501', fromuid: '10001', message: '重复内容', dateline: 1010 };
    const merged = mergeChatHistory([pending1, pending2], [serverOne]);
    // 只有一条服务端记录时，最多匹配替换 1 个临时气泡，保留第 2 个
    expect(merged.map((m) => String(m.id))).toEqual(['9992', '501']);

    expect(getChatHistoryItemId({ entity_id: '77' })).toBe('77');
    expect(getChatHistoryItemKey({ dateline: 10, fromuid: 1, message: 'hi' })).toBe('fallback:10:1:hi:');
    expect(sortChatHistory([{ dateline: 3 }, { dateline: 1 }, { dateline: 2 }]).map((x) => x.dateline)).toEqual([1, 2, 3]);

    const items = [
      { id: 'float-1', entityType: 'messageExtra', entityTemplate: 'float' },
      { id: 'time-1', entityType: 'messageExtra', entityTemplate: 'time' },
      { id: 'msg-2', entityType: 'message' },
      { id: 'local-3', __localPending: true },
    ];
    expect(getOldestChatHistoryCursor(items)).toBe('time-1');
    expect(getNewestChatHistoryCursor(items)).toBe('msg-2');

    const dedupedSessions = mergeSessionsByKey(
      [{ ukey: 'new_k', messageUid: 20002, message: '新' }],
      [{ ukey: 'old_k', messageUid: '20002', message: '旧' }, { ukey: 'other_k', messageUid: 30003, message: '他' }],
      '10001',
    );
    expect(dedupedSessions.map((s) => s.message)).toEqual(['新', '他']);

    vi.useFakeTimers();
    const fast = withTimeout(Promise.resolve('ok'), 1000, '超时');
    await expect(fast).resolves.toBe('ok');
    expect(vi.getTimerCount()).toBe(0);

    const slow = withTimeout(new Promise(() => {}), 500, '请求超时');
    vi.advanceTimersByTime(500);
    await expect(slow).rejects.toThrow('请求超时');
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('useMessagesLayoutResize 拖拽、持久化与中断清理', () => {
  it('读取合法缓存并按待发图片动态调整 visibleInputHeight', () => {
    localStorage.setItem('coolapk_messages_sidebar_width', '380');
    localStorage.setItem('coolapk_messages_input_height', '170');
    const pendingCount = ref(0);
    const editorRef = ref<HTMLDivElement | null>(null);
    const layout = useMessagesLayoutResize({
      pendingImageCount: () => pendingCount.value,
      editorRef,
    });

    expect(layout.sidebarWidth.value).toBe(380);
    expect(layout.visibleInputHeight.value).toBe(170);
    pendingCount.value = 1;
    expect(layout.visibleInputHeight.value).toBe(240);
    pendingCount.value = 0;
    expect(layout.visibleInputHeight.value).toBe(170);

    // 越界缓存回退默认值
    localStorage.setItem('coolapk_messages_sidebar_width', '9999');
    localStorage.setItem('coolapk_messages_input_height', '10');
    const fallbackLayout = useMessagesLayoutResize({
      pendingImageCount: () => 0,
      editorRef,
    });
    expect(fallbackLayout.sidebarWidth.value).toBe(DEFAULT_SIDEBAR_WIDTH);
    expect(fallbackLayout.inputAreaHeight.value).toBe(DEFAULT_INPUT_HEIGHT);
  });

  it('侧边栏与输入框拖拽钳制边界、忽略右键、支持双击重置与中断零泄漏清理', async () => {
    const tracker = createResourceTracker();
    try {
      const editorEl = document.createElement('div');
      const focusSpy = vi.spyOn(editorEl, 'focus');
      const editorRef = ref<HTMLDivElement | null>(editorEl);
      const pendingCount = ref(0);
      const layout = useMessagesLayoutResize({
        pendingImageCount: () => pendingCount.value,
        editorRef,
      });

      // 侧边栏拖拽到最大/最小并释放
      layout.startResizeSidebar(new MouseEvent('mousedown', { clientX: 300 }));
      expect(document.body.style.cursor).toBe('col-resize');
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 900 }));
      expect(layout.sidebarWidth.value).toBe(MAX_SIDEBAR_WIDTH);
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 0 }));
      expect(layout.sidebarWidth.value).toBe(MIN_SIDEBAR_WIDTH);
      window.dispatchEvent(new MouseEvent('mouseup'));
      expect(localStorage.getItem('coolapk_messages_sidebar_width')).toBe(String(MIN_SIDEBAR_WIDTH));
      expect(document.body.style.cursor).toBe('');
      expect(tracker.getActiveListeners()).toEqual([]);

      layout.resetSidebarWidth();
      expect(layout.sidebarWidth.value).toBe(DEFAULT_SIDEBAR_WIDTH);

      // 非左键忽略
      layout.startResizeInput({ button: 2, clientY: 500, preventDefault: vi.fn() } as unknown as PointerEvent);
      expect(tracker.getActiveListeners()).toEqual([]);

      // 输入框拖拽途中未松手，调用 cleanupResizeListeners 必须彻底清理监听与样式
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
      layout.startResizeInput({ button: 0, clientY: 500, preventDefault: vi.fn() } as unknown as PointerEvent);
      expect(document.body.style.cursor).toBe('row-resize');
      window.dispatchEvent(Object.assign(new Event('pointermove'), { clientY: 300 }));
      expect(layout.inputAreaHeight.value).toBe(360);
      window.dispatchEvent(Object.assign(new Event('pointermove'), { clientY: 900 }));
      expect(layout.inputAreaHeight.value).toBe(MIN_INPUT_HEIGHT);

      layout.startResizeSidebar(new MouseEvent('mousedown', { clientX: 300 }));
      expect(tracker.getActiveListeners().length).toBeGreaterThan(0);

      layout.cleanupResizeListeners();
      expect(tracker.getActiveListeners()).toEqual([]);
      expect(document.body.style.cursor).toBe('');
      expect(document.body.style.userSelect).toBe('');

      layout.resetInputHeight();
      expect(layout.inputAreaHeight.value).toBe(DEFAULT_INPUT_HEIGHT);

      layout.toggleInputFullscreen();
      expect(layout.isInputFullscreen.value).toBe(true);
      await nextTick();
      expect(focusSpy).toHaveBeenCalledTimes(1);
    } finally {
      tracker.restore();
    }
  });
});

describe('useMessagesEditorAndDraft 富文本、图片队列、草稿防抖与预填一次性消费', () => {
  it('getEditorText 正确还原表情、换行与多段 DIV 文本', () => {
    const div = document.createElement('div');
    div.innerHTML = '第一行<img data-emoji="[哈哈]" src="x"><br><div>第二行</div><div>第三行</div>';
    expect(getEditorText(div)).toBe('第一行[哈哈]\n第二行\n第三行');
    expect(getEditorText(null)).toBe('');
  });

  it('待发图片增删遵守 sending 锁、释放 Blob URL 并过滤非图片与重复收藏图', async () => {
    const tracker = createResourceTracker();
    try {
      const route = createFakeRoute();
      const router = createFakeRouter(route);
      const editorRef = ref<HTMLDivElement | null>(document.createElement('div'));
      const sending = ref(false);
      const sendingImage = ref(false);
      const isInputFullscreen = ref(false);
      const sendMessage = vi.fn().mockResolvedValue(undefined);
      const sendImageFile = vi.fn().mockResolvedValue(true);

      const ed = useMessagesEditorAndDraft({
        route,
        router,
        currentUserUid: computed(() => '10001'),
        currentSession: ref(makeSession(1)),
        editorRef,
        sending,
        sendingImage,
        isInputFullscreen,
        messageEnterBehavior: () => 'send',
        sendMessage,
        sendImageFile,
      });

      const imgFile = new File(['abc'], 'a.png', { type: 'image/png' });
      const txtFile = new File(['txt'], 'a.txt', { type: 'text/plain' });
      ed.appendPendingImages([imgFile, txtFile]);
      expect(ed.pendingImages.value).toHaveLength(1);
      expect(tracker.getActiveBlobs()).toHaveLength(1);

      // 发送中普通 remove 被阻止，force=true 允许移除
      sending.value = true;
      ed.removePendingImage(0);
      expect(ed.pendingImages.value).toHaveLength(1);
      ed.removePendingImage(0, true);
      expect(ed.pendingImages.value).toHaveLength(0);
      expect(tracker.getActiveBlobs()).toEqual([]);
      sending.value = false;

      // 收藏图去重
      ed.selectFavoritePicture({ id: 'fav1', url: 'https://img/fav1.gif' });
      ed.selectFavoritePicture({ id: 'fav1', url: 'https://img/fav1.gif' });
      expect(ed.pendingImages.value).toHaveLength(1);
      expect(mocks.showToast).toHaveBeenCalledWith('已经添加了', 'info');

      // 拖拽图片与粘贴 data-url 游离图片提取
      ed.handleDrop({
        preventDefault: vi.fn(),
        dataTransfer: { files: [imgFile] },
      } as unknown as DragEvent);
      expect(ed.pendingImages.value).toHaveLength(2);
      expect(tracker.getActiveBlobs()).toHaveLength(1);

      const stray = document.createElement('img');
      stray.src = 'data:image/png;base64,iVBORw0KGgo=';
      editorRef.value!.appendChild(stray);
      await ed.extractStrayImagesFromEditor();
      expect(ed.pendingImages.value).toHaveLength(3);
      expect(editorRef.value!.querySelectorAll('img:not([data-emoji])')).toHaveLength(0);

      ed.clearPendingImages();
      expect(ed.pendingImages.value).toHaveLength(0);
      expect(tracker.getActiveBlobs()).toEqual([]);

      // Esc 优先关闭表情面板，再退出全屏
      ed.showEmojiPicker.value = true;
      isInputFullscreen.value = true;
      ed.handleGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(ed.showEmojiPicker.value).toBe(false);
      expect(isInputFullscreen.value).toBe(true);
      ed.handleGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(isInputFullscreen.value).toBe(false);
    } finally {
      tracker.restore();
    }
  });

  it('草稿 400ms 防抖、flush 立即落盘与 initialText 一次性消费（不覆盖已有草稿）', async () => {
    vi.useFakeTimers();
    const route = createFakeRoute({ uid: '20001', initialText: '反馈预填文本', open: '1' });
    const router = createFakeRouter(route);
    const editorRef = ref<HTMLDivElement | null>(document.createElement('div'));
    const session = makeSession(1);

    const ed = useMessagesEditorAndDraft({
      route,
      router,
      currentUserUid: computed(() => '10001'),
      currentSession: ref(session),
      editorRef,
      sending: ref(false),
      sendingImage: ref(false),
      isInputFullscreen: ref(false),
      messageEnterBehavior: () => 'send',
      sendMessage: vi.fn().mockResolvedValue(undefined),
      sendImageFile: vi.fn().mockResolvedValue(true),
    });

    // 无历史草稿 -> 注入 initialText 并清理 query
    await ed.restoreDraft(session);
    expect(ed.inputText.value).toBe('反馈预填文本');
    expect(router.replace).toHaveBeenCalledWith({ path: '/messages', query: { uid: '20001' } });

    // 修改草稿：防抖窗口内未落盘，flush 后立即落盘且清空计时器
    ed.inputText.value = '手工修改的草稿';
    await nextTick();
    expect(ed.draftSaving.value).toBe(true);
    expect(ed.draftSaved.value).toBe(false);
    expect(mocks.draftStore.get('10001:10001_20001')).toBeUndefined();

    await ed.flushPendingDraftSave();
    expect(vi.getTimerCount()).toBe(0);
    expect(mocks.draftStore.get('10001:10001_20001')).toBe('手工修改的草稿');
    expect(ed.draftSaved.value).toBe(true);
    expect(ed.draftSaving.value).toBe(false);

    // 若已存在历史草稿，新的 initialText 不会覆盖草稿
    route.query.initialText = '新预填不应覆盖';
    await ed.restoreDraft(session);
    expect(ed.inputText.value).toBe('手工修改的草稿');
  });
});

describe('useMessagesSearchIndex 会话筛选、跨会话搜索与会话内媒体/链接索引', () => {
  it('按未读/草稿/备注名筛选，并支持跨会话与会话内检索及账号隔离', async () => {
    const uid = ref<string | number>('10001');
    const s1 = makeSession(1, { unreadNum: 2, messageUsername: 'Alice', remarkName: '核心伙伴' });
    const s2 = makeSession(2, { unreadNum: 0, messageUsername: 'Bob' });
    const sessions = ref<any[]>([s1, s2]);
    const displayedSessions = computed(() => sessions.value);
    const currentSession = ref<any>(s1);
    const mobileChatActive = ref(false);
    const renderableChatHistory = computed(() => [
      { id: '1', fromuid: 20001, message: '看这个 https://example.com/a', dateline: 100 },
      { id: '2', fromuid: 20001, message: '', message_pic: '/message/p.jpg', dateline: 200 },
      { id: '3', entityType: 'messageExtra', entityTemplate: 'time', message: '时间分隔', dateline: 250 },
    ]);
    const cache = new Map<string, any[]>([
      [s2.ukey, [
        { id: '21', fromuid: 20002, message: '缓存命中关键词', dateline: 300 },
        { id: '22', __localPending: true, fromuid: 10001, message: '缓存命中关键词', dateline: 310 },
      ]],
    ]);
    const chatAreaEl = document.createElement('div');
    const targetNode = document.createElement('div');
    targetNode.dataset.chatHistoryKey = '1';
    targetNode.scrollIntoView = vi.fn();
    chatAreaEl.appendChild(targetNode);

    const selectSession = vi.fn().mockResolvedValue(undefined);
    mocks.draftStore.set('10001:10001_20002', '给 Bob 的草稿');

    const idx = useMessagesSearchIndex({
      currentUserUid: computed(() => uid.value),
      sessions,
      displayedSessions,
      currentSession,
      mobileChatActive,
      renderableChatHistory,
      chatHistoryCache: cache,
      chatAreaRef: ref<HTMLElement | null>(chatAreaEl),
      draftSaved: ref(false),
      draftSaving: ref(false),
      externalLinkMode: () => 'system',
      selectSession,
    });

    // 备注名搜索（NFKC + 忽略大小写）
    idx.inboxQuery.value = '核心伙伴';
    expect(idx.filteredInboxSessions.value.map((s) => s.ukey)).toEqual([s1.ukey]);
    idx.inboxQuery.value = '';

    // 未读筛选
    idx.inboxFilter.value = 'unread';
    expect(idx.filteredInboxSessions.value.map((s) => s.ukey)).toEqual([s1.ukey]);

    // 草稿筛选（异步加载草稿键）
    idx.inboxFilter.value = 'drafts';
    await flushPromises();
    expect(idx.filteredInboxSessions.value.map((s) => s.ukey)).toEqual([s2.ukey]);
    idx.inboxFilter.value = 'all';

    // 跨会话消息搜索（跳过 __localPending，按时间倒序）
    idx.openInboxMessageSearch();
    idx.inboxMessageQuery.value = '缓存命中';
    expect(idx.inboxMessageResults.value).toHaveLength(1);
    expect(idx.inboxMessageResults.value[0]?.sessionKey).toBe(s2.ukey);

    // 点击其他会话结果 -> 调用 selectSession(s2, '21')
    await idx.openInboxMessageResult(idx.inboxMessageResults.value[0]!);
    expect(selectSession).toHaveBeenCalledWith(s2, '21');

    // 点击当前会话结果 -> 原地定位并打开 mobileChatActive
    idx.openInboxMessageSearch();
    idx.inboxMessageQuery.value = 'example.com';
    await idx.openInboxMessageResult(idx.inboxMessageResults.value[0]!);
    expect(mobileChatActive.value).toBe(true);
    expect(targetNode.scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'auto' });

    // 会话内图片与链接计数与打开链接
    expect(idx.chatIndexImageCount.value).toBe(1);
    expect(idx.chatIndexLinkCount.value).toBe(1);
    idx.openChatIndex('images');
    expect(idx.chatIndexRows.value).toHaveLength(1);
    idx.chatIndexMode.value = 'links';
    expect(idx.chatIndexRows.value[0]?.links).toEqual(['https://example.com/a']);
    idx.openIndexedChatLink('https://example.com/a');
    expect(mocks.openUrl).toHaveBeenCalledWith('https://example.com/a', 'system');

    // 切号重置筛选与搜索态
    uid.value = '10002';
    await nextTick();
    expect(idx.inboxQuery.value).toBe('');
    expect(idx.inboxFilter.value).toBe('all');
    expect(idx.inboxSearchOpen.value).toBe(false);
    expect(idx.chatIndexMode.value).toBeNull();
  });
});

describe('useMessagesChat 会话切换时序、LRU 20 淘汰与图片重试回写', () => {
  it('selectSession 严格执行顺序、缓存秒切与 LRU 20 三表同步淘汰', async () => {
    const authStore = useAuthStore();
    authStore.user = { uid: '10001', username: '我' } as any;
    authStore.isLoggedIn = true;

    const shared = makeShared();
    const route = createFakeRoute();
    const router = createFakeRouter(route);
    const callOrder: string[] = [];

    const chat = useMessagesChat({
      shared,
      route,
      router,
      currentUserUid: computed(() => authStore.user?.uid || ''),
      chatAreaRef: ref<HTMLElement | null>(null),
      editorRef: ref<HTMLDivElement | null>(null),
      sending: ref(false),
      sendingImage: ref(false),
      inputText: ref(''),
      draftSaved: ref(false),
      draftSaving: ref(false),
      pendingImages: ref<PendingImageItem[]>([]),
      flushPendingDraftSave: async () => { callOrder.push('flush'); },
      clearPendingImages: () => { callOrder.push('clearPending'); },
      removePendingImage: vi.fn(),
      extractStrayImagesFromEditor: vi.fn().mockResolvedValue(undefined),
      restoreDraft: async () => { callOrder.push('restoreDraft'); },
      goToChatMessage: vi.fn().mockResolvedValue(undefined),
      markSessionAndViewBadge: vi.fn(),
      persistSessionsCache: vi.fn(),
    });

    const s1 = makeSession(1);
    mocks.listChatHistory.mockResolvedValueOnce({
      data: [{ id: '101', fromuid: 20001, message: '首条消息', dateline: 100 }],
    });
    await chat.selectSession(s1);
    expect(callOrder).toEqual(['flush', 'clearPending', 'restoreDraft']);
    expect(router.replace).toHaveBeenCalledWith({ path: '/messages', query: { uid: '20001' } });
    expect(mocks.readMessage).toHaveBeenCalledWith(s1.ukey);
    expect(shared.chatHistoryCache.has(s1.ukey)).toBe(true);

    // 填充到 21 个会话缓存：最旧条目从 cache / pagination / scrollMap 三处同时淘汰
    for (let i = 1; i <= 21; i++) {
      const key = `10001_${20000 + i}`;
      shared.chatScrollMap.set(key, { top: i * 10, atBottom: false });
      shared.chatHistoryPagination.set(key, { nextPage: 2, firstItem: String(i), lastItem: '', hasMore: true });
      chat.setChatHistoryCache(key, [{ id: String(i), dateline: i }]);
    }
    expect(shared.chatHistoryCache.size).toBe(20);
    expect(shared.chatHistoryCache.has('10001_20001')).toBe(false);
    expect(shared.chatHistoryPagination.has('10001_20001')).toBe(false);
    expect(shared.chatScrollMap.has('10001_20001')).toBe(false);
    expect(shared.chatHistoryCache.has('10001_20021')).toBe(true);

    // 缺少 ukey/id 时设置明确错误提示且不发请求
    mocks.listChatHistory.mockClear();
    await chat.selectSession({ messageUid: 99999 });
    expect(mocks.listChatHistory).not.toHaveBeenCalled();
    expect(chat.historyError.value).toContain('缺少聊天标识');
  });

  it('发送图片：上传成功但发送失败时回写 picPath 到待发项，重试复用不重复上传', async () => {
    const authStore = useAuthStore();
    authStore.user = { uid: '10001', username: '我' } as any;
    authStore.isLoggedIn = true;

    const shared = makeShared();
    const session = makeSession(1);
    shared.sessions.value = [session];
    shared.currentSession.value = session;

    const pendingItem: PendingImageItem = {
      id: 'p1',
      file: new File([new Uint8Array([1, 2, 3])], 'pic.jpg', { type: 'image/jpeg' }),
      previewUrl: 'blob:http://localhost/p1',
    };
    const pendingImages = ref<PendingImageItem[]>([pendingItem]);

    const chat = useMessagesChat({
      shared,
      route: createFakeRoute(),
      router: createFakeRouter(),
      currentUserUid: computed(() => authStore.user?.uid || ''),
      chatAreaRef: ref<HTMLElement | null>(null),
      editorRef: ref<HTMLDivElement | null>(null),
      sending: ref(false),
      sendingImage: ref(false),
      inputText: ref(''),
      draftSaved: ref(false),
      draftSaving: ref(false),
      pendingImages,
      flushPendingDraftSave: vi.fn().mockResolvedValue(undefined),
      clearPendingImages: vi.fn(),
      removePendingImage: (i) => { pendingImages.value.splice(i, 1); },
      extractStrayImagesFromEditor: vi.fn().mockResolvedValue(undefined),
      restoreDraft: vi.fn().mockResolvedValue(undefined),
      goToChatMessage: vi.fn().mockResolvedValue(undefined),
      markSessionAndViewBadge: vi.fn(),
      persistSessionsCache: vi.fn(),
    });

    // 首次发送：上传成功，sendPrivateImage 失败
    mocks.uploadImage.mockResolvedValueOnce({ data: 'https://image.coolapk.com/message/2026/reuse.jpg' });
    mocks.sendPrivateImage.mockRejectedValueOnce(new Error('临时发送失败'));
    await chat.sendMessage();

    expect(mocks.uploadImage).toHaveBeenCalledTimes(1);
    expect(pendingItem.url).toBe('/message/2026/reuse.jpg');
    expect(pendingImages.value).toHaveLength(1);

    // 重试发送：复用已回写的 picPath，不再调用 uploadImage
    mocks.sendPrivateImage.mockResolvedValueOnce({ data: [{ id: 777, message_pic: '/message/2026/reuse.jpg' }] });
    await chat.sendMessage();

    expect(mocks.uploadImage).toHaveBeenCalledTimes(1);
    expect(mocks.sendPrivateImage).toHaveBeenLastCalledWith('20001', '/message/2026/reuse.jpg');
    expect(pendingImages.value).toHaveLength(0);
  });
});

describe('useMessagesSessions 排序、缓存恢复、10s 轮询与切号清理', () => {
  it('displayedSessions 按临时会话 > 置顶 > 时间倒序排序，且轮询支持暂停与彻底停止', async () => {
    vi.useFakeTimers();
    const authStore = useAuthStore();
    authStore.user = { uid: '10001', username: '我' } as any;
    authStore.isLoggedIn = true;
    useNotificationStore();

    const shared = makeShared();
    const resetChat = vi.fn();
    const mgr = useMessagesSessions({
      shared,
      route: createFakeRoute(),
      router: createFakeRouter(),
      currentUserUid: computed(() => authStore.user?.uid || ''),
      getFilteredInboxSessions: () => shared.sessions.value,
      chatHistory: ref([]),
      loadingHistory: ref(false),
      historyError: ref(''),
      filterDeletedChatMessages: (_k, rows) => rows,
      evictChatHistoryCacheEntry: vi.fn(),
      setChatHistoryCache: vi.fn(),
      getChatHistoryPagination: () => ({ firstItem: '' }),
      refreshCurrentChatHistory: vi.fn().mockResolvedValue(undefined),
      openTargetConversation: vi.fn().mockResolvedValue(undefined),
      resetChatStateForAccountSwitch: resetChat,
    });

    shared.sessions.value = [
      makeSession(1, { dateline: 100 }),
      makeSession(2, { dateline: 200, is_top: 1 }),
      makeSession(3, { dateline: 300 }),
      makeSession(4, { dateline: 50, isNewConversation: true }),
    ];
    expect(mgr.displayedSessions.value.map((s) => s.ukey)).toEqual([
      '10001_20004',
      '10001_20002',
      '10001_20003',
      '10001_20001',
    ]);

    // 损坏缓存自动清理
    sessionStorage.setItem('coolapk_message_sessions_10001', '{bad-json');
    mgr.restoreSessionsCache();
    expect(sessionStorage.getItem('coolapk_message_sessions_10001')).toBeNull();
    // 排空 jsdom sessionStorage 内部 0ms 队列定时器，确保后续计数只反映业务轮询定时器
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);

    // 10s 轮询启停与 document.hidden 跳过
    mgr.startMessagePolling();
    expect(vi.getTimerCount()).toBe(1);
    // 重复调用幂等，不叠加额外定时器
    mgr.startMessagePolling();
    expect(vi.getTimerCount()).toBe(1);

    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(mocks.listMessages).not.toHaveBeenCalled();

    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(mocks.listMessages).toHaveBeenCalledTimes(1);

    mgr.stopMessagePolling();
    await flushPromises();
    await vi.advanceTimersByTimeAsync(1);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(mocks.listMessages).toHaveBeenCalledTimes(1);

    // 切号触发 resetChatStateForAccountSwitch 并重新拉取会话列表
    authStore.user = { uid: '10002', username: '账号B' } as any;
    await flushPromises();
    expect(resetChat).toHaveBeenCalledTimes(1);
    expect(mocks.listMessages).toHaveBeenCalledTimes(2);

    // 错误文案归一
    mgr.sessionsError.value = 'request timeout';
    expect(mgr.displaySessionsError.value).toBe('网络连接超时，请检查网络后重试');
    mgr.sessionsError.value = JSON.stringify({ message: '接口异常' });
    expect(mgr.displaySessionsError.value).toBe('接口异常');
    mgr.sessionsError.value = '请先登录';
    expect(mgr.isNotLoggedIn.value).toBe(true);
    expect(mgr.displaySessionsError.value).toBe('');
  });
});

describe('MessagesPage KeepAlive 全周期与拖拽中断零泄漏验证', () => {
  it('KeepAlive 多次激活/失活、草稿防抖、粘贴 Blob、模板 ref 绑定与拖拽中断卸载均无监听/定时器/Blob 泄漏', async () => {
    vi.useFakeTimers();
    const router = makeRouter();
    await router.push('/messages');
    const pinia = createPinia();
    setActivePinia(pinia);
    // 预热全局单例 Store，避免把应用级一次性监听器（settings/viewport）算作页面泄漏
    useSettingsStore(pinia);
    useAppStore(pinia);
    useNotificationStore(pinia);
    useUserRelationsStore(pinia);
    const authStore = useAuthStore(pinia);
    authStore.user = { uid: '10001', username: '审计账号' } as any;
    authStore.isLoggedIn = true;

    const tracker = createResourceTracker();

    const session = makeSession(1, { unreadNum: 1 });
    mocks.listMessages.mockResolvedValue({ data: [session] });
    mocks.listChatHistory.mockResolvedValue({
      data: [{ id: '501', fromuid: 20001, message: '测试记录', dateline: 1700000100 }],
    });

    const visible = ref(true);
    const Host = defineComponent({
      setup: () => () => h(KeepAlive, { include: ['MessagesPage'] }, {
        default: () => (visible.value ? h(MessagesPage) : h('div', { class: 'other-view' })),
      }),
    });

    const wrapper = mount(Host, {
      attachTo: document.body,
      global: {
        plugins: [pinia, router],
        stubs: {
          AppAvatar: true,
          AppImage: true,
          EmptyState: true,
          LoadingState: true,
          ErrorState: true,
        },
      },
    });

    try {
      await flushPromises();
      // defineOptions({ name: 'MessagesPage' }) 生效，被 KeepAlive include 正确命中
      expect(MessagesPage.name).toBe('MessagesPage');

      // 激活态应绑定全部 6 个全局 window 事件监听器并启动 10s 轮询定时器
      const expectedWindowEvents = [
        'coolapk-context-delete-message',
        'coolapk-context-delete-chat-message',
        'coolapk-context-pin-message',
        'keydown',
        'click',
        'coolapk-message-count-increased',
      ];
      for (const evt of expectedWindowEvents) {
        expect(tracker.getActiveListeners().some((l) => l.target === 'window' && l.type === evt)).toBe(true);
      }
      // 排空 jsdom sessionStorage 0ms 队列，此时仅余 1 个 10s 轮询定时器
      await vi.advanceTimersByTimeAsync(0);
      expect(vi.getTimerCount()).toBe(1);

      // 选中会话并推进 rAF，使聊天滚动定位完成
      await wrapper.get('.session-item').trigger('click');
      await flushPromises();
      await vi.advanceTimersByTimeAsync(20);
      expect(vi.getTimerCount()).toBe(1);

      // 验证 emojiContainerRef 绑定：打开表情面板后点击外部区域自动关闭
      await wrapper.get('button[title="表情"]').trigger('click');
      expect(wrapper.find('.emoji-picker-popover').exists()).toBe(true);
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await nextTick();
      expect(wrapper.find('.emoji-picker-popover').exists()).toBe(false);

      // 验证 fileInputRef 绑定：点击发图按钮触发隐藏 input click
      const fileInputEl = wrapper.get('input[type="file"]').element as HTMLInputElement;
      const fileClickSpy = vi.spyOn(fileInputEl, 'click');
      await wrapper.get('button[title="发图"]').trigger('click');
      expect(fileClickSpy).toHaveBeenCalledTimes(1);

      // 粘贴待发图片（产生 Blob URL）+ 输入草稿（产生 400ms 防抖定时器）+ 打开搜索弹窗
      const editor = wrapper.get('.message-rich-editor');
      const fakeFile = new File(['img'], 'paste.png', { type: 'image/png' });
      await editor.trigger('paste', {
        clipboardData: {
          items: [{ type: 'image/png', getAsFile: () => fakeFile }],
          files: [],
          getData: () => '',
        },
      });
      editor.element.textContent = '失活前未落盘的草稿';
      await editor.trigger('input');
      await wrapper.get('[aria-label="跨会话搜索私信"]').trigger('click');
      expect(tracker.getActiveBlobs()).toHaveLength(1);
      // 1 个 10s 轮询定时器 + 1 个 400ms 草稿防抖定时器
      expect(vi.getTimerCount()).toBe(2);

      // KeepAlive 失活：6 个全局监听、轮询定时器、草稿定时器、Blob URL 必须全部清零，草稿立即落盘
      // （注：useShortcutHints 的 resize 与 vPullRefresh 的 pagehide 属于 mount 周期监听，将在 unmount 时清理）
      const mountScopedTypes = new Set(['resize', 'pagehide']);
      const getNonMountListeners = () =>
        tracker.getActiveListeners().filter((l) => !mountScopedTypes.has(l.type));

      visible.value = false;
      await flushPromises();
      await vi.advanceTimersByTimeAsync(1);
      expect(getNonMountListeners()).toEqual([]);
      const deactivatedListenerCount = tracker.getActiveListeners().length;
      expect(vi.getTimerCount()).toBe(0);
      expect(tracker.getActiveBlobs()).toEqual([]);
      expect(mocks.draftStore.get('10001:10001_20001')).toBe('失活前未落盘的草稿');

      // 反复激活/失活 3 次，确认不产生叠加监听或定时器泄漏
      for (let cycle = 0; cycle < 3; cycle++) {
        visible.value = true;
        await flushPromises();
        await vi.advanceTimersByTimeAsync(20);
        expect(vi.getTimerCount()).toBe(1);
        visible.value = false;
        await flushPromises();
        await vi.advanceTimersByTimeAsync(20);
        expect(getNonMountListeners()).toEqual([]);
        expect(tracker.getActiveListeners().length).toBe(deactivatedListenerCount);
        expect(vi.getTimerCount()).toBe(0);
      }

      // 再次激活后模拟侧边栏 + 输入框拖拽未释放时直接卸载组件
      visible.value = true;
      await flushPromises();
      await vi.advanceTimersByTimeAsync(20);
      await wrapper.get('.sidebar-resizer').trigger('mousedown', { clientX: 320 });
      wrapper.get('.input-resizer').element.dispatchEvent(
        Object.assign(new Event('pointerdown', { bubbles: true, cancelable: true }), { button: 0, clientY: 500 }),
      );
      expect(document.body.style.cursor).toBe('row-resize');

      wrapper.unmount();
      await flushPromises();
      await vi.advanceTimersByTimeAsync(20);

      // 卸载后：全局监听、mount 周期监听、拖拽监听、轮询/防抖定时器、Blob URL 与 body 样式全部归零
      expect(tracker.getActiveListeners()).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
      expect(tracker.getActiveBlobs()).toEqual([]);
      expect(document.body.style.cursor).toBe('');
      expect(document.body.style.userSelect).toBe('');
    } finally {
      if (wrapper.exists()) wrapper.unmount();
      tracker.restore();
    }
  });
});
