import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { computed, defineComponent, h, nextTick, reactive, ref } from 'vue';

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
  getUserSpace: vi.fn(),
  getUserProfile: vi.fn(),
  getUserTabData: vi.fn(),
  getUserRemarkList: vi.fn(),
  updateUserRemark: vi.fn(),
  getBlockedUsers: vi.fn(),
  setUserBlocked: vi.fn(),
  addToBlackList: vi.fn(),
  removeFromBlackList: vi.fn(),
  cancelFollower: vi.fn(),
  getUserQrImage: vi.fn(),
  openUrl: vi.fn(),
  followUser: vi.fn(),
  unfollowUser: vi.fn(),
  setSpecialFollow: vi.fn(),
  showToast: vi.fn(),
  requestConfirmation: vi.fn(),
  getCachedUserProfileSync: vi.fn(),
}));

vi.mock('../../../api/coolapk', () => ({
  CoolapkTauriAPI: {
    getUserSpace: mocks.getUserSpace,
    getUserProfile: mocks.getUserProfile,
    getUserTabData: mocks.getUserTabData,
    getUserRemarkList: mocks.getUserRemarkList,
    updateUserRemark: mocks.updateUserRemark,
    getBlockedUsers: mocks.getBlockedUsers,
    setUserBlocked: mocks.setUserBlocked,
    addToBlackList: mocks.addToBlackList,
    removeFromBlackList: mocks.removeFromBlackList,
    cancelFollower: mocks.cancelFollower,
    getUserQrImage: mocks.getUserQrImage,
    openUrl: mocks.openUrl,
    followUser: mocks.followUser,
    unfollowUser: mocks.unfollowUser,
    setSpecialFollow: mocks.setSpecialFollow,
  },
}));

vi.mock('../../../utils/toast', () => ({ showToast: mocks.showToast }));
vi.mock('../../../utils/confirm', () => ({ requestConfirmation: mocks.requestConfirmation }));
vi.mock('../../../utils/userProfilePreloader', () => ({
  getCachedUserProfileSync: mocks.getCachedUserProfileSync,
}));

import UserPage from '../../UserPage.vue';
import {
  RATING_FILTERS,
  USER_REMARK_CACHE_KEY,
  cacheUserRemark,
  extractUserRemarks,
  formatLoginTime,
  formatRegisterDate,
  getAstroTag,
  getAvatarBigUrl,
  getAvatarUrlByUid,
  getBirthdayLabel,
  getCachedUserRemark,
  getCityTag,
  getFansCount,
  getFollowCount,
  getGenderAgeTag,
  getGenderIcon,
  getGenderLabel,
  getIpLocationTag,
  getLikeCount,
  getRegDaysTag,
  getVerifyBadgeTag,
  isFlag,
} from '../userProfileFormatters';
import { createTabState, useUserProfileData } from '../useUserProfileData';
import { useUserProfileActions } from '../useUserProfileActions';
import { useAuthStore } from '../../../stores/auth';
import { useUserRelationsStore } from '../../../stores/userRelations';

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

function setupAuth(uid = '10001', extra: Record<string, unknown> = {}) {
  const pinia = createPinia();
  setActivePinia(pinia);
  const authStore = useAuthStore(pinia);
  authStore.isLoggedIn = Boolean(uid);
  authStore.user = uid ? ({ uid, username: '当前账号', ...extra } as any) : null;
  const userRelations = useUserRelationsStore(pinia);
  return { pinia, authStore, userRelations };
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

describe('userProfileFormatters 边界与备注缓存隔离', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('覆盖统计、性别、年龄分档、星座与生日文案格式化', () => {
    expect(RATING_FILTERS.map(f => f.key)).toEqual(['all', 'app', 'digital']);
    expect(getFollowCount({ follow_num: 12 })).toBe(12);
    expect(getFansCount({ fansNum: 34 })).toBe(34);
    expect(getLikeCount({ be_like_num: 56 })).toBe(56);
    expect(isFlag(true)).toBe(true);
    expect(isFlag(1)).toBe(true);
    expect(isFlag('1')).toBe(true);
    expect(isFlag(0)).toBe(false);

    expect(getGenderIcon({ gender: 1 })).toContain('gender-mars');
    expect(getGenderIcon({ userInfo: { gender: 2 } })).toContain('gender-venus');
    expect(getGenderIcon({})).toBe('fas fa-user');
    expect(getGenderLabel({ gender: '1' })).toBe('男');
    expect(getGenderLabel({ gender: '0' })).toBe('女');
    expect(getGenderLabel({})).toBe('');

    expect(getGenderAgeTag({ ageGroup: '90后' })).toBe('90后');
    expect(getGenderAgeTag({ birthyear: 1995 })).toBe('95后');
    expect(getGenderAgeTag({ birthYear: 2002 })).toBe('00后');
    expect(getGenderAgeTag({ birthyear: 0 })).toBe('');

    expect(getAstroTag({ astro: '天蝎座' })).toBe('天蝎座');
    expect(getAstroTag({ birthmonth: 1, birthday: 15 })).toBe('摩羯座');
    expect(getAstroTag({ birthmonth: 12, birthday: 25 })).toBe('摩羯座');
    expect(getAstroTag({ birthmonth: 13, birthday: 1 })).toBe('');

    expect(getBirthdayLabel({ birthyear: 2000, birthmonth: 5, birthday: 6 })).toContain('2000年5月6日');
    expect(getBirthdayLabel({ birthyear: 2000, birthmonth: 5 })).toBe('2000年5月');
    expect(getBirthdayLabel({ birthyear: 1998 })).toContain('1998年 (95后');
    expect(getBirthdayLabel({ birthmonth: 8, birthday: 18 })).toBe('8月18日');
    expect(getBirthdayLabel({})).toBe('');
  });

  it('覆盖注册时间、酷龄、属地、认证、头像大图与最近活跃时间', () => {
    const fixedTs = Math.floor(new Date('2020-05-06T00:00:00Z').getTime() / 1000);
    expect(formatRegisterDate(fixedTs)).toMatch(/^2020年5月[56]日$/);
    expect(formatRegisterDate(0)).toBe('');
    expect(getRegDaysTag({ regdate: fixedTs })).toMatch(/^酷龄 /);
    expect(getRegDaysTag({ regdate: Math.floor((Date.now() - 10 * 86400 * 1000) / 1000) })).toMatch(/^酷安第\d+天$/);

    expect(getIpLocationTag({ ip_location: '广东' })).toBe('广东');
    expect(getIpLocationTag({ ip_location: '未知' })).toBe('');
    expect(getIpLocationTag({ ipLocation: '保密' })).toBe('');
    expect(getCityTag({ city: '上海' })).toBe('上海');
    expect(getCityTag({ city: '未公开' })).toBe('');

    expect(getVerifyBadgeTag({ verify_title: '数码博主' })).toBe('数码博主');
    expect(getVerifyBadgeTag({ isDeveloper: true })).toBe('认证开发者');
    expect(getVerifyBadgeTag({})).toBe('');

    expect(getAvatarUrlByUid('12345')).toBe('https://avatar.coolapk.com/data/000/01/23/45_avatar_middle.jpg');
    expect(getAvatarBigUrl({ uid: '12345' })).toBe('https://avatar.coolapk.com/data/000/01/23/45_avatar_big.jpg');
    expect(getAvatarBigUrl({ avatar: 'https://cdn/a_small.png' })).toBe('https://cdn/a_big.png');

    const nowSec = Math.floor(Date.now() / 1000);
    expect(formatLoginTime(0)).toBe('刚刚');
    expect(formatLoginTime(nowSec - 10)).toBe('刚刚');
    expect(formatLoginTime(nowSec - 300)).toBe('5分钟前');
    expect(formatLoginTime(nowSec - 7200)).toBe('2小时前');
  });

  it('备注提取兼容多种包裹键，且本地备注缓存按账号严格隔离并容错损坏 JSON', () => {
    expect(extractUserRemarks({ data: [{ remarkUid: '1' }] })).toEqual([{ remarkUid: '1' }]);
    expect(extractUserRemarks({ data: { user_remark_list: [{ remark_uid: '2' }] } })).toEqual([{ remark_uid: '2' }]);
    expect(extractUserRemarks({ remarkList: [{ remarkUid: '3' }] })).toEqual([{ remarkUid: '3' }]);
    expect(extractUserRemarks({})).toEqual([]);

    cacheUserRemark('acc1', 'u42', '好友甲');
    cacheUserRemark('acc2', 'u42', '同事乙');
    expect(getCachedUserRemark('acc1', 'u42')).toBe('好友甲');
    expect(getCachedUserRemark('acc2', 'u42')).toBe('同事乙');

    cacheUserRemark('acc1', 'u42', '');
    expect(getCachedUserRemark('acc1', 'u42')).toBe('');
    expect(getCachedUserRemark('acc2', 'u42')).toBe('同事乙');

    localStorage.setItem(USER_REMARK_CACHE_KEY, '{broken-json');
    expect(getCachedUserRemark('acc2', 'u42')).toBe('');
  });
});

describe('useUserProfileData 空间降级、详情合并、动态 Tabs 与分页游标', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mocks.getUserRemarkList.mockResolvedValue({ data: [] });
  });

  it('空间接口拦截时降级到 getUserProfile；合并详情等级与备注并丢弃切号旧响应', async () => {
    setupAuth('10001');
    const route = reactive({ query: {} as Record<string, any> }) as any;
    const uidRef = ref('42');
    const effectiveUid = computed(() => uidRef.value);
    const isSelfUser = computed(() => uidRef.value === '10001');
    const profile = ref<any>(null);
    const isBlacklisted = ref(false);

    const { result, wrapper } = runComposable(() =>
      useUserProfileData({ route, effectiveUid, isSelfUser, profile, isBlacklisted }),
    );

    try {
      // 1. getUserSpace 失败 -> 降级 getUserProfile，随后 enrichProfileDetails + loadUserRemark
      mocks.getUserSpace.mockRejectedValueOnce(new Error('space blocked'));
      mocks.getUserProfile
        .mockResolvedValueOnce({
          data: {
            uid: '42',
            username: '降级用户',
            level: 2,
            isBlackList: 1,
            homeTabCardRows: [{ id: 'card1' }],
            selectedTab: 'home',
          },
        })
        .mockResolvedValueOnce({
          data: {
            uid: '42',
            level: 6,
            bio: '详细签名',
          },
        });
      mocks.getUserRemarkList.mockResolvedValueOnce({
        data: [{ remark_uid: '42', remark_name: '云端备注名' }],
      });

      await result.fetchUserProfile();
      expect(profile.value?.username).toBe('降级用户');
      expect(profile.value?.level).toBe(6);
      expect(profile.value?.bio).toBe('详细签名');
      expect(profile.value?.remarkName).toBe('云端备注名');
      expect(result.displayUserName.value).toBe('云端备注名');
      expect(isBlacklisted.value).toBe(true);
      expect(result.activeTab.value).toBe('home');
      expect(getCachedUserRemark('10001', '42')).toBe('云端备注名');

      // 2. 切号并发：旧 UID 响应晚到不得污染新 UID 的 profile
      const slowSpace = deferred<any>();
      const fastSpace = deferred<any>();
      mocks.getUserSpace.mockImplementationOnce(() => slowSpace.promise).mockImplementationOnce(() => fastSpace.promise);
      mocks.getUserProfile.mockResolvedValue({ data: null });

      uidRef.value = '88';
      const pOld = result.fetchUserProfile();
      uidRef.value = '99';
      const pNew = result.fetchUserProfile();
      fastSpace.resolve({ data: { uid: '99', username: '新用户99' } });
      await pNew;
      slowSpace.resolve({ data: { uid: '88', username: '过期用户88' } });
      await pOld;

      expect(profile.value?.uid).toBe('99');
      expect(profile.value?.username).toBe('新用户99');
    } finally {
      wrapper.unmount();
    }
  });

  it('tabs 动态生成规则：本人/他人/管理员权限与可选栏目，以及 Map 隔离与 apk_comment 短页翻页', async () => {
    const { authStore } = setupAuth('10001', { isAdmin: false });
    const route = reactive({ query: {} as Record<string, any> }) as any;
    const uidRef = ref('42');
    const effectiveUid = computed(() => uidRef.value);
    const isSelfUser = computed(() => uidRef.value === String(authStore.user?.uid || ''));
    const profile = ref<any>({
      uid: '42',
      homeTabCardRows: [{ id: 1 }],
      albumNum: 2,
      isDeveloper: 1,
      apkFollowNum: 3,
      discoveryNum: 1,
      goodsStoreStatus: 1,
    });
    const isBlacklisted = ref(false);

    const { result, wrapper } = runComposable(() =>
      useUserProfileData({ route, effectiveUid, isSelfUser, profile, isBlacklisted }),
    );

    try {
      // 他人普通视图：有 home + 全部 5 个可选栏目，但无 like / reply / blacklist / recycle
      const otherKeys = result.tabs.value.map(t => t.key);
      expect(otherKeys).toContain('home');
      expect(otherKeys).toEqual(expect.arrayContaining(['album', 'developer_apps', 'apk_follow', 'discovery', 'goods_store']));
      expect(otherKeys).not.toContain('like');
      expect(otherKeys).not.toContain('reply');
      expect(otherKeys).not.toContain('blacklist');
      expect(otherKeys).not.toContain('recycle');

      // 切换为本人主页：出现 like & reply
      uidRef.value = '10001';
      await nextTick();
      const selfKeys = result.tabs.value.map(t => t.key);
      expect(selfKeys).toContain('like');
      expect(selfKeys).toContain('reply');
      expect(selfKeys).not.toContain('blacklist');

      // 管理员身份：出现 blacklist & recycle
      authStore.user = { uid: '10001', adminType: 1 } as any;
      await nextTick();
      const modKeys = result.tabs.value.map(t => t.key);
      expect(modKeys).toContain('blacklist');
      expect(modKeys).toContain('recycle');

      // Map 隔离与 apk_comment 短页阈值 = 1
      expect(createTabState().page).toBe(1);
      const protoState = result.getTabState('__proto__');
      expect(protoState.items).toEqual([]);
      expect(({} as any).loaded).toBeUndefined();

      result.activeTab.value = 'apk_comment';
      mocks.getUserTabData.mockResolvedValueOnce({ code: 500, message: '评论服务异常' });
      await result.fetchTabFeeds(true, 'apk_comment');
      expect(result.activeTabState.value.error).toBe('评论服务异常');

      mocks.getUserTabData.mockResolvedValueOnce({
        code: 200,
        data: [{ id: 'c1', entityId: 'c1', message: '单条应用评论' }],
      });
      await result.fetchTabFeeds(true, 'apk_comment');
      // 仅返回 1 条时因为短页阈值=1，仍保留 hasMore = true
      expect(result.activeTabState.value.hasMore).toBe(true);
      expect(result.activeTabState.value.page).toBe(2);

      // 删除条目同步过滤
      result.handleFeedDeleted('c1');
      expect(result.activeTabState.value.items).toEqual([]);
    } finally {
      wrapper.unmount();
    }
  });
});

describe('useUserProfileActions 关系、拉黑、屏蔽竞态、备注、二维码与分享操作', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mocks.getBlockedUsers.mockResolvedValue({ data: [] });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('屏蔽状态防竞态守卫、确认切换与失败自动刷新', async () => {
    setupAuth('10001');
    const router = { push: vi.fn() } as any;
    const uidRef = ref('42');
    const profile = ref<any>({ uid: '42', username: '酷友42', isFollow: 1, isFans: 1, isSpecialFollow: 0 });
    const isBlacklisted = ref(false);
    const tabs = computed(() => [{ key: 'feed', label: '动态' }, { key: 'goods_store', label: '商品店铺' }]);
    const activeTab = ref('feed');

    const { result, wrapper } = runComposable(() =>
      useUserProfileActions({
        router,
        effectiveUid: computed(() => uidRef.value),
        profile,
        isBlacklisted,
        tabs,
        activeTab,
      }),
    );

    try {
      // 打开操作菜单触发屏蔽状态拉取；快切 UID 时旧响应不得覆盖新 UID 状态
      const reqOld = deferred<{ data: Array<{ uid: string }> }>();
      const reqNew = deferred<{ data: Array<{ uid: string }> }>();
      mocks.getBlockedUsers.mockImplementationOnce(() => reqOld.promise).mockImplementationOnce(() => reqNew.promise);

      result.openProfileMenu();
      await nextTick();
      expect(result.ignoreChecking.value).toBe(true);
      expect(result.ignoreLabel.value).toBe('正在读取屏蔽状态…');

      uidRef.value = '43';
      await nextTick();
      reqNew.resolve({ data: [] });
      await flushPromises();
      reqOld.resolve({ data: [{ uid: '43' }] });
      await flushPromises();

      expect(result.isIgnored.value).toBe(false);
      expect(result.ignoreLabel.value).toBe('屏蔽该用户');

      // 确认屏蔽 -> 调用 setUserBlocked 并更新状态
      mocks.requestConfirmation.mockResolvedValueOnce(true);
      mocks.setUserBlocked.mockResolvedValueOnce({ code: 200 });
      await result.toggleIgnore();
      expect(mocks.setUserBlocked).toHaveBeenCalledWith('43', true, '10001');
      expect(result.isIgnored.value).toBe(true);
      expect(result.ignoreLabel.value).toBe('取消屏蔽');
      expect(mocks.showToast).toHaveBeenCalledWith('已成功屏蔽该用户');

      // 取消屏蔽失败 -> toast 错误并重新读取屏蔽状态
      mocks.setUserBlocked.mockRejectedValueOnce(new Error('接口超时'));
      mocks.getBlockedUsers.mockResolvedValueOnce({ data: [{ uid: '43' }] });
      await result.toggleIgnore();
      await flushPromises();
      expect(mocks.showToast).toHaveBeenCalledWith('接口超时', 'error');
      expect(mocks.getBlockedUsers).toHaveBeenCalledTimes(3);
    } finally {
      wrapper.unmount();
    }
  });

  it('覆盖拉黑、特别关注、移除粉丝、保存备注、二维码、复制、分享、举报与跳转', async () => {
    const { userRelations } = setupAuth('10001');
    const alertSpy = vi.fn();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('alert', alertSpy);
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    const router = { push: vi.fn() } as any;
    const profile = ref<any>({ uid: '42', username: '酷友42', isFollow: 1, isFans: 1, isSpecialFollow: 0 });
    const isBlacklisted = ref(false);
    const tabs = computed(() => [{ key: 'feed', label: '动态' }, { key: 'goods_store', label: '商品店铺' }]);
    const activeTab = ref('feed');

    const { result, wrapper } = runComposable(() =>
      useUserProfileActions({
        router,
        effectiveUid: computed(() => '42'),
        profile,
        isBlacklisted,
        tabs,
        activeTab,
      }),
    );

    try {
      // 拉黑 & 取消拉黑
      mocks.requestConfirmation.mockResolvedValueOnce(true);
      mocks.addToBlackList.mockResolvedValueOnce({ code: 200 });
      await result.toggleBlacklist();
      expect(isBlacklisted.value).toBe(true);
      expect(alertSpy).toHaveBeenCalledWith('已成功拉黑该用户');

      mocks.removeFromBlackList.mockResolvedValueOnce({ code: 200 });
      await result.toggleBlacklist();
      expect(isBlacklisted.value).toBe(false);
      expect(alertSpy).toHaveBeenCalledWith('已取消拉黑该用户');

      // 特别关注（委托 userRelations store）
      const specialSpy = vi.spyOn(userRelations, 'specialFollow').mockResolvedValueOnce(true);
      await result.toggleSpecialFollow();
      expect(specialSpy).toHaveBeenCalledWith('42', true);
      expect(mocks.showToast).toHaveBeenCalledWith('已特别关注');

      // 移除粉丝
      mocks.requestConfirmation.mockResolvedValueOnce(true);
      mocks.cancelFollower.mockResolvedValueOnce({ code: 200 });
      await result.removeFollower();
      expect(mocks.cancelFollower).toHaveBeenCalledWith('42');
      expect(profile.value.isFans).toBe(0);
      expect(mocks.showToast).toHaveBeenCalledWith('已移除粉丝');

      // 备注弹窗与保存写入本地缓存
      result.openRemarkDialog();
      expect(result.remarkDialogOpen.value).toBe(true);
      result.remarkName.value = '  我的好友  ';
      mocks.updateUserRemark.mockResolvedValueOnce({ code: 200 });
      await result.saveRemark();
      expect(mocks.updateUserRemark).toHaveBeenCalledWith('42', '我的好友');
      expect(profile.value.remarkName).toBe('我的好友');
      expect(getCachedUserRemark('10001', '42')).toBe('我的好友');
      expect(result.remarkDialogOpen.value).toBe(false);

      // 二维码解析
      mocks.getUserQrImage.mockResolvedValueOnce({ data: { image_url: 'https://img/qr.png' } });
      await result.showUserQr();
      expect(result.qrImageUrl.value).toBe('https://img/qr.png');

      // 复制、分享、举报、装备、店铺、私信、搜索、关系页
      await result.copyUserInfo();
      expect(writeText).toHaveBeenCalledWith('酷友42 42\nhttps://www.coolapk.com/u/42');
      await result.copyUid();
      expect(writeText).toHaveBeenCalledWith('42');
      await result.copyShareLink();
      expect(writeText).toHaveBeenCalledWith('https://www.coolapk.com/u/42');
      await result.copyAvatarUrl();
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining('_avatar_big.jpg'));

      result.openAvatarInBrowser();
      result.openEquipment();
      result.reportUser();
      expect(mocks.openUrl).toHaveBeenCalledWith('https://m.coolapk.com/myDevice/42');
      expect(mocks.openUrl).toHaveBeenCalledWith('https://m.coolapk.com/mp/do?c=user&m=report&id=42');

      result.openGoodsStore();
      expect(activeTab.value).toBe('goods_store');
      result.searchUserFeeds();
      expect(router.push).toHaveBeenCalledWith({ path: '/search', query: { tab: 'feed', pageType: 'user', pageParam: '42' } });
      result.openRelations('fans');
      expect(router.push).toHaveBeenCalledWith('/user/42/relations/fans');
      result.sendMessage();
      expect(router.push).toHaveBeenCalledWith({ path: '/messages', query: expect.objectContaining({ uid: '42' }) });
    } finally {
      wrapper.unmount();
    }
  });
});

describe('UserPage 集成 watch 顺序、tabScrollContainer ref 与零监听器泄漏', () => {
  let originalScrollIntoView: PropertyDescriptor | undefined;
  let scrollIntoViewSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mocks.getCachedUserProfileSync.mockReturnValue(null);
    mocks.getUserSpace.mockResolvedValue({
      data: {
        uid: '42',
        username: '酷友甲',
        level: 4,
        homeTabCardRows: [{ id: 'row1' }],
        selectedTab: 'home',
      },
    });
    mocks.getUserProfile.mockResolvedValue({ data: null });
    mocks.getUserTabData.mockResolvedValue({ data: [] });
    mocks.getUserRemarkList.mockResolvedValue({ data: [] });
    mocks.getBlockedUsers.mockResolvedValue({ data: [] });

    originalScrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
    scrollIntoViewSpy = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoViewSpy });
  });

  afterEach(() => {
    if (originalScrollIntoView) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScrollIntoView);
    else delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
  });

  it('切换 Tab 触发 tabScrollContainer 滚动定位，route.query 联动 ratingTarget 与账号切换重拉备注', async () => {
    const { pinia, authStore } = setupAuth('10001');
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/user/:uid', component: UserPage }],
    });
    await router.push('/user/42');

    const wrapper = mount(UserPage, {
      global: {
        plugins: [pinia, router],
        stubs: {
          AppAvatar: true,
          AppImage: true,
          UserEntityCard: true,
          UserHomeCardRows: true,
          AppDialog: true,
          LoadingState: true,
          EmptyState: true,
          AppCommentHistoryRow: true,
        },
      },
    });

    try {
      await flushPromises();
      // 点击「评分」tab -> 触发 activeTab watch，调用 tabScrollContainer 内 active button scrollIntoView 并拉取 rating
      const ratingBtn = wrapper.findAll('.app-tab-item').find(btn => btn.text().includes('评分'));
      expect(ratingBtn).toBeDefined();
      await ratingBtn!.trigger('click');
      await flushPromises();
      expect(scrollIntoViewSpy).toHaveBeenCalled();
      expect(mocks.getUserTabData).toHaveBeenCalledWith('42', 'rating', 1, '', '', 'all');

      // 路由 query 变更 ratingTarget -> 触发 query watch & activeRatingFilter watch
      await router.push({ path: '/user/42', query: { tab: 'rating', ratingTarget: 'digital' } });
      await flushPromises();
      expect(mocks.getUserTabData).toHaveBeenCalledWith('42', 'rating', 1, '', '', 'product');

      // 账号切换 -> 重拉新账号备注
      mocks.getUserRemarkList.mockClear();
      authStore.user = { uid: '20002', username: '账号二' } as any;
      await flushPromises();
      expect(mocks.getUserRemarkList).toHaveBeenCalledWith('20002');
    } finally {
      wrapper.unmount();
    }
  });

  it('UserPage 反复挂载卸载无全局事件监听器泄漏', async () => {
    const { pinia } = setupAuth('10001');
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/user/:uid', component: UserPage }],
    });
    await router.push('/user/42');
    const tracker = createListenerTracker();

    try {
      for (let i = 0; i < 3; i++) {
        const wrapper = mount(UserPage, {
          global: {
            plugins: [pinia, router],
            stubs: {
              AppAvatar: true,
              AppImage: true,
              UserEntityCard: true,
              UserHomeCardRows: true,
              AppDialog: true,
              LoadingState: true,
              EmptyState: true,
              AppCommentHistoryRow: true,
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
