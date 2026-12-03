import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { reactive } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const route = reactive({ path: '/search', query: { q: '小米' } });
const push = vi.fn();

vi.mock('vue-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-router')>();
  return {
    ...actual,
    useRoute: () => route,
    useRouter: () => ({ push }),
  };
});
vi.mock('../../../utils/tauriStore', () => ({
  readTauriStoreValue: vi.fn().mockResolvedValue([]),
  updateTauriStoreValue: vi.fn().mockResolvedValue([]),
}));

import SavedSearches from '../SavedSearches.vue';

describe('SavedSearches', () => {
  beforeEach(() => {
    route.path = '/search';
    push.mockReset();
    setActivePinia(createPinia());
  });

  it('路由离开搜索页时自动关闭常用搜索弹窗，防止 KeepAlive 遮罩残留', async () => {
    const wrapper = mount(SavedSearches, {
      props: { query: { q: '小米', tab: 'all' } },
      global: {
        stubs: {
          AppDialog: { props: ['isOpen', 'title'], template: '<div class="dialog-stub">{{ title }}<slot /></div>' },
          LoadingState: true,
        },
      },
    });
    await wrapper.get('.saved-search-button').trigger('click');
    await flushPromises();
    expect(wrapper.find('.dialog-stub').exists()).toBe(true);

    route.path = '/my';
    await flushPromises();
    expect(wrapper.find('.dialog-stub').exists()).toBe(false);
    wrapper.unmount();
  });
});
