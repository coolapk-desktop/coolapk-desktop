import { shallowMount, flushPromises } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const api = vi.hoisted(() => ({ getFeedDetail: vi.fn(), getFeedReplies: vi.fn(), setFeedCloudFavorite: vi.fn(), inviteGoodsRankingUsers: vi.fn() }));
vi.mock('../../../api/coolapk', () => ({ CoolapkTauriAPI: api }));
vi.mock('../../../stores/auth', () => ({ useAuthStore: () => ({ isLoggedIn: true, user: { uid: 9 } }) }));
vi.mock('../../../stores/settings', () => ({ useSettingsStore: () => ({ settings: { commentDefaultSortMode: 'hot' } }) }));
vi.mock('../../../utils/toast', () => ({ showToast: vi.fn() }));
import GoodsListDetailBody from '../../goods/GoodsListDetailBody.vue';
import FeedActionBar from '../../feed/FeedActionBar.vue';
import GoodsListItemCard from '../../goods/GoodsListItemCard.vue';
import FeedCommentSection from '../../feed/FeedCommentSection.vue';
import PublishMentionPicker from '../../overlays/PublishMentionPicker.vue';

describe('好物榜详情', () => {
  beforeEach(() => {
    api.getFeedDetail.mockReset();
    api.getFeedReplies.mockReset().mockResolvedValue({ data: [] });
    api.setFeedCloudFavorite.mockReset();
  });
  it('进入时并行加载评论，失败后显示重试，取消手动加载入口', async () => {
    let resolveDetail!: (value: unknown) => void;
    api.getFeedDetail.mockImplementation(() => new Promise(resolve => { resolveDetail = resolve; }));
    api.getFeedReplies.mockRejectedValueOnce(new Error('评论网络中断'));
    const w = shallowMount(GoodsListDetailBody, { props: { feedId: '123', kind: 'ranking' } });
    expect(api.getFeedReplies).toHaveBeenCalledWith('123', 1, expect.any(Object));
    await flushPromises();
    resolveDetail({ data: { id: 123, goodsListInfo: { title: '鼠标榜' } } });
    await flushPromises();
    const section = w.findComponent(FeedCommentSection);
    expect(section.exists()).toBe(true);
    expect(section.props('officialDetail')).toBe(true);
    expect(w.find('.replies-section > .section-header').exists()).toBe(false);
    expect(section.props('error')).toBe('评论网络中断');
    expect(w.text()).not.toContain('加载回复');
    api.getFeedReplies.mockResolvedValueOnce({ data: [{ id: 99, message: '评论内容' }] });
    section.vm.$emit('retry-comments'); await flushPromises();
    expect(section.props('error')).toBe('');
    expect(section.props('comments')).toEqual([{ id: 99, message: '评论内容' }]);
    w.unmount();
  });
  it('保留服务器排名，收藏失败不更新状态，成功后更新', async () => {
    const detail = { id: 123, uid: 8, favnum: 2, goodsListInfo: { title: '鼠标榜' }, goodsListItem: [{ id: 1, vote_num: 1 }, { id: 2, vote_num: 100 }] } as Record<string, any>;
    api.getFeedDetail.mockResolvedValue({ data: detail });
    api.setFeedCloudFavorite.mockRejectedValueOnce(new Error('断网')).mockResolvedValueOnce({ code: 200 });
    const openComposer = vi.fn();
    const w = shallowMount(GoodsListDetailBody, { props: { feedId: '123', kind: 'ranking' }, global: { stubs: { FeedCommentSection: { name: 'FeedCommentSection', props: ['officialDetail'], setup(_props: unknown, { expose }: any) { expose({ openComposer }); }, template: '<div />' } } } });
    await flushPromises();
    expect(w.findAllComponents(GoodsListItemCard).map(card => card.props('item').id)).toEqual([1, 2]);
    expect(w.findAllComponents(GoodsListItemCard).map(card => card.props('rank'))).toEqual([1, 2]);
    const actions = w.findComponent(FeedActionBar);
    actions.vm.$emit('toggle-fav'); await flushPromises();
    expect(actions.props('favorited')).toBe(false);
    actions.vm.$emit('toggle-fav'); await flushPromises();
    expect(api.setFeedCloudFavorite).toHaveBeenLastCalledWith('123', true, 'goodsList');
    expect(actions.props('favorited')).toBe(true);
    // 收藏成功后回写详情实体：动作栏的 userAction/favnum 与 feed 保持一致。
    expect(detail.userAction.collect).toBe(1);
    expect(detail.favnum).toBe(3);
    expect(actions.props('favnum')).toBe(3);

    // 发表评论只本地累加回复数，不再整页重拉详情（否则条目分页与滚动位置会被打断）。
    const detailCalls = api.getFeedDetail.mock.calls.length;
    w.findComponent(FeedCommentSection).vm.$emit('send-comment');
    await flushPromises();
    expect(api.getFeedDetail.mock.calls.length).toBe(detailCalls);
    expect(detail.replynum).toBe(1);

    actions.vm.$emit('write-comment'); await flushPromises();
    expect(openComposer).toHaveBeenCalledOnce();
    w.unmount();
  });

  it('收藏接口返回真实计数时以服务端为准，不再本地 ±1', async () => {
    const detail = { id: 123, uid: 8, favnum: 2, goodsListInfo: { title: '鼠标榜' }, goodsListItem: [] } as Record<string, any>;
    api.getFeedDetail.mockResolvedValue({ data: detail });
    // 服务端去重后返回 7（本地 ±1 会算成 3）：必须以服务端为准
    api.setFeedCloudFavorite.mockResolvedValue({ code: 200, data: { favnum: 7 } });
    const w = shallowMount(GoodsListDetailBody, { props: { feedId: '123', kind: 'ranking' }, global: { stubs: { FeedCommentSection: { name: 'FeedCommentSection', props: ['officialDetail'], template: '<div />' } } } });
    await flushPromises();
    const actions = w.findComponent(FeedActionBar);
    actions.vm.$emit('toggle-fav');
    await flushPromises();
    expect(detail.favnum).toBe(7);
    expect(actions.props('favnum')).toBe(7);
    w.unmount();
  });

  it('邀请使用榜单动态 ID，发送失败后保留选择器供重试', async () => {
    api.getFeedDetail.mockResolvedValue({ data: { id: 123, uid: 8, goodsListInfo: { id: 456, title: '鼠标榜' } } });
    api.inviteGoodsRankingUsers.mockReset().mockRejectedValueOnce(new Error('邀请服务暂不可用')).mockResolvedValueOnce({ code: 200 });
    const w = shallowMount(GoodsListDetailBody, { props: { feedId: '123', kind: 'ranking' }, global: { renderStubDefaultSlot: true } });
    await flushPromises();
    await w.findAll('.detail-actions app-button-stub').find(button => button.text() === '邀请推荐')!.trigger('click');
    const picker = w.getComponent(PublishMentionPicker);
    const users = [{ uid: '21', username: '酷友甲' }, { uid: '22', username: '酷友乙' }];
    picker.vm.$emit('select', users);
    await flushPromises();
    expect(api.inviteGoodsRankingUsers).toHaveBeenLastCalledWith('123', ['21', '22'], '9');
    expect(picker.props('submitError')).toBe('邀请服务暂不可用');
    picker.vm.$emit('select', users);
    await flushPromises();
    expect(api.inviteGoodsRankingUsers).toHaveBeenCalledTimes(2);
    expect(w.findComponent(PublishMentionPicker).exists()).toBe(false);
    w.unmount();
  });
});
