import { describe, expect, it } from 'vitest';
import { getCoolapkSmallIconUrl, getCoolapkThumbnailUrl, getImageUrlByQuality, getOriginalImageUrl, getStaticAnimatedImageUrl, isAnimatedImageUrl, isLivePhotoUrl, isPortraitLongImage } from '../image';

describe('动图地址判断', () => {
  it('识别 GIF、GIFV 以及带参数的地址', () => {
    expect(isAnimatedImageUrl('https://image.coolapk.com/a/demo.GIF?x=1')).toBe(true);
    expect(isAnimatedImageUrl('https://image.coolapk.com/a/demo.gifv#frame')).toBe(true);
    expect(isAnimatedImageUrl('data:image/gif;base64,R0lGODlh')).toBe(true);
  });

  it('不把静态缩略图和普通图片识别为动图', () => {
    expect(isAnimatedImageUrl('https://image.coolapk.com/a/demo.gif.m.jpg')).toBe(false);
    expect(isAnimatedImageUrl('https://image.coolapk.com/a/demo.jpg')).toBe(false);
  });

  it('高清处理不会破坏 GIF 原地址', () => {
    const url = 'https://image.coolapk.com/a/demo.gif';
    expect(getImageUrlByQuality(url, 'hd')).toBe(url);
  });

  it('下载时将带参数的静态封面还原为 GIF 原图', () => {
    for (const size of ['xs', 's', 'm', 'b', 't']) {
      const cover = `https://image.coolapk.com/a/demo.gif.${size}.jpg?token=1#frame`;
      expect(getOriginalImageUrl(cover)).toBe('https://image.coolapk.com/a/demo.gif?token=1#frame');
    }
    expect(getOriginalImageUrl('https://example.com/demo.gif.m.jpg?token=1')).toBe('https://example.com/demo.gif.m.jpg?token=1');
    const privateImage = 'https://api.coolapk.com/v6/message/showImage?id=123&token=1';
    expect(getOriginalImageUrl(privateImage)).toBe(privateImage);
  });

  it('关闭自动播放时可为酷安 GIF 生成静态封面', () => {
    expect(getStaticAnimatedImageUrl('https://image.coolapk.com/a/demo.gif?token=1'))
      .toBe('https://image.coolapk.com/a/demo.gif.m.jpg');
    expect(getStaticAnimatedImageUrl('https://example.com/demo.gif')).toBe('');
  });

  it('识别酷安 Live Photo 封面并保留原始地址', () => {
    const url = 'https://image.coolapk.com/feed/livepic@1080x1920.jpg?token=1';
    expect(isLivePhotoUrl(url)).toBe(true);
    expect(getImageUrlByQuality(url, 'hd')).toBe(url);
  });
});

describe('图片宽高比判断', () => {
  it('只把纵向超长图片识别为长图', () => {
    expect(isPortraitLongImage(0.4)).toBe(true);
    expect(isPortraitLongImage(0.7)).toBe(false);
    expect(isPortraitLongImage(2.2)).toBe(false);
  });

  it('忽略尚未加载或无效的宽高比', () => {
    expect(isPortraitLongImage(0)).toBe(false);
    expect(isPortraitLongImage(Number.NaN)).toBe(false);
  });
});

describe('Android 缩略图与小图标降维地址', () => {
  it('仅对 image.coolapk.com 改写缩略图后缀，不误伤 avatar.coolapk.com 与外站图片', () => {
    expect(getCoolapkThumbnailUrl('https://image.coolapk.com/feed/2026/a@2494x3326.jpg.m.jpg', 'xs'))
      .toBe('https://image.coolapk.com/feed/2026/a@2494x3326.jpg.xs.jpg');
    expect(getCoolapkThumbnailUrl('https://image.coolapk.com/feed/2026/a-livepic-xhdr@2494x3326.jpg', 's'))
      .toBe('https://image.coolapk.com/feed/2026/a-livepic-xhdr@2494x3326.jpg.s.jpg');
    expect(getCoolapkThumbnailUrl('https://avatar.coolapk.com/cover/15/60/74/10002.jpg', 's'))
      .toBe('https://avatar.coolapk.com/cover/15/60/74/10002.jpg');
    expect(getCoolapkThumbnailUrl('https://example.com/a.jpg', 'xs'))
      .toBe('https://example.com/a.jpg');
    expect(getCoolapkThumbnailUrl('https://image.coolapk.com/feed/demo.gif', 'xs'))
      .toBe('https://image.coolapk.com/feed/demo.gif');
  });

  it('按目录规则将话题/看看号/数码大尺寸图标映射为轻量 CDN 缩略图', () => {
    expect(getCoolapkSmallIconUrl('https://image.coolapk.com/feed_tag/2026/demo@2400x2400.png'))
      .toBe('https://image.coolapk.com/feed_tag/2026/demo@2400x2400.png.s.jpg');
    expect(getCoolapkSmallIconUrl('https://image.coolapk.com/dyh_logo/2026/demo@512x512.jpg'))
      .toBe('https://image.coolapk.com/dyh_logo/2026/demo@512x512.jpg.s.jpg');
    expect(getCoolapkSmallIconUrl('https://image.coolapk.com/product_logo/2026/demo@800x800.png'))
      .toBe('https://image.coolapk.com/product_logo/2026/demo@800x800.png.t.jpg');
    expect(getCoolapkSmallIconUrl('https://image.coolapk.com/feed/2026/photo@1080x1920.jpg'))
      .toBe('https://image.coolapk.com/feed/2026/photo@1080x1920.jpg');
  });
});
