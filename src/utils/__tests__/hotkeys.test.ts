import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { registerGlobalHotkeys, REGISTERED_HOTKEY_IDS, EXTERNAL_HOTKEY_IDS } from '../hotkeys';
import { SHORTCUT_BRANCH_IDS, SHORTCUT_DEFINITIONS } from '../shortcuts';
import * as commentTracker from '../activeCommentTracker';
import { HOME_TAB_CYCLE_EVENT, HOME_TAB_REFRESH_EVENT } from '../homeTab';
import { consumePageTabTransition, resetPageTabTransition } from '../routeTransition';

const { push, replace, back, cycle, closeTab, getRecentlyClosedRoute, historyState, currentRoute } = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  back: vi.fn(),
  cycle: vi.fn(),
  closeTab: vi.fn(),
  getRecentlyClosedRoute: vi.fn(),
  historyState: { state: { back: null as string | null, forward: null as string | null } },
  currentRoute: { path: '/' },
}));

vi.mock('vue-router', () => ({
  useRouter: () => ({
    push,
    replace,
    back,
    forward: vi.fn(),
    options: { history: historyState },
    get currentRoute() { return { value: currentRoute }; },
  }),
}));

vi.mock('../../stores/pageTabs', () => ({
  usePageTabsStore: () => ({
    tabs: [{ id: 'home', generation: 0 }],
    activeId: 'home',
    cycle,
    // Ctrl+W 走带守卫的异步关闭入口。
    closeTab,
    getRecentlyClosedRoute,
  }),
}));

vi.mock('../../stores/app', () => ({
  useAppStore: () => ({
    isSearchOpen: false,
    isPublishOpen: false,
    activeImageViewer: null,
    openPublish: vi.fn(),
  }),
}));

vi.mock('../../stores/settings', () => ({
  useSettingsStore: () => ({
    settings: { zoom: 100 },
    toggleSidebar: vi.fn(),
    setZoom: vi.fn(),
  }),
}));

describe('快捷键清单与注册表单一真源', () => {
  const listedBranches = new Set(SHORTCUT_DEFINITIONS.map(d => d.branchId));

  it('清单覆盖 hotkeys.ts 全部已注册分支', () => {
    // 每个实际生效的 keydown 分支都必须在帮助清单里登记，防止快捷键页漏项。
    for (const id of REGISTERED_HOTKEY_IDS) {
      expect(listedBranches.has(id), `分支 ${id} 未收录进 SHORTCUT_DEFINITIONS`).toBe(true);
    }
    for (const id of EXTERNAL_HOTKEY_IDS) {
      expect(listedBranches.has(id), `外部分支 ${id} 未收录进 SHORTCUT_DEFINITIONS`).toBe(true);
    }
  });

  it('每个登记的分支 id 都有帮助页条目（漏登记直接失败）', () => {
    // 新增 keydown 分支时必须先在 SHORTCUT_BRANCH_IDS 登记（类型层强制），
    // 这条断言再强制它必须出现在帮助清单里，两步都漏不掉。
    for (const id of SHORTCUT_BRANCH_IDS) {
      expect(listedBranches.has(id), `分支 ${id} 已登记但没有帮助页条目`).toBe(true);
    }
  });

  it('清单不含没有分支背书的条目（不捏造未注册的快捷键）', () => {
    for (const d of SHORTCUT_DEFINITIONS) {
      expect(
        REGISTERED_HOTKEY_IDS.has(d.branchId) || EXTERNAL_HOTKEY_IDS.has(d.branchId),
        `清单条目 ${d.branchId}（${d.key}）没有任何注册分支背书`,
      ).toBe(true);
    }
  });

  it('缩放快捷键已收录进清单（此前清单遗漏）', () => {
    // 用户可见：快捷键帮助页能看到「放大界面 / 缩小界面」两行。
    const zoomIn = SHORTCUT_DEFINITIONS.filter(d => d.branchId === 'zoomIn');
    const zoomOut = SHORTCUT_DEFINITIONS.filter(d => d.branchId === 'zoomOut');
    expect(zoomIn.length).toBeGreaterThanOrEqual(1);
    expect(zoomOut.length).toBeGreaterThanOrEqual(1);
    expect(zoomIn.some(d => d.key.includes('Ctrl+='))).toBe(true);
    expect(zoomOut.some(d => d.key.includes('Ctrl+-'))).toBe(true);
  });
});

describe('registerGlobalHotkeys', () => {
  it('Ctrl+R 刷新首页当前栏目', () => {
    const listener = vi.fn();
    window.addEventListener(HOME_TAB_REFRESH_EVENT, listener);
    try {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, bubbles: true, cancelable: true }));
      expect(listener).toHaveBeenCalledOnce();
    } finally { window.removeEventListener(HOME_TAB_REFRESH_EVENT, listener); }
  });
  let unregister: () => void;

  beforeEach(() => {
    vi.clearAllMocks();
    resetPageTabTransition();
    historyState.state.back = null;
    // `vi.clearAllMocks` 会清掉实现，这里每个用例重新给出关闭结果。
    closeTab.mockResolvedValue('/feed/123');
    getRecentlyClosedRoute.mockReturnValue(null);
    push.mockResolvedValue(undefined);
    currentRoute.path = '/';
    cycle.mockReturnValue('/feed/123');
    commentTracker.resetActiveComments();
    unregister = registerGlobalHotkeys();
  });

  afterEach(() => {
    unregister();
    resetPageTabTransition();
    commentTracker.resetActiveComments();
  });

  it.each([['h', -1], ['l', 1]] as const)('%s 仅在首页请求切换栏目，成功时消费按键', (key, direction) => {
    const listener = vi.fn((event: Event) => event.preventDefault());
    const press = () => {
      const event = new KeyboardEvent('keydown', { key, cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(press()).toBe(false);
    window.addEventListener(HOME_TAB_CYCLE_EVENT, listener);
    try {
      expect(press()).toBe(true);
      expect((listener.mock.calls[0]?.[0] as CustomEvent).detail).toBe(direction);
      currentRoute.path = '/discover';
      expect(press()).toBe(false);
      expect(listener).toHaveBeenCalledOnce();
      expect(cycle).not.toHaveBeenCalled();
      expect(push).not.toHaveBeenCalled();
    } finally { window.removeEventListener(HOME_TAB_CYCLE_EVENT, listener); }
  });

  it('输入、组合键和栏目管理弹窗保留 H / L', () => {
    const listener = vi.fn();
    const input = document.createElement('input');
    const overlay = document.createElement('div');
    overlay.className = 'channel-manager-overlay';
    window.addEventListener(HOME_TAB_CYCLE_EVENT, listener);
    document.body.append(input);
    try {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', ctrlKey: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', isComposing: true }));
      document.body.append(overlay);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l' }));
      expect(listener).not.toHaveBeenCalled();
    } finally {
      input.remove();
      overlay.remove();
      window.removeEventListener(HOME_TAB_CYCLE_EVENT, listener);
    }
  });

  it.each([
    [{ key: 'Tab', ctrlKey: true }, 1],
    [{ key: 'Tab', ctrlKey: true, shiftKey: true }, -1],
    [{ key: 'PageDown', ctrlKey: true }, 1],
    [{ key: 'PageUp', ctrlKey: true }, -1],
    [{ key: '}', code: 'BracketRight', metaKey: true, shiftKey: true }, 1],
    [{ key: '{', code: 'BracketLeft', metaKey: true, shiftKey: true }, -1],
    [{ key: ']', metaKey: true, shiftKey: true }, 1],
    [{ key: '[', metaKey: true, shiftKey: true }, -1],
  ] as const)('标签切换 %j 使用方向 %i 并入栈当前路由', (init, direction) => {
    const event = new KeyboardEvent('keydown', { ...init, cancelable: true });
    window.dispatchEvent(event);
    expect(cycle).toHaveBeenCalledExactlyOnceWith(direction);
    // 切换页签用 push，保证随后后退能回到刚看过的那一页。
    expect(push).toHaveBeenCalledExactlyOnceWith('/feed/123');
    expect(replace).not.toHaveBeenCalled();
    expect(consumePageTabTransition()).toBe(true);
    expect(event.defaultPrevented).toBe(true);
  });

  it.each([
    { key: 'Tab', metaKey: true },
    { key: 'Tab' },
    { key: 'Tab', ctrlKey: true, altKey: true },
    { key: '[', metaKey: true },
    { key: 'PageUp' },
    { key: 'Tab', ctrlKey: true, isComposing: true },
  ])('保留系统、输入法和其他按键 %j', (init) => {
    const event = new KeyboardEvent('keydown', { ...init, cancelable: true });
    window.dispatchEvent(event);
    expect(cycle).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('输入框中也能切换标签，只有一个标签时不导航', () => {
    const input = document.createElement('input');
    document.body.appendChild(input);
    try {
      cycle.mockReturnValueOnce(null);
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true, bubbles: true }));
      expect(cycle).toHaveBeenCalledExactlyOnceWith(1);
      expect(push).not.toHaveBeenCalled();
    } finally { input.remove(); }
  });

  it('关闭当前页签仍走 replace，历史里不留下已关闭的页面', async () => {
    const event = new KeyboardEvent('keydown', { key: 'w', ctrlKey: true, cancelable: true });
    window.dispatchEvent(event);
    expect(closeTab).toHaveBeenCalledExactlyOnceWith('home');
    // 关闭入口是带守卫的异步方法，确认通过后才 replace。
    await vi.waitFor(() => expect(replace).toHaveBeenCalledExactlyOnceWith('/feed/123'));
    expect(push).not.toHaveBeenCalled();
    expect(consumePageTabTransition()).toBe(true);
    expect(event.defaultPrevented).toBe(true);
  });

  it('关闭守卫拒绝时不离开当前页面', async () => {
    closeTab.mockResolvedValue(null);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', ctrlKey: true, cancelable: true }));
    await vi.waitFor(() => expect(closeTab).toHaveBeenCalledOnce());
    await Promise.resolve();
    expect(replace).not.toHaveBeenCalled();
    expect(consumePageTabTransition()).toBe(false);
  });

  it.each([{ ctrlKey: true }, { metaKey: true }])('恢复标签快捷键 %j 使用 push 打开完整地址', (modifier) => {
    const closedRoute = '/feed/123?replyId=10';
    getRecentlyClosedRoute.mockReturnValue(closedRoute);
    const event = new KeyboardEvent('keydown', { key: 'T', shiftKey: true, ...modifier, cancelable: true });
    window.dispatchEvent(event);
    expect(push).toHaveBeenCalledExactlyOnceWith(closedRoute);
    expect(replace).not.toHaveBeenCalled();
    expect(consumePageTabTransition()).toBe(true);
    expect(event.defaultPrevented).toBe(true);
  });

  it('无关闭记录时不导航，导航进行中只处理一次，结束后可以再次恢复', async () => {
    const press = (repeat = false) => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'T', ctrlKey: true, shiftKey: true, repeat, cancelable: true }));
    press();
    expect(push).not.toHaveBeenCalled();

    getRecentlyClosedRoute.mockReturnValue('/feed/123');
    press(true);
    expect(push).not.toHaveBeenCalled();
    press();
    press();
    expect(push).toHaveBeenCalledExactlyOnceWith('/feed/123');

    await flushPromises();
    getRecentlyClosedRoute.mockReturnValue('/feed/456');
    press();
    expect(push).toHaveBeenNthCalledWith(2, '/feed/456');
  });

  it('Alt+← 有应用内上一页时后退', () => {
    historyState.state.back = '/feed/1';
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, cancelable: true }));
    expect(back).toHaveBeenCalledOnce();
    expect(replace).not.toHaveBeenCalled();
  });

  it('Alt+← 深链进入且没有上一页时走语义兜底页面', () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, cancelable: true }));
    expect(back).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledExactlyOnceWith('/');
  });

  it.each([
    ['/user/12345', '/user/12345'],
    ['/topic/摄影', '/topics'],
    ['/live/88', '/discover'],
    ['/settings/network', '/settings'],
  ])('Alt+← 在 %s 深链进入时回到语义上级栏目 %s', (path, fallback) => {
    currentRoute.path = path;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, cancelable: true }));
    expect(back).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledExactlyOnceWith(fallback);
  });

  it('尊重已处理的键盘事件，注销后不再切换标签', () => {
    const event = new KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true, cancelable: true });
    event.preventDefault();
    window.dispatchEvent(event);
    expect(cycle).not.toHaveBeenCalled();
    unregister();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true }));
    expect(cycle).not.toHaveBeenCalled();
  });

  it('dispatches feed-nav-comment when pressing c in non-typing target', () => {
    const listener = vi.fn();
    window.addEventListener('feed-nav-comment', listener);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true }));

    expect(listener).toHaveBeenCalledTimes(1);
    window.removeEventListener('feed-nav-comment', listener);
  });

  it('does not dispatch feed-nav-comment when pressing c in input target', () => {
    const listener = vi.fn();
    window.addEventListener('feed-nav-comment', listener);

    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true }));

    expect(listener).not.toHaveBeenCalled();
    window.removeEventListener('feed-nav-comment', listener);
    document.body.removeChild(input);
  });

  it('collapses active comments when pressing Escape', () => {
    const collapseFn = vi.fn();
    commentTracker.registerOpenComments('feed-1', collapseFn);

    expect(commentTracker.hasActiveComments()).toBe(true);

    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    window.dispatchEvent(event);

    expect(collapseFn).toHaveBeenCalledTimes(1);
    expect(commentTracker.hasActiveComments()).toBe(false);
  });

  it.each(['dialog-wrapper', 'image-viewer-backdrop', 'login-overlay', 'app-context-menu'])(
    '浮层 .%s 打开时 Esc 不再穿透收起背后评论区',
    (className) => {
      const collapseFn = vi.fn();
      commentTracker.registerOpenComments('feed-1', collapseFn);
      const overlay = document.createElement('div');
      overlay.className = className;
      document.body.appendChild(overlay);
      try {
        const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        window.dispatchEvent(event);
        expect(collapseFn).not.toHaveBeenCalled();
        expect(commentTracker.hasActiveComments()).toBe(true);
        expect(event.defaultPrevented).toBe(false);
      } finally {
        overlay.remove();
        commentTracker.resetActiveComments();
      }
    }
  );

  it('连续两次 Esc 不会收起屏幕外先前展开的评论', () => {
    const oldCollapse = vi.fn();
    const currentCollapse = vi.fn();
    commentTracker.registerOpenComments('old-feed', oldCollapse, () => false);
    commentTracker.registerOpenComments('current-feed', currentCollapse, () => true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(currentCollapse).toHaveBeenCalledOnce();
    expect(oldCollapse).not.toHaveBeenCalled();
  });
});
