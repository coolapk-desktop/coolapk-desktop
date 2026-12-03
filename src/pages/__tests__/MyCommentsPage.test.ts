import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, expect, it, vi } from 'vitest';
import { useAuthStore } from '../../stores/auth';
import MyCommentsPage from '../MyCommentsPage.vue';

const api = vi.hoisted(() => ({ getMyComments: vi.fn(), getReceivedReplies: vi.fn(), getMyApkComments: vi.fn() }));
vi.mock('../../api/coolapk', () => ({ CoolapkTauriAPI: api }));

beforeEach(() => {
  vi.resetAllMocks();
  setActivePinia(createPinia());
  useAuthStore().user = { uid: '42', username: '酷友' } as any;
  useAuthStore().isLoggedIn = true;
  api.getMyComments.mockResolvedValue({ data: [{ id: '15', message: '我发出的评论' }] });
});

function mountPage() {
  return mount(MyCommentsPage, {
    props: { embedded: true },
    global: { stubs: {
      AppButton: true, LoadingState: true, EmptyState: true, ErrorState: true,
      UserEntityCard: { props: ['entity'], template: '<div :data-feed="entity.feedId">{{ entity.message }} {{ entity.targetRow?.message }}</div>' },
    } },
  });
}

it('保留发出的评论，收到的回复按真实回复 ID 翻页并保留原帖摘要', async () => {
  api.getReceivedReplies
    .mockResolvedValueOnce({ data: [{ id: '60', entityType: 'card_title', title: '提示卡' },
      { id: '21', entityType: 'feed_reply', fid: '51', rrid: '500', message: '收到的回复一', feed: { id: '51', message: '原动态摘要' } }] })
    .mockRejectedValueOnce(new Error('暂时离线'))
    .mockResolvedValueOnce({ data: [{ id: '21', message: '重复的回复' },
      { id: '22', entityType: 'feed_reply', url: '/feed/52?rid=22', message: '收到的回复二' }] })
    .mockResolvedValueOnce({ data: [] });
  const page = mountPage();
  try {
    await flushPromises();
    expect(page.text()).toContain('我发出的评论');
    await page.get('.comment-list-switch button:nth-child(2)').trigger('click');
    await flushPromises();
    expect(api.getReceivedReplies).toHaveBeenNthCalledWith(1, '42', 1, '', '');
    expect(page.get('[data-feed="51"]').text()).toContain('原动态摘要');
    expect(page.text()).not.toContain('我发出的评论');
    await page.get('.pagination-footer button').trigger('click');
    await flushPromises();
    expect(page.text()).toContain('加载失败，点击重试');
    await page.get('.pagination-footer button').trigger('click');
    await flushPromises();
    expect(api.getReceivedReplies).toHaveBeenNthCalledWith(3, '42', 2, '21', '21');
    expect(page.get('[data-feed="52"]').text()).toContain('收到的回复二');
    expect(page.text()).not.toContain('重复的回复');
    await page.get('.pagination-footer button').trigger('click');
    await flushPromises();
    expect(api.getReceivedReplies).toHaveBeenNthCalledWith(4, '42', 3, '21', '22');
    expect(page.text()).toContain('已加载全部回复');
    await page.get('.comment-list-switch button:first-child').trigger('click');
    expect(page.text()).toContain('我发出的评论');
    expect(api.getMyComments).toHaveBeenCalledTimes(1);
  } finally { page.unmount(); }
});

it('切换账号后只展示新账号的回复，即使旧请求最后返回', async () => {
  let resolveOld!: (result: unknown) => void;
  api.getReceivedReplies
    .mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }))
    .mockResolvedValueOnce({ data: [{ id: '32', message: '新账号回复' }] });
  const page = mountPage();
  try {
    await page.get('.comment-list-switch button:nth-child(2)').trigger('click');
    useAuthStore().user = { uid: '88', username: '另一个酷友' } as any;
    await flushPromises();
    resolveOld({ data: [{ id: '31', message: '旧账号回复' }] });
    await flushPromises();
    expect(api.getReceivedReplies).toHaveBeenLastCalledWith('88', 1, '', '');
    expect(page.text()).toContain('新账号回复');
    expect(page.text()).not.toContain('旧账号回复');
  } finally { page.unmount(); }
});

it('筛选面板默认收起，按需展开筛选并支持收起后展示已启用摘要', async () => {
  api.getMyComments.mockResolvedValue({
    data: [
      { id: '15', message: '小米17 拍照体验不错' },
      { id: '16', message: '另一条无关评论' },
    ],
  });
  const page = mount(MyCommentsPage, {
    props: { embedded: false },
    global: { stubs: {
      AppButton: { props: ['variant', 'size'], template: '<button type="button" @click="$emit(\'click\')"><slot /></button>' },
      LoadingState: true, EmptyState: true, ErrorState: true,
      UserEntityCard: { props: ['entity'], template: '<div class="comment-stub">{{ entity.message }}</div>' },
    } },
  });
  try {
    await flushPromises();
    expect(page.find('.my-comment-filters').exists()).toBe(false);
    await page.get('.header-filter-btn').trigger('click');
    expect(page.find('.my-comment-filters').exists()).toBe(true);
    await page.get('.my-comment-filters input[type="search"]').setValue('小米17');
    expect(page.findAll('.comment-stub')).toHaveLength(1);
    expect(page.get('.comment-filter-count').text()).toContain('匹配 1 / 2 条');
    await page.get('.header-filter-btn').trigger('click');
    expect(page.find('.my-comment-filters').exists()).toBe(false);
    expect(page.get('.my-comment-active-bar').text()).toContain('小米17');
    await page.get('.active-filter-btn.is-reset').trigger('click');
    expect(page.find('.my-comment-active-bar').exists()).toBe(false);
    expect(page.findAll('.comment-stub')).toHaveLength(2);
  } finally { page.unmount(); }
});
