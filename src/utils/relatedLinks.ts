import { filterCloudBlockedFeeds } from './cloudBlockedKeywords';
import { htmlToPlainText } from './htmlText';
import { getSearchEntityKind, getSearchEntityRoute, isSponsorSearchEntity } from './searchEntities';

export interface FeedRelatedLink {
  to: string;
  title: string;
  author?: string;
  stats?: string;
  thumbnail?: string;
  isQuestion?: boolean;
}

const RELATED_CACHE_KEY = 'coolapk_feed_related_cache_v1';
const RELATED_CACHE_LIMIT = 40;
const RELATED_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface CachedRelatedEntry {
  updatedAt: number;
  entities: Record<string, unknown>[];
}

const memoryRelatedCache = new Map<string, CachedRelatedEntry>();
let storageHydrated = false;

const CACHED_ENTITY_KEYS = [
  'id',
  'entityId',
  'entity_id',
  'entityType',
  'entity_type',
  'entityTemplate',
  'entity_template',
  'type',
  'feedType',
  'feed_type',
  'feedTypeName',
  'feed_type_name',
  'questionId',
  'question_id',
  'answerId',
  'answer_id',
  'feedId',
  'feed_id',
  'url',
  'actionUrl',
  'action_url',
  'title',
  'message_title',
  'messageTitle',
  'message_brief',
  'messageBrief',
  'message',
  'description',
  'username',
  'likenum',
  'like_num',
  'likeNum',
  'replynum',
  'reply_num',
  'replyNum',
  'question_answer_num',
  'questionAnswerNum',
  'answer_num',
  'question_follow_num',
  'questionFollowNum',
  'follownum',
  'follow_num',
  'message_cover',
  'messageCover',
  'cover',
  'pic',
] as const;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function cleanPlainText(value: unknown): string {
  return htmlToPlainText(String(value ?? '')).replace(/\s+/g, ' ').trim();
}

function isGenericFeedTitle(text: string, author: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (/的(?:动态|回复|回答|图文|分享)$/.test(trimmed)) return true;
  if (author && (trimmed === `${author}的动态` || trimmed === `${author} 的动态`)) return true;
  return false;
}

function stripRedundantImagePlaceholder(text: string): string {
  return text.replace(/^(?:\[图片\]\s*)+|(?:\s*\[图片\])+$/g, '').trim();
}

function toPositiveInt(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function formatCompactCount(count: number): string {
  if (count >= 10000) {
    const wan = count / 10000;
    return `${wan >= 100 ? Math.round(wan) : Number(wan.toFixed(1))}万`;
  }
  return String(count);
}

function normalizeThumbnailUrl(raw: string): string {
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('//')) return `https:${raw}`;
  return '';
}

function extractThumbnail(item: Record<string, unknown>): string {
  const candidates: unknown[] = [
    item.message_cover,
    item.messageCover,
    item.cover,
    item.pic,
    Array.isArray(item.picArr) ? item.picArr[0] : '',
    Array.isArray(item.pic_arr) ? item.pic_arr[0] : '',
    Array.isArray(item.pics) ? item.pics[0] : '',
  ];
  for (const candidate of candidates) {
    const raw = typeof candidate === 'string' ? candidate.trim() : '';
    const normalized = raw ? normalizeThumbnailUrl(raw) : '';
    if (normalized) return normalized;
  }
  return '';
}

function buildStats(item: Record<string, unknown>, isQuestion: boolean): string {
  const parts: string[] = [];
  if (isQuestion) {
    const answers = toPositiveInt(item.question_answer_num ?? item.questionAnswerNum ?? item.answer_num ?? item.replynum ?? item.reply_num);
    const followers = toPositiveInt(item.question_follow_num ?? item.questionFollowNum ?? item.follownum ?? item.follow_num);
    if (answers) parts.push(`${formatCompactCount(answers)} 回答`);
    if (followers) parts.push(`${formatCompactCount(followers)} 关注`);
    return parts.join(' · ');
  }
  const likes = toPositiveInt(item.likenum ?? item.like_num ?? item.likeNum);
  const replies = toPositiveInt(item.replynum ?? item.reply_num ?? item.replyNum);
  if (likes) parts.push(`${formatCompactCount(likes)} 赞`);
  if (replies) parts.push(`${formatCompactCount(replies)} 评论`);
  return parts.join(' · ');
}

/**
 * 展开 `/v6/feed/relatedRecommendList` 返回的顶层条目和实体卡片子列表，跳过推广卡片。
 */
export function extractRelatedEntities(data: unknown, depth = 0): Record<string, unknown>[] {
  if (!Array.isArray(data) || depth > 3) return [];
  const result: Record<string, unknown>[] = [];
  for (const row of data) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
    const record = row as Record<string, unknown>;
    if (isSponsorSearchEntity(record)) continue;
    const nested = Array.isArray(record.entities)
      ? record.entities
      : Array.isArray(record.entityList)
        ? record.entityList
        : null;
    if (nested) {
      result.push(...extractRelatedEntities(nested, depth + 1));
    } else {
      result.push(record);
    }
  }
  return result;
}

function pickCacheableEntity(entity: Record<string, unknown>): Record<string, unknown> {
  const compact: Record<string, unknown> = {};
  for (const key of CACHED_ENTITY_KEYS) {
    const value = entity[key];
    if (value !== undefined && value !== null && value !== '') {
      compact[key] = value;
    }
  }
  if (!compact.username) {
    const userInfo = asRecord(entity.userInfo ?? entity.user_info);
    if (typeof userInfo.username === 'string' && userInfo.username.trim()) {
      compact.username = userInfo.username.trim();
    }
  }
  if (!compact.pic && !compact.message_cover && !compact.cover) {
    const thumb = extractThumbnail(entity);
    if (thumb) compact.pic = thumb;
  }
  return compact;
}

function hydrateRelatedCache() {
  if (storageHydrated) return;
  storageHydrated = true;
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(RELATED_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, CachedRelatedEntry>;
    if (!parsed || typeof parsed !== 'object') return;
    const now = Date.now();
    for (const [id, entry] of Object.entries(parsed)) {
      if (!entry || typeof entry.updatedAt !== 'number' || !Array.isArray(entry.entities)) continue;
      if (now - entry.updatedAt > RELATED_CACHE_TTL_MS || !entry.entities.length) continue;
      memoryRelatedCache.set(id, entry);
    }
  } catch {
    // 本地缓存损坏或不可用时退回实时请求。
  }
}

function persistRelatedCache() {
  if (typeof localStorage === 'undefined') return;
  try {
    const entries = [...memoryRelatedCache.entries()].slice(-RELATED_CACHE_LIMIT);
    localStorage.setItem(RELATED_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // 忽略存储空间不足等异常，仅保留内存缓存。
  }
}

/**
 * 读取指定动态已缓存的相关阅读实体。
 * 官方 `/v6/feed/relatedRecommendList` 存在服务端频控/曝光去重，重复打开同一动态常返回空列表；
 * 缓存非空结果可避免回看或重启应用后相关阅读消失。
 */
export function readCachedFeedRelatedEntities(feedId: string): Record<string, unknown>[] {
  if (!/^[1-9]\d*$/.test(feedId)) return [];
  hydrateRelatedCache();
  const entry = memoryRelatedCache.get(feedId);
  if (!entry) return [];
  if (Date.now() - entry.updatedAt > RELATED_CACHE_TTL_MS) {
    memoryRelatedCache.delete(feedId);
    persistRelatedCache();
    return [];
  }
  return entry.entities;
}

export function writeCachedFeedRelatedEntities(feedId: string, entities: Record<string, unknown>[]): void {
  if (!/^[1-9]\d*$/.test(feedId) || !entities.length) return;
  hydrateRelatedCache();
  const compact = entities.slice(0, 12).map(pickCacheableEntity);
  memoryRelatedCache.delete(feedId);
  memoryRelatedCache.set(feedId, { updatedAt: Date.now(), entities: compact });
  while (memoryRelatedCache.size > RELATED_CACHE_LIMIT) {
    const oldestKey = memoryRelatedCache.keys().next().value;
    if (oldestKey === undefined) break;
    memoryRelatedCache.delete(oldestKey);
  }
  persistRelatedCache();
}

export function clearFeedRelatedCache(): void {
  memoryRelatedCache.clear();
  storageHydrated = true;
  if (typeof localStorage !== 'undefined') {
    try { localStorage.removeItem(RELATED_CACHE_KEY); } catch { /* ignore */ }
  }
}

/**
 * 从 `/v6/feed/relatedRecommendList` 返回的实体中提取相关阅读条目。
 * 优先使用真实标题或正文摘要，避免普通动态被 Coolapk 默认占位标题（“xxx的动态”）覆盖。
 */
export function buildFeedRelatedLinks(
  entities: Record<string, unknown>[],
  currentFeedId: string,
  limit = 5,
): FeedRelatedLink[] {
  const links = new Map<string, FeedRelatedLink>();
  for (const item of filterCloudBlockedFeeds(entities)) {
    const kind = getSearchEntityKind(item);
    if (isSponsorSearchEntity(item) || !['feed', 'question', 'answer'].includes(kind)) continue;
    const to = getSearchEntityRoute(item);
    if (!to || !/^\/(?:feed|question)\/[1-9]\d*$/.test(to) || to === `/feed/${currentFeedId}` || links.has(to)) continue;

    const userInfo = asRecord(item.userInfo ?? item.user_info);
    const author = cleanPlainText(item.username ?? userInfo.username);
    const rawMessageTitle = cleanPlainText(item.message_title ?? item.messageTitle);
    const rawTitle = cleanPlainText(item.title);
    const cleanedBrief = cleanPlainText(item.message_brief ?? item.messageBrief);
    const cleanedMessage = cleanPlainText(item.message);
    const cleanedDescription = cleanPlainText(item.description);
    const rawBrief = stripRedundantImagePlaceholder(cleanedBrief);
    const rawMessage = stripRedundantImagePlaceholder(cleanedMessage);
    const rawDescription = stripRedundantImagePlaceholder(cleanedDescription);

    const title = [
      !isGenericFeedTitle(rawMessageTitle, author) ? rawMessageTitle : '',
      !isGenericFeedTitle(rawTitle, author) ? rawTitle : '',
      rawBrief,
      rawMessage,
      rawDescription,
      rawMessageTitle,
      rawTitle,
      cleanedBrief,
      cleanedMessage,
      cleanedDescription,
    ].find(Boolean) || '';

    if (!title) continue;
    const isQuestion = kind === 'question' || to.startsWith('/question/');
    const stats = buildStats(item, isQuestion);
    const thumbnail = extractThumbnail(item);
    links.set(to, {
      to,
      title,
      author: author || undefined,
      stats: stats || undefined,
      thumbnail: thumbnail || undefined,
      isQuestion: isQuestion || undefined,
    });
  }
  return [...links.values()].slice(0, limit);
}
