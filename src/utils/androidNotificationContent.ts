import { CoolapkTauriAPI } from '../api/coolapk';
import { getNotificationActor } from './notificationItem';
import { getNotificationFeedId } from './notificationNavigation';
import { getMessageSenderUid, getRawMessageUnreadCount, isMessageSentByCurrentUser } from './messageUnread';
import type { DesktopNotifyOptions } from './desktopNotify';
import type { NotificationCategory } from './notificationCount';

/** Read only: do not mark notifications read until the user opens their destination. */
export async function androidNotificationContent(categories: NotificationCategory[], uid: string, total: number, allowReply = false): Promise<DesktopNotifyOptions> {
  const category = categories[0] || 'comment';
  const fallback = { title: '酷安新通知', body: `你有 ${total} 条未读通知，点击查看详情。`, category,
    route: category === 'message' ? '/messages' : '/notifications' };
  const types: Record<string, string> = { notification: 'list', comment: 'list', atMe: 'list', atComment: 'list', like: 'feedLikeList', follow: 'contactsFollowList' };
  if (!categories.length) return fallback;
  try {
    const response = category === 'message' ? await CoolapkTauriAPI.listMessages(1)
      : await CoolapkTauriAPI.getNotifications(types[category] || 'list', 1);
    const items = Array.isArray(response?.data) ? response.data : Array.isArray(response) ? response : [];
    const incoming = (entry: any) => !isMessageSentByCurrentUser(entry, uid);
    const item = category === 'message'
      ? items.find((entry: any) => incoming(entry) && getRawMessageUnreadCount(entry) > 0) || items.find(incoming)
      : items[0];
    if (!item) return fallback;
    const actor = getNotificationActor(item, category);
    const feedId = getNotificationFeedId(item);
    const sender = getMessageSenderUid(item);
    const partner = String(item.messageUid || sender || '');
    // 回复操作只采用明确的私信发送者或评论实体，正文链接仅用于跳转。
    const commentId = String(item.target_id ?? item.targetId ?? '');
    const noteType = item.note_type ?? item.noteType;
    const comment = ['notification', 'comment', 'atComment'].includes(category)
      && (item.target_type ?? item.targetType) === 'feed_reply'
      && (!noteType || ['feed_reply', 'feed_reply_reply'].includes(noteType))
      && String(item.fromuid ?? item.from_uid ?? '') !== uid
      && Number(item.isnew ?? item.isNew ?? 1) > 0
      && Number(item.unread_count ?? item.unreadCount ?? 1) <= 1
      && /^[1-9]\d*$/.test(commentId);
    const replyTarget: DesktopNotifyOptions['replyTarget'] = allowReply && categories.length === 1 && /^[1-9]\d*$/.test(uid)
      ? category === 'message' && sender === partner && sender !== uid && /^[1-9]\d*$/.test(sender) && getRawMessageUnreadCount(item) === 1
        ? { kind: 'message', id: sender, accountUid: uid }
        : comment ? { kind: 'comment', id: commentId, accountUid: uid } : undefined
      : undefined;
    return { ...fallback, title: actor.username,
      body: String(item.note || item.message || item.lastMessage || fallback.body), avatar: actor.avatar,
      route: category === 'message' && /^\d+$/.test(partner) ? `/messages?uid=${partner}`
        : feedId ? `/feed/${feedId}${replyTarget?.kind === 'comment' ? `?replyId=${commentId}` : ''}` : fallback.route,
      ...(replyTarget ? { replyTarget } : {}) };
  } catch { return fallback; }
}
