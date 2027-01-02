import { prefersReducedMotion } from './compositorMotion';
import { isTouchMobilePlatform } from './platform';
import { FLUID_MOTION_EASING } from './containerTransform';
import { parseUrlImageDimensions, parseUrlImageRatio } from './image';

export interface ImageMorphRect {
  left: number;
  top: number;
  width: number;
  height: number;
  borderRadius: number;
  aspectRatio: number;
  naturalWidth?: number;
  naturalHeight?: number;
  src: string;
  isLong?: boolean;
  element?: HTMLElement;
}

export interface ViewerFitOptions {
  mobile?: boolean;
  isLivePhoto?: boolean;
  naturalWidth?: number;
  naturalHeight?: number;
}

export interface FittedViewerBox {
  left: number;
  top: number;
  width: number;
  height: number;
  readMode?: boolean;
}

const VIEWER_OPEN_MS = 260;
const VIEWER_CLOSE_MS = 220;
const ANCHOR_FRESH_MS = 1200;
const PROXY_PREPAINT_MAX_WAIT_MS = 80;
const ENTER_READY_WAIT_TIMEOUT_MS = 12500;

interface PendingEnterReadyPayload {
  upgradedSrc: string;
  liveRect?: DOMRect | { left: number; top: number; width: number; height: number } | null;
  readMode?: boolean;
}

let pendingImageAnchor: (ImageMorphRect & { element: HTMLElement; capturedAt: number }) | null = null;
let lastClickedThumbEl: { element: HTMLElement; at: number } | null = null;
let activeViewerCleanup: (() => void) | null = null;
let settlePendingEnterProxy: ((payload: PendingEnterReadyPayload) => void) | null = null;

function readImageElementFromOrigin(origin: HTMLElement): HTMLImageElement | null {
  if (origin instanceof HTMLImageElement) return origin;
  return origin.querySelector('img');
}

function readBorderRadiusPx(element: HTMLElement): number {
  if (typeof getComputedStyle !== 'function') return 12;
  const raw = parseFloat(getComputedStyle(element).borderTopLeftRadius || '');
  return Number.isFinite(raw) ? Math.min(32, Math.max(0, raw)) : 12;
}

function measureThumbRect(
  origin: HTMLElement | null | undefined,
  sourceUrl = '',
): (ImageMorphRect & { element: HTMLElement }) | null {
  if (!origin || !origin.isConnected || typeof origin.getBoundingClientRect !== 'function') return null;
  const img = readImageElementFromOrigin(origin);
  // 必须读取缩略图容器（如 .grid-item）的裁剪可视边界，确保多图 1:1 裁切与圆角严格对齐。
  const rect = origin.getBoundingClientRect();
  if (rect.width < 12 || rect.height < 12) return null;
  const effectiveUrl = sourceUrl || origin.getAttribute('data-context-image-url') || '';
  const urlDims = parseUrlImageDimensions(effectiveUrl);
  const urlRatio = urlDims ? urlDims.width / urlDims.height : parseUrlImageRatio(effectiveUrl);
  const natRatio = urlRatio > 0
    ? urlRatio
    : img && img.naturalWidth > 0 && img.naturalHeight > 0
      ? img.naturalWidth / img.naturalHeight
      : rect.width / Math.max(1, rect.height);
  return {
    element: origin,
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
    borderRadius: readBorderRadiusPx(origin),
    aspectRatio: natRatio,
    ...(urlDims ? { naturalWidth: urlDims.width, naturalHeight: urlDims.height } : {}),
    src: img?.currentSrc || img?.src || '',
    isLong: origin.classList.contains('is-long-image'),
  };
}

/** 显式记录即将打开大图查看器的缩略图节点。 */
export function captureImageViewerAnchor(origin: HTMLElement | null | undefined, sourceUrl = ''): void {
  const measured = measureThumbRect(origin, sourceUrl);
  if (!measured) return;
  pendingImageAnchor = { ...measured, capturedAt: Date.now() };
}

/** 根据当前展示的原图地址在页面中重新定位对应缩略图（支持翻页到其他图片后精确缩回）。 */
export function findMatchingImageThumb(
  sourceUrl: string,
  preferredScope?: ParentNode | null,
): (ImageMorphRect & { element: HTMLElement }) | null {
  if (typeof document === 'undefined' || !sourceUrl) return null;
  const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? CSS.escape(sourceUrl)
    : sourceUrl.replace(/["\\]/g, '\\$&');
  const selector = `[data-context-image-url="${escaped}"]`;
  const roots: ParentNode[] = preferredScope && preferredScope !== document
    ? [preferredScope, document]
    : [document];
  for (const root of roots) {
    const candidates = Array.from(root.querySelectorAll<HTMLElement>(selector));
    for (const el of candidates) {
      // 看图时外壳会暂时 inert，仍需测量其中当前页面的缩略图。
      if (el.closest('.image-viewer-backdrop, [aria-hidden="true"], [inert]:not(.app-shell)')) continue;
      const measured = measureThumbRect(el, sourceUrl);
      if (measured) return measured;
    }
  }
  return null;
}

export function consumePendingImageViewerAnchor(): ImageMorphRect | null {
  const now = Date.now();
  const explicit = pendingImageAnchor;
  pendingImageAnchor = null;
  if (explicit && now - explicit.capturedAt <= ANCHOR_FRESH_MS) return explicit;
  if (lastClickedThumbEl && now - lastClickedThumbEl.at <= ANCHOR_FRESH_MS) {
    const attrUrl = lastClickedThumbEl.element.getAttribute('data-context-image-url') || '';
    const measured = measureThumbRect(lastClickedThumbEl.element, attrUrl);
    lastClickedThumbEl = null;
    if (measured) return measured;
  }
  return null;
}

export function trackImageViewerPointerCandidate(target: EventTarget | null): void {
  if (!(target instanceof Element)) return;
  const candidate = target.closest<HTMLElement>(
    '[data-context-image-url], .grid-item, .pic-thumb, .media-item, .screenshot-item, .msg-pic-only-card, .msg-pic-container, .notify-image, .message-image',
  );
  if (candidate) {
    lastClickedThumbEl = { element: candidate, at: Date.now() };
  }
}

export function computeFittedViewerImageBox(
  stageRect: DOMRect,
  aspectRatio: number,
  options: ViewerFitOptions = {},
): FittedViewerBox {
  const vw = typeof window !== 'undefined' ? window.innerWidth : stageRect.width;
  const vh = typeof window !== 'undefined' ? window.innerHeight : stageRect.height;
  const mobile = Boolean(options.mobile);
  const stageW = stageRect.width || vw;
  const stageH = stageRect.height || vh;
  const hasKnownDims = Number(options.naturalWidth) > 0 && Number(options.naturalHeight) > 0;
  const ratio = hasKnownDims
    ? Number(options.naturalWidth) / Number(options.naturalHeight)
    : aspectRatio > 0
      ? aspectRatio
      : 1;

  if (mobile) {
    const readMode = !options.isLivePhoto
      && ratio < 0.4090909
      && (stageW / Math.max(1, stageH) >= 0.75 || ratio < stageW / Math.max(1, stageH) / 1.2);
    if (readMode) {
      const width = stageW / Math.max(1, stageH) >= 0.75 ? stageH * 9 / 16 : stageW;
      return {
        left: stageRect.left + (stageW - width) / 2,
        top: stageRect.top,
        width: Math.max(1, width),
        height: Math.max(1, stageH),
        readMode: true,
      };
    }
    let width = stageW;
    let height = width / ratio;
    if (height > stageH) {
      height = stageH;
      width = height * ratio;
    }
    return {
      left: stageRect.left + (stageW - width) / 2,
      top: stageRect.top + (stageH - height) / 2,
      width: Math.max(1, width),
      height: Math.max(1, height),
      readMode: false,
    };
  }

  const maxW = Math.min(stageW, vw * 0.9);
  const maxH = Math.min(stageH, vh * 0.88);
  let width = maxW;
  let height = width / ratio;
  if (height > maxH) {
    height = maxH;
    width = height * ratio;
  }
  if (hasKnownDims) {
    const natW = Number(options.naturalWidth);
    const natH = Number(options.naturalHeight);
    const scale = Math.min(1, maxW / natW, maxH / natH);
    width = natW * scale;
    height = natH * scale;
  }
  return {
    left: stageRect.left + (stageW - width) / 2,
    top: stageRect.top + (stageH - height) / 2,
    width: Math.max(1, width),
    height: Math.max(1, height),
    readMode: false,
  };
}

function safeCancel(anim: Animation | null | undefined) {
  if (!anim) return;
  try { anim.cancel(); } catch { /* ignore */ }
}

/** 通知正在接管入场末帧的代理图片卸载（高清大图解码完成后或用户操作时调用）。 */
export function notifyImageViewerImageReady(
  upgradedSrc = '',
  liveRect: DOMRect | { left: number; top: number; width: number; height: number } | null = null,
  readMode = false,
): void {
  if (!settlePendingEnterProxy) return;
  const fn = settlePendingEnterProxy;
  settlePendingEnterProxy = null;
  fn({ upgradedSrc, liveRect, readMode });
}

export function cancelActiveImageViewerMorph(): void {
  if (settlePendingEnterProxy) {
    const fn = settlePendingEnterProxy;
    settlePendingEnterProxy = null;
    fn({ upgradedSrc: '' });
  }
  if (activeViewerCleanup) {
    const fn = activeViewerCleanup;
    activeViewerCleanup = null;
    fn();
  }
}

interface ProxyBoxRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 完整可见时省去裁切层，完全离屏时交给淡出。 */
function getThumbLandingClip(thumb: ImageMorphRect): { viewport: string; landing: string } | null | undefined {
  const element = thumb.element;
  if (!element) return;
  if (!element.isConnected) return null;
  const width = document.documentElement.clientWidth || window.innerWidth;
  const height = document.documentElement.clientHeight || window.innerHeight;
  let left = 0, top = 0, right = width, bottom = height;

  // 取滚动容器和裁切祖先的交集。首页桌面栏目的顶边就是列表的滚动边界。
  const clips = /^(auto|scroll|hidden|clip|overlay)$/;
  for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    const clipsX = clips.test(style.overflowX || style.overflow);
    const clipsY = clips.test(style.overflowY || style.overflow);
    if (!clipsX && !clipsY) continue;
    const rect = parent.getBoundingClientRect();
    if (clipsX) {
      const scale = parent.offsetWidth ? rect.width / parent.offsetWidth : 1;
      const edge = rect.left + parent.clientLeft * scale;
      left = Math.max(left, edge);
      right = Math.min(right, edge + parent.clientWidth * scale);
    }
    if (clipsY) {
      // 浮动栏所在页面用 scroll-padding 标记列表顶部的遮挡范围。
      const topInset = style.scrollPaddingTop?.endsWith('px') ? parseFloat(style.scrollPaddingTop) : 0;
      const scale = parent.offsetHeight ? rect.height / parent.offsetHeight : 1;
      const edge = rect.top + parent.clientTop * scale;
      top = Math.max(top, edge + topInset * scale);
      bottom = Math.min(bottom, edge + parent.clientHeight * scale);
    }
  }

  // 移动详情的作者栏与操作栏会盖在滚动容器内部，边界取实际渲染位置。
  const overlapsThumb = (rect: DOMRect) => rect.height > 0 && rect.left < thumb.left + thumb.width && rect.right > thumb.left;
  const detail = element.closest('.feed-detail-page.is-official-mobile');
  const header = detail?.querySelector('.official-detail-author, .detail-fallback-back')?.getBoundingClientRect();
  if (header && overlapsThumb(header)) top = Math.max(top, header.bottom);
  const detailActions = detail && Array.from(document.querySelectorAll('body > .official-detail-actions:not([aria-hidden="true"])'))
    .find(bar => bar.getClientRects().length > 0);
  const footer = detailActions
    ?? element.closest('.app-shell')?.querySelector('.mobile-bottom-nav:not([aria-hidden="true"])');
  const footerBounds = footer?.getBoundingClientRect();
  if (footerBounds && overlapsThumb(footerBounds) && footerBounds.bottom > top) bottom = Math.min(bottom, footerBounds.top);

  const thumbRight = thumb.left + thumb.width;
  const thumbBottom = thumb.top + thumb.height;
  const visibleLeft = Math.max(left, thumb.left);
  const visibleTop = Math.max(top, thumb.top);
  const visibleRight = Math.min(right, thumbRight);
  const visibleBottom = Math.min(bottom, thumbBottom);
  const visibleWidth = visibleRight - visibleLeft;
  const visibleHeight = visibleBottom - visibleTop;
  if (visibleWidth <= 0 || visibleHeight <= 0) return null;
  if (visibleWidth >= thumb.width - 0.5 && visibleHeight >= thumb.height - 0.5) return;

  // 保留缩略图本身的圆角。被列表切断的一侧沿用直边。
  const radius = thumb.borderRadius;
  const topEdge = visibleTop === thumb.top;
  const rightEdge = visibleRight === thumbRight;
  const bottomEdge = visibleBottom === thumbBottom;
  const leftEdge = visibleLeft === thumb.left;
  const corners = [topEdge && leftEdge, topEdge && rightEdge, bottomEdge && rightEdge, bottomEdge && leftEdge]
    .map(visible => `${visible ? radius : 0}px`).join(' ');
  return {
    viewport: `inset(${top}px ${width - right}px ${height - bottom}px ${left}px)`,
    landing: `inset(${visibleTop}px ${width - visibleRight}px ${height - visibleBottom}px ${visibleLeft}px round ${corners})`,
  };
}

function createProxyCanvasFromMedia(
  sourceMedia: HTMLImageElement | HTMLCanvasElement | null | undefined,
  baseWidth: number,
  baseHeight: number,
): HTMLCanvasElement | null {
  if (!sourceMedia) return null;
  let srcW = 0;
  let srcH = 0;
  if (sourceMedia instanceof HTMLImageElement) {
    if (!sourceMedia.complete || sourceMedia.naturalWidth <= 0 || sourceMedia.naturalHeight <= 0) return null;
    srcW = sourceMedia.naturalWidth;
    srcH = sourceMedia.naturalHeight;
  } else if (sourceMedia instanceof HTMLCanvasElement) {
    if (sourceMedia.width <= 0 || sourceMedia.height <= 0) return null;
    srcW = sourceMedia.width;
    srcH = sourceMedia.height;
  } else {
    return null;
  }

  const canvas = document.createElement('canvas');
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    return null;
  }
  if (!ctx) return null;

  const dpr = typeof window !== 'undefined' ? Math.min(Math.max(window.devicePixelRatio || 1, 1), 2) : 1;
  const maxDim = Math.max(1080, Math.ceil(Math.max(baseWidth, baseHeight) * dpr));
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  canvas.width = Math.max(1, Math.round(srcW * scale));
  canvas.height = Math.max(1, Math.round(srcH * scale));
  try {
    // 仅绘制到在屏 canvas，不读取像素；无论同源、自定义协议还是跨域图均可 0ms 同步完成，
    // 彻底避开 Android WebView shouldInterceptRequest 并发排队导致的 100~450ms 黑屏闪烁。
    ctx.drawImage(sourceMedia, 0, 0, canvas.width, canvas.height);
    return canvas;
  } catch {
    canvas.width = 0;
    canvas.height = 0;
    return null;
  }
}

function createMorphClipProxy(
  baseWidth: number,
  baseHeight: number,
  borderRadius: number,
  initialRect: ProxyBoxRect,
  src: string,
  isLong = false,
  viewerLayer?: HTMLElement,
  sourceMedia?: HTMLImageElement | HTMLCanvasElement | null,
): { wrap: HTMLElement; media: HTMLImageElement | HTMLCanvasElement; img: HTMLImageElement | null; dispose: () => void } {
  const safeBaseW = Math.max(1, baseWidth);
  const safeBaseH = Math.max(1, baseHeight);
  const initSx = Math.max(0.01, initialRect.width / safeBaseW);
  const initSy = Math.max(0.01, initialRect.height / safeBaseH);
  const initU = Math.max(initSx, initSy);
  const wrap = document.createElement('div');
  wrap.className = 'viewer-morph-proxy';
  wrap.setAttribute('aria-hidden', 'true');
  wrap.style.cssText = [
    'position:fixed',
    'left:0px',
    'top:0px',
    `width:${safeBaseW}px`,
    `height:${safeBaseH}px`,
    `border-radius:${borderRadius}px`,
    'transform-origin:0 0',
    `transform:translate3d(${initialRect.left.toFixed(2)}px, ${initialRect.top.toFixed(2)}px, 0) scale(${initSx.toFixed(5)}, ${initSy.toFixed(5)})`,
    'will-change:transform',
    'overflow:hidden',
    'contain:layout style',
    'pointer-events:none',
    `z-index:${viewerLayer ? 3001 : 3005}`,
  ].join(';');

  const canvasSnapshot = createProxyCanvasFromMedia(sourceMedia, safeBaseW, safeBaseH);
  let media: HTMLImageElement | HTMLCanvasElement;
  let img: HTMLImageElement | null = null;
  if (canvasSnapshot) {
    media = canvasSnapshot;
    media.className = 'viewer-morph-proxy-img';
  } else {
    img = document.createElement('img');
    img.className = 'viewer-morph-proxy-img';
    img.decoding = 'sync';
    img.referrerPolicy = 'no-referrer';
    img.src = src;
    img.alt = '';
    media = img;
  }
  media.style.cssText = [
    'width:100%',
    'height:100%',
    'display:block',
    'object-fit:cover',
    `object-position:${isLong ? 'top center' : 'center center'}`,
    `transform-origin:${isLong ? 'center top' : 'center center'}`,
    `transform:scale(${(initU / initSx).toFixed(5)}, ${(initU / initSy).toFixed(5)})`,
    'will-change:transform',
    'user-select:none',
    'pointer-events:none',
  ].join(';');
  wrap.appendChild(media);
  (viewerLayer || document.body).appendChild(wrap);
  const dispose = () => {
    if (canvasSnapshot) {
      canvasSnapshot.width = 0;
      canvasSnapshot.height = 0;
    }
    wrap.remove();
  };
  return { wrap, media, img, dispose };
}

function formatProxyTransform(rect: ProxyBoxRect, baseW: number, baseH: number): {
  wrapTransform: string;
  imgTransform: string;
  needsImgComp: boolean;
} {
  const sx = Math.max(0.01, rect.width / Math.max(1, baseW));
  const sy = Math.max(0.01, rect.height / Math.max(1, baseH));
  const u = Math.max(sx, sy);
  const ix = u / sx;
  const iy = u / sy;
  return {
    wrapTransform: `translate3d(${rect.left.toFixed(2)}px, ${rect.top.toFixed(2)}px, 0) scale(${sx.toFixed(5)}, ${sy.toFixed(5)})`,
    imgTransform: `scale(${ix.toFixed(5)}, ${iy.toFixed(5)})`,
    needsImgComp: Math.abs(ix - 1) > 0.002 || Math.abs(iy - 1) > 0.002,
  };
}

function animateProxyMorph(
  wrap: HTMLElement,
  img: HTMLElement,
  from: ProxyBoxRect,
  to: ProxyBoxRect,
  baseW: number,
  baseH: number,
  duration: number,
  endRadius?: number,
): { boxAnim: Animation; imgAnim: Animation | null } {
  const steps = 8;
  const wrapFrames: Keyframe[] = [];
  const imgFrames: Keyframe[] = [];
  let needsImgComp = false;
  const animateBorderRadius = endRadius !== undefined && !isTouchMobilePlatform();

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const sample: ProxyBoxRect = {
      left: from.left + (to.left - from.left) * t,
      top: from.top + (to.top - from.top) * t,
      width: Math.max(1, from.width + (to.width - from.width) * t),
      height: Math.max(1, from.height + (to.height - from.height) * t),
    };
    const formatted = formatProxyTransform(sample, baseW, baseH);
    const wrapFrame: Keyframe = { transform: formatted.wrapTransform };
    if (animateBorderRadius) {
      const radius = 4 + (endRadius! - 4) * t;
      wrapFrame.borderRadius = `${radius * baseW / sample.width}px / ${radius * baseH / sample.height}px`;
    }
    wrapFrames.push(wrapFrame);
    imgFrames.push({ transform: formatted.imgTransform });
    if (formatted.needsImgComp) needsImgComp = true;
  }

  const timing: KeyframeAnimationOptions = { duration, easing: FLUID_MOTION_EASING, fill: 'both' };
  const boxAnim = wrap.animate(wrapFrames, timing);
  const imgAnim = needsImgComp && typeof img.animate === 'function'
    ? img.animate(imgFrames, timing)
    : null;
  if (!needsImgComp) img.style.transform = 'scale(1, 1)';
  return { boxAnim, imgAnim };
}

function clampRectToStage(
  rect: { left: number; top: number; width: number; height: number },
  stageRect: DOMRect,
): { left: number; top: number; width: number; height: number } {
  const left = Math.max(stageRect.left, rect.left);
  const top = Math.max(stageRect.top, rect.top);
  const right = Math.min(stageRect.left + stageRect.width, rect.left + rect.width);
  const bottom = Math.min(stageRect.top + stageRect.height, rect.top + rect.height);
  if (right - left < 12 || bottom - top < 12) {
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  }
  return {
    left,
    top,
    width: right - left,
    height: bottom - top,
  };
}

/**
 * 当代理 <img> 使用 HTTP 协议地址且尚未同步完成解码，而屏幕上已有已解码原图时，
 * 短暂等待代理图解码就绪（实机约 5ms，上限 80ms）再隐藏源图并启动动画，
 * 避免隐藏源图瞬间出现 1 帧白洞/黑屏闪烁。
 */
function waitForProxyPaintReady(
  proxyImg: HTMLImageElement,
  sourceImg: HTMLImageElement | null,
  onReady: () => void,
): (() => void) | null {
  if (proxyImg.complete || typeof proxyImg.decode !== 'function') return null;
  if (!sourceImg || !sourceImg.complete || sourceImg.naturalWidth <= 0) return null;

  let settled = false;
  let waitTimer: ReturnType<typeof setTimeout> | null = null;
  const finish = () => {
    if (settled) return;
    settled = true;
    if (waitTimer !== null) {
      clearTimeout(waitTimer);
      waitTimer = null;
    }
    proxyImg.removeEventListener('load', handleLoaded);
    proxyImg.removeEventListener('error', finish);
    onReady();
  };
  const handleLoaded = () => {
    if (settled) return;
    if (typeof proxyImg.decode === 'function') {
      void proxyImg.decode().catch(() => {}).then(finish);
    } else {
      finish();
    }
  };
  proxyImg.addEventListener('load', handleLoaded, { once: true });
  proxyImg.addEventListener('error', finish, { once: true });
  if (typeof proxyImg.decode === 'function') {
    void proxyImg.decode().then(finish).catch(() => {});
  }
  waitTimer = setTimeout(finish, PROXY_PREPAINT_MAX_WAIT_MS);

  return () => {
    if (settled) return;
    settled = true;
    if (waitTimer !== null) {
      clearTimeout(waitTimer);
      waitTimer = null;
    }
    proxyImg.removeEventListener('load', handleLoaded);
    proxyImg.removeEventListener('error', finish);
  };
}

/** 运行大图打开时的缩略图容器展开动效；使用裁切容器盒 + cover 重采样，避免 scale 拉伸变形和低分辨率糊化。 */
export function runImageViewerEnterMorph(
  backdropEl: HTMLElement,
  anchor: ImageMorphRect | null,
  done: () => void,
  options: { preferredSrc?: string; mobile?: boolean; isLivePhoto?: boolean } = {},
): () => void {
  cancelActiveImageViewerMorph();
  if (prefersReducedMotion() || typeof backdropEl.animate !== 'function') {
    done();
    return () => {};
  }
  const stage = backdropEl.querySelector<HTMLElement>('.image-stage');
  const stageRect = stage?.getBoundingClientRect();
  const initialSrc = options.preferredSrc || anchor?.src || '';
  if (!stage || !stageRect || stageRect.width < 32 || stageRect.height < 32 || !anchor || !initialSrc) {
    const anim = backdropEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: FLUID_MOTION_EASING });
    let finished = false;
    const finish = () => { if (!finished) { finished = true; activeViewerCleanup = null; done(); } };
    anim.onfinish = finish;
    anim.oncancel = finish;
    const timer = setTimeout(finish, 260);
    activeViewerCleanup = () => { clearTimeout(timer); safeCancel(anim); finish(); };
    return activeViewerCleanup;
  }

  const viewerImg = backdropEl.querySelector<HTMLImageElement>('.viewer-img');
  const targetBox = computeFittedViewerImageBox(stageRect, anchor.aspectRatio, {
    mobile: options.mobile,
    isLivePhoto: options.isLivePhoto,
    naturalWidth: (viewerImg?.complete && viewerImg.naturalWidth > 0 ? viewerImg.naturalWidth : anchor.naturalWidth) || undefined,
    naturalHeight: (viewerImg?.complete && viewerImg.naturalHeight > 0 ? viewerImg.naturalHeight : anchor.naturalHeight) || undefined,
  });
  backdropEl.setAttribute('data-image-morph-cover', '');

  const thumbEl = anchor.element && anchor.element.isConnected ? anchor.element : null;
  const sourceImg = thumbEl ? readImageElementFromOrigin(thumbEl) : null;
  const prevThumbVisibility = thumbEl ? thumbEl.style.visibility : '';
  const topbar = backdropEl.querySelector<HTMLElement>('.viewer-topbar');
  const bottombar = backdropEl.querySelector<HTMLElement>('.viewer-bottombar');
  const prevBackdropOpacity = backdropEl.style.opacity;

  // 入场代理在看图工具栏下方，避免「查看原图」被盖住后突然出现。
  // 当代理使用与在屏缩略图一致的画面时，直接从 sourceImg 同步绘制 Canvas 快照，0ms 出图不走协议栈。
  const canSnapshotThumb = Boolean(
    sourceImg
    && (!options.preferredSrc || options.preferredSrc === (sourceImg.currentSrc || sourceImg.src)),
  );
  const { wrap, media, img, dispose } = createMorphClipProxy(
    targetBox.width,
    targetBox.height,
    4,
    anchor,
    initialSrc,
    Boolean(anchor.isLong || targetBox.readMode),
    backdropEl,
    canSnapshotThumb ? sourceImg : null,
  );

  let morphStarted = false;
  let morphEnded = false;
  let proxyRemoved = false;
  let cleaned = false;
  let doneCalled = false;
  let thumbHidden = false;
  let prePaintMasked = false;
  let cancelPrePaintWait: (() => void) | null = null;
  let bgAnim: Animation | null = null;
  let boxAnim: Animation | null = null;
  let imgAnim: Animation | null = null;
  const chromeAnims: Animation[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let reconcileAnim: Animation | null = null;
  let reconcileImgAnim: Animation | null = null;
  let handoffAnim: Animation | null = null;
  let reconcileTimer: ReturnType<typeof setTimeout> | null = null;
  let readyWaitTimer: ReturnType<typeof setTimeout> | null = null;
  let latestReadyRect: { left: number; top: number; width: number; height: number } | null = null;

  const restorePrePaintMask = () => {
    if (!prePaintMasked) return;
    prePaintMasked = false;
    backdropEl.style.opacity = prevBackdropOpacity;
  };

  const restoreThumb = () => {
    if (!thumbHidden) return;
    thumbHidden = false;
    if (thumbEl) thumbEl.style.visibility = prevThumbVisibility;
  };

  const callDone = () => {
    if (doneCalled) return;
    doneCalled = true;
    done();
  };

  const clearAnimHandlers = (anim: Animation | null | undefined) => {
    if (!anim) return;
    anim.onfinish = null;
    anim.oncancel = null;
  };

  const removeProxy = () => {
    if (proxyRemoved) return;
    proxyRemoved = true;
    if (reconcileTimer !== null) {
      clearTimeout(reconcileTimer);
      reconcileTimer = null;
    }
    clearAnimHandlers(reconcileAnim);
    clearAnimHandlers(reconcileImgAnim);
    clearAnimHandlers(handoffAnim);
    safeCancel(reconcileAnim);
    safeCancel(reconcileImgAnim);
    safeCancel(handoffAnim);
    reconcileAnim = null;
    reconcileImgAnim = null;
    dispose();
    backdropEl.removeAttribute('data-image-morph-cover');
    if (settlePendingEnterProxy === handleReady) settlePendingEnterProxy = null;
    if (morphEnded && activeViewerCleanup === cleanup) activeViewerCleanup = null;
  };

  const handoffToViewer = () => {
    if (proxyRemoved || handoffAnim) return;
    if (reconcileTimer !== null) clearTimeout(reconcileTimer);
    // 即使外框误差不到 2px，缩略图和大图的裁切或采样也可能不同。短暂淡出代理，避免交接时硬切。
    backdropEl.removeAttribute('data-image-morph-cover');
    handoffAnim = wrap.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 90, fill: 'forwards' });
    handoffAnim.onfinish = removeProxy;
    handoffAnim.oncancel = removeProxy;
    reconcileTimer = setTimeout(removeProxy, 150);
  };

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    cancelPrePaintWait?.();
    cancelPrePaintWait = null;
    restorePrePaintMask();
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (readyWaitTimer !== null) {
      clearTimeout(readyWaitTimer);
      readyWaitTimer = null;
    }
    if (activeViewerCleanup === cleanup) activeViewerCleanup = null;
    if (settlePendingEnterProxy === handleReady) settlePendingEnterProxy = null;
    clearAnimHandlers(bgAnim);
    clearAnimHandlers(boxAnim);
    clearAnimHandlers(imgAnim);
    safeCancel(bgAnim);
    safeCancel(boxAnim);
    safeCancel(imgAnim);
    chromeAnims.forEach((anim) => {
      clearAnimHandlers(anim);
      safeCancel(anim);
    });
    restoreThumb();
    removeProxy();
    callDone();
  };

  const settleProxyIntoFinalBox = (finalRect: { left: number; top: number; width: number; height: number } | null) => {
    if (!finalRect) {
      removeProxy();
      return;
    }
    const diff = Math.max(
      Math.abs(finalRect.left - targetBox.left),
      Math.abs(finalRect.top - targetBox.top),
      Math.abs(finalRect.width - targetBox.width),
      Math.abs(finalRect.height - targetBox.height),
    );
    if (diff <= 2) {
      handoffToViewer();
      return;
    }
    if (reconcileTimer !== null) clearTimeout(reconcileTimer);
    clearAnimHandlers(reconcileAnim);
    clearAnimHandlers(reconcileImgAnim);
    safeCancel(reconcileAnim);
    safeCancel(reconcileImgAnim);
    const reconciled = animateProxyMorph(
      wrap,
      media,
      targetBox,
      finalRect,
      targetBox.width,
      targetBox.height,
      130,
    );
    reconcileAnim = reconciled.boxAnim;
    reconcileImgAnim = reconciled.imgAnim;
    reconcileTimer = setTimeout(handoffToViewer, 190);
    reconcileAnim.onfinish = handoffToViewer;
    reconcileAnim.oncancel = removeProxy;
  };

  const handleReady = (payload: PendingEnterReadyPayload) => {
    if (proxyRemoved || cleaned || handoffAnim) return;
    if (!payload.upgradedSrc && !payload.liveRect) {
      if (readyWaitTimer !== null) {
        clearTimeout(readyWaitTimer);
        readyWaitTimer = null;
      }
      if (morphEnded) removeProxy();
      return;
    }
    // 不在交接前改写 proxy 自身 img.src：proxy 保持已解码缩略图画面，通过 90ms 淡出平滑露出下方已解码的 .viewer-img，
    // 避免 WebView 替换 HTTP 协议 src 时产生 1-2 帧黑屏闪烁。
    if (payload.readMode) {
      media.style.objectPosition = 'top center';
      media.style.transformOrigin = 'center top';
    }
    if (payload.liveRect && payload.liveRect.width >= 12 && payload.liveRect.height >= 12) {
      latestReadyRect = clampRectToStage(payload.liveRect, stage.getBoundingClientRect());
    }
    if (!morphEnded) return;
    if (readyWaitTimer !== null) {
      clearTimeout(readyWaitTimer);
      readyWaitTimer = null;
    }
    settleProxyIntoFinalBox(latestReadyRect);
  };

  const onMorphFinish = () => {
    if (morphEnded || cleaned) return;
    morphEnded = true;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    wrap.style.transform = `translate3d(${targetBox.left.toFixed(2)}px, ${targetBox.top.toFixed(2)}px, 0) scale(1, 1)`;
    media.style.transform = 'scale(1, 1)';
    // Detach WAAPI handlers before cancelling finished animations so Chromium does not queue spurious cancel cleanups.
    clearAnimHandlers(bgAnim);
    clearAnimHandlers(boxAnim);
    clearAnimHandlers(imgAnim);
    safeCancel(bgAnim);
    safeCancel(boxAnim);
    safeCancel(imgAnim);
    chromeAnims.forEach((anim) => {
      clearAnimHandlers(anim);
      safeCancel(anim);
    });
    restoreThumb();

    const currentViewerImg = backdropEl.querySelector<HTMLImageElement>('.viewer-img');
    if (currentViewerImg && currentViewerImg.complete && currentViewerImg.naturalWidth > 0) {
      settlePendingEnterProxy = null;
      const settleNow = () => {
        if (proxyRemoved || cleaned) return;
        // 解码回调后安全区仍可能变动，交接时以实时舞台和图片边界为准。
        const rawRect = currentViewerImg.getBoundingClientRect();
        const finalRect = rawRect.width >= 12 && rawRect.height >= 12 ? clampRectToStage(rawRect, stage.getBoundingClientRect()) : latestReadyRect;
        settleProxyIntoFinalBox(finalRect);
      };
      if (latestReadyRect === null && typeof currentViewerImg.decode === 'function') {
        void currentViewerImg.decode().catch(() => {}).then(settleNow);
      } else {
        settleNow();
      }
    } else if (currentViewerImg || (backdropEl.isConnected && !backdropEl.querySelector('.viewer-load-error'))) {
      // 原图仍在异步解码/下载时先用定格在目标位置的封面平稳承接，避免闪烁黑屏；
      // 等待上限对齐看图器加载超时（12s），避免弱网大图在 1.4s 时被提前切黑露扫描线。
      settlePendingEnterProxy = handleReady;
      readyWaitTimer = setTimeout(() => {
        readyWaitTimer = null;
        removeProxy();
      }, ENTER_READY_WAIT_TIMEOUT_MS);
    } else {
      removeProxy();
    }
    callDone();
  };

  const launchEnterMorph = () => {
    if (morphStarted || cleaned) return;
    morphStarted = true;
    cancelPrePaintWait = null;
    restorePrePaintMask();
    if (thumbEl) {
      thumbEl.style.visibility = 'hidden';
      thumbHidden = true;
    }
    bgAnim = backdropEl.animate(
      [{ backgroundColor: 'transparent' }, { backgroundColor: 'var(--image-viewer-background, rgba(0, 0, 0, 0.92))' }],
      { duration: VIEWER_OPEN_MS, easing: FLUID_MOTION_EASING, fill: 'both' },
    );
    if (topbar) chromeAnims.push(topbar.animate([{ opacity: 0, transform: 'translate3d(0,-10px,0)' }, { opacity: 1, transform: 'translate3d(0,0,0)' }], { duration: VIEWER_OPEN_MS, easing: FLUID_MOTION_EASING }));
    if (bottombar) chromeAnims.push(bottombar.animate([{ opacity: 0, transform: 'translate3d(-50%, 10px, 0)' }, { opacity: 1, transform: 'translate3d(-50%, 0, 0)' }], { duration: VIEWER_OPEN_MS, easing: FLUID_MOTION_EASING }));
    const morphed = animateProxyMorph(
      wrap,
      media,
      anchor,
      targetBox,
      targetBox.width,
      targetBox.height,
      VIEWER_OPEN_MS,
    );
    boxAnim = morphed.boxAnim;
    imgAnim = morphed.imgAnim;
    timer = setTimeout(onMorphFinish, VIEWER_OPEN_MS + 100);
    boxAnim.onfinish = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      onMorphFinish();
    };
    boxAnim.oncancel = cleanup;
  };

  settlePendingEnterProxy = handleReady;
  activeViewerCleanup = cleanup;

  const waitCancel = img ? waitForProxyPaintReady(img, sourceImg, launchEnterMorph) : null;
  if (waitCancel) {
    // 代理图解码就绪前整层看图遮罩保持透明且保留原缩略图可见，零白洞/闪黑（同时隐藏左右切换箭头）。
    prePaintMasked = true;
    backdropEl.style.opacity = '0';
    cancelPrePaintWait = waitCancel;
  } else {
    launchEnterMorph();
  }
  return cleanup;
}

/** 运行大图关闭时的容器收起动效；裁切回源缩略图方框且全程不透明，杜绝竖图上下溢出和重影糊化。 */
export function runImageViewerLeaveMorph(
  backdropEl: HTMLElement,
  snapshot: {
    displayRect: DOMRect | null;
    src: string;
    targetThumb: ImageMorphRect | null;
    closedBySwipe: boolean;
    sourceMedia?: HTMLImageElement | HTMLCanvasElement | null;
  },
  done: () => void,
): () => void {
  const activeStageImg = backdropEl.querySelector<HTMLImageElement>('.image-stage .viewer-img');
  const activeProxyMedia = backdropEl.querySelector<HTMLImageElement | HTMLCanvasElement>('.viewer-morph-proxy-img');
  const resolvedSourceMedia = snapshot.sourceMedia
    || (activeStageImg && activeStageImg.complete && activeStageImg.naturalWidth > 0 && snapshot.src === (activeStageImg.currentSrc || activeStageImg.src)
      ? activeStageImg
      : activeProxyMedia);
  // 提前把仍在屏的源画面同步绘入离线 Canvas，避免 cancelActiveImageViewerMorph 清理旧代理后失去像素。
  const presnapCanvas = snapshot.displayRect && !snapshot.closedBySwipe
    ? createProxyCanvasFromMedia(resolvedSourceMedia, snapshot.displayRect.width, snapshot.displayRect.height)
    : null;
  cancelActiveImageViewerMorph();
  if (prefersReducedMotion() || typeof backdropEl.animate !== 'function') {
    if (presnapCanvas) { presnapCanvas.width = 0; presnapCanvas.height = 0; }
    done();
    return () => {};
  }

  const clip = snapshot.targetThumb && !snapshot.closedBySwipe ? getThumbLandingClip(snapshot.targetThumb) : undefined;
  if (snapshot.closedBySwipe || !snapshot.displayRect || snapshot.displayRect.width < 12 || !snapshot.targetThumb || (!snapshot.src && !presnapCanvas) || clip === null) {
    if (presnapCanvas) { presnapCanvas.width = 0; presnapCanvas.height = 0; }
    const anim = backdropEl.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: FLUID_MOTION_EASING, fill: 'both' });
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (activeViewerCleanup === finish) activeViewerCleanup = null;
      safeCancel(anim);
      done();
    };
    const timer = setTimeout(finish, 260);
    anim.onfinish = finish;
    anim.oncancel = finish;
    activeViewerCleanup = finish;
    return finish;
  }

  const from = snapshot.displayRect;
  const to = snapshot.targetThumb;
  const thumbEl = to.element && to.element.isConnected ? to.element : null;
  const prevThumbVisibility = thumbEl ? thumbEl.style.visibility : '';
  const stage = backdropEl.querySelector<HTMLElement>('.image-stage');
  const stageImg = stage?.querySelector<HTMLImageElement>('.viewer-img') ?? null;
  const topbar = backdropEl.querySelector<HTMLElement>('.viewer-topbar');
  const bottombar = backdropEl.querySelector<HTMLElement>('.viewer-bottombar');

  // 裁切层固定在视口坐标中，图片按完整缩略图的位置缩回，露出的像素由列表边界决定。
  let clipLayer: HTMLDivElement | undefined;
  let clipAnim: Animation | undefined;
  if (clip) {
    clipLayer = document.createElement('div');
    clipLayer.className = 'viewer-morph-clip-layer';
    clipLayer.style.cssText = 'position:fixed;inset:0;z-index:3005;pointer-events:none';
    document.body.appendChild(clipLayer);
  }

  const { wrap, media, img, dispose } = createMorphClipProxy(
    from.width,
    from.height,
    4,
    from,
    snapshot.src,
    Boolean(to.isLong),
    clipLayer,
    presnapCanvas,
  );
  if (presnapCanvas) {
    presnapCanvas.width = 0;
    presnapCanvas.height = 0;
  }

  let morphStarted = false;
  let cleaned = false;
  let thumbHidden = false;
  let cancelPrePaintWait: (() => void) | null = null;
  let bgAnim: Animation | null = null;
  let boxAnim: Animation | null = null;
  let imgAnim: Animation | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    cancelPrePaintWait?.();
    cancelPrePaintWait = null;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (activeViewerCleanup === cleanup) activeViewerCleanup = null;
    safeCancel(bgAnim);
    safeCancel(boxAnim);
    safeCancel(imgAnim);
    safeCancel(clipAnim);
    dispose();
    clipLayer?.remove();
    if (thumbHidden && thumbEl) thumbEl.style.visibility = prevThumbVisibility;
    done();
  };

  const launchLeaveMorph = () => {
    if (morphStarted || cleaned) return;
    morphStarted = true;
    cancelPrePaintWait = null;
    wrap.style.visibility = '';
    if (thumbEl) {
      thumbEl.style.visibility = 'hidden';
      thumbHidden = true;
    }
    if (stage) stage.style.opacity = '0';
    if (topbar) topbar.style.opacity = '0';
    if (bottombar) bottombar.style.opacity = '0';

    if (clip && clipLayer) {
      // 落位前提前收进可见缩略图边缘，让卡片的点赞与转发区尽早露出。
      clipAnim = clipLayer.animate(
        [
          { clipPath: 'inset(0px)' },
          { clipPath: clip.viewport, offset: 0.4 },
          { clipPath: clip.landing, offset: 0.9 },
          { clipPath: clip.landing },
        ],
        { duration: VIEWER_CLOSE_MS, easing: FLUID_MOTION_EASING, fill: 'both' },
      );
    }

    bgAnim = backdropEl.animate(
      [{ backgroundColor: 'var(--image-viewer-background, rgba(0, 0, 0, 0.92))' }, { backgroundColor: 'transparent' }],
      { duration: VIEWER_CLOSE_MS, easing: FLUID_MOTION_EASING, fill: 'both' },
    );
    const morphed = animateProxyMorph(
      wrap,
      media,
      from,
      to,
      from.width,
      from.height,
      VIEWER_CLOSE_MS,
      clip ? to.borderRadius : undefined,
    );
    boxAnim = morphed.boxAnim;
    imgAnim = morphed.imgAnim;
    timer = setTimeout(cleanup, VIEWER_CLOSE_MS + 100);
    boxAnim.onfinish = cleanup;
    boxAnim.oncancel = cleanup;
  };

  activeViewerCleanup = cleanup;
  const waitCancel = img ? waitForProxyPaintReady(img, stageImg, launchLeaveMorph) : null;
  if (waitCancel) {
    // 退场代理图解码就绪前保留舞台画面，避免关闭瞬间黑闪 1 帧。
    wrap.style.visibility = 'hidden';
    cancelPrePaintWait = waitCancel;
  } else {
    launchLeaveMorph();
  }
  return cleanup;
}
