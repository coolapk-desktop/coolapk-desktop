import type {
  FavoriteCollectionSortDirection,
  FavoriteCollectionSortMode,
  FavoriteCollectionViewMode,
} from '../../types/settings';

export const COLLECTION_VIEW_MODES: Array<{ key: FavoriteCollectionViewMode; label: string; icon: string }> = [
  { key: 'large', label: '大图', icon: 'fas fa-th-large' },
  { key: 'single', label: '单栏', icon: 'fas fa-list' },
  { key: 'double', label: '双栏', icon: 'fas fa-columns' },
  { key: 'no-image', label: '无图', icon: 'fas fa-align-left' },
];

export const COLLECTION_SORT_MODES: Array<{ key: FavoriteCollectionSortMode; label: string }> = [
  { key: 'default', label: '默认顺序' },
  { key: 'name', label: '按名称' },
  { key: 'item-count', label: '按内容数' },
  { key: 'favorite-count', label: '按收藏数' },
  { key: 'follower-count', label: '按关注数' },
];

export const COLLECTION_SORT_DIRECTIONS: Array<{ key: FavoriteCollectionSortDirection; label: string }> = [
  { key: 'asc', label: '升序' },
  { key: 'desc', label: '降序' },
];

export const COLLECTION_GRADIENTS = [
  'linear-gradient(135deg, #10b981 0%, #047857 100%)',
  'linear-gradient(135deg, #0ea5e9 0%, #0369a1 100%)',
  'linear-gradient(135deg, #8b5cf6 0%, #6d28d9 100%)',
  'linear-gradient(135deg, #f59e0b 0%, #b45309 100%)',
  'linear-gradient(135deg, #ec4899 0%, #be185d 100%)',
  'linear-gradient(135deg, #14b8a6 0%, #0f766e 100%)',
  'linear-gradient(135deg, #64748b 0%, #334155 100%)',
];

export function firstValue(obj: any, keys: string[]) {
  for (const key of keys) {
    if (obj && obj[key] !== undefined && obj[key] !== null) return obj[key];
  }
  return undefined;
}

export function toBool(value: any) {
  return value === true || value === 1 || value === '1' || value === 'true';
}

export function collectionId(collection: any): string {
  return String(collection?.id || collection?.collectionId || collection?.entityId || '').trim();
}

export function collectionCover(collection: any): string {
  return String(firstValue(collection, ['cover', 'coverPic', 'cover_pic', 'pic', 'logo']) || '').trim();
}

export function getCollectionItemCount(collection: any): number {
  return Number(firstValue(collection, ['itemNum', 'item_num', 'itemnum', 'feedNum', 'feed_num', 'count']) ?? 0);
}

export function getCollectionFollowerCount(collection: any): number {
  return Number(firstValue(collection, ['follownum', 'followNum', 'follow_num']) ?? 0);
}

export function hasCollectionFollowers(collection: any): boolean {
  const val = firstValue(collection, ['follownum', 'followNum', 'follow_num']);
  return val !== undefined && val !== null;
}

export function getCollectionFavoriteCount(collection: any): number {
  return Number(firstValue(collection, ['favnum', 'favNum', 'fav_num', 'likeNum', 'like_num']) ?? 0);
}

export function hasCollectionFavorites(collection: any): boolean {
  const val = firstValue(collection, ['favnum', 'favNum', 'fav_num', 'likeNum', 'like_num']);
  return val !== undefined && val !== null && Number(val) > 0;
}

export function isDefaultCollection(collection: any): boolean {
  if (toBool(firstValue(collection, ['defaultCollected', 'default_collected', 'isDefault', 'is_default', 'isDefaultCollection']))) return true;
  const title = String(collection?.title || collection?.name || '').trim().toLowerCase();
  return (
    title === '默认收藏'
    || title === '默认收藏夹'
    || title === '默认收藏单'
    || title.startsWith('默认收藏')
    || title === 'default collection'
    || title === 'default favorites'
  );
}

export function collectionOwnerUid(collection: any): string {
  return String(firstValue(collection, ['uid', 'userId', 'user_id']) || collection?.userInfo?.uid || '').trim();
}

export function isOwnerCollectionForUser(collection: any, currentUid: string | number | undefined): boolean {
  if (!collectionId(collection)) return false;
  const ownerUid = collectionOwnerUid(collection);
  const myUid = String(currentUid || '').trim();
  return !ownerUid || !myUid || ownerUid === myUid;
}

export function canManageCollectionForUser(collection: any, currentUid: string | number | undefined): boolean {
  if (!collectionId(collection) || isDefaultCollection(collection)) return false;
  return isOwnerCollectionForUser(collection, currentUid);
}

export function getCollectionGradient(titleOrId?: string): string {
  const str = String(titleOrId || '').trim();
  if (!str) return COLLECTION_GRADIENTS[0];
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return COLLECTION_GRADIENTS[Math.abs(hash) % COLLECTION_GRADIENTS.length];
}

// 条目主键可能是 feed 的 id/entityId，也可能是收藏单条目的 collectionItemId，只按 f.id 过滤会漏删实体包装条目。
export function feedMatchesItemKey(item: any, key: string | number): boolean {
  const target = String(key);
  if (!target) return false;
  for (const field of ['id', 'entityId', 'entity_id', 'feedId', 'feed_id', 'collectionItemId', 'collection_item_id']) {
    const value = item?.[field];
    if (value !== undefined && value !== null && String(value) === target) return true;
  }
  return false;
}

export function collectionItemInfo(item: any) {
  return item?.collectionItem ?? item?.collection_item_info;
}

export function collectionItemId(item: any): string {
  for (const info of [item?.collectionItem, item?.collection_item_info]) {
    const id = info?.id || info?.itemId || info?.item_id;
    if (id) return String(id).trim();
  }
  return String(item?.collectionItemId || item?.collection_item_id || '').trim();
}

export function isCollectionItemTop(item: any): boolean {
  const info = collectionItemInfo(item);
  return toBool(info?.is_top ?? info?.isTop);
}

export function responseData(response: any): any {
  return response?.data?.data ?? response?.data ?? response;
}
