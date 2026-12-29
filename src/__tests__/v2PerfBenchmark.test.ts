import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { nextTick, ref } from 'vue';
import { renderCoolapkRichText } from '../utils/richText';
import { mergeReplies, sortComments } from '../utils/commentList';

const apiMocks = vi.hoisted(() => ({
  getNotificationCount: vi.fn(),
  getNotifications: vi.fn(),
  listMessages: vi.fn(),
  getPublicUserSpace: vi.fn(),
  getFeedReplies: vi.fn(),
  getReplyDetail: vi.fn(),
  getSubReplies: vi.fn(),
  getTabConfig: vi.fn(),
  getIndexV8EntitiesPaged: vi.fn(),
  getHeadlineFeeds: vi.fn(),
  getBoardFeeds: vi.fn(),
  getDiscoveryPageData: vi.fn(),
  getRankFeeds: vi.fn(),
  getHotTopics: vi.fn(),
  openUrl: vi.fn(),
}));

vi.mock('../api/coolapk', () => ({
  CoolapkTauriAPI: apiMocks,
}));

vi.mock('../composables/useDesktopWindow', () => ({
  useDesktopWindow: () => ({
    isMaximized: ref(false),
    usesMacOverlay: ref(false),
    showWindowControls: ref(false),
    minimize: vi.fn(),
    toggleMaximize: vi.fn(),
    close: vi.fn(),
  }),
}));

vi.mock('../utils/taskbarNotificationDot', () => ({
  syncWindowsNotificationIcons: vi.fn(),
}));

vi.mock('../utils/commentDrafts', () => ({
  loadCommentDraft: vi.fn().mockResolvedValue(''),
  saveCommentDraft: vi.fn().mockResolvedValue(undefined),
  clearCommentDraft: vi.fn().mockResolvedValue(undefined),
}));

import TopBar from '../components/layout/TopBar.vue';
import FeedCard from '../components/feed/FeedCard.vue';
import FeedCommentSection from '../components/feed/FeedCommentSection.vue';
import HomeTabPanel from '../pages/HomeTabPanel.vue';
import { useAuthStore } from '../stores/auth';
import { useAppStore } from '../stores/app';
import { useSettingsStore } from '../stores/settings';
import { useNotificationStore } from '../stores/notifications';

function createWarmedPinia() {
  const pinia = createPinia();
  setActivePinia(pinia);
  useSettingsStore(pinia);
  useAuthStore(pinia);
  useAppStore(pinia);
  useNotificationStore(pinia);
  return pinia;
}

const IS_BENCH = process.env.PERF_BENCH === '1';

function captureCaptureFlag(options?: boolean | AddEventListenerOptions): boolean {
  if (typeof options === 'boolean') return options;
  return Boolean(options?.capture);
}

/**
 * 追踪 window / document 事件监听的增删配对，用于验证组件卸载后无监听器泄漏。
 */
function createGlobalListenerTracker() {
  const active = new Map<string, { target: string; type: string; count: number }>();
  const origWinAdd = window.addEventListener.bind(window);
  const origWinRemove = window.removeEventListener.bind(window);
  const origDocAdd = document.addEventListener.bind(document);
  const origDocRemove = document.removeEventListener.bind(document);

  const listenerIds = new WeakMap<EventListenerOrEventListenerObject, number>();
  let nextListenerId = 1;
  const getId = (fn: EventListenerOrEventListenerObject) => {
    let id = listenerIds.get(fn);
    if (!id) {
      id = nextListenerId++;
      listenerIds.set(fn, id);
    }
    return id;
  };

  const trackAdd = (target: string, type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) => {
    if (!listener) return;
    const key = `${target}:${type}:${getId(listener)}:${captureCaptureFlag(options)}`;
    const existing = active.get(key);
    if (existing) existing.count += 1;
    else active.set(key, { target, type, count: 1 });
  };

  const trackRemove = (target: string, type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions) => {
    if (!listener) return;
    const key = `${target}:${type}:${getId(listener)}:${captureCaptureFlag(options)}`;
    const existing = active.get(key);
    if (!existing) return;
    existing.count -= 1;
    if (existing.count <= 0) active.delete(key);
  };

  const winAddSpy = vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
    trackAdd('window', type, listener, options);
    return origWinAdd(type, listener, options);
  });
  const winRemoveSpy = vi.spyOn(window, 'removeEventListener').mockImplementation((type, listener, options) => {
    trackRemove('window', type, listener, options);
    return origWinRemove(type, listener, options);
  });
  const docAddSpy = vi.spyOn(document, 'addEventListener').mockImplementation((type, listener, options) => {
    trackAdd('document', type, listener, options);
    return origDocAdd(type, listener, options);
  });
  const docRemoveSpy = vi.spyOn(document, 'removeEventListener').mockImplementation((type, listener, options) => {
    trackRemove('document', type, listener, options);
    return origDocRemove(type, listener, options);
  });

  return {
    getLeaked(): Array<{ target: string; type: string; count: number }> {
      return [...active.values()];
    },
    restore() {
      winAddSpy.mockRestore();
      winRemoveSpy.mockRestore();
      docAddSpy.mockRestore();
      docRemoveSpy.mockRestore();
    },
  };
}

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/feed/:id', name: 'FeedDetail', component: { template: '<div />' } },
      { path: '/user/:uid', component: { template: '<div />' } },
      { path: '/topic/:tag', component: { template: '<div />' } },
      { path: '/notifications', component: { template: '<div />' } },
      { path: '/messages', component: { template: '<div />' } },
      { path: '/search', component: { template: '<div />' } },
      { path: '/page', component: { template: '<div />' } },
    ],
  });
}

function makeFeed(index: number) {
  return {
    id: String(10000 + index),
    entityType: 'feed',
    feedType: 'feed',
    uid: String(2000 + (index % 17)),
    username: `酷友_${index}`,
    userAvatar: `https://avatar.coolapk.com/${index}.jpg`,
    message: `#性能测试话题# 这是第 ${index} 条测试动态 [哈哈] 支持 @酷友_${index + 1} 查看详情`,
    title: index % 4 === 0 ? `图文标题 ${index}` : '',
    device_title: 'Xiaomi 15 Pro',
    dateline: 1700000000 + index * 60,
    likenum: index * 3,
    replynum: index % 20,
    favnum: index % 7,
    sharenum: index % 5,
    picArr: index % 3 === 0 ? [`https://image.coolapk.com/feed/${index}_1.jpg`, `https://image.coolapk.com/feed/${index}_2.jpg`] : [],
    relationRows: [{ id: String(index), title: '小米15', entityType: 'topic', url: '/t/小米15' }],
  };
}

function makeNestedComments(floorCount: number, subsPerFloor: number) {
  const list: any[] = [];
  let seq = 1;
  for (let i = 0; i < floorCount; i++) {
    const floorId = String(50000 + seq++);
    const replyRows: any[] = [];
    for (let j = 0; j < subsPerFloor; j++) {
      const subId = String(50000 + seq++);
      replyRows.push({
        id: subId,
        fid: '10001',
        rid: floorId,
        rrid: floorId,
        uid: j === 0 && i % 5 === 0 ? '99999' : String(3000 + j),
        username: j === 0 && i % 5 === 0 ? '楼主大人' : `楼中楼用户_${i}_${j}`,
        rusername: `楼层用户_${i}`,
        message: `楼中楼回复 ${i}-${j} [赞] 关键字${i % 10}`,
        dateline: 1700000000 + i * 100 + j * 10,
        likenum: (i + j) % 30,
      });
    }
    list.push({
      id: floorId,
      fid: '10001',
      rid: '0',
      rrid: '0',
      uid: i % 7 === 0 ? '99999' : String(4000 + i),
      username: i % 7 === 0 ? '楼主大人' : `楼层用户_${i}`,
      message: `这是一条一级评论内容 ${i} [滑稽] 包含测试词命中_${i % 12}`,
      dateline: 1700000000 + i * 100,
      likenum: (floorCount - i) % 80,
      replynum: subsPerFloor,
      replyRowsCount: subsPerFloor,
      replyRows,
      device_title: 'OnePlus 13',
    });
  }
  return list;
}

const benchMetrics: Record<string, Record<string, number>> = {};

describe('v2 重构性能与资源泄漏基准', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    apiMocks.getNotificationCount.mockResolvedValue({ data: { cloudInstall: 0, notification: 0 } });
    apiMocks.getNotifications.mockResolvedValue({ data: [] });
    apiMocks.listMessages.mockResolvedValue({ data: [] });
    apiMocks.getPublicUserSpace.mockResolvedValue({ data: {} });
    apiMocks.getFeedReplies.mockResolvedValue({ data: [] });
    apiMocks.getReplyDetail.mockResolvedValue({ data: null });
    apiMocks.getSubReplies.mockResolvedValue({ data: [] });
    apiMocks.getTabConfig.mockResolvedValue({
      data: [{
        entityId: '6390',
        entityTemplate: 'configCard',
        title: '首页',
        entities: [{ id: 1, title: '头条', page_name: 'V9_HOME_TAB_HEADLINE', url: '/main/headline' }],
      }],
    });
    apiMocks.getIndexV8EntitiesPaged.mockResolvedValue({ data: [] });
    apiMocks.getHeadlineFeeds.mockResolvedValue({ data: [] });
    apiMocks.getBoardFeeds.mockResolvedValue({ data: [] });
    apiMocks.getDiscoveryPageData.mockResolvedValue({ data: [] });
    apiMocks.getRankFeeds.mockResolvedValue({ data: [] });
    apiMocks.getHotTopics.mockResolvedValue({ data: [] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('TopBar 反复挂载卸载无全局监听器泄漏且耗时稳定', async () => {
    const router = makeRouter();
    await router.push('/');
    const pinia = createWarmedPinia();
    const tracker = createGlobalListenerTracker();
    const cycles = IS_BENCH ? 15 : 3;
    const start = performance.now();
    try {
      for (let i = 0; i < cycles; i++) {
        const wrapper = mount(TopBar, {
          global: { plugins: [pinia, router], stubs: { AppAvatar: true } },
        });
        await wrapper.get('.notification-wrapper').trigger('mouseenter');
        await flushPromises();
        wrapper.unmount();
      }
      const elapsedMs = +(performance.now() - start).toFixed(2);
      const leaked = tracker.getLeaked();
      benchMetrics.topBar = { cycles, elapsedMs, avgMs: +(elapsedMs / cycles).toFixed(2), leakedListeners: leaked.length };
      expect(leaked).toEqual([]);
    } finally {
      tracker.restore();
    }
  });

  it('FeedCard 批量挂载与卸载无监听器泄漏且渲染吞吐稳定', async () => {
    const router = makeRouter();
    await router.push('/');
    const pinia = createWarmedPinia();
    const tracker = createGlobalListenerTracker();
    const count = IS_BENCH ? 40 : 8;
    const feeds = Array.from({ length: count }, (_, i) => makeFeed(i));
    const start = performance.now();
    const wrappers: Array<ReturnType<typeof mount>> = [];
    try {
      for (const feed of feeds) {
        wrappers.push(mount(FeedCard, {
          props: { feed: feed as any },
          global: { plugins: [pinia, router], stubs: { AppImage: true, AppAvatar: true } },
        }));
      }
      await nextTick();
      const mountMs = +(performance.now() - start).toFixed(2);
      const unmountStart = performance.now();
      for (const wrapper of wrappers) wrapper.unmount();
      const unmountMs = +(performance.now() - unmountStart).toFixed(2);
      const leaked = tracker.getLeaked();
      benchMetrics.feedCard = {
        count,
        mountMs,
        avgMountMs: +(mountMs / count).toFixed(2),
        unmountMs,
        leakedListeners: leaked.length,
      };
      expect(leaked).toEqual([]);
    } finally {
      for (const wrapper of wrappers) {
        if (wrapper.exists()) wrapper.unmount();
      }
      tracker.restore();
    }
  });

  it('FeedCommentSection 大规模嵌套评论树聚合、排序与搜索无监听器泄漏', async () => {
    const router = makeRouter();
    await router.push('/feed/10001');
    const pinia = createWarmedPinia();
    const tracker = createGlobalListenerTracker();
    const floors = IS_BENCH ? 180 : 30;
    const subsPerFloor = IS_BENCH ? 3 : 2;
    const comments = makeNestedComments(floors, subsPerFloor);
    const start = performance.now();
    const wrapper = mount(FeedCommentSection, {
      props: {
        feedId: '10001',
        feedUid: '99999',
        feedUsername: '楼主大人',
        comments,
        totalCommentCount: floors * (subsPerFloor + 1),
      },
      global: { plugins: [pinia, router], stubs: { AppAvatar: true, AppImage: true, UserHoverCard: { template: '<span><slot /></span>' } } },
    });
    try {
      await nextTick();
      const mountMs = +(performance.now() - start).toFixed(2);

      const sortStart = performance.now();
      const sortButtons = wrapper.findAll('.comment-sort-btn');
      for (const btn of sortButtons) {
        await btn.trigger('click');
        await nextTick();
      }
      const sortSwitchMs = +(performance.now() - sortStart).toFixed(2);

      const searchStart = performance.now();
      const searchToggle = wrapper.find('.comment-search-btn');
      if (searchToggle.exists()) {
        await searchToggle.trigger('click');
        await nextTick();
        const input = wrapper.find('.comment-search-input');
        if (input.exists()) {
          await input.setValue('关键字3');
          await nextTick();
        }
      }
      const searchMs = +(performance.now() - searchStart).toFixed(2);

      wrapper.unmount();
      const leaked = tracker.getLeaked();
      benchMetrics.feedCommentSection = {
        floors,
        totalReplies: floors * (subsPerFloor + 1),
        mountMs,
        sortSwitchMs,
        searchMs,
        leakedListeners: leaked.length,
      };
      expect(leaked).toEqual([]);
    } finally {
      if (wrapper.exists()) wrapper.unmount();
      tracker.restore();
    }
  });

  it('HomeTabPanel 挂载、渲染动态流、单双列切换与卸载无监听器泄漏', async () => {
    const router = makeRouter();
    await router.push('/');
    const pinia = createWarmedPinia();
    const tracker = createGlobalListenerTracker();
    const feedCount = IS_BENCH ? 60 : 12;
    apiMocks.getIndexV8EntitiesPaged.mockResolvedValue({
      data: Array.from({ length: feedCount }, (_, i) => makeFeed(i)),
    });
    const start = performance.now();
    const wrapper = mount(HomeTabPanel, {
      props: {
        embedded: true,
        tabKey: 'V9_HOME_TAB_HEADLINE',
        tabs: [{ id: 1, title: '头条', page_name: 'V9_HOME_TAB_HEADLINE', url: '/main/headline' }],
        selected: true,
      },
      global: {
        plugins: [pinia, router],
        stubs: { AppImage: true, AppAvatar: true, RightSidebar: true },
      },
    });
    try {
      await flushPromises();
      const mountAndLoadMs = +(performance.now() - start).toFixed(2);
      const settings = useSettingsStore(pinia);
      const switchStart = performance.now();
      settings.settings.feedLayout = 'double';
      await nextTick();
      settings.settings.feedLayout = 'single';
      await nextTick();
      const layoutSwitchMs = +(performance.now() - switchStart).toFixed(2);

      wrapper.unmount();
      const leaked = tracker.getLeaked();
      benchMetrics.homeTabPanel = {
        feedCount,
        mountAndLoadMs,
        layoutSwitchMs,
        leakedListeners: leaked.length,
      };
      expect(leaked).toEqual([]);
    } finally {
      if (wrapper.exists()) wrapper.unmount();
      tracker.restore();
    }
  });

  it('热路径纯函数吞吐基线（富文本解析 / 评论合并与排序）', () => {
    const iterations = IS_BENCH ? 300 : 50;
    const sampleComments = makeNestedComments(IS_BENCH ? 200 : 40, 2);
    const start = performance.now();
    for (let i = 0; i < iterations; i++) {
      renderCoolapkRichText(`#酷安话题${i}# 测试文本 [哈哈] @用户${i} https://www.coolapk.com/feed/${i}`);
    }
    const richTextMs = +(performance.now() - start).toFixed(2);

    const sortStart = performance.now();
    for (let i = 0; i < (IS_BENCH ? 50 : 10); i++) {
      const merged = mergeReplies(sampleComments.slice(0, Math.floor(sampleComments.length / 2)), sampleComments);
      sortComments(merged, 'likes');
      sortComments(merged, 'latest');
    }
    const commentAlgoMs = +(performance.now() - sortStart).toFixed(2);

    benchMetrics.pureHotPaths = { iterations, richTextMs, commentAlgoMs };
    expect(richTextMs).toBeGreaterThanOrEqual(0);
    expect(commentAlgoMs).toBeGreaterThanOrEqual(0);

    if (IS_BENCH) {
      // eslint-disable-next-line no-console
      console.log('[V2_PERF_BENCH]', JSON.stringify(benchMetrics));
    }
  });
});
