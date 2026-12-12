import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import UserPage from '../UserPage.vue';

const api = vi.hoisted(() => ({
  getUserSpace: vi.fn(),
  getUserProfile: vi.fn(),
  getUserTabData: vi.fn(),
}));
vi.mock('../../api/coolapk', () => ({ CoolapkTauriAPI: api }));

async function mountProfile() {
  api.getUserSpace.mockResolvedValue({ data: { uid: '42', username: '目标用户', selectedTab: 'feed' } });
  api.getUserProfile.mockResolvedValue({ data: null });
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/user/:uid', component: UserPage }],
  });
  await router.push('/user/42');
  const originalScrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  const page = mount(UserPage, {
    attachTo: document.body,
    global: {
      plugins: [createPinia(), router],
      stubs: {
        UserEntityCard: { props: ['entity'], template: '<div class="entity-card">{{ entity.message }}</div>' },
        UserHomeCardRows: true,
      },
    },
  });
  await flushPromises();
  const dispose = () => {
    page.unmount();
    if (originalScrollIntoView) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScrollIntoView);
    else delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
  };
  return { page, dispose };
}

it('用户动态栏目过滤接口混入的其他作者帖子', async () => {
  api.getUserTabData.mockResolvedValue({ data: [
    { id: 'own', uid: '42', entityType: 'feed', message: '目标用户的动态' },
    { id: 'foreign', uid: '99', entityType: 'feed', message: '其他人的帖子' },
  ] });
  const { page, dispose } = await mountProfile();
  try {
    expect(api.getUserTabData).toHaveBeenCalledWith('42', 'feed', 1, '', '', 'all');
    expect(page.findAll('.entity-card').map(card => card.text())).toEqual(['目标用户的动态']);
  } finally {
    dispose();
  }
});

it('一页全是其他作者的帖子时，仍可使用原始游标加载下一页', async () => {
  api.getUserTabData.mockImplementation((_uid, _tab, page: number) => page === 1
    ? { data: [{ id: 'foreign', uid: 99, entityType: 'feed', message: '其他人的帖子' }], hasMore: true }
    : { data: [{ id: 'own', userInfo: { uid: 42 }, entityType: 'feed', message: '下一页的本人动态' }], hasMore: false });
  const { page, dispose } = await mountProfile();
  try {
    expect(page.findAll('.entity-card')).toHaveLength(0);
    await page.get('.standard-feed-tab-view .tab-retry-button').trigger('click');
    await flushPromises();
    expect(api.getUserTabData).toHaveBeenCalledWith('42', 'feed', 2, 'foreign', 'foreign', 'all');
    expect(page.findAll('.entity-card').map(card => card.text())).toEqual(['下一页的本人动态']);
  } finally {
    dispose();
  }
});
