import { htmlToPlainText } from './htmlText';
import { normalizeFeedImageItems } from './livePhoto';
import type { FeedItem } from '../types/feed';

export interface PrivateFeedCard {
  type: 'feed' | 'apk' | 'topic';
  url: string;
  pic: string;
  title: string;
  sub_title: string;
  extra_text: string;
  extra_pic: string;
}

function safeImage(value: unknown): string {
  try {
    const url = new URL(String(value || ''), 'https://www.coolapk.com/');
    if (!value || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || !/(^|\.)coolapk\.com$/.test(url.hostname)) return '';
    return url.href;
  } catch { return ''; }
}

export function createPrivateFeedCard(feed: FeedItem, fallbackImages: unknown[]): PrivateFeedCard | null {
  const id = String(feed.id || '');
  if (!/^[1-9]\d*$/.test(id)) return null;
  const avatar = safeImage(feed.userAvatar || feed.userInfo?.userAvatar);
  return {
    type: 'feed',
    url: '/feed/' + id,
    pic: safeImage(normalizeFeedImageItems(fallbackImages)[0]?.coverUrl) || avatar,
    title: '',
    sub_title: htmlToPlainText(String(feed.title || feed.message || '')).trim().slice(0, 240),
    extra_text: htmlToPlainText(String(feed.username || feed.userInfo?.username || '酷友')).trim().slice(0, 80) + '的动态',
    extra_pic: avatar,
  };
}

export function createPrivateReplyCard(reply: Pick<FeedItem, 'message' | 'username' | 'userAvatar' | 'userInfo'> & { fromUserName?: string }, link: string): PrivateFeedCard | null {
  const name = String(reply.username || reply.fromUserName || reply.userInfo?.username || '酷友');
  return parsePrivateFeedCard({ type: 'feed', url: link, pic: reply.userAvatar || reply.userInfo?.userAvatar, title: name + '的回复', sub_title: reply.message });
}

export function privateCardRoute(card: PrivateFeedCard): string {
  if (card.type === 'apk') return card.url.replace(/^\/apk\//, '/app/');
  if (card.type === 'topic') return card.url.replace(/^\/t\//, '/topic/');
  return card.url;
}

export function parsePrivateFeedCard(raw: unknown): PrivateFeedCard | null {
  try {
    const card = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!card || !['feed', 'apk', 'topic'].includes(card.type)) return null;
    const url = new URL(String(card.url || ''), 'https://www.coolapk.com');
    if (!['https://www.coolapk.com', 'https://coolapk.com', 'https://m.coolapk.com'].includes(url.origin) || url.username || url.password) return null;
    const rid = url.searchParams.get('rid');
    let path = url.pathname;
    if (card.type === 'feed') {
      if (!/^\/feed\/[1-9]\d*$/.test(path) || (rid !== null && !/^[1-9]\d*$/.test(rid))) return null;
      if (rid) path += '?rid=' + rid;
    } else if (card.type === 'apk') {
      if (!/^\/apk\/[a-z0-9_]+(?:\.[a-z0-9_]+)+$/i.test(path)) return null;
    } else if (!/^\/t\/[^/]+$/.test(path) || !decodeURIComponent(path.slice(3)).trim()) return null;
    return {
      type: card.type, url: path, pic: safeImage(card.pic), title: htmlToPlainText(String(card.title || '')).slice(0, 120),
      sub_title: htmlToPlainText(String(card.sub_title || card.subTitle || '')).slice(0, 240),
      extra_text: htmlToPlainText(String(card.extra_text || card.extraText || '')).slice(0, 120),
      extra_pic: safeImage(card.extra_pic || card.extraPic),
    };
  } catch { return null; }
}
