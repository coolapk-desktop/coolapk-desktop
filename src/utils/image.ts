import { useSettingsStore } from '../stores/settings';

export type ImageQualityMode = 'standard' | 'hd' | 'raw';

/** 判断图片地址是否指向可直接播放的 GIF 动图。 */
export function isAnimatedImageUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (/^data:image\/gif[;,]/i.test(trimmed)) return true;
  const path = trimmed.split(/[?#]/, 1)[0].toLowerCase();
  return /\.(?:gif|gifv)$/.test(path);
}

/**
 * 将酷安 CDN 的 GIF 原图转换为静态 JPEG 缩略图。返回空字符串表示该地址
 * 无法可靠生成静态封面，调用方可选择不在列表中加载它。
 */
export function getStaticAnimatedImageUrl(url: string): string {
  if (!isAnimatedImageUrl(url) || !isCoolapkImageHost(url)) return '';
  const baseUrl = url.replace(/(\.xs|\.s|\.m|\.b|\.t)\.jpg$/i, '').split(/[?#]/, 1)[0];
  return `${baseUrl}.m.jpg`;
}

/** 判断是否为酷安 Live Photo 的静态封面地址。实况视频由独立地址提供。 */
export function isLivePhotoUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  return /https?:\/\/\S+livepic\S*@\d+x\d+\.(?:jpg|jpeg|png|gif|webp)(?:[?#].*)?$/i.test(url.trim());
}

/**
 * 根据系统设置或指定的图片质量参数获取处理后的图片 URL
 * - 'standard': 标准 (轻量缩略图 .s.jpg)
 * - 'hd': 高清 (高清缩略图 .m.jpg)
 * - 'raw': 原图 (原图无损 URL)
 */
export function getImageUrlByQuality(url: string, targetQuality?: ImageQualityMode): string {
  if (!url || typeof url !== 'string') return '';
  if (isAnimatedImageUrl(url) || isLivePhotoUrl(url)) return url;
  if (!url.startsWith('http')) return url;

  // 不给非 酷安 CDN 图片追加后缀
  if (!isCoolapkImageHost(url)) return url;

  // 如果没有显式指定质量，则读取用户在设置中心的全局配置
  let quality = targetQuality;
  if (!quality) {
    try {
      const settingsStore = useSettingsStore();
      quality = settingsStore.settings.imageQuality || 'hd';
    } catch {
      quality = 'hd';
    }
  }

  // 先清洗 URL，剥离现有的 .xs.jpg、.m.jpg、.s.jpg、.b.jpg、.t.jpg 后缀及 query 参数
  const baseUrl = url.replace(/(\.xs|\.s|\.m|\.b|\.t)\.jpg$/i, '').split('?')[0];

  if (quality === 'raw') {
    return baseUrl; // 原图
  } else if (quality === 'standard') {
    return `${baseUrl}.s.jpg`; // 标准省流量缩略图
  } else {
    return `${baseUrl}.m.jpg`; // 高清推荐图
  }
}

/**
 * 仅对 `image.coolapk.com` 图片生成指定规格缩略图地址（不改写 `avatar.coolapk.com` 或外站地址）。
 * - `xs`: 480x480 方形裁切缩略图（适用于三列/多图方形宫格，显存占用仅 ~0.88MB）
 * - `s`: 720px 宽等比缩略图（适用于单图/二列图/评论图）
 * - `m`: 1080px 宽高清等比缩略图
 * - `t`: 120x120 图标缩略图（适用于 `product_logo` 等小图标）
 */
export function getCoolapkThumbnailUrl(url: string, size: 'xs' | 's' | 'm' | 't'): string {
  if (!url || typeof url !== 'string' || isAnimatedImageUrl(url)) return url;
  try {
    const parsed = new URL(url.trim());
    if (parsed.hostname !== 'image.coolapk.com' || !['http:', 'https:'].includes(parsed.protocol)) {
      return url;
    }
    const basePath = parsed.pathname.replace(/\.(?:xs|s|m|b|t)\.jpg$/i, '');
    return `${parsed.origin}${basePath}.${size}.jpg`;
  } catch {
    return url;
  }
}

/**
 * 酷安 `product_logo` 原图常为 800x800~1080x1080 PNG（每张解码耗时 25~30ms、占 2.4~4.4MB 显存），
 * 在小图标卡片位上改用 CDN 原生 120x120 `.t.jpg` 缩略图，兼顾清晰度与 40x 显存降幅。
 */
export function getCoolapkProductLogoThumbUrl(url: string): string {
  if (!url || typeof url !== 'string') return url;
  try {
    const parsed = new URL(url.trim());
    if (
      parsed.hostname !== 'image.coolapk.com'
      || !['http:', 'https:'].includes(parsed.protocol)
      || !parsed.pathname.includes('/product_logo/')
    ) {
      return url;
    }
    const basePath = parsed.pathname.replace(/\.(?:xs|s|m|b|t)\.jpg$/i, '');
    return `${parsed.origin}${basePath}.t.jpg`;
  } catch {
    return url;
  }
}

/**
 * 酷安小图标（话题图标 `/feed_tag/`、看看号图标 `/dyh_logo/`、数码图标 `/product_logo/`）原图常达
 * 1000x1000~2400x2400（单张 4~22MB RGBA 显存），在 20~64px 小图标位统一使用 CDN 小图：
 * - `/feed_tag/`、`/dyh_logo/`: `.s.jpg`（144x144，约 5KB / 0.08MB RGBA）
 * - `/product_logo/`: `.t.jpg`（120x120，约 4KB / 0.05MB RGBA）
 */
export function getCoolapkSmallIconUrl(url: string): string {
  if (!url || typeof url !== 'string' || isAnimatedImageUrl(url)) return url;
  try {
    const parsed = new URL(url.trim());
    if (parsed.hostname !== 'image.coolapk.com' || !['http:', 'https:'].includes(parsed.protocol)) {
      return url;
    }
    const basePath = parsed.pathname.replace(/\.(?:xs|s|m|b|t)\.jpg$/i, '');
    if (basePath.includes('/product_logo/')) return `${parsed.origin}${basePath}.t.jpg`;
    if (basePath.includes('/feed_tag/') || basePath.includes('/dyh_logo/')) return `${parsed.origin}${basePath}.s.jpg`;
    return url;
  } catch {
    return url;
  }
}

/**
 * 获取酷安动态列表/卡片默认渲染图 URL（跟随用户设置的图片质量）
 */
export function getHdImageUrl(url: string): string {
  return getImageUrlByQuality(url);
}

/** 酷安 HDR 标记位于 CDN 路径中，查询参数和外站同名文件不能用于打标。 */
export function isHdrImageUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.hostname === 'image.coolapk.com'
      && ['http:', 'https:'].includes(url.protocol)
      && /-[ux]?hdr@\d+x\d+\.[a-z]+(?=\.|$)/i.test(url.pathname);
  } catch { return false; }
}

/** 早期支持 HDR 的浏览器可能没有亮度限制属性，此时使用 CDN 普通缩略图显示。 */
export function needsSdrImagePreview(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(dynamic-range: high)').matches
    && !globalThis.CSS?.supports?.('dynamic-range-limit', 'standard');
}

/** 用酷安普通缩略图兼容旧内核，保留地址的查询参数。 */
export function getSdrImagePreviewUrl(url: string, quality: ImageQualityMode): string {
  try {
    const parsed = new URL(getOriginalImageUrl(url));
    if (parsed.hostname !== 'image.coolapk.com' || !['http:', 'https:'].includes(parsed.protocol)) return url;
    parsed.pathname += quality === 'standard' ? '.s.jpg' : '.m.jpg';
    return parsed.toString();
  } catch { return url; }
}

/** 检查真实主机边界，路径或查询参数里出现酷安域名不能命中 CDN。 */
function isCoolapkImageHost(value: string): boolean {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && (url.hostname === 'coolapk.com' || url.hostname.endsWith('.coolapk.com'));
  } catch { return false; }
}

/**
 * 获取无损原图 URL（剥离 .m.jpg / .s.jpg 缩略图后缀）
 */
export function getOriginalImageUrl(url: string): string {
  // 只还原图片 CDN 的缩略图后缀，保留鉴权参数及私信接口等其他地址。
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== 'image.coolapk.com') return url;
    parsed.pathname = parsed.pathname.replace(/\.(?:xs|s|m|b|t)\.jpg$/i, '');
    return parsed.toString();
  } catch {
    return url;
  }
}

/**
 * 判断图片是否为纵向长图。
 * 参数使用浏览器 naturalWidth / naturalHeight 得到的宽高比，避免把横幅图片误判成长图。
 */
export function isPortraitLongImage(widthHeightRatio: number, minimumHeightWidthRatio = 1.8): boolean {
  return Number.isFinite(widthHeightRatio)
    && widthHeightRatio > 0
    && widthHeightRatio <= 1 / minimumHeightWidthRatio;
}

/**
 * 图片 URL 协议白名单：仅放行 http/https、data:、blob: 与站内相对路径。
 * 用于直接交给 <img> 的路径（绕过 Rust 代理的降级分支），
 * 防止 file:、javascript: 等异常 scheme 被 WebView 加载/探测本地文件。
 */
export function sanitizeImageUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') || trimmed.startsWith('//')) return true;
  return /^(https?|data|blob):/i.test(trimmed);
}

/**
 * 从酷安图片 CDN 地址的 `@宽x高` 文件名标记提取原始像素宽高。
 */
export function parseUrlImageDimensions(url: string): { width: number; height: number } | null {
  if (!url || typeof url !== 'string') return null;
  const match = url.match(/@(\d+)x(\d+)(?:[.?#/_-]|$)/i);
  if (!match) return null;
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!(width > 0 && height > 0) || !Number.isFinite(width) || !Number.isFinite(height)) return null;
  return { width, height };
}

/**
 * 从酷安图片 CDN 地址的 `@宽x高` 文件名标记提前读取真实宽高比，
 * 用于图片未解码前即预留占位高度，避免首屏加载后整卡下推跳动。
 */
export function parseUrlImageRatio(url: string): number {
  const dims = parseUrlImageDimensions(url);
  if (!dims) return 0;
  const ratio = dims.width / dims.height;
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 0;
}
