import type { Router } from 'vue-router';
import { CoolapkTauriAPI } from '../../api/coolapk';
import type { ConfigPageTab } from '../../types/settings';
import type { DiscoveryEntity } from '../../types/discovery';
import { decodeDiscoveryRouteSegment, resolveDiscoveryRoute } from '../../utils/discovery';
import { normalizeCoolapkRoute } from '../../utils/coolapkRoute';
import { isAnswerSearchEntity } from '../../utils/searchEntities';
import { isQuestionFeedEntity } from '../../utils/question';
import { isRatingFeedEntity } from '../../utils/rating';

export function getTabKey(tab: ConfigPageTab): string {
  return tab.page_name || tab.url || String(tab.id || tab.title);
}

export function isHeadlineConfigTab(tab: ConfigPageTab): boolean {
  return tab.page_name === 'V9_HOME_TAB_HEADLINE' || tab.url === '/main/headline' || tab.title === '头条';
}

export function isHeadlineFeedSubChannel(url: string): boolean {
  return url.includes('/feed/digestList');
}

export function isHotConfigTab(tab: ConfigPageTab): boolean {
  return tab.page_name === 'V9_HOME_TAB_RANKING' || tab.url.includes('RANKING') || tab.title === '热榜';
}

export function isNewsConfigTab(tab: ConfigPageTab): boolean {
  return tab.page_name === 'V11_HOME_TAB_NEWS' || tab.url.includes('NEWS') || tab.title === '快讯';
}

export function getFeedEntityId(item: any): string {
  return String(item?.entityId ?? item?.entity_id ?? item?.id ?? '').trim();
}

export function resolveHeadlineSubChannelIcon(entity: any): string {
  const explicitIcon = String(entity.icon || '').trim();
  if (explicitIcon.startsWith('fa-')) return `fas ${explicitIcon}`;
  const value = `${entity.title || ''} ${entity.url || ''}`.toLowerCase();
  if (value.includes('ai') || value.includes('人工智能')) return 'fas fa-robot';
  if (value.includes('活动') || value.includes('gift')) return 'fas fa-gift';
  if (value.includes('摄影') || value.includes('picture') || value.includes('photo')) return 'fas fa-camera';
  if (value.includes('热') || value.includes('hot')) return 'fas fa-newspaper';
  if (value.includes('值得') || value.includes('recommend')) return 'fas fa-check-circle';
  return 'fas fa-layer-group';
}

export function extractHeadlineUserItems(items: any[]): any[] {
  const users: any[] = [];
  const addUser = (item: any) => {
    const type = String(item?.entityType || item?.entity_type || item?.type || '').toLowerCase();
    // 动态实体也会带 uid；只有服务端明确标记为 user 的实体才进入排行榜，
    // 否则“值得看/热闻”等动态栏目会被误渲染成作者排行榜。
    if (!type.includes('user')) return;
    const uid = String(item?.uid || item?.userId || item?.user_id || '').trim();
    if (!item) return;
    if (!uid && !item.username) return;
    const sourceUrl = String(item.url || '').trim();
    const userUrl = /^#?\/u\/(\d+)/i.test(sourceUrl)
      ? `#/user/${sourceUrl.match(/^#?\/u\/(\d+)/i)?.[1]}`
      : sourceUrl || (uid ? `#/user/${encodeURIComponent(uid)}` : '');
    users.push({
      ...item,
      uid: uid || item.uid,
      url: userUrl,
    });
  };

  for (const item of items) {
    addUser(item);
    if (Array.isArray(item?.entities)) {
      for (const child of item.entities) addUser(child);
    }
  }
  return users;
}

export function normalizeHeadlinePageUrl(url: string): string {
  let trimmed = String(url || '').trim();
  if (!trimmed) return '';

  // 1. 去除 http/https 酷安域名
  const hostMatch = trimmed.match(/^https?:\/\/(?:[a-zA-Z0-9-]+\.)*coolapk\.com(\/.*)?$/i);
  if (hostMatch) {
    trimmed = hostMatch[1] || '/';
  }

  // 2. 解析 /page?url=
  if (trimmed.startsWith('/page?url=')) {
    const encodedAction = trimmed.slice('/page?url='.length).split('&')[0];
    try {
      trimmed = decodeURIComponent(encodedAction);
    } catch {
      trimmed = encodedAction;
    }
  }

  // 3. 去除可能残留的协议头或首尾空白
  trimmed = trimmed.replace(/^https?:\/\/[^/]+/i, '');
  return trimmed || url;
}

export function normalizeSubChannelUrl(rawUrl: string): string {
  let url = String(rawUrl || '').trim();
  if (!url) return '';
  // 如果是 coolapk 站内 http/https 链接，去掉域名部分，转换为站内 API 相对路径
  const match = url.match(/^https?:\/\/(?:[a-zA-Z0-9-]+\.)*coolapk\.com(\/.*)?$/i);
  if (match) {
    url = match[1] || '/';
  }
  return url;
}

export function findDefaultHeadlineSubPage(items: any[]): string {
  const card = items.find((item) => {
    const template = String(item?.entityTemplate || item?.entity_template || '');
    return (template === 'iconTabLinkGridCard' || template === 'iconLinkGridCard')
      && Array.isArray(item?.entities)
      && item.entities.some((entity: any) => String(entity?.url || '').trim());
  });
  if (!card) return '';
  const entities = card.entities as any[];
  const preferred = entities.find((entity) => String(entity?.title || '').trim() === '全部')
    || entities.find((entity) => String(entity?.url || '').trim());
  return String(preferred?.url || '').trim();
}

export function getHeadlineUserName(item: any): string {
  return String(item?.displayUsername || item?.username || item?.userInfo?.username || '酷友').trim();
}

export function getHeadlineUserVerify(item: any): string {
  const label = String(item?.verify_label || item?.verify_title || '').trim();
  return label.replace(/^酷安认证[:：]\s*/, '');
}

export function isAnswerHomeItem(item: unknown): boolean {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  const source = item as Record<string, unknown>;
  const explicitMarkers = [
    source.feedType,
    source.feed_type,
    source.entityType,
    source.entity_type,
    source.type,
    source.answerType,
    source.answer_type,
  ].map((value) => String(value ?? '').trim().toLowerCase());
  // 首页问答频道中的普通问题有时还会携带 answerId/回答统计字段，
  // 只有服务端明确把实体标成 answer 时才使用回答卡，避免把问题误画成“回答”。
  return explicitMarkers.some((value) => value === 'answer' || value === 'feed_answer' || value === 'question_answer')
    && isAnswerSearchEntity(source as any);
}

export function isQuestionHomeItem(item: unknown): boolean {
  return isQuestionFeedEntity(item);
}

export function isRatingHomeItem(item: unknown): boolean {
  return isRatingFeedEntity(item);
}

export function formatDyhCount(n: any): string {
  const num = Number(n) || 0;
  if (num >= 10000) return (num / 10000).toFixed(1) + '万';
  return String(num);
}

export function navigateHomePageEntity(router: Router, target: string, title: string) {
  const clean = target.replace(/^#/, '');
  const secondHand = clean.match(/^\/feed\/ershouList(?:\?|$)/i);
  const user = clean.match(/^\/user\/([^/?#]+)/i);
  const feed = clean.match(/^\/feed\/([^/?#]+)/i);
  const app = clean.match(/^\/(?:app|apk)\/([^/?#]+)/i);
  // 产品列表接口也使用 /product/ 前缀，只有数字 ID 才能跳转产品详情。
  const product = clean.match(/^\/product\/(\d+)(?=[/?#]|$)/i);
  const topic = clean.match(/^\/topic\/([^/?#]+)/i);
  const dyh = clean.match(/^\/dyh\/([^/?#]+)/i);
  const live = clean.match(/^\/live\/([^/?#]+)/i);
  if (secondHand) {
    const localRoute = normalizeCoolapkRoute(clean);
    if (localRoute) void router.push(localRoute);
    else void router.push({ path: '/page', query: { url: target, title, renderer: 'discovery' } });
  } else if (user) void router.push(`/user/${user[1]}`);
  else if (feed) void router.push(`/feed/${feed[1]}`);
  else if (app) void router.push(`/app/${encodeURIComponent(decodeDiscoveryRouteSegment(app[1]))}`);
  else if (product) void router.push(`/product/${product[1]}`);
  else if (topic) void router.push(`/topic/${encodeURIComponent(decodeDiscoveryRouteSegment(topic[1]))}`);
  else if (dyh) void router.push(`/dyh/${dyh[1]}`);
  else if (live && !/^detail$/i.test(live[1])) void router.push(`/live/${live[1]}`);
  else void router.push({ path: '/page', query: { url: target, title, renderer: 'discovery' } });
}

export function openHomePageEntity(router: Router, entity: DiscoveryEntity, externalLinkMode: any) {
  const routeInfo = resolveDiscoveryRoute(entity);
  if (!routeInfo) return;
  if (routeInfo.kind === 'web') {
    void CoolapkTauriAPI.openUrl(routeInfo.target, externalLinkMode);
    return;
  }
  navigateHomePageEntity(router, routeInfo.target, routeInfo.title || String(entity.title || ''));
}
