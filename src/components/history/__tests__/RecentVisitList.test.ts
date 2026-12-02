import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, expect, it, vi } from 'vitest';
import RecentVisitList from '../RecentVisitList.vue';

const mocks = vi.hoisted(() => ({
  getRecentHistory: vi.fn(), manageRecentHistory: vi.fn(), openUrl: vi.fn(), confirm: vi.fn(),
  router: { resolve: vi.fn(() => ({ matched: [{}] })), push: vi.fn() },
}));
vi.mock('vue-router', () => ({ useRouter: () => mocks.router }));
vi.mock('../../../api/coolapk', () => ({ CoolapkTauriAPI: mocks }));
vi.mock('../../../utils/confirm', () => ({ requestConfirmation: mocks.confirm }));

const topic = { id: 102, entityId: 'visit102', entityType: 'recentHistory', target_id: '773', target_type: 'topic', title: '手机摄影', url: '/t/手机摄影' };
const product = { id: 103, entityId: 'visit103', entityType: 'recentHistory', target_id: '884', target_type: 'product', title: '手机型号', url: '/product/884' };
const ok = { code: 200, data: '操作成功' };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.confirm.mockResolvedValue(true);
  mocks.manageRecentHistory.mockResolvedValue(ok);
});

it('按末尾游标继续加载，置顶使用对象 ID，取消置顶和删除使用记录 ID', async () => {
  mocks.getRecentHistory
    .mockResolvedValueOnce({ code: 200, data: [topic, { id: '500', entityType: 'card_title' }] })
    .mockResolvedValueOnce({ code: 200, data: [product] })
    .mockResolvedValueOnce({ code: 200, data: [{ ...product, is_top: 1 }, topic] })
    .mockResolvedValueOnce({ code: 200, data: [topic, product] })
    .mockResolvedValueOnce({ code: 200, data: [topic] });
  const wrapper = mount(RecentVisitList, { props: { accountUid: '42' } });
  try {
    await flushPromises();
    await wrapper.get('.recent-visit-pagination button').trigger('click');
    await flushPromises();
    expect(mocks.getRecentHistory).toHaveBeenNthCalledWith(2, 2, undefined, 'visit102', '42');
    await wrapper.findAll('.recent-visit-pin')[1].trigger('click');
    await flushPromises();
    expect(mocks.manageRecentHistory).toHaveBeenNthCalledWith(1, '42', { action: 'pin', targetId: '884', targetType: 'product' });
    expect(wrapper.get('.recent-visit-row').classes()).toContain('is-pinned');
    await wrapper.get('.recent-visit-pin').trigger('click');
    await flushPromises();
    expect(mocks.manageRecentHistory).toHaveBeenNthCalledWith(2, '42', { action: 'unpin', historyId: '103' });
    expect(wrapper.find('.is-pinned').exists()).toBe(false);
    await wrapper.findAll('.recent-visit-delete')[1].trigger('click');
    await flushPromises();
    expect(mocks.manageRecentHistory).toHaveBeenNthCalledWith(3, '42', { action: 'delete', historyId: '103' });
    await wrapper.get('.recent-visit-toolbar button').trigger('click');
    await flushPromises();
    expect(mocks.manageRecentHistory).toHaveBeenNthCalledWith(4, '42', { action: 'clear' });
    expect(wrapper.text()).toContain('暂无最近访问记录');
  } finally { wrapper.unmount(); }
});

it('切换账号后，旧请求的返回无法覆盖新账号的记录', async () => {
  let finishOldRequest!: (result: unknown) => void;
  mocks.getRecentHistory
    .mockImplementationOnce(() => new Promise(resolve => { finishOldRequest = resolve; }))
    .mockResolvedValueOnce({ code: 200, data: [product] });
  const wrapper = mount(RecentVisitList, { props: { accountUid: '42' } });
  try {
    await wrapper.setProps({ accountUid: '77' });
    finishOldRequest({ code: 200, data: [topic] });
    await flushPromises();
    expect(mocks.getRecentHistory).toHaveBeenLastCalledWith(1, undefined, undefined, '77');
    expect(wrapper.text()).toContain('手机型号');
    expect(wrapper.text()).not.toContain('手机摄影');
  } finally { wrapper.unmount(); }
});
