import { getGiftStock } from '../../utils/gameGifts';

export type AppFeedSort = 'lastupdate_desc' | 'dateline_desc' | 'popular';

export const DETAIL_TABS = [
  { key: 'detail', label: '应用详情' },
  { key: 'versions', label: '版本历史' },
  { key: 'discoverers', label: '发现者' },
  { key: 'discussions', label: '讨论' },
  { key: 'comments', label: '评论' },
  { key: 'gifts', label: '礼包' },
  { key: 'permissions', label: '权限' },
  { key: 'relatedApps', label: '相关应用' },
  { key: 'relatedAlbums', label: '相关专辑' },
];

export const APP_FEED_SORT_OPTIONS: { value: AppFeedSort; label: string }[] = [
  { value: 'lastupdate_desc', label: '最近回复' },
  { value: 'dateline_desc', label: '最新发布' },
  { value: 'popular', label: '热门' },
];

export function extractUrl(data: any, keys: string[]): string {
  if (!data) return '';
  if (typeof data === 'string') return data;
  if (typeof data !== 'object') return '';
  for (const key of keys) {
    const v = data[key];
    if (typeof v === 'string' && v) return v;
  }
  return '';
}

export function versionName(ver: any): string {
  return ver?.versionName || ver?.version_name || ver?.apkversionname || ver?.version || '未知版本';
}

/** 版本历史条目的 versionCode：字段名随接口版本变化，逐一兜底。 */
export function versionCodeOf(ver: any): string {
  return String(ver?.versioncode || ver?.apkversioncode || ver?.versionCode || ver?.version_code || ver?.apkVersionCode || ver?.apk_version_code || '');
}

/** 版本历史条目的 apkId：同一应用多来源安装包靠它区分任务。 */
export function versionApkIdOf(ver: any): string {
  return String(ver?.aid || ver?.id || ver?.apkid || ver?.apkId || ver?.entityId || '');
}

export function versionSize(ver: any): string {
  return ver?.versionSize || ver?.apkSizeFormatted || ver?.apksize || ver?.size || '';
}

export function versionDate(ver: any): string {
  const raw = ver?.versionDate || ver?.version_date || ver?.updateTime || ver?.lastupdate;
  if (typeof raw === 'number') {
    const d = new Date(raw * 1000);
    if (!isNaN(d.getTime())) {
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    }
  }
  return raw || '';
}

export function versionLog(ver: any): string {
  return ver?.changeLog || ver?.changelog || ver?.title || ver?.message || '';
}

export function recommendIcon(app: any): string {
  return app?.logo || app?.apkRomIcon || app?.icon || app?.pic || 'https://c2.coolapk.com/coolmarket/apk/default_avatar.png';
}

export function recommendName(app: any): string {
  return app?.appName || app?.title || app?.shorttitle || '推荐应用';
}

export function recommendMeta(app: any): string {
  return app?.apkSizeFormatted || app?.apkSize || app?.size || app?.downCountFormatted || app?.downCount || '';
}

export function giftLogo(gift: any): string {
  return gift?.logo || gift?.pic || gift?.icon || gift?.giftPic || '';
}

export function giftTitle(gift: any): string {
  return gift?.title || gift?.giftName || gift?.name || '酷安礼包';
}

export function giftDesc(gift: any): string {
  return gift?.description || gift?.desc || gift?.content || '';
}

export function giftStockInfo(gift: any) {
  return gift && typeof gift === 'object' ? getGiftStock(gift) : null;
}

export function permissionName(perm: any): string {
  if (typeof perm === 'string') return perm;
  if (perm && typeof perm === 'object') {
    return perm.label || perm.name || perm.permissionName || perm.sourceString || perm.title || '';
  }
  return '';
}

export function permissionDesc(perm: any): string {
  if (perm && typeof perm === 'object') {
    return perm.description || perm.desc || perm.subTitle || '';
  }
  return '';
}

export function albumIdOf(item: any): string {
  return String(item?.id ?? item?.albumId ?? item?.album_id ?? item?.entityId ?? '');
}

export function albumCoverOf(item: any): string {
  return item?.pic || item?.cover || item?.logo || item?.icon || '';
}

export function albumTitleOf(item: any): string {
  return item?.title || item?.name || item?.albumName || '未命名专辑';
}

export function albumAuthorOf(item: any): string {
  return item?.username || item?.userInfo?.username || '';
}

export function albumAppCountOf(item: any): number {
  const n = Number(item?.apkCount ?? item?.apk_count ?? item?.apknum ?? 0);
  return isNaN(n) ? 0 : n;
}

export function albumDescOf(item: any): string {
  return item?.description || item?.intro || '';
}

export function formatAlbumCount(num: number): string {
  if (num >= 10000) return (num / 10000).toFixed(1) + '万';
  if (num >= 1000) return (num / 1000).toFixed(1) + 'k';
  return num.toString();
}
