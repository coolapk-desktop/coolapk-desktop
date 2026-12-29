import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { KeepAlive, computed, defineComponent, h, nextTick, ref } from 'vue';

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
  getProductDetail: vi.fn(),
  changeProductWishStatus: vi.fn(),
  changeProductFollowStatus: vi.fn(),
  getDiscoveryPageData: vi.fn(),
  openUrl: vi.fn(),
  getProductSubtabFeeds: vi.fn(),
  searchByType: vi.fn(),
  getProductFeeds: vi.fn(),
  getProductConfig: vi.fn(),
  addConfigCompare: vi.fn(),
  removeConfigCompare: vi.fn(),
  getProductMediaList: vi.fn(),
  createProductRating: vi.fn(),
  getProductRatingChart: vi.fn(),
}));

const toastMock = vi.hoisted(() => vi.fn());
const pageTabTitleMock = vi.hoisted(() => vi.fn());

vi.mock('../../../api/coolapk', () => ({
  CoolapkTauriAPI: apiMocks,
}));

vi.mock('../../../utils/toast', () => ({
  showToast: toastMock,
}));

vi.mock('../../../utils/haptics', () => ({
  triggerHapticFeedback: vi.fn(),
}));

vi.mock('../../../composables/usePageTabTitle', () => ({
  usePageTabTitle: pageTabTitleMock,
}));

import ProductPage from '../../ProductPage.vue';
import {
  formatCount,
  getRequestedTab,
  useProductHeaderActions,
} from '../useProductHeaderActions';
import {
  readFeedCursor,
  useProductFeedsAndExternal,
} from '../useProductFeedsAndExternal';
import {
  imageUrlOf,
  isVideo,
  mediaThumb,
  mediaTypeText,
  parseMediaInfo,
  useProductSpecsAndMedia,
} from '../useProductSpecsAndMedia';
import { useProductRatings } from '../useProductRatings';
import { useAppStore } from '../../../stores/app';
import { useAuthStore } from '../../../stores/auth';
import type { ProductTab } from '../../../utils/productTabs';

function captureFlag(options?: boolean | AddEventListenerOptions): boolean {
  if (typeof options === 'boolean') return options;
  return Boolean(options?.capture);
}

function createListenerTracker() {
  const active = new Map<string, { target: string; type: string; count: number }>();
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
    const existing = active.get(key);
    const count = (existing?.count || 0) + delta;
    if (count > 0) active.set(key, { target, type, count });
    else active.delete(key);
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
  return {
    getLeaked: () => [...active.values()],
    restore: () => {
      winAdd.mockRestore();
      winRem.mockRestore();
      docAdd.mockRestore();
      docRem.mockRestore();
    },
  };
}

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/product/:productId', name: 'Product', component: ProductPage },
      { path: '/product-compare', component: { template: '<div />' } },
      { path: '/feed/:feedId', component: { template: '<div />' } },
      { path: '/page', component: { template: '<div />' } },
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

function makeStandardTabList(productId = '10086') {
  return [
    { title: '动态', url: `/product/feedList?id=${productId}&type=feed` },
    { title: '参数', url: `/product/feedList?id=${productId}&type=main` },
    { title: '点评', url: `/product/feedList?id=${productId}&type=rating` },
    { title: '续航', url: `/product/feedList?id=${productId}&type=subTabFeed&subId=1` },
    { title: '评测', url: '/page?url=%2Fpage%2FdataList%3Furl%3Dreview', page_name: 'review' },
    { title: '问答', url: '/page?url=%2Fpage%2FdataList%3Furl%3Dqa', page_name: 'qa' },
  ];
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMocks.getProductDetail.mockResolvedValue({
    data: {
      id: '10086',
      title: '测试旗舰手机',
      owner_star_average_score: 4.5,
      rating_average_score: 4.2,
      tabList: makeStandardTabList('10086'),
      configRows: [
        { id: 10, title: '12+256GB', is_add_compare: 0 },
        { id: 20, title: '16+512GB', is_add_compare: 1 },
      ],
    },
  });
  apiMocks.changeProductWishStatus.mockResolvedValue({ code: 200 });
  apiMocks.changeProductFollowStatus.mockResolvedValue({ code: 200 });
  apiMocks.getDiscoveryPageData.mockResolvedValue({ data: [] });
  apiMocks.openUrl.mockResolvedValue(undefined);
  apiMocks.getProductSubtabFeeds.mockResolvedValue({ data: [] });
  apiMocks.searchByType.mockResolvedValue({ data: [] });
  apiMocks.getProductFeeds.mockResolvedValue({ data: [] });
  apiMocks.getProductConfig.mockResolvedValue({ data: { id: 10, title: '12+256GB' } });
  apiMocks.addConfigCompare.mockResolvedValue({ code: 200 });
  apiMocks.removeConfigCompare.mockResolvedValue({ code: 200 });
  apiMocks.getProductMediaList.mockResolvedValue({ data: [] });
  apiMocks.createProductRating.mockResolvedValue({ data: { id: '9001' } });
  apiMocks.getProductRatingChart.mockResolvedValue({ data: { week: [], month: [] } });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('产品页纯函数工具边界', () => {
  it('覆盖 formatCount、getRequestedTab、readFeedCursor 与媒体解析', () => {
    expect(formatCount('bad')).toBe('0');
    expect(formatCount(888)).toBe('888');
    expect(formatCount(1250)).toBe('1.3k');
    expect(formatCount(15200)).toBe('1.5万');

    expect(getRequestedTab('')).toBe('feed');
    expect(getRequestedTab(undefined)).toBe('feed');
    expect(getRequestedTab('subtab:12')).toBe('subtab:12');
    expect(getRequestedTab('page:review_1')).toBe('page:review_1');
    expect(getRequestedTab('<script>alert(1)</script>')).toBe('feed');

    expect(readFeedCursor({ id: 12 })).toBe('12');
    expect(readFeedCursor({ feed_id: 'f-9' })).toBe('f-9');
    expect(readFeedCursor({ entityId: 99 })).toBe('99');
    expect(readFeedCursor({})).toBe('');

    expect(isVideo({ type: 'VIDEO' } as any)).toBe(true);
    expect(isVideo({ type: 'image' } as any)).toBe(false);
    expect(mediaTypeText({ type: 'video' } as any)).toBe('产品视频');
    expect(mediaTypeText({ type: 'image' } as any)).toBe('产品图片');

    expect(parseMediaInfo(null)).toBeNull();
    expect(parseMediaInfo([1, 2])).toBeNull();
    expect(parseMediaInfo('invalid-json')).toBeNull();
    expect(parseMediaInfo('{"cover_url":"https://img/c.jpg"}')).toEqual({ cover_url: 'https://img/c.jpg' });
    expect(parseMediaInfo({ coverUrl: 'https://img/c2.jpg' })).toEqual({ coverUrl: 'https://img/c2.jpg' });

    expect(mediaThumb({ type: 'video', media_info: '{"cover_url":"https://img/cover.jpg"}', url: 'https://v.mp4' } as any)).toContain('https://img/cover.jpg');
    expect(mediaThumb({ type: 'video', pic: 'https://img/pic.jpg', url: 'https://v.mp4' } as any)).toContain('https://img/pic.jpg');
    expect(mediaThumb({ type: 'image', url: 'https://img/photo.jpg' } as any)).toContain('https://img/photo.jpg');
    expect(imageUrlOf({ pic: 'https://img/fallback.jpg' } as any)).toBe('https://img/fallback.jpg');
  });
});

describe('useProductHeaderActions 头部加载、想买关注事件与 Tab 拖拽防误点', () => {
  it('支持首 Tab 决策、preserveContent 保留内容以及想买/关注事件派发', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const auth = useAuthStore(pinia);
    auth.isLoggedIn = true;
    const router = makeRouter();
    await router.push('/product/10086');
    await router.isReady();

    const productId = ref('10086');
    const productDetail = ref<any>(null);
    const activeTab = ref('unknown_tab');
    const buyChecked = ref(false);
    const selectTab = vi.fn((key: string) => { activeTab.value = key; });
    const loadActiveTab = vi.fn();

    apiMocks.getProductDetail.mockResolvedValueOnce({
      data: {
        id: '10086',
        title: '测试旗舰',
        selectedTab: 'main',
        tabList: makeStandardTabList('10086'),
        userAction: { wish: 0, follow: 0, buy: 1, rating: 4, ratingFeedUrl: '/feed/8888' },
      },
    });

    const { result, wrapper } = runComposable(() => useProductHeaderActions({
      route: router.currentRoute.value,
      router,
      productId,
      productDetail,
      activeTab,
      buyChecked,
      isFeedEmptyAndIdle: () => true,
      isExternalEmptyAndIdle: () => true,
      selectTab,
      loadActiveTab,
    }));

    const dispatched: Array<Record<string, any>> = [];
    const onProductEvent = (e: Event) => {
      dispatched.push((e as CustomEvent).detail);
    };
    window.addEventListener('coolapk-product-event', onProductEvent);

    try {
      await result.fetchProductHeader(false);
      // selectedTab === 'main' 映射到 'config'
      expect(selectTab).toHaveBeenCalledWith('config');
      expect(buyChecked.value).toBe(true);
      expect(result.myRating.value).toBe(4);
      expect(result.myRatingFeedId.value).toBe('8888');
      expect(result.followersTarget.value).toBe('10086');

      // 下拉刷新 preserveContent=true：保留 productDetail 不清空且不切换已有合法 Tab
      selectTab.mockClear();
      apiMocks.getProductDetail.mockResolvedValueOnce({
        data: {
          id: '10086',
          title: '测试旗舰-更新',
          selectedTab: 'feed',
          tabList: makeStandardTabList('10086'),
          userAction: { wish: 0, follow: 0, buy: 1 },
        },
      });
      await result.fetchProductHeader(true);
      expect(selectTab).not.toHaveBeenCalled();
      expect(productDetail.value?.title).toBe('测试旗舰-更新');

      // 想买与关注派发 coolapk-product-event
      await result.toggleWish();
      expect(apiMocks.changeProductWishStatus).toHaveBeenCalledWith('10086', 1);
      expect(result.isWished.value).toBe(true);
      expect(dispatched[0]).toMatchObject({ productId: '10086', wished: true, wish: 1 });

      await result.toggleFollow();
      expect(apiMocks.changeProductFollowStatus).toHaveBeenCalledWith('10086', 1);
      expect(result.isFollowing.value).toBe(true);
      expect(dispatched[1]).toMatchObject({ productId: '10086', follow: 1 });
    } finally {
      window.removeEventListener('coolapk-product-event', onProductEvent);
      wrapper.unmount();
    }
  });

  it('Tab 滚轮横滚与指针拖拽超过阈值后屏蔽误点击', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const router = makeRouter();
    await router.push('/product/10086');
    await router.isReady();

    const { result, wrapper } = runComposable(() => useProductHeaderActions({
      route: router.currentRoute.value,
      router,
      productId: ref('10086'),
      productDetail: ref(null),
      activeTab: ref('feed'),
      buyChecked: ref(false),
      isFeedEmptyAndIdle: () => false,
      isExternalEmptyAndIdle: () => false,
      selectTab: vi.fn(),
      loadActiveTab: vi.fn(),
    }));

    try {
      const tabsEl = document.createElement('div');
      Object.defineProperty(tabsEl, 'scrollWidth', { value: 600, configurable: true });
      Object.defineProperty(tabsEl, 'clientWidth', { value: 200, configurable: true });
      tabsEl.scrollLeft = 50;
      const setPointerCapture = vi.fn();
      tabsEl.setPointerCapture = setPointerCapture;
      result.productTabsRef.value = tabsEl;

      // 滚轮映射纵向 deltaY 到横向 scrollLeft
      const wheelPrevent = vi.fn();
      result.handleProductTabWheel({
        currentTarget: tabsEl,
        deltaX: 0,
        deltaY: 40,
        preventDefault: wheelPrevent,
      } as unknown as WheelEvent);
      expect(wheelPrevent).toHaveBeenCalledTimes(1);
      expect(tabsEl.scrollLeft).toBe(90);

      // 指针拖拽 <4px 不进入拖拽态
      result.startProductTabDrag({ currentTarget: tabsEl, button: 0, pointerId: 7, clientX: 100 } as unknown as PointerEvent);
      result.moveProductTabDrag({ pointerId: 7, clientX: 98, preventDefault: vi.fn() } as unknown as PointerEvent);
      expect(result.productTabsDragging.value).toBe(false);

      // 位移 >=4px 进入拖拽并捕获指针
      const movePrevent = vi.fn();
      result.moveProductTabDrag({ pointerId: 7, clientX: 70, preventDefault: movePrevent } as unknown as PointerEvent);
      expect(result.productTabsDragging.value).toBe(true);
      expect(setPointerCapture).toHaveBeenCalledWith(7);
      expect(movePrevent).toHaveBeenCalledTimes(1);
      expect(tabsEl.scrollLeft).toBe(120);

      result.endProductTabDrag({ pointerId: 7 } as unknown as PointerEvent);
      expect(result.productTabsDragging.value).toBe(false);

      // 拖拽后的紧邻 click 被阻止，且仅拦截一次
      const clickPrevent = vi.fn();
      const clickStop = vi.fn();
      result.cancelClickAfterTabDrag({ preventDefault: clickPrevent, stopPropagation: clickStop } as unknown as MouseEvent);
      expect(clickPrevent).toHaveBeenCalledTimes(1);
      expect(clickStop).toHaveBeenCalledTimes(1);

      const clickPrevent2 = vi.fn();
      result.cancelClickAfterTabDrag({ preventDefault: clickPrevent2, stopPropagation: vi.fn() } as unknown as MouseEvent);
      expect(clickPrevent2).not.toHaveBeenCalled();
    } finally {
      wrapper.unmount();
    }
  });
});

describe('useProductFeedsAndExternal 外部栏目竞态与搜索排序子栏目', () => {
  it('外部发现栏目切换竞态保护并在 finally 自动续拉当前目标栏目', async () => {
    const router = makeRouter();
    const productId = ref('10086');
    const activeTab = ref('page:review');
    const tabs: ProductTab[] = [
      { key: 'page:review', label: '评测', url: '/page/review', kind: 'external' },
      { key: 'page:qa', label: '问答', url: '/page/qa', kind: 'external' },
    ];
    const selectedTab = computed(() => tabs.find(t => t.key === activeTab.value));
    const selectedSubId = computed(() => '');

    const reviewReq = deferred<any>();
    const qaReq = deferred<any>();
    apiMocks.getDiscoveryPageData
      .mockReturnValueOnce(reviewReq.promise)
      .mockReturnValueOnce(qaReq.promise);

    const { result, wrapper } = runComposable(() => useProductFeedsAndExternal({
      router,
      productId,
      activeTab,
      selectedTab,
      selectedSubId,
    }));

    try {
      const pReview = result.fetchExternalTab(false);
      // 切换到问答栏目
      activeTab.value = 'page:qa';
      reviewReq.resolve({ data: [{ entityId: 'r1', entityType: 'feed', title: '评测旧数据' }] });
      await pReview;
      await nextTick();

      // 旧评测响应不得写入，且自动发起问答栏目加载
      expect(result.externalItems.value).toEqual([]);
      expect(apiMocks.getDiscoveryPageData).toHaveBeenCalledTimes(2);
      expect(apiMocks.getDiscoveryPageData).toHaveBeenLastCalledWith(expect.objectContaining({ url: '/page/qa', title: '问答', page: 1 }));

      qaReq.resolve({ data: [{ entityId: 'q1', entityType: 'feed', title: '问答新数据' }] });
      await flushPromises();
      expect(result.externalItems.value.map(i => i.title)).toEqual(['问答新数据']);
    } finally {
      wrapper.unmount();
    }
  });

  it('动态搜索、筛选类型、子栏目与删除卡片逻辑等价', async () => {
    const router = makeRouter();
    const productId = ref('10086');
    const activeTab = ref('feed');
    const selectedTab = computed<ProductTab | undefined>(() => ({ key: activeTab.value, label: '动态', url: '', kind: 'feed' }));
    const selectedSubId = computed(() => activeTab.value.match(/^subtab:(\d+)$/)?.[1] || '');

    apiMocks.searchByType.mockResolvedValue({ data: [{ id: 's1', message: '续航' }, { id: 's2', message: '屏幕' }] });
    apiMocks.getProductSubtabFeeds.mockResolvedValue({ data: [{ id: 'sub1' }] });

    const { result, wrapper } = runComposable(() => useProductFeedsAndExternal({
      router,
      productId,
      activeTab,
      selectedTab,
      selectedSubId,
    }));

    try {
      result.handleProductSearch({ keyword: ' 续航 ' });
      await flushPromises();
      expect(apiMocks.searchByType).toHaveBeenCalledWith(expect.objectContaining({
        searchType: 'feed',
        query: '续航',
        pageType: 'product_phone',
        pageParam: '10086',
      }));
      expect(result.productFeeds.value.map(f => f.id)).toEqual(['s1', 's2']);

      result.handleFeedDeleted('s1');
      expect(result.productFeeds.value.map(f => f.id)).toEqual(['s2']);

      result.handleProductFeedTypeChange('picture');
      await flushPromises();
      expect(apiMocks.searchByType).toHaveBeenLastCalledWith(expect.objectContaining({ feedType: 'picture' }));

      result.handleProductClear();
      await flushPromises();
      expect(result.searchKeyword.value).toBe('');
      expect(apiMocks.getProductFeeds).toHaveBeenCalledWith('10086', 'feed', 1, '');

      activeTab.value = 'subtab:1';
      result.resetFeeds();
      await result.fetchFeeds(false);
      expect(apiMocks.getProductSubtabFeeds).toHaveBeenCalledWith('10086', '1', 1);
    } finally {
      wrapper.unmount();
    }
  });
});

describe('useProductSpecsAndMedia 配置竞态、服务端对比与媒体看图器', () => {
  it('配置竞态保护、本地多选跳转对比与服务端对比切换', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const router = makeRouter();
    const pushSpy = vi.spyOn(router, 'push');
    const productId = ref('10086');
    const productDetail = ref<any>({
      configRows: [
        { id: 10, title: '12+256GB', is_add_compare: 0 },
        { id: 20, title: '16+512GB', is_add_compare: 1 },
      ],
    });
    const requireLogin = vi.fn(() => true);

    const { result, wrapper } = runComposable(() => useProductSpecsAndMedia({
      router,
      productId,
      productDetail,
      requireLogin,
    }));

    try {
      await result.fetchConfigs();
      expect(result.configList.value).toHaveLength(2);
      expect(result.selectedConfigId.value).toBe('10');

      // 服务端加入与移出对比切换
      await result.toggleServerCompare('10');
      expect(apiMocks.addConfigCompare).toHaveBeenCalledWith('10');
      expect(result.configList.value[0].is_add_compare).toBe(1);

      await result.toggleServerCompare('20');
      expect(apiMocks.removeConfigCompare).toHaveBeenCalledWith('20');
      expect(result.configList.value[1].is_add_compare).toBe(0);

      // 本地多选少于 2 个不跳转，选满 2 个携带 ids 与 productIds 跳转
      result.toggleCompareSelected('10');
      result.goCompare();
      expect(pushSpy).not.toHaveBeenCalled();

      result.toggleCompareSelected('20');
      result.goCompare();
      expect(pushSpy).toHaveBeenCalledWith({
        path: '/product-compare',
        query: { ids: '10,20', productIds: '10086,10086' },
      });

      // 媒体筛选 recommend 映射为 mediaType='image', isRecommend=1；openMedia 区分图片与视频
      apiMocks.getProductMediaList.mockResolvedValueOnce({
        data: [
          { id: 1, type: 'image', url: 'https://img/1.jpg' },
          { id: 2, type: 'video', url: 'https://vid/2.mp4', pic: 'https://img/v2.jpg' },
          { id: 3, type: 'image', url: 'https://img/3.jpg' },
        ],
      });
      await result.selectMediaFilter('recommend');
      expect(apiMocks.getProductMediaList).toHaveBeenCalledWith('10086', 'image', 1, 1);

      const appStore = useAppStore(pinia);
      const viewerSpy = vi.spyOn(appStore, 'openImageViewer');
      result.openMedia(2);
      expect(viewerSpy).toHaveBeenCalledWith(['https://img/1.jpg', 'https://img/3.jpg'], 1);

      result.openMedia(1);
      expect(apiMocks.openUrl).toHaveBeenCalledWith('https://vid/2.mp4', 'system');
    } finally {
      wrapper.unmount();
    }
  });
});

describe('useProductRatings 评分概览（全部/机主）、趋势与打分提交', () => {
  it('区分全部与机主评分概览/维度，并支持排序滚动、分页与提交点评', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const auth = useAuthStore(pinia);
    auth.isLoggedIn = true;

    const productId = ref('10086');
    const productDetail = ref<any>({
      star_5_count: 80,
      star_4_count: 20,
      star_total_count: 100,
      star_average_score: 4.6,
      recent_30_days_star_total_count: 15,
      recent_30_days_star_average_score: 4.5,
      recent_30_days_goods_percent: 0.92,
      owner_star_5_count: 40,
      owner_star_total_count: 50,
      owner_star_average_score: 4.8,
      recent_30_days_owner_star_total_count: 8,
      recent_30_days_owner_star_average_score: 4.9,
      recent_30_days_owner_goods_percent: 96,
      rating_item_info: [
        { name: '性能', average_score: 9.1, owner_average_score: 9.5 },
        { name: '续航', average_score: 8.4, owner_average_score: 8.8 },
      ],
      userAction: { buy: 0, rating: 0 },
    });
    const allTabs = computed<ProductTab[]>(() => [
      { key: 'rating', label: '点评', url: '/page?url=%2Fproduct%2FfeedList%3Fid%3D10086%26type%3Drating', kind: 'rating' },
    ]);
    const buyChecked = ref(true);
    const selectTab = vi.fn();

    const sortUrlHot = '/page?url=%2Fproduct%2FfeedList%3Fid%3D10086%26type%3Drating_hot';
    const sortUrlBad = '/page?url=%2Fproduct%2FfeedList%3Fid%3D10086%26type%3Drating_bad';
    apiMocks.getDiscoveryPageData.mockResolvedValueOnce({
      data: [
        {
          entityTemplate: 'sortSelectCard',
          entities: [
            { title: '热门', url: sortUrlHot },
            { title: '差评', url: sortUrlBad },
          ],
        },
        { entityType: 'feed', id: 'r1', message: '点评1' },
      ],
    });

    const { result, wrapper } = runComposable(() => useProductRatings({
      productId,
      productDetail,
      allTabs,
      buyChecked,
      requireLogin: () => true,
      selectTab,
    }));

    try {
      // 全部用户评分概览（<=5 乘以 2；<=1 好评率乘以 100）
      expect(result.ratingSummary.value.total).toBe(100);
      expect(result.ratingSummary.value.score).toBeCloseTo(9.2);
      expect(result.ratingSummary.value.positiveRate).toBe(92);
      expect(result.ratingDimensions.value).toEqual([
        { name: '性能', score: 9.1 },
        { name: '续航', score: 8.4 },
      ]);

      // 切换机主概览
      result.summaryAudience.value = 'owner';
      expect(result.ratingSummary.value.total).toBe(50);
      expect(result.ratingSummary.value.score).toBeCloseTo(9.6);
      expect(result.ratingSummary.value.positiveRate).toBe(96);
      expect(result.ratingDimensions.value).toEqual([
        { name: '性能', score: 9.5 },
        { name: '续航', score: 8.8 },
      ]);

      // 加载点评并解析排序项
      await result.fetchRatings(false);
      expect(result.ratingSortOptions.value).toHaveLength(2);
      expect(result.activeRatingSortUrl.value).toBe(sortUrlHot);
      expect(result.ratings.value.map(r => r.id)).toEqual(['r1']);
      expect(result.ratingFirstItem.value).toBe('r1');
      expect(result.ratingLastItem.value).toBe('r1');

      // 切换排序触发 ratingChartRef.scrollIntoView
      const scrollIntoView = vi.fn();
      result.ratingChartRef.value = { scrollIntoView } as unknown as HTMLElement;
      apiMocks.getDiscoveryPageData.mockResolvedValueOnce({ data: [{ entityType: 'feed', id: 'r2' }] });
      await result.selectRatingSort(sortUrlBad);
      await flushPromises();
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'auto' });
      expect(result.ratings.value.map(r => r.id)).toEqual(['r2']);

      // 打分并提交点评
      result.openRatingComposer();
      expect(selectTab).toHaveBeenCalledWith('rating');
      expect(result.showRatingComposer.value).toBe(true);

      await result.setMyRating(5);
      result.ratingMessage.value = '手感极佳';
      apiMocks.getDiscoveryPageData.mockResolvedValueOnce({ data: [{ entityType: 'feed', id: '9001' }] });
      await result.submitRating();
      await flushPromises();

      expect(apiMocks.createProductRating).toHaveBeenCalledWith('10086', 5, '手感极佳', true);
      expect(productDetail.value.ratingFeed).toEqual({ id: '9001' });
      expect(productDetail.value.userAction.rating).toBe(5);
      expect(productDetail.value.userAction.buy).toBe(1);
      expect(result.showRatingComposer.value).toBe(false);
      expect(toastMock).toHaveBeenCalledWith('点评已发布', 'success');
    } finally {
      wrapper.unmount();
    }
  });
});

describe('ProductPage 模板 ref 绑定、滚动触底、KeepAlive 失活与零泄漏', () => {
  it('正确绑定 productTabsRef/ratingChartRef、usePageTabTitle、滚动触底与 onDeactivated', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const router = makeRouter();
    await router.push('/product/10086');
    await router.isReady();

    apiMocks.getProductFeeds
      .mockResolvedValueOnce({ data: [{ id: 'f1', message: '第一页' }] })
      .mockResolvedValueOnce({ data: [{ id: 'f2', message: '第二页' }] });

    const showPage = ref(true);
    const Host = defineComponent({
      setup() {
        return () => h(KeepAlive, null, {
          default: () => (showPage.value ? h(ProductPage) : null),
        });
      },
    });

    const wrapper = mount(Host, {
      global: {
        plugins: [pinia, router],
        stubs: {
          NodeFollowersDialog: { template: '<div class="followers-dialog-stub" />' },
          FeedCard: { props: ['feed'], template: '<div class="feed-stub">{{ feed.id }}</div>' },
          RatingCard: true,
          AppImage: true,
          LoadingState: true,
          ErrorState: true,
          EmptyState: true,
          ProductConfigTable: true,
          RatingChart: true,
          DiscoveryEntityCard: true,
          EntityFilterBar: true,
        },
      },
    });

    try {
      await flushPromises();
      expect(pageTabTitleMock).toHaveBeenCalledTimes(1);
      const pageVm = wrapper.findComponent(ProductPage).vm as any;
      const tabsDom = wrapper.get('.product-sub-tabs').element as HTMLElement;
      expect(pageVm.productTabsRef).toBe(tabsDom);

      // 真实 DOM 拖拽事件验证模板 ref 生效（scrollLeft 更新且挂上 is-dragging）
      Object.defineProperty(tabsDom, 'scrollWidth', { value: 800, configurable: true });
      Object.defineProperty(tabsDom, 'clientWidth', { value: 240, configurable: true });
      tabsDom.scrollLeft = 20;
      tabsDom.setPointerCapture = vi.fn();
      const makePointerEvent = (type: string, init: { button?: number; pointerId: number; clientX?: number }) => {
        const evt = new MouseEvent(type, { bubbles: true, cancelable: true, button: init.button ?? 0, clientX: init.clientX ?? 0 });
        Object.defineProperty(evt, 'pointerId', { value: init.pointerId });
        return evt;
      };
      tabsDom.dispatchEvent(makePointerEvent('pointerdown', { button: 0, pointerId: 3, clientX: 120 }));
      tabsDom.dispatchEvent(makePointerEvent('pointermove', { pointerId: 3, clientX: 80 }));
      await nextTick();
      expect(tabsDom.scrollLeft).toBe(60);
      expect(wrapper.get('.product-sub-tabs').classes()).toContain('is-dragging');
      tabsDom.dispatchEvent(makePointerEvent('pointerup', { pointerId: 3, clientX: 80 }));
      await nextTick();
      expect(wrapper.get('.product-sub-tabs').classes()).not.toContain('is-dragging');

      // 滚动触底触发第 2 页动态加载
      const scrollEl = wrapper.get('.page-container').element as HTMLElement;
      Object.defineProperty(scrollEl, 'scrollHeight', { value: 1000, configurable: true });
      Object.defineProperty(scrollEl, 'clientHeight', { value: 500, configurable: true });
      Object.defineProperty(scrollEl, 'scrollTop', { value: 450, configurable: true });
      await wrapper.get('.page-container').trigger('scroll');
      await flushPromises();
      expect(apiMocks.getProductFeeds).toHaveBeenCalledTimes(2);

      // 切到点评 Tab 验证 ratingChartRef 模板 ref 绑定到真实 DOM 元素且排序切换调用 scrollIntoView
      const sortUrlA = '/page?url=%2Fproduct%2FfeedList%3Fid%3D10086%26type%3Drating_a';
      const sortUrlB = '/page?url=%2Fproduct%2FfeedList%3Fid%3D10086%26type%3Drating_b';
      apiMocks.getDiscoveryPageData.mockResolvedValueOnce({
        data: [
          { entityTemplate: 'sortSelectCard', entities: [{ title: '默认', url: sortUrlA }, { title: '最新', url: sortUrlB }] },
          { entityType: 'feed', id: 'ra1' },
        ],
      });
      pageVm.selectTab('rating');
      await flushPromises();
      await nextTick();
      const chartDom = wrapper.get('.rating-chart-wrapper').element as HTMLElement;
      expect(pageVm.ratingChartRef).toBe(chartDom);
      const scrollIntoViewSpy = vi.fn();
      chartDom.scrollIntoView = scrollIntoViewSpy;
      apiMocks.getDiscoveryPageData.mockResolvedValueOnce({ data: [{ entityType: 'feed', id: 'rb1' }] });
      await pageVm.selectRatingSort(sortUrlB);
      await flushPromises();
      expect(scrollIntoViewSpy).toHaveBeenCalledWith({ block: 'start', behavior: 'auto' });

      // 打开关注者弹层后 KeepAlive 失活自动关闭，重新激活不再显示
      pageVm.followersOpen = true;
      await nextTick();
      expect(wrapper.find('.followers-dialog-stub').exists()).toBe(true);
      showPage.value = false;
      await nextTick();
      expect(pageVm.followersOpen).toBe(false);
      showPage.value = true;
      await nextTick();
      expect(wrapper.find('.followers-dialog-stub').exists()).toBe(false);
    } finally {
      wrapper.unmount();
    }
  });

  it('ProductPage 反复挂载卸载零全局监听器泄漏', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const router = makeRouter();
    await router.push('/product/10086');
    await router.isReady();

    const tracker = createListenerTracker();
    try {
      for (let i = 0; i < 4; i++) {
        const wrapper = mount(ProductPage, {
          global: {
            plugins: [pinia, router],
            stubs: {
              NodeFollowersDialog: true, FeedCard: true, RatingCard: true,
              AppImage: true, LoadingState: true, ErrorState: true, EmptyState: true,
              ProductConfigTable: true, RatingChart: true, DiscoveryEntityCard: true,
              EntityFilterBar: true,
            },
          },
        });
        await flushPromises();
        wrapper.unmount();
      }
      expect(tracker.getLeaked()).toEqual([]);
    } finally {
      tracker.restore();
    }
  });
});
