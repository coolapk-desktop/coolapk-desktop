import { createEditorTextNodes } from '../../../utils/editorTextNodes';
import { EMOJI_BASE, getEmojiUrl } from '../../../utils/coolapkEmoji';
import { getCommentDeviceTitle, getCommentImages } from '../../../utils/commentList';
import { getCachedUserProfileSync, reactiveUserProfileMap } from '../../../utils/userProfilePreloader';

export function getCommentText(item: any): string {
  const text = String(item?.message || item?.replyRowsText || '');
  if (!text || getCommentImages(item).length === 0) return text;
  return text.replace(/\[\s*图片\s*\]/gi, '').trim();
}

export function getCommentFloor(item: any): string {
  const value = item?.floor ?? item?.rank ?? '';
  return String(value).trim();
}

export function getCommentAvatar(item: any): string {
  const direct =
    item?.userAvatar ||
    item?.avatar ||
    item?.user_avatar ||
    item?.userSmallAvatar ||
    item?.userBigAvatar ||
    item?.userInfo?.userAvatar ||
    item?.userInfo?.avatar ||
    item?.userInfo?.user_avatar ||
    item?.userInfo?.userSmallAvatar ||
    item?.userInfo?.userBigAvatar;
  if (direct && typeof direct === 'string' && direct.trim()) {
    return direct.trim();
  }
  const uid = String(item?.uid || item?.fromUid || item?.userId || item?.userInfo?.uid || '').trim();
  if (uid) {
    const p = reactiveUserProfileMap[uid] || getCachedUserProfileSync(uid);
    const candidate =
      p?.userAvatar ||
      p?.avatar ||
      p?.user_avatar ||
      p?.userSmallAvatar ||
      p?.userBigAvatar ||
      p?.userInfo?.userAvatar ||
      p?.userInfo?.avatar;
    if (candidate && typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim();
    }
  }
  return '';
}

export function getCommentPluginUrl(item: any): string {
  const direct = item?.avatar_plugin_url || item?.userInfo?.avatar_plugin_url || item?.userAvatarPluginUrl;
  if (direct) return String(direct).trim();
  const uid = String(item?.uid || item?.fromUid || item?.userId || item?.userInfo?.uid || '').trim();
  if (uid) {
    const p = reactiveUserProfileMap[uid] || getCachedUserProfileSync(uid);
    return p?.avatar_plugin_url || p?.userInfo?.avatar_plugin_url || p?.userAvatarPluginUrl || '';
  }
  return '';
}

export function getCommentDeviceRom(item: any): string {
  return String(item?.deviceRom ?? item?.device_rom ?? '').trim();
}

export function getCommentDeviceTooltip(item: any): string {
  return [
    getCommentDeviceTitle(item),
    getCommentDeviceRom(item),
    String(item?.deviceBuild ?? item?.device_build ?? '').trim(),
  ].filter(Boolean).join(' · ');
}

export function getCommentUid(item: any): string {
  return String(
    item?.uid || item?.fromUid || item?.fromuid || item?.userId || item?.userInfo?.uid || item?.user_info?.uid || item?.user?.uid || ''
  ).trim();
}

export function itemKey(item: any): string {
  return String(item?.id ?? `${item?.uid ?? 'unknown'}:${item?.dateline ?? item?.infoHtml ?? ''}`);
}

export function formatLikeCount(count: number): string {
  if (count >= 10000) return `${(count / 10000).toFixed(1).replace(/\.0$/, '')}万`;
  if (count >= 1000) return `${(count / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(count);
}

export function resolveUploadedUrl(data: any): string {
  let url = '';
  if (typeof data === 'string') {
    url = data;
  } else if (data && typeof data === 'object') {
    url = data.url || data.pic || data.path || data.filename || '';
  }
  if (!url) throw new Error('上传图片失败：服务端未返回图片地址');
  if (url.startsWith('//')) url = `https:${url}`;
  else if (url.startsWith('/')) url = `https://image.coolapk.com${url}`;
  return url;
}

export function getPositiveNumber(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function getEmbeddedSubReplies(floor: any): any[] {
  if (Array.isArray(floor?.replyRows)) return floor.replyRows;
  if (Array.isArray(floor?.rlist)) return floor.rlist;
  return [];
}

export function getSubReplyTotal(floor: any): number | null {
  const embedded = getEmbeddedSubReplies(floor);
  // replynum 是楼中楼总数，replyRowsCount 是当前动态内嵌的条数；不能把
  // replyRowsMore 当成具体数量，它只是 APK 用来表示“还有更多”的标记。
  const replyNum = getPositiveNumber(floor?.replynum ?? floor?.replyNum);
  if (replyNum !== null) return Math.max(embedded.length, replyNum);

  const embeddedCount = getPositiveNumber(floor?.replyRowsCount);
  return embeddedCount !== null ? Math.max(embedded.length, embeddedCount) : null;
}

export function hasExplicitSubReplyMore(floor: any): boolean {
  return getPositiveNumber(floor?.replyRowsMore) !== null;
}

export function collectReplyIds(items: any[]): string[] {
  const result: string[] = [];
  const visit = (item: any) => {
    const id = String(item?.id ?? '').trim();
    if (id) result.push(id);
    const children = Array.isArray(item?.replyRows)
      ? item.replyRows
      : Array.isArray(item?.rlist)
        ? item.rlist
        : [];
    children.forEach(visit);
  };
  items.forEach(visit);
  return [...new Set(result)];
}

// 缓存的评论详情仅用于补齐设备、属地、长正文等静态元数据，不能拿旧相对时间文案或旧互动计数覆盖最新列表。
const REPLY_DETAIL_SKIP_KEYS = new Set([
  'dateline_text',
  'infoHtml',
]);
const REPLY_DETAIL_PRESERVE_LIVE_KEYS = new Set([
  'likenum',
  'likeNum',
  'like_num',
  'replynum',
  'replyNum',
  'replyRows',
  'replyRowsCount',
  'replyRowsMore',
  'rlist',
  'userAction',
  'isTop',
  'is_top',
]);
const REPLY_DETAIL_TIMESTAMP_KEYS = new Set([
  'dateline',
  'createTime',
  'created_at',
  'lastupdate',
  'lastUpdate',
]);

function hasMeaningfulReplyField(value: unknown): boolean {
  return value !== undefined
    && value !== null
    && value !== ''
    && value !== 0
    && (!Array.isArray(value) || value.length > 0);
}

export function mergeReplyDetailItem(item: any, detail: any): any {
  if (!detail) return item;
  const merged = { ...item };
  Object.entries(detail).forEach(([key, value]) => {
    if (REPLY_DETAIL_SKIP_KEYS.has(key)) return;
    if (!hasMeaningfulReplyField(value)) return;
    if (REPLY_DETAIL_PRESERVE_LIVE_KEYS.has(key) && item?.[key] !== undefined && item?.[key] !== null) return;
    if (REPLY_DETAIL_TIMESTAMP_KEYS.has(key) && hasMeaningfulReplyField(item?.[key])) return;
    merged[key] = value;
  });
  return merged;
}

export function createEmojiImg(name: string, _filename?: string): HTMLImageElement {
  const img = document.createElement('img');
  img.className = 'coolapk-emoji';
  img.src = getEmojiUrl(name) || `${EMOJI_BASE}coolapk_emotion_1_hahaha.png`;
  img.alt = `[${name}]`;
  img.title = name;
  img.setAttribute('data-emoji', `[${name}]`);
  img.setAttribute('contenteditable', 'false');
  return img;
}

export function parseTextToEditorNodes(text: string): Node[] {
  return createEditorTextNodes(text);
}

export function getEditorText(el: HTMLElement | null): string {
  if (!el) return '';
  let result = '';
  const traverse = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      result += node.textContent || '';
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const element = node as HTMLElement;
      if (element.tagName === 'IMG' && element.getAttribute('data-emoji')) {
        result += element.getAttribute('data-emoji');
      } else if (element.tagName === 'BR') {
        result += '\n';
      } else {
        node.childNodes.forEach(traverse);
        if (element.tagName === 'DIV' || element.tagName === 'P') {
          if (node.nextSibling) result += '\n';
        }
      }
    }
  };
  el.childNodes.forEach(traverse);
  return result;
}
