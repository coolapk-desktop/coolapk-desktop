import { renderCoolapkRichText } from '../../utils/richText';
import { coolapkHtmlToPlainText } from '../../utils/sanitizeHtml';
import {
  getMessageSenderUid,
  getMessageUnreadCount,
  isMessageSentByCurrentUser,
} from '../../utils/messageUnread';

export interface ChatHistoryPaginationState {
  nextPage: number;
  firstItem: string;
  lastItem: string;
  hasMore: boolean;
}

export function getPinKey(session: any): string {
  return session?.isNewConversation ? '' : String(session?.ukey || '').trim();
}

export function isSessionPinned(session: any): boolean {
  return !!getPinKey(session) && Number(session.is_top ?? session.isTop) === 1;
}

export function getDateline(item: any) {
  return item.dateline || item.lastupdate || item.time || item.created_at || 0;
}

export function getPinSortTime(session: any): number {
  const time = getDateline(session);
  const numeric = Number(time);
  return Number.isFinite(numeric) ? (numeric < 10_000_000_000 ? numeric * 1000 : numeric) : Date.parse(time) || 0;
}

export const getEntityType = (item: any) => String(item?.entityType ?? item?.entity_type ?? '').trim();
export const getEntityTemplate = (item: any) => String(item?.entityTemplate ?? item?.entity_template ?? '').trim();
export const isFollowTipEntity = (item: any) => getEntityType(item) === 'messageExtra' && getEntityTemplate(item) === 'float';

/**
 * 从会话列表项中提取对方（聊天伙伴）的 uid。
 * 会话列表 API 返回 messageUid 字段专门表示对方 uid。
 */
export function getSessionPartnerUid(session: any, currentUserUid: string | number) {
  if (!session) return '';
  if (session.messageUid) return session.messageUid;

  // 兼容缺少 messageUid 的旧响应：根据 fromuid（发送者）和 uid（接收者）
  // 排除当前账号，避免自己发消息时把会话错误地指向自己的 UID。
  const senderUid = getMessageSenderUid(session);
  const recipientUid = String(session.uid ?? session.toUid ?? session.to_uid ?? '').trim();
  const myUid = String(currentUserUid || '').trim();
  if (myUid && senderUid === myUid && recipientUid) return recipientUid;
  if (myUid && recipientUid === myUid && senderUid) return senderUid;
  return session.fromuid || session.uid || '';
}

export const getSessionKey = (session: any) => String(session?.ukey || session?.id || '').trim();

export function getConversationKeyForSession(session: any, currentUserUid: string | number): string {
  return String(session?.ukey || session?.id || getSessionPartnerUid(session, currentUserUid) || '');
}

export function getBatchSessionKey(session: any): string {
  if (!session || session.isNewConversation) return '';
  return String(session.entityId || session.entity_id || getSessionKey(session)).trim();
}

export function getDeletableChatMessageId(message: any): string {
  const id = String(message?.id ?? '');
  return !message?.__localPending && /^[1-9]\d*$/.test(id) ? id : '';
}

export function clearSessionUnreadState(session: any) {
  if (!session) return;
  session.isnew = 0;
  session.isNew = false;
  session.unreadNum = 0;
  session.unread_num = 0;
  session.unread_count = 0;
  session.unreadCount = 0;
}

export function getSessionUnreadCount(session: any, currentUserUid: string | number) {
  return getMessageUnreadCount(session, currentUserUid);
}

export function getSessionUnreadLabel(session: any, currentUserUid: string | number) {
  const unreadCount = getSessionUnreadCount(session, currentUserUid);
  return unreadCount > 99 ? '99+' : String(unreadCount);
}

export function isSessionUnread(session: any, currentUserUid: string | number) {
  return getSessionUnreadCount(session, currentUserUid) > 0;
}

/** 服务端把自己发出的最后一条消息标为未读时，清除所有相关字段但保留其余会话数据。 */
export function normalizeSessionUnreadState(session: any, currentUserUid: string | number) {
  if (!session || !isMessageSentByCurrentUser(session, currentUserUid)) return session;
  const normalized = { ...session };
  clearSessionUnreadState(normalized);
  return normalized;
}

export function isSameSession(left: any, right: any, currentUserUid: string | number) {
  if (!left || !right) return false;
  const leftKey = getConversationKeyForSession(left, currentUserUid);
  const rightKey = getConversationKeyForSession(right, currentUserUid);
  if (leftKey && rightKey && leftKey === rightKey) return true;
  const leftUid = String(getSessionPartnerUid(left, currentUserUid) || '');
  const rightUid = String(getSessionPartnerUid(right, currentUserUid) || '');
  return Boolean(leftUid && rightUid && leftUid === rightUid);
}

/**
 * 从会话列表项中提取对方的用户名。
 * 优先使用 messageUsername，其次 fromusername。
 */
export const getUsername = (session: any) => {
  if (!session) return '未知酷友';
  return session.messageUsername || session.fromusername || session.username || '未知酷友';
};

/**
 * 从会话列表项中提取对方的头像 URL。
 * 优先使用 messageUserAvatar / fromUserAvatar（对方头像），
 * 而非 userAvatar（可能是自己的头像）。
 */
export const getSessionPartnerAvatar = (session: any) => {
  if (!session) return '';
  return session.messageUserAvatar || session.fromUserAvatar
    || session.messageUserInfo?.userAvatar || '';
};

// 会话列表摘要：message 可能为富文本 HTML，转纯文本展示
export const getLastMessage = (item: any) =>
  coolapkHtmlToPlainText(item.message || item.lastMessage || item.summary || item.last_message || '');

export const getMessageText = (item: any) => item.message || item.text || item.content || '';

export const getPicUrl = (msg: any) => {
  if (!msg) return '';
  const pic = msg.message_pic || msg.pic || msg.image;
  if (!pic) return '';
  // 私信图片消息走官方 showImage 接口（图片数据需登录态 + App Token 认证）
  if (msg.message_pic && msg.id) {
    return `https://api.coolapk.com/v6/message/showImage?id=${msg.id}&type=n`;
  }
  if (pic.startsWith('/')) {
    return `https://image.coolapk.com${pic}`;
  }
  return pic;
};

export const renderMessageContent = (msg: any) => {
  if (!msg) return '';
  const text = getMessageText(msg);
  if (!text) return '';
  return renderCoolapkRichText(text);
};

export const renderSessionLastMessage = (session: any) => {
  const text = getLastMessage(session);
  if (!text) return '';
  return renderCoolapkRichText(text);
};

export const getSystemNoticeText = (msg: any) => {
  if (!msg) return '';
  return msg.title || msg.message || msg.text || '';
};

export const isWarningNotice = (msg: any) => {
  const text = getSystemNoticeText(msg);
  return text.includes('交易') || text.includes('防骗') || text.includes('损失') || text.includes('现金') || text.includes('陌生人');
};

function padZero(num: number): string {
  return num < 10 ? `0${num}` : String(num);
}

/**
 * 会话列表时间显示（紧凑且清晰）：
 * - 今天：14:30
 * - 昨天：昨天
 * - 今年其他日期：08-25
 * - 往年（跨年）：2025-05-23
 */
export const formatSessionTime = (time: number | string) => {
  if (!time) return '';
  const date = new Date(typeof time === 'number' && time < 10000000000 ? time * 1000 : time);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = padZero(date.getHours());
  const minutes = padZero(date.getMinutes());

  const isToday = year === now.getFullYear() && date.getMonth() === now.getMonth() && day === now.getDate();
  if (isToday) {
    return `${hours}:${minutes}`;
  }

  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const isYesterday = year === yesterday.getFullYear() && date.getMonth() === yesterday.getMonth() && day === yesterday.getDate();
  if (isYesterday) {
    return '昨天';
  }

  if (year === now.getFullYear()) {
    return `${padZero(month)}-${padZero(day)}`;
  }

  return `${year}-${padZero(month)}-${padZero(day)}`;
};

/**
 * 聊天气泡消息时间显示：
 * - 今天：14:30
 * - 昨天：昨天 14:30
 * - 今年其他日期：08-25 14:30
 * - 往年（跨年）：2025-05-23 14:30
 */
export const formatMessageTime = (time: number | string) => {
  if (!time) return '';
  const date = new Date(typeof time === 'number' && time < 10000000000 ? time * 1000 : time);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = padZero(date.getHours());
  const minutes = padZero(date.getMinutes());
  const timeStr = `${hours}:${minutes}`;

  const isToday = year === now.getFullYear() && date.getMonth() === now.getMonth() && day === now.getDate();
  if (isToday) {
    return timeStr;
  }

  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const isYesterday = year === yesterday.getFullYear() && date.getMonth() === yesterday.getMonth() && day === yesterday.getDate();
  if (isYesterday) {
    return `昨天 ${timeStr}`;
  }

  if (year === now.getFullYear()) {
    return `${padZero(month)}-${padZero(day)} ${timeStr}`;
  }

  return `${year}-${padZero(month)}-${padZero(day)} ${timeStr}`;
};

export const formatTime = formatSessionTime;

export function isSelfMessage(msg: any, currentUserUid: string | number) {
  if (!msg || !msg.fromuid) return false;
  const myUid = String(currentUserUid || '');
  return String(msg.fromuid) === myUid;
}

export function getChatHistoryItemId(item: any): string {
  return String(item?.entityId ?? item?.entity_id ?? item?.id ?? '').trim();
}

export function getChatHistoryItemKey(item: any): string {
  const itemId = getChatHistoryItemId(item);
  if (itemId) return itemId;
  const dateline = String(item?.dateline ?? '');
  const sender = String(item?.fromuid ?? item?.fromUid ?? item?.uid ?? '');
  const message = String(item?.message ?? item?.messageText ?? '');
  const picture = String(item?.message_pic ?? item?.messagePic ?? '');
  return dateline || sender || message || picture ? `fallback:${dateline}:${sender}:${message}:${picture}` : '';
}

export function sortChatHistory(items: any[]): any[] {
  return [...items].sort((a, b) => (getDateline(a) || 0) - (getDateline(b) || 0));
}

export function mergeChatHistory(existing: any[], incoming: any[], prepend = false): any[] {
  const unmatchedIncoming = [...incoming];
  const existingIds = new Set(existing.filter((item) => !item.__localPending).map(getChatHistoryItemId).filter(Boolean));
  // 发送接口偶尔不返回消息 ID。历史记录到达后，用同一发送者、内容和时间
  // 对应的服务端消息替换临时气泡，每条历史消息最多匹配一个临时气泡。
  const reconciledExisting = existing.filter((item) => {
    if (!item.__localPending) return true;
    const matchIndex = unmatchedIncoming.findIndex((serverItem) =>
      getChatHistoryItemId(serverItem)
      && !existingIds.has(getChatHistoryItemId(serverItem))
      && String(serverItem.fromuid ?? serverItem.fromUid ?? '') === String(item.fromuid ?? '')
      && String(getMessageText(serverItem)) === String(getMessageText(item))
      && String(serverItem.message_pic ?? serverItem.messagePic ?? '') === String(item.message_pic ?? '')
      && Math.abs(Number(getDateline(serverItem)) - Number(getDateline(item))) <= 60,
    );
    if (matchIndex < 0) return true;
    unmatchedIncoming.splice(matchIndex, 1);
    return false;
  });
  const result = prepend ? [...incoming, ...reconciledExisting] : [...reconciledExisting, ...incoming];
  const seen = new Set<string>();
  return result.filter((item) => {
    const key = getChatHistoryItemKey(item);
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function getOldestChatHistoryCursor(items: any[]): string {
  for (const item of items) {
    // APK 会跳过关注提示等浮层，只用真实消息或时间项的 entityId 翻页。
    if (item.__localPending || (getEntityType(item) === 'messageExtra' && getEntityTemplate(item) !== 'time')) continue;
    const itemId = getChatHistoryItemId(item);
    if (itemId) return itemId;
  }
  return '';
}

export function getNewestChatHistoryCursor(items: any[]): string {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item.__localPending || (getEntityType(item) === 'messageExtra' && getEntityTemplate(item) !== 'time')) continue;
    const itemId = getChatHistoryItemId(item);
    if (itemId) return itemId;
  }
  return '';
}

export function mergeSessionsByKey(newer: any[], older: any[], currentUserUid: string | number): any[] {
  const seenKeys = new Set<string>();
  const seenPartners = new Set<string>();
  return [...newer, ...older].filter((session) => {
    // 同一聊天对象的临时会话、缓存和接口记录可能使用不同标识，必须同时按对方 UID 去重。
    const key = getSessionKey(session);
    const partnerUid = String(getSessionPartnerUid(session, currentUserUid) || '').trim();
    if (!key && !partnerUid) return false;
    const duplicate = Boolean((key && seenKeys.has(key)) || (partnerUid && seenPartners.has(partnerUid)));
    if (key) seenKeys.add(key);
    if (partnerUid) seenPartners.add(partnerUid);
    return !duplicate;
  });
}

export function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), timeoutMs);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timer);
        reject(error);
      },
    );
  });
}
