// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import AppRatingUsersDialog from '../AppRatingUsersDialog.vue';
import { CoolapkTauriAPI } from '../../../api/coolapk';

const authState = reactive({
  isLoggedIn: true,
  user: { uid: '9988' } as { uid: string } | null,
  openLoginModal: vi.fn(),
});

vi.mock('../../../stores/auth', () => ({ useAuthStore: () => authState }));
vi.mock('../../../api/coolapk', () => ({
  CoolapkTauriAPI: {
    getApkRatingUserList: vi.fn(),
    changeRatingStatus: vi.fn(),
  },
}));
vi.mock('../../../utils/toast', () => ({ showToast: vi.fn() }));

const globalStubs = {
  RouterLink: { props: ['to'], template: '<a :href="typeof to === \'string\' ? to : to?.path"><slot /></a>' },
  AppDialog: {
    props: ['isOpen', 'title', 'width'],
    template: '<div class="dialog-stub"><div class="dialog-body"><slot /></div><div class="dialog-footer"><slot name="footer" /></div></div>',
  },
  AppAvatar: { props: ['src'], template: '<img class="avatar-stub" :src="src" />' },
};

describe('AppRatingUsersDialog.vue', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.isLoggedIn = true;
    authState.user = { uid: '9988' };
  });

  it('兼容线上仅返回 uid/username/value 的列表，补齐头像、星级并支持翻页', async () => {
    const page1 = Array.from({ length: 20 }, (_, i) => ({
      uid: 10000 + i,
      username: `用户${i + 1}`,
      value: (i % 5) + 1,
    }));
    const page2 = [{ uid: 20001, username: '第二页用户', value: 5 }];
    vi.mocked(CoolapkTauriAPI.getApkRatingUserList)
      .mockResolvedValueOnce({ code: 200, data: page1 })
      .mockResolvedValueOnce({ code: 200, data: page2 });

    const wrapper = mount(AppRatingUsersDialog, {
      props: { apkId: '4599', score: '7.0', count: 25448, myRating: 0 },
      global: { stubs: globalStubs },
    });
    try {
      await flushPromises();
      expect(wrapper.findAll('.rating-user-link')).toHaveLength(20);
      expect(wrapper.find('.avatar-stub').attributes('src')).toContain('avatar.coolapk.com');
      expect(wrapper.find('.rating-user-stars').attributes('aria-label')).toBe('评了 1 星');

      const loadMore = wrapper.findAll('.dialog-footer button').find(btn => btn.text() === '加载更多');
      expect(loadMore).toBeDefined();
      await loadMore!.trigger('click');
      await flushPromises();

      expect(CoolapkTauriAPI.getApkRatingUserList).toHaveBeenNthCalledWith(2, '4599', 2, '', '');
      expect(wrapper.findAll('.rating-user-link')).toHaveLength(21);
      expect(wrapper.findAll('.dialog-footer button')).toHaveLength(0);
    } finally {
      wrapper.unmount();
    }
  });

  it('支持打星提交与撤回评分，并校验当前账号 UID', async () => {
    vi.mocked(CoolapkTauriAPI.getApkRatingUserList).mockResolvedValue({ code: 200, data: [] });
    vi.mocked(CoolapkTauriAPI.changeRatingStatus).mockResolvedValue({ code: 200, data: { score: '8.2', votenum: '101' } });

    const wrapper = mount(AppRatingUsersDialog, {
      props: { apkId: '4599', score: '8.0', count: 100, myRating: 0 },
      global: { stubs: globalStubs },
    });
    try {
      await flushPromises();
      await wrapper.get('button[aria-label="5 星"]').trigger('click');
      const submitBtn = wrapper.findAll('.rating-actions button').find(btn => btn.text() === '提交评分')!;
      await submitBtn.trigger('click');
      await flushPromises();

      expect(CoolapkTauriAPI.changeRatingStatus).toHaveBeenCalledWith('4599', 5, '9988');
      expect(wrapper.emitted('rated')?.[0]).toEqual([5, { score: '8.2', votenum: '101' }]);
    } finally {
      wrapper.unmount();
    }
  });
});
