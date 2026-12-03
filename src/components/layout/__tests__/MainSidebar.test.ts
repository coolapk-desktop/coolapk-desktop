import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const routerMock = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  currentRoute: { value: { path: '/' } },
}));

vi.mock('vue-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-router')>();
  return {
    ...actual,
    useRoute: () => ({ path: '/' }),
    useRouter: () => routerMock,
  };
});

import MainSidebar from '../MainSidebar.vue';
import * as routeTransition from '../../../utils/routeTransition';
import {
  HOME_TAB_REFRESH_EVENT,
  HOME_TAB_SCROLL_TOP_EVENT,
  resetHomeTabClickState,
} from '../../../utils/homeTab';

const RouterLinkStub = {
  props: ['to'],
  template: '<a :href="to" class="nav-item"><slot /></a>',
};

describe('MainSidebar', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    routerMock.currentRoute.value.path = '/';
    resetHomeTabClickState();
  });

  it('点击导航项时触发 triggerSidebarTransition', async () => {
    const spy = vi.spyOn(routeTransition, 'triggerSidebarTransition');
    const wrapper = mount(MainSidebar, {
      global: {
        stubs: {
          'router-link': RouterLinkStub,
        },
      },
    });

    const homeLink = wrapper.find('a[href="/"]');
    expect(homeLink.exists()).toBe(true);

    await homeLink.trigger('click');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])('侧栏保留设置入口并移除底部版本卡片（移动快捷菜单：%s）', (mobileOpen) => {
    const wrapper = mount(MainSidebar, {
      props: { mobileOpen },
      global: { stubs: { 'router-link': RouterLinkStub } },
    });

    expect(wrapper.get('a[href="/settings"]').text()).toBe('设置');
    expect(wrapper.find('.sidebar-footer').exists()).toBe(false);
    wrapper.unmount();
  });

  it('应用和下载不再作为左侧独立入口展示', () => {
    const wrapper = mount(MainSidebar, {
      global: {
        stubs: {
          'router-link': RouterLinkStub,
        },
      },
    });

    expect(wrapper.find('a[href="/apps"]').exists()).toBe(false);
    expect(wrapper.find('a[href="/downloads"]').exists()).toBe(false);
    expect(wrapper.find('a[href="/more"]').exists()).toBe(true);
  });

  it('侧边栏底部内置收起/展开按钮，不向外凸出遮挡内容区且可正常切换状态', async () => {
    const wrapper = mount(MainSidebar, {
      global: {
        stubs: {
          'router-link': RouterLinkStub,
        },
      },
    });

    const toggleButton = wrapper.find('.sidebar-toggle-btn');
    const homeLink = wrapper.find('a[href="/"]');
    expect(toggleButton.exists()).toBe(true);
    expect(wrapper.find('.sidebar-floating-toggle-btn').exists()).toBe(false);
    expect(homeLink.exists()).toBe(true);
    expect(toggleButton.attributes('title')).toBe('收起侧边栏');
    expect(toggleButton.attributes('aria-expanded')).toBe('true');

    await toggleButton.trigger('click');
    expect(toggleButton.attributes('title')).toBe('展开侧边栏');
    expect(toggleButton.attributes('aria-expanded')).toBe('false');
  });

  it('桌面端使用统一矢量图标，移动端快捷菜单保留官方图标', () => {
    const desktop = mount(MainSidebar, {
      props: { mobileOpen: false },
      global: { stubs: { 'router-link': RouterLinkStub } },
    });
    expect(desktop.findAll('svg.sidebar-nav-icon').length).toBeGreaterThan(0);
    expect(desktop.findAll('img.official-nav-icon').length).toBe(0);
    desktop.unmount();

    const mobile = mount(MainSidebar, {
      props: { mobileOpen: true },
      global: { stubs: { 'router-link': RouterLinkStub } },
    });
    expect(mobile.findAll('img.official-nav-icon').length).toBeGreaterThan(0);
    mobile.unmount();
  });

  it('已在首页时单击「首页」回到顶部，不重复导航', async () => {
    const scrollTopSpy = vi.fn();
    window.addEventListener(HOME_TAB_SCROLL_TOP_EVENT, scrollTopSpy);
    const wrapper = mount(MainSidebar, {
      global: { stubs: { 'router-link': RouterLinkStub } },
    });

    await wrapper.find('a[href="/"]').trigger('click');

    expect(scrollTopSpy).toHaveBeenCalledTimes(1);
    expect(routerMock.push).not.toHaveBeenCalled();
    window.removeEventListener(HOME_TAB_SCROLL_TOP_EVENT, scrollTopSpy);
  });

  it('已在数码栏目时单击「数码」回到顶部，不重复导航', async () => {
    routerMock.currentRoute.value.path = '/digital';
    const scrollTopSpy = vi.fn();
    window.addEventListener(HOME_TAB_SCROLL_TOP_EVENT, scrollTopSpy);
    const main = document.createElement('div');
    main.className = 'app-main-content';
    const scroller = document.createElement('div');
    scroller.scrollTop = 520;
    main.appendChild(scroller);
    document.body.appendChild(main);
    const wrapper = mount(MainSidebar, {
      global: { stubs: { 'router-link': RouterLinkStub } },
    });
    try {
      await wrapper.find('a[href="/digital"]').trigger('click');
      expect(scrollTopSpy).toHaveBeenCalledTimes(1);
      expect(routerMock.push).not.toHaveBeenCalled();
      expect(scroller.scrollTop).toBe(0);
    } finally {
      wrapper.unmount();
      main.remove();
      window.removeEventListener(HOME_TAB_SCROLL_TOP_EVENT, scrollTopSpy);
    }
  });

  it('不在数码栏目时点击「数码」不接管导航', async () => {
    const scrollTopSpy = vi.fn();
    window.addEventListener(HOME_TAB_SCROLL_TOP_EVENT, scrollTopSpy);
    const wrapper = mount(MainSidebar, {
      global: { stubs: { 'router-link': RouterLinkStub } },
    });
    try {
      await wrapper.find('a[href="/digital"]').trigger('click');
      expect(scrollTopSpy).not.toHaveBeenCalled();
      expect(routerMock.push).not.toHaveBeenCalled();
    } finally {
      wrapper.unmount();
      window.removeEventListener(HOME_TAB_SCROLL_TOP_EVENT, scrollTopSpy);
    }
  });

  it('已在首页时双击「首页」回到顶部并刷新当前栏目', async () => {
    const refreshSpy = vi.fn();
    window.addEventListener(HOME_TAB_REFRESH_EVENT, refreshSpy);
    const wrapper = mount(MainSidebar, {
      global: { stubs: { 'router-link': RouterLinkStub } },
    });

    const homeLink = wrapper.find('a[href="/"]');
    await homeLink.trigger('click');
    await homeLink.trigger('click');

    expect(refreshSpy).toHaveBeenCalledTimes(1);
    window.removeEventListener(HOME_TAB_REFRESH_EVENT, refreshSpy);
  });
});
