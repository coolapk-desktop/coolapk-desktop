import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { computed, defineComponent, h, KeepAlive, nextTick, reactive, ref } from 'vue';

const apiMocks = vi.hoisted(() => ({
  openUrl: vi.fn(),
  getTabConfig: vi.fn(),
  getDiscoveryPageData: vi.fn(),
  getProductCategoryList: vi.fn(),
  getProductList: vi.fn(),
  getBoardFeeds: vi.fn(),
  getTopicFeeds: vi.fn(),
  getIndexV8EntitiesPaged: vi.fn(),
  getFollowingFeeds: vi.fn(),
  getHeadlineFeeds: vi.fn(),
  getHotSearchKeywords: vi.fn().mockResolvedValue([]),
}));

vi.mock('../../../api/coolapk', () => ({
  CoolapkTauriAPI: apiMocks,
}));

import HomeTabPanel from '../../HomeTabPanel.vue';
import {
  extractHeadlineUserItems,
  findDefaultHeadlineSubPage,
  formatDyhCount,
  getFeedEntityId,
  getHeadlineUserName,
  getHeadlineUserVerify,
  getTabKey,
  isAnswerHomeItem,
  isHeadlineConfigTab,
  isHeadlineFeedSubChannel,
  isHotConfigTab,
  isNewsConfigTab,
  isQuestionHomeItem,
  isRatingHomeItem,
  navigateHomePageEntity,
  normalizeHeadlinePageUrl,
  normalizeSubChannelUrl,
  openHomePageEntity,
  resolveHeadlineSubChannelIcon,
} from '../homeTabHelpers';
import { useHomeReadingMotion } from '../useHomeReadingMotion';
import { useHomeTabSwipe } from '../useHomeTabSwipe';
import { useHomeSubChannels } from '../useHomeSubChannels';
import { useHomeFeedLoader } from '../useHomeFeedLoader';
import type { ConfigPageTab } from '../../../types/settings';
import type { DiscoveryEntity } from '../../../types/discovery';
import { useSettingsStore } from '../../../stores/settings';
import { HOME_TAB_REFRESH_EVENT, HOME_TAB_SCROLL_TOP_EVENT } from '../../../utils/homeTab';

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/page', component: { template: '<div />' } },
      { path: '/search', component: { template: '<div />' } },
      { path: '/user/:uid', component: { template: '<div />' } },
      { path: '/feed/:id', component: { template: '<div />' } },
      { path: '/app/:id', component: { template: '<div />' } },
      { path: '/product/:id', component: { template: '<div />' } },
      { path: '/topic/:tag', component: { template: '<div />' } },
      { path: '/dyh/:id', component: { template: '<div />' } },
      { path: '/live/:id', component: { template: '<div />' } },
      { path: '/secondhand', component: { template: '<div />' } },
    ],
  });
}

function captureFlag(options?: boolean | AddEventListenerOptions): boolean {
  if (typeof options === 'boolean') return options;
  return Boolean(options?.capture);
}

function createGlobalListenerTracker() {
  // 按 DOM EventTarget 规范：同一 (target, type, listener, capture) 重复注册幂等，仅保留一条记录。
  const active = new Map<string, { target: string; type: string }>();
  const origWinAdd = window.addEventListener.bind(window);
  const origWinRemove = window.removeEventListener.bind(window);
  const origDocAdd = document.addEventListener.bind(document);
  const origDocRemove = document.removeEventListener.bind(document);
  const ids = new WeakMap<EventListenerOrEventListenerObject, number>();
  let seq = 1;
  const getId = (fn: EventListenerOrEventListenerObject) => {
    let id = ids.get(fn);
    if (!id) {
      id = seq++;
      ids.set(fn, id);
    }
    return id;
  };
  const onAdd = (target: string, type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) => {
    if (!listener) return;
    const key = `${target}:${type}:${getId(listener)}:${captureFlag(options)}`;
    active.set(key, { target, type });
  };
  const onRemove = (target: string, type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions) => {
    if (!listener) return;
    const key = `${target}:${type}:${getId(listener)}:${captureFlag(options)}`;
    active.delete(key);
  };

  const winAdd = vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
    onAdd('window', type, listener, options);
    return origWinAdd(type, listener, options);
  });
  const winRem = vi.spyOn(window, 'removeEventListener').mockImplementation((type, listener, options) => {
    onRemove('window', type, listener, options);
    return origWinRemove(type, listener, options);
  });
  const docAdd = vi.spyOn(document, 'addEventListener').mockImplementation((type, listener, options) => {
    onAdd('document', type, listener, options);
    return origDocAdd(type, listener, options);
  });
  const docRem = vi.spyOn(document, 'removeEventListener').mockImplementation((type, listener, options) => {
    onRemove('document', type, listener, options);
    return origDocRemove(type, listener, options);
  });

  return {
    getActive: () => [...active.values()].map((item) => ({ ...item })),
    restore() {
      winAdd.mockRestore();
      winRem.mockRestore();
      docAdd.mockRestore();
      docRem.mockRestore();
    },
  };
}

describe('homeTabHelpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('正确解析 Tab 标识、类型判断与实体 ID', () => {
    expect(getTabKey({ title: '头条', page_name: 'V9_HOME_TAB_HEADLINE', url: '/main/headline' })).toBe('V9_HOME_TAB_HEADLINE');
    expect(getTabKey({ title: '自定', page_name: '', url: '/custom' })).toBe('/custom');
    expect(getTabKey({ id: 99, title: '编号', page_name: '', url: '' })).toBe('99');
    expect(getTabKey({ title: '纯标题', page_name: '', url: '' })).toBe('纯标题');

    expect(isHeadlineConfigTab({ title: '头条', page_name: '', url: '' })).toBe(true);
    expect(isHeadlineFeedSubChannel('/feed/digestList?type=vote')).toBe(true);
    expect(isHeadlineFeedSubChannel('/page?url=worth')).toBe(false);
    expect(isHotConfigTab({ title: '榜单', page_name: '', url: '/page?url=V9_HOME_TAB_RANKING' })).toBe(true);
    expect(isNewsConfigTab({ title: '快讯', page_name: '', url: '' })).toBe(true);

    expect(getFeedEntityId({ entityId: ' 123 ' })).toBe('123');
    expect(getFeedEntityId({ entity_id: 456 })).toBe('456');
    expect(getFeedEntityId({ id: 789 })).toBe('789');
    expect(getFeedEntityId(null)).toBe('');
  });

  it('解析头条子栏目图标、URL 归一化与用户排行榜提取', () => {
    expect(resolveHeadlineSubChannelIcon({ icon: 'fa-star' })).toBe('fas fa-star');
    expect(resolveHeadlineSubChannelIcon({ title: '人工智能' })).toBe('fas fa-robot');
    expect(resolveHeadlineSubChannelIcon({ title: '酷安活动' })).toBe('fas fa-gift');
    expect(resolveHeadlineSubChannelIcon({ title: '摄影精选' })).toBe('fas fa-camera');
    expect(resolveHeadlineSubChannelIcon({ title: '热闻速递' })).toBe('fas fa-newspaper');
    expect(resolveHeadlineSubChannelIcon({ title: '值得看' })).toBe('fas fa-check-circle');
    expect(resolveHeadlineSubChannelIcon({ title: '其他频道' })).toBe('fas fa-layer-group');

    expect(normalizeHeadlinePageUrl('https://www.coolapk.com/page?url=%2Ffeed%2Flist&foo=1')).toBe('/feed/list');
    expect(normalizeHeadlinePageUrl('/page?url=%E0%A4%A')).toBe('%E0%A4%A');
    expect(normalizeSubChannelUrl('https://api.coolapk.com/feed/digestList?a=1')).toBe('/feed/digestList?a=1');
    expect(normalizeSubChannelUrl('https://example.com/news')).toBe('https://example.com/news');

    expect(findDefaultHeadlineSubPage([
      {
        entityTemplate: 'iconTabLinkGridCard',
        entities: [
          { title: '图文', url: '/page?url=pic' },
          { title: '全部', url: '/page?url=all' },
        ],
      },
    ])).toBe('/page?url=all');

    const extracted = extractHeadlineUserItems([
      { entityType: 'feed', uid: '1', username: '动态不进榜' },
      { entityType: 'user', uid: '42', username: '酷友A', url: '/u/42' },
      {
        entityType: 'card',
        entities: [{ entity_type: 'user', user_id: '99', username: '酷友B' }],
      },
    ]);
    expect(extracted).toHaveLength(2);
    expect(extracted[0]).toMatchObject({ uid: '42', url: '#/user/42' });
    expect(extracted[1]).toMatchObject({ uid: '99', url: '#/user/99' });

    expect(getHeadlineUserName({ displayUsername: ' 展示名 ' })).toBe('展示名');
    expect(getHeadlineUserName({})).toBe('酷友');
    expect(getHeadlineUserVerify({ verify_label: '酷安认证：数码博主' })).toBe('数码博主');
    expect(formatDyhCount(9999)).toBe('9999');
    expect(formatDyhCount(12500)).toBe('1.3万');
  });

  it('准确区分问答回答、问题、评分与实体路由跳转', async () => {
    expect(isAnswerHomeItem({ feedType: 'question', answerId: '1', message: '我是问题' })).toBe(false);
    expect(isAnswerHomeItem({ feedType: 'answer', id: '2', message: '我是回答', question_title: '问题标题' })).toBe(true);
    expect(isQuestionHomeItem({ feedType: 'question', id: '3', message_title: '如何选择' })).toBe(true);
    expect(isRatingHomeItem({ feedType: 'rating', id: '4', message: '评分动态' })).toBe(true);

    const router = makeRouter();
    await router.push('/');

    navigateHomePageEntity(router, '#/user/123', '用户');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/user/123');

    navigateHomePageEntity(router, '/product/5458', '手机');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/product/5458');

    // 非数字 ID 的 /product/ 列表路径不能误入产品详情，应走 discovery /page
    navigateHomePageEntity(router, '#/product/releasedProductList?category=phone', '上市新机');
    await flushPromises();
    expect(router.currentRoute.value).toMatchObject({
      path: '/page',
      query: { url: '#/product/releasedProductList?category=phone', title: '上市新机', renderer: 'discovery' },
    });

    navigateHomePageEntity(router, '/live/detail?id=9', '直播详情');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/page');

    navigateHomePageEntity(router, '/live/99', '直播间');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/live/99');

    openHomePageEntity(router, { url: 'https://example.com/ext', title: '外链' } as DiscoveryEntity, 'system');
    expect(apiMocks.openUrl).toHaveBeenCalledWith('https://example.com/ext', 'system');
  });
});

describe('useHomeReadingMotion', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    document.documentElement.removeAttribute('data-reduce-motion');
    vi.restoreAllMocks();
  });

  it('在 flush: pre/post 阶段执行热榜吸顶栏与关注列 FLIP 动画，并响应失活与 reset', async () => {
    const shell = document.createElement('div');
    shell.className = 'app-shell has-home-navigation';
    const col = document.createElement('div');
    const hotEl = document.createElement('div');
    shell.append(col, hotEl);
    document.body.appendChild(shell);

    const animateCol = vi.fn(() => ({ cancel: vi.fn(), onfinish: null, oncancel: null } as unknown as Animation));
    const animateHot = vi.fn(() => ({ cancel: vi.fn(), onfinish: null, oncancel: null } as unknown as Animation));
    col.animate = animateCol;
    hotEl.animate = animateHot;

    let currentTop = 88;
    vi.spyOn(hotEl, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, currentTop, 390, 44));
    let currentPad = 88;
    const origGetComputedStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element) => {
      const style = origGetComputedStyle(el);
      if (el === col) {
        return new Proxy(style, {
          get(target, prop) {
            if (prop === 'paddingTop') return `${currentPad}px`;
            if (prop === 'transform') return 'none';
            return Reflect.get(target, prop);
          },
        });
      }
      return style;
    });

    const hidden = ref(false);
    const isHot = ref(true);
    const hotFixed = ref(true);
    const isFollowing = ref(false);
    const selected = ref(true);
    const mainFeedColumnRef = ref<HTMLElement | null>(col);
    const hotChannelTabsRef = ref<HTMLElement | null>(hotEl);

    let motion!: ReturnType<typeof useHomeReadingMotion>;
    const Host = defineComponent({
      setup() {
        motion = useHomeReadingMotion({
          readingNavigation: { hidden, reset: vi.fn() },
          selected: () => selected.value,
          isHotTab: computed(() => isHot.value),
          hotChannelsFixed: hotFixed,
          isFollowingTab: computed(() => isFollowing.value),
          followSubChannelsLength: () => 2,
          mainFeedColumnRef,
          hotChannelTabsRef,
        });
        return () => {
          // 模拟真实 DOM 更新时机：在 flush: 'pre' 之后、flush: 'post' 之前更新布局几何。
          currentTop = hidden.value ? 44 : 88;
          currentPad = hidden.value ? 44 : 88;
          return h('div', { 'data-hidden': String(hidden.value) });
        };
      },
    });
    const wrapper = mount(Host);
    try {
      // 1. 热榜吸顶栏 FLIP
      hidden.value = true;
      await nextTick();
      expect(animateHot).toHaveBeenCalledTimes(1);

      // 2. 失活状态下不触发动画
      motion.setPanelActive(false);
      hidden.value = false;
      await nextTick();
      expect(animateHot).toHaveBeenCalledTimes(1);

      // 3. 重新激活后切换至关注栏目，触发关注列 FLIP
      motion.setPanelActive(true);
      isHot.value = false;
      isFollowing.value = true;
      hidden.value = true;
      await nextTick();
      expect(animateCol).toHaveBeenCalledTimes(1);

      // 4. resetFollowColumnMotion 清除内联样式
      col.style.paddingTop = '44px';
      col.style.transform = 'translate3d(0, 10px, 0)';
      col.style.willChange = 'transform';
      motion.resetFollowColumnMotion();
      expect(col.style.paddingTop).toBe('');
      expect(col.style.transform).toBe('');
      expect(col.style.willChange).toBe('');

      // 5. 减弱动态效果时不调用 animate
      document.documentElement.setAttribute('data-reduce-motion', 'true');
      hidden.value = false;
      await nextTick();
      expect(animateCol).toHaveBeenCalledTimes(1);
    } finally {
      wrapper.unmount();
    }
  });
});

describe('useHomeTabSwipe', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('支持横向滚轮切页、触摸滑屏抑制点击，并在 reset 时清理空闲定时器', () => {
    vi.useFakeTimers();
    const tabs: ConfigPageTab[] = [
      { title: '关注', page_name: 'follow', url: '/follow' },
      { title: '头条', page_name: 'headline', url: '/main/headline' },
      { title: '热榜', page_name: 'hot', url: '/hot' },
    ];
    const activeTab = ref('headline');
    const embedded = ref(false);
    const feedScrollContainer = ref<HTMLElement | null>(document.createElement('div'));
    const subChannelsContainer = ref<HTMLElement | null>(document.createElement('div'));
    const followSubChannelsContainer = ref<HTMLElement | null>(document.createElement('div'));

    const swipe = useHomeTabSwipe({
      embedded: () => embedded.value,
      feedScrollContainer,
      subChannelsContainer,
      followSubChannelsContainer,
      orderedDynamicTabs: computed(() => tabs),
      activeTab,
    });

    // 纵向滚轮映射到横向滚动容器
    swipe.handleSubChannelsWheel(new WheelEvent('wheel', { deltaY: 40, deltaX: 0 }));
    expect(subChannelsContainer.value!.scrollLeft).toBe(40);
    swipe.handleFollowSubChannelsWheel(new WheelEvent('wheel', { deltaY: 25, deltaX: 0 }));
    expect(followSubChannelsContainer.value!.scrollLeft).toBe(25);

    // 横向滚轮超过阈值切到热榜，同一次手势窗口内不重复切换
    const wheel1 = new WheelEvent('wheel', { deltaX: 60, deltaY: 0, cancelable: true });
    swipe.handleFeedHorizontalWheel(wheel1);
    expect(activeTab.value).toBe('hot');
    expect(wheel1.defaultPrevented).toBe(true);

    const wheel2 = new WheelEvent('wheel', { deltaX: -80, deltaY: 0, cancelable: true });
    swipe.handleFeedHorizontalWheel(wheel2);
    expect(activeTab.value).toBe('hot');

    // resetHomeTabSwipeState 清理 wheelGestureIdleTimer（无残留定时器）
    expect(vi.getTimerCount()).toBe(1);
    swipe.resetHomeTabSwipeState();
    expect(vi.getTimerCount()).toBe(0);

    // 触摸向右滑回头条并抑制随后的 click 捕获
    const makePointer = (type: string, clientX: number, clientY: number, pointerType = 'touch') => {
      const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY });
      Object.defineProperties(ev, {
        pointerId: { value: 7 },
        isPrimary: { value: true },
        pointerType: { value: pointerType },
      });
      return ev as unknown as PointerEvent;
    };
    swipe.handleFeedPointerDown(makePointer('pointerdown', 100, 120));
    const upEvent = makePointer('pointerup', 180, 125);
    swipe.handleFeedPointerUp(upEvent);
    expect(activeTab.value).toBe('headline');
    expect(upEvent.defaultPrevented).toBe(true);

    const clickEv = new MouseEvent('click', { bubbles: true, cancelable: true });
    const stopSpy = vi.spyOn(clickEv, 'stopPropagation');
    swipe.handleFeedClickCapture(clickEv);
    expect(clickEv.defaultPrevented).toBe(true);
    expect(stopSpy).toHaveBeenCalledOnce();

    vi.runAllTimers();
    expect(vi.getTimerCount()).toBe(0);

    // embedded 模式下忽略滑屏与滚轮切页
    embedded.value = true;
    swipe.handleFeedHorizontalWheel(new WheelEvent('wheel', { deltaX: 100, deltaY: 0, cancelable: true }));
    expect(activeTab.value).toBe('headline');
  });
});

describe('useHomeSubChannels & useHomeFeedLoader', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setActivePinia(createPinia());
  });

  it('useHomeSubChannels 过滤广告、管理子栏目选择与过期请求丢弃', async () => {
    const router = makeRouter();
    await router.push('/');
    const activeTab = ref('V9_HOME_TAB_HEADLINE');
    const headlineTab: ConfigPageTab = {
      title: '头条',
      page_name: 'V9_HOME_TAB_HEADLINE',
      url: '/main/headline',
      entities: [
        { entityId: 'ad1', title: '推广', url: 'https://ad.coolapk.com/click?ad=1' },
        { entityId: 'c1', title: '值得看', url: '/page?url=worth', logo: 'https://img/a.png' },
        { entityId: 'c2', title: '选机中心', url: '/product/filter' },
      ],
    };
    let sequence = 1;
    const loadFeeds = vi.fn().mockResolvedValue(undefined);
    const resetFeedScroll = vi.fn();
    const resetFeedsForNestedSwitch = vi.fn();

    const sub = useHomeSubChannels({
      router,
      activeTab,
      currentActiveTabObj: computed(() => headlineTab),
      isHeadlineTab: computed(() => true),
      subChannelsContainer: ref<HTMLElement | null>(null),
      externalLinkMode: () => 'system',
      getFeedRequestSequence: () => sequence,
      bumpFeedRequestSequence: () => ++sequence,
      clearLoadingFlags: vi.fn(),
      resetFeedScroll,
      resetFeedsForNestedSwitch,
      loadFeeds,
      openPageEntity: vi.fn(),
      quickSearch: vi.fn(),
    });

    // 过滤失败 logo 与广告外链
    expect(sub.headlineSubChannels.value.map((c) => c.title)).toContain('值得看');
    sub.markHeadlineSubChannelLogoFailed('c1');
    expect(sub.failedHeadlineSubChannelLogos.has('c1')).toBe(true);

    // 打开选机中心不触发普通 loadFeeds（直接内嵌 ProductSelectorPage）
    sub.openHeadlineSubChannel({ title: '选机中心', url: '/product/filter', subTitle: '' });
    expect(sub.isProductSelectorActive.value).toBe(true);
    expect(loadFeeds).not.toHaveBeenCalled();

    // 切到值得看触发 loadFeeds(true)，再次点击取消选中
    sub.openHeadlineSubChannel({ title: '值得看', url: '/page?url=worth', subTitle: '' });
    expect(sub.selectedHeadlineSubChannelUrl.value).toBe('/page?url=worth');
    expect(loadFeeds).toHaveBeenCalledTimes(1);

    // getHeadlineSubChannelData 过期请求必须被丢弃，不污染嵌套子栏目
    let resolveLate!: (v: unknown) => void;
    apiMocks.getDiscoveryPageData.mockReturnValueOnce(new Promise((r) => { resolveLate = r; }));
    const pending = sub.getHeadlineSubChannelData('/page?url=worth', '值得看', '', 1);
    sequence += 1;
    resolveLate({
      data: [{ entityTemplate: 'iconTabLinkGridCard', entities: [{ title: '全部', url: '/page?url=worth-all' }] }],
    });
    const staleResult = await pending;
    expect(staleResult).toBeUndefined();
    expect(sub.headlineNestedSubChannels.value).toEqual([]);

    // 切换嵌套子栏目时重置列表状态并刷新
    sub.openHeadlineNestedSubChannel({ title: '图文', url: '/page?url=worth-pic' });
    expect(sub.selectedHeadlineNestedSubChannelUrl.value).toBe('/page?url=worth-pic');
    expect(resetFeedsForNestedSwitch).toHaveBeenCalledOnce();
    expect(loadFeeds).toHaveBeenCalledTimes(2);
  });

  it('useHomeFeedLoader 正确处理竞态丢弃、预取缓冲消费与键盘导航', async () => {
    vi.useFakeTimers();
    const activeTab = ref('/feed/tagBoard');
    const tabs: ConfigPageTab[] = [{ title: '科技圈', page_name: '', url: '/feed/tagBoard' }];
    const serverTabs = ref<ConfigPageTab[]>(tabs);
    const scrollEl = document.createElement('div');
    scrollEl.scrollTop = 300;
    const feedScrollContainer = ref<HTMLElement | null>(scrollEl);
    const headlineCursor = reactive({ firstItem: '', lastItem: '' });
    let visibleFeedsList: any[] = [];

    const loader = useHomeFeedLoader({
      selected: () => true,
      embedded: () => false,
      routePath: () => '/',
      pagerMoving: ref(false),
      settings: () => ({ reduceMotion: true }),
      activeTab,
      serverTabs,
      orderedDynamicTabs: computed(() => tabs),
      isHeadlineTab: computed(() => false),
      isHotTab: computed(() => false),
      isFollowingTab: computed(() => false),
      isPageEntityTab: computed(() => false),
      isCursorFeedTab: computed(() => false),
      isDoubleColumn: computed(() => false),
      feedScrollContainer,
      headlineSubChannels: computed(() => []),
      isSubChannelSelected: () => false,
      selectedHeadlineSubChannelUrl: ref(''),
      selectedHeadlineNestedSubChannelUrl: ref(''),
      headlineCursor,
      headlineDiscoveryItems: ref([]),
      headlineUserItems: ref([]),
      resetHeadlineCursor: vi.fn(),
      updateHeadlineCursor: vi.fn(),
      updateHeadlineQuickLinks: vi.fn(),
      getHeadlineSubChannelData: vi.fn(),
      hotChannels: ref([]),
      selectedHotChannelUrl: ref(''),
      updateHotNavigation: vi.fn(),
      selectedFollowSubChannel: computed(() => undefined),
      isDefaultFollowSubChannel: () => true,
      getVisibleFeeds: () => visibleFeedsList,
    });

    const mkFeed = (id: string) => ({ id, entityType: 'feed', message: `内容 ${id}`, uid: '1', username: 'u' });

    // 1. 首屏请求与 200ms 后自动预取第 2 页
    apiMocks.getBoardFeeds
      .mockResolvedValueOnce({ data: [mkFeed('1'), mkFeed('2')] })
      .mockResolvedValueOnce({ data: [mkFeed('3'), mkFeed('4')] });

    await loader.loadFeeds(true);
    expect(loader.feeds.value.map((f) => f.id)).toEqual(['1', '2']);
    expect(loader.page.value).toBe(2);

    // 推进 200ms 触发预取缓冲
    await vi.advanceTimersByTimeAsync(200);
    await flushPromises();
    expect(loader.prefetchBuffer.value.map((f) => f.id)).toEqual(['3', '4']);

    // 2. 加载更多直接消费 prefetchBuffer，不再立刻发网络请求
    const callsBeforeLoadMore = apiMocks.getBoardFeeds.mock.calls.length;
    await loader.loadFeeds(false);
    expect(apiMocks.getBoardFeeds.mock.calls.length).toBe(callsBeforeLoadMore);
    expect(loader.feeds.value.map((f) => f.id)).toEqual(['1', '2', '3', '4']);
    expect(loader.page.value).toBe(3);

    // 3. 竞态丢弃：慢请求返回前 sequence 递增，慢响应不得覆盖结果
    let resolveSlow!: (v: unknown) => void;
    apiMocks.getBoardFeeds.mockReturnValueOnce(new Promise((r) => { resolveSlow = r; }));
    const slowPromise = loader.loadFeeds(true);
    loader.bumpFeedRequestSequence();
    loader.clearLoadingFlags();
    apiMocks.getBoardFeeds.mockResolvedValueOnce({ data: [mkFeed('new-1')] });
    await loader.loadFeeds(true);
    resolveSlow({ data: [mkFeed('stale-1')] });
    await slowPromise;
    expect(loader.feeds.value.map((f) => f.id)).toEqual(['new-1']);

    // 4. 键盘导航与删除动态
    visibleFeedsList = loader.feeds.value;
    const toggleComments = vi.fn();
    const cardEl = document.createElement('article');
    cardEl.scrollIntoView = vi.fn();
    loader.setCardRef({ $el: cardEl, toggleComments }, 0);
    loader.onNavNext();
    expect(loader.navIndex.value).toBe(0);
    expect(cardEl.scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'center' });
    loader.onNavComment();
    expect(toggleComments).toHaveBeenCalledOnce();

    loader.handleFeedDeleted('new-1');
    expect(loader.feeds.value).toEqual([]);

    // 清理 200ms 预取定时器
    vi.clearAllTimers();
    vi.useRealTimers();
  });
});

describe('HomeTabPanel KeepAlive 全周期监听器/定时器零泄漏与对外暴露接口', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setActivePinia(createPinia());
    apiMocks.getTabConfig.mockResolvedValue({
      data: [
        {
          entityId: '6390',
          entityTemplate: 'configCard',
          title: '首页',
          entities: [
            { title: '头条', page_name: 'V9_HOME_TAB_HEADLINE', url: '/main/headline' },
            {
              title: '关注',
              page_name: 'V15_HOME_TAB_FOLLOW',
              url: 'V15_HOME_TAB_FOLLOW',
              entities: [
                { id: 'all', title: '全部关注', url: '/user/followFeedList' },
                { id: 'friends', title: '好友圈', url: '/page?url=friends' },
              ],
            },
          ],
        },
      ],
    });
    apiMocks.getIndexV8EntitiesPaged.mockResolvedValue({
      data: [{ id: '101', entityType: 'feed', message: '头条测试动态', uid: '1', username: '酷友' }],
    });
    apiMocks.getFollowingFeeds.mockResolvedValue({ data: [] });
    apiMocks.getDiscoveryPageData.mockResolvedValue({ data: [] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('KeepAlive 多次失活/激活、selected 切换、横滑定时器与卸载后零全局监听器泄漏', async () => {
    vi.useFakeTimers();
    const router = makeRouter();
    await router.push('/');
    const pinia = createPinia();
    setActivePinia(pinia);
    useSettingsStore(pinia).settings.defaultHomeTab = 'V9_HOME_TAB_HEADLINE';

    const tracker = createGlobalListenerTracker();
    const shown = ref(true);
    const selected = ref(true);

    const Host = defineComponent({
      setup() {
        return () => h(KeepAlive, null, () => (shown.value
          ? h(HomeTabPanel, {
              embedded: false,
              selected: selected.value,
            })
          : null));
      },
    });

    const wrapper = mount(Host, {
      global: {
        plugins: [pinia, router],
        stubs: {
          FeedCard: true,
          FeedTabs: true,
          FeedLayoutToggle: true,
          RightSidebar: true,
          AppImage: true,
          AppAvatar: true,
        },
      },
    });

    try {
      await flushPromises();
      // 初始化完成时 isInitializingHome + watch(activeTab) 仅拉取 1 次头条首屏
      expect(apiMocks.getIndexV8EntitiesPaged).toHaveBeenCalledTimes(1);

      const homePanelEvents = new Set([
        'feed-nav-next',
        'feed-nav-prev',
        'feed-nav-comment',
        'refresh-feeds',
        HOME_TAB_SCROLL_TOP_EVENT,
        HOME_TAB_REFRESH_EVENT,
        'pointerup',
        'pointercancel',
      ]);
      const activeHomeListeners = () => tracker.getActive().filter((item) => homePanelEvents.has(item.type));

      expect(activeHomeListeners()).toHaveLength(8);
      // 先清空 settingsStore 持久化防抖等前置定时器，隔离验证 HomeTabPanel 自身定时器净增为 0
      vi.runOnlyPendingTimers();
      await flushPromises();
      expect(vi.getTimerCount()).toBe(0);

      // 触发横向滚轮启动 260ms wheelGestureIdleTimer
      const scrollEl = wrapper.get('.feed-scroll-container');
      await scrollEl.trigger('wheel', { deltaX: 20, deltaY: 0 });
      expect(vi.getTimerCount()).toBe(1);

      // KeepAlive 失活：HomeTabPanel 的 8 个全局监听全部解绑，横向滚轮定时器被清理
      shown.value = false;
      await nextTick();
      await flushPromises();
      expect(activeHomeListeners()).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);

      // 失活期间派发全局导航/刷新事件不应触发任何请求
      const callsWhileInactive = apiMocks.getIndexV8EntitiesPaged.mock.calls.length;
      window.dispatchEvent(new Event(HOME_TAB_REFRESH_EVENT));
      window.dispatchEvent(new Event(HOME_TAB_SCROLL_TOP_EVENT));
      await flushPromises();
      expect(apiMocks.getIndexV8EntitiesPaged.mock.calls.length).toBe(callsWhileInactive);

      // 重新激活并反复切换 selected
      shown.value = true;
      await nextTick();
      await flushPromises();
      expect(activeHomeListeners()).toHaveLength(8);

      selected.value = false;
      await nextTick();
      await flushPromises();
      // 非 embedded 模式下 selected=false 时 unbind 后不重新 bind
      expect(activeHomeListeners()).toEqual([]);

      selected.value = true;
      await nextTick();
      await flushPromises();
      expect(activeHomeListeners()).toHaveLength(8);

      // 验证 defineExpose 暴露的 handleHomeSubChannelSelected 与 activeFollowSubChannelKey
      const panelVm = wrapper.findComponent(HomeTabPanel).vm as unknown as {
        handleHomeSubChannelSelected: (selection: {
          parentKey: string;
          subChannel: { key: string; title: string; url: string; subTitle: string; requestArgs: Record<string, string> };
        }) => void;
        activeFollowSubChannelKey: string;
      };
      expect(typeof panelVm.handleHomeSubChannelSelected).toBe('function');
      panelVm.handleHomeSubChannelSelected({
        parentKey: 'V15_HOME_TAB_FOLLOW',
        subChannel: {
          key: 'V15_HOME_TAB_FOLLOW:friends',
          title: '好友圈',
          url: '/page?url=friends',
          subTitle: '',
          requestArgs: {},
        },
      });
      await flushPromises();
      expect(panelVm.activeFollowSubChannelKey).toBe('V15_HOME_TAB_FOLLOW:friends');

      // 彻底卸载后全局监听净增必须为 0（包含 v-pull-refresh 的 pagehide）
      wrapper.unmount();
      expect(tracker.getActive()).toEqual([]);
    } finally {
      if (wrapper.exists()) wrapper.unmount();
      vi.clearAllTimers();
      tracker.restore();
    }
  });
});
