import { formatCommentTime } from '../../utils/commentList';
import { htmlToPlainText } from '../../utils/htmlText';
import type { NotificationCategory } from '../../utils/notificationCount';
import { getNotificationActor, getNotificationImage } from '../../utils/notificationItem';
import { getNotificationTargetRoute } from '../../utils/notificationNavigation';

// 保留旧分类路由，通知中心使用官方的三个快捷入口。
export const NOTIFICATION_TABS: Array<{ label: string; value: string; countKey: NotificationCategory }> = [
  { label: '通知', value: 'list', countKey: 'notification' },
  { label: '收到的赞', value: 'feedLikeList', countKey: 'like' },
  { label: '好友关注', value: 'contactsFollowList', countKey: 'follow' },
];

export const NOTIFICATION_QUICK_ENTRIES = [
  { label: '点赞', value: 'feedLikeList', countKey: 'like' },
  {
    label: '关注',
    value: 'contactsFollowList',
    countKey: 'follow',
    path: 'M17 7a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM3 18a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
  },
  {
    label: '私信',
    value: 'messages',
    countKey: 'message',
    path: 'M20 8l-8 5-8-5V6l8 5 8-5ZM20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Z',
  },
] as const;

/** 兼容旧入口，回复和两种 @ 均归入官方统一通知列表。 */
export function normalizeNotificationTab(value: unknown): string {
  const tab = String(value || 'list');
  return ['feedLikeList', 'contactsFollowList'].includes(tab) ? tab : 'list';
}

export function getNotificationCategoryForTab(tab: string): NotificationCategory {
  return NOTIFICATION_TABS.find((item) => item.value === tab)?.countKey || 'notification';
}

/** 与 getNotificationKey 同源的去重键，但不带行号，供增量合并识别已有条目。 */
export function getNotificationDedupeKey(item: any): string {
  const stableId = item?.id ?? item?.entityId ?? item?.targetId;
  if (stableId !== undefined && stableId !== null && String(stableId).trim()) return String(stableId).trim();
  const actor = item?.fromuid ?? item?.uid ?? item?.likeUid ?? '';
  const timestamp = item?.dateline ?? item?.likeTime ?? item?.lastUpdate ?? '';
  const content = String(item?.note || item?.message || item?.targetTitle || '').slice(0, 80);
  return [actor, timestamp, content].join(':');
}

/** 服务端第 1 页与已加载列表按稳定 key 去重合并：新通知插入头部，已有条目原样保留。 */
export function mergeNotificationRows(incoming: any[], existing: any[]): any[] {
  const existingKeys = new Set(existing.map((item) => getNotificationDedupeKey(item)));
  const fresh = incoming.filter((item) => !existingKeys.has(getNotificationDedupeKey(item)));
  return [...fresh, ...existing];
}

// 数据提取工具函数，容错处理（兼容不同通知类型字段：
// 通用 userInfo / 关注类 fromUserInfo / 点赞类 likeUserInfo / 私信类 messageUserInfo）
export function getNotificationAvatar(item: any, category: NotificationCategory): string {
  return getNotificationActor(item, category).avatar
    || item.messageUserInfo?.userAvatar
    || '';
}

export function getNotificationUsername(item: any, category: NotificationCategory): string {
  // 「酷友」既是官方占位昵称，也可能是真实昵称：只有原始字段为空才算缺失，
  // 否则昵称真叫「酷友」的用户会被显示成「匿名用户」。
  const raw = category === 'like'
    ? (item?.likeUsername || item?.likeUserInfo?.username || '')
    : (item?.fromusername
      || item?.fromUserInfo?.username
      || item?.username
      || item?.userInfo?.username
      || item?.title
      || '');
  const name = String(raw || '').trim();
  if (name) return name;
  return item.messageUserInfo?.username || '匿名用户';
}

/** 人物入口使用发起通知的用户，系统通知不生成无效主页。 */
export function getNotificationActorUid(
  item: any,
  category: NotificationCategory,
  currentUid?: string | number | null,
): string {
  const value = category === 'like'
    ? item.likeUid || item.like_uid || item.likeUserInfo?.uid
    : item.fromuid || item.from_uid || item.fromUserInfo?.uid || item.uid || item.userInfo?.uid || item.messageUserInfo?.uid;
  const uid = String(value || '');
  // 部分 system/notice 通知的 item.uid / userInfo.uid 是接收者本人 ID，
  // 兜底到它会让点头像跳到自己的主页；排除当前登录用户与系统消息。
  return /^[1-9]\d*$/.test(uid)
    && uid !== String(currentUid || '')
    && getNotificationUsername(item, category) !== '系统消息' ? uid : '';
}

export function getNotificationNote(item: any, currentTab: string): string {
  if (currentTab === 'feedLikeList') {
    const target = htmlToPlainText(String(item.feedTypeName || item.infoHtml || '动态'))
      .trim();
    return `赞了你的${target}`;
  }
  return item.note || item.message_title || item.feedInfo?.message_title || '';
}

export function getNotificationMessage(item: any): string {
  if (getNotificationImage(item) || getNotificationAdditionInfo(item)) return '';
  // 提取具体评论或动态内容
  if (item.message) return item.message;
  if (item.replyRows && Array.isArray(item.replyRows) && item.replyRows[0]) {
    return item.replyRows[0].message || '';
  }
  if (item.feedInfo?.message) return item.feedInfo.message;
  if (item.targetRow?.message) return item.targetRow.message;
  return '';
}

export function getNotificationAdditionInfo(item: any): string {
  // 官方右侧区域使用 addition_info，图片和富文本按同一字段择一显示。
  const text = item.addition_info || item.additionInfo;
  return typeof text === 'string' ? text.trim() : '';
}

export function getNotificationTarget(item: any): string {
  return item.addition_sub_info || item.additionSubInfo || item.targetTitle || item.feedInfo?.message_title || item.feedInfo?.title || '';
}

/** 正文只含一个站内链接时返回其路由；多个链接无法判断意图，保持不跳转。 */
export function resolveNotificationBodyRoute(item: any): string | null {
  const links = new Set<string>();
  for (const value of [item?.addition_info, item?.additionInfo, item?.note, item?.message, item?.message_title, item?.targetTitle, item?.infoHtml]) {
    if (typeof value !== 'string') continue;
    // 正文可能是实体编码的富文本，先还原 &amp; 再提取链接。
    const text = value.replace(/&amp;/g, '&');
    for (const match of text.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) links.add(match[1]);
    for (const match of text.matchAll(/https?:\/\/[^\s"'<>]+/gi)) links.add(match[0]);
  }
  if (links.size !== 1) return null;
  const link = [...links][0];
  // 复用统一解析，账号安全等无本地目标的链接仍按原规则过滤。
  return link ? getNotificationTargetRoute({ ...item, targetUrl: link }) : null;
}

export function getNotificationCopyableLink(item: any, href?: string): string {
  for (const value of [href, item?.targetUrl, item?.target_url, item?.webUrl, item?.web_url, item?.url]) {
    const text = String(value || '').replace(/&amp;/g, '&').trim();
    if (!text || text === '#' || /^javascript:/i.test(text)) continue;
    if (/^https?:\/\//i.test(text)) return text;
    // 相对路径只在用户实际点击的链接上提供，避免复制通知自身的已读参数地址。
    if (value === href && /^\/(?!\/)/.test(text)) return `https://www.coolapk.com${text}`;
  }
  return '';
}

export function formatNotificationTime(value: number | string | undefined): string {
  return formatCommentTime({ dateline: value }) || String(value || '');
}

export function getNotificationKey(item: any, category: string, index = 0): string {
  const stableId = item?.id ?? item?.entityId ?? item?.targetId;
  if (stableId !== undefined && stableId !== null && String(stableId).trim()) {
    return `${category}:${String(stableId)}`;
  }
  const actor = item?.fromuid ?? item?.uid ?? item?.likeUid ?? '';
  const timestamp = item?.dateline ?? item?.likeTime ?? item?.lastUpdate ?? '';
  // 无稳定 id 的系统/活动通知可能内容完全相同（同一条群发），此时只有行号能区分，
  // 否则 Vue 会复用错节点并在控制台告警。
  const content = String(item?.note || item?.message || item?.targetTitle || '').slice(0, 80);
  return `${category}:${actor}:${timestamp}:${content}:${index}`;
}

export function getNotificationUnreadCount(item: any): number {
  const count = Number(item?.unread_count ?? item?.unreadCount);
  if (Number.isFinite(count) && count > 0) return Math.floor(count);
  return Number(item?.isnew ?? item?.isNew ?? 0) > 0 ? 1 : 0;
}

export function getNotificationUnreadLabel(item: any): string {
  const count = getNotificationUnreadCount(item);
  return count > 99 ? '99+' : String(count);
}

export function isNotificationUnread(item: any): boolean {
  return getNotificationUnreadCount(item) > 0;
}
