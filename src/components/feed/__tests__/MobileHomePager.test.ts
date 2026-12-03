import { mount, flushPromises } from '@vue/test-utils';
import { defineComponent, onUpdated, ref } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
const api = vi.hoisted(() => ({ config: vi.fn() }));
vi.mock('../../../api/coolapk', () => ({ CoolapkTauriAPI: { getTabConfig: api.config } }));
import MobileHomePager from '../MobileHomePager.vue';
import HomePage from '../../../pages/HomePage.vue';
import { useSettingsStore } from '../../../stores/settings';
import { desktopFeedCommentsOpenKey } from '../../../utils/desktopFeedComments';
import { HOME_TAB_CYCLE_EVENT } from '../../../utils/homeTab';
import { mobileHomeToolbarTargetKey, mobileReadingNavigationKey } from '../../../composables/useMobileReadingNavigation';
const progress = vi.fn();
const Tabs = defineComponent({ name: 'FeedTabs', props: ['activeKey', 'tabs', 'swipeProgress'], setup(_, { expose }) { expose({ setSwipeProgress: progress }); }, template: '<nav />' });
const panelUpdated = vi.fn();
const Panel = defineComponent({ name: 'HomeTabPanel', props: ['tabKey', 'selected', 'preview'], setup() { onUpdated(panelUpdated); }, template: '<div class="panel-stub"><div class="nested" style="overflow-x:auto">内容</div></div>' });
let now = 0, sequence = 0;
let notifyResize: () => void;
const frames = new Map<number, FrameRequestCallback>();
function pointer(target: Element | Window, type: string, x: number, y = 120) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperties(event, { pointerId: { value: 1 }, isPrimary: { value: true }, pointerType: { value: 'touch' } });
  target.dispatchEvent(event);
}
function tick() { const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback(now)); }
function finish() { now += 300; tick(); }
async function render() {
  const wrapper = mount(MobileHomePager, { global: { stubs: { HomeTabPanel: Panel, FeedTabs: Tabs } } });
  await flushPromises(); return wrapper;
}
describe('移动首页一体滑动', () => {
  beforeEach(() => {
    localStorage.clear(); setActivePinia(createPinia());
    useSettingsStore().settings.defaultHomeTab = 'digest';
    api.config.mockResolvedValue({ data: [{ entityId: '6390', entities: [
      { title: '关注', page_name: 'follow', url: '/follow' },
      { title: '头条', page_name: 'digest', url: '/main/headline' },
      { title: '热榜', page_name: 'hot', url: '/hot' },
    ] }] });
    now = 0; frames.clear(); sequence = 0; progress.mockClear();
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.set(++sequence, cb); return sequence; });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    vi.stubGlobal('ResizeObserver', class { constructor(callback: () => void) { notifyResize = callback; } observe() {} disconnect() {} });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(360);
    HTMLElement.prototype.setPointerCapture = vi.fn();
    HTMLElement.prototype.hasPointerCapture = vi.fn(() => true);
    HTMLElement.prototype.releasePointerCapture = vi.fn();
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  it.each([false, true])('栏目快捷键按可见顺序双向循环并跳过隐藏栏目（窄屏：%s）', async (mobile) => {
    const settings = useSettingsStore().settings;
    settings.homeTabOrder = ['hot', 'follow', 'digest'];
    const w = mount(MobileHomePager, { props: { mobile }, global: {
      stubs: { HomeTabPanel: Panel, FeedTabs: Tabs, RightSidebar: true, FeedLayoutToggle: true },
    } });
    const cycle = (direction: number) => window.dispatchEvent(new CustomEvent(HOME_TAB_CYCLE_EVENT, { detail: direction, cancelable: true }));
    try {
      await flushPromises();
      const tabs = w.findComponent({ name: 'FeedTabs' });
      expect(tabs.props('activeKey')).toBe('digest');
      expect(cycle(1)).toBe(false);
      finish(); await flushPromises();
      expect(tabs.props('activeKey')).toBe('hot');
      expect(cycle(-1)).toBe(false);
      finish(); await flushPromises();
      expect(tabs.props('activeKey')).toBe('digest');
      settings.homeTabOrder = ['hot', '__hidden__follow', 'digest'];
      await flushPromises();
      expect(cycle(-1)).toBe(false);
      finish(); await flushPromises();
      expect(tabs.props('activeKey')).toBe('hot');
      settings.homeTabOrder = ['hot', '__hidden__follow', '__hidden__digest'];
      await flushPromises();
      expect(cycle(1)).toBe(true);
    } finally { w.unmount(); }
    expect(cycle(1)).toBe(true);
  });
  it('窄屏主栏目进入外壳顶栏，跨断点保留同一组标签', async () => {
    const hidden = ref(false);
    const reset = vi.fn(() => { hidden.value = false; });
    const target = ref<HTMLElement | null>(null);
    const w = mount(MobileHomePager, { global: {
      provide: { [mobileReadingNavigationKey as symbol]: { hidden, reset }, [mobileHomeToolbarTargetKey as symbol]: target },
      stubs: { HomeTabPanel: Panel, FeedTabs: Tabs, RightSidebar: true },
    } });
    try {
      await flushPromises();
      const toolbar = w.get('.home-toolbar').element;
      target.value = document.createElement('div');
      reset.mockClear(); hidden.value = true;
      await flushPromises();
      expect(w.get('.pager-page[data-tab-key="digest"]').attributes('inert')).toBeUndefined();
      expect(w.get('.pager-page[data-tab-key="follow"]').attributes('inert')).toBeDefined();
      expect(target.value.querySelector('.home-toolbar')).toBe(toolbar);
      expect(w.find('.home-toolbar').exists()).toBe(false);
      w.findComponent({ name: 'FeedTabs' }).vm.$emit('update:activeKey', 'hot');
      finish(); await flushPromises();
      expect(reset).toHaveBeenCalledOnce();
      expect(hidden.value).toBe(false);
      await w.setProps({ mobile: false });
      expect(w.get('.home-toolbar').element).toBe(toolbar);
      expect(target.value.querySelector('.home-toolbar')).toBeNull();
      await w.setProps({ mobile: true });
      expect(target.value.querySelector('.home-toolbar')).toBe(toolbar);
    } finally { w.unmount(); }
  });
  it('右侧评论展开时隐藏推荐栏，关闭后恢复同一实例并保留栏目和滚动', async () => {
    const commentsOpen = ref(false);
    const sidebarMounted = vi.fn();
    const Sidebar = defineComponent({ setup() { sidebarMounted(); }, template: '<aside class="recommendations-stub" />' });
    const w = mount(MobileHomePager, { props: { mobile: false }, global: {
      provide: { [desktopFeedCommentsOpenKey as symbol]: commentsOpen },
      stubs: { HomeTabPanel: Panel, FeedTabs: Tabs, FeedLayoutToggle: true, RightSidebar: Sidebar },
    } });
    await flushPromises();
    const tabs = w.findComponent({ name: 'FeedTabs' });
    tabs.vm.$emit('update:activeKey', 'hot'); finish(); await flushPromises();
    const original = w.get('.pager-page[data-tab-key="hot"] .panel-stub').element;
    original.scrollTop = 460;
    const sidebar = w.get('.recommendations-stub').element;
    const configCalls = api.config.mock.calls.length;
    for (const open of [true, false, true, false]) {
      commentsOpen.value = open; await flushPromises();
      expect(w.get('.recommendations-stub').element).toBe(sidebar);
      expect((sidebar as HTMLElement).style.display).toBe(open ? 'none' : '');
      expect(w.get('.pager-page[data-tab-key="hot"] .panel-stub').element).toBe(original);
      expect(original.scrollTop).toBe(460);
      expect(tabs.props('activeKey')).toBe('hot');
      expect(api.config.mock.calls.length).toBe(configCalls);
    }
    expect(sidebarMounted).toHaveBeenCalledTimes(1);
    expect(useSettingsStore().settings.showHomeMonthlyRank).toBe(true);
    expect(useSettingsStore().settings.showHomeHotTopics).toBe(true);
    await w.setProps({ mobile: true });
    expect((sidebar as HTMLElement).style.display).toBe('none');
    w.unmount();
  });
  it('缩放时保留栏目相对位置，下一帧更新触摸手势宽度', async () => {
    const w = await render();
    const track = w.get<HTMLElement>('.pager-track').element;
    const viewport = w.get('.pager-viewport').element;
    const before = track.style.transform;
    expect(before).toContain('-100%');
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(480);
    notifyResize(); notifyResize();
    await flushPromises();
    expect(track.style.transform).toBe(before);
    expect(frames.size).toBe(1);
    finish(); await flushPromises();
    expect(track.style.transform).toBe(before);
    pointer(viewport, 'pointerdown', 300);
    pointer(window, 'pointermove', 180);
    tick(); await flushPromises();
    expect(track.style.transform).toContain('-125%');
    pointer(window, 'pointercancel', 180);
    finish(); await flushPromises();
    notifyResize();
    w.unmount();
    expect(frames.size).toBe(0);
  });
  it('跨过移动断点和关闭自动移动布局时保留当前栏目、页面实例与滚动位置', async () => {
    const listeners = new Set<() => void>();
    let narrow = false;
    vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
      matches: query === '(max-width: 720px)' && narrow,
      media: query, addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    } as unknown as MediaQueryList));
    const w = mount(HomePage, { global: { stubs: { HomeTabPanel: Panel, FeedTabs: Tabs, RightSidebar: true, FeedLayoutToggle: true } } });
    await flushPromises();
    const tabs = w.findComponent({ name: 'FeedTabs' });
    tabs.vm.$emit('update:activeKey', 'hot'); await flushPromises();
    const original = w.find('.pager-page[data-tab-key="hot"] .panel-stub').element;
    const sidebar = w.findComponent({ name: 'RightSidebar' }).element;
    original.scrollTop = 460;
    const calls = api.config.mock.calls.length;
    for (const mobile of [true, false, true]) {
      narrow = mobile; listeners.forEach(listener => listener()); await flushPromises();
      expect(tabs.props('activeKey')).toBe('hot');
      expect(w.find('.pager-page[data-tab-key="hot"] .panel-stub').element).toBe(original);
      expect(original.scrollTop).toBe(460);
      expect(w.findComponent({ name: 'RightSidebar' }).element).toBe(sidebar);
      expect(api.config.mock.calls.length).toBe(calls);
    }
    useSettingsStore().settings.disableAutoMobileMode = true; await flushPromises();
    expect(w.find('.desktop-home-pager').exists()).toBe(true);
    expect(w.find('.pager-page[data-tab-key="hot"] .panel-stub').element).toBe(original);
    expect(original.scrollTop).toBe(460);
    expect(api.config.mock.calls.length).toBe(calls);
    w.unmount(); expect(listeners.size).toBe(0);
  });
  it('拖动中同时移动页面与指示条，松手完成相邻切页', async () => {
    const w = await render(), viewport = w.find('.pager-viewport').element;
    pointer(viewport, 'pointerdown', 300); now = 100; pointer(window, 'pointermove', 156); tick(); await flushPromises();
    expect(Number.parseFloat(w.get<HTMLElement>('.pager-track').element.style.transform.split('translate3d(')[1]!)).toBeCloseTo(-140);
    expect(progress).toHaveBeenLastCalledWith(1.4);
    pointer(window, 'pointerup', 156); finish(); await flushPromises();
    expect(w.findComponent({ name: 'FeedTabs' }).props('activeKey')).toBe('hot'); w.unmount();
  });
  it('短距离慢拖和取消手势回弹，不误切换', async () => {
    const w = await render(), viewport = w.find('.pager-viewport').element;
    pointer(viewport, 'pointerdown', 200); now = 100; pointer(window, 'pointermove', 176);
    pointer(window, 'pointerup', 176); finish(); await flushPromises();
    expect(w.findComponent({ name: 'FeedTabs' }).props('activeKey')).toBe('digest');
    pointer(viewport, 'pointerdown', 300); now += 100; pointer(window, 'pointermove', 100);
    pointer(window, 'pointercancel', 100); finish(); await flushPromises();
    expect(w.findComponent({ name: 'FeedTabs' }).props('activeKey')).toBe('digest'); w.unmount();
  });
  it('连续触摸每帧只更新轨道和指示条，不重新渲染内容页', async () => {
    const w = await render(), viewport = w.get('.pager-viewport').element;
    try {
      pointer(viewport, 'pointerdown', 300);
      pointer(window, 'pointermove', 280); tick(); await flushPromises();
      panelUpdated.mockClear(); progress.mockClear();
      for (const x of [270, 260, 250]) pointer(window, 'pointermove', x);
      expect(frames.size).toBe(1);
      tick(); await flushPromises();
      expect(progress).toHaveBeenCalledTimes(1);
      expect(panelUpdated).not.toHaveBeenCalled();
      pointer(window, 'pointercancel', 250); finish(); await flushPromises();
    } finally { w.unmount(); }
  });
  it('拖动不唤醒已访问的远处栏目', async () => {
    api.config.mockResolvedValueOnce({ data: [{ entityId: '6390', entities: Array.from({ length: 6 }, (_, i) => ({ title: `栏目${i}`, page_name: `tab${i}`, url: `/tab${i}` })) }] });
    const w = await render();
    try {
      const tabs = w.findComponent({ name: 'FeedTabs' });
      tabs.vm.$emit('update:activeKey', 'tab5'); finish(); await flushPromises();
      tabs.vm.$emit('update:activeKey', 'tab0'); finish(); await flushPromises();
      pointer(w.get('.pager-viewport').element, 'pointerdown', 300);
      pointer(window, 'pointermove', 270); tick(); await flushPromises();
      const far = w.findAllComponents(Panel).find(panel => panel.props('tabKey') === 'tab5')!;
      expect(far.props('preview')).toBe(false);
      expect(far.props('selected')).toBe(false);
    } finally { w.unmount(); }
  });
  it('相邻栏目在手指按下前已准备内容，普通链接也允许横滑且不会误打开', async () => {
    const w = await render();
    try {
      const panels = w.findAllComponents(Panel);
      expect(panels.every(panel => panel.props('preview'))).toBe(true);
      const link = document.createElement('a'); link.href = '/feed/123';
      w.get('.pager-page[data-tab-key="digest"] .panel-stub').element.appendChild(link);
      pointer(link, 'pointerdown', 300); now += 100; pointer(window, 'pointermove', 100);
      const click = new MouseEvent('click', { bubbles: true, cancelable: true });
      link.dispatchEvent(click); expect(click.defaultPrevented).toBe(true);
      pointer(window, 'pointerup', 100); finish(); await flushPromises();
      expect(w.findComponent({ name: 'FeedTabs' }).props('activeKey')).toBe('hot');
    } finally { w.unmount(); }
  });
  it('竖向浏览和卡片内部横向滚动不触发整页切换', async () => {
    const w = await render(), viewport = w.find('.pager-viewport').element;
    pointer(viewport, 'pointerdown', 200); pointer(window, 'pointermove', 190, 220); pointer(window, 'pointerup', 190, 220);
    const nested = w.find('.pager-page[data-tab-key="digest"] .nested').element;
    Object.defineProperty(nested, 'scrollWidth', { value: 600 });
    pointer(nested, 'pointerdown', 300); pointer(window, 'pointermove', 80); pointer(window, 'pointerup', 80);
    finish(); await flushPromises(); expect(w.findComponent({ name: 'FeedTabs' }).props('activeKey')).toBe('digest'); w.unmount();
  });
  it('触控板纵向滚动混入的横向分量不切栏目、也不吞掉滚动刻度', async () => {
    const w = mount(MobileHomePager, { props: { mobile: false }, global: { stubs: { HomeTabPanel: Panel, FeedTabs: Tabs, FeedLayoutToggle: true, RightSidebar: true } } });
    await flushPromises();
    const viewport = w.get('.pager-viewport').element;
    const wheel = (deltaX: number, deltaY: number) => {
      const event = new WheelEvent('wheel', { deltaX, deltaY, bubbles: true, cancelable: true });
      viewport.dispatchEvent(event);
      return event;
    };
    // 斜向手势：横向分量略大，但整体仍是纵向浏览。
    const diagonal = [wheel(40, 30), wheel(30, 26), wheel(45, 28), wheel(0, 32)];
    expect(diagonal.every(event => event.defaultPrevented)).toBe(false);
    expect(w.findComponent({ name: 'FeedTabs' }).props('activeKey')).toBe('digest');
    // 慢速横划产生的小幅事件也应累计，达到切页距离前不拦截。
    const slowHorizontal = Array.from({ length: 6 }, () => wheel(8, 0));
    expect(slowHorizontal.every(event => !event.defaultPrevented)).toBe(true);
    expect(w.findComponent({ name: 'FeedTabs' }).props('activeKey')).toBe('digest');
    const horizontal = wheel(8, 0);
    expect(horizontal.defaultPrevented).toBe(true);
    await flushPromises();
    expect(w.findComponent({ name: 'FeedTabs' }).props('activeKey')).toBe('hot');
    w.unmount();
  });

  it('首尾没有相邻栏目时不拦截滚轮滚动', async () => {
    const w = mount(MobileHomePager, { props: { mobile: false }, global: { stubs: { HomeTabPanel: Panel, FeedTabs: Tabs, FeedLayoutToggle: true, RightSidebar: true } } });
    await flushPromises();
    const viewport = w.get('.pager-viewport').element;
    w.findComponent({ name: 'FeedTabs' }).vm.$emit('update:activeKey', 'follow');
    await flushPromises();
    const event = new WheelEvent('wheel', { deltaX: -120, deltaY: 0, bubbles: true, cancelable: true });
    viewport.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(w.findComponent({ name: 'FeedTabs' }).props('activeKey')).toBe('follow');
    w.unmount();
  });

  it('点击栏目使用相同动画，返回栏目保留原内容页实例', async () => {
    const w = await render(), original = w.find('.pager-page[data-tab-key="digest"] .panel-stub').element;
    const tabs = w.findComponent({ name: 'FeedTabs' }); tabs.vm.$emit('update:activeKey', 'hot');
    now += 100; const pending = [...frames.values()]; frames.clear(); pending.forEach(cb => cb(now)); await flushPromises();
    expect(progress.mock.lastCall![0]).toBeGreaterThan(1); expect(progress.mock.lastCall![0]).toBeLessThan(2);
    finish(); await flushPromises(); tabs.vm.$emit('update:activeKey', 'digest'); finish(); await flushPromises();
    expect(w.find('.pager-page[data-tab-key="digest"] .panel-stub').element).toBe(original); w.unmount();
  });
  it('首尾与数码栏目一样限制越界，滑动后阻止点击内容', async () => {
    const w = await render(), tabs = w.findComponent({ name: 'FeedTabs' });
    tabs.vm.$emit('update:activeKey', 'follow'); finish(); await flushPromises();
    const viewport = w.find('.pager-viewport').element;
    pointer(viewport, 'pointerdown', 100); now += 100; pointer(window, 'pointermove', 200); tick(); await flushPromises();
    expect(progress).toHaveBeenLastCalledWith(0);
    const click = new MouseEvent('click', { bubbles: true, cancelable: true }); viewport.dispatchEvent(click); expect(click.defaultPrevented).toBe(true);
    pointer(window, 'pointerup', 200); finish(); await flushPromises(); expect(tabs.props('activeKey')).toBe('follow'); w.unmount();
  });

  it('首页配置为空时展示基础频道，重试后恢复动态栏目', async () => {
    api.config.mockResolvedValueOnce({ data: [] });
    const w = await render();
    expect(w.get('.pager-warning').text()).toContain('基础栏目');
    expect(w.findAll('.pager-page')).toHaveLength(3);
    await w.get('.pager-warning button').trigger('click');
    await flushPromises();
    expect(w.find('.pager-warning').exists()).toBe(false);
    expect(w.findComponent({ name: 'FeedTabs' }).props('tabs').map((tab: any) => tab.title)).toEqual(['关注', '头条', '热榜']);
    w.unmount();
  });
  it('忽略先出现的空配置卡片，采用后续有效的同 ID 配置', async () => {
    api.config.mockResolvedValueOnce({ data: [
      { entityId: '6390', entities: [] },
      { entityId: '6390', entities: [{ title: '头条', page_name: 'digest', url: '/main/headline' }] },
    ] });
    const w = await render();
    expect(w.find('.pager-warning').exists()).toBe(false);
    expect(w.findAll('.pager-page')).toHaveLength(1);
    w.unmount();
  });
  it('自动过滤神券等穿山甲原生广告 SDK 首页栏目', async () => {
    api.config.mockResolvedValueOnce({ data: [{ entityId: '6390', entities: [
      { title: '话题', page_name: 'V11_VERTICAL_TOPIC', url: '/page?url=V11_VERTICAL_TOPIC' },
      { title: '头条', page_name: 'V9_HOME_TAB_HEADLINE', url: '/main/headline' },
      { title: '热榜', page_name: 'V9_HOME_TAB_RANKING', url: '/page?url=V9_HOME_TAB_RANKING' },
      { title: '神券', page_name: 'V16_SHENQUAN', url: '/clickUrl/csjMallFeedList?posId=103115081' },
    ] }] });
    const w = await render();
    expect(w.findComponent({ name: 'FeedTabs' }).props('tabs').map((tab: any) => tab.title)).toEqual(['头条', '热榜']);
    w.unmount();
  });
  it('配置请求异常时显示基础频道而非空白错误页', async () => {
    api.config.mockRejectedValueOnce(new Error('网络不可用'));
    const w = await render();
    expect(w.find('.pager-viewport').exists()).toBe(true);
    expect(w.findAll('.pager-page')).toHaveLength(3);
    w.unmount();
  });

  it('离开首页导致外置顶栏宿主暂时卸载时保持合并留白并隐藏临时工具栏，不顶开内容区', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const target = ref<HTMLElement | null>(host);
    const w = mount(MobileHomePager, {
      props: { mobile: true },
      global: {
        provide: { [mobileHomeToolbarTargetKey as symbol]: target },
        stubs: { HomeTabPanel: Panel, FeedTabs: Tabs },
      },
    });
    await flushPromises();
    expect(w.classes()).toContain('has-joined-toolbar');
    expect(w.find('.home-toolbar').exists()).toBe(false);

    target.value = null;
    await flushPromises();
    expect(w.classes()).toContain('has-joined-toolbar');
    const detached = w.find('.home-toolbar');
    expect(detached.exists()).toBe(true);
    expect(detached.classes()).toContain('is-detached-mobile-toolbar');

    w.unmount();
    host.remove();
  });
});
