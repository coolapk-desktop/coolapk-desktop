import { EMOJI_BASE, EMOJI_MAP } from './coolapkEmoji';

const officialEmojiUrls = new Set(Object.values(EMOJI_MAP)
  .filter(file => /^[a-z0-9_]+\.png$/i.test(file))
  .map(file => EMOJI_BASE + file));

export function createEmojiImageFallback(fetchImage: (url: string) => Promise<string>) {
  const pending = new Map<string, Promise<string>>();

  return async (event: Event) => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || !image.matches('.coolapk-emoji, [data-coolapk-emoji]')) return;
    const source = image.src;
    if (!officialEmojiUrls.has(source)) return;

    // 正文和评论可能同时出现同一个表情，合并原生取图请求。
    let request = pending.get(source);
    if (!request) {
      request = fetchImage(source).finally(() => pending.delete(source));
      pending.set(source, request);
    }

    try {
      const data = await request;
      if (!image.isConnected || image.src !== source || !/^data:image\/(?:png|gif|webp|jpeg|avif);base64,/i.test(data)) return;
      // 保留 CDN 地址供右键查看、复制链接和保存原图使用。
      image.dataset.originalUrl = source;
      image.src = data;
    } catch {
      // 取图失败时保留表情的替代文字。
    }
  };
}
