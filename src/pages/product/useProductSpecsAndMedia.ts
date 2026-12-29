import { ref, type Ref } from 'vue';
import type { Router } from 'vue-router';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useAppStore } from '../../stores/app';
import { showToast } from '../../utils/toast';
import { getErrorMessage } from '../../utils/errors';
import { getHdImageUrl } from '../../utils/image';
import { captureImageViewerAnchor } from '../../utils/imageViewerTransform';
import type { ProductConfig, ProductMedia } from '../../types/product';

export const PRODUCT_MEDIA_FILTERS = [
  { key: 'image', label: '图片' },
  { key: 'video', label: '视频' },
  { key: 'recommend', label: '推荐' },
];

export function isVideo(item: ProductMedia): boolean {
  return String(item.type).toLowerCase() === 'video';
}

export function mediaTypeText(item: ProductMedia): string {
  return isVideo(item) ? '产品视频' : '产品图片';
}

export function parseMediaInfo(value: unknown): Record<string, any> | null {
  if (!value) return null;
  if (typeof value === 'object' && !Array.isArray(value)) return value as Record<string, any>;
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, any> : null;
  } catch {
    return null;
  }
}

export function mediaThumb(item: ProductMedia): string {
  if (isVideo(item)) {
    const info = parseMediaInfo(item.media_info);
    const cover = info?.cover_url || info?.coverUrl || info?.pic || item.pic || '';
    return getHdImageUrl(cover || item.url || '');
  }
  return getHdImageUrl(item.url || item.pic || '');
}

export function imageUrlOf(item: ProductMedia): string {
  return item.url || item.pic || '';
}

export interface UseProductSpecsAndMediaOptions {
  router: Router;
  productId: Ref<string>;
  productDetail: Ref<any>;
  requireLogin: () => boolean;
}

export function useProductSpecsAndMedia(options: UseProductSpecsAndMediaOptions) {
  const appStore = useAppStore();

  // ===== 参数 / 配置 =====
  const configList = ref<ProductConfig[]>([]);
  const selectedConfigId = ref('');
  const selectedConfig = ref<ProductConfig | null>(null);
  const configLoading = ref(false);
  const comparePending = ref(false);
  const serverComparePending = ref(false);
  const compareSelected = ref<string[]>([]);

  async function loadConfigDetail(configId: string) {
    try {
      const res = await CoolapkTauriAPI.getProductConfig(configId);
      // 竞态保护：快速连续切换配置时，先发且较慢的响应不得覆盖后选中的配置。
      if (configId !== selectedConfigId.value) return;
      if (res?.data && typeof res.data === 'object') {
        selectedConfig.value = res.data;
      }
    } catch (err) {
      console.warn('加载配置详情失败', err);
    }
  }

  async function fetchConfigs() {
    if (configLoading.value) return;
    configLoading.value = true;
    try {
      const rows = Array.isArray(options.productDetail.value?.configRows) ? options.productDetail.value.configRows : [];
      configList.value = rows.filter((row: any) => row && (row.id !== undefined && row.id !== null));
      if (configList.value.length > 0) {
        const firstId = String(configList.value[0].id);
        selectedConfigId.value = firstId;
        await loadConfigDetail(firstId);
      } else {
        selectedConfig.value = null;
      }
    } catch (err) {
      console.warn('加载产品配置失败', err);
    } finally {
      configLoading.value = false;
    }
  }

  async function selectConfig(configId: string) {
    selectedConfigId.value = configId;
    await loadConfigDetail(configId);
  }

  function toggleCompareSelected(configId: string) {
    const index = compareSelected.value.indexOf(configId);
    if (index >= 0) {
      compareSelected.value.splice(index, 1);
    } else {
      compareSelected.value.push(configId);
    }
  }

  async function toggleServerCompare(configId: string) {
    if (!options.requireLogin() || serverComparePending.value) return;
    serverComparePending.value = true;
    try {
      if (String(configList.value.find((item) => String(item.id) === configId)?.is_add_compare) === '1') {
        await CoolapkTauriAPI.removeConfigCompare(configId);
        showToast('已从服务端对比列表移除', 'success');
      } else {
        await CoolapkTauriAPI.addConfigCompare(configId);
        showToast('已加入服务端对比列表', 'success');
      }
      const index = configList.value.findIndex((item) => String(item.id) === configId);
      if (index >= 0) {
        const current = String(configList.value[index].is_add_compare);
        configList.value = [...configList.value];
        configList.value[index] = { ...configList.value[index], is_add_compare: current === '1' ? 0 : 1 };
      }
    } catch (err) {
      showToast(getErrorMessage(err, '操作失败'), 'error');
    } finally {
      serverComparePending.value = false;
    }
  }

  function goCompare() {
    const ids = compareSelected.value.filter(Boolean);
    if (ids.length < 2) return;
    void options.router.push({
      path: '/product-compare',
      query: {
        ids: ids.join(','),
        productIds: ids.map(() => options.productId.value).join(','),
      },
    });
  }

  // ===== 媒体 =====
  const mediaFilters = PRODUCT_MEDIA_FILTERS;
  const activeMediaFilter = ref('image');
  const mediaList = ref<ProductMedia[]>([]);
  const mediaLoading = ref(false);
  const mediaError = ref(false);
  const mediaNoMore = ref(false);
  const mediaPage = ref(1);

  async function fetchMedia(isLoadMore = false) {
    if (!options.productId.value || mediaLoading.value || mediaNoMore.value) return;
    mediaLoading.value = true;
    if (!isLoadMore) mediaError.value = false;
    try {
      const mediaType = activeMediaFilter.value === 'recommend' ? 'image' : activeMediaFilter.value;
      const isRecommend = activeMediaFilter.value === 'recommend' ? 1 : 0;
      const res = await CoolapkTauriAPI.getProductMediaList(options.productId.value, mediaType, isRecommend, mediaPage.value);
      const newItems = (res && res.data && Array.isArray(res.data)) ? res.data : [];
      if (newItems.length === 0) {
        mediaNoMore.value = true;
      } else {
        mediaList.value = isLoadMore ? [...mediaList.value, ...newItems] : newItems;
        mediaPage.value++;
      }
    } catch (err) {
      mediaError.value = true;
      console.warn('获取产品媒体失败', err);
    } finally {
      mediaLoading.value = false;
    }
  }

  async function selectMediaFilter(key: string) {
    activeMediaFilter.value = key;
    mediaPage.value = 1;
    mediaNoMore.value = false;
    mediaError.value = false;
    mediaList.value = [];
    await fetchMedia();
  }

  function openMedia(index: number, event?: MouseEvent) {
    const clickedItem = mediaList.value[index];
    if (!clickedItem) return;
    const clickedUrl = imageUrlOf(clickedItem);
    if (!isVideo(clickedItem) && clickedUrl) {
      const imageItems = mediaList.value.filter((item) => !isVideo(item) && Boolean(imageUrlOf(item)));
      const targetIndex = imageItems.indexOf(clickedItem);
      if (targetIndex >= 0) {
        const urls = imageItems.map((item) => imageUrlOf(item));
        const sourceEl = event?.currentTarget instanceof HTMLElement ? event.currentTarget : null;
        captureImageViewerAnchor(sourceEl, urls[targetIndex] || '');
        appStore.openImageViewer(urls, targetIndex);
      }
    } else if (clickedUrl) {
      void CoolapkTauriAPI.openUrl(clickedUrl, 'system');
    }
  }

  return {
    configList,
    selectedConfigId,
    selectedConfig,
    configLoading,
    comparePending,
    serverComparePending,
    compareSelected,
    fetchConfigs,
    selectConfig,
    toggleCompareSelected,
    toggleServerCompare,
    goCompare,
    mediaFilters,
    activeMediaFilter,
    mediaList,
    mediaLoading,
    mediaError,
    mediaNoMore,
    mediaPage,
    selectMediaFilter,
    fetchMedia,
    openMedia,
  };
}
