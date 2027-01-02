import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { computed, defineComponent, inject, nextTick, onMounted, ref } from 'vue';
import { desktopFeedCommentsOpenKey, openDesktopFeedCommentsKey } from '../../../utils/desktopFeedComments';
import { routeNavigationIsHistory } from '../../../utils/routeScroll';
import * as diagnostics from '../../../utils/diagnosticLogger';

const routeState = vi.hoisted(() => ({ controls: false, android: false, value: null as any, back: vi.fn(), replace: vi.fn(), history: { back: '/' as string | null } }));
vi.mock('../../../composables/useDesktopWindow', () => ({ useDesktopWindow: () => ({ showWindowControls: computed(() => routeState.value.controls), usesMacOverlay: ref(false) }) }));

vi.mock('vue-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-router')>();
  const { reactive } = await import('vue');
  routeState.value = reactive({ path: '/', fullPath: '/' });
  return {
    ...actual,
    useRoute: () => routeState.value,
    useRouter: () => ({ push: vi.fn(), back: routeState.back, replace: routeState.replace, options: { history: { state: routeState.history } }, get currentRoute() { return { value: routeState.value }; } }),
  };
});

vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => routeState.android,
  invoke: vi.fn(),
}));

import AppShell from '../AppShell.vue';
import { useSettingsStore } from '../../../stores/settings';
import { useAppStore } from '../../../stores/app';

const TopBarStub = { template: '<div class="top-bar-stub"><slot name="narrow-navigation" /></div>' };
const MainSidebarStub = { template: '<div class="main-sidebar-stub" />' };
const PageTabBarStub = { template: '<div class="page-tab-bar-stub" />' };
const NetworkStatusBannerStub = { template: '<div class="network-status-banner-stub" />' };
const MobileTopBarStub = { template: '<div class="mobile-top-bar-stub" />' };
const MobileBottomNavStub = { template: '<div class="mobile-bottom-nav-stub" />' };

describe('AppShell', () => {
  it('只在看图层实际显示时暂停页面交互', async () => {
    const store = useAppStore();
    const settings = useSettingsStore();
    const wrapper = mount(AppShell, { global: { stubs: { TopBar: TopBarStub, MainSidebar: MainSidebarStub,
      PageTabBar: PageTabBarStub, NetworkStatusBanner: NetworkStatusBannerStub, MobileTopBar: MobileTopBarStub, MobileBottomNav: MobileBottomNavStub } } });
    try {
      store.openImageViewer(['https://img.example/photo.jpg']);
      await nextTick();
      expect(wrapper.attributes('inert')).toBeDefined();
      settings.settings.noImageMode = true;
      await nextTick();
      expect(wrapper.attributes('inert')).toBeUndefined();
      settings.settings.showImagesInDetail = true;
      store.openImageViewer(['https://img.example/photo.jpg'], 0, { fromDetail: true });
      await nextTick();
      expect(wrapper.attributes('inert')).toBeDefined();
      store.closeImageViewer();
      await nextTick();
      expect(wrapper.attributes('inert')).toBeUndefined();
    } finally { wrapper.unmount(); }
  });

  it('连续缩放经过侧栏临界宽度时，拖动停稳后才切换布局', async () => {
    vi.useFakeTimers();
    const previousWidth = window.innerWidth;
    window.innerWidth = 1210;
    const wrapper = mount(AppShell, { global: { stubs: { TopBar: TopBarStub, MainSidebar: MainSidebarStub,
      PageTabBar: PageTabBarStub, NetworkStatusBanner: NetworkStatusBannerStub, MobileTopBar: MobileTopBarStub, MobileBottomNav: MobileBottomNavStub } } });
    try {
      const sidebar = wrapper.get('.main-sidebar-stub');
      for (const width of [1196, 1204, 1096, 1104, 1096]) {
        window.innerWidth = width;
        window.dispatchEvent(new Event('resize'));
        await vi.advanceTimersByTimeAsync(40);
        expect(wrapper.classes()).not.toContain('hide-home-right-sidebar');
        expect(sidebar.attributes('compact')).toBe('false');
      }
      await vi.advanceTimersByTimeAsync(120);
      expect(wrapper.classes()).toContain('hide-home-right-sidebar');
      expect(sidebar.attributes('compact')).toBe('true');
    } finally {
      wrapper.unmount();
      window.innerWidth = previousWidth;
      window.dispatchEvent(new Event('resize'));
      vi.useRealTimers();
    }
  });

  it('话题详情使用页内标题栏，回到话题目录时恢复全局移动顶栏', async () => {
    Object.assign(routeState.value, { path: '/topics', fullPath: '/topics?tag=摄影', query: { tag: '摄影' } });
    const wrapper = mount(AppShell, { global: { stubs: { TopBar: TopBarStub, MainSidebar: MainSidebarStub,
      PageTabBar: PageTabBarStub, NetworkStatusBanner: NetworkStatusBannerStub, MobileTopBar: MobileTopBarStub, MobileBottomNav: MobileBottomNavStub } } });
    try {
      expect(wrapper.classes()).toContain('has-page-toolbar');
      expect(wrapper.findComponent(MobileTopBarStub).exists()).toBe(false);
      Object.assign(routeState.value, { fullPath: '/topics', query: {} });
      await nextTick();
      expect(wrapper.findComponent(MobileTopBarStub).exists()).toBe(true);
    } finally { wrapper.unmount(); Object.assign(routeState.value, { path: '/', fullPath: '/', query: {} }); }
  });

  it('Android 正文诊断按触发场景限频，且不记录用户文本或路由参数', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { userAgent: 'Android', platform: 'Android', maxTouchPoints: 5 });
    routeState.android = true;
    const log = vi.spyOn(diagnostics, 'logDiagnostic').mockImplementation(() => {});
    const hit = vi.fn();
    const originalHit = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: hit });
    const wrapper = mount(AppShell, {
      slots: { default: '<div class="route-transition-stage"><div class="user-page-wrapper"><article class="feed-card">私有动态正文</article></div></div>' },
      global: { stubs: { TopBar: TopBarStub, MainSidebar: MainSidebarStub, PageTabBar: PageTabBarStub,
        NetworkStatusBanner: NetworkStatusBannerStub, MobileTopBar: MobileTopBarStub, MobileBottomNav: MobileBottomNavStub } },
    });
    try {
      hit.mockReturnValue(wrapper.get('.feed-card').element);
      Object.assign(routeState.value, { name: 'User', path: '/user/123456', fullPath: '/user/123456' });
      await nextTick();
      vi.advanceTimersByTime(500);
      const list = wrapper.get('.user-page-wrapper');
      await list.trigger('scroll');
      vi.advanceTimersByTime(500);
      await list.trigger('scroll');
      vi.advanceTimersByTime(500);
      const samples = log.mock.calls.filter(([, module, event]) => module === 'layout' && event === 'content_probe');
      expect(samples).toHaveLength(2);
      expect(samples[0][3]).toContain('reason=user_enter');
      expect(samples[1][3]).toContain('reason=user_scroll');
      expect(samples[1][3]).toContain(':feed:article');
      expect(samples[1][3]).not.toMatch(/私有动态正文|123456/);
      expect(hit).toHaveBeenCalledTimes(6);
    } finally {
      wrapper.unmount();
      routeState.android = false;
      routeState.value.name = undefined;
      if (originalHit) Object.defineProperty(document, 'elementFromPoint', originalHit);
      else Reflect.deleteProperty(document, 'elementFromPoint');
      vi.useRealTimers();
    }
  });

  it.each(['/notifications', '/search'])('%s 只显示页面自带的工具栏，离开后恢复移动顶栏', async (path) => {
    Object.assign(routeState.value, { path, fullPath: path });
    const wrapper = mount(AppShell, { global: { stubs: { TopBar: TopBarStub, MainSidebar: MainSidebarStub, PageTabBar: PageTabBarStub, NetworkStatusBanner: NetworkStatusBannerStub, MobileTopBar: MobileTopBarStub, MobileBottomNav: MobileBottomNavStub } } });
    try {
      expect(wrapper.find('.mobile-top-bar-stub').exists()).toBe(false);
      expect(wrapper.classes().includes('has-search-navigation')).toBe(path === '/search');
      Object.assign(routeState.value, { path: '/my-plugins', fullPath: '/my-plugins' });
      await nextTick();
      expect(wrapper.classes()).toContain('has-plugins-navigation');
      expect(wrapper.find('.mobile-top-bar-stub').exists()).toBe(false);
      Object.assign(routeState.value, { path: '/', fullPath: '/' });
      await nextTick();
      expect(wrapper.classes()).not.toContain('has-search-navigation');
      expect(wrapper.classes()).not.toContain('has-plugins-navigation');
      expect(wrapper.find('.mobile-top-bar-stub').exists()).toBe(true);
    } finally { wrapper.unmount(); }
  });

  it.each(['/search', '/other-list'])('%s 可通过滚动容器标记复用阅读收起判定', async (path) => {
    const previousWidth = window.innerWidth;
    window.innerWidth = 390;
    Object.assign(routeState.value, { path, fullPath: path });
    useSettingsStore().settings.autoHideMobileNavigation = true;
    const wrapper = mount(AppShell, {
      slots: { default: '<div data-reading-scroll>列表</div><div class="unmarked">其他区域</div>' },
      global: { stubs: { TopBar: TopBarStub, MainSidebar: MainSidebarStub, PageTabBar: PageTabBarStub, NetworkStatusBanner: NetworkStatusBannerStub, MobileTopBar: MobileTopBarStub, MobileBottomNav: MobileBottomNavStub } },
    });
    try {
      const unmarked = wrapper.get<HTMLElement>('.unmarked');
      await unmarked.trigger('wheel', { deltaY: 100 });
      unmarked.element.scrollTop = 100;
      await unmarked.trigger('scroll');
      expect(wrapper.classes()).not.toContain('reading-navigation-hidden');
      const list = wrapper.get<HTMLElement>('[data-reading-scroll]');
      await list.trigger('wheel', { deltaY: 100 });
      list.element.scrollTop = 100;
      await list.trigger('scroll');
      expect(wrapper.classes()).toContain('reading-navigation-hidden');
      await list.trigger('wheel', { deltaY: -20 });
      list.element.scrollTop = 80;
      await list.trigger('scroll');
      expect(wrapper.classes()).not.toContain('reading-navigation-hidden');
    } finally {
      wrapper.unmount();
      window.innerWidth = previousWidth;
      window.dispatchEvent(new Event('resize'));
    }
  });

  it.each([['/', 'feed-scroll-container'], ['/digital', 'digital-content'], ['/discover', 'discover-scroll-container']])('%s 从详情返回时恢复离开前的导航高度，继续反向滚动仍能展开', async (path, listClass) => {
    const previousWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true });
    Object.assign(routeState.value, { path, fullPath: path });
    const settings = useSettingsStore(); settings.settings.disableAutoMobileMode = false; settings.settings.autoHideMobileNavigation = true;
    const wrapper = mount(AppShell, { slots: { default: `<div class="mobile-home-pager"><div class="${listClass}">阅读内容</div></div>` }, global: { stubs: { TopBar: TopBarStub, MainSidebar: MainSidebarStub, PageTabBar: PageTabBarStub, NetworkStatusBanner: NetworkStatusBannerStub, MobileTopBar: MobileTopBarStub, MobileBottomNav: MobileBottomNavStub } } });
    try {
      const list = wrapper.get(`.${listClass}`);
      await list.trigger('wheel', { deltaY: 100 });
      (list.element as HTMLElement).scrollTop = 100; await list.trigger('scroll');
      expect(wrapper.classes()).toContain('reading-navigation-hidden');
      Object.assign(routeState.value, { path: '/feed/42', fullPath: '/feed/42?scrollTo=comments' }); await nextTick();
      expect(wrapper.classes()).not.toContain('reading-navigation-hidden');
      routeNavigationIsHistory.value = true;
      Object.assign(routeState.value, { path, fullPath: path }); await nextTick();
      expect(wrapper.classes()).toContain('reading-navigation-hidden');
      expect((list.element as HTMLElement).scrollTop).toBe(100);
      await list.trigger('wheel', { deltaY: -20 });
      (list.element as HTMLElement).scrollTop = 80; await list.trigger('scroll');
      expect(wrapper.classes()).not.toContain('reading-navigation-hidden');
    } finally { wrapper.unmount(); window.innerWidth = previousWidth; window.dispatchEvent(new Event('resize')); routeNavigationIsHistory.value = false; }
  });
  it.each(['Android', 'iPhone'])('%s 话题栏目吸顶后合并玻璃，离开吸顶位置或页面后恢复', async (device) => {
    vi.stubGlobal('navigator', { userAgent: device, platform: device, maxTouchPoints: 5 });
    const previousWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true });
    setActivePinia(createPinia());
    Object.assign(routeState.value, { path: '/topic/iOS', fullPath: '/topic/iOS', controls: false });
    const wrapper = mount(AppShell, { slots: { default: '<div class="page-container"><div class="topic-sticky-controls">讨论</div></div>' }, global: { stubs: { TopBar: TopBarStub, MainSidebar: MainSidebarStub, PageTabBar: PageTabBarStub, NetworkStatusBanner: NetworkStatusBannerStub, MobileTopBar: MobileTopBarStub, MobileBottomNav: MobileBottomNavStub } } });
    try {
      vi.spyOn(wrapper.get('.mobile-reading-topbar').element, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 390, 80));
      let controlsTop = 160;
      vi.spyOn(wrapper.get('.topic-sticky-controls').element, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, controlsTop, 390, 100));
      await wrapper.get('.page-container').trigger('scroll');
      expect(wrapper.classes()).not.toContain('topic-glass-joined');
      controlsTop = 80;
      await wrapper.get('.page-container').trigger('scroll');
      expect(wrapper.classes()).toContain('topic-glass-joined');
      controlsTop = 160;
      await wrapper.get('.page-container').trigger('scroll');
      expect(wrapper.classes()).not.toContain('topic-glass-joined');
      controlsTop = 80;
      await wrapper.get('.page-container').trigger('scroll');
      routeState.value.path = routeState.value.fullPath = '/';
      await nextTick();
      expect(wrapper.classes()).not.toContain('topic-glass-joined');
    } finally { wrapper.unmount(); Object.defineProperty(window, 'innerWidth', { value: previousWidth, configurable: true, writable: true }); vi.restoreAllMocks(); vi.unstubAllGlobals(); }
  });

  it.each([
    ['/', 'feed-scroll-container', '<div class="mobile-home-pager"><section aria-hidden="false"><div class="feed-scroll-container">阅读内容</div></section></div>'],
    ['/digital', 'digital-content', '<div class="digital-page"><nav class="digital-side-list">分类</nav><section aria-hidden="false"><div class="digital-content">阅读内容</div></section><section inert aria-hidden="true"><div class="digital-content background-list">后台栏目</div></section></div>'],
    ['/digital', 'digital-server-content', '<div class="digital-page"><div class="digital-server-content">阅读内容</div></div>'],
    ['/discover', 'discover-scroll-container', '<div class="discovery-pager"><section aria-hidden="false"><div class="discover-scroll-container">阅读内容</div></section><section inert aria-hidden="true"><div class="discover-scroll-container background-list">后台栏目</div></section></div>'],
  ])('%s 的 %s 滚动收起，反向滚动、浮层、设置和布局切换恢复导航', async (path, className, content) => {
    const previousWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true });
    setActivePinia(createPinia());
    routeState.value.path = routeState.value.fullPath = path;
    routeState.value.controls = true;
    const settings = useSettingsStore(), app = useAppStore();
    settings.settings.disableAutoMobileMode = false;
    const wrapper = mount(AppShell, { slots: { default: content }, global: { stubs: {
      TopBar: TopBarStub, MainSidebar: MainSidebarStub, PageTabBar: PageTabBarStub,
      NetworkStatusBanner: NetworkStatusBannerStub, MobileTopBar: MobileTopBarStub, MobileBottomNav: MobileBottomNavStub,
    } } });
    try {
      const list = wrapper.get(`.${className}`);
      const background = wrapper.find('.background-list');
      if (background.exists()) {
        await background.trigger('wheel', { deltaY: 100 });
        (background.element as HTMLElement).scrollTop = 100;
        await background.trigger('scroll');
        expect(wrapper.classes()).not.toContain('reading-navigation-hidden');
      }
      const sidebar = wrapper.find('.digital-side-list');
      if (sidebar.exists()) {
        await sidebar.trigger('wheel', { deltaY: 100 });
        (sidebar.element as HTMLElement).scrollTop = 100;
        await sidebar.trigger('scroll');
        expect(wrapper.classes()).not.toContain('reading-navigation-hidden');
      }
      const hide = async () => {
        (list.element as HTMLElement).scrollTop = 0;
        await list.trigger('scroll');
        await list.trigger('wheel', { deltaY: 100 });
        (list.element as HTMLElement).scrollTop = 100;
        await list.trigger('scroll');
        expect(wrapper.classes()).toContain('reading-navigation-hidden');
        expect(wrapper.get('.mobile-reading-topbar-content').attributes('aria-hidden')).toBe('true');
        expect(wrapper.find('.top-bar-stub').exists()).toBe(true);
      };
      await hide();
      await list.trigger('wheel', { deltaY: -30 });
      (list.element as HTMLElement).scrollTop = 70;
      await list.trigger('scroll');
      expect(wrapper.classes()).not.toContain('reading-navigation-hidden');
      await hide(); app.isSearchOpen = true; await nextTick();
      expect(wrapper.classes()).not.toContain('reading-navigation-hidden');
      expect(wrapper.get('.mobile-reading-topbar-content').attributes('inert')).toBeUndefined();
      app.isSearchOpen = false; await nextTick(); await hide();
      app.isPublishOpen = true; await nextTick(); expect(wrapper.classes()).not.toContain('reading-navigation-hidden');
      app.isPublishOpen = false; await nextTick(); await hide();
      settings.settings.autoHideMobileNavigation = false; await nextTick(); expect(wrapper.classes()).not.toContain('reading-navigation-hidden');
      settings.settings.autoHideMobileNavigation = true; await nextTick(); await hide();
      routeState.value.path = routeState.value.fullPath = '/me'; await nextTick();
      expect(wrapper.classes()).not.toContain('reading-navigation-hidden');
      routeState.value.path = routeState.value.fullPath = path; await nextTick(); await hide();
      window.innerWidth = 1280; window.dispatchEvent(new Event('resize')); await nextTick();
      expect(wrapper.classes()).not.toContain('reading-navigation-hidden');
    } finally { wrapper.unmount(); window.innerWidth = previousWidth; window.dispatchEvent(new Event('resize')); }
  });

  it('桌面窄窗口在固定标题栏返回，宽窗口和移动平台不增加入口', async () => {
    const previousWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 600, configurable: true, writable: true });
    Object.assign(routeState.value, { path: '/feed/42', fullPath: '/feed/42', controls: true });
    const wrapper = mount(AppShell, { global: { stubs: { TopBar: TopBarStub, MainSidebar: MainSidebarStub, PageTabBar: PageTabBarStub, NetworkStatusBanner: NetworkStatusBannerStub, MobileTopBar: MobileTopBarStub, MobileBottomNav: MobileBottomNavStub } } });
    window.dispatchEvent(new Event('resize'));
    await nextTick();
    expect(wrapper.find('.top-bar-stub .narrow-titlebar-back').exists()).toBe(true);
    wrapper.get('main').element.scrollTop = 3000;
    await wrapper.get('.narrow-titlebar-back').trigger('click');
    expect(routeState.back).toHaveBeenCalledOnce();
    routeState.history.back = null;
    await wrapper.get('.narrow-titlebar-back').trigger('click');
    expect(routeState.replace).toHaveBeenCalledWith('/');
    // 深链详情没有应用内上一页时，按当前路由返回语义上级栏目，而不是一律回首页。
    routeState.replace.mockClear();
    Object.assign(routeState.value, { path: '/user/12345', fullPath: '/user/12345' });
    await nextTick();
    await wrapper.get('.narrow-titlebar-back').trigger('click');
    expect(routeState.replace).toHaveBeenCalledWith('/user/12345');
    routeState.replace.mockClear();
    Object.assign(routeState.value, { path: '/topic/摄影', fullPath: '/topic/摄影' });
    await nextTick();
    await wrapper.get('.narrow-titlebar-back').trigger('click');
    expect(routeState.replace).toHaveBeenCalledWith('/topics');
    Object.assign(routeState.value, { path: '/feed/42', fullPath: '/feed/42' });
    await nextTick();
    routeState.value.controls = false;
    await nextTick();
    expect(wrapper.find('.narrow-titlebar-back').exists()).toBe(false);
    routeState.value.controls = true;
    Object.defineProperty(window, 'innerWidth', { value: 1200, configurable: true, writable: true });
    window.dispatchEvent(new Event('resize'));
    await nextTick();
    expect(wrapper.find('.narrow-titlebar-back').exists()).toBe(false);
    wrapper.unmount();
    Object.defineProperty(window, 'innerWidth', { value: previousWidth, configurable: true, writable: true });
  });
  it('普通列表打开右侧评论保留页面实例，关闭侧栏、设置与导航清除侧栏', async () => {
    const previousWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 1400, configurable: true, writable: true });
    const Page = defineComponent({ setup() {
      const openComments = inject(openDesktopFeedCommentsKey)!;
      const commentsOpen = inject(desktopFeedCommentsOpenKey)!;
      return { openComments, commentsOpen };
    }, template: '<div :data-comments-open="commentsOpen"><button class="open-right-comments" @click="openComments({ id: \'42\', message: \'正文\' })">评论</button></div>' });
    const wrapper = mount(AppShell, { slots: { default: Page }, global: { stubs: {
      TopBar: TopBarStub, MainSidebar: MainSidebarStub, PageTabBar: PageTabBarStub,
      NetworkStatusBanner: NetworkStatusBannerStub, MobileTopBar: MobileTopBarStub, MobileBottomNav: MobileBottomNavStub,
      DesktopFeedCommentPanel: { props: ['feed'], template: '<aside class="right-comments-stub">{{ feed.id }}<button @click="$emit(\'close\')">关闭</button></aside>' },
    } } });
    const settings = useSettingsStore();
    settings.settings.desktopFeedDetailOnClick = false;
    settings.settings.desktopCommentsOnRight = true;
    window.dispatchEvent(new Event('resize'));
    await nextTick();
    const page = wrapper.get('.open-right-comments').element;
    expect(wrapper.get('[data-comments-open]').attributes('data-comments-open')).toBe('false');
    await wrapper.get('.open-right-comments').trigger('click');
    expect(wrapper.get('[data-comments-open]').attributes('data-comments-open')).toBe('true');
    expect(wrapper.get('.right-comments-stub').text()).toContain('42');
    expect(wrapper.get('.open-right-comments').element).toBe(page);
    await wrapper.get('.right-comments-stub button').trigger('click');
    expect(wrapper.find('.right-comments-stub').exists()).toBe(false);
    expect(wrapper.get('[data-comments-open]').attributes('data-comments-open')).toBe('false');
    await wrapper.get('.open-right-comments').trigger('click');
    settings.settings.desktopCommentsOnRight = false;
    await nextTick();
    expect(wrapper.find('.right-comments-stub').exists()).toBe(false);
    expect(wrapper.get('[data-comments-open]').attributes('data-comments-open')).toBe('false');
    settings.settings.desktopCommentsOnRight = true;
    await nextTick();
    await wrapper.get('.open-right-comments').trigger('click');
    Object.assign(routeState.value, { path: '/discover', fullPath: '/discover' });
    await nextTick();
    expect(wrapper.find('.right-comments-stub').exists()).toBe(false);
    expect(wrapper.get('[data-comments-open]').attributes('data-comments-open')).toBe('false');
    Object.assign(routeState.value, { path: '/', fullPath: '/' });
    await nextTick();
    await wrapper.get('.open-right-comments').trigger('click');
    Object.defineProperty(window, 'innerWidth', { value: 900, configurable: true, writable: true });
    window.dispatchEvent(new Event('resize'));
    await nextTick();
    expect(wrapper.find('.right-comments-stub').exists()).toBe(false);
    expect(wrapper.get('[data-comments-open]').attributes('data-comments-open')).toBe('false');
    wrapper.unmount();
    Object.defineProperty(window, 'innerWidth', { value: previousWidth, configurable: true, writable: true });
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  beforeEach(() => {
    routeNavigationIsHistory.value = false;
    setActivePinia(createPinia());
    vi.clearAllMocks();
    Object.assign(routeState.value, { path: '/', fullPath: '/', controls: false });
    routeState.history.back = '/';
  });

  it.each([['iPhone', true], ['Macintosh', true], ['Android', false], ['Windows', false]] as const)('%s 内容页返回手势按平台启用，浮层打开时不穿透', async (device, supported) => {
    vi.stubGlobal('navigator', { userAgent: device, platform: device, maxTouchPoints: 5 });
    Object.assign(routeState.value, { path: '/feed/42', fullPath: '/feed/42' });
    const wrapper = mount(AppShell, { global: { stubs: { TopBar: TopBarStub, MainSidebar: MainSidebarStub,
      PageTabBar: PageTabBarStub, NetworkStatusBanner: NetworkStatusBannerStub,
      MobileTopBar: MobileTopBarStub, MobileBottomNav: MobileBottomNavStub } } });
    await nextTick();
    const surface = wrapper.get('main').element;
    function swipe() {
      for (const [type, x] of [['touchstart', 10], ['touchmove', 110], ['touchend', 110]] as const) {
        const event = new Event(type, { bubbles: true, cancelable: true });
        const point = { clientX: x, clientY: 100, identifier: 0 };
        Object.defineProperties(event, { touches: { value: type === 'touchend' ? [] : [point] }, changedTouches: { value: [point] } });
        surface.dispatchEvent(event);
      }
    }
    swipe();
    if (!supported) {
      expect(routeState.back).not.toHaveBeenCalled();
      expect(routeState.replace).not.toHaveBeenCalled();
      wrapper.unmount();
      return;
    }
    expect(routeState.back).toHaveBeenCalledOnce();
    useAppStore().openSearch();
    swipe();
    expect(routeState.back).toHaveBeenCalledOnce();
    useAppStore().closeSearch();
    const dialog = document.createElement('div');
    dialog.className = 'dialog-wrapper';
    document.body.appendChild(dialog);
    swipe();
    expect(routeState.back).toHaveBeenCalledOnce();
    dialog.remove();
    routeState.history.back = null;
    swipe();
    expect(routeState.replace).toHaveBeenCalledWith('/');
    Object.assign(routeState.value, { path: '/', fullPath: '/' });
    swipe();
    expect(routeState.back).toHaveBeenCalledOnce();
    wrapper.unmount();
  });

  it.each(['/digital', '/discover', '/me', '/messages', '/feed/123', '/settings/appearance', '/favorites', '/user/123', '/search'])('%s 切换布局保留路由内容实例、输入和滚动状态', async path => {
    Object.assign(routeState.value, { path, fullPath: path });
    const load = vi.fn();
    const Page = defineComponent({ setup() { onMounted(load); }, template: '<div class="page-state"><input value="未发送的内容" /></div>' });
    const wrapper = mount(AppShell, {
      slots: { default: Page },
      global: { stubs: { TopBar: TopBarStub, MainSidebar: MainSidebarStub, PageTabBar: PageTabBarStub,
        NetworkStatusBanner: NetworkStatusBannerStub, MobileTopBar: MobileTopBarStub, MobileBottomNav: MobileBottomNavStub } },
    });
    const original = wrapper.find('.page-state').element;
    original.scrollTop = 320;
    const settings = useSettingsStore();
    for (const disabled of [true, false, true, false]) {
      settings.settings.disableAutoMobileMode = disabled;
      window.dispatchEvent(new Event('resize'));
      await nextTick();
      expect(wrapper.find('.page-state').element).toBe(original);
      expect(original.scrollTop).toBe(320);
      expect((wrapper.find('input').element as HTMLInputElement).value).toBe('未发送的内容');
      expect(load).toHaveBeenCalledTimes(1);
    }
    wrapper.unmount();
  });

  it('四个主栏目显示底栏，子页面隐藏，返回主栏目恢复', async () => {
    const wrapper = mount(AppShell, {
      global: { stubs: { TopBar: TopBarStub, MainSidebar: MainSidebarStub,
        PageTabBar: PageTabBarStub, NetworkStatusBanner: NetworkStatusBannerStub,
        MobileTopBar: MobileTopBarStub, MobileBottomNav: MobileBottomNavStub } },
    });
    for (const path of ['/digital', '/discover', '/me', '/', '/messages', '/messages?uid=123',
      '/feed/123', '/settings/appearance', '/my-plugins', '/my-plugins/store', '/favorites', '/user/123', '/search']) {
      Object.assign(routeState.value, { path: path.split('?')[0], fullPath: path });
      await nextTick();
      const visible = ['/', '/digital', '/discover', '/me'].includes(path);
      expect(wrapper.findComponent(MobileBottomNavStub).exists(), path).toBe(visible);
      expect(wrapper.classes().includes('has-mobile-bottom-nav'), path).toBe(visible);
    }
    Object.assign(routeState.value, { path: '/me', fullPath: '/me' });
    await nextTick();
    expect(wrapper.findComponent(MobileBottomNavStub).exists()).toBe(true);
    wrapper.unmount();
  });

  it('默认状态下渲染移动端顶栏和底栏，且不包含 prevent-mobile-layout 类名', () => {
    const wrapper = mount(AppShell, {
      global: {
        stubs: {
          TopBar: TopBarStub,
          MainSidebar: MainSidebarStub,
          PageTabBar: PageTabBarStub,
          NetworkStatusBanner: NetworkStatusBannerStub,
          MobileTopBar: MobileTopBarStub,
          MobileBottomNav: MobileBottomNavStub,
        },
      },
    });

    expect(wrapper.classes()).not.toContain('prevent-mobile-layout');
    expect(wrapper.findComponent(MobileTopBarStub).exists()).toBe(true);
    expect(wrapper.findComponent(MobileBottomNavStub).exists()).toBe(true);
  });

  it('开启 disableAutoMobileMode 时隐藏移动端顶栏和底栏，且添加 prevent-mobile-layout 类名', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const settingsStore = useSettingsStore(pinia);
    settingsStore.settings.disableAutoMobileMode = true;

    const wrapper = mount(AppShell, {
      global: {
        plugins: [pinia],
        stubs: {
          TopBar: TopBarStub,
          MainSidebar: MainSidebarStub,
          PageTabBar: PageTabBarStub,
          NetworkStatusBanner: NetworkStatusBannerStub,
          MobileTopBar: MobileTopBarStub,
          MobileBottomNav: MobileBottomNavStub,
        },
      },
    });

    expect(wrapper.classes()).toContain('prevent-mobile-layout');
    expect(wrapper.findComponent(MobileTopBarStub).exists()).toBe(false);
    expect(wrapper.findComponent(MobileBottomNavStub).exists()).toBe(false);
  });

  it('非核心列表的阅读收起使用合成层 FLIP 状态，并在结束、跳转或切回宽屏时清理；数码与发现直接走纯合成位移', async () => {
    const previousWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true });
    window.dispatchEvent(new Event('resize'));
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
    }));
    setActivePinia(createPinia());
    routeState.value.path = routeState.value.fullPath = '/favorites';
    useSettingsStore().settings.disableAutoMobileMode = false;
    useSettingsStore().settings.autoHideMobileNavigation = true;

    const createdAnims: Array<{ cancel: ReturnType<typeof vi.fn>; onfinish: null | (() => void); oncancel: null | (() => void) }> = [];
    const wrapper = mount(AppShell, {
      slots: { default: '<div class="fav-page"><div data-reading-scroll style="height: 200px; overflow: auto">阅读内容</div></div>' },
      global: {
        stubs: {
          TopBar: TopBarStub, MainSidebar: MainSidebarStub, PageTabBar: PageTabBarStub,
          NetworkStatusBanner: NetworkStatusBannerStub, MobileTopBar: MobileTopBarStub, MobileBottomNav: MobileBottomNavStub,
        },
      },
    });
    try {
      const topbar = wrapper.get('.mobile-reading-topbar').element as HTMLElement;
      const stack = wrapper.get('.mobile-reading-topbar-stack').element as HTMLElement;
      const body = wrapper.get('.app-body').element as HTMLElement;
      vi.spyOn(topbar, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, 390, wrapper.classes().includes('reading-navigation-hidden') && !wrapper.classes().includes('is-reading-topbar-animating') ? 0 : 80));
      vi.spyOn(stack, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 390, 80));
      vi.spyOn(body, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, wrapper.classes().includes('reading-navigation-hidden') || wrapper.classes().includes('is-reading-topbar-animating') ? 0 : 80, 390, 760));
      for (const target of [stack, body]) {
        target.animate = vi.fn().mockImplementation(() => {
          const anim = { cancel: vi.fn(), onfinish: null as null | (() => void), oncancel: null as null | (() => void) };
          createdAnims.push(anim);
          return anim as unknown as Animation;
        }) as unknown as typeof target.animate;
      }

      const list = wrapper.get('[data-reading-scroll]');
      await list.trigger('wheel', { deltaY: 120 });
      (list.element as HTMLElement).scrollTop = 120;
      await list.trigger('scroll');
      await nextTick();
      expect(wrapper.classes()).toContain('reading-navigation-hidden');
      expect(wrapper.classes()).toContain('is-reading-topbar-animating');
      expect(createdAnims.length).toBeGreaterThanOrEqual(2);

      // 完成后清理动画状态。
      createdAnims.forEach(a => a.onfinish?.());
      await nextTick();
      expect(wrapper.classes()).not.toContain('is-reading-topbar-animating');

      // 再次展开期间发生路由切换时立即取消并复位，避免跨页残留。
      await list.trigger('wheel', { deltaY: -40 });
      (list.element as HTMLElement).scrollTop = 80;
      await list.trigger('scroll');
      await nextTick();
      expect(wrapper.classes()).toContain('is-reading-topbar-animating');

      Object.assign(routeState.value, { path: '/me', fullPath: '/me' });
      await nextTick();
      expect(wrapper.classes()).not.toContain('is-reading-topbar-animating');
      expect(body.style.transform).toBe('');

      // 在详情回退切宽屏时也会取消收起动画。
      Object.assign(routeState.value, { path: '/favorites', fullPath: '/favorites' });
      await nextTick();
      (list.element as HTMLElement).scrollTop = 0;
      await list.trigger('scroll');
      await list.trigger('wheel', { deltaY: 120 });
      (list.element as HTMLElement).scrollTop = 120;
      await list.trigger('scroll');
      await nextTick();
      expect(wrapper.classes()).toContain('is-reading-topbar-animating');

      Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true, writable: true });
      window.dispatchEvent(new Event('resize'));
      await nextTick();
      expect(wrapper.classes()).not.toContain('is-reading-topbar-animating');
      expect(wrapper.classes()).not.toContain('reading-navigation-hidden');
    } finally {
      wrapper.unmount();
      Object.defineProperty(window, 'innerWidth', { value: previousWidth, configurable: true, writable: true });
      window.dispatchEvent(new Event('resize'));
      routeState.value.path = routeState.value.fullPath = '/';
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });

  it('发现与数码栏目使用零重排纯 CSS 位移收起，不触发 is-reading-topbar-animating', async () => {
    const previousWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true });
    window.dispatchEvent(new Event('resize'));
    setActivePinia(createPinia());
    routeState.value.path = routeState.value.fullPath = '/discover';
    useSettingsStore().settings.disableAutoMobileMode = false;
    useSettingsStore().settings.autoHideMobileNavigation = true;
    const wrapper = mount(AppShell, {
      slots: { default: '<div class="discovery-pager"><section aria-hidden="false"><div class="discover-scroll-container">阅读内容</div></section></div>' },
      global: {
        stubs: {
          TopBar: TopBarStub, MainSidebar: MainSidebarStub, PageTabBar: PageTabBarStub,
          NetworkStatusBanner: NetworkStatusBannerStub, MobileTopBar: MobileTopBarStub, MobileBottomNav: MobileBottomNavStub,
        },
      },
    });
    try {
      const list = wrapper.get('.discover-scroll-container');
      await list.trigger('wheel', { deltaY: 120 });
      (list.element as HTMLElement).scrollTop = 120;
      await list.trigger('scroll');
      await nextTick();
      expect(wrapper.classes()).toContain('reading-navigation-hidden');
      expect(wrapper.classes()).toContain('has-discovery-navigation');
      expect(wrapper.classes()).not.toContain('is-reading-topbar-animating');
      expect(wrapper.findAll('.mobile-safe-edge-blur > span')).toHaveLength(4);

      const { isRouteTransitionActive } = await import('../../../utils/compositorMotion');
      expect(wrapper.classes()).not.toContain('is-route-transitioning');
      isRouteTransitionActive.value = true;
      await nextTick();
      expect(wrapper.classes()).toContain('is-route-transitioning');
      isRouteTransitionActive.value = false;
      await nextTick();
      expect(wrapper.classes()).not.toContain('is-route-transitioning');
    } finally {
      wrapper.unmount();
      Object.defineProperty(window, 'innerWidth', { value: previousWidth, configurable: true, writable: true });
      window.dispatchEvent(new Event('resize'));
      routeState.value.path = routeState.value.fullPath = '/';
    }
  });
});
