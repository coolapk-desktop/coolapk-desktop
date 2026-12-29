import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { computed, defineComponent, nextTick, ref } from 'vue';

const apiMocks = vi.hoisted(() => ({
  openUrl: vi.fn(),
  closeSecondHandListing: vi.fn(),
  getFeedChangeHistory: vi.fn(),
  getFeedHistoryVersion: vi.fn(),
  getFeedCollectionOptions: vi.fn(),
  setFeedCloudFavorite: vi.fn(),
  updateFeedCloudCollections: vi.fn(),
  getFeedReplies: vi.fn(),
}));

const utilMocks = vi.hoisted(() => ({
  requestConfirmation: vi.fn(),
  showToast: vi.fn(),
  triggerHapticFeedback: vi.fn(),
  queueFavoriteContentIndexEntry: vi.fn().mockResolvedValue(undefined),
  removeFavoriteContentIndexEntry: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../../../api/coolapk', () => ({
  CoolapkTauriAPI: apiMocks,
}));
vi.mock('../../../../utils/confirm', () => ({
  requestConfirmation: utilMocks.requestConfirmation,
}));
vi.mock('../../../../utils/toast', () => ({
  showToast: utilMocks.showToast,
}));
vi.mock('../../../../utils/haptics', () => ({
  triggerHapticFeedback: utilMocks.triggerHapticFeedback,
}));
vi.mock('../../../../utils/favoriteContentIndex', () => ({
  queueFavoriteContentIndexEntry: utilMocks.queueFavoriteContentIndexEntry,
  removeFavoriteContentIndexEntry: utilMocks.removeFavoriteContentIndexEntry,
}));

import {
  isProductTarget,
  isTargetFeedRow,
  targetIconClass,
  useFeedCardRelations,
} from '../useFeedCardRelations';
import { useFeedCardSecondHand } from '../useFeedCardSecondHand';
import {
  formatHistoryContent,
  formatHistoryVersion,
  getHistoryImages,
  historyVersionId,
  useFeedCardHistory,
} from '../useFeedCardHistory';
import { useFeedCardFavorite } from '../useFeedCardFavorite';
import {
  dedupeCommentsById,
  useFeedCardInlineComments,
} from '../useFeedCardInlineComments';
import {
  clearFeedFavorites,
  getFeedFavoriteState,
  setFeedFavoriteState,
} from '../../../../stores/feedFavorites';
import { useAuthStore } from '../../../../stores/auth';
import { useSettingsStore } from '../../../../stores/settings';
import { collapseActiveComments } from '../../../../utils/activeCommentTracker';
import type { FeedItem } from '../../../../types/feed';

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/feed/:id', component: { template: '<div />' } },
      { path: '/product/:id', component: { template: '<div />' } },
      { path: '/topic/:tag', component: { template: '<div />' } },
      { path: '/apk/:pkg', component: { template: '<div />' } },
      { path: '/page', component: { template: '<div />' } },
    ],
  });
}

function mountComposable<T>(setupFn: () => T, pinia: ReturnType<typeof createPinia>, router: ReturnType<typeof makeRouter>) {
  let exposed!: T;
  const Host = defineComponent({
    setup() {
      exposed = setupFn();
      return () => null;
    },
  });
  const wrapper = mount(Host, {
    global: { plugins: [pinia, router] },
  });
  return { wrapper, result: exposed };
}

describe('FeedCard composables 特征测试', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearFeedFavorites();
    setActivePinia(createPinia());
  });

  afterEach(() => {
    clearFeedFavorites();
    vi.restoreAllMocks();
  });

  describe('useFeedCardRelations 关系去重、引用正文与跳转', () => {
    it('按 getFeedRelationKey 去重并分离转发动态与标的卡片，无图模式保留引用 [图片] 占位', async () => {
      const pinia = createPinia();
      setActivePinia(pinia);
      const router = makeRouter();
      await router.push('/');
      const pushSpy = vi.spyOn(router, 'push');

      const feedRef = ref<FeedItem>({
        id: '100',
        username: '转发者',
        message: '转发评论',
        targetRow: {
          id: '200',
          entityType: 'feed',
          username: '原作者',
          message: '原内容 [图片]',
          pic: 'https://img.example/q.jpg',
        },
        relationRows: [
          { id: '200', entityType: 'feed', username: '原作者', message: '重复的引用' },
          { id: '900', entityType: 'product', title: 'Xiaomi 15 Ultra', url: '/product/900' },
          { id: '900', entityType: 'product', title: 'Xiaomi 15 Ultra', url: '/product/900' },
          { id: '901', entityType: 'topic', title: '酷安数码' },
        ],
      } as any);
      const noImageMode = ref(false);
      const useArticleBody = ref(false);
      const hasInlineArticleLinks = ref(false);
      const effectiveFeed = computed(() => feedRef.value as FeedItem & Record<string, unknown>);

      const { wrapper, result } = mountComposable(
        () => useFeedCardRelations({
          feed: () => feedRef.value,
          effectiveFeed,
          noImageMode,
          useArticleBody,
          hasInlineArticleLinks,
          router,
        }),
        pinia,
        router,
      );

      expect(isProductTarget({ url: '/product/900' })).toBe(true);
      expect(isTargetFeedRow({ entityType: 'feed' })).toBe(true);
      expect(targetIconClass({ entityType: 'product', title: 'Xiaomi 15 Pro' })).toBe('fas fa-mobile-screen');
      expect(targetIconClass({ entityType: 'apk', title: '酷安' })).toBe('fas fa-cubes');
      expect(targetIconClass({ entityType: 'topic', title: '数码' })).toBe('fas fa-hashtag');
      expect(targetIconClass({ entityType: 'goods', title: '好物' })).toBe('fas fa-bag-shopping');

      // 重复 id=200 与重复 product id=900 均去重
      expect(result.targetRows.value).toHaveLength(3);
      expect(result.isTargetFeed.value).toBe(true);
      expect(result.targetObjectRows.value.map((r) => r.id)).toEqual(['900', '901']);
      expect(result.quotedAuthor.value).toBe('原作者');
      // 有图且非无图模式时移除 [图片]
      expect(result.formattedQuotedMessage.value).not.toContain('[图片]');
      expect(result.formattedQuotedMessage.value).toContain('原内容');

      // 切换无图模式保留 [图片]
      noImageMode.value = true;
      await nextTick();
      expect(result.formattedQuotedMessage.value).toContain('[图片]');

      // 跳转引用动态与标的
      result.openQuotedFeed();
      expect(pushSpy).toHaveBeenCalledWith('/feed/200');
      result.openTarget({ entityType: 'topic', tag: '酷安数码' });
      expect(pushSpy).toHaveBeenCalledWith('/topic/%E9%85%B7%E5%AE%89%E6%95%B0%E7%A0%81');
      result.openTarget({ entityType: 'product', id: '900' });
      expect(pushSpy).toHaveBeenCalledWith('/product/900');

      wrapper.unmount();
    });
  });

  describe('useFeedCardSecondHand 二手价格与结束交易竞态守卫', () => {
    it('解析 JSON 字符串 ershou_info、支持面议/价格更新，结束交易时校验 feed.id 与 uid 变更', async () => {
      const pinia = createPinia();
      setActivePinia(pinia);
      const router = makeRouter();
      await router.push('/');
      const auth = useAuthStore(pinia);
      auth.user = { uid: '456', username: '卖家', userAvatar: '' };
      auth.isLoggedIn = true;

      const feedRef = ref<FeedItem>({
        id: '501',
        uid: '456',
        ershou_info: JSON.stringify({
          product_price: '1299',
          is_face_deal: 0,
          ershou_status: 1,
          link_url: 'https://m.tb.cn/item',
          link_source: '闲鱼',
        }),
      } as any);
      const isMyFeed = ref(true);
      const canEditFeed = ref(true);
      const closeMoreMenu = vi.fn();

      const { wrapper, result } = mountComposable(
        () => useFeedCardSecondHand({
          feed: () => feedRef.value,
          isMyFeed,
          canEditFeed,
          closeMoreMenu,
        }),
        pinia,
        router,
      );

      expect(result.secondHandPrice.value).toBe('¥1299');
      expect(result.secondHandLink.value).toBe('https://m.tb.cn/item');
      expect(result.secondHandClosed.value).toBe(false);

      result.openSecondHandPrice();
      expect(result.secondHandPriceOpen.value).toBe(true);
      expect(closeMoreMenu).toHaveBeenCalledTimes(1);

      // 更新为价格面议（priceType === 3）
      result.applySecondHandPrice(null, '999', 3);
      expect(result.secondHandPrice.value).toBe('价格面议');
      expect(utilMocks.showToast).toHaveBeenCalledWith('价格已更新', 'success');

      // 确认弹窗期间切换动态 id，确认后不得调用结束交易接口
      let resolveConfirm!: (v: boolean) => void;
      utilMocks.requestConfirmation.mockImplementationOnce(() => new Promise<boolean>((r) => { resolveConfirm = r; }));
      const staleClose = result.closeSecondHandTrade();
      feedRef.value = { id: '502', uid: '456', ershou_info: { product_price: '888', ershou_status: 1 } } as any;
      await nextTick();
      expect(result.secondHandPriceOpen.value).toBe(false);
      resolveConfirm(true);
      await staleClose;
      expect(apiMocks.closeSecondHandListing).not.toHaveBeenCalled();

      // 正常结束交易
      utilMocks.requestConfirmation.mockResolvedValueOnce(true);
      apiMocks.closeSecondHandListing.mockResolvedValueOnce({ code: 200, data: {} });
      await result.closeSecondHandTrade();
      expect(apiMocks.closeSecondHandListing).toHaveBeenCalledWith('502');
      expect(result.secondHandClosed.value).toBe(true);

      wrapper.unmount();
    });
  });

  describe('useFeedCardHistory 版本 diff 与修订号竞态', () => {
    it('纯函数与相邻版本 diff 摘要正确，且旧列表/旧快照响应被修订号丢弃', async () => {
      expect(historyVersionId({ history_id: '0', id: '789' })).toBe('789');
      expect(historyVersionId({ id: 'abc' })).toBe('');
      expect(formatHistoryVersion({ isHistory: 0 }, 0)).toBe('当前版本');
      expect(formatHistoryVersion({ isHistory: 1, change_count: 2 }, 1)).toBe('第 2 次编辑');
      expect(formatHistoryVersion({ isHistory: 1, change_count: 0 }, 2)).toBe('原始版本');
      expect(formatHistoryContent({ title: '仅有标题' })).toBe('标题：仅有标题');
      expect(getHistoryImages({ pic: 'https://img/a.jpg' })).toEqual(['https://img/a.jpg']);

      const pinia = createPinia();
      setActivePinia(pinia);
      const router = makeRouter();
      await router.push('/');

      const feedRef = ref<FeedItem>({ id: '701' } as any);
      const isEdited = ref(true);

      let resolveFirstList!: (v: any) => void;
      let resolveSecondList!: (v: any) => void;
      apiMocks.getFeedChangeHistory
        .mockImplementationOnce(() => new Promise((r) => { resolveFirstList = r; }))
        .mockImplementationOnce(() => new Promise((r) => { resolveSecondList = r; }));

      const { wrapper, result } = mountComposable(
        () => useFeedCardHistory({ feed: () => feedRef.value, isEdited }),
        pinia,
        router,
      );

      // 并发两次 loadHistory：第一次慢返回，不得覆盖第二次结果
      const firstReq = result.loadHistory();
      const secondReq = result.loadHistory();
      resolveSecondList({
        data: [
          { id: '13', isHistory: 0, message: '新正文内容ABC' },
          { id: '12', isHistory: 1, change_count: 1, message: '新正文内容' },
          { id: '11', isHistory: 1, change_count: 0, message: '新正文内容' },
        ],
      });
      await secondReq;
      resolveFirstList({ data: [{ id: '99', message: '陈旧数据' }] });
      await firstReq;

      expect(result.historyList.value.map((x) => x.id)).toEqual(['13', '12', '11']);
      expect(result.getHistoryDiffBadge(result.historyList.value[0], 0)).toEqual({ text: '+3', type: 'diff' });
      expect(result.getHistoryDiffBadge(result.historyList.value[1], 1)).toEqual({ text: '文本无改动', type: 'same' });
      expect(result.getHistoryDiffBadge(result.historyList.value[2], 2)).toBeNull();
      expect(result.getHistoryDiffHtml(result.historyList.value[0], 0)).toContain('ABC');

      // 打开历史快照后立刻关闭，慢返回不得再写回 historyVersion
      let resolveVer!: (v: any) => void;
      apiMocks.getFeedHistoryVersion.mockImplementationOnce(() => new Promise((r) => { resolveVer = r; }));
      result.openHistoryVersion({ id: '12', change_count: 1 }, 1);
      result.closeHistoryVersion();
      resolveVer({ code: 200, data: { message: '过期快照' } });
      await flushPromises();
      expect(result.historyVersion.value).toBeNull();

      wrapper.unmount();
    });
  });

  describe('useFeedCardFavorite 收藏优先级与跨副本注册表同步', () => {
    it('遵循 cloudFavorite > 全局注册表 > feed 实体优先级，并屏蔽被覆盖后的旧实体回流', async () => {
      const pinia = createPinia();
      setActivePinia(pinia);
      const router = makeRouter();
      await router.push('/');
      const auth = useAuthStore(pinia);
      auth.user = { uid: '456', username: 'u', userAvatar: '' };
      auth.isLoggedIn = true;

      // 预设注册表覆盖（未收藏，计数 9）
      setFeedFavoriteState('801', { favorited: false, favnum: 9 });

      const feedRef = ref<FeedItem>({
        id: '801',
        favnum: 2,
        userAction: { collect: 1 },
      } as any);
      const cloudFavorite = ref<boolean | undefined>(true);
      const favoritePickerOnRemove = ref<boolean | undefined>(false);
      const replyMode = ref<boolean | undefined>(false);
      const onFavoriteChanged = vi.fn();

      const { wrapper, result } = mountComposable(
        () => useFeedCardFavorite({
          feed: () => feedRef.value,
          cloudFavorite: () => cloudFavorite.value,
          favoritePickerOnRemove: () => favoritePickerOnRemove.value,
          replyMode: () => replyMode.value,
          onFavoriteChanged,
        }),
        pinia,
        router,
      );

      // cloudFavorite=true 压过注册表 favorited=false，但 favnum 仍取注册表 9
      expect(result.isFav.value).toBe(true);
      expect(result.favnum.value).toBe(9);

      // 实体 favnum 变更不得冲掉注册表覆盖值
      feedRef.value.favnum = 99;
      await nextTick();
      expect(result.favnum.value).toBe(9);

      // 切到另一条未在注册表且 cloudFavorite=false 的动态，回落实体字段
      cloudFavorite.value = false;
      feedRef.value = { id: '802', favnum: 4, userAction: { collect: 0 } } as any;
      await nextTick();
      expect(result.isFav.value).toBe(false);
      expect(result.favnum.value).toBe(4);

      // 跨副本广播：其它卡片写入注册表后，本实例实时同步
      setFeedFavoriteState('802', { favorited: true, favnum: 5 });
      await nextTick();
      expect(result.isFav.value).toBe(true);
      expect(result.favnum.value).toBe(5);

      // 直接取消收藏 -> 调用 API、同步注册表与实体、触发回调
      apiMocks.setFeedCloudFavorite.mockResolvedValueOnce({ code: 200 });
      await result.toggleFav();
      expect(apiMocks.setFeedCloudFavorite).toHaveBeenCalledWith('802', false, 'feed', '');
      expect(result.isFav.value).toBe(false);
      expect(result.favnum.value).toBe(4);
      expect(getFeedFavoriteState('802')?.favorited).toBe(false);
      expect(getFeedFavoriteState('802')?.favnum).toBe(4);
      expect(onFavoriteChanged).toHaveBeenCalledWith({ id: '802', favorited: false });

      // 收藏夹选择器确认：从 0 个变为 2 个收藏夹 -> favnum +1
      apiMocks.getFeedCollectionOptions.mockResolvedValueOnce([
        { id: 'c1', title: '默认收藏', isBeCollected: 0 },
        { id: 'c2', title: '数码', isBeCollected: 0 },
      ]);
      apiMocks.updateFeedCloudCollections.mockResolvedValueOnce({ code: 200 });
      await result.toggleFav();
      expect(result.collectionPickerOpen.value).toBe(true);
      await result.confirmCollectionSelection(['c1', 'c2']);
      expect(apiMocks.updateFeedCloudCollections).toHaveBeenCalledWith('802', 'c1,c2', '', 'feed', '');
      expect(result.isFav.value).toBe(true);
      expect(result.favnum.value).toBe(5);

      wrapper.unmount();
    });
  });

  describe('useFeedCardInlineComments 本地新评论、悬浮收起与监听器清理', () => {
    it('去重合并本地新评论、忽略楼中楼插入、正确计算悬浮位置并随 KeepAlive/卸载清零监听', async () => {
      expect(dedupeCommentsById([
        { id: '1', text: 'a' },
        { entityId: '1', text: 'dup' },
        { text: 'no-id-1' },
        { text: 'no-id-2' },
      ])).toHaveLength(3);

      const pinia = createPinia();
      setActivePinia(pinia);
      useSettingsStore(pinia);
      const router = makeRouter();
      await router.push('/');

      const cardEl = document.createElement('article');
      document.body.appendChild(cardEl);
      vi.spyOn(cardEl, 'getBoundingClientRect').mockReturnValue({
        left: 100, right: window.innerWidth - 20, top: 100, bottom: 500, width: 600, height: 400, x: 100, y: 100, toJSON: () => ({}),
      });

      const winAddSpy = vi.spyOn(window, 'addEventListener');
      const winRemoveSpy = vi.spyOn(window, 'removeEventListener');

      const feedRef = ref<FeedItem>({ id: '901', replynum: 1 } as any);
      const cardRef = ref<HTMLElement | null>(cardEl);
      const componentActive = ref(true);
      const pageVisible = ref(true);
      const hasBlockingOverlay = ref(false);

      apiMocks.getFeedReplies.mockResolvedValueOnce({
        data: [{ id: 'r1', message: '服务端评论' }],
      });

      const { wrapper, result } = mountComposable(
        () => useFeedCardInlineComments({
          feed: () => feedRef.value,
          detailMode: () => false,
          replyMode: () => false,
          autoOpenComments: () => false,
          disableInlineComments: () => false,
          cardRef,
          componentActive,
          pageVisible,
          hasBlockingOverlay,
          mobileLayout: ref(false),
          mobileOfficialEnabled: ref(false),
          opensDetailOnClick: ref(false),
          isQuestionCard: ref(false),
          isAnswerCard: ref(false),
          router,
          openDesktopFeedComments: null,
          openQuestionDetail: () => false,
          openAnswerDetail: () => false,
          openReplyDetail: async () => {},
          navigateToOfficialDetail: () => {},
          onEmitOpenComment: () => {},
        }),
        pinia,
        router,
      );

      try {
        // 第 1 页尚未加载前先插入一条本地新评论，以及一条楼中楼（应忽略）
        result.handleCommentCreated({ comment: { id: 'local-1', message: '刚发的评论' } });
        result.handleCommentCreated({ comment: { id: 'sub-1', message: '楼中楼' }, replyId: 'r1' });
        expect(result.comments.value.map((c) => c.id)).toEqual(['local-1']);

        // 打开评论加载第 1 页：本地新评论保留在最前，不丢不重
        await result.openComments();
        await nextTick();
        expect(result.comments.value.map((c) => c.id)).toEqual(['local-1', 'r1']);

        // 卡片靠右时（rightOffset < 96px）悬浮收起按钮上移至 bottom: 84px 避让回到顶部悬浮球
        expect(result.isCommentsFloatingVisible.value).toBe(true);
        expect(result.floatingCollapseStyle.value.bottom).toBe('84px');

        // 遮罩层打开时隐藏悬浮收起按钮，关闭后恢复
        hasBlockingOverlay.value = true;
        await nextTick();
        expect(result.isCommentsFloatingVisible.value).toBe(false);
        hasBlockingOverlay.value = false;
        await nextTick();
        await nextTick();
        expect(result.isCommentsFloatingVisible.value).toBe(true);

        // KeepAlive 失活隐藏并解绑 scroll/resize，重新激活后恢复
        componentActive.value = false;
        result.handleDeactivated();
        expect(result.isCommentsFloatingVisible.value).toBe(false);
        expect(winRemoveSpy.mock.calls.filter(([t]) => t === 'scroll').length)
          .toBe(winAddSpy.mock.calls.filter(([t]) => t === 'scroll').length);

        componentActive.value = true;
        result.handleActivated();
        await nextTick();
        expect(result.isCommentsFloatingVisible.value).toBe(true);

        // activeCommentTracker 可统一收起当前展开的评论区
        expect(collapseActiveComments()).toBe(true);
        await nextTick();
        expect(result.showComments.value).toBe(false);

        // 卸载后所有 window scroll/resize 监听严格配对清零
        wrapper.unmount();
        expect(winRemoveSpy.mock.calls.filter(([t]) => t === 'scroll').length)
          .toBe(winAddSpy.mock.calls.filter(([t]) => t === 'scroll').length);
        expect(winRemoveSpy.mock.calls.filter(([t]) => t === 'resize').length)
          .toBe(winAddSpy.mock.calls.filter(([t]) => t === 'resize').length);
      } finally {
        cardEl.remove();
      }
    });
  });
});
