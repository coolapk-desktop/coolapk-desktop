import { computed, reactive, ref, type ComputedRef, type Ref } from 'vue';
import type { RouteLocationNormalizedLoaded } from 'vue-router';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useAuthStore } from '../../stores/auth';
import { asUserSpaceProfile, getUserSpaceLevel, mergeEntityPageItems, normalizeEntityPage } from '../../types/userSpace';
import { normalizeApkCommentHistory, type ApkCommentHistoryItem } from '../../utils/apkCommentHistory';
import { filterUserOwnedFeeds } from '../../utils/userFeedOwnership';
import {
  RATING_FILTERS,
  cacheUserRemark,
  extractUserRemarks,
  getCachedUserRemark,
  isFlag,
} from './userProfileFormatters';

export interface UserTabState {
  items: any[];
  page: number;
  firstItem: string;
  lastItem: string;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: string;
  loaded: boolean;
}

export interface UseUserProfileDataOptions {
  route: RouteLocationNormalizedLoaded;
  effectiveUid: ComputedRef<string>;
  isSelfUser: ComputedRef<boolean>;
  profile: Ref<any>;
  isBlacklisted: Ref<boolean>;
}

export function createTabState(): UserTabState {
  return { items: [], page: 1, firstItem: '', lastItem: '', hasMore: true, loading: false, loadingMore: false, error: '', loaded: false };
}

export function useUserProfileData(options: UseUserProfileDataOptions) {
  const authStore = useAuthStore();

  const loadingProfile = ref(false);
  const profileError = ref('');
  const displayUserName = computed(() => String(options.profile.value?.remarkName || options.profile.value?.username || '酷友'));
  const homeTabCardRows = computed<any[]>(() => (
    Array.isArray(options.profile.value?.homeTabCardRows) ? options.profile.value.homeTabCardRows : []
  ));
  const activeTab = ref('home');
  const tabScrollContainer = ref<HTMLElement | null>(null);

  // APK 的 Tab 标题和顺序来自客户端资源；真正的主页卡片和列表内容仍由接口返回。
  // “赞过”是“我的赞”入口，不属于他人公开主页，因此只在自己的主页显示。
  const tabs = computed(() => {
    const p = options.profile.value || {};
    const homeRows = Array.isArray(p.homeTabCardRows) ? p.homeTabCardRows : [];
    const session = (authStore.user || {}) as any;
    const isModerator = Boolean(
      Number(session.adminType || session.admin_type || p.adminType || p.admin_type || 0) > 0
      || session.isAdmin || session.isModerator || p.isAdmin || p.isModerator,
    );
    const isSelf = options.isSelfUser.value;
    const optionalTabs = [
      ...(Number(p.albumNum ?? p.album_num ?? 0) > 0
        ? [{ key: 'album', label: '图集' }]
        : []),
      ...(Number(p.apkDevNum ?? p.apk_dev_num ?? 0) > 0 || isFlag(p.isDeveloper)
        ? [{ key: 'developer_apps', label: '开发者应用' }]
        : []),
      ...(Number(p.apkFollowNum ?? p.apk_follow_num ?? 0) > 0
        ? [{ key: 'apk_follow', label: '关注的应用' }]
        : []),
      ...(Number(p.discoveryNum ?? p.discovery_num ?? 0) > 0
        ? [{ key: 'discovery', label: '发现' }]
        : []),
      ...(Number(p.goodsCount ?? p.goods_count ?? 0) > 0 || Number(p.goodsStoreStatus ?? p.goods_store_status ?? 0) === 1
        ? [{ key: 'goods_store', label: '商品店铺' }]
        : []),
    ];

    return [
      ...(homeRows.length > 0 ? [{ key: 'home', label: '主页' }] : []),
      { key: 'feed', label: '动态' },
      ...(isSelf ? [{ key: 'like', label: '赞过' }] : []),
      ...(isSelf || isModerator ? [{ key: 'reply', label: '回复' }] : []),
      ...(isModerator ? [{ key: 'blacklist', label: '黑名单' }] : []),
      { key: 'rating', label: '评分' },
      { key: 'apk_comment', label: '应用评论' },
      { key: 'article', label: '图文' },
      { key: 'qa', label: '问答' },
      { key: 'coolpic', label: '酷图' },
      { key: 'ershou', label: '二手' },
      { key: 'goods', label: '好物' },
      { key: 'goods_rank', label: '好物榜' },
      { key: 'collection', label: '收藏' },
      ...optionalTabs,
      ...(isModerator ? [{ key: 'recycle', label: '回收站' }] : []),
    ];
  });

  // 服务端栏目名称只作为 Map 键使用，不能写入普通对象的原型属性。
  const tabStates = reactive(new Map<string, UserTabState>());

  function getTabState(key: string): UserTabState {
    if (!tabStates.has(key)) tabStates.set(key, createTabState());
    return tabStates.get(key)!;
  }

  const activeTabState = computed(() => getTabState(activeTab.value));
  // 保留接口原始分页游标，避免过滤掉整页时丢失后续动态。
  const userFeeds = computed(() => activeTab.value === 'feed'
    ? filterUserOwnedFeeds(activeTabState.value.items, options.effectiveUid.value)
    : activeTabState.value.items);
  const apkCommentHistory = computed(() => userFeeds.value.map(normalizeApkCommentHistory).filter((row): row is ApkCommentHistoryItem => row !== null));
  const homeExtraFeeds = computed(() => filterUserOwnedFeeds(getTabState('home').items, options.effectiveUid.value));
  const loadingFeeds = computed(() => activeTabState.value.loading);
  const userFeedsLoadingMore = computed(() => activeTabState.value.loadingMore);
  const userFeedsNoMore = computed(() => !activeTabState.value.hasMore);
  const hasUserFeedContent = computed(() => activeTab.value === 'home' ? homeTabCardRows.value.length > 0 || homeExtraFeeds.value.length > 0 : userFeeds.value.length > 0);
  const showUserFeedsEnd = computed(() => !userFeedsLoadingMore.value && userFeedsNoMore.value && (userFeeds.value.length > 5 || (activeTab.value === 'home' && homeExtraFeeds.value.length > 0)));

  function resetTabStates() {
    for (const key of tabStates.keys()) tabStates.set(key, createTabState());
    const homeState = getTabState('home');
    homeState.page = 2;
    homeState.hasMore = true;
    homeState.loaded = true;
  }

  const activeRatingFilter = ref('all');
  const ratingFilters = RATING_FILTERS;

  function selectInitialTab(spaceData: any) {
    const selectedTab = String(spaceData?.selectedTab || '');
    const preferredTab = selectedTab === 'home' || selectedTab === 'feed'
      ? selectedTab
      : (options.isSelfUser.value || isFlag(spaceData?.isFollow) ? 'feed' : 'home');
    const requestedRatingFilter = String(options.route.query.ratingTarget || '');
    activeRatingFilter.value = ratingFilters.some(filter => filter.key === requestedRatingFilter) ? requestedRatingFilter : 'all';
    const requestedTab = String(options.route.query.tab || '');
    if (tabs.value.some(tab => tab.key === requestedTab)) {
      activeTab.value = requestedTab;
      return;
    }
    if (tabs.value.some(tab => tab.key === preferredTab)) activeTab.value = preferredTab;
    else if (tabs.value.length > 0) activeTab.value = tabs.value[0].key;
  }

  function ensureActiveTabVisible() {
    if (tabs.value.some(tab => tab.key === activeTab.value)) return;
    const fallbackTab = tabs.value.find(tab => tab.key === 'feed') || tabs.value[0];
    if (fallbackTab) activeTab.value = fallbackTab.key;
  }

  let profileFetchSequence = 0;
  function getProfileFetchSequence() {
    return profileFetchSequence;
  }

  function applyCachedUserRemark(uid: string) {
    const accountUid = String(authStore.user?.uid || '').trim();
    const cachedName = accountUid ? getCachedUserRemark(accountUid, uid) : '';
    if (cachedName && options.profile.value) options.profile.value.remarkName = cachedName;
  }

  async function enrichProfileDetails(uid: string, spaceData: any) {
    try {
      const detailRes: any = await CoolapkTauriAPI.getUserProfile(uid);
      const detail = detailRes?.data;
      if (!detail || String(options.effectiveUid.value) !== String(uid)) return;
      const spaceUserInfo = (spaceData.userInfo && typeof spaceData.userInfo === 'object') ? spaceData.userInfo : {};
      const detailUserInfo = (detail.userInfo && typeof detail.userInfo === 'object') ? detail.userInfo : {};

      const merged = {
        ...spaceUserInfo,
        ...spaceData,
        ...detail,
        ...detailUserInfo,
        level: getUserSpaceLevel(detail.level, detailUserInfo.level, spaceData.level, spaceUserInfo.level),
        remarkName: options.profile.value?.remarkName || detail.remarkName || spaceData.remarkName || '',
        homeTabCardRows: spaceData.homeTabCardRows || detail.homeTabCardRows || [],
        selectedTab: spaceData.selectedTab || detail.selectedTab,
        isFollow: spaceData.isFollow ?? detail.isFollow,
        isFans: spaceData.isFans ?? detail.isFans,
        isSpecialFollow: spaceData.isSpecialFollow ?? detail.isSpecialFollow,
        isInBlackList: spaceData.isInBlackList ?? detail.isInBlackList,
        isInIgnoreList: spaceData.isInIgnoreList ?? detail.isInIgnoreList,
        userInfo: {
          ...spaceUserInfo,
          ...detailUserInfo,
        },
      };
      options.profile.value = asUserSpaceProfile(merged, uid);
    } catch (e) {
      console.warn('获取用户详细资料失败:', e);
    }
  }

  async function loadUserRemark(uid: string, sequence: number) {
    const loginUid = String(authStore.user?.uid || '').trim();
    if (!loginUid) return;
    const cachedName = getCachedUserRemark(loginUid, uid);
    if (cachedName && options.profile.value) options.profile.value.remarkName = cachedName;
    try {
      const response: any = await CoolapkTauriAPI.getUserRemarkList(loginUid);
      if (sequence !== profileFetchSequence || String(options.effectiveUid.value) !== uid || String(authStore.user?.uid || '').trim() !== loginUid) return;
      const remarks = extractUserRemarks(response);
      const remark = remarks.find((item: any) => String(item?.remarkUid ?? item?.remark_uid ?? '') === uid);
      const remarkName = String(remark?.remarkName ?? remark?.remark_name ?? '').trim();
      if (remarkName) {
        options.profile.value.remarkName = remarkName;
        cacheUserRemark(loginUid, uid, remarkName);
      }
    } catch (error) {
      console.warn('读取用户备注失败:', error);
    }
  }

  async function fetchUserProfile() {
    const targetUid = options.effectiveUid.value;
    if (!targetUid) return;
    const seq = ++profileFetchSequence;

    loadingProfile.value = !options.profile.value;
    profileError.value = '';
    try {
      let profRes: any;
      try {
        profRes = await CoolapkTauriAPI.getUserSpace(targetUid);
      } catch (spaceError) {
        // 与 APK 的降级路径一致：部分旧账号的 space 被拦截时仍可读取 profile。
        profRes = await CoolapkTauriAPI.getUserProfile(targetUid).catch(() => { throw spaceError; });
      }
      if (seq !== profileFetchSequence || targetUid !== options.effectiveUid.value) return;

      if (profRes && profRes.data) {
        const spaceData = profRes.data;
        options.profile.value = asUserSpaceProfile(spaceData, targetUid);
        applyCachedUserRemark(targetUid);
        options.isBlacklisted.value = isFlag(spaceData.isBlackList ?? spaceData.isInBlackList);
        selectInitialTab(spaceData);
        await enrichProfileDetails(targetUid, spaceData);
        await loadUserRemark(targetUid, seq);
      } else {
        const backupProf = await CoolapkTauriAPI.getUserProfile(targetUid);
        if (seq !== profileFetchSequence || targetUid !== options.effectiveUid.value) return;
        if (backupProf && backupProf.data) {
          options.profile.value = asUserSpaceProfile(backupProf.data, targetUid);
          applyCachedUserRemark(targetUid);
          options.isBlacklisted.value = isFlag(backupProf.data.isBlackList ?? backupProf.data.isInBlackList);
          selectInitialTab(backupProf.data);
          await loadUserRemark(targetUid, seq);
        }
      }
    } catch (err) {
      if (seq !== profileFetchSequence || targetUid !== options.effectiveUid.value) return;
      profileError.value = err instanceof Error ? err.message : '用户资料加载失败';
      console.warn('获取用户信息异常:', err);
    } finally {
      if (seq === profileFetchSequence) {
        loadingProfile.value = false;
      }
    }
  }

  async function fetchTabFeeds(isRefresh = true, tabKey = activeTab.value) {
    const targetUid = options.effectiveUid.value;
    if (!targetUid) return;
    const state = getTabState(tabKey);
    if (state.loading || (!isRefresh && (state.loadingMore || !state.hasMore))) return;

    if (isRefresh) {
      state.page = tabKey === 'home' ? 2 : 1;
      state.firstItem = '';
      state.lastItem = '';
      state.hasMore = true;
      state.error = '';
      state.items = [];
      state.loading = tabKey !== 'home';
    } else {
      state.error = '';
      state.loadingMore = true;
    }

    try {
      const apiTab = tabKey === 'home' ? 'feed' : (tabKey === 'picture' ? 'coolpic' : tabKey);
      const ratingTarget = activeRatingFilter.value === 'app' ? 'apk' : activeRatingFilter.value === 'digital' ? 'product' : 'all';
      const response: any = await CoolapkTauriAPI.getUserTabData(targetUid, apiTab, state.page, state.firstItem, state.lastItem, ratingTarget);
      if (targetUid !== options.effectiveUid.value || state !== getTabState(tabKey)) return;
      if (tabKey === 'apk_comment' && (response?.code !== 200 || !Array.isArray(response.data))) throw new Error(response?.message || '无法读取应用评论');
      // 官方应用评论按实体 ID 翻页，短页也可能还有后续内容。
      const normalized = normalizeEntityPage(response, state.page, tabKey === 'apk_comment' ? 1 : undefined);
      const merged = mergeEntityPageItems(state.items, normalized, { refresh: isRefresh });
      state.items = merged.items;
      state.firstItem = normalized.firstItem;
      state.lastItem = normalized.lastItem;
      state.hasMore = merged.hasMore;
      state.page = Math.max(state.page + 1, normalized.page + 1);
      state.loaded = true;
    } catch (err: any) {
      if (targetUid !== options.effectiveUid.value || state !== getTabState(tabKey)) return;
      state.error = err?.message || '内容加载失败，请重试';
      console.warn('获取用户栏目列表异常:', tabKey, err);
    } finally {
      state.loading = false;
      state.loadingMore = false;
    }
  }

  function handleFeedDeleted(id: string | number) {
    activeTabState.value.items = activeTabState.value.items.filter((item: any) => String(item.id ?? item.entityId) !== String(id));
  }

  async function handleFeedPinChanged() {
    resetTabStates();
    await fetchUserProfile();
    await fetchTabFeeds(true);
  }

  function retryActiveTab() {
    void fetchTabFeeds(true);
  }

  function handleUserPageScroll(e: Event) {
    const el = e.target as HTMLElement;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 220) {
      if (!loadingFeeds.value && !userFeedsLoadingMore.value && !userFeedsNoMore.value && !activeTabState.value.error) {
        void fetchTabFeeds(false);
      }
    }
  }

  // 移动端下拉刷新复用当前页面的数据加载，保留筛选与页面实例。
  const mobileRefreshBusy = computed(() => loadingProfile.value || loadingFeeds.value);
  async function refreshMobilePage() {
    await fetchUserProfile();
    await fetchTabFeeds(true);
  }

  return {
    loadingProfile,
    profileError,
    displayUserName,
    homeTabCardRows,
    activeTab,
    tabScrollContainer,
    tabs,
    tabStates,
    getTabState,
    activeTabState,
    userFeeds,
    apkCommentHistory,
    homeExtraFeeds,
    loadingFeeds,
    userFeedsLoadingMore,
    userFeedsNoMore,
    hasUserFeedContent,
    showUserFeedsEnd,
    activeRatingFilter,
    ratingFilters,
    selectInitialTab,
    ensureActiveTabVisible,
    getProfileFetchSequence,
    applyCachedUserRemark,
    loadUserRemark,
    fetchUserProfile,
    fetchTabFeeds,
    handleFeedDeleted,
    handleFeedPinChanged,
    retryActiveTab,
    handleUserPageScroll,
    mobileRefreshBusy,
    refreshMobilePage,
  };
}
