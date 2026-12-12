import { flushPromises, mount, shallowMount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import AppContextMenu from '../../components/common/AppContextMenu.vue';
import UserPage from '../UserPage.vue';

const api = vi.hoisted(() => ({
  getUserSpace: vi.fn(async () => ({
    data: { uid: '42', username: '酷友甲', level: 3, homeTabCardRows: [{}] } as Record<string, unknown>,
  })),
  getUserProfile: vi.fn(async (): Promise<{ data: Record<string, unknown> | null }> => ({ data: null })),
  getUserTabData: async () => ({ data: [] }),
}));
vi.mock('../../api/coolapk', () => ({
  CoolapkTauriAPI: api,
}));

it.each([
  { space: { level: 3 }, detail: { level: 4, userInfo: { level: 0 } }, badge: 'Lv.4' },
  { space: { level: 3 }, detail: { level: '' }, badge: 'Lv.3' },
  { space: { level: 0, userInfo: { level: '5' } }, detail: null, badge: 'Lv.5' },
  { space: { level: '0' }, detail: null, badge: '' },
])('主页等级只使用有效值（$badge）', async ({ space, detail, badge }) => {
  api.getUserSpace.mockResolvedValueOnce({ data: { uid: '42', username: '酷友甲', homeTabCardRows: [{}], ...space } });
  api.getUserProfile.mockResolvedValueOnce({ data: detail });
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/user/:uid', component: UserPage }] });
  await router.push('/user/42');
  const page = shallowMount(UserPage, { global: { plugins: [createPinia(), router] } });
  try {
    await flushPromises();
    const level = page.find('.app-user-level');
    expect(level.exists() ? level.text() : '').toBe(badge);
  } finally { page.unmount(); }
});

it('从个人主页昵称的右键菜单复制完整昵称', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const pinia = createPinia();
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/user/:uid', component: UserPage }],
  });
  await router.push('/user/42');

  const options = { attachTo: document.body, global: { plugins: [pinia, router] } };
  const page = shallowMount(UserPage, options);
  const contextMenu = mount(AppContextMenu, options);

  try {
    await flushPromises();
    const username = page.get('h1.app-username');
    await username.trigger('contextmenu');

    const copy = Array.from(document.querySelectorAll<HTMLButtonElement>('.context-menu-item'))
      .find(item => item.textContent?.trim() === '复制用户名');
    expect(copy).toBeDefined();
    copy?.click();
    expect(writeText).toHaveBeenCalledWith('酷友甲');
  } finally {
    contextMenu.unmount();
    page.unmount();
    vi.unstubAllGlobals();
  }
});
