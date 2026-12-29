import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { computed, defineComponent, h, KeepAlive, nextTick, ref } from 'vue';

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
  getTopicHubData: vi.fn(),
  getTopicDetail: vi.fn(),
  getTopicDetailV7: vi.fn(),
  getTopicFeeds: vi.fn(),
  searchByType: vi.fn(),
}));

vi.mock('../../../api/coolapk', () => ({
  CoolapkTauriAPI: apiMocks,
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
  isTauri: () => false,
}));

import TopicsHubPage from '../../TopicsHubPage.vue';
import {
  DEFAULT_LEFT_WIDTH,
  DEFAULT_RIGHT_WIDTH,
  MAX_LEFT_WIDTH,
  MAX_RIGHT_WIDTH,
  MIN_CENTER_WIDTH,
  MIN_LEFT_WIDTH,
  MIN_RIGHT_WIDTH,
  TOPIC_ENTRY_URL,
  findHotCategory,
  getTopicName,
  handleTabsWheel,
  isTopicEntity,
  itemCursor,
  normalizeCategoryList,
  normalizeCategoryText,
  normalizeCursor,
  topicKey,
} from '../topicHubHelpers';
import { useTopicHubLayout } from '../useTopicHubLayout';
import { useTopicHubData } from '../useTopicHubData';
import { useAppStore } from '../../../stores/app';
import { useAuthStore } from '../../../stores/auth';
import { useSettingsStore } from '../../../stores/settings';
import { useTopicHubStore } from '../../../stores/topicHub';

function captureFlag(options?: boolean | AddEventListenerOptions): boolean {
  if (typeof options === 'boolean') return options;
  return Boolean(options?.capture);
}

function createResourceTracker() {
  const activeListeners = new Map<string, { target: string; type: string; count: number }>();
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
    delta: 1 | -1,
    target: string,
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions,
  ) => {
    if (!listener) return;
    const key = `${target}:${type}:${getId(listener)}:${captureFlag(options)}`;
    const existing = activeListeners.get(key);
    const count = (existing?.count || 0) + delta;
    if (count > 0) activeListeners.set(key, { target, type, count });
    else activeListeners.delete(key);
  };

  const winAdd = vi.spyOn(window, 'addEventListener').mockImplementation((t, l, o) => {
    track(1, 'window', t, l, o);
    return origWinAdd(t, l, o);
  });
  const winRem = vi.spyOn(window, 'removeEventListener').mockImplementation((t, l, o) => {
    track(-1, 'window', t, l, o);
    return origWinRemove(t, l, o);
  });
  const docAdd = vi.spyOn(document, 'addEventListener').mockImplementation((t, l, o) => {
    track(1, 'document', t, l, o);
    return origDocAdd(t, l, o);
  });
  const docRem = vi.spyOn(document, 'removeEventListener').mockImplementation((t, l, o) => {
    track(-1, 'document', t, l, o);
    return origDocRemove(t, l, o);
  });

  const activeTimeouts = new Map<unknown, { ms?: number; stack: string }>();
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  const setToSpy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: TimerHandler, ms?: number, ...args: any[]) => {
    let id: unknown;
    const stack = (new Error().stack || '').split('\n').slice(1, 5).join(' | ');
    const wrapped = typeof fn === 'function'
      ? (...cbArgs: any[]) => {
          activeTimeouts.delete(id);
          return fn(...cbArgs);
        }
      : fn;
    id = origSetTimeout(wrapped, ms, ...args);
    activeTimeouts.set(id, { ms, stack });
    return id;
  }) as unknown as typeof setTimeout);
  const clrToSpy = vi.spyOn(globalThis, 'clearTimeout').mockImplementation(((id?: any) => {
    if (id !== undefined) activeTimeouts.delete(id);
    return origClearTimeout(id);
  }) as typeof clearTimeout);

  let activeResizeObservers = 0;
  const OrigRO = globalThis.ResizeObserver;
  class TrackedResizeObserver {
    observe = vi.fn(() => { activeResizeObservers += 1; });
    unobserve = vi.fn();
    disconnect = vi.fn(() => { activeResizeObservers = Math.max(0, activeResizeObservers - 1); });
    constructor(_cb: ResizeObserverCallback) {}
  }
  (globalThis as any).ResizeObserver = TrackedResizeObserver;

  return {
    getActiveListeners: () => [...activeListeners.values()],
    getActiveTimeoutCount: () => [...activeTimeouts.values()].filter((t) => !t.stack.includes('StorageImpl.setItem')).length,
    getActiveTimeouts: () => [...activeTimeouts.values()].filter((t) => !t.stack.includes('StorageImpl.setItem')),
    getActiveResizeObserverCount: () => activeResizeObservers,
    restore() {
      winAdd.mockRestore();
      winRem.mockRestore();
      docAdd.mockRestore();
      docRem.mockRestore();
      setToSpy.mockRestore();
      clrToSpy.mockRestore();
      (globalThis as any).ResizeObserver = OrigRO;
    },
  };
}

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/topics', name: 'Topics', component: TopicsHubPage },
      { path: '/messages', name: 'Messages', component: { template: '<div />' } },
      { path: '/search', name: 'Search', component: { template: '<div />' } },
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

describe('topicHubHelpers 纯函数边界测试', () => {
  it('导出布局常量与入口 URL 正确', () => {
    expect(TOPIC_ENTRY_URL).toBe('/page?url=V11_VERTICAL_TOPIC');
    expect([DEFAULT_LEFT_WIDTH, MIN_LEFT_WIDTH, MAX_LEFT_WIDTH]).toEqual([300, 220, 480]);
    expect([DEFAULT_RIGHT_WIDTH, MIN_RIGHT_WIDTH, MAX_RIGHT_WIDTH]).toEqual([380, 280, 640]);
    expect(MIN_CENTER_WIDTH).toBe(480);
  });

  it('handleTabsWheel 仅在横向溢出且纵向滚轮占主导时横向滚动', () => {
    const el = document.createElement('div');
    Object.defineProperties(el, {
      scrollWidth: { configurable: true, value: 400 },
      clientWidth: { configurable: true, value: 200 },
    });
    el.scrollLeft = 10;

    handleTabsWheel({ currentTarget: el, deltaY: 50, deltaX: 5 } as unknown as WheelEvent);
    expect(el.scrollLeft).toBe(60);

    // 横向滚轮更大时不改写 scrollLeft
    handleTabsWheel({ currentTarget: el, deltaY: 5, deltaX: 40 } as unknown as WheelEvent);
    expect(el.scrollLeft).toBe(60);

    // 无横向溢出时忽略
    Object.defineProperty(el, 'scrollWidth', { configurable: true, value: 200 });
    handleTabsWheel({ currentTarget: el, deltaY: 50, deltaX: 0 } as unknown as WheelEvent);
    expect(el.scrollLeft).toBe(60);
  });

  it('getTopicName / topicKey / isTopicEntity / cursor / category 归一化边界', () => {
    expect(getTopicName(null)).toBe('');
    expect(getTopicName({ title: '#酷安数码#' })).toBe('酷安数码');
    expect(getTopicName({ tag: '#AI工具#' })).toBe('AI工具');
    expect(topicKey({ tag: '#  HelloWorld #' })).toBe('helloworld');

    expect(normalizeCategoryText(undefined)).toBe('');
    expect(normalizeCategoryText(123)).toBe('123');
    expect(normalizeCursor(0)).toBe('0');
    expect(itemCursor({ entityId: ' 99 ' })).toBe('99');
    expect(itemCursor({ id: 88 })).toBe('88');

    expect(isTopicEntity(null)).toBe(false);
    expect(isTopicEntity({ entityType: 'topic' })).toBe(true);
    expect(isTopicEntity({ entityType: 'tag' })).toBe(true);
    expect(isTopicEntity({ title: '小米', follower_num: 100 })).toBe(true);
    expect(isTopicEntity({ title: '仅有标题无元数据' })).toBe(false);

    const listFromEntities = normalizeCategoryList({
      entities: [
        { id: '1', title: '今日热门', extraData: { url: '/page?url=HOT_TODAY' } },
        { id: '2', title: '热门', url: '/page?url=HOT' },
        { id: '3', title: '无链接' },
      ],
    });
    expect(listFromEntities).toEqual([
      { key: '1', title: '今日热门', url: '/page?url=HOT_TODAY' },
      { key: '2', title: '热门', url: '/page?url=HOT' },
    ]);
    // 精确匹配“热门”优先于包含“热门”
    expect(findHotCategory(listFromEntities)?.url).toBe('/page?url=HOT');
    expect(findHotCategory([{ key: '1', title: '今日热门', url: '/a' }])?.url).toBe('/a');
    expect(findHotCategory([{ key: '1', title: '数码', url: '/b' }])).toBeUndefined();
  });
});

describe('useTopicHubLayout 响应式断点、拖拽持久化、浮层与 Esc 快捷键', () => {
  const originalWidth = window.innerWidth;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    setActivePinia(createPinia());
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1400 });
  });

  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth });
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    vi.restoreAllMocks();
  });

  async function createLayoutHarness(initialPath = '/topics') {
    const router = makeRouter();
    await router.push(initialPath);
    const settingsStore = useSettingsStore();
    settingsStore.settings.desktopCommentsOnRight = true;
    const appStore = useAppStore();
    const viewMode = ref<'grid' | 'split'>('split');
    const activeTopicTag = ref('酷安热议');
    const readingHidden = ref(false);
    const onBackToGrid = vi.fn();

    const { result, wrapper } = runComposable(() =>
      useTopicHubLayout({
        route: router.currentRoute.value,
        settingsStore,
        appStore,
        viewMode: computed(() => viewMode.value),
        activeTopicTag: computed(() => activeTopicTag.value),
        readingNavigation: { hidden: readingHidden },
        onBackToGrid,
      }),
    );

    return { layout: result, wrapper, router, settingsStore, appStore, viewMode, activeTopicTag, readingHidden, onBackToGrid };
  }

  it('3/2/1 栏断点边界、availableRightWidth 收敛与 readingHidden 自动关闭浮层', async () => {
    const { layout, wrapper, readingHidden, activeTopicTag } = await createLayoutHarness();
    try {
      // 1400px 三栏模式：availableRightWidth = 1400 - 300 - 480 = 620
      expect(layout.isThreeColumnMode.value).toBe(true);
      expect(layout.activeColumnCount.value).toBe(3);
      expect(layout.showRightAsidePanel.value).toBe(true);
      expect(layout.availableRightWidth.value).toBe(620);

      // 1149px 双栏模式
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1149 });
      layout.handleResize();
      expect(layout.isTwoColumnMode.value).toBe(true);
      expect(layout.isThreeColumnMode.value).toBe(false);
      expect(layout.showLeftSidebarActual.value).toBe(true);
      expect(layout.activeColumnCount.value).toBe(2);

      // 767px 单栏模式 + 阅读隐藏自动收起子话题浮层
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 767 });
      layout.handleResize();
      expect(layout.isOneColumnMode.value).toBe(true);
      expect(layout.showLeftSidebarActual.value).toBe(false);
      expect(layout.activeColumnCount.value).toBe(1);

      layout.isMobileSubtopicPickerOpen.value = true;
      readingHidden.value = true;
      await nextTick();
      expect(layout.topicReadingHidden.value).toBe(true);
      expect(layout.isMobileSubtopicPickerOpen.value).toBe(false);

      // 切换 activeTopicTag 时 topicGlassJoined 复位为 false
      layout.topicGlassJoined.value = true;
      activeTopicTag.value = '新话题';
      await nextTick();
      expect(layout.topicGlassJoined.value).toBe(false);
    } finally {
      wrapper.unmount();
    }
  });

  it('左侧栏宽度拖拽（clamp 220..480）、持久化、重置及监听器对称清理', async () => {
    const tracker = createResourceTracker();
    const { layout, wrapper } = await createLayoutHarness();
    try {
      layout.startResizeLeft({ clientX: 300 } as MouseEvent);
      expect(document.body.style.cursor).toBe('col-resize');

      // 拖到超过上限，应 clamp 到 MAX_LEFT_WIDTH (480)
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 800 }));
      expect(layout.leftSidebarWidth.value).toBe(MAX_LEFT_WIDTH);

      // 拖到低于下限，应 clamp 到 MIN_LEFT_WIDTH (220)
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 50 }));
      expect(layout.leftSidebarWidth.value).toBe(MIN_LEFT_WIDTH);

      // 正常停留 360 后松手持久化并解绑 mousemove/mouseup
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 360 }));
      window.dispatchEvent(new MouseEvent('mouseup'));
      expect(layout.leftSidebarWidth.value).toBe(360);
      expect(localStorage.getItem('coolapk_topic_hub_left_width')).toBe('360');
      expect(document.body.style.cursor).toBe('');
      expect(tracker.getActiveListeners().filter((l) => l.type === 'mousemove' || l.type === 'mouseup')).toEqual([]);

      layout.toggleLeftSidebar();
      expect(localStorage.getItem('coolapk_topic_hub_left_collapsed')).toBe('1');
      layout.resetLeftWidth();
      expect(layout.leftSidebarWidth.value).toBe(DEFAULT_LEFT_WIDTH);

      // loadPersistedSettings 校验边界值
      localStorage.setItem('coolapk_topic_hub_left_width', '9999');
      layout.leftSidebarWidth.value = 310;
      layout.loadPersistedSettings();
      expect(layout.leftSidebarWidth.value).toBe(310);

      localStorage.setItem('coolapk_topic_hub_left_width', '400');
      layout.loadPersistedSettings();
      expect(layout.leftSidebarWidth.value).toBe(400);
    } finally {
      wrapper.unmount();
      tracker.restore();
    }
  });

  it('Esc 键在打开发布弹窗时跳过，打开子话题下拉时优先收起浮层，否则返回大网格', async () => {
    const { layout, wrapper, appStore, onBackToGrid } = await createLayoutHarness('/topics');
    try {
      // 发布弹窗打开时 Esc 忽略
      appStore.isPublishOpen = true;
      layout.handleGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(onBackToGrid).not.toHaveBeenCalled();
      appStore.isPublishOpen = false;

      // 子话题下拉打开时优先收起浮层而不退出分屏
      layout.isMobileSubtopicPickerOpen.value = true;
      layout.handleGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(layout.isMobileSubtopicPickerOpen.value).toBe(false);
      expect(onBackToGrid).not.toHaveBeenCalled();

      // 再次按 Esc 返回大网格
      layout.handleGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(onBackToGrid).toHaveBeenCalledTimes(1);

      // 点击外部关闭浮层
      const catEl = document.createElement('div');
      const subEl = document.createElement('div');
      layout.categoryPickerRef.value = catEl;
      layout.subtopicPickerRef.value = subEl;
      layout.isCategoryPickerOpen.value = true;
      layout.isMobileSubtopicPickerOpen.value = true;
      layout.handleClickOutside({ target: document.body } as unknown as MouseEvent);
      expect(layout.isCategoryPickerOpen.value).toBe(false);
      expect(layout.isMobileSubtopicPickerOpen.value).toBe(false);
    } finally {
      wrapper.unmount();
    }
  });
});

describe('useTopicHubData 切栏竞态、默认热门、流水线预取与 FLIP 清理', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    setActivePinia(createPinia());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function createDataHarness(initialPath = '/topics') {
    const router = makeRouter();
    await router.push(initialPath);
    const settingsStore = useSettingsStore();
    const topicHubStore = useTopicHubStore();
    const viewMode = computed(() => topicHubStore.viewMode);
    const activeTopicTag = computed(() => topicHubStore.activeTopicTag);
    const showLeftSidebarActual = computed(() => true);
    const isThreeColumnMode = computed(() => true);
    const isRightAsideUserClosed = ref(false);
    const isCategoryPickerOpen = ref(false);
    const isMobileSubtopicPickerOpen = ref(false);

    const { result, wrapper } = runComposable(() =>
      useTopicHubData({
        route: router.currentRoute.value,
        router,
        settingsStore,
        topicHubStore,
        viewMode,
        activeTopicTag,
        showLeftSidebarActual,
        isThreeColumnMode,
        isRightAsideUserClosed,
        isCategoryPickerOpen,
        isMobileSubtopicPickerOpen,
      }),
    );

    return { data: result, wrapper, router, topicHubStore };
  }

  it('入口数据默认选中“热门”栏目并自动二次拉取对应列表', async () => {
    const { data, wrapper } = await createDataHarness();
    apiMocks.getTopicHubData
      .mockResolvedValueOnce({
        tabs: [
          { id: '1', title: '数码', url: '/page?url=DIGITAL' },
          { id: '2', title: '热门', url: '/page?url=HOT' },
        ],
        selectedUrl: '/page?url=DIGITAL',
        data: [],
      })
      .mockResolvedValueOnce({
        data: [{ id: 'h1', entityType: 'topic', title: '热门话题1' }],
      });

    try {
      await data.fetchTopicData(TOPIC_ENTRY_URL, false);
      expect(data.activeCategoryUrl.value).toBe('/page?url=HOT');
      expect(data.currentCategoryTitle.value).toBe('热门');
      expect(apiMocks.getTopicHubData).toHaveBeenNthCalledWith(2, '/page?url=HOT', 1, '', '');
      expect(data.rawTopicItems.value.map((t) => t.title)).toEqual(['热门话题1']);
    } finally {
      wrapper.unmount();
    }
  });

  it('topicRequestGeneration 切栏竞态：旧栏目延迟响应被丢弃，不污染新栏目', async () => {
    const { data, wrapper } = await createDataHarness();
    const slowA = deferred<any>();
    const fastB = deferred<any>();

    apiMocks.getTopicHubData
      .mockReturnValueOnce(slowA.promise)
      .mockReturnValueOnce(fastB.promise);

    try {
      data.switchCategory({ key: 'a', title: '栏目A', url: '/page?url=A' });
      data.switchCategory({ key: 'b', title: '栏目B', url: '/page?url=B' });

      fastB.resolve({ data: [{ id: 'b1', entityType: 'topic', title: 'B话题' }] });
      await flushPromises();
      expect(data.rawTopicItems.value.map((t) => t.title)).toEqual(['B话题']);
      expect(data.loading.value).toBe(false);

      // 迟到的 A 响应到达后必须被彻底忽略
      slowA.resolve({ data: [{ id: 'a1', entityType: 'topic', title: 'A过期话题' }] });
      await flushPromises();
      expect(data.rawTopicItems.value.map((t) => t.title)).toEqual(['B话题']);
      expect(data.activeCategoryUrl.value).toBe('/page?url=B');
    } finally {
      wrapper.unmount();
    }
  });

  it('流水线预取在 page <= 4 且 < 80 条时持续预取并按 topicKey 去重', async () => {
    const { data, wrapper } = await createDataHarness();
    apiMocks.getTopicHubData.mockImplementation(async (_url: string, p: number) => ({
      data: Array.from({ length: 10 }, (_, idx) => ({
        id: `p${p}-${idx}`,
        entityType: 'topic',
        // 故意在第 2 页放一条与第 1 页重名的条目验证去重
        title: p === 2 && idx === 0 ? '话题-1-0' : `话题-${p}-${idx}`,
      })),
      lastItem: `cursor-${p}`,
    }));

    try {
      await data.fetchTopicData('/page?url=TECH', false);
      // page=1 -> page=2 -> page=3 -> page=4（进入第 5 页前因 page=5 > 4 停止）
      expect(apiMocks.getTopicHubData).toHaveBeenCalledTimes(4);
      expect(data.page.value).toBe(5);
      // 共 40 条去掉 1 条重复 = 39 条
      expect(data.rawTopicItems.value).toHaveLength(39);
    } finally {
      wrapper.unmount();
    }
  });

  it('handleOpenTopic 触发 FLIP ghostStyle 计算并由 disposeTopicHubData 清理全部定时器', async () => {
    vi.useFakeTimers();
    const tracker = createResourceTracker();
    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });

    const { data, wrapper } = await createDataHarness('/topics');
    try {
      const cardEl = document.createElement('div');
      vi.spyOn(cardEl, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 120, 200, 80));
      const targetEl = document.createElement('div');
      vi.spyOn(targetEl, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 60, 260, 56));
      const topic = { id: 't1', title: '酷安话题', logo: 'https://a/b.png' };
      data.setSubtopicItemRef(targetEl, topic);

      data.handleOpenTopic(topic, { currentTarget: cardEl } as unknown as MouseEvent);
      expect(data.ghostData.value?.title).toBe('酷安话题');
      expect(data.ghostStyle.value.opacity).toBe(1);

      await nextTick();
      // 触发 FLIP rAF
      for (const cb of rafCallbacks.splice(0)) cb(16);
      expect(data.ghostData.value?.isAnimating).toBe(true);
      expect(data.ghostStyle.value.opacity).toBe(0);
      expect(String(data.ghostStyle.value.transform)).toContain('translate3d(-90px, -60px, 0)');

      // 卸载前清理全部定时器，零残留
      data.disposeTopicHubData();
      expect(tracker.getActiveTimeoutCount()).toBe(0);
    } finally {
      rafSpy.mockRestore();
      wrapper.unmount();
      tracker.restore();
    }
  });
});

describe('TopicsHubPage 模板 ref、KeepAlive 生命周期与零泄漏验证', () => {
  function createWarmedPinia() {
    const pinia = createPinia();
    setActivePinia(pinia);
    useAppStore(pinia);
    useAuthStore(pinia);
    useSettingsStore(pinia);
    useTopicHubStore(pinia);
    return pinia;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    createWarmedPinia();
    apiMocks.getTopicHubData.mockResolvedValue({
      tabs: [{ id: '1', title: '热门', url: '/page?url=HOT' }],
      selectedUrl: '/page?url=HOT',
      data: [{ id: 't1', entityType: 'topic', title: '好物安利' }],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('模板 ref（pageRootRef / categoryPickerRef / subtopicPickerRef / sidebarSubtopicsListRef / topicPageRef）正确绑定', async () => {
    const pinia = createWarmedPinia();
    const router = makeRouter();
    const previousWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1400 });
    await router.push('/topics');

    const focusSearchSpy = vi.fn();
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(16);
      return 0;
    });
    const wrapper = mount(TopicsHubPage, {
      attachTo: document.body,
      global: {
        plugins: [pinia, router],
        stubs: {
          TopicPage: defineComponent({
            name: 'TopicPage',
            props: ['tagParam', 'embedded', 'searchInToolbar', 'readingNavigationHidden', 'disableInlineComments', 'activeFeedId'],
            setup(_, { expose }) {
              expose({ focusSearch: focusSearchSpy });
              return () => h('div', { class: 'topic-page-stub' });
            },
          }),
          TopicFeedCommentAside: true,
          AppImage: true,
        },
      },
    });

    try {
      await flushPromises();
      // 点击卡片进入分屏，验证 categoryPickerRef 外部点击关闭浮层与 sidebarSubtopicsListRef 存在
      await wrapper.get('.topic-card').trigger('click');
      await flushPromises();
      await wrapper.get('.category-dropdown-btn').trigger('click');
      expect(wrapper.find('.category-picker-popover').exists()).toBe(true);
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await nextTick();
      expect(wrapper.find('.category-picker-popover').exists()).toBe(false);
      expect(wrapper.find('.sidebar-subtopics-list').exists()).toBe(true);

      // 切到单栏，验证 subtopicPickerRef 外部点击关闭与 topicPageRef.focusSearch() 转发
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
      window.dispatchEvent(new Event('resize'));
      await nextTick();

      await wrapper.get('.mobile-subtopic-btn').trigger('click');
      expect(wrapper.find('.mobile-picker-popover').exists()).toBe(true);
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await nextTick();
      expect(wrapper.find('.mobile-picker-popover').exists()).toBe(false);

      await wrapper.get('.btn-topic-search').trigger('click');
      expect(focusSearchSpy).toHaveBeenCalledTimes(1);
    } finally {
      wrapper.unmount();
      rafSpy.mockRestore();
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: previousWidth });
    }
  });

  it('KeepAlive 失活复位 createTopicOpen、重激活同步设置，反复挂载卸载零全局监听/定时器/ResizeObserver 泄漏', async () => {
    const pinia = createWarmedPinia();
    const router = makeRouter();
    await router.push('/topics');
    const authStore = useAuthStore(pinia);
    authStore.isLoggedIn = true;
    const settingsStore = useSettingsStore(pinia);
    // 先预热 stores 再启动监听器追踪，精准审计页面组件自身监听器配对
    const tracker = createResourceTracker();

    try {
      const active = ref(true);
      const kaWrapper = mount(defineComponent({
        components: { TopicsHubPage, KeepAlive },
        setup: () => ({ active }),
        template: '<KeepAlive><TopicsHubPage v-if="active" /></KeepAlive>',
      }), {
        global: {
          plugins: [pinia, router],
          stubs: {
            CreateTopicDialog: { template: '<div class="create-dialog-stub" />' },
            TopicPage: true,
            TopicFeedCommentAside: true,
            AppImage: true,
          },
        },
      });
      await flushPromises();

      // 打开创建话题弹窗，失活后必须自动复位关闭
      await kaWrapper.get('.create-topic-action').trigger('click');
      expect(kaWrapper.find('.create-dialog-stub').exists()).toBe(true);

      for (let i = 0; i < 4; i++) {
        active.value = false;
        await flushPromises();
        settingsStore.settings.desktopCommentsOnRight = i % 2 === 0;
        active.value = true;
        await flushPromises();
        expect(kaWrapper.find('.create-dialog-stub').exists()).toBe(false);
      }

      kaWrapper.unmount();
      await flushPromises();

      expect(tracker.getActiveListeners()).toEqual([]);
      expect(tracker.getActiveResizeObserverCount()).toBe(0);
      expect(tracker.getActiveTimeouts()).toEqual([]);

      // 反复挂载 -> 进分屏 -> 卸载 5 轮零泄漏（先让 rAF 同步执行以避开 jsdom 内部 16ms rAF 模拟定时器，验证组件自身 subtopicScrollTimers 与监听器完全清理）
      const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
        cb(16);
        return 0;
      });
      try {
        for (let i = 0; i < 5; i++) {
          useTopicHubStore(pinia).closeTopicSplit();
          await router.push('/topics');
          const w = mount(TopicsHubPage, {
            global: {
              plugins: [pinia, router],
              stubs: { TopicPage: true, TopicFeedCommentAside: true, AppImage: true },
            },
          });
          await flushPromises();
          await w.get('.topic-card').trigger('click');
          await flushPromises();
          w.unmount();
        }
      } finally {
        rafSpy.mockRestore();
      }

      expect(tracker.getActiveListeners()).toEqual([]);
      expect(tracker.getActiveResizeObserverCount()).toBe(0);
      expect(tracker.getActiveTimeouts()).toEqual([]);
    } finally {
      tracker.restore();
    }
  });
});
