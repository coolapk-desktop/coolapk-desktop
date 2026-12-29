import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { KeepAlive, computed, defineComponent, h, nextTick, ref } from 'vue';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: any) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: any) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const runtimeState = vi.hoisted(() => ({
  isWebBuild: false,
  renewSession: vi.fn().mockResolvedValue(undefined),
}));

const apiMocks = vi.hoisted(() => ({
  getAppDetail: vi.fn(),
  getApkCollectionStatus: vi.fn(),
  getApkQr: vi.fn(),
  favoriteApk: vi.fn(),
  unfavoriteApk: vi.fn(),
  setApkFollow: vi.fn(),
  getApkFeeds: vi.fn(),
  getApkComments: vi.fn(),
  commentApk: vi.fn(),
  getDownloadVersionList: vi.fn(),
  getApkDiscoverers: vi.fn(),
  getApkGiftList: vi.fn(),
  getApkRelatedApps: vi.fn(),
  searchAlbums: vi.fn(),
  getApkRecommendList: vi.fn(),
}));

const downloadMocks = vi.hoisted(() => ({
  enqueue: vi.fn(),
  initialize: vi.fn().mockResolvedValue(undefined),
}));

const toastMock = vi.hoisted(() => vi.fn());
const pageTabTitleMock = vi.hoisted(() => vi.fn());

vi.mock('../../../api/runtime', () => ({
  get isWebBuild() {
    return runtimeState.isWebBuild;
  },
  isDesktopWeb: false,
  isWebDemo: false,
  renewSession: runtimeState.renewSession,
}));

vi.mock('../../../api/coolapk', () => ({
  CoolapkTauriAPI: apiMocks,
}));

vi.mock('../../../stores/downloads', () => ({
  useDownloadStore: () => downloadMocks,
}));

vi.mock('../../../utils/toast', () => ({
  showToast: toastMock,
}));

vi.mock('../../../utils/haptics', () => ({
  triggerHapticFeedback: vi.fn(),
}));

vi.mock('../../../composables/usePageTabTitle', () => ({
  usePageTabTitle: pageTabTitleMock,
}));

import AppDetailPage from '../../AppDetailPage.vue';
import {
  APP_FEED_SORT_OPTIONS,
  DETAIL_TABS,
  albumAppCountOf,
  albumAuthorOf,
  albumCoverOf,
  albumDescOf,
  albumIdOf,
  albumTitleOf,
  extractUrl,
  formatAlbumCount,
  giftDesc,
  giftLogo,
  giftStockInfo,
  giftTitle,
  permissionDesc,
  permissionName,
  recommendIcon,
  recommendMeta,
  recommendName,
  versionApkIdOf,
  versionCodeOf,
  versionDate,
  versionLog,
  versionName,
  versionSize,
} from '../appDetailFormatters';
import { useAppDetailMetadata } from '../useAppDetailMetadata';
import { useAppDetailTabs } from '../useAppDetailTabs';
import { useAppStore } from '../../../stores/app';
import { useAuthStore } from '../../../stores/auth';

function captureFlag(options?: boolean | AddEventListenerOptions): boolean {
  if (typeof options === 'boolean') return options;
  return Boolean(options?.capture);
}

function createListenerTracker() {
  const active = new Map<string, { target: string; type: string; count: number }>();
  const origWinAdd = window.addEventListener.bind(window);
  const origWinRemove = window.removeEventListener.bind(window);
  const origDocAdd = document.addEventListener.bind(document);
  const origDocRemove = document.removeEventListener.bind(document);
  const ids = new WeakMap<EventListenerOrEventListenerObject, number>();
  let nextId = 1;
  const getId = (fn: EventListenerOrEventListenerObject) => {
    let id = ids.get(fn);
    if (!id) {
      id = nextId++;
      ids.set(fn, id);
    }
    return id;
  };
  const track = (
    delta: 1 | -1,
    target: string,
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions,
  ) => {
    if (!listener) return;
    const key = `${target}:${type}:${getId(listener)}:${captureFlag(options)}`;
    const existing = active.get(key);
    const count = (existing?.count || 0) + delta;
    if (count > 0) active.set(key, { target, type, count });
    else active.delete(key);
  };
  const winAdd = vi.spyOn(window, 'addEventListener').mockImplementation((t, l, o) => {
    track(1, 'window', t, l, o);
    return origWinAdd(t, l, o);
  });
  const winRem = vi.spyOn(window, 'removeEventListener').mockImplementation((t, l, o) => {
    track(-1, 'window', t, l, o);
    return origWinRemove(t, l, o);
  });
  const docAdd = vi.spyOn(document, 'addEventListener').mockImplementation((t, l, o) => {
    track(1, 'document', t, l, o);
    return origDocAdd(t, l, o);
  });
  const docRem = vi.spyOn(document, 'removeEventListener').mockImplementation((t, l, o) => {
    track(-1, 'document', t, l, o);
    return origDocRemove(t, l, o);
  });
  return {
    getLeaked: () => [...active.values()],
    restore: () => {
      winAdd.mockRestore();
      winRem.mockRestore();
      docAdd.mockRestore();
      docRem.mockRestore();
    },
  };
}

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/app/:packageName', name: 'AppDetail', component: AppDetailPage },
      { path: '/downloads', component: { template: '<div />' } },
      { path: '/user/:uid', component: { template: '<div />' } },
      { path: '/album/:albumId', component: { template: '<div />' } },
      { path: '/developer/apps/:developer', name: 'DeveloperApps', component: { template: '<div />' } },
      { path: '/gifts', component: { template: '<div />' } },
      { path: '/my-gifts', component: { template: '<div />' } },
    ],
  });
}

function runComposable<T>(factory: () => T) {
  let result!: T;
  const Host = defineComponent({
    setup() {
      result = factory();
      return () => h('div');
    },
  });
  const wrapper = mount(Host);
  return { result, wrapper };
}

beforeEach(() => {
  vi.clearAllMocks();
  runtimeState.isWebBuild = false;
  runtimeState.renewSession.mockResolvedValue(undefined);
  apiMocks.getAppDetail.mockResolvedValue({ data: { id: '42', title: '酷安测试应用', packageName: 'com.coolapk.test' } });
  apiMocks.getApkCollectionStatus.mockResolvedValue({ code: 200, data: [] });
  apiMocks.getApkQr.mockResolvedValue({ data: { qrUrl: 'https://cdn.example/qr.png' } });
  apiMocks.favoriteApk.mockResolvedValue({ code: 200 });
  apiMocks.unfavoriteApk.mockResolvedValue({ code: 200 });
  apiMocks.setApkFollow.mockResolvedValue({ code: 200 });
  apiMocks.getApkFeeds.mockResolvedValue({ data: [] });
  apiMocks.getApkComments.mockResolvedValue({ data: [] });
  apiMocks.commentApk.mockResolvedValue({ code: 200 });
  apiMocks.getDownloadVersionList.mockResolvedValue({ data: [] });
  apiMocks.getApkDiscoverers.mockResolvedValue({ data: [] });
  apiMocks.getApkGiftList.mockResolvedValue({ code: 200, data: [] });
  apiMocks.getApkRelatedApps.mockResolvedValue({ data: [] });
  apiMocks.searchAlbums.mockResolvedValue({ data: [] });
  apiMocks.getApkRecommendList.mockResolvedValue({ data: [] });
  downloadMocks.enqueue.mockReturnValue({
    task: { id: 'task-1', title: '酷安测试应用', status: 'queued' },
    reused: false,
    resumed: false,
    previousStatus: null,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('appDetailFormatters 全量边界覆盖', () => {
  it('覆盖常量定义与 extractUrl 多形态输入', () => {
    expect(DETAIL_TABS.map(t => t.key)).toEqual([
      'detail', 'versions', 'discoverers', 'discussions', 'comments', 'gifts', 'permissions', 'relatedApps', 'relatedAlbums',
    ]);
    expect(APP_FEED_SORT_OPTIONS.map(o => o.value)).toEqual(['lastupdate_desc', 'dateline_desc', 'popular']);

    expect(extractUrl(null, ['url'])).toBe('');
    expect(extractUrl(undefined, ['url'])).toBe('');
    expect(extractUrl(123, ['url'])).toBe('');
    expect(extractUrl('https://direct.example/a.png', ['url'])).toBe('https://direct.example/a.png');
    expect(extractUrl({ url: '', qrUrl: 'https://a.example/qr.png' }, ['url', 'qrUrl'])).toBe('https://a.example/qr.png');
    expect(extractUrl({ url: 42 }, ['url'])).toBe('');
  });

  it('覆盖版本、推荐、礼包、权限与专辑字段兜底格式化', () => {
    expect(versionName({ version_name: '2.1.0' })).toBe('2.1.0');
    expect(versionName({ apkversionname: '2.0.0' })).toBe('2.0.0');
    expect(versionName({})).toBe('未知版本');

    expect(versionCodeOf({ apk_version_code: 901 })).toBe('901');
    expect(versionCodeOf({ versionCode: '120' })).toBe('120');
    expect(versionCodeOf(null)).toBe('');

    expect(versionApkIdOf({ entityId: 88 })).toBe('88');
    expect(versionApkIdOf({ aid: 77, id: 88 })).toBe('77');
    expect(versionApkIdOf({})).toBe('');

    expect(versionSize({ apkSizeFormatted: '18.5MB' })).toBe('18.5MB');
    expect(versionSize({})).toBe('');

    const ts = Math.floor(new Date(2025, 2, 5, 12, 0, 0).getTime() / 1000);
    expect(versionDate({ lastupdate: ts })).toBe('2025-03-05');
    expect(versionDate({ lastupdate: Number.NaN })).toBe('');
    expect(versionDate({ version_date: '2025-01-01' })).toBe('2025-01-01');
    expect(versionDate({})).toBe('');

    expect(versionLog({ message: '修复崩溃' })).toBe('修复崩溃');
    expect(versionLog({})).toBe('');

    expect(recommendIcon({})).toContain('default_avatar.png');
    expect(recommendIcon({ apkRomIcon: 'https://cdn/rom.png' })).toBe('https://cdn/rom.png');
    expect(recommendName({ shorttitle: '短标题' })).toBe('短标题');
    expect(recommendName({})).toBe('推荐应用');
    expect(recommendMeta({ downCountFormatted: '5万次下载' })).toBe('5万次下载');
    expect(recommendMeta({})).toBe('');

    expect(giftLogo({ giftPic: 'https://cdn/g.png' })).toBe('https://cdn/g.png');
    expect(giftTitle({ giftName: '新手礼包' })).toBe('新手礼包');
    expect(giftTitle({})).toBe('酷安礼包');
    expect(giftDesc({ content: '含金币' })).toBe('含金币');
    expect(giftStockInfo({ totalCount: 100, useCount: 35 })).toEqual({ total: 100, used: 35, remaining: 65, percent: 65 });
    expect(giftStockInfo('invalid')).toBeNull();

    expect(permissionName('android.permission.CAMERA')).toBe('android.permission.CAMERA');
    expect(permissionName({ sourceString: 'android.permission.INTERNET' })).toBe('android.permission.INTERNET');
    expect(permissionName(null)).toBe('');
    expect(permissionDesc({ subTitle: '访问网络' })).toBe('访问网络');
    expect(permissionDesc('raw-string')).toBe('');

    expect(albumIdOf({ album_id: 501 })).toBe('501');
    expect(albumCoverOf({ cover: 'https://cdn/album.png' })).toBe('https://cdn/album.png');
    expect(albumTitleOf({ albumName: '效率工具' })).toBe('效率工具');
    expect(albumTitleOf({})).toBe('未命名专辑');
    expect(albumAuthorOf({ userInfo: { username: '酷友A' } })).toBe('酷友A');
    expect(albumAppCountOf({ apk_count: '24' })).toBe(24);
    expect(albumAppCountOf({ apkCount: 'bad' })).toBe(0);
    expect(albumDescOf({ intro: '精选合集' })).toBe('精选合集');

    expect(formatAlbumCount(999)).toBe('999');
    expect(formatAlbumCount(1500)).toBe('1.5k');
    expect(formatAlbumCount(23400)).toBe('2.3万');
  });
});

describe('useAppDetailMetadata 竞态、下载与派生计算', () => {
  it('详情与收藏归属二次查询遵循 detailRequest 与 followAccount 竞态守卫', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const auth = useAuthStore(pinia);
    auth.isLoggedIn = true;
    auth.user = { uid: '1001' } as any;
    const router = makeRouter();
    const packageName = ref('com.coolapk.race');
    const loading = ref(false);
    const appInfo = ref<any>(null);
    const onRecommend = vi.fn();
    const onAccountChanged = vi.fn();

    const detail1 = deferred<any>();
    const detail2 = deferred<any>();
    const coll1 = deferred<any>();
    apiMocks.getAppDetail
      .mockReturnValueOnce(detail1.promise)
      .mockReturnValueOnce(detail2.promise);
    apiMocks.getApkCollectionStatus.mockReturnValueOnce(coll1.promise);

    const { result, wrapper } = runComposable(() => useAppDetailMetadata({
      router,
      packageName,
      loading,
      appInfo,
      onShouldLoadRecommendations: onRecommend,
      onFollowAccountChanged: onAccountChanged,
    }));

    try {
      const p1 = result.fetchAppDetail();
      expect(loading.value).toBe(true);

      // 切换账号会触发 watch(followAccount) -> reset + 发起第 2 次 fetchAppDetail
      auth.user = { uid: '2002' } as any;
      await nextTick();
      expect(onAccountChanged).toHaveBeenCalledTimes(1);
      expect(apiMocks.getAppDetail).toHaveBeenCalledTimes(2);

      // 旧账号的第 1 次详情响应后到达：必须被忽略且不能提前把 loading 置 false
      detail1.resolve({ data: { id: '1', title: '旧账号数据', userAction: { follow: 1 } } });
      await p1;
      expect(appInfo.value).toBeNull();
      expect(result.isFollowed.value).toBe(false);
      expect(loading.value).toBe(true);

      // 新账号第 2 次响应先到详情，等待收藏单状态期间再次切号
      detail2.resolve({ data: { id: '2', title: '新账号数据', userAction: { follow: 1 } } });
      await flushPromises();
      expect(appInfo.value?.title).toBe('新账号数据');
      expect(result.isFollowed.value).toBe(true);
      expect(apiMocks.getApkCollectionStatus).toHaveBeenCalledWith('2');

      // 收藏单状态尚未返回前登出：后续收藏状态返回不得污染 isFavorited 也不得触发推荐
      apiMocks.getAppDetail.mockResolvedValueOnce({ data: { id: '2', title: '访客数据', userAction: { follow: 0 } } });
      auth.isLoggedIn = false;
      auth.user = null;
      await nextTick();

      coll1.resolve({ code: 200, data: [{ id: '9', is_be_collected: '1' }] });
      await flushPromises();
      expect(result.isFavorited.value).toBe(false);
      expect(result.isFollowed.value).toBe(false);
      expect(appInfo.value?.title).toBe('访客数据');
      expect(onRecommend).toHaveBeenCalledTimes(1);
      expect(loading.value).toBe(false);
    } finally {
      wrapper.unmount();
    }
  });

  it('toggleFollow 在请求在途切号时不写回旧账号结果，且校验 apkId 与登录态', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const auth = useAuthStore(pinia);
    auth.isLoggedIn = true;
    auth.user = { uid: '1001' } as any;
    const router = makeRouter();
    const packageName = ref('com.coolapk.follow');
    const loading = ref(false);
    const appInfo = ref<any>({ id: '99', title: '应用' });
    const req = deferred<any>();
    apiMocks.setApkFollow.mockReturnValueOnce(req.promise);

    const { result, wrapper } = runComposable(() => useAppDetailMetadata({
      router,
      packageName,
      loading,
      appInfo,
      onShouldLoadRecommendations: vi.fn(),
      onFollowAccountChanged: vi.fn(),
    }));

    try {
      const pending = result.toggleFollow();
      expect(result.followLoading.value).toBe(true);

      // 切号后原请求完成：不能把新账号标记为已关注，也不弹旧账号 Toast
      auth.user = { uid: '2002' } as any;
      await nextTick();
      req.resolve({ code: 200 });
      await pending;
      expect(result.isFollowed.value).toBe(false);
      expect(toastMock).not.toHaveBeenCalled();

      // 缺少 id 时提示错误
      appInfo.value = { title: '无 ID 应用' };
      await result.toggleFollow();
      expect(toastMock).toHaveBeenCalledWith('未获取到应用 ID，请刷新后重试', 'error');
    } finally {
      wrapper.unmount();
    }
  });

  it('Web 构建下载先调用 renewSession 再触发直连下载链接；历史版本下载透传版本字段', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const router = makeRouter();
    const packageName = ref('com.coolapk.webdl');
    const loading = ref(false);
    const appInfo = ref<any>({
      id: '77',
      title: 'Web测试应用',
      apkversionname: '3.2.1',
      apkversioncode: '321',
      logo: 'https://cdn/logo.png',
      score: '9.2',
      votenum: '128',
      screenList: 'https://cdn/s1.png,https://cdn/s2.png',
      permissions: 'CAMERA, LOCATION',
      userAction: { rating: 4 },
    });

    const { result, wrapper } = runComposable(() => useAppDetailMetadata({
      router,
      packageName,
      loading,
      appInfo,
      onShouldLoadRecommendations: vi.fn(),
      onFollowAccountChanged: vi.fn(),
    }));

    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const createdLinks: HTMLAnchorElement[] = [];
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string, options?: ElementCreationOptions) => {
      const el = origCreate(tagName, options);
      if (tagName.toLowerCase() === 'a') createdLinks.push(el as HTMLAnchorElement);
      return el;
    }) as typeof document.createElement);

    try {
      // 验证 10 分制归一化到 5 星（9.2 -> 4.6 -> 4 full + 1 half）与字符串权限/截图解析
      expect(result.starList.value).toEqual(['full', 'full', 'full', 'full', 'half']);
      expect(result.screenshots.value).toEqual(['https://cdn/s1.png', 'https://cdn/s2.png']);
      expect(result.permissionEntries.value).toEqual(['CAMERA', 'LOCATION']);
      expect(result.myRating.value).toBe(4);
      expect(result.followersApkId.value).toBe('77');

      runtimeState.isWebBuild = true;
      await result.handleDownload();
      expect(runtimeState.renewSession).toHaveBeenCalledTimes(1);
      expect(downloadMocks.enqueue).not.toHaveBeenCalled();
      expect(anchorClickSpy).toHaveBeenCalledTimes(1);
      expect(createdLinks[0]?.href).toContain('/api/download/apk?');
      expect(createdLinks[0]?.href).toContain('packageName=com.coolapk.webdl');
      expect(createdLinks[0]?.href).toContain('apkId=77');
      expect(createdLinks[0]?.href).toContain('versionCode=321');
      expect(createdLinks[0]?.isConnected).toBe(false);

      // 历史版本下载始终走该版本自己的 versionCode/apkId
      result.handleVersionDownload({ versionName: '2.0.0', version_code: '200', aid: '55', size: '12345' });
      expect(downloadMocks.enqueue).toHaveBeenCalledWith({
        title: 'Web测试应用',
        packageName: 'com.coolapk.webdl',
        versionName: '2.0.0',
        versionCode: '200',
        apkId: '55',
        logoUrl: 'https://cdn/logo.png',
        total: 12345,
      });

      // 打开看图器与评分更新
      const appStore = useAppStore(pinia);
      const openViewerSpy = vi.spyOn(appStore, 'openImageViewer');
      result.openViewer(1);
      expect(openViewerSpy).toHaveBeenCalledWith(['https://cdn/s1.png', 'https://cdn/s2.png'], 1);

      result.applyAppRating(5, { score: '9.5', votenum: '129' });
      expect(result.myRating.value).toBe(5);
      expect(result.ratingScore.value).toBe('9.5');
      expect(result.ratingCount.value).toBe(129);
    } finally {
      wrapper.unmount();
    }
  });
});

describe('useAppDetailTabs 版本对比、礼包游标分页与评论发送', () => {
  it('版本对比差异计算准确，且 versionsList 变更时自动关闭对比弹窗', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const packageName = ref('com.coolapk.ver');
    const loading = ref(false);
    const appInfo = ref<any>({ id: '42' });
    const followersApkId = computed(() => '42');

    const { result, wrapper } = runComposable(() => useAppDetailTabs({
      packageName,
      loading,
      appInfo,
      followersApkId,
    }));

    try {
      result.versionsList.value = [
        { versionName: '2.0', versioncode: '200', versionDate: '2025-02-01', versionSize: '20MB' },
        { versionName: '1.9', versioncode: '190', versionDate: '2025-02-01', versionSize: '18MB' },
      ];
      await nextTick();
      result.openVersionCompare();
      expect(result.versionCompareOpen.value).toBe(true);
      expect(result.comparisonSelection.value).toEqual([0, 1]);
      expect(result.versionCompareDiffs.value).toEqual({ code: true, date: false, size: true });

      // 变更版本列表自动关闭弹窗
      result.versionsList.value = [{ versionName: '2.1', versioncode: '210' }];
      await nextTick();
      expect(result.versionCompareOpen.value).toBe(false);
    } finally {
      wrapper.unmount();
    }
  });

  it('礼包分页使用数字 apkId 与首尾游标去重，切号重置并忽略过期响应', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const packageName = ref('com.coolapk.game');
    const loading = ref(false);
    const appInfo = ref<any>({ id: '888' });
    const followersApkId = computed(() => String(appInfo.value?.id || ''));

    apiMocks.getApkGiftList
      .mockResolvedValueOnce({
        code: 200,
        data: [
          { id: '101', title: '礼包1', totalCount: 10, useCount: 3 },
          { id: '102', title: '礼包2', totalCount: 5, useCount: 5 },
        ],
      })
      .mockResolvedValueOnce({
        code: 200,
        data: [
          { id: '102', title: '礼包2-重复' },
          { id: '103', title: '礼包3' },
        ],
      })
      .mockResolvedValueOnce({
        code: 200,
        data: [{ id: '103', title: '礼包3-无进展' }],
      });

    const { result, wrapper } = runComposable(() => useAppDetailTabs({
      packageName,
      loading,
      appInfo,
      followersApkId,
    }));

    try {
      result.selectDetailTab('gifts');
      await flushPromises();
      expect(apiMocks.getApkGiftList).toHaveBeenNthCalledWith(1, '888', 1, '', '');
      expect(result.giftsList.value.map(g => g.id)).toEqual(['101', '102']);
      expect(result.giftsPage.value).toBe(2);

      // 第 2 页携带 firstItem='101', lastItem='102' 并去重 '102'
      await result.loadGifts(false);
      expect(apiMocks.getApkGiftList).toHaveBeenNthCalledWith(2, '888', 2, '101', '102');
      expect(result.giftsList.value.map(g => g.id)).toEqual(['101', '102', '103']);
      expect(result.giftsNoMore.value).toBe(false);

      // 领取礼包更新库存与领取态
      result.handleAppGiftClaimed(result.giftsList.value[0]);
      expect(result.giftsList.value[0].isGet).toBe(1);
      expect(result.giftsList.value[0].useCount).toBe('4');

      // 第 3 页全部重复且 lastItem 未前进 -> 标记 noMore
      await result.loadGifts(false);
      expect(result.giftsNoMore.value).toBe(true);

      // 切号重置：旧在途请求被 giftsRequest 拦截，且在 gifts tab 下自动重新加载第 1 页
      const stale = deferred<any>();
      const fresh = deferred<any>();
      apiMocks.getApkGiftList.mockReturnValueOnce(stale.promise).mockReturnValueOnce(fresh.promise);
      const pStale = result.loadGifts(true);
      result.resetGiftsForAccountSwitch();
      stale.resolve({ code: 200, data: [{ id: '999', title: '旧账号礼包' }] });
      await pStale;
      expect(result.giftsList.value).toEqual([]);

      fresh.resolve({ code: 200, data: [{ id: '201', title: '新账号礼包' }] });
      await flushPromises();
      expect(result.giftsList.value.map(g => g.id)).toEqual(['201']);

      // followersApkId 变化在 gifts tab 时自动重新拉取
      apiMocks.getApkGiftList.mockResolvedValueOnce({ code: 200, data: [{ id: '301', title: '切换ID礼包' }] });
      appInfo.value = { id: '999' };
      await flushPromises();
      expect(apiMocks.getApkGiftList).toHaveBeenLastCalledWith('999', 1, '', '');
      expect(result.giftsList.value.map(g => g.id)).toEqual(['301']);
    } finally {
      wrapper.unmount();
    }
  });

  it('应用评论发表使用数字 appId 而非包名，并刷新评论列表', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const auth = useAuthStore(pinia);
    auth.isLoggedIn = true;
    const packageName = ref('com.coolapk.comment');
    const loading = ref(false);
    const appInfo = ref<any>({ id: '777', title: '应用' });
    const followersApkId = computed(() => '777');
    apiMocks.getApkComments.mockResolvedValue({ data: [{ id: 'c1', message: '新评论' }] });

    const { result, wrapper } = runComposable(() => useAppDetailTabs({
      packageName,
      loading,
      appInfo,
      followersApkId,
    }));

    try {
      await result.sendAppComment('  很好用  ');
      expect(apiMocks.commentApk).toHaveBeenCalledWith('777', '很好用');
      expect(apiMocks.getApkComments).toHaveBeenCalledWith('com.coolapk.comment', 'dateline_desc', 1);
      expect(toastMock).toHaveBeenCalledWith('应用评论发表成功');
    } finally {
      wrapper.unmount();
    }
  });
});

describe('AppDetailPage KeepAlive 失活弹层关闭与挂载卸载零泄漏', () => {
  it('KeepAlive onDeactivated 关闭全部 6 个弹层并绑定页面标题与初始 tab', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const router = makeRouter();
    await router.push('/app/com.coolapk.keepalive?tab=comments');
    await router.isReady();

    apiMocks.getAppDetail.mockResolvedValue({ data: { id: '42', title: '保活应用', packageName: 'com.coolapk.keepalive' } });
    apiMocks.getApkComments.mockResolvedValue({ data: [{ id: 'c1', message: 'hello' }] });

    const showPage = ref(true);
    const Host = defineComponent({
      setup() {
        return () => h(KeepAlive, null, {
          default: () => (showPage.value ? h(AppDetailPage) : null),
        });
      },
    });

    const wrapper = mount(Host, {
      global: {
        plugins: [pinia, router],
        stubs: {
          AppButton: true, AppImage: true,
          AppDialog: { props: ['isOpen', 'title'], template: '<div v-if="isOpen" class="dialog-stub" :data-title="title" />' },
          NodeFollowersDialog: { template: '<div class="followers-dialog-stub" />' },
          AddAppToAlbumDialog: { template: '<div class="album-dialog-stub" />' },
          AppRatingUsersDialog: { template: '<div class="rating-dialog-stub" />' },
          GiftClaimButton: true,
          PrivateShareDialog: { template: '<div class="share-dialog-stub" />' },
          FeedCard: true, FeedCommentSection: true,
          LoadingState: true, EmptyState: true, ErrorState: true,
        },
      },
    });

    try {
      await flushPromises();
      expect(pageTabTitleMock).toHaveBeenCalledTimes(1);
      const pageVm = wrapper.findComponent(AppDetailPage).vm as any;
      expect(pageVm.activeDetailTab).toBe('comments');

      // 模拟全部 6 个弹层处于打开态
      pageVm.versionsList = [{ versionName: '2.0' }, { versionName: '1.0' }];
      await nextTick();
      pageVm.followersOpen = true;
      pageVm.ratingUsersOpen = true;
      pageVm.albumPickerOpen = true;
      pageVm.privateShareOpen = true;
      pageVm.versionCompareOpen = true;
      pageVm.qrImageUrl = 'https://cdn/qr.png';
      await nextTick();
      expect(wrapper.find('.followers-dialog-stub').exists()).toBe(true);
      expect(wrapper.find('.rating-dialog-stub').exists()).toBe(true);
      expect(wrapper.find('.album-dialog-stub').exists()).toBe(true);
      expect(wrapper.find('.share-dialog-stub').exists()).toBe(true);

      // 触发 KeepAlive onDeactivated
      showPage.value = false;
      await nextTick();

      expect(pageVm.followersOpen).toBe(false);
      expect(pageVm.ratingUsersOpen).toBe(false);
      expect(pageVm.albumPickerOpen).toBe(false);
      expect(pageVm.privateShareOpen).toBe(false);
      expect(pageVm.versionCompareOpen).toBe(false);
      expect(pageVm.qrImageUrl).toBe('');

      // 重新激活后确认弹层不会死灰复燃
      showPage.value = true;
      await nextTick();
      expect(wrapper.find('.followers-dialog-stub').exists()).toBe(false);
      expect(wrapper.find('.rating-dialog-stub').exists()).toBe(false);
      expect(wrapper.find('.album-dialog-stub').exists()).toBe(false);
      expect(wrapper.find('.share-dialog-stub').exists()).toBe(false);
    } finally {
      wrapper.unmount();
    }
  });

  it('AppDetailPage 反复挂载与卸载零全局事件监听泄漏', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const router = makeRouter();
    await router.push('/app/com.coolapk.leak');
    await router.isReady();

    const tracker = createListenerTracker();
    try {
      for (let i = 0; i < 4; i++) {
        const wrapper = mount(AppDetailPage, {
          global: {
            plugins: [pinia, router],
            stubs: {
              AppButton: true, AppImage: true, AppDialog: true,
              NodeFollowersDialog: true, AddAppToAlbumDialog: true,
              AppRatingUsersDialog: true, GiftClaimButton: true, PrivateShareDialog: true,
              FeedCard: true, FeedCommentSection: true,
              LoadingState: true, EmptyState: true, ErrorState: true,
            },
          },
        });
        await flushPromises();
        wrapper.unmount();
      }
      expect(tracker.getLeaked()).toEqual([]);
    } finally {
      tracker.restore();
    }
  });
});
