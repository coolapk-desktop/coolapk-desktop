import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { defineComponent, nextTick, ref } from 'vue';

const apiMocks = vi.hoisted(() => ({
  getNotificationCount: vi.fn(),
  getNotifications: vi.fn(),
  listMessages: vi.fn(),
  getPublicUserSpace: vi.fn(),
  getFeedDetail: vi.fn(),
  getProductDetailByName: vi.fn(),
  openUrl: vi.fn(),
}));

const utilMocks = vi.hoisted(() => ({
  desktopNotify: vi.fn(),
  syncWindowsNotificationIcons: vi.fn(),
  markNotificationRead: vi.fn(),
  showToast: vi.fn(),
}));

vi.mock('../../../../api/coolapk', () => ({
  CoolapkTauriAPI: apiMocks,
}));
vi.mock('../../../../utils/desktopNotify', () => ({
  desktopNotify: utilMocks.desktopNotify,
}));
vi.mock('../../../../utils/taskbarNotificationDot', () => ({
  syncWindowsNotificationIcons: utilMocks.syncWindowsNotificationIcons,
}));
vi.mock('../../../../utils/notificationRead', () => ({
  markNotificationRead: utilMocks.markNotificationRead,
}));
vi.mock('../../../../utils/toast', () => ({
  showToast: utilMocks.showToast,
}));
vi.mock('../../../../composables/useDesktopWindow', () => ({
  useDesktopWindow: () => ({
    isMaximized: ref(false),
    usesMacOverlay: ref(false),
    showWindowControls: ref(false),
    minimize: vi.fn(),
    toggleMaximize: vi.fn(),
    close: vi.fn(),
  }),
}));

import TopBar from '../../TopBar.vue';

import {
  getMessagePreviewAvatar,
  getMessagePreviewPartnerUid,
  getMessagePreviewText,
  getMessagePreviewTime,
  getMessagePreviewUnreadLabel,
  getMessagePreviewUsername,
  getNotificationItemTime,
  getNotificationPreviewText,
  stripNotificationHtml,
  useTopBarNotifications,
} from '../useTopBarNotifications';
import {
  formatNum,
  getExpCurrent,
  getExpMax,
  getExpPercent,
  useTopBarAccountMenu,
} from '../useTopBarAccountMenu';
import { useSidebarPreviewPositioning } from '../useSidebarPreviewPositioning';
import type { SidebarPreview } from '../../sidebarPreview';
import { useAuthStore } from '../../../../stores/auth';
import { useNotificationStore } from '../../../../stores/notifications';
import { useSettingsStore } from '../../../../stores/settings';

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/notifications', component: { template: '<div />' } },
      { path: '/messages', component: { template: '<div />' } },
      { path: '/user/me', component: { template: '<div />' } },
      { path: '/favorites', component: { template: '<div />' } },
      { path: '/feed/:id', component: { template: '<div />' } },
    ],
  });
}

function mountComposable<T>(setupFn: () => T, pinia: ReturnType<typeof createPinia>, router: ReturnType<typeof makeRouter>) {
  let exposed!: T;
  const Host = defineComponent({
    setup() {
      exposed = setupFn();
      return () => null;
    },
  });
  const wrapper = mount(Host, {
    global: { plugins: [pinia, router] },
  });
  return { wrapper, result: exposed };
}

describe('TopBar composables 特征测试', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
    setActivePinia(createPinia());
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    apiMocks.getNotificationCount.mockResolvedValue({ data: { dateline: 1, notification: 0 } });
    apiMocks.getNotifications.mockResolvedValue({ data: [] });
    apiMocks.listMessages.mockResolvedValue({ data: [] });
    apiMocks.getPublicUserSpace.mockResolvedValue({ data: {} });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('useTopBarNotifications 纯函数与状态边界', () => {
    it('纯函数正确处理时间戳、HTML 清理、点赞文案、私信未读角标与时间格式', () => {
      expect(getNotificationItemTime({ likeTime: 300, dateline: 200, createTime: 100 })).toBe(300);
      expect(getNotificationItemTime({ dateline: '200' })).toBe(200);
      expect(getNotificationItemTime({ dateline: 'not-a-number' })).toBe(0);
      expect(stripNotificationHtml('<p>Hello <b>World</b></p>')).toBe('Hello World');

      expect(getNotificationPreviewText({
        key: 'like:1',
        apiType: 'feedLikeList',
        category: 'like',
        label: '收到的赞',
        item: { feedTypeName: '<b>图文</b>' },
      })).toBe('赞了你的图文');
      expect(getNotificationPreviewText({
        key: 'list:1',
        apiType: 'list',
        category: 'notification',
        label: '通知',
        item: { feedInfo: { message: '<span>回复内容</span>' } },
      })).toBe('回复内容');
      expect(getNotificationPreviewText({
        key: 'list:2',
        apiType: 'list',
        category: 'notification',
        label: '通知',
        item: {},
      })).toBe('点击查看通知详情');

      expect(getMessagePreviewPartnerUid({ key: '1', item: { messageUid: ' 888 ' }, unreadCount: 1 })).toBe('888');
      expect(getMessagePreviewUsername({ key: '1', item: { messageUserInfo: { username: '酷友A' } }, unreadCount: 1 })).toBe('酷友A');
      expect(getMessagePreviewUsername({ key: '1', item: {}, unreadCount: 1 })).toBe('未知酷友');
      expect(getMessagePreviewAvatar({ key: '1', item: { fromUserInfo: { userAvatar: 'https://a/1.png' } }, unreadCount: 1 })).toBe('https://a/1.png');
      expect(getMessagePreviewText({ key: '1', item: { last_message: '<i>hi</i>' }, unreadCount: 1 })).toBe('hi');
      expect(getMessagePreviewUnreadLabel({ key: '1', item: {}, unreadCount: 99 })).toBe('99');
      expect(getMessagePreviewUnreadLabel({ key: '1', item: {}, unreadCount: 100 })).toBe('99+');
      expect(getMessagePreviewTime({ key: '1', item: {}, unreadCount: 1 })).toBe('');
      expect(getMessagePreviewTime({ key: '1', item: { dateline: Math.floor(Date.now() / 1000) }, unreadCount: 1 })).toMatch(/^\d{2}:\d{2}$/);
    });

    it('轮询失败时按 2^n 指数退避（封顶 10 分钟），成功后恢复基础间隔且卸载清零监听器', async () => {
      vi.useFakeTimers();
      const pinia = createPinia();
      setActivePinia(pinia);
      const router = makeRouter();
      await router.push('/');
      const auth = useAuthStore(pinia);
      useSettingsStore(pinia);
      useNotificationStore(pinia);
      auth.user = { uid: '100', username: 'u', userAvatar: '' };
      auth.isLoggedIn = true;

      const winAddSpy = vi.spyOn(window, 'addEventListener');
      const winRemoveSpy = vi.spyOn(window, 'removeEventListener');
      const docAddSpy = vi.spyOn(document, 'addEventListener');
      const docRemoveSpy = vi.spyOn(document, 'removeEventListener');

      apiMocks.getNotificationCount
        .mockRejectedValueOnce(new Error('net 1')) // mount 立即请求 -> failureCount = 1 -> 下次 120s
        .mockRejectedValueOnce(new Error('net 2')) // +120s -> failureCount = 2 -> 下次 240s
        .mockResolvedValue({ data: { dateline: 2, notification: 0 } }); // +240s -> 成功 -> failureCount = 0 -> 下次 60s

      const { wrapper } = mountComposable(
        () => useTopBarNotifications({ router, sidebarMode: () => false, getSidebarPanel: () => undefined }),
        pinia,
        router,
      );
      await flushPromises();
      expect(apiMocks.getNotificationCount).toHaveBeenCalledTimes(1);

      // 60s 时尚未触发（已退避到 120s）
      await vi.advanceTimersByTimeAsync(60_000);
      expect(apiMocks.getNotificationCount).toHaveBeenCalledTimes(1);

      // 120s 时第 2 次触发并再次失败 -> 退避到 240s
      await vi.advanceTimersByTimeAsync(60_000);
      await flushPromises();
      expect(apiMocks.getNotificationCount).toHaveBeenCalledTimes(2);

      // 180s 时仍未触发，240s 时第 3 次触发并成功 -> 恢复 60s
      await vi.advanceTimersByTimeAsync(180_000);
      expect(apiMocks.getNotificationCount).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(60_000);
      await flushPromises();
      expect(apiMocks.getNotificationCount).toHaveBeenCalledTimes(3);

      // 恢复后 60s 即触发第 4 次
      await vi.advanceTimersByTimeAsync(60_000);
      await flushPromises();
      expect(apiMocks.getNotificationCount).toHaveBeenCalledTimes(4);

      // 切后台取消定时器，切回前台立即轮询
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(120_000);
      expect(apiMocks.getNotificationCount).toHaveBeenCalledTimes(4);

      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
      await flushPromises();
      expect(apiMocks.getNotificationCount).toHaveBeenCalledTimes(5);

      wrapper.unmount();
      // 卸载后移除配对监听且不再轮询
      expect(winRemoveSpy.mock.calls.filter(([t]) => t === 'focus').length)
        .toBe(winAddSpy.mock.calls.filter(([t]) => t === 'focus').length);
      expect(docRemoveSpy.mock.calls.filter(([t]) => t === 'visibilitychange').length)
        .toBe(docAddSpy.mock.calls.filter(([t]) => t === 'visibilitychange').length);

      await vi.advanceTimersByTimeAsync(300_000);
      expect(apiMocks.getNotificationCount).toHaveBeenCalledTimes(5);
    });

    it('悬浮关闭延时 220ms 且侧栏模式下面板内存在焦点时保持打开', async () => {
      vi.useFakeTimers();
      const pinia = createPinia();
      setActivePinia(pinia);
      const router = makeRouter();
      await router.push('/');

      const panel = document.createElement('div');
      const focusable = document.createElement('button');
      panel.appendChild(focusable);
      document.body.appendChild(panel);

      const sidebarPanels: Partial<Record<SidebarPreview, HTMLElement>> = {
        notifications: panel,
        messages: panel,
      };
      const sidebarModeRef = ref(true);

      const { wrapper, result } = mountComposable(
        () => useTopBarNotifications({
          router,
          sidebarMode: () => sidebarModeRef.value,
          getSidebarPanel: (key) => sidebarPanels[key],
        }),
        pinia,
        router,
      );

      try {
        result.handleNotificationMouseEnter();
        expect(result.isNotificationPopoverVisible.value).toBe(true);

        focusable.focus();
        result.handleNotificationMouseLeave();
        await vi.advanceTimersByTimeAsync(250);
        // 面板内有焦点 -> 侧栏模式下不自动收起
        expect(result.isNotificationPopoverVisible.value).toBe(true);

        focusable.blur();
        result.handleNotificationMouseLeave();
        await vi.advanceTimersByTimeAsync(220);
        expect(result.isNotificationPopoverVisible.value).toBe(false);

        // 私信浮层同样受焦点保护
        result.handleMessageMouseEnter();
        focusable.focus();
        result.handleMessageMouseLeave();
        await vi.advanceTimersByTimeAsync(250);
        expect(result.isMessagePopoverVisible.value).toBe(true);
      } finally {
        wrapper.unmount();
        panel.remove();
      }
    });

    it('通知状态版本号竞态守卫阻止旧响应写回红点，开启免打扰立即过滤收到的赞预览', async () => {
      const pinia = createPinia();
      setActivePinia(pinia);
      const router = makeRouter();
      await router.push('/');
      const auth = useAuthStore(pinia);
      const notifStore = useNotificationStore(pinia);
      const settingsStore = useSettingsStore(pinia);
      auth.user = { uid: '100', username: 'u', userAvatar: '' };
      auth.isLoggedIn = true;

      let resolveCount!: (v: any) => void;
      apiMocks.getNotificationCount.mockImplementationOnce(() => new Promise((r) => { resolveCount = r; }));

      const { wrapper, result } = mountComposable(
        () => useTopBarNotifications({ router, sidebarMode: () => false, getSidebarPanel: () => undefined }),
        pinia,
        router,
      );

      // 请求进行期间本地清除了通知（notificationStateVersion 递增）
      notifStore.notificationStateVersion += 1;
      resolveCount({ data: { dateline: 10, notification: 5 } });
      await flushPromises();
      expect(notifStore.unreadCount).toBe(0);

      // 开启点赞免打扰时立即过滤已有预览里的 like 条目
      result.notificationPreviews.value = [
        { key: 'like:1', apiType: 'feedLikeList', category: 'like', label: '收到的赞', item: { id: '1' } },
        { key: 'list:2', apiType: 'list', category: 'notification', label: '通知', item: { id: '2', note: '回复了你' } },
      ];
      settingsStore.settings.likeNotificationMuteUntil = Date.now() + 60_000;
      await nextTick();
      expect(result.notificationPreviews.value.map((p) => p.key)).toEqual(['list:2']);

      wrapper.unmount();
    });
  });

  describe('useTopBarAccountMenu 纯函数与焦点交互', () => {
    it('formatNum 与经验计算边界正确', () => {
      expect(formatNum(undefined)).toBe('0');
      expect(formatNum(0)).toBe('0');
      expect(formatNum(9999)).toBe('9999');
      expect(formatNum(10000)).toBe('1万');
      expect(formatNum(12500)).toBe('1.3万');

      expect(getExpCurrent(null)).toBe(0);
      expect(getExpCurrent({ experience: 42 })).toBe(42);
      expect(getExpMax(null)).toBe(100);
      expect(getExpMax({ level: 2, maxExp: 300 })).toBe(300);
      expect(getExpMax({ level: 3 })).toBe(500);
      expect(getExpMax({ level: 12 })).toBe(1200);
      expect(getExpPercent({ exp: 150, maxExp: 100 })).toBe(100);
      expect(getExpPercent({ exp: -5, maxExp: 100 })).toBe(0);
      expect(getExpPercent({ exp: 30, maxExp: 100 })).toBe(30);
    });

    it('悬浮离开受触发容器焦点保护，Esc 关闭并归还焦点给 profileTrigger，键盘触发切换浮层', async () => {
      vi.useFakeTimers();
      const pinia = createPinia();
      setActivePinia(pinia);
      const router = makeRouter();
      await router.push('/');
      const pushSpy = vi.spyOn(router, 'push');
      const auth = useAuthStore(pinia);
      auth.user = { uid: '42', username: '酷友', userAvatar: '' };
      auth.isLoggedIn = true;
      apiMocks.getPublicUserSpace.mockResolvedValue({ data: { fans: 99 } });

      const wrapperEl = document.createElement('div');
      const triggerBtn = document.createElement('button');
      const innerBtn = document.createElement('button');
      wrapperEl.append(triggerBtn, innerBtn);
      document.body.appendChild(wrapperEl);

      const { wrapper, result } = mountComposable(
        () => useTopBarAccountMenu({ router, sidebarMode: () => false, getSidebarPanel: () => undefined }),
        pinia,
        router,
      );

      try {
        result.profileTrigger.value = triggerBtn;

        // 键盘激活（detail === 0）展开浮层并拉取用户统计
        result.handleProfileTrigger({ detail: 0 } as MouseEvent);
        await flushPromises();
        expect(result.isPopoverVisible.value).toBe(true);
        expect(apiMocks.getPublicUserSpace).toHaveBeenCalledWith('42');

        // 焦点仍在触发器容器内时，mouseleave 220ms 后不会关闭
        innerBtn.focus();
        result.handleMouseLeave();
        await vi.advanceTimersByTimeAsync(250);
        expect(result.isPopoverVisible.value).toBe(true);

        // 按 Esc 关闭浮层并归还焦点到 profileTrigger
        const preventDefault = vi.fn();
        const stopPropagation = vi.fn();
        result.closeProfileFromKeyboard({ preventDefault, stopPropagation } as unknown as KeyboardEvent);
        expect(preventDefault).toHaveBeenCalled();
        expect(stopPropagation).toHaveBeenCalled();
        expect(result.isPopoverVisible.value).toBe(false);
        expect(document.activeElement).toBe(triggerBtn);

        // 鼠标点击（detail === 1）已登录跳 /user/me
        result.handleProfileTrigger({ detail: 1 } as MouseEvent);
        expect(pushSpy).toHaveBeenCalledWith('/user/me');
      } finally {
        wrapper.unmount();
        wrapperEl.remove();
      }
    });

    it('TopBar 模板 ref="profileTrigger" 正确绑定到 composable 返回的 ref，按 Esc 归还焦点', async () => {
      const pinia = createPinia();
      setActivePinia(pinia);
      const router = makeRouter();
      await router.push('/');
      const auth = useAuthStore(pinia);
      auth.user = { uid: '42', username: '酷友', userAvatar: '' };
      auth.isLoggedIn = true;

      const wrapper = mount(TopBar, {
        attachTo: document.body,
        global: { plugins: [pinia, router], stubs: { AppAvatar: true } },
      });
      try {
        const trigger = wrapper.get('button.user-profile-trigger');
        // detail=0 模拟键盘触发打开账号浮层
        trigger.element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
        await nextTick();
        expect(trigger.attributes('aria-expanded')).toBe('true');

        const menuBtn = wrapper.get('#topbar-account-panel .popover-menu-item');
        (menuBtn.element as HTMLButtonElement).focus();
        expect(document.activeElement).toBe(menuBtn.element);

        await wrapper.get('.user-profile-wrapper').trigger('keydown.esc');
        await nextTick();
        expect(trigger.attributes('aria-expanded')).toBe('false');
        expect(document.activeElement).toBe(trigger.element);
      } finally {
        wrapper.unmount();
      }
    });
  });

  describe('useSidebarPreviewPositioning 定位、焦点与 ResizeObserver 清理', () => {
    it('按侧栏锚点定位、Esc 归还焦点、路由变更重置且卸载断开 ResizeObserver', async () => {
      const pinia = createPinia();
      setActivePinia(pinia);
      const router = makeRouter();
      await router.push('/');

      const disconnected: number[] = [];
      const observed: Element[] = [];
      const OrigResizeObserver = globalThis.ResizeObserver;
      class MockResizeObserver {
        callback: ResizeObserverCallback;
        constructor(cb: ResizeObserverCallback) { this.callback = cb; }
        observe(target: Element) { observed.push(target); }
        unobserve() {}
        disconnect() { disconnected.push(1); }
      }
      globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

      const sidebar = document.createElement('aside');
      sidebar.className = 'main-sidebar';
      const anchor = document.createElement('button');
      sidebar.appendChild(anchor);
      const panel = document.createElement('div');
      panel.tabIndex = -1;
      document.body.append(sidebar, panel);

      vi.spyOn(sidebar, 'getBoundingClientRect').mockReturnValue({
        left: 0, right: 72, top: 0, bottom: 700, width: 72, height: 700, x: 0, y: 0, toJSON: () => ({}),
      });
      vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue({
        left: 10, right: 60, top: 120, bottom: 160, width: 50, height: 40, x: 10, y: 120, toJSON: () => ({}),
      });
      Object.defineProperty(panel, 'offsetWidth', { configurable: true, value: 300 });
      Object.defineProperty(panel, 'offsetHeight', { configurable: true, value: 240 });

      const sidebarMode = ref(true);
      const routePath = ref('/');
      const vis = {
        notifications: ref(false),
        messages: ref(false),
        account: ref(false),
      };
      const sidebarPanels: Partial<Record<SidebarPreview, HTMLElement>> = {};

      const { wrapper, result } = mountComposable(
        () => useSidebarPreviewPositioning({
          sidebarMode: () => sidebarMode.value,
          routeFullPath: () => routePath.value,
          sidebarPanels,
          visibility: vis,
          handlers: {
            openNotifications: () => { vis.notifications.value = true; },
            closeNotifications: () => { vis.notifications.value = false; },
            openMessages: () => { vis.messages.value = true; },
            closeMessages: () => { vis.messages.value = false; },
            openAccount: () => { vis.account.value = true; },
            closeAccount: () => { vis.account.value = false; },
          },
        }),
        pinia,
        router,
      );

      try {
        result.setSidebarPanel('notifications', panel);
        await result.openSidebarPreview('notifications', anchor, true);
        expect(vis.notifications.value).toBe(true);
        expect(result.sidebarPreviewStyle.value.left).toBe('80px');
        expect(result.sidebarPreviewStyle.value.top).toBe('120px');
        expect(observed).toContain(panel);
        expect(document.activeElement).toBe(panel);

        // Esc 键关闭并归还焦点给锚点
        const escEvent = { preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as KeyboardEvent;
        result.closeSidebarPreview('notifications', escEvent);
        expect(vis.notifications.value).toBe(false);
        expect(document.activeElement).toBe(anchor);

        // 重新打开后路由切换应自动重置
        await result.openSidebarPreview('notifications', anchor, false);
        expect(vis.notifications.value).toBe(true);
        routePath.value = '/notifications';
        await nextTick();
        expect(vis.notifications.value).toBe(false);

        const disconnectBeforeUnmount = disconnected.length;
        await result.openSidebarPreview('notifications', anchor, false);
        wrapper.unmount();
        expect(disconnected.length).toBeGreaterThan(disconnectBeforeUnmount);
      } finally {
        globalThis.ResizeObserver = OrigResizeObserver;
        sidebar.remove();
        panel.remove();
      }
    });
  });
});
