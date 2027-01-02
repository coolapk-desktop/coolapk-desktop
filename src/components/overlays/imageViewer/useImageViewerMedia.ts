import { computed, ref, type ComputedRef, type Ref } from 'vue';
import { isTauri } from '@tauri-apps/api/core';
import { CoolapkTauriAPI } from '../../../api/coolapk';
import { isWebBuild } from '../../../api/runtime';
import { useSettingsStore } from '../../../stores/settings';
import { getHdImageUrl, getOriginalImageUrl, getSdrImagePreviewUrl, isHdrImageUrl, needsSdrImagePreview } from '../../../utils/image';
import { canLoadWebImageDirectly, getMemoryCachedResourceSync, getNativeImageProtocolUrl, loadImageResource, normalizeResourceUrl, preloadWebImage } from '../../../utils/resourceCache';
import { getErrorMessage } from '../../../utils/errors';
import { showToast } from '../../../utils/toast';
import { notifyImageViewerImageReady } from '../../../utils/imageViewerTransform';
import type { FeedImageItem } from '../../../utils/livePhoto';

export interface ImageSize {
  width: number;
  height: number;
}

const IMAGE_LOAD_TIMEOUT_MS = 12000;

export function itemCoverUrl(item: FeedImageItem): string {
  return item.coverUrl || item.sourceUrl;
}

/** 私信图片等走 API 接口的图片（showImage）本身即原图，不做缩略图后缀处理。 */
export function isPassThroughImageUrl(url: string): boolean {
  // 使用主机与路径字段判断私信接口，避免误判第三方 URL 中的相同字样。
  try {
    const parsed = new URL(url);
    return ['http:', 'https:'].includes(parsed.protocol) && ['api.coolapk.com', 'api2.coolapk.com'].includes(parsed.hostname);
  } catch {
    return false;
  }
}

/** 带 HDR 标记的地址优先，使用原图避免 CDN 的普通缩略图丢失增益图。 */
export function itemHdrUrl(item: FeedImageItem): string {
  if (!item.isHdr) return '';
  const hdrUrl = !isHdrImageUrl(item.sourceUrl) && isHdrImageUrl(item.coverUrl) ? item.coverUrl : item.sourceUrl;
  return getOriginalImageUrl(hdrUrl);
}

/** 该图片的原图地址。 */
export function itemOriginalUrl(item: FeedImageItem): string {
  if (item.isHdr) return itemHdrUrl(item);
  if (!item.sourceUrl) return '';
  if (isPassThroughImageUrl(item.sourceUrl)) return item.sourceUrl;
  return getOriginalImageUrl(item.sourceUrl);
}

export interface UseImageViewerMediaOptions {
  viewerData: ComputedRef<any>;
  imageItems: ComputedRef<FeedImageItem[]>;
  currentItem: ComputedRef<FeedImageItem | null>;
  currentIndex: Ref<number>;
  noImageMode: ComputedRef<boolean>;
  imageRef: Ref<HTMLImageElement | null>;
  imageSize: Ref<ImageSize | null>;
  displaySrc: Ref<string>;
  loadFailed: Ref<boolean>;
  clearLiveMedia: () => void;
  resolveCurrentLiveVideo: (force?: boolean) => Promise<void>;
}

export function useImageViewerMedia(options: UseImageViewerMediaOptions) {
  const settingsStore = useSettingsStore();

  const failedSrc = ref('');
  let loadTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  let resolveSequence = 0;

  const originalLoadedMap = ref<Record<number, boolean>>({});
  const originalLoadingMap = ref<Record<number, boolean>>({});
  const showingHdrFallback = ref(false);
  const savingOriginal = ref(false);
  let nativeHdrRequestId = 0;

  const imageReady = computed(() => Boolean(options.displaySrc.value) && !options.loadFailed.value);
  const currentHdrEnabled = computed(() => Boolean(options.currentItem.value?.isHdr && settingsStore.settings.hdrImageDisplay));
  const rawUrl = computed(() => options.currentItem.value?.sourceUrl || '');

  function usesSdrPreview(item: FeedImageItem): boolean {
    return item.isHdr && !settingsStore.settings.hdrImageDisplay && needsSdrImagePreview();
  }

  /**
   * 该图片首次显示时使用的地址，必须与 loadCurrentMedia 的选择保持一致；
   * 相邻图片预读也复用这里，避免预读与显示读到两个不同地址而白读一轮。
   */
  function itemDisplayUrl(item: FeedImageItem): string {
    const coverUrl = itemCoverUrl(item);
    if (isPassThroughImageUrl(coverUrl)) return coverUrl;
    if (usesSdrPreview(item)) return getSdrImagePreviewUrl(coverUrl, settingsStore.settings.imageQuality);
    if (item.isLivePhoto) return normalizeResourceUrl(item.sourceUrl || coverUrl);
    return getHdImageUrl(coverUrl);
  }

  const currentUrl = computed(() => {
    const item = options.currentItem.value;
    if (!item) return '';
    if (currentHdrEnabled.value) return (showingHdrFallback.value ? '' : itemHdrUrl(item)) || itemDisplayUrl(item);
    // 这一张的原图已经加载过：切回来继续显示原图，不要退回缩略图。
    if (originalLoadedMap.value[options.currentIndex.value] && !usesSdrPreview(item)) {
      const original = itemOriginalUrl(item);
      if (original) return original;
    }
    return itemDisplayUrl(item);
  });

  const originalUrl = computed(() => {
    const item = options.currentItem.value;
    return item ? itemOriginalUrl(item) : '';
  });

  const isCurrentOriginalLoaded = computed(() => Boolean(originalLoadedMap.value[options.currentIndex.value]));
  const isCurrentOriginalLoading = computed(() => Boolean(originalLoadingMap.value[options.currentIndex.value]));
  const showOriginalControl = computed(() => {
    if (currentHdrEnabled.value) return showingHdrFallback.value;
    return !isCurrentOriginalLoaded.value && (!options.currentItem.value || !usesSdrPreview(options.currentItem.value));
  });

  const nativeHdrEnabled = computed(() => {
    const item = options.currentItem.value;
    if (!options.viewerData.value || options.noImageMode.value || !item || !currentHdrEnabled.value || !isTauri() || !/android/i.test(navigator.userAgent)) return false;
    return Boolean(options.displaySrc.value) && !showingHdrFallback.value;
  });

  function setNativeHdrMode(enabled: boolean) {
    // 同一毫秒内的切图也保持请求顺序，页面重载后从当前时间继续编号。
    nativeHdrRequestId = Math.max(Date.now() * 1000, nativeHdrRequestId + 1);
    void CoolapkTauriAPI.setHdrImageViewer(nativeHdrRequestId, enabled).catch(error => console.warn('切换原生 HDR 色彩模式失败:', error));
  }

  function clearLoadTimeout() {
    if (loadTimeoutTimer !== null) {
      clearTimeout(loadTimeoutTimer);
      loadTimeoutTimer = null;
    }
  }

  function tryHdrCover(): boolean {
    const item = options.currentItem.value;
    if (!item || !currentHdrEnabled.value || showingHdrFallback.value || itemDisplayUrl(item) === currentUrl.value) return false;
    showingHdrFallback.value = true;
    void resolveImageData(currentUrl.value);
    return true;
  }

  /**
   * 挂上加载超时：被更新的解析（sequence 前进）或失败态顶掉时不命中，
   * 避免旧定时器把切换后的新图片误判成超时。
   */
  function startLoadTimeout(sequence: number) {
    clearLoadTimeout();
    loadTimeoutTimer = setTimeout(() => {
      loadTimeoutTimer = null;
      if (sequence !== resolveSequence || options.loadFailed.value || options.noImageMode.value || !options.viewerData.value) return;
      const failed = options.displaySrc.value || currentUrl.value;
      if (!failed) return;
      if (tryHdrCover()) return;
      failedSrc.value = failed;
      options.loadFailed.value = true;
      options.imageSize.value = null;
      notifyImageViewerImageReady();
      console.warn('看图器图片加载超时:', failed);
    }, IMAGE_LOAD_TIMEOUT_MS);
  }

  async function resolveImageData(url: string): Promise<boolean> {
    const sequence = ++resolveSequence;
    // 每次重新解析都清掉上一张/上一次的失败态，避免一次失败影响之后的图片。
    options.loadFailed.value = false;
    failedSrc.value = '';
    clearLoadTimeout();
    if (options.noImageMode.value) {
      options.displaySrc.value = '';
      return false;
    }
    if (!url) {
      options.displaySrc.value = '';
      return false;
    }
    if (url.startsWith('data:') || url.startsWith('blob:')) {
      options.displaySrc.value = url;
      // data:/blob: 也要等浏览器解码，解码卡住同样只能靠超时兜底。
      startLoadTimeout(sequence);
      return true;
    }
    // 命中内存缓存时同步贴回，切图不用闪一帧「正在载入高清大图」。
    const cached = getMemoryCachedResourceSync(url);
    if (cached) {
      options.displaySrc.value = cached;
      startLoadTimeout(sequence);
      return true;
    }
    const targetUrl = normalizeResourceUrl(url);
    const nativeProtocolUrl = getNativeImageProtocolUrl(targetUrl, {
      ttlDays: settingsStore.settings.cacheTtlDays,
      cacheDir: settingsStore.settings.cachePath,
      imageFallbackIp: settingsStore.settings.networkProxyUrl ? undefined : settingsStore.settings.imageFallbackIp,
    });
    if (nativeProtocolUrl) {
      options.displaySrc.value = nativeProtocolUrl;
      startLoadTimeout(sequence);
      return true;
    }
    options.displaySrc.value = '';
    if (isWebBuild && canLoadWebImageDirectly(targetUrl)) {
      const loaded = await preloadWebImage(targetUrl);
      if (sequence !== resolveSequence) return false;
      if (loaded) {
        options.displaySrc.value = targetUrl;
        return true;
      }
    }
    try {
      const dataUrl = await loadImageResource(url, CoolapkTauriAPI.getImageDataUrl);
      if (sequence !== resolveSequence) return false;
      options.displaySrc.value = dataUrl;
      startLoadTimeout(sequence);
      return true;
    } catch (err) {
      if (sequence !== resolveSequence) return false;
      if (tryHdrCover()) return false;
      console.warn('看图器加载图片失败:', err);
      options.displaySrc.value = url; // 备用回退直接使用原 url
      startLoadTimeout(sequence);
      return false;
    }
  }

  /** <img> 加载失败：进入显式失败态并给出重试入口，不再把坏图留在画面上。 */
  function handleImageError(event: Event) {
    const image = options.imageRef.value;
    // 换图或重试时旧节点可能晚到一步派发 error，不能覆盖新的结果。
    if (!image || event.target !== image) return;
    // 无图模式下查看器整体隐藏，失败态与它互不覆盖。
    if (options.noImageMode.value) return;
    if (tryHdrCover()) return;
    clearLoadTimeout();
    failedSrc.value = options.displaySrc.value;
    options.loadFailed.value = true;
    options.imageSize.value = null;
    notifyImageViewerImageReady();
    console.warn('看图器图片加载失败:', failedSrc.value);
  }

  async function loadOriginal() {
    if (options.noImageMode.value) return;
    if (currentHdrEnabled.value) {
      showingHdrFallback.value = false;
      await resolveImageData(currentUrl.value);
      return;
    }
    const idx = options.currentIndex.value;
    const itemSourceUrl = rawUrl.value;
    const url = originalUrl.value;

    // 没有原图地址（接口本身只给缩略图）时退回当前显示地址，避免切图后空着。
    if (!itemSourceUrl || !url) {
      if (currentUrl.value) await resolveImageData(currentUrl.value);
      return;
    }

    // 不再用 originalLoadingMap 拦截"同一张图正在加载"：同一地址的并发请求由
    // resourceCache 合并，而拦截会让「切走再切回」跳过加载，画面停在上一次的结果。
    originalLoadingMap.value = { ...originalLoadingMap.value, [idx]: true };
    try {
      const loaded = await resolveImageData(url);
      if (
        loaded
        && idx === options.currentIndex.value
        && options.currentItem.value?.sourceUrl === itemSourceUrl
      ) {
        originalLoadedMap.value = { ...originalLoadedMap.value, [idx]: true };
      }
    } finally {
      // 无论成功、失败还是被切图顶掉都要释放标记：只按"当前是否还是这张图"
      // 清理会让被切走的那张永久停在加载中，之后切回来既不重新加载也不更新画面。
      originalLoadingMap.value = { ...originalLoadingMap.value, [idx]: false };
    }
  }

  /**
   * 失败态重试：当前变体是显示地址（HD/封面后缀）且与原图地址不同时，
   * 改试原图地址做变体回退，不再反复请求同一个死链（R3-3.1）。
   * 回退后仍失败时保持失败态，重试按钮可继续点击（再次尝试当前候选）。
   */
  async function retryLoadCurrentImage() {
    if (currentHdrEnabled.value) {
      await loadOriginal();
      return;
    }
    const failed = failedSrc.value || currentUrl.value;
    options.loadFailed.value = false;
    failedSrc.value = '';
    options.imageSize.value = null;
    options.displaySrc.value = '';
    if (!failed) return;
    const original = options.currentItem.value && usesSdrPreview(options.currentItem.value) ? '' : originalUrl.value;
    const isDataOrBlob = /^(?:data:|blob:)/.test(failed);
    const url = !isDataOrBlob && original && original !== failed ? original : failed;
    await resolveImageData(url);
  }

  function clearMediaForNoImageMode() {
    resolveSequence += 1;
    clearLoadTimeout();
    options.displaySrc.value = '';
    options.loadFailed.value = false;
    failedSrc.value = '';
    originalLoadedMap.value = {};
    originalLoadingMap.value = {};
    options.clearLiveMedia();
  }

  function loadCurrentImage() {
    const item = options.currentItem.value;
    if (!item || options.noImageMode.value) return;
    showingHdrFallback.value = false;
    if (!currentHdrEnabled.value && !usesSdrPreview(item) && settingsStore.settings.autoLoadOriginalImage && originalUrl.value) {
      void loadOriginal();
    } else if (currentUrl.value) {
      void resolveImageData(currentUrl.value);
    }
  }

  /**
   * 预读左右相邻图片：切图时直接用缓存出图，不必等一次完整的原图下载。
   * 这里只做预热，不参与 displaySrc；同一地址的并发请求由 resourceCache 合并。
   */
  function prefetchAdjacentImages() {
    if (isWebBuild || options.noImageMode.value) return;
    const items = options.imageItems.value;
    if (items.length < 2) return;
    const prefetchOriginal = settingsStore.settings.autoLoadOriginalImage;
    for (const offset of [-1, 1]) {
      const item = items[options.currentIndex.value + offset];
      if (!item || (item.isHdr && settingsStore.settings.hdrImageDisplay && !prefetchOriginal)) continue;
      const url = (prefetchOriginal && !usesSdrPreview(item) ? itemOriginalUrl(item) : '') || itemDisplayUrl(item);
      if (!url || url.startsWith('data:') || url.startsWith('blob:')) continue;
      const nativeProtocolUrl = getNativeImageProtocolUrl(url, {
        ttlDays: settingsStore.settings.cacheTtlDays,
        cacheDir: settingsStore.settings.cachePath,
        imageFallbackIp: settingsStore.settings.networkProxyUrl ? undefined : settingsStore.settings.imageFallbackIp,
      });
      if (nativeProtocolUrl) {
        const preloader = new Image();
        preloader.decoding = 'async';
        preloader.src = nativeProtocolUrl;
        continue;
      }
      void loadImageResource(url, CoolapkTauriAPI.getImageDataUrl).catch(() => undefined);
    }
  }

  function loadCurrentMedia() {
    if (options.noImageMode.value) {
      clearMediaForNoImageMode();
      return;
    }
    loadCurrentImage();
    void options.resolveCurrentLiveVideo();
    prefetchAdjacentImages();
  }

  async function copyLink() {
    // 复制图片原始链接（原图地址或接口给的 sourceUrl），不外传带尺寸后缀的显示地址（R3-3.2）。
    const url = originalUrl.value || rawUrl.value || currentUrl.value;
    if (!url) {
      showToast('该图没有可复制的链接', 'warning');
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      showToast('已复制链接', 'success');
    } catch {
      showToast('复制失败，请检查剪贴板权限', 'error');
    }
  }

  /** 保存原图入口的可用性与提示，避免点击后静默返回。 */
  const canSaveOriginal = computed(() => Boolean(originalUrl.value) && !options.loadFailed.value);
  const saveOriginalTitle = computed(() => {
    if (!originalUrl.value) return '该图没有原图';
    if (savingOriginal.value) return '正在保存…';
    if (options.loadFailed.value) return '图片加载失败，无法保存';
    return '保存原图';
  });

  async function saveOriginal() {
    if (!originalUrl.value || savingOriginal.value || options.loadFailed.value) return;
    savingOriginal.value = true;
    try {
      const path = await CoolapkTauriAPI.saveImage(
        originalUrl.value,
        settingsStore.settings.downloadPath,
        currentUrl.value === originalUrl.value && /^(?:data:|blob:)/.test(options.displaySrc.value) ? options.displaySrc.value : undefined,
      );
      showToast(`原图已保存：${path}`, 'success', 3000);
    } catch (error) {
      showToast(getErrorMessage(error, '保存原图失败'), 'error', 3000);
    } finally {
      savingOriginal.value = false;
    }
  }

  return {
    failedSrc,
    imageReady,
    originalLoadedMap,
    originalLoadingMap,
    showingHdrFallback,
    savingOriginal,
    currentHdrEnabled,
    rawUrl,
    currentUrl,
    originalUrl,
    isCurrentOriginalLoaded,
    isCurrentOriginalLoading,
    showOriginalControl,
    nativeHdrEnabled,
    canSaveOriginal,
    saveOriginalTitle,
    setNativeHdrMode,
    resolveImageData,
    clearLoadTimeout,
    handleImageError,
    retryLoadCurrentImage,
    clearMediaForNoImageMode,
    loadCurrentImage,
    loadCurrentMedia,
    loadOriginal,
    copyLink,
    saveOriginal,
  };
}
