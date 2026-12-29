import type { CategoryItem } from '../../stores/topicHub';

export const TOPIC_ENTRY_URL = '/page?url=V11_VERTICAL_TOPIC';

// 宽度调节常量（支持持久化）
export const DEFAULT_LEFT_WIDTH = 300;
export const MIN_LEFT_WIDTH = 220;
export const MAX_LEFT_WIDTH = 480;

export const DEFAULT_RIGHT_WIDTH = 380;
export const MIN_RIGHT_WIDTH = 280;
export const MAX_RIGHT_WIDTH = 640;

export const MIN_CENTER_WIDTH = 480;

export function handleTabsWheel(e: WheelEvent) {
  const el = e.currentTarget as HTMLElement | null;
  if (!el || el.scrollWidth <= el.clientWidth + 1) return;
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
    el.scrollLeft += e.deltaY;
  }
}

export function getTopicName(topic: any): string {
  if (!topic) return '';
  if (typeof topic === 'string') return topic.replace(/^#|#$/g, '').trim();
  const raw = topic.title || topic.tag || topic.title_format || topic.entityTemplate || '';
  return String(raw).replace(/^#|#$/g, '').trim();
}

export function normalizeCategoryText(value: unknown): string {
  return value === undefined || value === null ? '' : String(value).trim();
}

export function normalizeCategoryList(value: any): CategoryItem[] {
  const source = Array.isArray(value)
    ? value
    : Array.isArray(value?.entities)
      ? value.entities
      : Array.isArray(value?.data)
        ? value.data
        : [];
  return source.map((item: any, index: number) => {
    const extra = item?.extraData || item?.extra_data || {};
    const title = normalizeCategoryText(item?.title || item?.name || item?.label);
    const url = normalizeCategoryText(item?.url || item?.link || item?.pageUrl || item?.page_url || item?.pageName || item?.page_name || extra?.url || extra?.pageName);
    const key = normalizeCategoryText(item?.id || item?.entityId || item?.entity_id || `${title}-${url}-${index}`);
    return { key, title, url };
  }).filter((item: CategoryItem) => item.title && item.url);
}

export function findHotCategory(items: CategoryItem[]): CategoryItem | undefined {
  return items.find((item) => item.title === '热门') || items.find((item) => item.title.includes('热门'));
}

export function normalizeCursor(value: unknown): string {
  return value === undefined || value === null ? '' : String(value).trim();
}

export function itemCursor(item: any): string {
  return normalizeCursor(item?.entityId ?? item?.id);
}

export function isTopicEntity(item: any): boolean {
  if (!item) return false;
  const type = item.entityType || '';
  if (type === 'topic' || type === 'tag') return true;
  if (item.title && (item.logo || item.pic || item.cover || item.follower_num || item.follownum || item.commentnum || item.hot_num)) {
    return true;
  }
  return false;
}

export function topicKey(item: any): string {
  const raw = item?.tag || item?.title || item?.title_format || item?.entityTemplate || '';
  return String(raw).replace(/^#|#$/g, '').trim().toLowerCase();
}
