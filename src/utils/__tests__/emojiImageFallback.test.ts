// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getEmojiUrl } from '../coolapkEmoji';
import { createEmojiImageFallback } from '../emojiImageFallback';

const source = getEmojiUrl('t耐克嘴');
const png = 'data:image/png;base64,AA==';

function addImage(url: string, isEmoji = true) {
  const image = document.createElement('img');
  image.classList.toggle('coolapk-emoji', isEmoji);
  image.src = url;
  document.body.append(image);
  return image;
}

function failImage(handler: ReturnType<typeof createEmojiImageFallback>, image: HTMLImageElement) {
  return handler({ target: image } as unknown as Event);
}

afterEach(() => document.body.replaceChildren());

describe('表情直连失败后取图', () => {
  it('合并相同表情的请求并保留右键使用的原始地址', async () => {
    const fetchImage = vi.fn(async () => png);
    const handler = createEmojiImageFallback(fetchImage);
    const thumbnail = addImage(source, false);
    thumbnail.dataset.coolapkEmoji = '';
    const images = [addImage(source), thumbnail];

    await Promise.all(images.map(image => failImage(handler, image)));
    await failImage(handler, images[0]);

    expect(fetchImage).toHaveBeenCalledExactlyOnceWith(source);
    for (const image of images) {
      expect(image.src).toBe(png);
      expect(image.dataset.originalUrl).toBe(source);
    }
  });

  it('忽略普通图片、内置表情和未登记的远程表情', async () => {
    const fetchImage = vi.fn(async () => png);
    const handler = createEmojiImageFallback(fetchImage);
    const images = [addImage(source, false), addImage(png), addImage('https://static.coolapk.com/emoticons/v9/unknown.png')];

    await Promise.all(images.map(image => failImage(handler, image)));

    expect(fetchImage).not.toHaveBeenCalled();
  });

  it('取图返回时忽略已移除或换地址的节点', async () => {
    const handler = createEmojiImageFallback(async () => png);
    const changed = addImage(source);
    const removed = addImage(source);
    const pending = [failImage(handler, changed), failImage(handler, removed)];
    changed.src = getEmojiUrl('受虐滑稽');
    removed.remove();

    await Promise.all(pending);

    expect(changed.src).toBe(getEmojiUrl('受虐滑稽'));
    expect(removed.src).toBe(source);
  });
});
