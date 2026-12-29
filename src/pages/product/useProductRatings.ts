import { computed, nextTick, ref, type ComputedRef, type Ref } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { triggerHapticFeedback } from '../../utils/haptics';
import { useAuthStore } from '../../stores/auth';
import { showToast } from '../../utils/toast';
import { getErrorMessage } from '../../utils/errors';
import type { RatingChartPeriods } from '../../types/product';
import type { ProductTab } from '../../utils/productTabs';
import { productRatingRows, productRatingSortOptions, type ProductRatingSortOption } from '../../utils/productRatingSort';
import { readFeedCursor } from './useProductFeedsAndExternal';

export const RATING_LIST_FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'owner', label: '机主' },
];

export interface UseProductRatingsOptions {
  productId: Ref<string>;
  productDetail: Ref<any>;
  allTabs: ComputedRef<ProductTab[]>;
  buyChecked: Ref<boolean>;
  requireLogin: () => boolean;
  selectTab: (key: string) => void;
}

export function useProductRatings(options: UseProductRatingsOptions) {
  const authStore = useAuthStore();

  const ratingPending = ref(false);
  const selectedRating = ref(0);
  const ratingMessage = ref('');
  const ratingChartPeriods = ref<RatingChartPeriods | null>(null);
  const ratingChartRef = ref<HTMLElement | null>(null);
  const chartLoading = ref(false);
  const chartError = ref(false);
  const ratings = ref<any[]>([]);
  const ratingsLoading = ref(false);
  const ratingsError = ref(false);
  const ratingsNoMore = ref(false);
  const ratingsPage = ref(1);
  const ratingSortOptions = ref<ProductRatingSortOption[]>([]);
  const activeRatingSortUrl = ref('');
  const ratingFirstItem = ref('');
  const ratingLastItem = ref('');
  const showRatingComposer = ref(false);
  const ratingListFilters = RATING_LIST_FILTERS;
  const summaryAudience = ref('all');

  const ratingSummary = computed(() => {
    const data = options.productDetail.value || {};
    const owner = summaryAudience.value === 'owner';
    const prefix = owner ? 'owner_' : '';
    const counts = [5, 4, 3, 2, 1].map((star) => ({ star, count: Number(data[`${prefix}star_${star}_count`] || 0) }));
    const total = Number(data[`${prefix}star_total_count`] || data[owner ? 'owner_rating_total_num' : 'rating_total_num'] || 0);
    const rawScore = owner
      ? Number(data.owner_star_average_score || 0)
      : Number(data.star_average_score || data.rating_average_score || 0);
    const score = rawScore <= 5 ? rawScore * 2 : rawScore;
    const recentPrefix = owner ? 'recent_30_days_owner_' : 'recent_30_days_';
    const rawRecentScore = Number(data[`${recentPrefix}star_average_score`] || 0);
    const rawRate = data[`${recentPrefix}goods_percent`];
    return {
      total,
      score,
      stars: counts.map((item) => ({ ...item, percent: total > 0 ? item.count / total * 100 : 0 })),
      recentCount: Number(data[`${recentPrefix}star_total_count`] || 0),
      recentScore: rawRecentScore <= 5 ? rawRecentScore * 2 : rawRecentScore,
      positiveRate: rawRate === undefined || rawRate === null ? null : Math.round(Number(rawRate) <= 1 ? Number(rawRate) * 100 : Number(rawRate)),
    };
  });

  const ratingDimensions = computed(() => {
    const items = options.productDetail.value?.rating_item_info;
    if (!Array.isArray(items)) return [];
    return items.map((item: any) => ({
      name: String(item.name || ''),
      score: Number(summaryAudience.value === 'owner' ? item.owner_average_score : item.average_score),
    })).filter((item) => item.name && Number.isFinite(item.score) && item.score > 0);
  });

  async function setMyRating(star: number) {
    if (ratingPending.value) return;
    triggerHapticFeedback('selection');
    selectedRating.value = star;
  }

  function resetRatings() {
    ratingsPage.value = 1;
    ratingsNoMore.value = false;
    ratingsError.value = false;
    ratings.value = [];
    ratingFirstItem.value = '';
    ratingLastItem.value = '';
  }

  async function fetchRatingChart() {
    if (!options.productId.value || chartLoading.value) return;
    chartLoading.value = true;
    chartError.value = false;
    try {
      const res = await CoolapkTauriAPI.getProductRatingChart(options.productId.value);
      if (res?.data && typeof res.data === 'object') {
        ratingChartPeriods.value = res.data;
      } else {
        chartError.value = true;
      }
    } catch (err) {
      chartError.value = true;
      console.warn('获取评分趋势失败', err);
    } finally {
      chartLoading.value = false;
    }
  }

  async function fetchRatings(isLoadMore = false) {
    const url = activeRatingSortUrl.value || options.allTabs.value.find((tab) => tab.key === 'rating')?.url;
    if (!options.productId.value || !url || ratingsLoading.value || ratingsNoMore.value) return;
    ratingsLoading.value = true;
    if (!isLoadMore) ratingsError.value = false;
    try {
      const res = await CoolapkTauriAPI.getDiscoveryPageData({
        url,
        title: '点评',
        page: ratingsPage.value,
        firstItem: isLoadMore ? ratingFirstItem.value : '',
        lastItem: isLoadMore ? ratingLastItem.value : '',
      });
      const sortOpts = productRatingSortOptions(options.productId.value, res);
      if (sortOpts.length) {
        ratingSortOptions.value = sortOpts;
        if (!activeRatingSortUrl.value) activeRatingSortUrl.value = sortOpts[0].url;
      }
      const newItems = productRatingRows(res);
      ratings.value = isLoadMore ? [...ratings.value, ...newItems] : newItems;
      // 点评排序接口未提供 hasMore；不足 20 条也可能还有下一页（差评列表已验证如此）。
      ratingsNoMore.value = newItems.length === 0;
      if (newItems.length) {
        ratingFirstItem.value = readFeedCursor(ratings.value[0]);
        ratingLastItem.value = readFeedCursor(ratings.value[ratings.value.length - 1]);
        ratingsPage.value++;
      }
    } catch (err) {
      ratingsError.value = true;
      console.warn('获取用户评分失败', err);
    } finally {
      ratingsLoading.value = false;
    }
  }

  async function submitRating() {
    if (!options.requireLogin() || ratingPending.value || selectedRating.value === 0) return;
    ratingPending.value = true;
    try {
      const result = await CoolapkTauriAPI.createProductRating(options.productId.value, selectedRating.value, ratingMessage.value, options.buyChecked.value);
      if (options.productDetail.value) {
        if (result?.data?.id) options.productDetail.value.ratingFeed = result.data;
        options.productDetail.value.userAction = {
          ...(options.productDetail.value.userAction || {}),
          rating: selectedRating.value,
          buy: options.buyChecked.value ? 1 : options.productDetail.value.userAction?.buy,
        };
      }
      ratingMessage.value = '';
      showRatingComposer.value = false;
      showToast('点评已发布', 'success');
      resetRatings();
      void fetchRatings();
      void fetchRatingChart();
    } catch (err) {
      showToast(getErrorMessage(err, '发布点评失败'), 'error');
    } finally {
      ratingPending.value = false;
    }
  }

  async function selectRatingSort(url: string) {
    if (!ratingSortOptions.value.some((option) => option.url === url) || activeRatingSortUrl.value === url) return;
    activeRatingSortUrl.value = url;
    resetRatings();
    await nextTick();
    ratingChartRef.value?.scrollIntoView({ block: 'start', behavior: 'auto' });
    void fetchRatings();
  }

  function openRatingComposer() {
    options.selectTab('rating');
    if (!authStore.isLoggedIn) {
      authStore.openLoginModal();
      return;
    }
    showRatingComposer.value = true;
  }

  return {
    ratingPending,
    selectedRating,
    ratingMessage,
    ratingChartPeriods,
    ratingChartRef,
    chartLoading,
    chartError,
    ratings,
    ratingsLoading,
    ratingsError,
    ratingsNoMore,
    ratingsPage,
    ratingSortOptions,
    activeRatingSortUrl,
    ratingFirstItem,
    ratingLastItem,
    showRatingComposer,
    ratingListFilters,
    summaryAudience,
    ratingSummary,
    ratingDimensions,
    setMyRating,
    submitRating,
    fetchRatingChart,
    fetchRatings,
    resetRatings,
    selectRatingSort,
    openRatingComposer,
  };
}
