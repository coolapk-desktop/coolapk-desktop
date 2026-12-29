import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { defineComponent, h, KeepAlive, nextTick, reactive, ref } from 'vue';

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

const mocks = vi.hoisted(() => ({
  route: null as any,
  router: { push: vi.fn(), replace: vi.fn() },
  getCollectionList: vi.fn(),
  getCollectionDetail: vi.fn(),
  getCollectionItemList: vi.fn(),
  createCollection: vi.fn(),
  updateCollection: vi.fn(),
  deleteCollection: vi.fn(),
  uploadImage: vi.fn(),
  followCollection: vi.fn(),
  unfollowCollection: vi.fn(),
  likeCollection: vi.fn(),
  unlikeCollection: vi.fn(),
  clearCollectionInvalidItems: vi.fn(),
  removeCollectionItem: vi.fn(),
  setCollectionItemTop: vi.fn(),
  getFeedCollectionOptions: vi.fn(),
  updateCollectionItem: vi.fn(),
  showToast: vi.fn(),
  requestConfirmation: vi.fn(),
  triggerHapticFeedback: vi.fn(),
  loadAllFavoriteCollections: vi.fn(),
  searchFavoriteContentIndex: vi.fn(),
  removeFavoriteContentIndexEntry: vi.fn(),
  syncFavoriteContentIndex: vi.fn(),
  syncFavoriteContentIndexIfNeeded: vi.fn(),
}));

vi.mock('vue-router', async () => {
  const { reactive: vueReactive } = await import('vue');
  mocks.route = vueReactive({ path: '/favorites', query: {} as Record<string, any> });
  return {
    useRoute: () => mocks.route,
    useRouter: () => mocks.router,
  };
});

vi.mock('../../../router', () => ({ router: mocks.router }));
vi.mock('../../../utils/toast', () => ({ showToast: mocks.showToast }));
vi.mock('../../../utils/confirm', () => ({ requestConfirmation: mocks.requestConfirmation }));
vi.mock('../../../utils/haptics', () => ({ triggerHapticFeedback: mocks.triggerHapticFeedback }));

vi.mock('../../../utils/favoriteFeeds', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/favoriteFeeds')>();
  return {
    ...actual,
    loadAllFavoriteCollections: mocks.loadAllFavoriteCollections,
  };
});

vi.mock('../../../utils/favoriteContentIndex', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/favoriteContentIndex')>();
  return {
    ...actual,
    searchFavoriteContentIndex: mocks.searchFavoriteContentIndex,
    removeFavoriteContentIndexEntry: mocks.removeFavoriteContentIndexEntry,
    syncFavoriteContentIndex: mocks.syncFavoriteContentIndex,
    syncFavoriteContentIndexIfNeeded: mocks.syncFavoriteContentIndexIfNeeded,
  };
});

vi.mock('../../../api/coolapk', () => ({
  CoolapkTauriAPI: {
    getCollectionList: mocks.getCollectionList,
    getCollectionDetail: mocks.getCollectionDetail,
    getCollectionItemList: mocks.getCollectionItemList,
    createCollection: mocks.createCollection,
    updateCollection: mocks.updateCollection,
    deleteCollection: mocks.deleteCollection,
    uploadImage: mocks.uploadImage,
    followCollection: mocks.followCollection,
    unfollowCollection: mocks.unfollowCollection,
    likeCollection: mocks.likeCollection,
    unlikeCollection: mocks.unlikeCollection,
    clearCollectionInvalidItems: mocks.clearCollectionInvalidItems,
    removeCollectionItem: mocks.removeCollectionItem,
    setCollectionItemTop: mocks.setCollectionItemTop,
    getFeedCollectionOptions: mocks.getFeedCollectionOptions,
    updateCollectionItem: mocks.updateCollectionItem,
  },
}));

import FavoritesPage from '../../FavoritesPage.vue';
import {
  COLLECTION_GRADIENTS,
  COLLECTION_SORT_DIRECTIONS,
  COLLECTION_SORT_MODES,
  COLLECTION_VIEW_MODES,
  canManageCollectionForUser,
  collectionCover,
  collectionId,
  collectionItemId,
  collectionItemInfo,
  collectionOwnerUid,
  feedMatchesItemKey,
  firstValue,
  getCollectionFavoriteCount,
  getCollectionFollowerCount,
  getCollectionGradient,
  getCollectionItemCount,
  hasCollectionFavorites,
  hasCollectionFollowers,
  isCollectionItemTop,
  isDefaultCollection,
  isOwnerCollectionForUser,
  responseData,
  toBool,
} from '../favoriteCollectionHelpers';
import { useFavoriteCollections } from '../useFavoriteCollections';
import { useFavoriteCollectionDetail } from '../useFavoriteCollectionDetail';
import { useAuthStore } from '../../../stores/auth';
import { useSettingsStore } from '../../../stores/settings';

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

function setupAuth(uid = '10001', username = '测试用户') {
  const pinia = createPinia();
  setActivePinia(pinia);
  const authStore = useAuthStore(pinia);
  authStore.isLoggedIn = Boolean(uid);
  authStore.user = uid ? ({ uid, username } as any) : null;
  const settingsStore = useSettingsStore(pinia);
  return { pinia, authStore, settingsStore };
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

describe('favoriteCollectionHelpers 纯函数边界', () => {
  it('覆盖常量定义、字段回退与布尔转换', () => {
    expect(COLLECTION_VIEW_MODES.map(m => m.key)).toEqual(['large', 'single', 'double', 'no-image']);
    expect(COLLECTION_SORT_MODES.map(m => m.key)).toEqual(['default', 'name', 'item-count', 'favorite-count', 'follower-count']);
    expect(COLLECTION_SORT_DIRECTIONS.map(d => d.key)).toEqual(['asc', 'desc']);
    expect(COLLECTION_GRADIENTS.length).toBe(7);

    expect(firstValue({ a: null, b: undefined, c: 0, d: 1 }, ['a', 'b', 'c', 'd'])).toBe(0);
    expect(firstValue(null, ['a'])).toBeUndefined();

    expect(toBool(true)).toBe(true);
    expect(toBool(1)).toBe(true);
    expect(toBool('1')).toBe(true);
    expect(toBool('true')).toBe(true);
    expect(toBool(0)).toBe(false);
    expect(toBool('0')).toBe(false);
    expect(toBool(false)).toBe(false);
    expect(toBool(undefined)).toBe(false);
  });

  it('覆盖收藏单标识、封面、计数与默认/权限判断', () => {
    expect(collectionId({ id: ' 12 ' })).toBe('12');
    expect(collectionId({ collectionId: 34 })).toBe('34');
    expect(collectionId({ entityId: '56' })).toBe('56');
    expect(collectionId({})).toBe('');

    expect(collectionCover({ cover_pic: ' https://img/a.jpg ' })).toBe('https://img/a.jpg');
    expect(collectionCover({ logo: 'https://img/b.jpg' })).toBe('https://img/b.jpg');
    expect(collectionCover({})).toBe('');

    expect(getCollectionItemCount({ feed_num: '8' })).toBe(8);
    expect(getCollectionItemCount({})).toBe(0);

    expect(hasCollectionFollowers({ follow_num: 0 })).toBe(true);
    expect(hasCollectionFollowers({})).toBe(false);
    expect(getCollectionFollowerCount({ followNum: '12' })).toBe(12);

    expect(hasCollectionFavorites({ favnum: 0 })).toBe(false);
    expect(hasCollectionFavorites({ like_num: '3' })).toBe(true);
    expect(getCollectionFavoriteCount({ likeNum: 7 })).toBe(7);

    expect(isDefaultCollection({ is_default: 1 })).toBe(true);
    expect(isDefaultCollection({ title: '默认收藏单' })).toBe(true);
    expect(isDefaultCollection({ name: '默认收藏(系统)' })).toBe(true);
    expect(isDefaultCollection({ title: 'Default Favorites' })).toBe(true);
    expect(isDefaultCollection({ title: '技术文章' })).toBe(false);

    expect(collectionOwnerUid({ userInfo: { uid: 99 } })).toBe('99');
    expect(isOwnerCollectionForUser({ id: '1', uid: '100' }, '100')).toBe(true);
    expect(isOwnerCollectionForUser({ id: '1', uid: '200' }, '100')).toBe(false);
    expect(isOwnerCollectionForUser({ id: '1' }, '100')).toBe(true);
    expect(isOwnerCollectionForUser({ uid: '100' }, '100')).toBe(false);

    expect(canManageCollectionForUser({ id: '1', uid: '100', title: '默认收藏' }, '100')).toBe(false);
    expect(canManageCollectionForUser({ id: '1', uid: '100', title: '自定义单' }, '100')).toBe(true);
    expect(canManageCollectionForUser({ id: '1', uid: '200', title: '他人单' }, '100')).toBe(false);
  });

  it('覆盖渐变哈希、条目键匹配、置顶解析与响应拆包', () => {
    expect(getCollectionGradient('')).toBe(COLLECTION_GRADIENTS[0]);
    const g1 = getCollectionGradient('酷安数码');
    expect(COLLECTION_GRADIENTS).toContain(g1);
    expect(getCollectionGradient('酷安数码')).toBe(g1);

    expect(feedMatchesItemKey({ entity_id: 9001 }, '9001')).toBe(true);
    expect(feedMatchesItemKey({ collection_item_id: 'ci-9' }, 'ci-9')).toBe(true);
    expect(feedMatchesItemKey({ id: '1' }, '')).toBe(false);
    expect(feedMatchesItemKey({ id: '1' }, '2')).toBe(false);

    expect(collectionItemInfo({ collection_item_info: { id: '77', isTop: true } })).toEqual({ id: '77', isTop: true });
    expect(collectionItemId({ collectionItem: { item_id: '88' } })).toBe('88');
    expect(collectionItemId({ collection_item_id: ' 99 ' })).toBe('99');
    expect(isCollectionItemTop({ collectionItem: { is_top: 1 } })).toBe(true);
    expect(isCollectionItemTop({ collection_item_info: { isTop: 'true' } })).toBe(true);
    expect(isCollectionItemTop({ collectionItem: { is_top: 0 } })).toBe(false);

    expect(responseData({ data: { data: { id: '1' } } })).toEqual({ id: '1' });
    expect(responseData({ data: { id: '2' } })).toEqual({ id: '2' });
    expect(responseData('raw')).toBe('raw');
  });
});

describe('useFavoriteCollections 列表、排序、CRUD、分享与导出', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.route.path = '/favorites';
    mocks.route.query = {};
    mocks.loadAllFavoriteCollections.mockResolvedValue({ collections: [], complete: true });
    mocks.syncFavoriteContentIndex.mockResolvedValue(null);
    mocks.syncFavoriteContentIndexIfNeeded.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('支持视图切换、关键词过滤、4 种排序模式与升降序切换', () => {
    const { settingsStore } = setupAuth();
    const collections = ref([
      { id: '1', title: 'B收藏', description: '硬件测评', itemNum: 5, favnum: 20, follownum: 2 },
      { id: '2', title: 'A收藏', description: '开发工具', itemNum: 15, favnum: 5, follownum: 9 },
      { id: '3', title: 'C收藏', description: '摄影技巧', itemNum: 10, favnum: 12, follownum: 4 },
    ]);
    const { result, wrapper } = runComposable(() =>
      useFavoriteCollections({
        route: mocks.route,
        router: mocks.router as any,
        collections,
        activeCollectionId: ref(''),
        activeCollectionTitle: ref(''),
        collectionDetail: ref({}),
        collectionItemNum: ref(0),
        collectionMoreMenuOpen: ref(false),
        fetchCollectionDetail: vi.fn(async () => undefined),
        resetCollectionState: vi.fn(),
      }),
    );

    try {
      result.setCollectionViewMode('double');
      expect(settingsStore.settings.favoriteCollectionViewMode).toBe('double');

      result.toggleCollectionSortMenu('mode');
      expect(result.collectionSortMenuOpen.value).toBe('mode');
      result.selectCollectionSortMode('item-count');
      expect(result.collectionSortMenuOpen.value).toBeNull();
      expect(result.currentCollectionSortLabel.value).toBe('按内容数');

      result.selectCollectionSortDirection('desc');
      expect(result.currentCollectionSortDirectionLabel.value).toBe('降序');
      expect(result.filteredCollections.value.map(c => c.id)).toEqual(['2', '3', '1']);

      result.selectCollectionSortMode('favorite-count');
      result.selectCollectionSortDirection('asc');
      expect(result.filteredCollections.value.map(c => c.id)).toEqual(['2', '3', '1']);

      result.selectCollectionSortMode('follower-count');
      result.selectCollectionSortDirection('desc');
      expect(result.filteredCollections.value.map(c => c.id)).toEqual(['2', '3', '1']);

      result.selectCollectionSortMode('name');
      result.selectCollectionSortDirection('asc');
      expect(result.filteredCollections.value.map(c => c.id)).toEqual(['2', '1', '3']);

      result.collectionFilterKeyword.value = '工具';
      expect(result.filteredCollections.value.map(c => c.id)).toEqual(['2']);
    } finally {
      wrapper.unmount();
    }
  });

  it('覆盖封面上传校验、收藏单新建/编辑/删除及竞态保护', async () => {
    const { authStore } = setupAuth('10001');
    const collections = ref([
      { id: 'c1', title: '原名称', description: '原描述', cover: '', isOpen: 1, uid: '10001' },
      { id: 'c_def', title: '默认收藏', isDefault: 1, uid: '10001' },
    ]);
    const activeCollectionId = ref('c1');
    const activeCollectionTitle = ref('原名称');
    const collectionDetail = ref<any>({ id: 'c1', title: '原名称', uid: '10001', isOpen: 1 });
    const fetchCollectionDetail = vi.fn(async () => undefined);
    const resetCollectionState = vi.fn();

    const { result, wrapper } = runComposable(() =>
      useFavoriteCollections({
        route: mocks.route,
        router: mocks.router as any,
        collections,
        activeCollectionId,
        activeCollectionTitle,
        collectionDetail,
        collectionItemNum: ref(3),
        collectionMoreMenuOpen: ref(false),
        fetchCollectionDetail,
        resetCollectionState,
      }),
    );

    try {
      // 1. 封面上传格式与大小校验
      const badFile = new File(['hello'], 'bad.txt', { type: 'text/plain' });
      await result.uploadCollectionCover({ target: { files: [badFile] } } as any);
      expect(result.collectionActionError.value).toBe('请选择图片文件');

      const hugeFile = { type: 'image/png', size: 11 * 1024 * 1024, name: 'huge.png' };
      await result.uploadCollectionCover({ target: { files: [hugeFile] } } as any);
      expect(result.collectionActionError.value).toBe('封面不能超过 10MB');

      const goodFile = {
        type: 'image/png',
        size: 128,
        name: 'ok.png',
        arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
      };
      mocks.uploadImage.mockResolvedValueOnce({ data: { url: 'https://img.coolapk.com/cover.png' } });
      await result.uploadCollectionCover({ target: { files: [goodFile] } } as any);
      expect(result.collectionForm.value.cover).toBe('https://img.coolapk.com/cover.png');
      expect(mocks.showToast).toHaveBeenCalledWith('封面上传成功', 'success');

      // 2. 编辑保存空标题拦截 + 正常更新回写详情与列表
      result.openCollectionEditor(collections.value[0]);
      result.collectionForm.value.title = '   ';
      await result.saveCollection();
      expect(result.collectionActionError.value).toBe('收藏单标题不能为空');

      result.collectionForm.value.title = '新名称';
      result.collectionForm.value.description = '新描述';
      result.collectionForm.value.cover = 'https://img.coolapk.com/cover.png';
      mocks.updateCollection.mockResolvedValueOnce({ data: { id: 'c1' } });
      mocks.loadAllFavoriteCollections.mockResolvedValueOnce({
        collections: [{ id: 'c1', title: '新名称', description: '新描述', uid: '10001', isOpen: 1 }],
        complete: true,
      });
      await result.saveCollection();
      expect(mocks.updateCollection).toHaveBeenCalledWith('c1', '新名称', '新描述', 'https://img.coolapk.com/cover.png', 1);
      expect(activeCollectionTitle.value).toBe('新名称');
      expect(fetchCollectionDetail).toHaveBeenCalledTimes(1);
      expect(mocks.showToast).toHaveBeenCalledWith('收藏单已更新', 'success');

      // 3. 默认收藏单不可删除；可管理收藏单删除时同步索引、复位状态并跳回列表
      await result.deleteCollection(collections.value[1]);
      expect(mocks.requestConfirmation).not.toHaveBeenCalled();

      mocks.route.query = { collectionId: 'c1', collectionTitle: '新名称' };
      mocks.requestConfirmation.mockResolvedValueOnce(true);
      mocks.deleteCollection.mockResolvedValueOnce({ code: 200 });
      await result.deleteCollection(collections.value[0]);
      expect(mocks.deleteCollection).toHaveBeenCalledWith('c1');
      expect(mocks.syncFavoriteContentIndex).toHaveBeenCalledWith('10001');
      expect(resetCollectionState).toHaveBeenCalledTimes(1);
      expect(mocks.router.push).toHaveBeenCalledWith({ path: '/favorites', query: {} });

      // 4. fetchCollections 并发竞态守卫（先发后至不覆盖新结果）
      const req1 = deferred<{ collections: any[]; complete: boolean }>();
      const req2 = deferred<{ collections: any[]; complete: boolean }>();
      mocks.loadAllFavoriteCollections.mockImplementationOnce(() => req1.promise).mockImplementationOnce(() => req2.promise);
      const p1 = result.fetchCollections();
      const p2 = result.fetchCollections();
      req2.resolve({ collections: [{ id: 'latest', title: '最新列表' }], complete: true });
      await p2;
      req1.resolve({ collections: [{ id: 'stale', title: '过期列表' }], complete: true });
      await p1;
      expect(collections.value.map(c => c.id)).toEqual(['latest']);

      // 5. 切号时自动关闭全部收藏搜索弹窗
      result.favoriteSearchOpen.value = true;
      authStore.user = { uid: '20002', username: '账号二' } as any;
      await nextTick();
      expect(result.favoriteSearchOpen.value).toBe(false);
    } finally {
      wrapper.unmount();
    }
  });

  it('覆盖私密收藏单拒绝分享、公开分享降级剪贴板与导出数据源隔离', async () => {
    setupAuth('10001', '酷友甲');
    const collections = ref([{ id: 'c1', title: '单1' }, { id: 'c2', title: '单2' }]);
    const activeCollectionId = ref('c1');
    const activeCollectionTitle = ref('单1');
    const collectionDetail = ref<any>({ id: 'c1', title: '单1', isOpen: 0 });
    const collectionMoreMenuOpen = ref(true);

    const { result, wrapper } = runComposable(() =>
      useFavoriteCollections({
        route: mocks.route,
        router: mocks.router as any,
        collections,
        activeCollectionId,
        activeCollectionTitle,
        collectionDetail,
        collectionItemNum: ref(9),
        collectionMoreMenuOpen,
        fetchCollectionDetail: vi.fn(async () => undefined),
        resetCollectionState: vi.fn(),
      }),
    );

    try {
      await result.handleShareCollection();
      expect(collectionMoreMenuOpen.value).toBe(false);
      expect(mocks.showToast).toHaveBeenCalledWith('该收藏单为私密收藏单，无法分享', 'warning');

      collectionDetail.value = { id: 'c1', title: '公开单', isOpen: 1, url: '/collection/c1' };
      const writeText = vi.fn().mockResolvedValue(undefined);
      vi.stubGlobal('navigator', { clipboard: { writeText } });
      await result.handleShareCollection();
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining('https://www.coolapk.com/collection/c1'));
      expect(mocks.showToast).toHaveBeenCalledWith('收藏单分享链接已复制到剪贴板', 'success');

      result.openFavoriteExport();
      expect(result.favoriteExportOpen.value).toBe(true);
      expect(result.favoriteExportSourceCollections.value).toHaveLength(2);

      collectionMoreMenuOpen.value = true;
      result.handleMenuExportCollection();
      expect(collectionMoreMenuOpen.value).toBe(false);
      expect(result.favoriteExportSourceCollections.value).toEqual([{ id: 'c1', title: '公开单', itemNum: 9 }]);
    } finally {
      wrapper.unmount();
    }
  });
});

describe('useFavoriteCollectionDetail 转存、点赞关注、置顶与防抖搜索清理', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.searchFavoriteContentIndex.mockResolvedValue([]);
    mocks.removeFavoriteContentIndexEntry.mockResolvedValue(undefined);
    mocks.syncFavoriteContentIndex.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('复制/移动转存：跳过目标已有项、过滤非法实体、移动时同步本地计数与列表', async () => {
    setupAuth('10001');
    const collections = ref([
      { id: 'src', title: '来源单', uid: '10001', itemNum: 3 },
      { id: 'dst', title: '目标单', uid: '10001', itemNum: 1 },
      { id: 'other', title: '他人单', uid: '99999', itemNum: 1 },
    ]);
    const activeCollectionId = ref('src');
    const collectionItemNum = ref(3);
    const fetchCollections = vi.fn(async () => undefined);

    const { result, wrapper } = runComposable(() =>
      useFavoriteCollectionDetail({
        collections,
        activeCollectionId,
        activeCollectionTitle: ref('来源单'),
        collectionDetail: ref({ id: 'src', uid: '10001' }),
        collectionItemNum,
        collectionMoreMenuOpen: ref(false),
        favoriteAccountId: () => '10001',
        fetchCollections,
        deleteCollection: vi.fn(async () => undefined),
      }),
    );

    try {
      // transferTargets 仅包含本人且非当前收藏单
      expect(result.transferTargets.value.map(c => c.id)).toEqual(['dst']);

      result.collectionItems.value = [
        { id: '101', entityType: 'feed', feedType: 'feed', collectionItem: { id: 'ci-1' } },
        { id: '102', entityType: 'feed', feedType: 'feed', collectionItem: { id: 'ci-2' } },
        { id: 'bad-id', entityType: 'feed', feedType: 'feed', collectionItem: { id: 'ci-3' } },
      ];
      result.enterCollectionMultiSelect();
      result.toggleAllCollectionItems();
      expect(result.allCollectionItemsSelected.value).toBe(true);
      expect(result.collectionSelectedIds.value.size).toBe(3);

      // 移动转存：101 已存在于 dst（不重复写入，只移出 src）；102 写入 dst 后移出 src；bad-id 校验失败保留勾选
      result.openCollectionTransfer('move');
      expect(result.collectionTransferMode.value).toBe('move');
      result.collectionTransferTarget.value = 'dst';
      mocks.getFeedCollectionOptions
        .mockResolvedValueOnce([{ id: 'dst', is_be_collected: 1 }])
        .mockResolvedValueOnce([{ id: 'dst', is_be_collected: 0 }]);
      mocks.updateCollectionItem.mockResolvedValue({ code: 200 });

      await result.transferSelectedCollectionItems();

      // 101 只调移出，102 调写入 + 移出，共 3 次
      expect(mocks.updateCollectionItem).toHaveBeenCalledTimes(3);
      expect(mocks.updateCollectionItem.mock.calls[0]).toEqual(['101', '', 'src', 'feed', '', '10001']);
      expect(mocks.updateCollectionItem.mock.calls[1]).toEqual(['102', 'dst', '', 'feed', '', '10001']);
      expect(mocks.updateCollectionItem.mock.calls[2]).toEqual(['102', '', 'src', 'feed', '', '10001']);
      expect(result.collectionItems.value.map(i => i.id)).toEqual(['bad-id']);
      expect(collectionItemNum.value).toBe(1);
      expect(collections.value[0]!.itemNum).toBe(1);
      expect(result.collectionSelectedIds.value.has('ci-3')).toBe(true);
      expect(result.collectionTransferError.value).toBe('1 项未转存，仍保留在原收藏单。');
      expect(fetchCollections).toHaveBeenCalledTimes(1);
      expect(mocks.syncFavoriteContentIndex).toHaveBeenCalledWith('10001');
      expect(mocks.showToast).toHaveBeenCalledWith('已移动 2 项', 'success');
    } finally {
      wrapper.unmount();
    }
  });

  it('防抖搜索 180ms 合并触发、>=50 条未命中告警、以及 clearContentSearchTimer 清理待执行定时器', async () => {
    vi.useFakeTimers();
    setupAuth('10001');
    const { result, wrapper } = runComposable(() =>
      useFavoriteCollectionDetail({
        collections: ref([]),
        activeCollectionId: ref('src'),
        activeCollectionTitle: ref('来源单'),
        collectionDetail: ref({ id: 'src', uid: '10001' }),
        collectionItemNum: ref(55),
        collectionMoreMenuOpen: ref(false),
        favoriteAccountId: () => '10001',
        fetchCollections: vi.fn(async () => undefined),
        deleteCollection: vi.fn(async () => undefined),
      }),
    );

    try {
      result.collectionItems.value = Array.from({ length: 50 }, (_, i) => ({
        id: String(i + 1),
        message: `普通消息 ${i}`,
      }));

      // 连续输入仅触发一次防抖搜索
      result.collectionContentSearchKeyword.value = '无';
      result.scheduleCollectionContentSearch();
      vi.advanceTimersByTime(100);
      result.collectionContentSearchKeyword.value = '无命中词';
      result.scheduleCollectionContentSearch();
      vi.advanceTimersByTime(180);
      await flushPromises();

      expect(mocks.searchFavoriteContentIndex).toHaveBeenCalledTimes(1);
      expect(mocks.searchFavoriteContentIndex).toHaveBeenCalledWith('10001', '无命中词', 10_000);
      expect(mocks.showToast).toHaveBeenCalledWith('仅搜索已缓存内容，较早的历史收藏可能未包含在结果中', 'warning');

      // 再次调度但在到期前清理定时器 -> 不得触发第二次请求
      mocks.searchFavoriteContentIndex.mockClear();
      result.collectionContentSearchKeyword.value = '取消前输入';
      result.scheduleCollectionContentSearch();
      result.clearContentSearchTimer();
      vi.advanceTimersByTime(500);
      await flushPromises();
      expect(mocks.searchFavoriteContentIndex).not.toHaveBeenCalled();
    } finally {
      wrapper.unmount();
    }
  });

  it('点赞与关注切换计数与状态，以及清理失效内容同步索引', async () => {
    setupAuth('10001');
    const { result, wrapper } = runComposable(() =>
      useFavoriteCollectionDetail({
        collections: ref([]),
        activeCollectionId: ref('col-1'),
        activeCollectionTitle: ref('测试单'),
        collectionDetail: ref({ id: 'col-1', uid: '10001' }),
        collectionItemNum: ref(5),
        collectionMoreMenuOpen: ref(true),
        favoriteAccountId: () => '10001',
        fetchCollections: vi.fn(async () => undefined),
        deleteCollection: vi.fn(async () => undefined),
      }),
    );

    try {
      mocks.followCollection.mockResolvedValueOnce({ code: 200 });
      mocks.unfollowCollection.mockResolvedValueOnce({ code: 200 });
      await result.toggleFollowCollection();
      expect(result.collectionFollowed.value).toBe(true);
      expect(result.collectionFollownum.value).toBe(1);
      await result.toggleFollowCollection();
      expect(result.collectionFollowed.value).toBe(false);
      expect(result.collectionFollownum.value).toBe(0);

      mocks.likeCollection.mockResolvedValueOnce({ code: 200 });
      mocks.unlikeCollection.mockResolvedValueOnce({ code: 200 });
      await result.toggleLikeCollection();
      expect(result.collectionLiked.value).toBe(true);
      expect(result.collectionFavnum.value).toBe(1);
      await result.toggleLikeCollection();
      expect(result.collectionLiked.value).toBe(false);
      expect(result.collectionFavnum.value).toBe(0);

      mocks.requestConfirmation.mockResolvedValueOnce(true);
      mocks.clearCollectionInvalidItems.mockResolvedValueOnce({ code: 200 });
      mocks.getCollectionItemList.mockResolvedValueOnce({ data: [] });
      result.handleMenuCleanup();
      await flushPromises();
      expect(mocks.clearCollectionInvalidItems).toHaveBeenCalledWith('col-1');
      expect(mocks.syncFavoriteContentIndex).toHaveBeenCalledWith('10001');
      expect(mocks.showToast).toHaveBeenCalledWith('清理请求已提交', 'success');
    } finally {
      wrapper.unmount();
    }
  });
});

describe('FavoritesPage KeepAlive 失活复位、防抖定时器卸载清理与零监听器泄漏', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.route.path = '/favorites';
    mocks.route.query = {};
    mocks.loadAllFavoriteCollections.mockResolvedValue({
      collections: [
        { id: 'c1', title: '收藏单1', itemNum: 2, uid: '10001' },
        { id: 'c2', title: '收藏单2', itemNum: 1, uid: '10001' },
      ],
      complete: true,
    });
    mocks.getCollectionDetail.mockResolvedValue({ data: { id: 'c1', title: '收藏单1', uid: '10001', item_num: 2 } });
    mocks.getCollectionItemList.mockResolvedValue({
      data: [{ id: 'f1', entityId: 'f1', message: '动态1', collectionItem: { id: 'ci-1' } }],
    });
    mocks.searchFavoriteContentIndex.mockResolvedValue([]);
    mocks.syncFavoriteContentIndexIfNeeded.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('KeepAlive 失活时关闭排序/更多菜单，再次激活时重新拉取收藏单列表', async () => {
    const { pinia } = setupAuth('10001');
    const show = ref(true);
    const Host = defineComponent({
      setup() {
        return () => h(KeepAlive, null, {
          default: () => (show.value ? h(FavoritesPage) : h('div', { class: 'other-view' })),
        });
      },
    });
    const wrapper = mount(Host, {
      global: {
        plugins: [pinia],
        stubs: {
          FeedCard: true,
          RatingCard: true,
          AppButton: true,
          AppDialog: true,
          AppImage: true,
          LoadingState: true,
          EmptyState: true,
          ErrorState: true,
          FavoriteExportDialog: true,
          FavoriteSearchDialog: true,
        },
      },
    });

    try {
      await flushPromises();
      // 首次挂载只拉取 1 次（首次 onActivated 跳过重复拉取）
      expect(mocks.loadAllFavoriteCollections).toHaveBeenCalledTimes(1);

      // 打开排序菜单后触发 KeepAlive 失活 -> 菜单应复位关闭
      await wrapper.get('.collection-sort-trigger').trigger('click');
      expect(wrapper.find('.collection-sort-menu').exists()).toBe(true);

      show.value = false;
      await nextTick();
      show.value = true;
      await flushPromises();

      expect(wrapper.find('.collection-sort-menu').exists()).toBe(false);
      // 第二次激活重新拉取收藏单列表
      expect(mocks.loadAllFavoriteCollections).toHaveBeenCalledTimes(2);
    } finally {
      wrapper.unmount();
    }
  });

  it('搜索防抖期间卸载 FavoritesPage 会清理定时器，且反复挂载卸载无全局监听器泄漏', async () => {
    vi.useFakeTimers();
    const { pinia } = setupAuth('10001');
    const tracker = createListenerTracker();
    mocks.route.query = { collectionId: 'c1', collectionTitle: '收藏单1' };

    try {
      for (let i = 0; i < 3; i++) {
        const wrapper = mount(FavoritesPage, {
          global: {
            plugins: [pinia],
            stubs: {
              FeedCard: true,
              RatingCard: true,
              AppButton: true,
              AppDialog: true,
              AppImage: true,
              LoadingState: true,
              EmptyState: true,
              ErrorState: true,
              FavoriteExportDialog: true,
              FavoriteSearchDialog: true,
            },
          },
        });
        await flushPromises();
        await wrapper.get('.collection-content-search .filter-search-input').setValue(`关键词${i}`);
        wrapper.unmount();
      }

      vi.advanceTimersByTime(500);
      await flushPromises();
      expect(mocks.searchFavoriteContentIndex).not.toHaveBeenCalled();
      expect(tracker.getLeaked()).toEqual([]);
    } finally {
      tracker.restore();
    }
  });
});
