import { EMOJI_MAP, getEmojiUrl } from './coolapkEmoji';
import { NIUNIU_EMOJI_MAP } from './niuniuEmojiData';
import { SYSTEM_EMOJIS } from './systemEmojiData';

export interface EmojiPicture { id: string; url: string }
export interface OnlineEmojiPicture extends EmojiPicture { title: string; preview: string }
export interface OnlineEmojiGroup { id: number; title: string }
export const isSystemEmoji = (text: string) => SYSTEM_EMOJIS.some(item => item.text === text);
const niuniuUrls = new Set(Object.values(NIUNIU_EMOJI_MAP));
const seen = new Set<string>();
const builtin = Object.entries(EMOJI_MAP).filter(([, source]) => {
  if (seen.has(source)) return false;
  seen.add(source); return true;
}).map(([name, source]) => ({ name, source, url: getEmojiUrl(name) }));
export const EMOJI_GROUPS = [
  { id: 'coolapk', title: '酷安表情', icon: 'fa-face-grin-wide', items: builtin.filter(item => !niuniuUrls.has(item.source) && !/^(?:c_|coolapk_emotion_(?:6[89]|7\d|80|8[5-9]|9[0-4])\.)/.test(item.source)) },
  { id: 'system', title: '系统 Emoji', icon: 'fa-face-smile', items: SYSTEM_EMOJIS.map(item => ({ name: item.text, url: '', label: item.name })) },
  { id: 'coolb', title: '酷币', icon: '', items: builtin.filter(item => /^(?:c_|coolapk_emotion_(?:6[89]|7\d|80|8[5-9]|9[0-4])\.)/.test(item.source)) },
  { id: 'niuniu', title: '牛牛', icon: '', items: builtin.filter(item => niuniuUrls.has(item.source)) },
];

function officialEmojiUrl(value: unknown): string {
  if (typeof value !== 'string' || !value) return '';
  try {
    const url = new URL(value.startsWith('//') ? `https:${value}` : value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
      && (url.hostname === 'coolapk.com' || url.hostname.endsWith('.coolapk.com')) ? url.href : '';
  } catch { return ''; }
}

export function normalizeOnlineEmojiGroups(data: unknown): OnlineEmojiGroup[] {
  if (!Array.isArray(data)) throw new Error('表情包列表格式异常');
  const groups = new Map<number, OnlineEmojiGroup>();
  for (const raw of data) {
    const id = Number(raw?.id);
    const title = typeof raw?.title === 'string' ? raw.title.trim() : '';
    if (Number.isInteger(id) && id > 0 && id <= 0xffffffff && title) groups.set(id, { id, title });
  }
  return [...groups.values()];
}

export function normalizeOnlineEmojiPictures(data: unknown): OnlineEmojiPicture[] {
  if (!Array.isArray(data)) throw new Error('表情图片列表格式异常');
  const pictures = new Map<string, OnlineEmojiPicture>();
  for (const raw of data) {
    const id = String(raw?.id || raw?.pic_id || '');
    const gif = Number(raw?.is_gif ?? raw?.isGif) === 1 ? officialEmojiUrl(raw?.gif_url ?? raw?.gifUrl) : '';
    const url = gif || officialEmojiUrl(raw?.url);
    if (id && url) pictures.set(id, { id, url, title: String(raw?.title || raw?.text || '在线表情'), preview: officialEmojiUrl(raw?.thumb_url ?? raw?.thumbUrl) || url });
  }
  return [...pictures.values()];
}

/** 收藏仅接受官方图片域名；不将服务端任意 URL 交给图片下载器。 */
export function normalizeEmojiPictures(data: unknown): EmojiPicture[] {
  if (!Array.isArray(data)) throw new Error('收藏表情列表格式异常');
  const ids = new Set<string>();
  return data.flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const id = String(item.id ?? '');
    if (!id || id === '0' || ids.has(id) || typeof item.url !== 'string') return [];
    const url = officialEmojiUrl(item.url);
    if (!url) return [];
    ids.add(id); return [{ id, url }];
  });
}

export function emojiPictureFile(dataUrl: string): File {
  const match = /^data:(image\/(?:png|jpe?g|pjpeg|gif|webp|avif|bmp|heic|heif))(?:;[^;,\r\n]+)*;base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(dataUrl);
  if (!match || match[2].length > 28_000_000) throw new Error('收藏表情不是受支持的图片，或图片过大');
  const binary = atob(match[2]);
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  const mime = match[1].toLowerCase().replace(/^image\/(?:jpg|pjpeg)$/, 'image/jpeg');
  const ext = mime.split('/')[1];
  return new File([bytes], `收藏表情.${ext}`, { type: mime });
}
