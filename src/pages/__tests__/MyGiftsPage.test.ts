// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import MyGiftsPage from '../MyGiftsPage.vue';
import { CoolapkTauriAPI } from '../../api/coolapk';

const authState = reactive({
  isLoggedIn: true,
  isWebDemo: false,
  user: { uid: '42' } as { uid: string } | null,
  openLoginModal: vi.fn(),
});

vi.mock('../../stores/auth', () => ({ useAuthStore: () => authState }));
vi.mock('../../api/coolapk', () => ({
  CoolapkTauriAPI: {
    getApkGiftList: vi.fn(),
    getMyGiftList: vi.fn(),
    claimApkGift: vi.fn(),
    deleteMyGift: vi.fn(),
    openUrl: vi.fn(),
  },
}));
vi.mock('../../utils/toast', () => ({ showToast: vi.fn() }));

const globalStubs = {
  RouterLink: { props: ['to'], template: '<a :href="typeof to === \'string\' ? to : to?.path"><slot /></a>' },
  AppImage: { props: ['src'], template: '<img :src="src" />' },
  AppDialog: {
    props: ['isOpen', 'title'],
    template: '<div class="dialog-stub"><slot /><slot name="footer" /></div>',
  },
};

describe('MyGiftsPage.vue', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.isLoggedIn = true;
    authState.user = { uid: '42' };
  });

  it('礼包中心正确展示库存并在领取后显示兑换码并扣减余量', async () => {
    vi.mocked(CoolapkTauriAPI.getApkGiftList).mockResolvedValue({
      code: 200,
      data: [
        {
          id: '101',
          title: '新手福利礼包',
          apk_name: 'com.demo.game',
          apk_title: '测试游戏',
          totalCount: '100',
          useCount: '95',
          isGet: 0,
        },
        {
          id: '102',
          title: '无库存字段礼包',
          apk_name: 'com.demo.game2',
          apk_title: '测试游戏2',
          totalCount: '',
          useCount: '',
          isGet: 0,
        },
      ],
    });
    vi.mocked(CoolapkTauriAPI.claimApkGift).mockResolvedValue({ code: 200, data: 'GIFT-8888' });

    const wrapper = mount(MyGiftsPage, {
      props: { publicCatalog: true },
      global: { stubs: globalStubs },
    });
    try {
      await flushPromises();
      const cards = wrapper.findAll('.my-gift-card');
      expect(cards).toHaveLength(2);
      expect(cards[0].text()).toContain('剩余 5 份');
      // 缺失库存字段不得误判为已领完，仍显示领取按钮。
      expect(cards[1].text()).toContain('领取');
      expect(cards[1].text()).not.toContain('已领完');

      const claimBtn = cards[0].findAll('button').find(btn => btn.text() === '领取')!;
      await claimBtn.trigger('click');
      await flushPromises();

      expect(CoolapkTauriAPI.claimApkGift).toHaveBeenCalledWith('101', '42');
      expect(cards[0].text()).toContain('剩余 4 份');
      expect(wrapper.find('.gift-claim-code').text()).toBe('GIFT-8888');
    } finally {
      wrapper.unmount();
    }
  });
});
