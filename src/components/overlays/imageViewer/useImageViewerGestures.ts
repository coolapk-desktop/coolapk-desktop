import { computed, nextTick, ref, watch, type ComputedRef, type Ref } from 'vue';
import { useAppStore } from '../../../stores/app';
import { useSettingsStore } from '../../../stores/settings';
import { getMemoryCachedResourceSync } from '../../../utils/resourceCache';
import { isTouchMobilePlatform } from '../../../utils/platform';
import { normalizeFeedImageItems, type FeedImageItem } from '../../../utils/livePhoto';
import {
  consumePendingImageViewerAnchor,
  findMatchingImageThumb,
  notifyImageViewerImageReady,
  runImageViewerEnterMorph,
  runImageViewerLeaveMorph,
  type ImageMorphRect,
} from '../../../utils/imageViewerTransform';
import type { ImageSize } from './useImageViewerMedia';

export interface SlideGhost {
  src: string;
  offsetX: number;
  scale: number;
  rotation: number;
  imageStyle: Record<string, string>;
}

const SLIDE_DURATION_MS = 280;
const SWIPE_SWITCH_DISTANCE = 56;
const SWIPE_CLOSE_DISTANCE = 120;
const SWIPE_AXIS_LOCK_RATIO = 1.15;
const SWIPE_EDGE_RESISTANCE = 0.28;
const BACKDROP_TAP_GUARD_MS = 400;
// 触摸端双击判定窗口；与 utils/homeTab 的 360ms 取值保持同一量级。
const DOUBLE_TAP_MS = 300;
const PINCH_MIN_SCALE = 0.3;

export interface UseImageViewerGesturesOptions {
  viewerData: ComputedRef<any>;
  currentItem: ComputedRef<FeedImageItem | null>;
  currentIndex: Ref<number>;
  totalCount: ComputedRef<number>;
  noImageMode: ComputedRef<boolean>;
  mobileLayout: Ref<boolean>;
  stageRef: Ref<HTMLElement | null>;
  imageRef: Ref<HTMLImageElement | null>;
  imageSize: Ref<ImageSize | null>;
  displaySrc: Ref<string>;
  loadFailed: Ref<boolean>;
  imageReady: ComputedRef<boolean>;
  currentUrl: ComputedRef<string>;
  originalUrl: ComputedRef<string>;
  slideGhost: Ref<SlideGhost | null>;
  clearLoadTimeout: () => void;
}

export function useImageViewerGestures(options: UseImageViewerGesturesOptions) {
  const appStore = useAppStore();
  const settingsStore = useSettingsStore();

  const scale = ref(1);
  const rotation = ref(0);
  const translateX = ref(0);
  const translateY = ref(0);
  const isDragging = ref(false);
  // 触摸横滑时的实时位移（仅缩放比例为 1 时使用），松手后归零。
  const swipeOffsetX = ref(0);
  // 触摸下滑关闭时的实时位移，松手后归零。
  const swipeOffsetY = ref(0);
  // 触摸滑动期间关闭 transform 过渡，避免跟手位移被 50ms 补间拖出黏滞感。
  const touchDragging = ref(false);
  const viewportSize = ref({ width: window.innerWidth, height: window.innerHeight });

  /**
   * 切图过渡状态：
   * 'none' = 初始摆放（关闭过渡），'smooth' = 正在缓动，null = 默认 50ms 跟手过渡。
   */
  const mediaTransition = ref<'none' | 'smooth' | null>(null);
  /** 程序化切图位移；手指跟手的位移仍然走 swipeOffsetX。 */
  const slideOffsetX = ref(0);
  let transitionTimer: ReturnType<typeof setTimeout> | null = null;

  let startX = 0;
  let startY = 0;

  /** 对照官方 shouldBeReadMode：长图从顶部阅读，横屏将阅读宽度限制为高度的 9/16。 */
  function imageLayout(size: ImageSize) {
    const mobile = options.mobileLayout.value;
    const stageW = options.stageRef.value?.clientWidth || 0;
    const stageH = options.stageRef.value?.clientHeight || 0;
    const width = mobile
      ? stageW || viewportSize.value.width
      : (stageW > 0 ? Math.min(stageW, viewportSize.value.width * 0.9) : viewportSize.value.width * 0.9);
    const height = mobile
      ? stageH || viewportSize.value.height
      : (stageH > 0 ? Math.min(stageH, viewportSize.value.height * 0.88) : viewportSize.value.height * 0.88);
    const ratio = size.width / size.height;
    const readMode = mobile && !options.currentItem.value?.isLivePhoto && ratio < 0.4090909 && (width / height >= 0.75 || ratio < width / height / 1.2);
    const fit = readMode ? (width / height >= 0.75 ? height * 9 / 16 : width) / size.width : Math.min(mobile ? Infinity : 1, width / size.width, height / size.height);
    return { width, height, fit, readMode };
  }

  /** 双击档位参考官方动态计算；它只是快捷档位，不限制用户继续放大。 */
  const mobileDoubleTapScale = computed(() => {
    const size = options.imageSize.value;
    if (!size) return 3;
    const layout = imageLayout(size);
    const native = 1 / layout.fit;
    return layout.readMode ? 3 : Math.max(3, native, layout.width / (size.width * layout.fit), layout.height / (size.height * layout.fit));
  });

  /** 移动端限制平移边界，阅读长图时以顶部作为默认原点。 */
  function imagePanBounds(size: ImageSize, zoom: number) {
    const layout = imageLayout(size);
    const turned = Math.abs(rotation.value % 180) === 90;
    const width = (turned ? size.height : size.width) * layout.fit * zoom;
    const height = (turned ? size.width : size.height) * layout.fit * zoom;
    const x = Math.max(0, (width - layout.width) / 2);
    const y = Math.max(0, (height - layout.height) / 2);
    return { x, y, originY: layout.readMode && !turned ? y : 0 };
  }

  function clampMobilePan() {
    if (!options.imageSize.value) return;
    if (!options.mobileLayout.value) {
      // 桌面端：未放大且未旋转时图片正好贴合舞台，任何位移都只会把图拖出可视区（R3-3.3），
      // 因此强制归零；放大/旋转后保持既有自由平移交互（已有手势用例锁定该行为）。
      const untouched = scale.value <= 1.0001 && Math.abs(rotation.value % 360) < 0.0001;
      if (untouched) {
        translateX.value = 0;
        translateY.value = 0;
      }
      return;
    }
    const { x, y, originY } = imagePanBounds(options.imageSize.value, scale.value);
    translateX.value = Math.min(x, Math.max(-x, translateX.value));
    translateY.value = Math.min(y - originY, Math.max(-y - originY, translateY.value));
  }

  watch([scale, rotation, options.imageSize, viewportSize, options.mobileLayout], clampMobilePan);

  /** 让浏览器按实际尺寸重绘，避免 transform 放大合成图层时出现分块接缝。 */
  function scaledImageSize(size: ImageSize | null, zoom: number): Record<string, string> {
    if (!size) return {};
    const { fit, readMode } = imageLayout(size);
    const width = size.width * fit * zoom;
    const height = size.height * fit * zoom;
    const originY = readMode && rotation.value % 180 === 0 ? imagePanBounds(size, zoom).originY : 0;
    return {
      width: `${width}px`,
      height: `${height}px`,
      maxWidth: 'none',
      maxHeight: 'none',
      // 放大到超过舞台时，图片、实况视频和旧图层都保持相同的中心。
      position: 'absolute',
      inset: 'auto',
      margin: '0',
      left: `calc(50% - ${width / 2}px)`,
      top: `calc(50% - ${height / 2 - originY}px)`,
    };
  }

  let measureDecodeSeq = 0;

  function measureImage() {
    // 图片真正出画面才算加载成功，这里解除超时兜底。
    options.clearLoadTimeout();
    const image = options.imageRef.value;
    if (image?.naturalWidth && image.naturalHeight) {
      options.imageSize.value = { width: image.naturalWidth, height: image.naturalHeight };
    }
    const srcAtLoad = options.displaySrc.value || '';
    const seq = ++measureDecodeSeq;
    const finishReady = () => {
      if (seq !== measureDecodeSeq || options.displaySrc.value !== srcAtLoad) return;
      const liveRect = options.imageRef.value?.getBoundingClientRect();
      const readMode = Boolean(options.imageSize.value && imageLayout(options.imageSize.value).readMode);
      notifyImageViewerImageReady(
        srcAtLoad,
        liveRect && liveRect.width >= 12 && liveRect.height >= 12 ? liveRect : null,
        readMode,
      );
    };
    void nextTick(() => {
      if (seq !== measureDecodeSeq || options.displaySrc.value !== srcAtLoad) return;
      const liveImg = options.imageRef.value;
      if (liveImg && typeof liveImg.decode === 'function') {
        void liveImg.decode().catch(() => {}).then(finishReady);
      } else {
        finishReady();
      }
    });
  }

  function updateViewportSize() {
    viewportSize.value = { width: window.innerWidth, height: window.innerHeight };
  }

  watch(options.displaySrc, () => {
    options.imageSize.value = null;
    void nextTick(() => {
      if (options.imageRef.value?.complete) measureImage();
    });
  }, { flush: 'sync' });

  const mediaTransformStyle = computed(() => ({
    ...scaledImageSize(options.imageSize.value, scale.value),
    transform: `translate3d(${translateX.value + swipeOffsetX.value + slideOffsetX.value}px, ${translateY.value + swipeOffsetY.value}px, 0) rotate(${rotation.value}deg)`,
    cursor: isDragging.value ? 'grabbing' : 'grab',
  }));

  /** 幽灵层自带离场时的缩放/旋转：换图那一帧主图的 transform 已经被重置。 */
  const ghostTransformStyle = computed(() => {
    const ghost = options.slideGhost.value;
    if (!ghost) return {};
    return {
      // 保留离场图片的阅读布局，避免下一张是否为实况图改变旧图的适配方式。
      ...ghost.imageStyle,
      transform: `translate3d(${ghost.offsetX}px, 0, 0) rotate(${ghost.rotation}deg)`,
    };
  });

  // --- Morph 转场快照 ---
  let initialEnterAnchor: ImageMorphRect | null = null;
  let initialEnterSourceUrl = '';
  let pendingCloseSnapshot: {
    displayRect: DOMRect | null;
    src: string;
    targetThumb: ImageMorphRect | null;
    closedBySwipe: boolean;
    sourceMedia?: HTMLImageElement | HTMLCanvasElement | null;
  } | null = null;
  let closingViaSwipe = false;

  function captureViewerCloseSnapshot(fallbackViewerData?: { urls?: unknown[] } | null) {
    const activeProxy = options.stageRef.value?.closest('[data-image-morph-cover]')?.querySelector<HTMLElement>('.viewer-morph-proxy');
    const activeProxyMedia = activeProxy?.querySelector<HTMLImageElement | HTMLCanvasElement>('.viewer-morph-proxy-img');
    const activeProxySrc = activeProxyMedia instanceof HTMLImageElement ? activeProxyMedia.src : '';
    const viewerImg = options.imageRef.value;
    const viewerImgReady = Boolean(
      options.displaySrc.value
      && (
        options.displaySrc.value.startsWith('data:')
        || options.displaySrc.value.startsWith('blob:')
        || (viewerImg?.complete && viewerImg.naturalWidth > 0)
      ),
    );
    const activeSrc = (viewerImgReady ? options.displaySrc.value : '')
      || activeProxySrc
      || initialEnterAnchor?.src
      || options.displaySrc.value
      || options.currentUrl.value;
    const sourceMedia: HTMLImageElement | HTMLCanvasElement | null = (viewerImgReady && viewerImg?.complete && viewerImg.naturalWidth > 0)
      ? viewerImg
      : (activeProxyMedia ?? null);
    const fallbackItems = !options.currentItem.value && fallbackViewerData?.urls
      ? normalizeFeedImageItems(fallbackViewerData.urls)
      : [];
    const activeItem = options.currentItem.value || fallbackItems[options.currentIndex.value] || null;
    const itemUrl = activeItem?.sourceUrl || activeItem?.coverUrl || options.currentUrl.value;
    const preferredGrid = initialEnterAnchor?.element?.closest('.feed-image-grid');
    const matchedThumb = findMatchingImageThumb(itemUrl, preferredGrid);
    const isRotated = rotation.value % 360 !== 0;
    const sameAsInitial = Boolean(itemUrl && initialEnterSourceUrl && itemUrl === initialEnterSourceUrl);
    const rawRect = activeProxy?.getBoundingClientRect() || options.imageRef.value?.getBoundingClientRect() || null;
    const stageRect = options.stageRef.value?.getBoundingClientRect() || null;
    let clampedRect = rawRect;
    if (rawRect && stageRect && stageRect.width >= 12 && stageRect.height >= 12 && (rawRect.height > stageRect.height + 1 || rawRect.width > stageRect.width + 1)) {
      const left = Math.max(stageRect.left, rawRect.left);
      const top = Math.max(stageRect.top, rawRect.top);
      const right = Math.min(stageRect.right, rawRect.right);
      const bottom = Math.min(stageRect.bottom, rawRect.bottom);
      if (right - left >= 12 && bottom - top >= 12) {
        clampedRect = new DOMRect(left, top, right - left, bottom - top);
      }
    }
    pendingCloseSnapshot = {
      displayRect: clampedRect,
      src: activeSrc,
      targetThumb: isRotated ? null : (matchedThumb || (sameAsInitial || !itemUrl ? initialEnterAnchor : null)),
      closedBySwipe: closingViaSwipe,
      sourceMedia,
    };
  }

  function hasPendingCloseSnapshot() {
    return Boolean(pendingCloseSnapshot);
  }

  function prepareViewerOpen(initialSourceUrl: string) {
    initialEnterAnchor = consumePendingImageViewerAnchor();
    pendingCloseSnapshot = null;
    closingViaSwipe = false;
    initialEnterSourceUrl = initialSourceUrl;
  }

  function onViewerEnter(el: Element, done: () => void) {
    if (!(el instanceof HTMLElement)) { done(); return; }
    // 只有当 displaySrc 已经完成解码（如 data:/blob:、与缩略图同 URL 或 viewer-img 已 complete）时，
    // 才让入场放大代理直接使用它；否则留空让代理先用已解码在屏的缩略图（anchor.src）零延迟放大，
    // 避免原生二进制协议同步写入未下载完的高清 URL 导致放大瞬间闪黑与逐行扫描。
    const viewerImg = options.imageRef.value;
    const displaySrcReady = Boolean(
      options.displaySrc.value
      && (
        options.displaySrc.value.startsWith('data:')
        || options.displaySrc.value.startsWith('blob:')
        || (viewerImg?.complete && viewerImg.naturalWidth > 0)
        || (initialEnterAnchor?.src && options.displaySrc.value === initialEnterAnchor.src)
      ),
    );
    const cachedHighRes = (displaySrcReady ? options.displaySrc.value : '')
      || getMemoryCachedResourceSync(options.originalUrl.value)
      || getMemoryCachedResourceSync(options.currentUrl.value)
      || '';
    runImageViewerEnterMorph(el, initialEnterAnchor, done, {
      preferredSrc: cachedHighRes,
      mobile: options.mobileLayout.value,
      isLivePhoto: Boolean(options.currentItem.value?.isLivePhoto),
    });
  }

  function onViewerLeave(el: Element, done: () => void) {
    if (!(el instanceof HTMLElement)) { done(); return; }
    const snapshot = pendingCloseSnapshot || {
      displayRect: null,
      src: '',
      targetThumb: null,
      closedBySwipe: closingViaSwipe,
    };
    pendingCloseSnapshot = null;
    closingViaSwipe = false;
    // 等移动详情页恢复被查看器隐藏的底栏，再读取图片缩回时的可见边界。
    void nextTick(() => {
      if (el.isConnected) runImageViewerLeaveMorph(el, snapshot, done);
      else done();
    });
  }

  function restoreViewerSystemBars() {
    if (!options.viewerData.value || options.noImageMode.value) settingsStore.setAndroidImageViewerBackground(false);
  }

  // --- 变换与导航 ---
  function resetTransform() {
    scale.value = 1;
    rotation.value = 0;
    translateX.value = 0;
    translateY.value = 0;
    swipeOffsetX.value = 0;
    swipeOffsetY.value = 0;
  }

  function rotateRight() {
    if (!options.imageReady.value) return;
    rotation.value = (rotation.value + 90) % 360;
  }

  function rotateLeft() {
    if (!options.imageReady.value) return;
    rotation.value = (rotation.value - 90 + 360) % 360;
  }

  function prev() {
    if (options.currentIndex.value > 0) {
      options.currentIndex.value--;
      resetTransform();
    }
  }

  function next() {
    if (options.currentIndex.value < options.totalCount.value - 1) {
      options.currentIndex.value++;
      resetTransform();
    }
  }

  function slideDistance(): number {
    const width = options.stageRef.value?.clientWidth ?? 0;
    return width > 0 ? width : Math.max(window.innerWidth || 0, 320);
  }

  function clearTransitionTimer() {
    if (transitionTimer !== null) {
      clearTimeout(transitionTimer);
      transitionTimer = null;
    }
  }

  /** 过渡结束后复位：清掉幽灵层，恢复默认过渡时长。 */
  function endTransitionLater() {
    clearTransitionTimer();
    transitionTimer = setTimeout(() => {
      transitionTimer = null;
      mediaTransition.value = null;
      options.slideGhost.value = null;
    }, SLIDE_DURATION_MS + 40);
  }

  /** 立即结束进行中的切图/回弹过渡（新手势、关闭、卸载时调用）。 */
  function settleTransitionNow() {
    clearTransitionTimer();
    mediaTransition.value = null;
    options.slideGhost.value = null;
    slideOffsetX.value = 0;
  }

  /** 手势结束时把跟手位移归零：同一帧内切到缓动，让画面滑回原位而不是 50ms 硬切。 */
  function restoreSwipeOffsets() {
    const hadOffset = swipeOffsetX.value !== 0 || swipeOffsetY.value !== 0;
    touchDragging.value = false;
    if (!hadOffset) {
      swipeOffsetX.value = 0;
      swipeOffsetY.value = 0;
      return;
    }
    mediaTransition.value = 'smooth';
    swipeOffsetX.value = 0;
    swipeOffsetY.value = 0;
    endTransitionLater();
  }

  // --- 鼠标与触摸手势 ---
  let dragStartX = 0;
  let dragStartY = 0;
  let isDraggedMove = false;

  let touchActive = false;
  let touchMoved = false;
  let touchPanMode = false;
  let touchStartX = 0;
  let touchStartY = 0;
  let suppressBackdropTapUntil = 0;
  let suppressDoubleClickUntil = 0;
  let lastTapAt = 0;
  let singleTapCloseTimer: ReturnType<typeof setTimeout> | null = null;
  let pinchActive = false;
  let pinchStartDistance = 0;
  let pinchStartScale = 1;

  function clearSingleTapClose() {
    if (singleTapCloseTimer !== null) clearTimeout(singleTapCloseTimer);
    singleTapCloseTimer = null;
  }

  function resetTapState() {
    clearSingleTapClose();
    lastTapAt = 0;
  }

  function close() {
    clearSingleTapClose();
    lastTapAt = 0;
    captureViewerCloseSnapshot(options.viewerData.value);
    appStore.closeImageViewer();
  }

  function scheduleSingleTapClose() {
    clearSingleTapClose();
    // 等待双击判定窗口，第二次点按或开始拖动、捏合时取消关闭。
    singleTapCloseTimer = setTimeout(() => {
      singleTapCloseTimer = null;
      close();
    }, DOUBLE_TAP_MS);
  }

  function slideTo(direction: 1 | -1, fromOffsetX = 0): boolean {
    clearSingleTapClose();
    const atEdge = direction === 1
      ? options.currentIndex.value >= options.totalCount.value - 1
      : options.currentIndex.value <= 0;
    if (atEdge) return false;

    const distance = slideDistance();
    // 加载失败的画面没有内容可滑出，不做幽灵层过渡。
    const ghostSrc = options.loadFailed.value ? '' : options.displaySrc.value;
    clearTransitionTimer();
    options.slideGhost.value = ghostSrc
      ? { src: ghostSrc, offsetX: fromOffsetX, scale: scale.value, rotation: rotation.value, imageStyle: scaledImageSize(options.imageSize.value, scale.value) }
      : null;
    // 跟手位移交接给过渡位移：新画面从手指另一侧的屏幕外滑入。
    swipeOffsetX.value = 0;
    swipeOffsetY.value = 0;
    touchDragging.value = false;
    mediaTransition.value = 'none';
    slideOffsetX.value = direction * distance;

    if (direction === 1) next();
    else prev();

    void nextTick(() => {
      // 读一次布局强制样式刷新，确保缓动从上一帧的位置开始，而不是滑向屏幕外。
      if (options.stageRef.value) void options.stageRef.value.offsetWidth;
      mediaTransition.value = 'smooth';
      slideOffsetX.value = 0;
      const ghost = options.slideGhost.value;
      if (ghost) options.slideGhost.value = { ...ghost, offsetX: -direction * distance };
      endTransitionLater();
    });
    return true;
  }

  function zoomIn() {
    if (!options.imageReady.value) return;
    // 全平台不设最大倍数，避免超长图或高分辨率图片无法继续放大。
    scale.value = Number((scale.value + 0.25).toFixed(2));
  }

  function zoomOut() {
    if (!options.imageReady.value) return;
    scale.value = Math.max(Number((scale.value - 0.25).toFixed(2)), options.mobileLayout.value ? 1 : 0.3);
  }

  function handleWheel(e: WheelEvent) {
    if (!options.imageReady.value) return;
    const delta = e.deltaY < 0 ? 0.15 : -0.15;
    const mobile = options.mobileLayout.value;
    const newScale = Math.max(scale.value + delta, mobile ? 1 : 0.3);
    scale.value = Number(newScale.toFixed(2));
  }

  function toggleZoom() {
    if (!options.imageReady.value) return;
    if (scale.value === 1) {
      scale.value = options.mobileLayout.value ? mobileDoubleTapScale.value : 1.8;
    } else {
      resetTransform();
    }
  }

  function handleDoubleClick() {
    clearSingleTapClose();
    // 触摸端已经用 touchend 间隔识别过双击，避免同一次双击被鼠标事件再算一遍。
    if (Date.now() < suppressDoubleClickUntil) return;
    toggleZoom();
  }

  function startDrag(e: MouseEvent) {
    if (e.button !== 0) return; // 仅限左键拖拽
    isDragging.value = true;
    isDraggedMove = false;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    startX = e.clientX - translateX.value;
    startY = e.clientY - translateY.value;
  }

  function onDrag(e: MouseEvent) {
    if (!isDragging.value) return;
    const dist = Math.hypot(e.clientX - dragStartX, e.clientY - dragStartY);
    if (dist > 4) {
      isDraggedMove = true;
    }
    translateX.value = e.clientX - startX;
    translateY.value = e.clientY - startY;
    clampMobilePan();
  }

  function stopDrag() {
    setTimeout(() => {
      isDragging.value = false;
    }, 50);
  }

  function touchDistance(a: Touch, b: Touch): number {
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  }

  function onTouchStart(e: TouchEvent) {
    clearSingleTapClose();
    // 新手势打断上一段切图过渡，避免两层动画同时跑。
    settleTransitionNow();
    touchMoved = false;
    touchPanMode = false;
    swipeOffsetX.value = 0;
    swipeOffsetY.value = 0;

    // 双指：捏合缩放。整段手势结束后才重新接管，避免缩放中途误切图。
    if (e.touches.length === 2) {
      lastTapAt = 0;
      touchActive = false;
      pinchActive = true;
      touchDragging.value = true;
      pinchStartDistance = touchDistance(e.touches[0], e.touches[1]);
      pinchStartScale = scale.value;
      return;
    }

    pinchActive = false;
    if (e.touches.length !== 1) {
      touchActive = false;
      touchDragging.value = false;
      return;
    }
    touchActive = true;
    touchDragging.value = true;
    const touch = e.touches[0];
    touchStartX = touch.clientX;
    touchStartY = touch.clientY;
    startX = touch.clientX - translateX.value;
    startY = touch.clientY - translateY.value;
    if (scale.value > 1) {
      touchPanMode = true;
      isDragging.value = true;
    }
  }

  function onTouchMove(e: TouchEvent) {
    if (pinchActive) {
      if (e.touches.length !== 2 || pinchStartDistance <= 0) return;
      if (e.cancelable) e.preventDefault();
      const distance = touchDistance(e.touches[0], e.touches[1]);
      if (Math.abs(distance - pinchStartDistance) > 8) touchMoved = true;
      const nextScale = pinchStartScale * (distance / pinchStartDistance);
      const mobile = options.mobileLayout.value;
      if (Number.isFinite(nextScale)) scale.value = Math.max(Number(nextScale.toFixed(2)), mobile ? 1 : PINCH_MIN_SCALE);
      return;
    }

    if (!touchActive) return;
    if (e.touches.length !== 1) {
      touchActive = false;
      touchDragging.value = false;
      swipeOffsetX.value = 0;
      swipeOffsetY.value = 0;
      return;
    }
    const touch = e.touches[0];
    const dx = touch.clientX - touchStartX;
    const dy = touch.clientY - touchStartY;
    if (Math.hypot(dx, dy) > 6) touchMoved = true;

    if (touchPanMode) {
      if (e.cancelable) e.preventDefault();
      translateX.value = touch.clientX - startX;
      translateY.value = touch.clientY - startY;
      clampMobilePan();
      return;
    }

    if (Math.abs(dy) > Math.abs(dx) * SWIPE_AXIS_LOCK_RATIO) {
      // 阅读模式下先滚动长图，避免上下阅读被识别成下滑关闭；横滑仍可切图。
      if (options.mobileLayout.value && options.imageSize.value && imageLayout(options.imageSize.value).readMode) {
        touchPanMode = true;
        translateY.value = touch.clientY - startY;
        clampMobilePan();
        if (e.cancelable) e.preventDefault();
        return;
      }
      // 竖向手势：下滑关闭。上滑不接管，留给后续可能加入的手势。
      swipeOffsetX.value = 0;
      swipeOffsetY.value = dy > 0 ? dy : 0;
      if (e.cancelable) e.preventDefault();
      return;
    }

    if (Math.abs(dx) <= Math.abs(dy) * SWIPE_AXIS_LOCK_RATIO) {
      swipeOffsetX.value = 0;
      return;
    }
    if (e.cancelable) e.preventDefault();

    const atStart = options.currentIndex.value === 0 && dx > 0;
    const atEnd = options.currentIndex.value === options.totalCount.value - 1 && dx < 0;
    swipeOffsetX.value = (atStart || atEnd) ? dx * SWIPE_EDGE_RESISTANCE : dx;
  }

  function endTouchGesture(commitSwipe: boolean) {
    const offsetX = swipeOffsetX.value;
    const offsetY = swipeOffsetY.value;
    const wasPinching = pinchActive;
    const wasTouchActive = touchActive;
    const panned = touchPanMode;
    pinchActive = false;
    touchActive = false;
    touchPanMode = false;

    if (wasPinching) {
      if (isTouchMobilePlatform()) suppressBackdropTapUntil = Date.now() + BACKDROP_TAP_GUARD_MS;
      restoreSwipeOffsets();
      return;
    }
    if (!wasTouchActive) {
      restoreSwipeOffsets();
      return;
    }

    // 移动端纯点按延后关闭，让双击仍可缩放；桌面保留点击背景关闭。
    // 注意放在平移判断之前：放大状态下单击同样不能移动图片，必须仍然允许双击还原。
    if (!touchMoved) {
      if (panned) isDragging.value = false;
      if (!commitSwipe && isTouchMobilePlatform()) {
        lastTapAt = 0;
        suppressBackdropTapUntil = Date.now() + BACKDROP_TAP_GUARD_MS;
        restoreSwipeOffsets();
        return;
      }
      const now = Date.now();
      if (lastTapAt > 0 && now - lastTapAt < DOUBLE_TAP_MS) {
        lastTapAt = 0;
        suppressBackdropTapUntil = now + BACKDROP_TAP_GUARD_MS;
        suppressDoubleClickUntil = now + BACKDROP_TAP_GUARD_MS;
        toggleZoom();
      } else {
        lastTapAt = now;
        if (isTouchMobilePlatform()) {
          suppressBackdropTapUntil = now + BACKDROP_TAP_GUARD_MS;
          scheduleSingleTapClose();
        }
      }
      restoreSwipeOffsets();
      return;
    }

    lastTapAt = 0;
    if (panned) {
      isDragging.value = false;
      suppressBackdropTapUntil = Date.now() + BACKDROP_TAP_GUARD_MS;
      restoreSwipeOffsets();
      return;
    }
    // 滑动结束后 WebKit 仍可能补发一次 click，避免被当成"点背景"直接关闭。
    suppressBackdropTapUntil = Date.now() + BACKDROP_TAP_GUARD_MS;

    // 下滑关闭：画面留在手指松开的位置随遮罩一起淡出，不再弹回中心。
    if (commitSwipe && offsetY >= SWIPE_CLOSE_DISTANCE) {
      touchDragging.value = false;
      closingViaSwipe = true;
      close();
      return;
    }
    if (commitSwipe && Math.abs(offsetX) >= SWIPE_SWITCH_DISTANCE) {
      slideTo(offsetX < 0 ? 1 : -1, offsetX);
      return;
    }
    // 位移不够：缓动回弹。
    restoreSwipeOffsets();
  }

  function onTouchEnd(e: TouchEvent) {
    // 捏合结束时可能还有一根手指在屏幕上，等全部抬起再复位。
    if (pinchActive && e.touches.length > 0) return;
    endTouchGesture(true);
  }

  function onTouchCancel() {
    endTouchGesture(false);
  }

  function handleBackdropClick(e: MouseEvent) {
    if (Date.now() < suppressBackdropTapUntil) return;

    if (isDraggedMove) {
      isDraggedMove = false;
      return;
    }

    const target = e.target as HTMLElement;
    if (!target) return;

    if (target.tagName.toLowerCase() === 'img') {
      if (isTouchMobilePlatform()) scheduleSingleTapClose();
      return;
    }
    if (target.closest('.viewer-topbar') || target.closest('.viewer-bottombar') || target.closest('.nav-arrow') || target.closest('.raw-image-btn') || target.closest('.viewer-btn')) {
      return;
    }

    close();
  }

  function handleKeydown(e: KeyboardEvent) {
    if (!options.viewerData.value) return;
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowLeft') slideTo(-1);
    if (e.key === 'ArrowRight') slideTo(1);
  }

  return {
    scale,
    rotation,
    isDragging,
    touchDragging,
    mediaTransition,
    mediaTransformStyle,
    ghostTransformStyle,
    measureImage,
    updateViewportSize,
    captureViewerCloseSnapshot,
    hasPendingCloseSnapshot,
    prepareViewerOpen,
    onViewerEnter,
    onViewerLeave,
    restoreViewerSystemBars,
    resetTransform,
    rotateRight,
    rotateLeft,
    clearTransitionTimer,
    settleTransitionNow,
    clearSingleTapClose,
    resetTapState,
    close,
    slideTo,
    zoomIn,
    zoomOut,
    handleWheel,
    handleDoubleClick,
    startDrag,
    onDrag,
    stopDrag,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
    handleBackdropClick,
    handleKeydown,
  };
}
