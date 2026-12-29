import { computed, ref, watch, type Ref } from 'vue';
import type { RouteLocationNormalizedLoaded, Router } from 'vue-router';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { triggerHapticFeedback } from '../../utils/haptics';
import { useAuthStore } from '../../stores/auth';
import { showToast } from '../../utils/toast';
import { getErrorMessage } from '../../utils/errors';
import { productTabs } from '../../utils/productTabs';

export function getRequestedTab(value: unknown): string {
  const requested = String(value || '');
  return /^[a-zA-Z0-9:_-]+$/.test(requested) ? requested : 'feed';
}

export function formatCount(value: number | string) {
  const count = Number(value);
  if (!Number.isFinite(count)) return '0';
  if (count >= 10000) return `${(count / 10000).toFixed(1)}万`;
  if (count >= 1000) return `${(count / 1000).toFixed(1)}k`;
  return String(count);
}

export interface UseProductHeaderActionsOptions {
  route: RouteLocationNormalizedLoaded;
  router: Router;
  productId: Ref<string>;
  productDetail: Ref<any>;
  activeTab: Ref<string>;
  buyChecked: Ref<boolean>;
  isFeedEmptyAndIdle: () => boolean;
  isExternalEmptyAndIdle: () => boolean;
  selectTab: (key: string) => void;
  loadActiveTab: () => void;
}

export function useProductHeaderActions(options: UseProductHeaderActionsOptions) {
  const authStore = useAuthStore();

  const headerLoading = ref(false);
  const headerError = ref(false);
  const wishPending = ref(false);
  const followPending = ref(false);
  const followersOpen = ref(false);

  const productTabsRef = ref<HTMLElement | null>(null);
  const productTabsDragging = ref(false);
  let productTabsPointerStartX = 0;
  let productTabsScrollStartX = 0;
  let productTabsPointerId: number | null = null;
  let productTabsDidDrag = false;

  const allTabs = computed(() => productTabs(options.productId.value, options.productDetail.value?.tabList));
  const selectedTab = computed(() => allTabs.value.find((tab) => tab.key === options.activeTab.value));
  const selectedSubId = computed(() => options.activeTab.value.match(/^subtab:(\d+)$/)?.[1] || '');
  const isFeedTab = computed(() => selectedTab.value?.kind === 'feed' || (!options.productDetail.value && options.activeTab.value === 'feed'));

  const productLogo = computed(() => {
    if (!options.productDetail.value) return '';
    return options.productDetail.value.logo
      || options.productDetail.value.product_logo
      || options.productDetail.value.pic
      || options.productDetail.value.icon
      || '';
  });

  const productTitle = computed(() => {
    if (!options.productDetail.value) return options.productId.value;
    return options.productDetail.value.title
      || options.productDetail.value.index_title
      || options.productDetail.value.alias_title
      || options.productDetail.value.name
      || options.productId.value;
  });

  const productScore = computed(() => Number(options.productDetail.value?.owner_star_average_score || options.productDetail.value?.rating_average_score || 0));
  const productSpecs = computed(() => Array.isArray(options.productDetail.value?.product_specs)
    ? options.productDetail.value.product_specs.map(String).filter(Boolean) : []);
  const productRatingSpecs = computed(() => {
    const items = options.productDetail.value?.rating_item_info;
    if (!Array.isArray(items)) return [];
    return items.map((item: any) => ({ name: String(item.name || ''), score: Number(item.owner_average_score || item.average_score || 0) }))
      .filter((item) => item.name && item.score > 0);
  });

  const productDescription = computed(() => {
    if (!options.productDetail.value) return '';
    return options.productDetail.value.description
      || options.productDetail.value.device_info
      || options.productDetail.value.subTitle
      || '';
  });

  const isWished = computed(() => (
    options.productDetail.value?.userAction?.wish === 1 || options.productDetail.value?.userAction?.wish === true
  ));
  const isFollowing = computed(() => (
    options.productDetail.value?.userAction?.follow === 1 || options.productDetail.value?.userAction?.follow === true
  ));
  const isBought = computed(() => (
    options.productDetail.value?.userAction?.buy === 1 || options.productDetail.value?.userAction?.buy === true
  ));
  const myRating = computed(() => {
    const raw = options.productDetail.value?.userAction?.rating;
    const num = Number(raw ?? 0);
    return Number.isFinite(num) && num > 0 ? Math.max(1, Math.min(5, Math.round(num))) : 0;
  });
  const myRatingFeedId = computed(() => {
    const feed = options.productDetail.value?.ratingFeed || options.productDetail.value?.rating_feed;
    const direct = feed?.id || feed?.feedId;
    if (direct) return String(direct);
    const url = String(options.productDetail.value?.userAction?.ratingFeedUrl || '');
    return url.match(/\/feed\/(\d+)/)?.[1] || '';
  });

  const followersTarget = computed(() => String(options.productDetail.value?.id || options.productId.value || '').match(/^[1-9]\d*$/)?.[0] || '');
  watch(options.productId, () => { followersOpen.value = false; });

  function requireLogin(): boolean {
    if (authStore.isLoggedIn) return true;
    authStore.openLoginModal();
    return false;
  }

  let headerRequestSeq = 0;

  async function fetchProductHeader(preserveContent = false) {
    const requestedId = options.productId.value;
    if (!requestedId) return;
    const reqSeq = ++headerRequestSeq;
    headerLoading.value = true;
    headerError.value = false;
    // 下拉时保留正文，避免子栏目卸载及重复加载。
    if (!preserveContent) options.productDetail.value = null;
    try {
      const res = await CoolapkTauriAPI.getProductDetail(requestedId);
      if (reqSeq !== headerRequestSeq || options.productId.value !== requestedId) return;
      if (res?.data && typeof res.data === 'object') {
        options.productDetail.value = res.data;
        options.buyChecked.value = isBought.value;
        if (preserveContent && allTabs.value.some((tab) => tab.key === options.activeTab.value)) return;
        const requested = String(options.route.query.tab || '');
        const preferred = allTabs.value.find((tab) => tab.key === requested)?.key
          || allTabs.value.find((tab) => tab.key === options.activeTab.value)?.key
          || allTabs.value.find((tab) => tab.key === (res.data.selectedTab === 'main' ? 'config' : res.data.selectedTab))?.key
          || allTabs.value[0]?.key;
        if (preferred && preferred !== options.activeTab.value) options.selectTab(preferred);
        else if (selectedTab.value?.kind === 'feed' && options.isFeedEmptyAndIdle()) options.loadActiveTab();
        else if (selectedTab.value?.kind === 'external' && options.isExternalEmptyAndIdle()) options.loadActiveTab();
      } else {
        headerError.value = true;
      }
    } catch (err) {
      if (reqSeq !== headerRequestSeq || options.productId.value !== requestedId) return;
      headerError.value = true;
      console.warn('获取产品详情失败', err);
    } finally {
      if (reqSeq === headerRequestSeq) headerLoading.value = false;
    }
  }

  async function toggleWish() {
    if (!requireLogin() || wishPending.value) return;
    const target = !isWished.value;
    triggerHapticFeedback(target ? 'medium' : 'light');
    wishPending.value = true;
    try {
      await CoolapkTauriAPI.changeProductWishStatus(options.productId.value, target ? 1 : 0);
      if (options.productDetail.value) {
        options.productDetail.value.userAction = {
          ...(options.productDetail.value.userAction || {}),
          wish: target ? 1 : 0,
        };
        window.dispatchEvent(new CustomEvent('coolapk-product-event', { detail: { productId: options.productId.value, wished: target, wish: target ? 1 : 0, userAction: options.productDetail.value.userAction } }));
      }
      showToast(target ? '已加入想要清单' : '已从想要清单移除', 'success');
    } catch (err) {
      showToast(getErrorMessage(err, '操作失败'), 'error');
    } finally {
      wishPending.value = false;
    }
  }

  async function toggleFollow() {
    if (!requireLogin() || followPending.value) return;
    const target = !isFollowing.value;
    triggerHapticFeedback(target ? 'medium' : 'light');
    followPending.value = true;
    try {
      await CoolapkTauriAPI.changeProductFollowStatus(options.productId.value, target ? 1 : 0);
      if (options.productDetail.value) {
        options.productDetail.value.userAction = { ...(options.productDetail.value.userAction || {}), follow: target ? 1 : 0 };
        window.dispatchEvent(new CustomEvent('coolapk-product-event', { detail: { productId: options.productId.value, follow: target ? 1 : 0, userAction: options.productDetail.value.userAction } }));
      }
      showToast(target ? '已关注产品' : '已取消关注', 'success');
    } catch (err) {
      showToast(getErrorMessage(err, '操作失败'), 'error');
    } finally {
      followPending.value = false;
    }
  }

  function handleProductTabWheel(event: WheelEvent) {
    const tabs = event.currentTarget as HTMLElement;
    if (tabs.scrollWidth <= tabs.clientWidth) return;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (delta === 0) return;
    event.preventDefault();
    tabs.scrollLeft += delta;
  }

  function startProductTabDrag(event: PointerEvent) {
    const tabs = event.currentTarget as HTMLElement;
    if (event.button !== 0 || tabs.scrollWidth <= tabs.clientWidth) return;
    productTabsPointerId = event.pointerId;
    productTabsPointerStartX = event.clientX;
    productTabsScrollStartX = tabs.scrollLeft;
    productTabsDidDrag = false;
  }

  function moveProductTabDrag(event: PointerEvent) {
    if (productTabsPointerId !== event.pointerId || !productTabsRef.value) return;
    const delta = event.clientX - productTabsPointerStartX;
    if (!productTabsDidDrag && Math.abs(delta) < 4) return;
    if (!productTabsDidDrag) {
      productTabsDidDrag = true;
      productTabsDragging.value = true;
      productTabsRef.value.setPointerCapture(event.pointerId);
    }
    event.preventDefault();
    productTabsRef.value.scrollLeft = productTabsScrollStartX - delta;
  }

  function endProductTabDrag(event: PointerEvent) {
    if (productTabsPointerId !== event.pointerId) return;
    productTabsPointerId = null;
    productTabsDragging.value = false;
  }

  function cancelClickAfterTabDrag(event: MouseEvent) {
    if (!productTabsDidDrag) return;
    event.preventDefault();
    event.stopPropagation();
    productTabsDidDrag = false;
  }

  return {
    headerLoading,
    headerError,
    wishPending,
    followPending,
    followersOpen,
    productTabsRef,
    productTabsDragging,
    allTabs,
    selectedTab,
    selectedSubId,
    isFeedTab,
    productLogo,
    productTitle,
    productScore,
    productSpecs,
    productRatingSpecs,
    productDescription,
    isWished,
    isFollowing,
    isBought,
    myRating,
    myRatingFeedId,
    followersTarget,
    requireLogin,
    fetchProductHeader,
    toggleWish,
    toggleFollow,
    handleProductTabWheel,
    startProductTabDrag,
    moveProductTabDrag,
    endProductTabDrag,
    cancelClickAfterTabDrag,
  };
}
