import { htmlToPlainText } from './htmlText';
import { normalizeFeedImageItems } from './livePhoto';
import type { FeedItem } from '../types/feed';

export interface PrivateFeedCard {
  type: 'feed';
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

export function parsePrivateFeedCard(raw: unknown): PrivateFeedCard | null {
  try {
    const card = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!card || card.type !== 'feed') return null;
    const url = new URL(String(card.url || ''), 'https://www.coolapk.com');
    if (!['https://www.coolapk.com', 'https://coolapk.com', 'https://m.coolapk.com'].includes(url.origin) || !/^\/feed\/[1-9]\d*$/.test(url.pathname)) return null;
    return {
      type: 'feed', url: url.pathname, pic: safeImage(card.pic), title: htmlToPlainText(String(card.title || '')).slice(0, 120),
      sub_title: htmlToPlainText(String(card.sub_title || card.subTitle || '')).slice(0, 240),
      extra_text: htmlToPlainText(String(card.extra_text || card.extraText || '')).slice(0, 120),
      extra_pic: safeImage(card.extra_pic || card.extraPic),
    };
  } catch { return null; }
}
