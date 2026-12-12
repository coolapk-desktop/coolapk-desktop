import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, KeepAlive, ref } from 'vue';
import { routeNavigationIsHistory } from '../../utils/routeScroll';
import { createPinia, setActivePinia } from 'pinia';
import { useNotificationStore } from '../../stores/notifications';
import { useAppStore } from '../../stores/app';

const mocks = vi.hoisted(() => ({ notifications: vi.fn(), feedFullText: vi.fn(), reply: vi.fn(), likeReply: vi.fn(), unlikeReply: vi.fn(), unlikeFeed: vi.fn(), likeFeed: vi.fn(), openFeed: vi.fn(), push: vi.fn(), anchor: vi.fn(), clear: vi.fn(), deleteAll: vi.fn(), deleteRow: vi.fn(), muteRow: vi.fn(), confirm: vi.fn(), report: vi.fn(), read: vi.fn(), count: vi.fn(), toast: vi.fn() }));
const openUrl = vi.hoisted(() => vi.fn());
vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }), useRouter: () => ({ push: mocks.push }) }));
vi.mock('../../api/coolapk', () => ({ CoolapkTauriAPI: {
  getNotifications: mocks.notifications, getReplyDetail: mocks.reply, clearNotificationCount: mocks.clear, deleteAllNotifications: mocks.deleteAll, reportNotificationClick: mocks.report, readNotification: mocks.read, getNotificationCount: mocks.count,
  deleteNotification: mocks.deleteRow, setNotificationMute: mocks.muteRow,
  likeFeed: mocks.likeFeed, likeReply: mocks.likeReply, unlikeReply: mocks.unlikeReply, unlikeFeed: mocks.unlikeFeed,
  openUrl,
} }));
vi.mock('../../stores/auth', () => ({ useAuthStore: () => ({ isLoggedIn: true, user: { uid: 'notification-test' } }) }));
vi.mock('../../utils/confirm', () => ({ requestConfirmation: mocks.confirm }));
const publicFeedText = vi.hoisted(() => vi.fn(async (_id: string) => ''));
vi.mock('../../utils/feedFullTextCache', () => ({ loadFeedFullText: mocks.feedFullText, loadPublicFeedText: publicFeedText }));
vi.mock('../../utils/feedNavigation', () => ({ openFeedDetail: mocks.openFeed }));
vi.mock('../../utils/anchorClick', () => ({ handleAnchorClick: mocks.anchor }));
vi.mock('../../utils/toast', () => ({ showToast: mocks.toast }));

import NotificationsPage from '../NotificationsPage.vue';

describe('通知评论点击入口', () => {
  it.each([false, true])('缓存通知页重新进入时，历史导航=%s 决定是否保留已加载分页和阅读位置', async historyNavigation => {
    mocks.notifications.mockImplementation(async (_tab: string, page: number) => ({
      data: page <= 2 ? [{ id: `page-${page}`, message: `第 ${page} 页的通知` }] : [],
    }));
    const shown = ref(true);
    const wrapper = mount(defineComponent({ components: { NotificationsPage, KeepAlive }, setup: () => ({ shown }), template: '<KeepAlive><NotificationsPage v-if="shown" /></KeepAlive>' }), {
      global: { stubs: { AppAvatar: true, AppImage: true, AppButton: true, LoadingState: true, ErrorState: true, EmptyState: true, FeedCommentSection: true } },
    });
    try {
      await flushPromises();
      const page = wrapper.get('.page-container').element as HTMLElement;
      expect(wrapper.text()).toContain('第 2 页的通知');
      page.scrollTop = 900;
      shown.value = false; await flushPromises();
      mocks.notifications.mockReset().mockImplementation(async (_tab: string, page: number) => ({
        data: page === 1 ? [{ id: 'new', message: '最新通知' }] : [],
      }));
      routeNavigationIsHistory.value = historyNavigation;
      shown.value = true; await flushPromises();
      expect(page.scrollTop).toBe(historyNavigation ? 900 : 0);
      if (historyNavigation) {
        expect(mocks.notifications).not.toHaveBeenCalled();
        expect(wrapper.text()).toContain('第 2 页的通知');
      } else {
        expect(mocks.notifications).toHaveBeenCalledWith('list', 1, '', '', '');
        expect(wrapper.text()).toContain('最新通知');
        expect(wrapper.text()).not.toContain('第 2 页的通知');
      }
    } finally { wrapper.unmount(); routeNavigationIsHistory.value = false; }
  });
  beforeEach(() => { vi.clearAllMocks(); mocks.feedFullText.mockRejectedValue(new Error('动态不可用')); localStorage.clear(); setActivePinia(createPinia()); mocks.clear.mockResolvedValue({}); mocks.report.mockResolvedValue({}); mocks.confirm.mockResolvedValue(false); mocks.read.mockResolvedValue({ data: { notifyCount: { notification_v18: 0, dateline: 101 } } }); });
  async function mountPage(item: any, keepFirstPage = false) {
    mocks.notifications.mockImplementation(async (_tab: string, page: number) => ({ data: page === 1 ? (Array.isArray(item) ? item : [item]) : [] }));
    const wrapper = mount(defineComponent({ components: { NotificationsPage, KeepAlive }, template: '<KeepAlive><NotificationsPage /></KeepAlive>' }), {
      global: { stubs: { AppAvatar: true, AppImage: true, AppButton: true, LoadingState: true, ErrorState: true, EmptyState: true, FeedCommentSection: true } },
    });
    if (keepFirstPage) Object.defineProperty(wrapper.get('.page-container').element, 'scrollHeight', { configurable: true, value: 10000 });
    await flushPromises();
    return wrapper;
  }

  it('按官方免打扰字段关闭和恢复通知，权限不相关的行共享状态时不覆盖其他通知类型', async () => {
    const target = { fromuid: '10004', mute_target_type: 'feed_reply', mute_target_id: '834', target_id: '950', note_type: 'feed_reply_reply' };
    const wrapper = await mountPage([{ ...target, id: '101', message: '回复甲' }, { ...target, id: '102', message: '回复乙' },
      { ...target, id: '103', note_type: 'feed_reply', message: '其他类型' }]);
    const clickAction = async (row: number, label: string) => {
      await wrapper.findAll('.notify-more')[row].trigger('click');
      await flushPromises();
      const action = Array.from(document.querySelectorAll<HTMLButtonElement>('.notification-row-menu button')).find(button => button.textContent?.trim() === label);
      expect(action).toBeDefined();
      action!.click();
      await flushPromises();
    };
    try {
      mocks.muteRow.mockResolvedValueOnce({ code: 200 }).mockResolvedValueOnce({ code: 200 }).mockRejectedValueOnce(new Error('失败'));
      await clickAction(0, '不再通知');
      expect(mocks.muteRow).toHaveBeenNthCalledWith(1, 'feed_reply_reply', 'feed_reply', '834', true, 'notification-test');
      await clickAction(1, '恢复通知');
      expect(mocks.muteRow).toHaveBeenNthCalledWith(2, 'feed_reply_reply', 'feed_reply', '834', false, 'notification-test');
      await clickAction(0, '不再通知');
      expect(mocks.toast).toHaveBeenLastCalledWith(expect.stringContaining('设置通知失败'), 'error');
      await wrapper.findAll('.notify-more')[0].trigger('click');
      await flushPromises();
      expect(document.querySelector('.notification-row-menu')?.textContent).toContain('不再通知');
    } finally { wrapper.unmount(); }
  });

  it('只在删除单条通知成功后移除卡片，并过滤随后返回的旧列表', async () => {
    const rows = [
      { id: '71', target_id: '99', message: '可删除通知' },
      { id: '72', message: '其他通知' },
      { id: '73', note_type: 'reply_like', message: '收到的赞' },
    ];
    const wrapper = await mountPage(rows, true);
    const deleteFirst = async () => {
      await wrapper.get('.notify-more').trigger('click');
      await flushPromises();
      document.querySelector<HTMLButtonElement>('.notification-row-delete')!.click();
      await flushPromises();
    };
    try {
      expect(wrapper.findAll('.notify-more')).toHaveLength(2);
      await deleteFirst();
      expect(mocks.deleteRow).not.toHaveBeenCalled();
      mocks.confirm.mockResolvedValue(true);
      mocks.deleteRow.mockRejectedValueOnce(new Error('离线')).mockResolvedValueOnce({ code: 200 });
      mocks.count.mockResolvedValue({ data: { notification_v18: 3, message: 1 } });
      await deleteFirst();
      expect(wrapper.text()).toContain('可删除通知');
      let finishFetch!: (value: { data: typeof rows }) => void;
      mocks.notifications.mockImplementationOnce(() => new Promise(resolve => { finishFetch = resolve; }));
      window.dispatchEvent(new CustomEvent('coolapk-notification-count-increased'));
      expect(finishFetch).toBeDefined();
      await deleteFirst();
      expect(mocks.deleteRow).toHaveBeenLastCalledWith('71', false, 'notification-test');
      expect(mocks.count).toHaveBeenCalled();
      expect(wrapper.text()).not.toContain('可删除通知');
      expect(wrapper.text()).toContain('其他通知');
      finishFetch({ data: rows });
      await flushPromises();
      expect(wrapper.text()).not.toContain('可删除通知');
    } finally { wrapper.unmount(); }
  });

  it('把分组里的子通知按 subitem 删除，使用通知 ID', async () => {
    const wrapper = await mountPage({ id: '80', fromuid: '10', note_type: 'system', message: '通知分组' });
    try {
      mocks.notifications.mockImplementation(async (tab: string, page: number) => ({ data: tab === 'subList' && page === 1
        ? [{ id: '91', entityType: 'notificationV18Subitem', target_id: '97', message: '子通知' }] : [],
      }));
      await wrapper.get('.notify-card').trigger('click');
      await flushPromises();
      mocks.confirm.mockResolvedValue(true);
      mocks.deleteRow.mockResolvedValue({ code: 200 });
      mocks.count.mockResolvedValue({ data: { notification_v18: 0 } });
      await wrapper.get('.notify-more').trigger('click');
      await flushPromises();
      document.querySelector<HTMLButtonElement>('.notification-row-delete')!.click();
      await flushPromises();
      expect(mocks.deleteRow).toHaveBeenCalledWith('91', true, 'notification-test');
      expect(wrapper.text()).not.toContain('子通知');
    } finally { wrapper.unmount(); }
  });

  it('针对通知的评论目标点赞和取消点赞，失败恢复状态', async () => {
    const wrapper = await mountPage({ id: '99', fromuid: '12345', target_type: 'feed_reply', target_id: '222', userAction: { like: 0 } });
    try {
      const button = wrapper.get('.notify-row-action[aria-pressed]');
      mocks.likeReply.mockRejectedValueOnce(new Error('网络失败'));
      await button.trigger('click');
      await flushPromises();
      expect(button.attributes('aria-pressed')).toBe('false');
      await button.trigger('click');
      await flushPromises();
      expect(mocks.likeReply).toHaveBeenLastCalledWith('222');
      expect(button.attributes('aria-pressed')).toBe('true');
      await button.trigger('click');
      await flushPromises();
      expect(mocks.unlikeReply).toHaveBeenCalledWith('222');
      expect(button.attributes('aria-pressed')).toBe('false');
      expect(mocks.openFeed).not.toHaveBeenCalled();
    } finally { wrapper.unmount(); }
  });

  it.each(['feed_reply', 'feed'])('直接打开 %s 通知的回复框', async type => {
    const isReply = type === 'feed_reply';
    const wrapper = await mountPage({ id: '99', fromuid: '12345', fromusername: '酷友甲', target_type: type, target_id: '222', userAction: { like: 1 } });
    try {
      if (isReply) mocks.reply.mockResolvedValueOnce({ data: { feedId: '333' } });
      if (!isReply) {
        await wrapper.get('.notify-row-action[aria-label="取消点赞"]').trigger('click');
        expect(mocks.unlikeFeed).toHaveBeenCalledWith('222');
      }
      await wrapper.get('.notify-row-action[aria-label="回复"]').trigger('click');
      await flushPromises();
      const composer = wrapper.getComponent({ name: 'FeedCommentSection' });
      expect(composer.props('feedId')).toBe(isReply ? '333' : '222');
      expect(composer.props('standaloneTarget')).toMatchObject({ rid: isReply ? '222' : undefined, username: '酷友甲' });
      expect(mocks.reply).toHaveBeenCalledTimes(isReply ? 1 : 0);
      expect(mocks.openFeed).not.toHaveBeenCalled();
    } finally { wrapper.unmount(); }
  });

  it('点击官方 v18 通知后用服务端已读快照更新角标', async () => {
    const store = useNotificationStore();
    store.applyServerResponse({ data: { notification_v18: 2, feedlike: 1, message: 2, dateline: 100 } });
    const item = { id: 'row-id', feedId: '333', message: '通知内容', url: '/feed/333?notificationV18Id=9007199254740993&notificationV18Type=reply&reportSubItemId=123' };
    mocks.feedFullText.mockResolvedValue('动态正文');
    mocks.read.mockResolvedValue({ data: { notifyCount: { notification_v18: 1, feedlike: 1, message: 2, dateline: 101 } } });
    const wrapper = await mountPage(item);
    try {
      expect(store.notificationCount).toBe(3);
      expect(mocks.read).not.toHaveBeenCalled();
      await wrapper.get('.notify-message').trigger('click');
      await flushPromises();
      expect(mocks.read).toHaveBeenCalledWith('9007199254740993', 'reply');
      expect(mocks.report).toHaveBeenCalledWith('123');
      expect(store.notificationCount).toBe(2);
      expect(store.messageCount).toBe(2);
      // 旧列表或轮询响应不得恢复已读前的角标。
      store.applyNotifyCount({ data: [{ notifyCount: { notification_v18: 2, feedlike: 1, message: 2, dateline: 100 } }] });
      expect(store.notificationCount).toBe(2);
      expect(mocks.clear).not.toHaveBeenCalled();
    } finally { wrapper.unmount(); }
  });

  it('未带官方已读参数时不猜测扣减总数，也不把通知自身 ID 当已读 ID', async () => {
    const store = useNotificationStore();
    store.applyServerResponse({ data: { notification_v18: 2, dateline: 100 } });
    const wrapper = await mountPage({ id: '123', message: '通知内容', isnew: 1 });
    try {
      await wrapper.get('.notify-message').trigger('click');
      await flushPromises();
      expect(store.notificationCount).toBe(2);
      expect(mocks.read).not.toHaveBeenCalled();
    } finally { wrapper.unmount(); }
  });

  it('服务端已读请求失败时保留角标并允许用户重试', async () => {
    const store = useNotificationStore();
    store.applyServerResponse({ data: { notification_v18: 2, dateline: 100 } });
    mocks.read.mockRejectedValueOnce(new Error('网络失败'));
    mocks.feedFullText.mockResolvedValue('动态正文');
    const wrapper = await mountPage({ id: '123', message: '通知内容', url: '/feed/333?notificationV18Id=123&notificationV18Type=reply' });
    try {
      await wrapper.get('.notify-message').trigger('click');
      await flushPromises();
      expect(store.notificationCount).toBe(2);
      await wrapper.get('.notify-message').trigger('click');
      await flushPromises();
      expect(mocks.read).toHaveBeenCalledTimes(2);
      expect(store.notificationCount).toBe(0);
    } finally { wrapper.unmount(); }
  });

  it('普通列表按官方游标翻页，系统聚合卡片进入 noteType 子列表', async () => {
    const wrapper = await mountPage({ id: '9007199254740993', fromuid: '1', note_type: 'system', message: '系统通知' });
    try {
      expect(mocks.notifications).toHaveBeenCalledWith('list', 2, '9007199254740993', '9007199254740993', '');
      mocks.notifications.mockResolvedValue({ data: [] });
      await wrapper.get('.notify-message').trigger('click');
      await flushPromises();
      expect(mocks.notifications).toHaveBeenLastCalledWith('subList', 1, '', '', 'system');
      expect(wrapper.find('button[aria-label="返回通知中心"]').exists()).toBe(true);
    } finally { wrapper.unmount(); }
  });

  it.each(['点赞', '关注'])('打开%s首屏只清对应分类，包括空列表', async (label) => {
    const store = useNotificationStore();
    store.applyServerResponse({ data: { badge: 7, commentme: 2, feedlike: 2, contacts_follow: 1, message: 2 } });
    const wrapper = await mountPage({ id: 'unread-1', message: '评论内容', isNew: 1 });
    mocks.notifications.mockResolvedValue({ data: [] });
    try {
      await wrapper.findAll('.quick-nav-btn').find(button => button.text().includes(label))!.trigger('click');
      await flushPromises();
      expect(store.categoryCounts[label === '点赞' ? 'like' : 'follow']).toBe(0);
      expect(store.categoryCounts[label === '点赞' ? 'follow' : 'like']).toBe(label === '点赞' ? 1 : 2);
      expect(store.categoryCounts.comment).toBe(2);
      expect(store.messageCount).toBe(2);
      expect(mocks.clear).not.toHaveBeenCalled();
    } finally { wrapper.unmount(); }
  });

  it('全部已读需确认，取消保持计数，确认后包含私信一起清除', async () => {
    const store = useNotificationStore();
    store.applyServerResponse({ data: { badge: 4, commentme: 2, message: 2 } });
    const wrapper = await mountPage({ id: 'all-1', message: '通知内容', isNew: 1 });
    try {
      const button = wrapper.get('button[aria-label="全部已读"]');
      await button.trigger('click');
      await flushPromises();
      expect(mocks.confirm).toHaveBeenCalled();
      expect(mocks.clear).not.toHaveBeenCalled();
      expect(store.unreadCount).toBe(4);
      mocks.confirm.mockResolvedValue(true);
      const clearVersionBefore = store.notificationClearVersion;
      await button.trigger('click');
      await flushPromises();
      expect(mocks.clear).toHaveBeenCalledWith('all');
      expect(store.unreadCount).toBe(0);
      expect(store.messageCount).toBe(0);
      // 成功路径才推进 clearVersion，作为在途置读响应的版本闸。
      expect(store.notificationClearVersion).toBe(clearVersionBefore + 1);
      expect(wrapper.find('.notify-card.unread').exists()).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('全部已读请求失败时保留全部未读状态', async () => {
    const store = useNotificationStore();
    store.applyServerResponse({ data: { badge: 2, commentme: 1, message: 1 } });
    const wrapper = await mountPage({ id: 'fail-1', message: '通知内容', isNew: 1 });
    mocks.confirm.mockResolvedValue(true);
    mocks.clear.mockRejectedValueOnce(new Error('网络错误'));
    try {
      const clearVersionBefore = store.notificationClearVersion;
      await wrapper.get('button[aria-label="全部已读"]').trigger('click');
      await flushPromises();
      expect(store.unreadCount).toBe(2);
      expect(store.messageCount).toBe(1);
      // 失败不推进 clearVersion：在途置读响应不被作废，UI 不得假装全已读。
      expect(store.notificationClearVersion).toBe(clearVersionBefore);
      expect(mocks.toast).toHaveBeenCalledWith(expect.stringContaining('设置全部已读失败'), 'error');
      expect(wrapper.find('.notify-card.unread').exists()).toBe(true);
    } finally { wrapper.unmount(); }
  });

  it('全部删除需确认，成功后重载普通通知并保留其他分类计数', async () => {
    const store = useNotificationStore();
    store.applyServerResponse({ data: { notification_v18: 1, feedlike: 2, contacts_follow: 1, message: 3 } });
    const wrapper = await mountPage({ id: 'delete-1', message: '待删除通知' });
    try {
      const button = wrapper.get('button[aria-label="全部删除"]');
      await button.trigger('click');
      await flushPromises();
      expect(mocks.deleteAll).not.toHaveBeenCalled();
      expect(wrapper.text()).toContain('待删除通知');

      mocks.confirm.mockResolvedValue(true);
      mocks.deleteAll.mockResolvedValue({});
      mocks.count.mockResolvedValueOnce({ data: { notification_v18: 0, feedlike: 2, contacts_follow: 1, message: 3 } });
      mocks.notifications.mockResolvedValue({ data: [] });
      await button.trigger('click');
      await flushPromises();
      expect(mocks.deleteAll).toHaveBeenCalledTimes(1);
      expect(mocks.notifications).toHaveBeenLastCalledWith('list', 1, '', '', '');
      expect(wrapper.find('.notify-card').exists()).toBe(false);
      expect(store.categoryCounts).toMatchObject({ notification: 0, like: 2, follow: 1, message: 3 });
    } finally { wrapper.unmount(); }
  });

  it('点赞计数为零时不猜测扣减其他分类的总未读数', async () => {
    const store = useNotificationStore();
    store.applyServerResponse({ data: { badge: 2, commentme: 2, feedlike: 0 } });
    const wrapper = await mountPage({ id: 'zero-like', message: '历史通知' });
    try {
      await wrapper.get('.quick-nav-btn.like').trigger('click');
      await flushPromises();
      expect(store.unreadCount).toBe(2);
      expect(store.categoryCounts.comment).toBe(2);
    } finally { wrapper.unmount(); }
  });

  it('快速切换分类时丢弃旧响应，不把点赞响应当成关注已读', async () => {
    const store = useNotificationStore();
    store.applyServerResponse({ data: { badge: 3, feedlike: 2, contacts_follow: 1 } });
    const wrapper = await mountPage({ id: 'race-comment', message: '历史通知' });
    let resolveLike!: (value: unknown) => void;
    let resolveFollow!: (value: unknown) => void;
    mocks.notifications.mockImplementation((tab: string) => new Promise(resolve => {
      if (tab === 'feedLikeList') resolveLike = resolve;
      if (tab === 'contactsFollowList') resolveFollow = resolve;
    }));
    try {
      await wrapper.get('.quick-nav-btn.like').trigger('click');
      await wrapper.get('button[aria-label="返回通知中心"]').trigger('click');
      await wrapper.get('.quick-nav-btn.follow').trigger('click');
      resolveLike({ data: [{ id: 'old-like', message: '旧点赞响应' }] });
      await flushPromises();
      expect(store.categoryCounts.like).toBe(2);
      expect(store.categoryCounts.follow).toBe(1);
      resolveFollow({ data: [] });
      await flushPromises();
      expect(store.categoryCounts.follow).toBe(0);
      expect(store.categoryCounts.like).toBe(2);
      expect(wrapper.text()).not.toContain('旧点赞响应');
    } finally { wrapper.unmount(); }
  });

  it('点击评论正文仍能定位回复，列表不再显示查看原动态按钮', async () => {
    const item = { id: '99', target_type: 'feed_reply', target_id: '222',
      note: '评论了你的动态：<a href="/feed/333?rid=222">评论内容</a>' };
    mocks.feedFullText.mockResolvedValue('动态正文');
    const wrapper = await mountPage(item);
    await wrapper.get('.notify-action').trigger('click');
    await flushPromises();
    expect(mocks.openFeed).toHaveBeenLastCalledWith(expect.anything(), '333', item, '222');
    expect(wrapper.find('button[aria-label="查看原动态"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it.each([
    '在 分体<root管理器<ci测试版 里面',
    '在 分体&lt;root管理器&lt;ci测试版 里面',
  ])('通知回复正文保留菜单路径中的小于号', async note => {
    const wrapper = await mountPage({ id: '99', note, targetTitle: '原评论' });
    try {
      expect(wrapper.get('.notify-action').text()).toBe('在 分体<root管理器<ci测试版 里面');
    } finally { wrapper.unmount(); }
  });

  it.each(['addition_info', 'additionInfo'])('优先展示官方 %s 富文本摘要，不使用 message 中的裸分享地址', async field => {
    const url = 'https://www.coolapk.com/feed/72357393?s=share';
    mocks.feedFullText.mockResolvedValue('动态正文');
    const wrapper = await mountPage({ id: '99', feedId: '333', replyId: '222', note: '回复了你', message: `6 月没躲过 ${url}`,
      [field]: `6 月没躲过[doge] <a href="${url}">【动态】#微信# 稳了俩月，终究还是寄了</a>` });
    try {
      expect(wrapper.get('.notify-action').text()).toBe('回复了你');
      expect(wrapper.get('.notify-message a').text()).toBe('【动态】#微信# 稳了俩月，终究还是寄了');
      expect(wrapper.get('.notify-message').text()).not.toContain(url);
      expect(wrapper.find('.notify-message img.coolapk-emoji').exists()).toBe(true);
      expect(wrapper.get('.notify-message a').attributes('href')).toBe(url);
      await wrapper.get('.notify-message a').trigger('click'); await flushPromises();
      expect(mocks.openFeed).toHaveBeenCalledExactlyOnceWith(expect.anything(), '72357393');
      expect(mocks.reply).not.toHaveBeenCalled();
    } finally { wrapper.unmount(); }
  });

  it.each(['addition_info', 'additionInfo'])('官方 %s 图片附件显示缩略图并可预览，不把地址放进正文', async field => {
    const url = 'http://image.coolapk.com/feed/2026/10/14/example.png.xs.jpg';
    const wrapper = await mountPage({ id: '99', note: '这是回复内容', message: url, [field]: url });
    try {
      expect(wrapper.get('.notify-action').text()).toBe('这是回复内容');
      expect(wrapper.find('.notify-message').exists()).toBe(false);
      expect(wrapper.text()).not.toContain(url);
      await wrapper.get('.notify-image').trigger('click');
      expect(useAppStore().activeImageViewer).toMatchObject({ urls: [url], currentIndex: 0 });
      expect(mocks.openFeed).not.toHaveBeenCalled();
    } finally { wrapper.unmount(); }
  });

  it('官方附加正文为空时仍展示已有通知内容', async () => {
    const wrapper = await mountPage({ id: '99', addition_info: ' ', message: '原有评论内容' });
    try { expect(wrapper.get('.notify-message').text()).toBe('原有评论内容'); } finally { wrapper.unmount(); }
  });

  it('通知附加正文中的实体编码链接显示动态标题并沿用链接点击处理', async () => {
    mocks.feedFullText.mockResolvedValue('动态正文');
    const wrapper = await mountPage({ id: '99', note: '回复了你', message: 'https://www.coolapk.com/feed/72357393', addition_info: '&lt;a href=&quot;/feed/72357393&quot;&gt;【动态】#微信# 稳了俩月&lt;/a&gt;' });
    try {
      expect(wrapper.get('.notify-message a').text()).toBe('【动态】#微信# 稳了俩月');
      expect(wrapper.get('.notify-message a').attributes('href')).toBe('/feed/72357393');
      await wrapper.get('.notify-message a').trigger('click'); await flushPromises();
      expect(mocks.openFeed).toHaveBeenCalledExactlyOnceWith(expect.anything(), '72357393');
    } finally { wrapper.unmount(); }
  });

  it('没有动态 ID 的评论通知先查询评论所属动态', async () => {
    const item = { id: '99', target_type: 'feed_reply', target_id: '222', message: '回复内容' };
    mocks.reply.mockResolvedValue({ data: { id: '222', feedId: '333' } });
    mocks.feedFullText.mockResolvedValue('动态正文');
    const wrapper = await mountPage(item);
    await wrapper.get('.notify-message').trigger('click');
    await flushPromises();
    expect(mocks.reply).toHaveBeenCalledWith('222');
    expect(mocks.openFeed).toHaveBeenCalledWith(expect.anything(), '333', item, '222');
    wrapper.unmount();
  });

  it('评论里的用户链接继续打开用户，不被评论定位覆盖', async () => {
    const wrapper = await mountPage({ id: '99', target_type: 'feed_reply', target_id: '222',
      message: '<a href="/u/555">@用户</a>' });
    await wrapper.get('.notify-message a').trigger('click');
    await flushPromises();
    expect(mocks.openFeed).not.toHaveBeenCalled();
    expect(mocks.push).toHaveBeenCalledWith('/user/555');
    wrapper.unmount();
  });
  it('无法打开的通知保留未读并给出明确提示', async () => {
    const store = useNotificationStore();
    store.applyServerResponse({ data: { notification_v18: 1, dateline: 100 } });
    const wrapper = await mountPage({ id: 'unopenable', message: '通知内容', isnew: 1 });
    try {
      expect(wrapper.find('.notify-card.unread').exists()).toBe(true);
      expect(store.unreadCount).toBe(1);
      await wrapper.get('.notify-message').trigger('click');
      await flushPromises();
      expect(mocks.toast).toHaveBeenCalledWith('该通知暂无法在客户端打开', 'info');
      // 点不动就不能把卡片变灰、扣掉未读。
      expect(mocks.read).not.toHaveBeenCalled();
      expect(mocks.openFeed).not.toHaveBeenCalled();
      expect(mocks.push).not.toHaveBeenCalled();
      expect(wrapper.find('.notify-card.unread').exists()).toBe(true);
      expect(store.unreadCount).toBe(1);
    } finally { wrapper.unmount(); }
  });

  it('外链打开失败时保留未读，打开成功后才上报已读', async () => {
    const url = 'https://account.coolapk.com/account/settings?notificationV18Id=777&notificationV18Type=feedlike';
    openUrl.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const wrapper = await mountPage({ id: 'external', message: '账户通知', isnew: 1, url });
    try {
      await wrapper.get('.notify-message').trigger('click');
      await flushPromises();
      expect(openUrl).toHaveBeenCalledWith(url);
      expect(mocks.read).not.toHaveBeenCalled();
      expect(wrapper.find('.notify-card.unread').exists()).toBe(true);

      await wrapper.get('.notify-message').trigger('click');
      await flushPromises();
      expect(mocks.read).toHaveBeenCalledWith('777', 'feedlike');
    } finally { wrapper.unmount(); }
  });

  it('可打开的通知在跳转的同时才置读', async () => {
    const store = useNotificationStore();
    store.applyServerResponse({ data: { notification_v18: 1, dateline: 100 } });
    const item = { id: 'openable', feedId: '333', message: '赞了你的动态', isnew: 1, url: '/feed/333?notificationV18Id=777&notificationV18Type=feedlike' };
    mocks.feedFullText.mockResolvedValue('动态正文');
    const wrapper = await mountPage(item);
    try {
      expect(wrapper.find('.notify-card.unread').exists()).toBe(true);
      await wrapper.get('.notify-message').trigger('click');
      await flushPromises();
      expect(mocks.openFeed).toHaveBeenCalledWith(expect.anything(), '333', item);
      expect(mocks.read).toHaveBeenCalledWith('777', 'feedlike');
      expect(mocks.toast).not.toHaveBeenCalled();
      expect(wrapper.find('.notify-card.unread').exists()).toBe(false);
      expect(store.unreadCount).toBe(0);
    } finally { wrapper.unmount(); }
  });

  it('目标动态已删除时保留未读并提示复制链接，不上报服务端已读', async () => {
    const store = useNotificationStore();
    store.applyServerResponse({ data: { notification_v18: 1, dateline: 100 } });
    const item = { id: 'deleted-feed', feedId: '333', message: '赞了你的动态', isnew: 1, webUrl: 'https://www.coolapk.com/feed/333', url: '/feed/333?notificationV18Id=888&notificationV18Type=feedlike' };
    mocks.feedFullText.mockRejectedValue(new Error('动态不存在'));
    const wrapper = await mountPage(item);
    try {
      await wrapper.get('.notify-message').trigger('click');
      await flushPromises();
      // 用户可见口径：点开已删除动态的通知，未读不清、角标不降，并给出可复制链接的提示。
      expect(mocks.openFeed).not.toHaveBeenCalled();
      expect(mocks.read).not.toHaveBeenCalled();
      expect(mocks.toast).toHaveBeenCalledWith('该通知暂无法在客户端打开，可复制其中的链接查看', 'info', 4000, expect.objectContaining({ label: '复制链接' }));
      expect(wrapper.find('.notify-card.unread').exists()).toBe(true);
      expect(store.unreadCount).toBe(1);
    } finally { wrapper.unmount(); }
  });

  it('正文里的动态链接确认可打开后才置读并跳转', async () => {
    const store = useNotificationStore();
    store.applyServerResponse({ data: { notification_v18: 1, dateline: 100 } });
    const item = { id: 'anchor-feed', note: '评论了动态：<a href="/feed/555?notificationV18Id=999&notificationV18Type=reply">内容</a>', isnew: 1, url: '/feed/555?notificationV18Id=999&notificationV18Type=reply' };
    mocks.feedFullText.mockResolvedValue('动态正文');
    const wrapper = await mountPage(item);
    try {
      await wrapper.get('.notify-action a').trigger('click');
      await flushPromises();
      expect(mocks.openFeed).toHaveBeenCalledWith(expect.anything(), '555');
      expect(mocks.read).toHaveBeenCalledWith('999', 'reply');
      expect(wrapper.find('.notify-card.unread').exists()).toBe(false);
      expect(store.unreadCount).toBe(0);
    } finally { wrapper.unmount(); }
  });

  it('系统/活动通知正文只有一个站内链接时按该链接跳转', async () => {
    const wrapper = await mountPage({ id: 'activity-1', note: '活动消息', message: '<a href="/feed/555">查看活动详情</a>', isnew: 1, url: '/u/0' });
    try {
      await wrapper.get('.notify-message').trigger('click');
      await flushPromises();
      expect(mocks.push).toHaveBeenCalledWith('/feed/555');
      expect(mocks.toast).not.toHaveBeenCalled();
    } finally { wrapper.unmount(); }
  });

  describe('分页与刷新稳定性', () => {
    async function mountPagedPage(pages: Array<any[] | Error>, realErrorState = false) {
      const states = [...pages];
      mocks.notifications.mockImplementation(async (_tab: string, page: number) => {
        const value = states[page - 1];
        if (value instanceof Error) throw value;
        return { data: value ?? [] };
      });
      const wrapper = mount(defineComponent({ components: { NotificationsPage, KeepAlive }, template: '<KeepAlive><NotificationsPage /></KeepAlive>' }), {
        // vue-test-utils 约定：stubs 值为 false 才渲染真实组件。
        global: { stubs: { AppAvatar: true, AppImage: true, AppButton: true, LoadingState: true, ErrorState: realErrorState ? false : true, EmptyState: true, FeedCommentSection: true } },
      });
      await flushPromises();
      return { wrapper, states };
    }

    it('第 3 页浏览时收到新通知事件不重置列表，只保留角标更新', async () => {
      const a = { id: 'p1-1', message: '第一页通知' };
      const b = { id: 'p2-1', message: '第二页通知' };
      const c = { id: 'p3-1', message: '第三页通知' };
      const { wrapper } = await mountPagedPage([[a], [b], [c], []]);
      try {
        expect(wrapper.text()).toContain('第一页通知');
        expect(wrapper.text()).toContain('第二页通知');
        expect(wrapper.text()).toContain('第三页通知');
        const callsAfterLoad = mocks.notifications.mock.calls.length;
        window.dispatchEvent(new CustomEvent('coolapk-notification-count-increased', { detail: { increasedCategories: ['notification'] } }));
        await flushPromises();
        // 非首屏时事件不得触发整表刷新：列表保持原样，也不发新请求。
        expect(mocks.notifications.mock.calls.length).toBe(callsAfterLoad);
        expect(wrapper.text()).toContain('第一页通知');
        expect(wrapper.text()).toContain('第三页通知');
        expect(wrapper.find('.notification-inline-error').exists()).toBe(false);
      } finally { wrapper.unmount(); }
    });

    it('分页失败保留 hasMore 与已加载列表，重试只重发当前页且不重复首屏', async () => {
      const a = { id: 'keep-1', message: '已加载通知' };
      const b = { id: 'more-1', message: '重试补上的通知' };
      const { wrapper, states } = await mountPagedPage([[a], new Error('网络失败')]);
      try {
        // 自动预加载第二页失败：已加载内容保留，仍有「加载更多」入口。
        expect(wrapper.text()).toContain('已加载通知');
        expect(wrapper.get('.notification-inline-error').text()).toContain('网络失败');
        expect(wrapper.find('.load-more-btn').exists()).toBe(true);
        expect(mocks.notifications).toHaveBeenLastCalledWith('list', 2, 'keep-1', 'keep-1', '');

        mocks.notifications.mockClear();
        states[1] = [b];
        await wrapper.get('.notification-inline-error button').trigger('click');
        await flushPromises();
        // 重试只重发当前页（第 2 页），追加而不重置：首屏内容不重复。
        // 成功后自动预取会继续请求第 3 页，因此用 toHaveBeenCalledWith 断言当前页重发。
        expect(mocks.notifications).toHaveBeenCalledWith('list', 2, 'keep-1', 'keep-1', '');
        expect(wrapper.text()).toContain('已加载通知');
        expect(wrapper.text()).toContain('重试补上的通知');
        expect(wrapper.findAll('.notify-card').length).toBe(2);
        expect(wrapper.find('.notification-inline-error').exists()).toBe(false);
      } finally { wrapper.unmount(); }
    });

    it('首屏加载失败仍回到第 1 页重试，保留原有行为', async () => {
      const a = { id: 'first-1', message: '首屏通知' };
      const { wrapper, states } = await mountPagedPage([new Error('首屏失败')], true);
      try {
        expect(wrapper.text()).not.toContain('首屏通知');
        expect(wrapper.find('.load-more-btn').exists()).toBe(false);
        mocks.notifications.mockClear();
        states[0] = [a];
        // 首屏失败走 ErrorState 的 retry 事件（非内联错误条）。
        const retryButton = wrapper.findAll('button').find(b => b.text().includes('重试'));
        expect(retryButton).toBeTruthy();
        await retryButton!.trigger('click');
        await flushPromises();
        expect(mocks.notifications).toHaveBeenCalledWith('list', 1, '', '', '');
        expect(wrapper.text()).toContain('首屏通知');
      } finally { wrapper.unmount(); }
    });

    it('人物入口兜底不落到当前登录用户自己的 uid', async () => {
      // 认证 mock 的登录 uid 是 notification-test；部分系统通知会把接收者
      // uid 放在 item.uid，兜底到它会导致点头像打开自己的主页。
      const { wrapper } = await mountPagedPage([[{ id: 'self-1', uid: 'notification-test', fromusername: '系统消息', message: '系统通知内容' }]]);
      try {
        expect(wrapper.find('.notify-avatar-wrap:disabled').exists()).toBe(true);
        await wrapper.get('.notify-avatar-wrap').trigger('click');
        expect(mocks.push).not.toHaveBeenCalled();
      } finally { wrapper.unmount(); }
    });
  });

  it('游客摘要失败时保留链接，不自动使用登录详情', async () => {
    publicFeedText.mockRejectedValueOnce(new Error('游客不可见'));
    const wrapper = await mountPage({ id: '99', message: 'https://www.coolapk.com/feed/333' });
    try {
      expect(publicFeedText).toHaveBeenCalledExactlyOnceWith('333');
      expect(mocks.feedFullText).not.toHaveBeenCalled();
      expect(wrapper.get('.notify-message a').text()).toBe('【动态】');
      expect(wrapper.get('.notify-message a').attributes('href')).toBe('https://www.coolapk.com/feed/333');
    } finally { wrapper.unmount(); }
  });

  it('通知正文打开所属评论，正文分享链接仅打开链接自身，人物入口独立导航', async () => {
    const item = { id: '99', fromuid: '555', fromusername: '回复者', feedId: '333', replyId: '222', message: 'https://www.coolapk.com/feed/72357393?s=share 111' };
    publicFeedText.mockResolvedValueOnce('<a href="/t/topic">#抖音#</a> 有没有P版驻守的？');
    mocks.feedFullText.mockResolvedValue('动态正文');
    const wrapper = await mountPage(item);
    const shareLink = wrapper.get('.notify-message a');
    expect(shareLink.text()).toBe('【动态】#抖音# 有没有P版驻守的？');
    expect(wrapper.get('.notify-message').text()).toBe('【动态】#抖音# 有没有P版驻守的？ 111');
    expect(shareLink.attributes('href')).toBe('https://www.coolapk.com/feed/72357393?s=share');
    expect(publicFeedText).toHaveBeenCalledExactlyOnceWith('72357393');
    expect(mocks.feedFullText).not.toHaveBeenCalled();
    await wrapper.get('.notify-message').trigger('click'); await flushPromises();
    expect(mocks.openFeed).toHaveBeenLastCalledWith(expect.anything(), '333', item, '222');
    mocks.openFeed.mockClear();
    await wrapper.get('.notify-message a').trigger('click'); await flushPromises();
    expect(mocks.openFeed).toHaveBeenCalledExactlyOnceWith(expect.anything(), '72357393');
    await wrapper.get('.notify-avatar-wrap').trigger('click');
    await wrapper.get('.notify-user').trigger('click');
    expect(mocks.push).toHaveBeenCalledTimes(2);
    expect(mocks.push).toHaveBeenLastCalledWith('/user/555');
    wrapper.unmount();
  });

});

describe('通知卡片：昵称占位、乐观点赞清理与回复后刷新', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    setActivePinia(createPinia());
    mocks.feedFullText.mockRejectedValue(new Error('动态不可用'));
    mocks.read.mockResolvedValue({ data: { notifyCount: { notification_v18: 0, dateline: 101 } } });
    mocks.report.mockResolvedValue({});
    mocks.likeFeed.mockResolvedValue({});
    mocks.likeReply.mockResolvedValue({});
  });

  async function mountPage(item: any) {
    mocks.notifications.mockImplementation(async (_tab: string, page: number) => ({ data: page === 1 ? [item] : [] }));
    const wrapper = mount(defineComponent({ components: { NotificationsPage, KeepAlive }, template: '<KeepAlive><NotificationsPage /></KeepAlive>' }), {
      global: { stubs: { AppAvatar: true, AppImage: true, AppButton: true, LoadingState: true, ErrorState: true, EmptyState: true, FeedCommentSection: true } },
    });
    await flushPromises();
    return wrapper;
  }

  it('真实昵称就是「酷友」的用户照原样显示，只有缺字段才显示匿名用户', async () => {
    const named = await mountPage({ id: '1', fromuid: '12345', fromusername: '酷友', target_type: 'feed', target_id: '222', userAction: { like: 0 } });
    try {
      expect(named.get('.notify-user').text()).toBe('酷友');
    } finally { named.unmount(); }

    const missing = await mountPage({ id: '2', fromuid: '12346', target_type: 'feed', target_id: '333', userAction: { like: 0 } });
    try {
      expect(missing.get('.notify-user').text()).toBe('匿名用户');
    } finally { missing.unmount(); }
  });

  it('列表刷新后清空乐观点赞覆盖层，按服务端真实状态显示', async () => {
    const wrapper = await mountPage({ id: '99', fromuid: '12345', fromusername: '甲', target_type: 'feed', target_id: '222', userAction: { like: 0 } });
    try {
      const button = wrapper.get('.notify-row-action[aria-pressed]');
      expect(button.attributes('aria-pressed')).toBe('false');

      await button.trigger('click');
      await flushPromises();
      expect(mocks.likeFeed).toHaveBeenCalledWith('222');
      expect(button.attributes('aria-pressed')).toBe('true');

      // 切到别的分类再回来：列表被重新拉取，服务端仍是未点赞，本地覆盖层必须被丢弃
      await wrapper.get('.quick-nav-btn.like').trigger('click');
      await flushPromises();
      await wrapper.get('.notification-list-tab').trigger('click');
      await flushPromises();

      expect(mocks.notifications.mock.calls.length).toBeGreaterThan(1);
      expect(wrapper.get('.notify-row-action[aria-pressed]').attributes('aria-pressed')).toBe('false');
    } finally { wrapper.unmount(); }
  });

  it('回复发送成功后把来源通知置读并刷新列表', async () => {
    mocks.reply.mockResolvedValue({ data: { feedId: '333' } });
    const item: any = { id: '99', fromuid: '12345', fromusername: '甲', target_type: 'feed_reply', target_id: '222', userAction: { like: 1 }, isnew: 1, url: '/feed/333' };
    const wrapper = await mountPage(item);
    try {
      expect(wrapper.find('.notify-unread-badge').exists()).toBe(true);
      await wrapper.get('.notify-row-action[aria-label="回复"]').trigger('click');
      await flushPromises();

      wrapper.getComponent({ name: 'FeedCommentSection' }).vm.$emit('send-comment', { id: 'c1' });
      await flushPromises();
      await flushPromises();

      // 置读：本地未读标记清除，卡片不再显示未读角标；列表被刷新一次以上
      expect(wrapper.find('.notify-unread-badge').exists()).toBe(false);
      expect(mocks.notifications.mock.calls.length).toBeGreaterThan(1);
    } finally { wrapper.unmount(); }
  });
});

describe('通知页自动刷新增量合并（角标增长不丢阅读位置）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    setActivePinia(createPinia());
    mocks.clear.mockResolvedValue({});
    mocks.report.mockResolvedValue({});
    mocks.confirm.mockResolvedValue(false);
    mocks.read.mockResolvedValue({ data: { notifyCount: { notification_v18: 0, dateline: 101 } } });
    mocks.feedFullText.mockResolvedValue('动态正文');
  });

  function mountList(rows: any[]) {
    mocks.notifications.mockImplementation(async (_tab: string, page: number) => ({ data: page === 1 ? rows : [] }));
    return mount(defineComponent({ components: { NotificationsPage, KeepAlive }, template: '<KeepAlive><NotificationsPage /></KeepAlive>' }), {
      global: { stubs: { AppAvatar: true, AppImage: true, AppButton: true, LoadingState: true, ErrorState: true, EmptyState: true, FeedCommentSection: true } },
    });
  }

  it('角标增长触发自动刷新：新通知追加在顶部，已有条目的已读态与滚动位置不变', async () => {
    const readRow: any = { id: 'a1', feedId: '333', message: '被赞通知', url: '/feed/333?notificationV18Id=9001&notificationV18Type=like&reportSubItemId=77' };
    const unreadRow: any = { id: 'a2', fromuid: '12345', message: '普通通知二', isnew: 1 };
    const firstPage = [readRow, unreadRow];
    const wrapper = mountList(firstPage);
    try {
      // jsdom 没有布局，scrollHeight 恒 0 会立刻触发「贴近底部自动翻页」把 page 推到 2；
      // stub 出正常布局比例，保持第 1 页场景（自动翻页归 batch9 覆盖）。
      const container = wrapper.get('.page-container').element as HTMLElement;
      Object.defineProperty(container, 'scrollHeight', { configurable: true, value: 10000 });
      Object.defineProperty(container, 'clientHeight', { configurable: true, value: 500 });
      await flushPromises();
      expect(wrapper.findAll('.notify-card')).toHaveLength(2);

      // 用户点开第一条：卡片本地置读（未读角标消失）
      await wrapper.get('.notify-card .notify-message').trigger('click');
      await flushPromises();
      const readCard = wrapper.get('.notify-card');
      expect(readCard.classes()).not.toContain('unread');

      // 用户滚动到列表中部后，TopBar 推送角标增长事件，服务端返回一条新通知
      container.scrollTop = 500;
      firstPage.unshift({ id: 'a3', fromuid: '67890', message: '新到达的通知', isnew: 1 });
      window.dispatchEvent(new CustomEvent('coolapk-notification-count-increased'));
      await flushPromises();
      await flushPromises();

      const cards = wrapper.findAll('.notify-card');
      // 新通知去重合并后插入顶部，旧条目不重复、不消失
      expect(cards).toHaveLength(3);
      expect(cards[0]!.text()).toContain('新到达的通知');
      // 已读态保留：第二条（刚点开过的）不闪回未读，第三条仍是未读
      expect(cards[1]!.classes()).not.toContain('unread');
      expect(cards[2]!.classes()).toContain('unread');
      // 滚动锚点保留：自动刷新不把用户拉回顶部
      expect(container.scrollTop).toBe(500);
    } finally { wrapper.unmount(); }
  });

  it('支持在通知页顶栏按时长设置忽略点赞提醒，期间隐藏点赞角标与列表并可一键恢复', async () => {
    const store = useNotificationStore();
    store.applyServerResponse({ data: { notification_v18: 1, feedlike: 4, dateline: 100 } });
    const rows = [
      { id: 'like-1', fromuid: '101', note: '赞了你的评论', message: '点赞通知正文', url: '/feed/333?notificationV18Id=9001&notificationV18Type=feedlike' },
      { id: 'reply-1', fromuid: '102', note: '回复了你的评论', message: '普通回复正文', url: '/feed/333?notificationV18Id=9002&notificationV18Type=reply' },
    ];
    mocks.notifications.mockImplementation(async (tab: string, page: number) => ({
      data: page === 1
        ? (tab === 'feedLikeList' ? [{ id: 'fl-1', likeUid: '201', likeUsername: '点赞酷友', feedTypeName: '动态' }] : rows)
        : [],
    }));
    const wrapper = mount(defineComponent({ components: { NotificationsPage, KeepAlive }, template: '<KeepAlive><NotificationsPage /></KeepAlive>' }), {
      global: { stubs: { AppAvatar: true, AppImage: true, LoadingState: true, ErrorState: true, EmptyState: false, AppButton: false, FeedCommentSection: true } },
    });
    try {
      await flushPromises();
      expect(store.categoryCounts.like).toBe(4);
      expect(wrapper.find('.quick-nav-btn.like .quick-nav-badge').text()).toBe('4');
      expect(wrapper.findAll('.notify-card')).toHaveLength(2);

      await wrapper.get('.like-mute-trigger').trigger('click');
      expect(wrapper.get('.like-mute-trigger').attributes('aria-expanded')).toBe('true');
      const oneHourButton = wrapper.findAll('.like-mute-option').find(btn => btn.text().includes('忽略 1 小时'))!;
      await oneHourButton.trigger('click');
      await flushPromises();

      expect(store.categoryCounts.like).toBe(0);
      expect(wrapper.find('.quick-nav-btn.like .quick-nav-badge').exists()).toBe(false);
      expect(wrapper.get('.like-mute-trigger').text()).toBe('');
      expect(wrapper.get('.like-mute-trigger').attributes('aria-expanded')).toBe('false');
      expect(wrapper.get('.like-mute-trigger').attributes('aria-label')).toContain('已忽略 1小时');
      expect(wrapper.get('.like-mute-trigger .fa-bell-slash').classes()).toContain('fas');
      expect(wrapper.findAll('.notify-card')).toHaveLength(1);
      expect(wrapper.text()).toContain('普通回复正文');
      expect(wrapper.text()).not.toContain('点赞通知正文');

      await wrapper.get('.quick-nav-btn.like').trigger('click');
      await flushPromises();
      expect(wrapper.text()).toContain('已忽略点赞通知提醒');
      expect(wrapper.findAll('.notify-card')).toHaveLength(0);

      const restoreButton = wrapper.findAll('button').find(btn => btn.text().includes('恢复显示'))!;
      await restoreButton.trigger('click');
      await flushPromises();
      expect(wrapper.get('.like-mute-trigger').text()).toBe('');
      expect(wrapper.get('.like-mute-trigger .fa-bell').classes()).toContain('far');
      expect(wrapper.findAll('.notify-card')).toHaveLength(1);

      await wrapper.get('.like-mute-trigger').trigger('click');
      const permanentButton = wrapper.findAll('.like-mute-option').find(btn => btn.text().includes('永久忽略'))!;
      await permanentButton.trigger('click');
      await flushPromises();
      expect(store.likeMuteUntil).toBe(-1);
      expect(wrapper.get('.like-mute-trigger').attributes('aria-label')).toContain('已永久忽略');
      expect(wrapper.get('.like-mute-trigger .fa-bell-slash').classes()).toContain('fas');
      expect(wrapper.text()).toContain('已永久忽略点赞提醒，可随时恢复');
      expect(wrapper.findAll('.notify-card')).toHaveLength(0);

      await wrapper.findAll('button').find(btn => btn.text().includes('恢复显示'))!.trigger('click');
      await flushPromises();
      expect(store.likeMuteUntil).toBe(0);
      expect(wrapper.findAll('.notify-card')).toHaveLength(1);
    } finally { wrapper.unmount(); }
  });
});
