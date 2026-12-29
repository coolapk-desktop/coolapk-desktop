import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { computed, defineComponent, h, KeepAlive, nextTick, ref } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';

const apiMocks = vi.hoisted(() => ({
  listMessages: vi.fn(),
  getPublicUserSpace: vi.fn(),
  getUserSpace: vi.fn(),
  getUserProfile: vi.fn(),
  getUserRemarkList: vi.fn(),
  getUserTabData: vi.fn(),
  likeCollection: vi.fn(),
  unlikeCollection: vi.fn(),
  followCollection: vi.fn(),
  unfollowCollection: vi.fn(),
  getAppDetail: vi.fn(),
  getApkCollectionStatus: vi.fn(),
  getApkFeeds: vi.fn(),
  getProductDetail: vi.fn(),
  openUrl: vi.fn(),
  deleteMessageChat: vi.fn(),
  getIndexV8EntitiesPaged: vi.fn(),
  getHeadlineFeeds: vi.fn(),
  createFeed: vi.fn(),
  getSubReplies: vi.fn(),
  getNotificationCount: vi.fn(async () => ({ code: 200, data: {} })),
}));

const confirmMock = vi.hoisted(() => vi.fn(async () => true));
const toastMock = vi.hoisted(() => vi.fn());
const loadDraftMock = vi.hoisted(() => vi.fn(async () => ''));
const saveDraftMock = vi.hoisted(() => vi.fn(async () => {}));
const deletePublishDraftMock = vi.hoisted(() => vi.fn(async () => {}));
const listPublishDraftsMock = vi.hoisted(() => vi.fn(async () => []));

vi.mock('../api/coolapk', () => ({ CoolapkTauriAPI: apiMocks }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: () => false }));
vi.mock('../utils/confirm', () => ({ requestConfirmation: confirmMock }));
vi.mock('../utils/toast', () => ({ showToast: toastMock }));
vi.mock('../utils/messageDrafts', () => ({
  loadMessageDraft: loadDraftMock,
  saveMessageDraft: saveDraftMock,
}));
vi.mock('../utils/publishDrafts', () => ({
  deleteFullPublishDraft: deletePublishDraftMock,
  listFullPublishDrafts: listPublishDraftsMock,
  restoreFullPublishDraft: vi.fn(),
  saveFullPublishDraft: vi.fn(async () => {}),
}));
vi.mock('../utils/shuzilmDeviceGuide', () => ({
  hasActiveShuzilmDeviceId: vi.fn(async () => true),
  openShuzilmGuide: vi.fn(),
  shuzilmGuideState: { visible: false },
}));

import { useAuthStore } from '../stores/auth';
import { useAppStore } from '../stores/app';
import { useSettingsStore } from '../stores/settings';
import { useTopBarNotifications } from '../components/layout/topbar/useTopBarNotifications';
import { useTopBarAccountMenu } from '../components/layout/topbar/useTopBarAccountMenu';
import { useCommentSubReplies } from '../components/feed/comments/useCommentSubReplies';
import { useHomeFeedLoader } from '../pages/home/useHomeFeedLoader';
import { useMessagesEditorAndDraft } from '../pages/messages/useMessagesEditorAndDraft';
import { useMessagesSessions } from '../pages/messages/useMessagesSessions';
import { getAstroTag } from '../pages/user/userProfileFormatters';
import { useUserProfileData } from '../pages/user/useUserProfileData';
import { useFavoriteCollections } from '../pages/favorites/useFavoriteCollections';
import { useFavoriteCollectionDetail } from '../pages/favorites/useFavoriteCollectionDetail';
import { useAppDetailMetadata } from '../pages/appDetail/useAppDetailMetadata';
import { useAppDetailTabs } from '../pages/appDetail/useAppDetailTabs';
import { useProductSpecsAndMedia } from '../pages/product/useProductSpecsAndMedia';
import { useProductRatings } from '../pages/product/useProductRatings';
import { useProductHeaderActions } from '../pages/product/useProductHeaderActions';
import { getTopicName } from '../pages/topics/topicHubHelpers';
import { useTopicHubLayout } from '../pages/topics/useTopicHubLayout';
import { useTopicHubData } from '../pages/topics/useTopicHubData';
import { useTopicHubStore } from '../stores/topicHub';
import { emptyArticle, emptyVote, type PublishSessionState } from '../components/overlays/publish/usePublishDraftManager';
import { usePublishSubmission } from '../components/overlays/publish/usePublishSubmission';
import { emptySecondHand } from '../utils/secondHandPublish';

let activePinia = createPinia();

function withSetup<T>(composable: () => T) {
  let result!: T;
  const wrapper = mount(defineComponent({
    setup() {
      result = composable();
      return () => h('div');
    },
  }), { global: { plugins: [activePinia] } });
  return { result, wrapper };
}

describe('v2 用户可感知既有 Bug 修复回归测试', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    activePinia = createPinia();
    setActivePinia(activePinia);
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  });

  it('Bug #1: TopBar 私信预览与账号详情统计在途切号/登出后丢弃旧账号回包', async () => {
    const authStore = useAuthStore();
    authStore.isLoggedIn = true;
    authStore.user = { uid: '100', username: '账号A', userAvatar: '', level: 5 } as any;

    let resolveMsgs!: (v: any) => void;
    let resolveStats!: (v: any) => void;
    apiMocks.listMessages.mockReturnValue(new Promise((r) => { resolveMsgs = r; }));
    apiMocks.getPublicUserSpace.mockReturnValue(new Promise((r) => { resolveStats = r; }));

    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div />' } }] });
    const { result: notif, wrapper: w1 } = withSetup(() => useTopBarNotifications({
      router,
      sidebarMode: () => false,
      getSidebarPanel: () => undefined,
    }));
    const { result: acct, wrapper: w2 } = withSetup(() => useTopBarAccountMenu({
      router,
      sidebarMode: () => false,
      getSidebarPanel: () => undefined,
    }));

    notif.handleMessageMouseEnter();
    acct.handleMouseEnter();

    // 切到账号 B
    authStore.user = { uid: '200', username: '账号B', userAvatar: '', level: 3, fans: 1 } as any;
    await nextTick();

    resolveMsgs({ code: 200, data: [{ id: '1', uid: '100', fromuid: '300', message: '旧账号私信', isnew: 1 }] });
    resolveStats({ code: 200, data: { fans: 9999, follow: 888 } });
    await flushPromises();

    expect(notif.messagePreviews.value).toEqual([]);
    expect(authStore.user?.fans).toBe(1);
    w1.unmount();
    w2.unmount();
  });

  it('Bug #5: FeedCommentSection 展开楼中楼删除/隐藏预览子回复再收起后不再复现', async () => {
    const deletedCommentIds = ref(new Set<string>());
    const hiddenReplyIds = ref(new Set<string>());
    const { result, wrapper } = withSetup(() => useCommentSubReplies({
      feedId: () => '5001',
      firstComment: () => null,
      conversationReplyId: () => undefined,
      preserveApiOrder: () => false,
      authorOnly: ref(false),
      deletedCommentIds,
      hiddenReplyIds,
      mergeReplyDetail: (item) => ({ ...item, merged: true }),
      scheduleReplyDetails: () => {},
      collectAuthorReplies: (items) => items,
      getSearchTerms: () => [],
      getSearchMatches: () => new Map(),
      getNestedComments: () => [],
    }));

    const floor = {
      id: '5100',
      replyRowsCount: 4,
      replyRows: [
        { id: '5101', message: '待删子回复' },
        { id: '5102', message: '待隐藏子回复' },
        { id: '5103', message: '保留子回复' },
      ],
    };

    apiMocks.getSubReplies.mockResolvedValue({
      code: 200,
      data: [...floor.replyRows, { id: '5104', message: '第4条' }],
    });
    // 展开并拉取楼中楼分页 -> 删除 5101、隐藏 5102 -> 收起
    await result.toggleExpandSub(floor);
    deletedCommentIds.value = new Set(['5101']);
    hiddenReplyIds.value = new Set(['5102']);
    await result.toggleExpandSub(floor);

    const visibleAfterCollapse = result.getVisibleSubReplies(floor);
    expect(visibleAfterCollapse.map((r) => r.id)).toEqual(['5103']);
    expect(visibleAfterCollapse[0].merged).toBe(true);
    // 收起后完整回复（含 5104）多于已过滤预览数（1 条），仍允许再次展开查看 5104
    expect(result.canExpandSubReplies(floor)).toBe(true);
    wrapper.unmount();
  });

  it('Bug #9: HomeTabPanel 非预取分页按 ID 严格去重，不重复 push', async () => {
    const settingsStore = useSettingsStore();
    const makeFeed = (id: string) => ({ id, entityId: id, entityType: 'feed', feedType: 'feed', uid: '1', username: 'u', message: `动态${id}` });
    apiMocks.getIndexV8EntitiesPaged
      .mockResolvedValueOnce({ code: 200, data: [makeFeed('901'), makeFeed('902')] })
      .mockResolvedValueOnce({ code: 200, data: [makeFeed('902'), makeFeed('903')] });

    const { result, wrapper } = withSetup(() => useHomeFeedLoader({
      activeTab: ref('V9_HOME_TAB_HEADLINE'),
      selected: () => true,
      embedded: () => false,
      routePath: () => '/',
      serverTabs: ref([]),
      orderedDynamicTabs: computed(() => []),
      isHeadlineTab: computed(() => true),
      isFollowingTab: computed(() => false),
      isHotTab: computed(() => false),
      isCursorFeedTab: computed(() => false),
      isPageEntityTab: computed(() => false),
      isDoubleColumn: computed(() => false),
      pagerMoving: ref(false),
      feedScrollContainer: ref(null),
      settings: () => settingsStore.settings,
      headlineSubChannels: computed(() => []),
      isSubChannelSelected: () => false,
      selectedHeadlineSubChannelUrl: ref(''),
      selectedHeadlineNestedSubChannelUrl: ref(''),
      headlineCursor: { firstItem: '', lastItem: '' },
      headlineUserItems: ref([]),
      headlineDiscoveryItems: ref([]),
      resetHeadlineCursor: () => {},
      updateHotNavigation: () => {},
      updateHeadlineQuickLinks: () => {},
      updateHeadlineCursor: () => {},
      getHeadlineSubChannelData: async () => ({ code: 200, data: [] }),
      hotChannels: ref([]),
      selectedHotChannelUrl: ref(''),
      selectedFollowSubChannel: computed(() => undefined),
      isDefaultFollowSubChannel: () => true,
      getVisibleFeeds: () => [],
    }));

    await result.loadFeeds(true);
    await result.loadFeeds(false);

    expect(result.feeds.value.map((f) => f.id)).toEqual(['901', '902', '903']);
    wrapper.unmount();
  });

  it('Bug #14 & #15: MessagesPage restoreDraft 不触发冗余保存闪烁；删除加载中会话复位 loadingHistory 且校验切号', async () => {
    vi.useFakeTimers();
    loadDraftMock.mockResolvedValue('已有草稿');
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/messages', component: { template: '<div />' } }] });
    await router.push('/messages');
    const currentSession = ref<any>({ ukey: 'u_1_2', id: 'm1', username: '好友A' });

    const { result: editor, wrapper: w1 } = withSetup(() => useMessagesEditorAndDraft({
      route: router.currentRoute.value,
      router,
      currentUserUid: computed(() => '1'),
      currentSession,
      editorRef: ref(null),
      sending: ref(false),
      sendingImage: ref(false),
      isInputFullscreen: ref(false),
      messageEnterBehavior: () => 'send',
      sendMessage: async () => {},
      sendImageFile: async () => true,
    }));

    await editor.restoreDraft(currentSession.value);
    await nextTick();
    expect(editor.inputText.value).toBe('已有草稿');
    expect(editor.draftSaving.value).toBe(false);
    expect(editor.draftSaved.value).toBe(true);
    vi.advanceTimersByTime(600);
    expect(saveDraftMock).not.toHaveBeenCalled();
    w1.unmount();

    // Bug #14: deleting an active session while loadingHistory is true resets loadingHistory
    const loadingHistory = ref(true);
    const chatHistory = ref<any[]>([]);
    const historyError = ref('');
    const shared = {
      sessions: ref<any[]>([currentSession.value]),
      currentSession,
      mobileChatActive: ref(true),
      messagePageActive: ref(true),
      historyRequestSequence: ref(1),
      chatHistoryCache: new Map(),
      chatHistoryPagination: new Map(),
      chatScrollMap: new Map(),
      removedChatMessages: new Map(),
    };
    apiMocks.deleteMessageChat.mockResolvedValue({ code: 200 });

    const { result: sessionsMgr, wrapper: w2 } = withSetup(() => useMessagesSessions({
      shared,
      route: router.currentRoute.value,
      router,
      currentUserUid: computed(() => '1'),
      getFilteredInboxSessions: () => [],
      chatHistory,
      loadingHistory,
      historyError,
      filterDeletedChatMessages: (_k, rows) => rows,
      evictChatHistoryCacheEntry: () => {},
      setChatHistoryCache: () => {},
      getChatHistoryPagination: () => ({ firstItem: '' }),
      refreshCurrentChatHistory: async () => {},
      openTargetConversation: async () => {},
      resetChatStateForAccountSwitch: () => {},
    }));

    sessionsMgr.handleDeleteMessageContext(new CustomEvent('coolapk-context-delete-message', { detail: { ukey: 'u_1_2' } }));
    await flushPromises();
    expect(loadingHistory.value).toBe(false);
    expect(shared.currentSession.value).toBeNull();
    w2.unmount();
  });

  it('Bug #17 & #20: UserPage 星座全年 12 月边界精确且 backupProf 降级同步刷新 isBlacklisted', async () => {
    expect(getAstroTag({ birthmonth: 1, birthday: 19 })).toBe('摩羯座');
    expect(getAstroTag({ birthmonth: 1, birthday: 25 })).toBe('水瓶座');
    expect(getAstroTag({ birthmonth: 2, birthday: 18 })).toBe('水瓶座');
    expect(getAstroTag({ birthmonth: 2, birthday: 19 })).toBe('双鱼座');
    expect(getAstroTag({ birthmonth: 8, birthday: 22 })).toBe('狮子座');
    expect(getAstroTag({ birthmonth: 8, birthday: 25 })).toBe('处女座');
    expect(getAstroTag({ birthmonth: 11, birthday: 23 })).toBe('射手座');
    expect(getAstroTag({ birthmonth: 12, birthday: 21 })).toBe('射手座');
    expect(getAstroTag({ birthmonth: 12, birthday: 22 })).toBe('摩羯座');

    apiMocks.getUserSpace.mockResolvedValue({ code: 200, data: null });
    apiMocks.getUserProfile.mockResolvedValue({ code: 200, data: { uid: '8803', username: '降级黑名单', isBlackList: 1 } });
    apiMocks.getUserRemarkList.mockResolvedValue({ code: 200, data: [] });

    const userRouter = createRouter({ history: createMemoryHistory(), routes: [{ path: '/user/8803', component: { template: '<div />' } }] });
    await userRouter.push('/user/8803');
    const profile = ref<any>(null);
    const isBlacklisted = ref(false);
    const { result, wrapper } = withSetup(() => useUserProfileData({
      route: userRouter.currentRoute.value,
      effectiveUid: computed(() => '8803'),
      isSelfUser: computed(() => false),
      profile,
      isBlacklisted,
    }));

    await result.fetchUserProfile();
    expect(isBlacklisted.value).toBe(true);
    wrapper.unmount();
  });

  it('Bug #18 & #19: FavoritesPage 排序菜单支持外部点击关闭，点赞/关注在途切单不污染目标收藏单', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/favorites', component: { template: '<div />' } }] });
    await router.push('/favorites');
    const collections = ref<any[]>([]);
    const activeCollectionId = ref('col-a');
    const activeCollectionTitle = ref('收藏单A');
    const collectionDetail = ref<any>({});
    const collectionItemNum = ref(0);
    const collectionMoreMenuOpen = ref(false);

    const { result: colsMgr, wrapper: w1 } = withSetup(() => useFavoriteCollections({
      route: router.currentRoute.value,
      router,
      collections,
      activeCollectionId,
      activeCollectionTitle,
      collectionDetail,
      collectionItemNum,
      collectionMoreMenuOpen,
      fetchCollectionDetail: async () => {},
      resetCollectionState: () => {},
    }));

    const picker = document.createElement('div');
    const inside = document.createElement('button');
    const outside = document.createElement('div');
    picker.appendChild(inside);
    document.body.append(picker, outside);
    colsMgr.collectionSortPickerRef.value = picker;
    colsMgr.toggleCollectionSortMenu('mode');
    expect(colsMgr.collectionSortMenuOpen.value).toBe('mode');
    colsMgr.handleSortMenuOutsideClick({ target: inside } as unknown as MouseEvent);
    expect(colsMgr.collectionSortMenuOpen.value).toBe('mode');
    colsMgr.handleSortMenuOutsideClick({ target: outside } as unknown as MouseEvent);
    expect(colsMgr.collectionSortMenuOpen.value).toBeNull();
    picker.remove();
    outside.remove();
    w1.unmount();

    // Bug #19: switch collection while likeCollection is in-flight
    let resolveLike!: (v: any) => void;
    apiMocks.likeCollection.mockReturnValue(new Promise((r) => { resolveLike = r; }));
    const { result: detailMgr, wrapper: w2 } = withSetup(() => useFavoriteCollectionDetail({
      collections,
      activeCollectionId,
      activeCollectionTitle,
      collectionDetail,
      collectionItemNum,
      collectionMoreMenuOpen,
      favoriteAccountId: () => '999',
      fetchCollections: async () => {},
      deleteCollection: async () => {},
    }));

    detailMgr.collectionFavnum.value = 10;
    detailMgr.collectionLiked.value = false;
    const likePromise = detailMgr.toggleLikeCollection();
    activeCollectionId.value = 'col-b';
    detailMgr.collectionFavnum.value = 3;
    detailMgr.collectionLiked.value = false;
    resolveLike({ code: 200 });
    await likePromise;

    expect(detailMgr.collectionLiked.value).toBe(false);
    expect(detailMgr.collectionFavnum.value).toBe(3);
    w2.unmount();
  });

  it('Bug #21 & #22: PublishDialog 600ms 关闭定时器在重开时失效且不误关新弹窗', async () => {
    vi.useFakeTimers();
    const authStore = useAuthStore();
    authStore.isLoggedIn = true;
    authStore.user = { uid: '999', username: 'u', userAvatar: '', level: 1 } as any;
    const appStore = useAppStore();
    const settingsStore = useSettingsStore();
    settingsStore.settings.deviceFingerprint.deviceId = 'dev-1';
    appStore.openPublish();
    apiMocks.createFeed.mockResolvedValue({ code: 200, data: { id: '888' } });

    const session: PublishSessionState = { openRevision: 1, draftAccount: '999', draftTimer: setTimeout(() => {}, 1000) };
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div />' } }] });

    const { result, wrapper } = withSetup(() => usePublishSubmission({
      router,
      session,
      publishMode: ref('feed'),
      publishModeLabel: computed(() => '动态'),
      isEditMode: computed(() => false),
      isQuestion: computed(() => false),
      isVote: computed(() => false),
      isSecondHand: computed(() => false),
      canPublish: computed(() => true),
      uploadableImageCount: computed(() => 0),
      normalizedQuestionTitle: computed(() => ''),
      votePayload: computed(() => emptyVote()),
      secondHandDraft: ref(emptySecondHand()),
      articleState: ref(emptyArticle()),
      message: ref('测试发布'),
      images: ref([]),
      videoAttachment: ref(undefined),
      publishTarget: ref(null),
      productOptions: ref({}),
      extraOptions: ref({ originalType: 0, extraUrl: '', dyhId: '' }),
      includeDeviceModel: computed(() => false),
      visibleStatus: ref(1),
      largeCover: ref(false),
      submitting: ref(false),
      processingMedia: ref(false),
      uploadingImages: ref(false),
      uploadingVideo: ref(false),
      editLoading: ref(false),
      editLoadError: ref(''),
      errorMessage: ref(''),
      draftId: ref('d1'),
      messageInput: ref(null),
      closePublish: async () => { appStore.closePublish(); },
      clearVideo: () => {},
    }));

    await result.handlePublish();
    // draftTimer 已清零为 undefined，且提示 DOM 挂载
    expect(session.draftTimer).toBeUndefined();
    expect(document.querySelectorAll('.publish-success-tip').length).toBe(1);
    // 200ms 后重开弹窗并立即二次发布：旧提示节点必须被先移除，绝不滞留 document.body
    vi.advanceTimersByTime(200);
    appStore.closePublish();
    session.openRevision += 1;
    appStore.openPublish();
    // 超过原 600ms 定时器，新弹窗不被误关
    vi.advanceTimersByTime(600);
    expect(appStore.isPublishOpen).toBe(true);
    // 二次发布时替换旧 successTip，1500ms 后彻底清理为 0 个节点
    await result.handlePublish();
    expect(document.querySelectorAll('.publish-success-tip').length).toBe(1);
    vi.advanceTimersByTime(1600);
    expect(document.querySelectorAll('.publish-success-tip').length).toBe(0);
    expect(session.successTipEl).toBeUndefined();
    wrapper.unmount();
  });

  it('Bug #24, #25, #26: AppDetailPage 讨论重试清错、连续复制重计时、收藏状态失败不阻断推荐', async () => {
    vi.useFakeTimers();
    const authStore = useAuthStore();
    authStore.isLoggedIn = true;
    authStore.user = { uid: '999', username: 'u', userAvatar: '', level: 1 } as any;
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div />' } }] });

    apiMocks.getAppDetail.mockResolvedValue({ code: 200, data: { id: '42', title: '测试App' } });
    apiMocks.getApkCollectionStatus.mockRejectedValue(new Error('收藏归属接口异常'));
    const onRecommend = vi.fn();

    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async () => {}) } });

    const { result: meta, wrapper: w1 } = withSetup(() => useAppDetailMetadata({
      router,
      packageName: ref('com.demo.app'),
      loading: ref(false),
      appInfo: ref(null),
      onShouldLoadRecommendations: onRecommend,
      onFollowAccountChanged: () => {},
    }));

    await meta.fetchAppDetail();
    expect(onRecommend).toHaveBeenCalledTimes(1);

    await meta.copyPackageName();
    vi.advanceTimersByTime(1500);
    await meta.copyPackageName();
    vi.advanceTimersByTime(1000);
    // 距第二次点击仅 1s，不应被第一次的 2s 定时器提前清除
    expect(meta.isCopied.value).toBe(true);
    vi.advanceTimersByTime(1100);
    expect(meta.isCopied.value).toBe(false);
    meta.cleanupMetadataTimers();
    w1.unmount();

    // Bug #24: loadDiscussions(false) retry clears discussionsError even when result is empty
    apiMocks.getApkFeeds.mockRejectedValueOnce(new Error('网络错误')).mockResolvedValueOnce({ code: 200, data: [] });
    const { result: tabs, wrapper: w2 } = withSetup(() => useAppDetailTabs({
      packageName: ref('com.demo.app'),
      loading: ref(false),
      appInfo: ref({ id: '42' }),
      followersApkId: computed(() => '42'),
    }));

    await tabs.loadDiscussions(true);
    expect(tabs.discussionsError.value).toBe('网络错误');
    await tabs.loadDiscussions(false);
    expect(tabs.discussionsError.value).toBe('');
    expect(tabs.discussionFeeds.value).toEqual([]);
    w2.unmount();
  });

  it('Bug #27, #28, #29: ProductPage 相册空链接看图索引精确、机主0分不借用全局均分、头部并发请求防覆盖', async () => {
    const appStore = useAppStore();
    const openSpy = vi.spyOn(appStore, 'openImageViewer');
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/product/9001', component: { template: '<div />' } }] });
    await router.push('/product/9001');

    const { result: specs, wrapper: w1 } = withSetup(() => useProductSpecsAndMedia({
      router,
      productId: ref('9001'),
      productDetail: ref(null),
      requireLogin: () => true,
    }));
    specs.mediaList.value = [
      { id: 'm0', entityType: 'picture', url: '', pic: '' },
      { id: 'm1', entityType: 'picture', url: 'https://img/a.jpg', pic: 'https://img/a.jpg' },
      { id: 'm2', entityType: 'picture', url: 'https://img/b.jpg', pic: 'https://img/b.jpg' },
    ];
    specs.openMedia(1);
    expect(openSpy).toHaveBeenCalledWith(['https://img/a.jpg', 'https://img/b.jpg'], 0);
    w1.unmount();

    // Bug #28: owner mode with 0 owner_star_average_score must NOT borrow rating_average_score
    const productDetail = ref<any>({
      rating_average_score: 4.5,
      star_total_count: 100,
      owner_star_average_score: 0,
      owner_star_total_count: 1,
    });
    const { result: ratings, wrapper: w2 } = withSetup(() => useProductRatings({
      productId: ref('9001'),
      productDetail,
      allTabs: computed(() => []),
      buyChecked: ref(false),
      requireLogin: () => true,
      selectTab: () => {},
    }));
    ratings.summaryAudience.value = 'owner';
    expect(ratings.ratingSummary.value.score).toBe(0);
    w2.unmount();

    // Bug #29: concurrent fetchProductHeader ignores stale older response
    let resolveOld!: (v: any) => void;
    let resolveNew!: (v: any) => void;
    apiMocks.getProductDetail
      .mockReturnValueOnce(new Promise((r) => { resolveOld = r; }))
      .mockReturnValueOnce(new Promise((r) => { resolveNew = r; }));
    const headerDetail = ref<any>(null);
    const { result: header, wrapper: w3 } = withSetup(() => useProductHeaderActions({
      route: router.currentRoute.value,
      router,
      productId: ref('9001'),
      productDetail: headerDetail,
      activeTab: ref('feed'),
      buyChecked: ref(false),
      isFeedEmptyAndIdle: () => false,
      isExternalEmptyAndIdle: () => false,
      selectTab: () => {},
      loadActiveTab: () => {},
    }));

    const pOld = header.fetchProductHeader(true);
    const pNew = header.fetchProductHeader(true);
    resolveNew({ code: 200, data: { id: '9001', title: '新产品标题' } });
    await pNew;
    expect(headerDetail.value?.title).toBe('新产品标题');
    resolveOld({ code: 200, data: { id: '9001', title: '过期旧标题' } });
    await pOld;
    expect(headerDetail.value?.title).toBe('新产品标题');
    w3.unmount();
  });

  it('Bug #31 & #33: TopicsHubPage getTopicName 兼容字符串输入且 stopResizeLeft 清理全局光标/禁选样式', async () => {
    expect(getTopicName('#酷安数码#')).toBe('酷安数码');
    expect(getTopicName('话题20')).toBe('话题20');
    expect(getTopicName({ title: '#摄影#' })).toBe('摄影');

    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/topics', component: { template: '<div />' } }] });
    await router.push('/topics');
    const settingsStore = useSettingsStore();
    const appStore = useAppStore();

    const { result: layout, wrapper } = withSetup(() => useTopicHubLayout({
      route: router.currentRoute.value,
      settingsStore,
      appStore,
      viewMode: computed(() => 'split'),
      activeTopicTag: computed(() => '话题1'),
      readingNavigation: undefined,
      onBackToGrid: () => {},
    }));

    layout.startResizeLeft(new MouseEvent('mousedown', { clientX: 300 }));
    expect(document.body.style.cursor).toBe('col-resize');
    expect(document.body.style.userSelect).toBe('none');
    layout.stopResizeLeft();
    expect(document.body.style.cursor).toBe('');
    expect(document.body.style.userSelect).toBe('');
    wrapper.unmount();

    // Bug #32: handleOpenTopic 后立即卸载，FLIP nextTick/rAF 不会继续创建定时器和动画状态
    const topicHubStore = useTopicHubStore();
    const { result: topicData, wrapper: wData } = withSetup(() => useTopicHubData({
      route: router.currentRoute.value,
      router,
      settingsStore,
      topicHubStore,
      viewMode: computed(() => topicHubStore.viewMode),
      activeTopicTag: computed(() => topicHubStore.activeTopicTag),
      showLeftSidebarActual: computed(() => true),
      isThreeColumnMode: computed(() => true),
      isRightAsideUserClosed: ref(false),
      isCategoryPickerOpen: ref(false),
      isMobileSubtopicPickerOpen: ref(false),
    }));
    const cardEl = document.createElement('div');
    topicData.handleOpenTopic({ id: '1', title: '话题1' }, { currentTarget: cardEl } as unknown as MouseEvent);
    topicData.disposeTopicHubData();
    await nextTick();
    expect(topicData.ghostData.value?.isAnimating).toBe(false);
    wData.unmount();
  });
});
