import { computed, ref, watch, type ComputedRef, type Ref } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useAuthStore } from '../../stores/auth';
import { getErrorMessage } from '../../utils/errors';
import { showToast } from '../../utils/toast';
import type { RelatedAlbum, RelatedApp } from '../../types/appDetail';
import {
  APP_FEED_SORT_OPTIONS,
  DETAIL_TABS,
  type AppFeedSort,
  giftStockInfo,
  versionCodeOf,
  versionDate,
  versionSize,
} from './appDetailFormatters';

export interface UseAppDetailTabsOptions {
  packageName: Ref<string>;
  loading: Ref<boolean>;
  appInfo: Ref<any>;
  followersApkId: ComputedRef<string>;
}

export function useAppDetailTabs(options: UseAppDetailTabsOptions) {
  const authStore = useAuthStore();

  const activeDetailTab = ref('detail');
  const detailTabs = DETAIL_TABS;
  const appFeedSortOptions = APP_FEED_SORT_OPTIONS;

  const discussionFeeds = ref<any[]>([]);
  const discussionsSort = ref<AppFeedSort>('lastupdate_desc');
  const discussionsPage = ref(1);
  const discussionsLoading = ref(false);
  const discussionsNoMore = ref(false);
  const discussionsError = ref('');

  const commentsSort = ref<AppFeedSort>('dateline_desc');
  const apkComments = ref<any[]>([]);
  const commentsPage = ref(1);
  const commentsLoading = ref(false);
  const commentsNoMore = ref(false);
  const commentsError = ref('');
  const commentSubmitting = ref(false);

  const versionsList = ref<any[]>([]);
  const versionCompareOpen = ref(false);
  const comparisonSelection = ref([0, 1]);
  const versionCompareDiffs = computed(() => {
    const left = versionsList.value[comparisonSelection.value[0]];
    const right = versionsList.value[comparisonSelection.value[1]];
    if (!left || !right) return { code: false, date: false, size: false };
    return {
      code: versionCodeOf(left) !== versionCodeOf(right),
      date: versionDate(left) !== versionDate(right),
      size: versionSize(left) !== versionSize(right),
    };
  });

  function openVersionCompare() {
    // 沿用版本历史里的条目，按索引区分同名但版本号不同的更新包。
    comparisonSelection.value = [0, 1];
    versionCompareOpen.value = true;
  }

  watch(versionsList, () => { versionCompareOpen.value = false; });
  const versionsLoading = ref(false);
  const versionsError = ref('');

  const discoverersList = ref<any[]>([]);
  const discoverersPage = ref(1);
  const discoverersLoading = ref(false);
  const discoverersNoMore = ref(false);
  const discoverersError = ref('');

  const giftsList = ref<any[]>([]);
  const giftsPage = ref(1);
  let giftsFirstItem = '';
  let giftsLastItem = '';
  const giftsLoading = ref(false);
  let giftsRequest = 0;
  const giftsNoMore = ref(false);
  const giftsError = ref('');

  const relatedAppsList = ref<RelatedApp[]>([]);
  const relatedAppsPage = ref(1);
  const relatedAppsLoading = ref(false);
  const relatedAppsNoMore = ref(false);
  const relatedAppsError = ref('');

  const relatedAlbumsList = ref<RelatedAlbum[]>([]);
  const relatedAlbumsPage = ref(1);
  const relatedAlbumsLoading = ref(false);
  const relatedAlbumsNoMore = ref(false);
  const relatedAlbumsError = ref('');

  const recommendList = ref<any[]>([]);
  const recommendLoading = ref(false);
  const recommendError = ref('');

  function handleFeedDeleted(id: string | number) {
    discussionFeeds.value = discussionFeeds.value.filter((f: any) => String(f.id) !== String(id));
  }

  function refreshRelatedAlbumsAfterSave() {
    if (activeDetailTab.value === 'relatedAlbums') void loadRelatedAlbums(true);
  }

  async function loadDiscussions(reset: boolean = false) {
    if (!options.packageName.value || discussionsLoading.value) return;
    if (!reset && discussionsNoMore.value) return;

    if (reset) {
      discussionsPage.value = 1;
      discussionsNoMore.value = false;
      discussionFeeds.value = [];
      discussionsError.value = '';
    }

    discussionsLoading.value = true;

    try {
      const res = await CoolapkTauriAPI.getApkFeeds(options.packageName.value, discussionsSort.value, discussionsPage.value);
      const data = res?.data || [];
      const items = Array.isArray(data) ? data : [];

      if (items.length === 0) {
        discussionsNoMore.value = true;
      } else {
        if (reset) {
          discussionFeeds.value = items;
        } else {
          discussionFeeds.value.push(...items);
        }
        discussionsPage.value++;
      }
    } catch (err: any) {
      discussionsError.value = err?.message || '加载讨论失败';
    } finally {
      discussionsLoading.value = false;
    }
  }

  async function loadApkComments(reset: boolean = false) {
    if (!options.packageName.value || commentsLoading.value) return;
    if (!reset && commentsNoMore.value) return;

    if (reset) {
      commentsPage.value = 1;
      commentsNoMore.value = false;
      apkComments.value = [];
      commentsError.value = '';
    }

    commentsLoading.value = true;
    try {
      const res = await CoolapkTauriAPI.getApkComments(options.packageName.value, commentsSort.value, commentsPage.value);
      const data = res?.data || [];
      const items = Array.isArray(data) ? data : [];
      if (items.length === 0) {
        commentsNoMore.value = true;
      } else {
        apkComments.value.push(...items);
        commentsPage.value += 1;
      }
    } catch (err: any) {
      commentsError.value = getErrorMessage(err, '应用评论加载失败');
    } finally {
      commentsLoading.value = false;
    }
  }

  function selectDiscussionsSort(sort: AppFeedSort) {
    if (discussionsLoading.value || discussionsSort.value === sort) return;
    discussionsSort.value = sort;
    void loadDiscussions(true);
  }

  function selectCommentsSort(sort: AppFeedSort) {
    if (commentsLoading.value || commentsSort.value === sort) return;
    commentsSort.value = sort;
    void loadApkComments(true);
  }

  async function sendAppComment(message: string) {
    if (!authStore.isLoggedIn) {
      authStore.openLoginModal();
      return;
    }
    if (!options.packageName.value || commentSubmitting.value) return;

    commentSubmitting.value = true;
    try {
      // 应用评论写接口要求应用数字 ID；详情接口同时返回 packageName 与 id，不能把包名直接当 id 提交。
      const appId = String(options.appInfo.value?.id || options.appInfo.value?.aid || options.appInfo.value?.entityId || options.packageName.value);
      await CoolapkTauriAPI.commentApk(appId, message.trim());
      await loadApkComments(true);
      showToast('应用评论发表成功');
    } catch (err: any) {
      showToast(getErrorMessage(err, '应用评论发表失败'), 'error');
    } finally {
      commentSubmitting.value = false;
    }
  }

  async function loadVersions() {
    if (!options.packageName.value || versionsLoading.value) return;
    versionsLoading.value = true;
    versionsError.value = '';
    try {
      const res = await CoolapkTauriAPI.getDownloadVersionList(options.packageName.value);
      const data = res?.data || [];
      versionsList.value = Array.isArray(data) ? data : [];
    } catch (err: any) {
      versionsError.value = err?.message || '加载版本历史失败';
    } finally {
      versionsLoading.value = false;
    }
  }

  async function loadDiscoverers(reset: boolean = false) {
    if (!options.packageName.value || discoverersLoading.value) return;
    if (!reset && discoverersNoMore.value) return;

    if (reset) {
      discoverersPage.value = 1;
      discoverersNoMore.value = false;
      discoverersList.value = [];
      discoverersError.value = '';
    }

    discoverersLoading.value = true;

    try {
      const res = await CoolapkTauriAPI.getApkDiscoverers(options.packageName.value, discoverersPage.value);
      const data = res?.data || [];
      const items = Array.isArray(data) ? data : [];

      if (items.length === 0) {
        discoverersNoMore.value = true;
      } else {
        if (reset) {
          discoverersList.value = items;
        } else {
          discoverersList.value.push(...items);
        }
        discoverersPage.value++;
      }
    } catch (err: any) {
      discoverersError.value = err?.message || '加载发现者失败';
    } finally {
      discoverersLoading.value = false;
    }
  }

  function handleAppGiftClaimed(gift: any) {
    gift.isGet = 1;
    const stock = giftStockInfo(gift);
    if (stock && stock.remaining > 0) {
      gift.useCount = String(stock.used + 1);
    }
  }

  async function loadGifts(reset: boolean = false) {
    const targetApkId = options.followersApkId.value || (!options.loading.value ? options.packageName.value : '');
    if (!targetApkId || giftsLoading.value) return;
    if (!reset && giftsNoMore.value) return;

    if (reset) {
      giftsPage.value = 1;
      giftsFirstItem = '';
      giftsLastItem = '';
      giftsNoMore.value = false;
      giftsList.value = [];
      giftsError.value = '';
    }

    giftsLoading.value = true;
    const request = ++giftsRequest;

    try {
      // 官方 /v6/apk/giftList 使用应用数字 apkId 并带首尾游标翻页。
      const res = await CoolapkTauriAPI.getApkGiftList(targetApkId, giftsPage.value, giftsFirstItem, giftsLastItem);
      if (request !== giftsRequest) return;
      if (res?.code !== 200 || !Array.isArray(res.data)) throw new Error(res?.message || '加载礼包失败');
      const items = res.data;

      if (items.length === 0) {
        giftsNoMore.value = true;
      } else {
        const existingIds = new Set(reset ? [] : giftsList.value.map(item => String(item?.id ?? item?.entityId ?? '')));
        const fresh = items.filter((item: any) => {
          const key = String(item?.id ?? item?.entityId ?? '');
          if (!key) return true;
          if (existingIds.has(key)) return false;
          existingIds.add(key);
          return true;
        });
        const nextLast = String(items.at(-1)?.id ?? items.at(-1)?.entityId ?? '');
        if (!giftsFirstItem && items[0]) giftsFirstItem = String(items[0]?.id ?? items[0]?.entityId ?? '');
        const progressed = fresh.length > 0 && (!nextLast || nextLast !== giftsLastItem);
        if (nextLast) giftsLastItem = nextLast;
        if (reset) {
          giftsList.value = fresh;
        } else {
          giftsList.value.push(...fresh);
        }
        if (!progressed) {
          giftsNoMore.value = true;
        } else {
          giftsPage.value++;
        }
      }
    } catch (err: any) {
      if (request === giftsRequest) giftsError.value = err?.message || '加载礼包失败';
    } finally {
      if (request === giftsRequest) giftsLoading.value = false;
    }
  }

  watch(options.followersApkId, (nextId, prevId) => {
    if (nextId && nextId !== prevId && activeDetailTab.value === 'gifts') {
      void loadGifts(true);
    }
  });

  function resetGiftsForAccountSwitch() {
    giftsRequest++;
    giftsLoading.value = false;
    giftsList.value = [];
    if (activeDetailTab.value === 'gifts') void loadGifts(true);
  }

  async function loadRelatedApps(reset: boolean = false) {
    if (!options.packageName.value || relatedAppsLoading.value) return;
    if (!reset && relatedAppsNoMore.value) return;

    if (reset) {
      relatedAppsPage.value = 1;
      relatedAppsNoMore.value = false;
      relatedAppsList.value = [];
      relatedAppsError.value = '';
    }

    relatedAppsLoading.value = true;

    try {
      const res = await CoolapkTauriAPI.getApkRelatedApps(options.packageName.value, relatedAppsPage.value);
      const data = res?.data || [];
      const items = Array.isArray(data) ? data : [];

      if (items.length === 0) {
        relatedAppsNoMore.value = true;
      } else {
        if (reset) {
          relatedAppsList.value = items;
        } else {
          relatedAppsList.value.push(...items);
        }
        relatedAppsPage.value++;
      }
    } catch (err: any) {
      relatedAppsError.value = err?.message || '加载相关应用失败';
    } finally {
      relatedAppsLoading.value = false;
    }
  }

  async function loadRelatedAlbums(reset: boolean = false) {
    if (!options.packageName.value || relatedAlbumsLoading.value) return;
    if (!reset && relatedAlbumsNoMore.value) return;

    if (reset) {
      relatedAlbumsPage.value = 1;
      relatedAlbumsNoMore.value = false;
      relatedAlbumsList.value = [];
      relatedAlbumsError.value = '';
    }

    relatedAlbumsLoading.value = true;

    try {
      const res = await CoolapkTauriAPI.searchAlbums(options.packageName.value, relatedAlbumsPage.value);
      const data = res?.data || [];
      const items = Array.isArray(data) ? data : [];

      if (items.length === 0) {
        relatedAlbumsNoMore.value = true;
      } else {
        if (reset) {
          relatedAlbumsList.value = items;
        } else {
          relatedAlbumsList.value.push(...items);
        }
        relatedAlbumsPage.value++;
      }
    } catch (err: any) {
      relatedAlbumsError.value = err?.message || '加载相关专辑失败';
    } finally {
      relatedAlbumsLoading.value = false;
    }
  }

  async function loadRecommendations() {
    if (recommendLoading.value) return;
    recommendLoading.value = true;
    recommendError.value = '';
    try {
      const res = await CoolapkTauriAPI.getApkRecommendList('1', '推荐', 1);
      const data = res?.data || [];
      const items = Array.isArray(data) ? data : [];
      recommendList.value = items.filter((item: any) => item.packageName || item.title || item.appName);
    } catch (err: any) {
      recommendError.value = err?.message || '加载推荐失败';
    } finally {
      recommendLoading.value = false;
    }
  }

  function loadRecommendationsIfEmpty() {
    if (recommendList.value.length === 0 && !recommendLoading.value) {
      void loadRecommendations();
    }
  }

  function selectDetailTab(key: string) {
    activeDetailTab.value = key;
    if (key === 'discussions' && discussionFeeds.value.length === 0) {
      void loadDiscussions(true);
    } else if (key === 'versions' && versionsList.value.length === 0) {
      void loadVersions();
    } else if (key === 'discoverers' && discoverersList.value.length === 0) {
      void loadDiscoverers(true);
    } else if (key === 'gifts' && giftsList.value.length === 0) {
      void loadGifts(true);
    } else if (key === 'comments' && apkComments.value.length === 0) {
      void loadApkComments(true);
    } else if (key === 'relatedApps' && relatedAppsList.value.length === 0) {
      void loadRelatedApps(true);
    } else if (key === 'relatedAlbums' && relatedAlbumsList.value.length === 0) {
      void loadRelatedAlbums(true);
    }
  }

  function handlePageScroll(e: Event) {
    const el = e.target as HTMLElement;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 200) {
      if (activeDetailTab.value === 'discussions') {
        if (!discussionsLoading.value && !discussionsNoMore.value) {
          void loadDiscussions(false);
        }
      } else if (activeDetailTab.value === 'discoverers') {
        if (!discoverersLoading.value && !discoverersNoMore.value) {
          void loadDiscoverers(false);
        }
      } else if (activeDetailTab.value === 'gifts') {
        if (!giftsLoading.value && !giftsNoMore.value) {
          void loadGifts(false);
        }
      } else if (activeDetailTab.value === 'comments') {
        if (!commentsLoading.value && !commentsNoMore.value) {
          void loadApkComments(false);
        }
      } else if (activeDetailTab.value === 'relatedApps') {
        if (!relatedAppsLoading.value && !relatedAppsNoMore.value) {
          void loadRelatedApps(false);
        }
      } else if (activeDetailTab.value === 'relatedAlbums') {
        if (!relatedAlbumsLoading.value && !relatedAlbumsNoMore.value) {
          void loadRelatedAlbums(false);
        }
      }
    }
  }

  async function refreshActiveDetailTab() {
    if (activeDetailTab.value === 'discussions') await loadDiscussions(true);
    else if (activeDetailTab.value === 'comments') await loadApkComments(true);
    else if (activeDetailTab.value === 'versions') await loadVersions();
    else if (activeDetailTab.value === 'discoverers') await loadDiscoverers(true);
    else if (activeDetailTab.value === 'gifts') await loadGifts(true);
    else if (activeDetailTab.value === 'relatedApps') await loadRelatedApps(true);
    else if (activeDetailTab.value === 'relatedAlbums') await loadRelatedAlbums(true);
  }

  return {
    activeDetailTab,
    detailTabs,
    appFeedSortOptions,
    discussionFeeds,
    discussionsSort,
    discussionsPage,
    discussionsLoading,
    discussionsNoMore,
    discussionsError,
    commentsSort,
    apkComments,
    commentsPage,
    commentsLoading,
    commentsNoMore,
    commentsError,
    versionsList,
    versionCompareOpen,
    comparisonSelection,
    versionCompareDiffs,
    versionsLoading,
    versionsError,
    discoverersList,
    discoverersPage,
    discoverersLoading,
    discoverersNoMore,
    discoverersError,
    giftsList,
    giftsPage,
    giftsLoading,
    giftsNoMore,
    giftsError,
    relatedAppsList,
    relatedAppsPage,
    relatedAppsLoading,
    relatedAppsNoMore,
    relatedAppsError,
    relatedAlbumsList,
    relatedAlbumsPage,
    relatedAlbumsLoading,
    relatedAlbumsNoMore,
    relatedAlbumsError,
    recommendList,
    recommendLoading,
    recommendError,
    handleFeedDeleted,
    openVersionCompare,
    refreshRelatedAlbumsAfterSave,
    loadDiscussions,
    loadApkComments,
    selectDiscussionsSort,
    selectCommentsSort,
    sendAppComment,
    loadVersions,
    loadDiscoverers,
    handleAppGiftClaimed,
    loadGifts,
    resetGiftsForAccountSwitch,
    loadRelatedApps,
    loadRelatedAlbums,
    loadRecommendations,
    loadRecommendationsIfEmpty,
    selectDetailTab,
    handlePageScroll,
    refreshActiveDetailTab,
  };
}
