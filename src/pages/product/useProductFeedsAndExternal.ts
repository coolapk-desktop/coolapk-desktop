import { ref, type ComputedRef, type Ref } from 'vue';
import type { Router } from 'vue-router';
import { CoolapkTauriAPI } from '../../api/coolapk';
import type { SortOptionItem } from '../../components/common/EntityFilterBar.vue';
import { getErrorMessage } from '../../utils/errors';
import { FEED_SEARCH_SORT_OPTIONS, resolveFeedSearchSort } from '../../utils/coolapkFeedSearch';
import { getEntityKey, parseDiscoveryPage, resolveDiscoveryRoute } from '../../utils/discovery';
import { normalizeCoolapkRoute } from '../../utils/coolapkRoute';
import type { DiscoveryEntity } from '../../types/discovery';
import type { ProductTab } from '../../utils/productTabs';

export const PRODUCT_SORT_OPTIONS: SortOptionItem[] = [
  { key: 'default', label: '默认', listType: '' },
  { key: 'latest', label: '最新', listType: 'dateline_desc' },
  { key: 'hot', label: '热度', listType: 'rank_score' },
];

export function readFeedCursor(feed: any): string {
  const value = feed?.id ?? feed?.feedId ?? feed?.feed_id ?? feed?.entityId ?? '';
  return value === null || value === undefined ? '' : String(value);
}

export interface UseProductFeedsAndExternalOptions {
  router: Router;
  productId: Ref<string>;
  activeTab: Ref<string>;
  selectedTab: ComputedRef<ProductTab | undefined>;
  selectedSubId: ComputedRef<string>;
}

export function useProductFeedsAndExternal(options: UseProductFeedsAndExternalOptions) {
  const productFeeds = ref<any[]>([]);
  const feedsLoading = ref(false);
  const feedsError = ref(false);
  const page = ref(1);
  const noMore = ref(false);

  const currentSort = ref('default');
  const sortOptions = PRODUCT_SORT_OPTIONS;
  const searchFeedType = ref('all');
  const searchKeyword = ref('');

  const externalItems = ref<DiscoveryEntity[]>([]);
  const externalLoading = ref(false);
  const externalError = ref('');
  const externalNoMore = ref(false);
  const externalPage = ref(1);
  const externalFirstItem = ref('');
  const externalLastItem = ref('');

  function handleFeedDeleted(id: string | number) {
    productFeeds.value = productFeeds.value.filter((f: any) => String(f.id) !== String(id));
  }

  function resetFeeds() {
    page.value = 1;
    noMore.value = false;
    feedsError.value = false;
    productFeeds.value = [];
  }

  async function fetchExternalTab(loadMore: boolean) {
    const tab = options.selectedTab.value;
    if (tab?.kind !== 'external' || externalLoading.value || (loadMore && externalNoMore.value)) return;
    externalLoading.value = true;
    externalError.value = '';
    if (!loadMore) {
      externalItems.value = [];
      externalPage.value = 1;
      externalNoMore.value = false;
      externalFirstItem.value = '';
      externalLastItem.value = '';
    }
    try {
      const response = await CoolapkTauriAPI.getDiscoveryPageData({
        url: tab.url,
        title: tab.label,
        page: externalPage.value,
        firstItem: externalFirstItem.value,
        lastItem: externalLastItem.value,
      });
      if (options.selectedTab.value?.key !== tab.key) return;
      const parsed = parseDiscoveryPage(response, externalPage.value);
      externalItems.value = loadMore ? [...externalItems.value, ...parsed.items] : parsed.items;
      externalFirstItem.value = parsed.firstItem;
      externalLastItem.value = parsed.lastItem;
      externalNoMore.value = !parsed.hasMore || parsed.items.length === 0;
      externalPage.value++;
    } catch (error) {
      if (options.selectedTab.value?.key === tab.key) externalError.value = getErrorMessage(error, '栏目加载失败');
    } finally {
      externalLoading.value = false;
      if (options.selectedTab.value?.kind === 'external' && options.selectedTab.value.key !== tab.key) void fetchExternalTab(false);
    }
  }

  function openExternalEntity(entity: DiscoveryEntity) {
    const target = resolveDiscoveryRoute(entity);
    if (!target) return;
    if (target.kind === 'web') {
      void CoolapkTauriAPI.openUrl(target.target, 'internal');
      return;
    }
    const native = normalizeCoolapkRoute(target.target);
    if (native) void options.router.push(native);
    else void options.router.push({ path: '/page', query: { url: target.target, title: target.title || String(entity.title || ''), renderer: 'discovery' } });
  }

  async function fetchFeeds(isLoadMore = false) {
    if (!options.productId.value || feedsLoading.value || noMore.value) return;

    feedsLoading.value = true;
    if (!isLoadMore) feedsError.value = false;
    try {
      const sortOption = sortOptions.find((option) => option.key === currentSort.value) || sortOptions[0];
      const listType = sortOption?.listType || '';
      const kw = searchKeyword.value.trim();
      const firstItem = isLoadMore && productFeeds.value.length > 0 ? readFeedCursor(productFeeds.value[0]) : '';
      const lastItem = isLoadMore && productFeeds.value.length > 0 ? readFeedCursor(productFeeds.value[productFeeds.value.length - 1]) : '';
      let res: any;
      if (options.selectedSubId.value) {
        res = await CoolapkTauriAPI.getProductSubtabFeeds(options.productId.value, options.selectedSubId.value, page.value);
      } else if (kw) {
        const searchSort = resolveFeedSearchSort(currentSort.value);
        res = await CoolapkTauriAPI.searchByType({
          searchType: 'feed',
          query: kw,
          page: page.value,
          firstItem,
          lastItem,
          pageType: 'product_phone',
          pageParam: options.productId.value,
          feedType: searchFeedType.value,
          sort: searchSort.sort,
          isStrict: searchSort.isStrict,
        });
      } else {
        res = await CoolapkTauriAPI.getProductFeeds(options.productId.value, options.activeTab.value, page.value, listType);
      }
      const data = res?.data;
      const newFeeds = Array.isArray(data)
        ? data
        : Array.isArray(data?.entities)
          ? data.entities
          : Array.isArray(data?.rows)
            ? data.rows
            : [];

      if (newFeeds.length === 0) {
        noMore.value = true;
      } else {
        if (isLoadMore) {
          // 与其他列表一致：加载更多按实体键去重，服务端游标重复时不出现重复卡片。
          const existingKeys = new Set(productFeeds.value.map((feed: any, index: number) => getEntityKey(feed, index)));
          productFeeds.value.push(...newFeeds.filter((feed: any, index: number) => !existingKeys.has(getEntityKey(feed, productFeeds.value.length + index))));
        } else {
          productFeeds.value = newFeeds;
        }
        page.value++;
      }
    } catch (err) {
      feedsError.value = true;
      console.warn('获取产品动态失败', err);
    } finally {
      feedsLoading.value = false;
    }
  }

  function handleSortChange(key: string) {
    currentSort.value = key;
    resetFeeds();
    void fetchFeeds(false);
  }

  function handleProductSearch(payload: { keyword: string }) {
    const keyword = payload.keyword.trim();
    if (!FEED_SEARCH_SORT_OPTIONS.some((option) => option.key === currentSort.value)) {
      currentSort.value = 'default';
    }
    searchKeyword.value = keyword;
    if (!keyword) searchFeedType.value = 'all';
    resetFeeds();
    void fetchFeeds(false);
  }

  function handleProductClear() {
    searchKeyword.value = '';
    currentSort.value = 'default';
    searchFeedType.value = 'all';
    resetFeeds();
    void fetchFeeds(false);
  }

  function handleProductFeedTypeChange(feedType: string) {
    searchFeedType.value = feedType;
    if (!searchKeyword.value.trim()) return;
    resetFeeds();
    void fetchFeeds(false);
  }

  function retryFeeds() {
    noMore.value = false;
    feedsError.value = false;
    void fetchFeeds(page.value > 1);
  }

  return {
    productFeeds,
    feedsLoading,
    feedsError,
    page,
    noMore,
    currentSort,
    sortOptions,
    searchFeedType,
    searchKeyword,
    externalItems,
    externalLoading,
    externalError,
    externalNoMore,
    handleFeedDeleted,
    resetFeeds,
    fetchExternalTab,
    openExternalEntity,
    fetchFeeds,
    handleSortChange,
    handleProductSearch,
    handleProductClear,
    handleProductFeedTypeChange,
    retryFeeds,
  };
}
