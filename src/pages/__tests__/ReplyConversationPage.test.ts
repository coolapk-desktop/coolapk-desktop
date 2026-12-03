import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getReplyDetail: vi.fn(),
  getFeedDetail: vi.fn(),
}));

vi.mock('../../api/coolapk', () => ({
  CoolapkTauriAPI: {
    getReplyDetail: mocks.getReplyDetail,
    getFeedDetail: mocks.getFeedDetail,
  },
}));
vi.mock('vue-router', () => ({
  RouterLink: { props: ['to'], template: '<a class="router-link-stub"><slot /></a>' },
  useRouter: () => ({ back: vi.fn(), push: vi.fn() }),
}));

import ReplyConversationPage from '../ReplyConversationPage.vue';

const FeedCommentSectionStub = {
  name: 'FeedCommentSection',
  props: ['feedId', 'conversationReplyId', 'targetReplyId', 'comments'],
  template: '<div class="comment-section-stub" :data-root="conversationReplyId" :data-target="targetReplyId">{{ comments[0]?.id }}</div>',
};

describe('ReplyConversationPage', () => {
  beforeEach(() => {
    mocks.getReplyDetail.mockReset();
    mocks.getFeedDetail.mockReset().mockResolvedValue({ data: { id: '75324895', replyControl: 0 } });
  });

  it('校验酷安实际返回的 fid 字段，拒绝不属于当前动态的评论', async () => {
    mocks.getReplyDetail.mockResolvedValueOnce({ data: { id: '618970976', fid: 99999999, rrid: 0 } });
    const wrapper = mount(ReplyConversationPage, {
      props: { feedId: '75324895', replyId: '618970976' },
      global: {
        stubs: {
          FeedCommentSection: FeedCommentSectionStub,
          LoadingState: true,
          ErrorState: { props: ['message'], template: '<p class="err-stub">{{ message }}</p>' },
        },
      },
    });
    await flushPromises();
    expect(wrapper.get('.err-stub').text()).toContain('不属于当前动态');
    wrapper.unmount();
  });

  it('从楼中楼子回复进入时自动回溯到根评论并高亮子回复', async () => {
    mocks.getReplyDetail
      .mockResolvedValueOnce({ data: { id: '619285545', fid: 75324895, rrid: 618970976, replynum: 0 } })
      .mockResolvedValueOnce({ data: { id: '618970976', fid: 75324895, rrid: 0, replynum: 63 } });
    const wrapper = mount(ReplyConversationPage, {
      props: { feedId: '75324895', replyId: '619285545' },
      global: {
        stubs: {
          FeedCommentSection: FeedCommentSectionStub,
          LoadingState: true,
          ErrorState: true,
        },
      },
    });
    await flushPromises();
    const stub = wrapper.get('.comment-section-stub');
    expect(stub.attributes('data-root')).toBe('618970976');
    expect(stub.attributes('data-target')).toBe('619285545');
    expect(wrapper.text()).toContain('63 条回复');
    wrapper.unmount();
  });
});
