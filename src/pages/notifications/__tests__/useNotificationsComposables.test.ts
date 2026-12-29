import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { computed, defineComponent, h, KeepAlive, nextTick, reactive, ref } from 'vue';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: any) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: any) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const apiMocks = vi.hoisted(() => ({
  getNotifications: vi.fn(),
  getReplyDetail: vi.fn(),
  getProductDetailByName: vi.fn(),
  clearNotificationCount: vi.fn(),
  deleteAllNotifications: vi.fn(),
  deleteNotification: vi.fn(),
  setNotificationMute: vi.fn(),
  getNotificationCount: vi.fn(),
  likeFeed: vi.fn(),
  unlikeFeed: vi.fn(),
  likeReply: vi.fn(),
  unlikeReply: vi.fn(),
  readNotification: vi.fn(),
  reportNotificationClick: vi.fn(),
  openUrl: vi.fn(),
}));

const helperMocks = vi.hoisted(() => ({
  confirm: vi.fn(),
  toast: vi.fn(),
  haptics: vi.fn(),
  loadFeedFullText: vi.fn(),
  loadPublicFeedText: vi.fn(),
  openFeedDetail: vi.fn(),
  handleAnchorClick: vi.fn(),
  markNotificationRead: vi.fn(),
}));

const authState = vi.hoisted(() => ({
  isLoggedIn: true,
  isWebDemo: false,
  user: { uid: '10001' } as { uid: string } | null,
  openLoginModal: vi.fn(),
}));

let reactiveAuthStore: typeof authState | null = null;

vi.mock('../../../api/coolapk', () => ({
  CoolapkTauriAPI: apiMocks,
}));

vi.mock('../../../stores/auth', () => ({
  useAuthStore: () => {
    if (!reactiveAuthStore) reactiveAuthStore = reactive(authState);
    return reactiveAuthStore;
  },
}));

vi.mock('../../../utils/confirm', () => ({
  requestConfirmation: helperMocks.confirm,
}));

vi.mock('../../../utils/toast', () => ({
  showToast: helperMocks.toast,
}));

vi.mock('../../../utils/haptics', () => ({
  triggerHapticFeedback: helperMocks.haptics,
}));

vi.mock('../../../utils/feedFullTextCache', () => ({
  loadFeedFullText: helperMocks.loadFeedFullText,
  loadPublicFeedText: helperMocks.loadPublicFeedText,
}));

vi.mock('../../../utils/feedNavigation', () => ({
  openFeedDetail: helperMocks.openFeedDetail,
}));

vi.mock('../../../utils/anchorClick', () => ({
  handleAnchorClick: helperMocks.handleAnchorClick,
}));

vi.mock('../../../utils/notificationRead', () => ({
  markNotificationRead: helperMocks.markNotificationRead,
}));

import NotificationsPage from '../../NotificationsPage.vue';
import {
  NOTIFICATION_QUICK_ENTRIES,
  NOTIFICATION_TABS,
  formatNotificationTime,
  getNotificationActorUid,
  getNotificationAdditionInfo,
  getNotificationAvatar,
  getNotificationCategoryForTab,
  getNotificationCopyableLink,
  getNotificationDedupeKey,
  getNotificationKey,
  getNotificationMessage,
  getNotificationNote,
  getNotificationTarget,
  getNotificationUnreadCount,
  getNotificationUnreadLabel,
  getNotificationUsername,
  isNotificationUnread,
  mergeNotificationRows,
  normalizeNotificationTab,
  resolveNotificationBodyRoute,
} from '../notificationFormatters';
import { useNotificationMenusAndMute } from '../useNotificationMenusAndMute';
import { useNotificationsFeed } from '../useNotificationsFeed';
import { useAppStore } from '../../../stores/app';
import { useNotificationStore } from '../../../stores/notifications';

function captureFlag(options?: boolean | AddEventListenerOptions): boolean {
  if (typeof options === 'boolean') return options;
  return Boolean(options?.capture);
}

function createResourceTracker() {
  // 遵循 W3C EventTarget 规范：相同 (target, type, listener, capture) 重复 addEventListener 幂等
  const activeListeners = new Map<string, { target: string; type: string }>();
  const origWinAdd = window.addEventListener.bind(window);
  const origWinRemove = window.removeEventListener.bind(window);
  const origDocAdd = document.addEventListener.bind(document);
  const origDocRemove = document.removeEventListener.bind(document);
  const ids = new WeakMap<EventListenerOrEventListenerObject, number>();
  let nextId = 1;
  const getId = (fn: EventListenerOrEventListenerObject) => {
    let id = ids.get(fn);
    if (!id) {
      id = nextId++;
      ids.set(fn, id);
    }
    return id;
  };
  const track = (
    add: boolean,
    target: string,
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions,
  ) => {
    if (!listener) return;
    const key = `${target}:${type}:${getId(listener)}:${captureFlag(options)}`;
    if (add) activeListeners.set(key, { target, type });
    else activeListeners.delete(key);
  };
  const winAdd = vi.spyOn(window, 'addEventListener').mockImplementation((t, l, o) => {
    track(true, 'window', t, l, o);
    return origWinAdd(t, l, o);
  });
  const winRem = vi.spyOn(window, 'removeEventListener').mockImplementation((t, l, o) => {
    track(false, 'window', t, l, o);
    return origWinRemove(t, l, o);
  });
  const docAdd = vi.spyOn(document, 'addEventListener').mockImplementation((t, l, o) => {
    track(true, 'document', t, l, o);
    return origDocAdd(t, l, o);
  });
  const docRem = vi.spyOn(document, 'removeEventListener').mockImplementation((t, l, o) => {
    track(false, 'document', t, l, o);
    return origDocRemove(t, l, o);
  });

  const activeIntervals = new Set<unknown>();
  const origSetInterval = globalThis.setInterval;
  const origClearInterval = globalThis.clearInterval;
  const setIntSpy = vi.spyOn(globalThis, 'setInterval').mockImplementation(((fn: TimerHandler, ms?: number, ...args: any[]) => {
    const id = origSetInterval(fn, ms, ...args);
    activeIntervals.add(id);
    return id;
  }) as unknown as typeof setInterval);
  const clrIntSpy = vi.spyOn(globalThis, 'clearInterval').mockImplementation(((id?: any) => {
    if (id !== undefined) activeIntervals.delete(id);
    return origClearInterval(id);
  }) as typeof clearInterval);

  return {
    getActiveListeners: () => [...activeListeners.values()],
    getActiveIntervalCount: () => activeIntervals.size,
    restore() {
      winAdd.mockRestore();
      winRem.mockRestore();
      docAdd.mockRestore();
      docRem.mockRestore();
      setIntSpy.mockRestore();
      clrIntSpy.mockRestore();
    },
  };
}

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'Home', component: { template: '<div />' } },
      { path: '/notifications', name: 'Notifications', component: NotificationsPage },
      { path: '/messages', name: 'Messages', component: { template: '<div />' } },
      { path: '/feed/:id', name: 'FeedDetail', component: { template: '<div />' } },
      { path: '/user/:uid', name: 'User', component: { template: '<div />' } },
      { path: '/product/:name', name: 'Product', component: { template: '<div />' } },
    ],
  });
}

function runComposable<T>(factory: () => T) {
  let result!: T;
  const Host = defineComponent({
    setup() {
      result = factory();
      return () => h('div');
    },
  });
  const wrapper = mount(Host);
  return { result, wrapper };
}

describe('notificationFormatters 纯函数边界测试', () => {
  it('normalizeNotificationTab 与 getNotificationCategoryForTab 兼容旧入口并正确映射分类', () => {
    expect(NOTIFICATION_TABS.map((t) => t.value)).toEqual(['list', 'feedLikeList', 'contactsFollowList']);
    expect(NOTIFICATION_QUICK_ENTRIES.map((e) => e.value)).toEqual(['feedLikeList', 'contactsFollowList', 'messages']);

    expect(normalizeNotificationTab('feedLikeList')).toBe('feedLikeList');
    expect(normalizeNotificationTab('contactsFollowList')).toBe('contactsFollowList');
    expect(normalizeNotificationTab('reply')).toBe('list');
    expect(normalizeNotificationTab('atme')).toBe('list');
    expect(normalizeNotificationTab('')).toBe('list');
    expect(normalizeNotificationTab(undefined)).toBe('list');

    expect(getNotificationCategoryForTab('list')).toBe('notification');
    expect(getNotificationCategoryForTab('feedLikeList')).toBe('like');
    expect(getNotificationCategoryForTab('contactsFollowList')).toBe('follow');
    expect(getNotificationCategoryForTab('unknown')).toBe('notification');
  });

  it('getNotificationDedupeKey / getNotificationKey / mergeNotificationRows 去重与保留本地引用', () => {
    expect(getNotificationDedupeKey({ id: ' 42 ' })).toBe('42');
    expect(getNotificationDedupeKey({ id: undefined, entityId: 99 })).toBe('99');
    expect(getNotificationDedupeKey({ id: '   ', fromuid: '7', dateline: 100, note: 'hello' })).toBe('7:100:hello');
    expect(getNotificationDedupeKey({ fromuid: '7', dateline: 100, note: 'hello' })).toBe('7:100:hello');

    // 无稳定 id 时 getNotificationKey 附加行号，防止相同群发碰撞
    const broadcast = { fromuid: '1', dateline: 200, note: '系统公告' };
    expect(getNotificationKey(broadcast, 'list', 0)).toBe('list:1:200:系统公告:0');
    expect(getNotificationKey(broadcast, 'list', 1)).toBe('list:1:200:系统公告:1');
    expect(getNotificationKey({ id: '500' }, 'feedLikeList', 3)).toBe('feedLikeList:500');

    const existingA = { id: '1', isnew: 0, note: '已读旧项' };
    const existingB = { id: '2', isnew: 1, note: '旧项二' };
    const merged = mergeNotificationRows(
      [{ id: '3', isnew: 1, note: '新通知' }, { id: '1', isnew: 1, note: '服务端未读态' }],
      [existingA, existingB],
    );
    expect(merged.map((i) => i.id)).toEqual(['3', '1', '2']);
    expect(merged[1]).toBe(existingA);
    expect(merged[1].isnew).toBe(0);
  });

  it('头像、昵称与发起者 UID 容错与安全过滤', () => {
    expect(getNotificationUsername({ fromusername: '酷友' }, 'notification')).toBe('酷友');
    expect(getNotificationUsername({ likeUsername: '点赞者' }, 'like')).toBe('点赞者');
    expect(getNotificationUsername({ messageUserInfo: { username: '私信用户' } }, 'notification')).toBe('私信用户');
    expect(getNotificationUsername({}, 'notification')).toBe('匿名用户');
    expect(getNotificationAvatar({ messageUserInfo: { userAvatar: 'https://a/b.png' } }, 'notification')).toBe('https://a/b.png');

    expect(getNotificationActorUid({ likeUid: '20002' }, 'like', '10001')).toBe('20002');
    // 排除当前登录用户自身与系统消息与非法 uid
    expect(getNotificationActorUid({ uid: '10001', fromusername: '自己' }, 'notification', '10001')).toBe('');
    expect(getNotificationActorUid({ fromuid: '10002', fromusername: '系统消息' }, 'notification', '10001')).toBe('');
    expect(getNotificationActorUid({ fromuid: '0', fromusername: '非法' }, 'notification', '10001')).toBe('');
    expect(getNotificationActorUid({ fromuid: 'abc', fromusername: '非法' }, 'notification', '10001')).toBe('');
  });

  it('正文、附加信息、目标、未读数与可复制链接边界', () => {
    expect(getNotificationNote({ feedTypeName: '<b>图文</b>' }, 'feedLikeList')).toBe('赞了你的图文');
    expect(getNotificationNote({}, 'feedLikeList')).toBe('赞了你的动态');
    expect(getNotificationNote({ message_title: '标题' }, 'list')).toBe('标题');

    // 有图片或 addition_info 时隐藏 message
    expect(getNotificationMessage({ addition_info: '右侧摘要', message: '不应显示' })).toBe('');
    expect(getNotificationMessage({ replyRows: [{ message: '子回复' }] })).toBe('子回复');
    expect(getNotificationMessage({ targetRow: { message: '目标内容' } })).toBe('目标内容');
    expect(getNotificationAdditionInfo({ additionInfo: '  摘要  ' })).toBe('摘要');
    expect(getNotificationTarget({ additionSubInfo: '引用原文' })).toBe('引用原文');

    // 单链解析与多链拒跳
    expect(resolveNotificationBodyRoute({ message: '看 <a href="/feed/12345?a=1&amp;x=1">动态</a>' })).toBe('/feed/12345?a=1&x=1');
    expect(resolveNotificationBodyRoute({
      note: '<a href="/feed/1">一</a>',
      message: '<a href="/feed/2">二</a>',
    })).toBeNull();

    // 可复制链接：相对路径仅对显式点击的 href 补全域名前缀
    expect(getNotificationCopyableLink({ url: '/feed/1' }, '/feed/9?a=1&amp;b=2')).toBe('https://www.coolapk.com/feed/9?a=1&b=2');
    expect(getNotificationCopyableLink({ url: '/feed/1' })).toBe('');
    expect(getNotificationCopyableLink({ webUrl: 'https://www.coolapk.com/feed/1' }, 'javascript:void(0)')).toBe('https://www.coolapk.com/feed/1');

    // 未读数与 99+
    expect(getNotificationUnreadCount({ unread_count: 105 })).toBe(105);
    expect(getNotificationUnreadLabel({ unread_count: 105 })).toBe('99+');
    expect(getNotificationUnreadCount({ isNew: 1 })).toBe(1);
    expect(isNotificationUnread({ isnew: 0 })).toBe(false);
    expect(formatNotificationTime(undefined)).toBe('');
  });
});

describe('useNotificationMenusAndMute 行为、竞态与定时器生命周期', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    setActivePinia(createPinia());
    authState.isLoggedIn = true;
    authState.isWebDemo = false;
    authState.user = { uid: '10001' };
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function createMenusHarness() {
    const notificationStore = useNotificationStore();
    const currentTab = ref('list');
    const subNoteType = ref('');
    const items = ref<any[]>([]);
    const loading = ref(false);
    const hasMore = ref(true);
    const clearingNotifications = ref(false);
    const deletingNotifications = ref(false);
    const onRefreshNotifications = vi.fn().mockResolvedValue(true);

    const { result, wrapper } = runComposable(() =>
      useNotificationMenusAndMute({
        authStore: authState as any,
        notificationStore,
        currentTab,
        subNoteType,
        items,
        loading,
        hasMore,
        clearingNotifications,
        deletingNotifications,
        getUsername: (item) => item?.fromusername || '匿名用户',
        onRefreshNotifications,
      }),
    );

    return {
      menus: result,
      wrapper,
      notificationStore,
      currentTab,
      subNoteType,
      items,
      loading,
      hasMore,
      clearingNotifications,
      deletingNotifications,
      onRefreshNotifications,
    };
  }

  it('30 秒 likeMuteClockTimer 幂等启停并在静默到期后自动恢复', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const tracker = createResourceTracker();
    const { menus, wrapper, notificationStore } = createMenusHarness();

    try {
      notificationStore.setLikeNotificationMute(Date.now() + 20_000);
      menus.startLikeMuteClock();
      menus.startLikeMuteClock(); // 重复启动必须幂等，不得创建第二个定时器
      expect(tracker.getActiveIntervalCount()).toBe(1);
      expect(menus.isLikeMuted.value).toBe(true);

      vi.advanceTimersByTime(30_000);
      expect(menus.isLikeMuted.value).toBe(false);

      menus.stopLikeMuteClock();
      menus.stopLikeMuteClock();
      expect(tracker.getActiveIntervalCount()).toBe(0);
    } finally {
      wrapper.unmount();
      tracker.restore();
    }
  });

  it('忽略点赞选项与顶栏 details 菜单互斥联动及 toast 提示', () => {
    const { menus, wrapper, notificationStore } = createMenusHarness();
    try {
      const details = document.createElement('details');
      details.open = true;
      menus.desktopActions.value = details;

      menus.toggleLikeMuteActions();
      expect(menus.likeMuteOpen.value).toBe(true);
      expect(details.open).toBe(false);

      details.open = true;
      menus.handleDesktopActionsToggle();
      expect(menus.likeMuteOpen.value).toBe(false);

      menus.selectLikeMuteOption('permanent');
      expect(notificationStore.likeMuteUntil).toBe(-1);
      expect(helperMocks.toast).toHaveBeenLastCalledWith('已永久忽略点赞通知提醒', 'success');

      menus.selectLikeMuteOption('0');
      expect(notificationStore.likeMuteUntil).toBe(0);
      expect(helperMocks.toast).toHaveBeenLastCalledWith('已恢复点赞通知提醒', 'success');
    } finally {
      wrapper.unmount();
    }
  });

  it('changeNotificationMute 推进 muteRevision、同步多行状态并在切号时放弃落盘', async () => {
    const { menus, wrapper, items } = createMenusHarness();
    const rowA = { id: '1', note_type: 'feed_reply', mute_target_type: 'feed', mute_target_id: '55', disallow_notify: 0 };
    const rowB = { id: '2', note_type: 'feed_reply', mute_target_type: 'feed', mute_target_id: '55', disallow_notify: 0 };
    items.value = [rowA, rowB];

    try {
      const pending = deferred<any>();
      apiMocks.setNotificationMute.mockReturnValueOnce(pending.promise);
      const target = { noteType: 'feed_reply', targetType: 'feed', targetId: '55', muted: false, key: 'feed_reply:feed:55' };

      const promise = menus.changeNotificationMute(target);
      expect(menus.getMuteRevision()).toBe(0);
      pending.resolve({ code: 200 });
      await promise;

      expect(menus.getMuteRevision()).toBe(1);
      expect(menus.muteChanges.get(target.key)).toEqual({ revision: 1, muted: true });
      expect(rowA.disallow_notify).toBe(1);
      expect(rowB.disallow_notify).toBe(1);

      // 切号竞态：请求返回时账号已切换，不应写入新账号状态
      const racePending = deferred<any>();
      apiMocks.setNotificationMute.mockReturnValueOnce(racePending.promise);
      const racePromise = menus.changeNotificationMute({ ...target, muted: true });
      authState.user = { uid: '20002' };
      racePending.resolve({ code: 200 });
      await racePromise;
      expect(menus.getMuteRevision()).toBe(1);
    } finally {
      wrapper.unmount();
    }
  });

  it('deleteNotificationRow 删空当前页且 hasMore 时触发刷新，resetRowActionStateForAccountSwitch 完整重置', async () => {
    const { menus, wrapper, items, hasMore, onRefreshNotifications } = createMenusHarness();
    items.value = [{ id: '88', target_id: '99' }];
    hasMore.value = true;
    helperMocks.confirm.mockResolvedValue(true);
    apiMocks.deleteNotification.mockResolvedValue({ code: 200 });
    apiMocks.getNotificationCount.mockResolvedValue({ data: { notification_v18: 0 } });

    try {
      await menus.deleteNotificationRow({ id: '88', subitem: false, key: 'notification:88' });
      expect(menus.deletedRows.has('notification:88')).toBe(true);
      expect(items.value).toHaveLength(0);
      expect(onRefreshNotifications).toHaveBeenCalledTimes(1);

      menus.likedTargets.value.set('feed:1', true);
      menus.muteChanges.set('k', { revision: 1, muted: true });
      menus.resetRowActionStateForAccountSwitch();
      expect(menus.deletedRows.size).toBe(0);
      expect(menus.muteChanges.size).toBe(0);
      expect(menus.likedTargets.value.size).toBe(0);
      expect(menus.pendingRowAction.value).toBeUndefined();
    } finally {
      wrapper.unmount();
    }
  });

  it('toggleTargetLike 并发去重与 reset 后忽略过期失败回调', async () => {
    const { menus, wrapper } = createMenusHarness();
    const failDeferred = deferred<any>();
    apiMocks.likeFeed.mockReturnValueOnce(failDeferred.promise);

    try {
      const target = { type: 'feed' as const, id: '501', liked: false };
      const first = menus.toggleTargetLike(target, 'feed:501');
      // 并发二次点击必须被 pendingLikes 拦截
      await menus.toggleTargetLike(target, 'feed:501');
      expect(apiMocks.likeFeed).toHaveBeenCalledTimes(1);
      expect(menus.likedTargets.value.get('feed:501')).toBe(true);

      // 刷新重置后，过期失败回调不得报错或污染新 Map
      menus.resetTargetLikeState();
      failDeferred.reject(new Error('过期请求'));
      await first;
      expect(helperMocks.toast).not.toHaveBeenCalled();
      expect(menus.likedTargets.value.size).toBe(0);
    } finally {
      wrapper.unmount();
    }
  });
});

describe('useNotificationsFeed 核心算法、竞态与缓存上限', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    setActivePinia(createPinia());
    authState.isLoggedIn = true;
    authState.isWebDemo = false;
    authState.user = { uid: '10001' };
    helperMocks.loadPublicFeedText.mockResolvedValue('');
    helperMocks.loadFeedFullText.mockResolvedValue('动态正文');
    helperMocks.openFeedDetail.mockResolvedValue(undefined);
    helperMocks.confirm.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function createFeedHarness() {
    const router = makeRouter();
    await router.push('/notifications');
    const appStore = useAppStore();
    const notificationStore = useNotificationStore();
    const pageContainerRef = ref<HTMLElement | null>(null);
    const currentTab = ref('list');
    const subNoteType = ref('');
    const items = ref<any[]>([]);
    const loading = ref(false);
    const hasMore = ref(true);
    const clearingNotifications = ref(false);
    const deletingNotifications = ref(false);
    const isLikeMuted = computed(() => false);
    const pendingRowAction = ref<symbol | undefined>(undefined);
    const replyComposer = ref<any>(undefined);
    const deletedRows = new Set<string>();
    const muteChanges = new Map<string, { revision: number; muted: boolean }>();
    let muteRevision = 0;

    const closeRowMenu = vi.fn();
    const closeReplyComposer = vi.fn(() => { replyComposer.value = undefined; });
    const resetTargetLikeState = vi.fn();

    const { result, wrapper } = runComposable(() =>
      useNotificationsFeed({
        router,
        route: router.currentRoute.value,
        authStore: authState as any,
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
        getMuteRevision: () => muteRevision,
        closeRowMenu,
        closeReplyComposer,
        resetTargetLikeState,
        getCurrentCategory: () => getNotificationCategoryForTab(currentTab.value),
        getNote: (item) => getNotificationNote(item, currentTab.value),
        getTarget: (item) => getNotificationTarget(item),
        getMessage: (item) => getNotificationMessage(item),
        getAdditionInfo: (item) => getNotificationAdditionInfo(item),
        getActorUid: (item) => getNotificationActorUid(item, getNotificationCategoryForTab(currentTab.value), authState.user?.uid),
      }),
    );

    return {
      feed: result,
      wrapper,
      router,
      pageContainerRef,
      currentTab,
      subNoteType,
      items,
      loading,
      hasMore,
      deletedRows,
      muteChanges,
      bumpMuteRevision: (key: string, muted: boolean) => {
        muteRevision += 1;
        muteChanges.set(key, { revision: muteRevision, muted });
      },
    };
  }

  it('FEED_SUMMARY_LIMIT = 500 LRU 淘汰与超过 48 字符省略截断', async () => {
    const { feed, wrapper } = await createFeedHarness();
    const longText = '测'.repeat(60);
    helperMocks.loadPublicFeedText.mockResolvedValue(longText);

    // 分两批加载：先填满 500 条并完成摘要回填，再追加 5 条验证按插入序 LRU 淘汰最早 5 条
    const batch1 = Array.from({ length: 500 }, (_, i) => ({
      id: `n-${i}`,
      message: `https://www.coolapk.com/feed/${1000 + i}`,
    }));
    const batch2 = Array.from({ length: 5 }, (_, i) => ({
      id: `n-${500 + i}`,
      message: `https://www.coolapk.com/feed/${1500 + i}`,
    }));
    apiMocks.getNotifications
      .mockResolvedValueOnce({ data: batch1 })
      .mockResolvedValueOnce({ data: batch2 });

    try {
      await feed.fetchNotifications();
      await flushPromises();
      expect(feed.feedSummaries.value.size).toBe(500);

      await feed.loadMore();
      await flushPromises();

      expect(feed.feedSummaries.value.size).toBe(500);
      // 最早的 5 条被淘汰，最新的 5 条保留且截断为 48 字符 + 省略号
      expect(feed.feedSummaries.value.has('1000')).toBe(false);
      expect(feed.feedSummaries.value.has('1004')).toBe(false);
      expect(feed.feedSummaries.value.has('1005')).toBe(true);
      expect(feed.feedSummaries.value.get('1504')).toBe(`${'测'.repeat(48)}…`);
    } finally {
      wrapper.unmount();
    }
  });

  it('muteChanges / muteRevision 竞态防线：请求发出后完成的免打扰修改覆盖旧回包', async () => {
    const { feed, wrapper, items, bumpMuteRevision } = await createFeedHarness();
    const inFlight = deferred<any>();
    apiMocks.getNotifications.mockReturnValueOnce(inFlight.promise);

    try {
      const fetchPromise = feed.fetchNotifications();
      // 请求在途时用户开启了免打扰
      bumpMuteRevision('feed_reply:feed:900', true);
      inFlight.resolve({
        data: [{ id: '1', note_type: 'feed_reply', mute_target_type: 'feed', mute_target_id: '900', disallow_notify: 0 }],
      });
      await fetchPromise;

      expect(items.value[0].disallow_notify).toBe(1);
    } finally {
      wrapper.unmount();
    }
  });

  it('mergeRefreshFirstPage 根据插入前后 scrollHeight 差值补偿 scrollTop，不破坏阅读位置', async () => {
    const { feed, wrapper, pageContainerRef, items } = await createFeedHarness();
    const container = document.createElement('div');
    let currentHeight = 1000;
    Object.defineProperty(container, 'scrollHeight', {
      configurable: true,
      get: () => currentHeight,
    });
    Object.defineProperty(container, 'clientHeight', { configurable: true, value: 400 });
    container.scrollTop = 320;
    pageContainerRef.value = container;

    items.value = [{ id: 'old-1', message: '旧通知' }];
    apiMocks.getNotifications.mockImplementationOnce(async () => {
      currentHeight = 1140; // 插入新通知后高度增加 140px
      return { data: [{ id: 'new-1', message: '新通知' }, { id: 'old-1', message: '旧通知服务端态' }] };
    });

    try {
      await feed.mergeRefreshFirstPage();
      expect(items.value.map((i) => i.id)).toEqual(['new-1', 'old-1']);
      expect(container.scrollTop).toBe(460);
    } finally {
      wrapper.unmount();
    }
  });

  it('handleNotifyClick 覆盖外链、不可解析商品链接（保留未读并提示复制）及兜底 handleAnchorClick', async () => {
    const { feed, wrapper } = await createFeedHarness();
    apiMocks.getProductDetailByName.mockResolvedValue({ data: null });
    helperMocks.handleAnchorClick.mockResolvedValue(true);

    try {
      // 1) 点评邀请中含机主产品名但无法查到商品 ID：阻止落到邀请人 /u/:uid，不调用 handleAnchorClick，弹出复制链接 toast
      const productAnchor = document.createElement('a');
      productAnchor.setAttribute('href', 'https://www.coolapk.com/u/88888');
      productAnchor.textContent = '点击点评';
      const productEvent = new MouseEvent('click', { cancelable: true });
      Object.defineProperty(productEvent, 'target', { value: productAnchor });

      await feed.handleNotifyClick(productEvent, { id: 'p1', note: '亲爱的 Redmi K70 机主，邀请你点评体验' });
      expect(productEvent.defaultPrevented).toBe(true);
      expect(apiMocks.getProductDetailByName).toHaveBeenCalledWith('Redmi K70');
      expect(helperMocks.handleAnchorClick).not.toHaveBeenCalled();
      expect(helperMocks.markNotificationRead).not.toHaveBeenCalled();
      expect(helperMocks.toast).toHaveBeenLastCalledWith(
        '该通知暂无法在客户端打开，可复制其中的链接查看',
        'info',
        4000,
        expect.objectContaining({ label: '复制链接' }),
      );

      // 2) 普通站内非动态链接兜底到 handleAnchorClick 并置读
      const miscAnchor = document.createElement('a');
      miscAnchor.setAttribute('href', '/apk/com.example.app');
      miscAnchor.textContent = '应用链接';
      const miscEvent = new MouseEvent('click', { cancelable: true });
      Object.defineProperty(miscEvent, 'target', { value: miscAnchor });
      await feed.handleNotifyClick(miscEvent, { id: 'a1', note: '应用更新' });
      expect(helperMocks.markNotificationRead).toHaveBeenCalledTimes(1);
    } finally {
      wrapper.unmount();
    }
  });
});

describe('NotificationsPage 模板 ref 绑定、切号 watch 与 KeepAlive 零泄漏验证', () => {
  function createWarmedPinia() {
    const pinia = createPinia();
    setActivePinia(pinia);
    useAppStore(pinia);
    useNotificationStore(pinia);
    return pinia;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    createWarmedPinia();
    const auth = reactiveAuthStore || authState;
    auth.isLoggedIn = true;
    auth.isWebDemo = false;
    auth.user = { uid: '10001' };
    apiMocks.getNotifications.mockImplementation(async (_tab: string, page: number) => ({
      data: page === 1 ? [{ id: '71', target_id: '99', message: '测试通知', fromuid: '20002' }] : [],
    }));
    helperMocks.loadPublicFeedText.mockResolvedValue('');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('模板 ref（pageContainerRef / likeMuteActions / desktopActions / rowMenuElement）正确绑定并响应外部点击与 resize', async () => {
    const pinia = createWarmedPinia();
    const router = makeRouter();
    await router.push('/notifications');
    const wrapper = mount(defineComponent({
      components: { NotificationsPage, KeepAlive },
      template: '<KeepAlive><NotificationsPage /></KeepAlive>',
    }), {
      attachTo: document.body,
      global: {
        plugins: [pinia, router],
        stubs: { AppAvatar: true, AppImage: true, AppButton: true, LoadingState: true, ErrorState: true, EmptyState: true, FeedCommentSection: true },
      },
    });

    try {
      await flushPromises();
      // 验证 pageContainerRef 绑定：切换 tab 时 scrollTop 被重置为 0
      const pageEl = wrapper.get('.page-container').element as HTMLElement;
      pageEl.scrollTop = 260;
      await wrapper.get('.quick-nav-btn.like').trigger('click');
      await flushPromises();
      expect(pageEl.scrollTop).toBe(0);
      await wrapper.get('.notification-list-tab').trigger('click');
      await flushPromises();

      // 打开忽略点赞菜单，点击外部 pointerdown 后关闭（验证 likeMuteActions ref 生效）
      const likeMuteBtn = wrapper.get('.like-mute-trigger');
      await likeMuteBtn.trigger('click');
      expect(likeMuteBtn.attributes('aria-expanded')).toBe('true');

      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      await nextTick();
      expect(likeMuteBtn.attributes('aria-expanded')).toBe('false');

      // 打开桌面更多操作 details，点击外部后关闭（验证 desktopActions ref 生效）
      const details = wrapper.get('details.notification-desktop-actions').element as HTMLDetailsElement;
      details.open = true;
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      await nextTick();
      expect(details.open).toBe(false);

      // 打开行操作菜单，resize 时关闭（验证 rowMenuElement ref 与 resize 监听生效）
      await wrapper.get('.notify-more').trigger('click');
      await flushPromises();
      expect(document.querySelector('.notification-row-menu')).not.toBeNull();

      window.dispatchEvent(new Event('resize'));
      await nextTick();
      expect(document.querySelector('.notification-row-menu')).toBeNull();
    } finally {
      wrapper.unmount();
    }
  });

  it('KeepAlive 多轮失活/重激活与反复挂载卸载无全局监听器及定时器泄漏', async () => {
    const pinia = createWarmedPinia();
    const router = makeRouter();
    await router.push('/notifications');
    const tracker = createResourceTracker();

    try {
      // 1) KeepAlive 5 轮激活/失活后再卸载（模拟真实路由切换离开后销毁）
      const active = ref(true);
      const kaWrapper = mount(defineComponent({
        components: { NotificationsPage, KeepAlive },
        setup: () => ({ active }),
        template: '<KeepAlive><NotificationsPage v-if="active" /></KeepAlive>',
      }), {
        global: {
          plugins: [pinia, router],
          stubs: { AppAvatar: true, AppImage: true, AppButton: true, LoadingState: true, ErrorState: true, EmptyState: true, FeedCommentSection: true },
        },
      });
      await flushPromises();

      for (let i = 0; i < 5; i++) {
        active.value = false;
        await flushPromises();
        // 失活期间 30s 定时器、pointerdown 与通知角标事件必须全部停掉
        expect(tracker.getActiveIntervalCount()).toBe(0);
        expect(tracker.getActiveListeners().filter((l) => l.type === 'pointerdown' || l.type === 'coolapk-notification-count-increased')).toEqual([]);

        active.value = true;
        await flushPromises();
        expect(tracker.getActiveIntervalCount()).toBe(1);
      }

      active.value = false;
      await flushPromises();
      kaWrapper.unmount();
      await flushPromises();

      expect(tracker.getActiveListeners()).toEqual([]);
      expect(tracker.getActiveIntervalCount()).toBe(0);

      // 2) 普通（非 KeepAlive）反复挂载卸载 5 轮零泄漏
      for (let i = 0; i < 5; i++) {
        const w = mount(NotificationsPage, {
          global: {
            plugins: [pinia, router],
            stubs: { AppAvatar: true, AppImage: true, AppButton: true, LoadingState: true, ErrorState: true, EmptyState: true, FeedCommentSection: true },
          },
        });
        await flushPromises();
        w.unmount();
      }

      expect(tracker.getActiveListeners()).toEqual([]);
      expect(tracker.getActiveIntervalCount()).toBe(0);
    } finally {
      tracker.restore();
    }
  });

  it('route.query.tab 变化（同 route.name）与 authStore 切号/登出 watch 正确触发重拉与重置', async () => {
    const pinia = createWarmedPinia();
    const router = makeRouter();
    await router.push('/notifications?tab=list');
    const wrapper = mount(defineComponent({
      components: { NotificationsPage, KeepAlive },
      template: '<KeepAlive><NotificationsPage /></KeepAlive>',
    }), {
      global: {
        plugins: [pinia, router],
        stubs: { AppAvatar: true, AppImage: true, AppButton: true, LoadingState: true, ErrorState: true, EmptyState: true, FeedCommentSection: true },
      },
    });

    try {
      await flushPromises();
      apiMocks.getNotifications.mockClear();

      // 同 route.name 下的 query 变化必须重新加载对应 tab
      await router.push('/notifications?tab=feedLikeList');
      await flushPromises();
      expect(apiMocks.getNotifications).toHaveBeenCalledWith('feedLikeList', 1, '', '', '');
      expect(wrapper.get('.page-title').text()).toBe('收到的赞');

      // 切号（uid 变化）：清空旧数据并以新账号重新拉取
      apiMocks.getNotifications.mockClear();
      apiMocks.getNotifications.mockImplementation(async (_tab: string, page: number) => ({
        data: page === 1 ? [{ id: 'n2', feedTypeName: '动态', likeUsername: '新账号好友' }] : [],
      }));
      reactiveAuthStore!.user = { uid: '20002' };
      await flushPromises();
      expect(apiMocks.getNotifications).toHaveBeenCalledWith('feedLikeList', 1, '', '', '');
      expect(wrapper.text()).toContain('新账号好友');

      // 登出：立即清空列表、不再发请求
      apiMocks.getNotifications.mockClear();
      reactiveAuthStore!.isLoggedIn = false;
      reactiveAuthStore!.user = null;
      await flushPromises();
      expect(apiMocks.getNotifications).not.toHaveBeenCalled();
      expect(wrapper.findAll('.notify-card')).toHaveLength(0);
    } finally {
      wrapper.unmount();
    }
  });
});
