import type { NotificationCategory } from './notificationCount';
import { isLikeNotificationItem } from './likeNotificationMute';

export interface NotificationActor {
  username: string;
  avatar: string;
}

/** 官方通知卡的操作绑定 target，而不是通知 ID 或正文中的链接。 */
export function getNotificationActionTarget(item: any) {
  const actorUid = Number(item.fromuid ?? item.from_uid ?? item.fromUserInfo?.uid);
  const type = item.target_type ?? item.targetType;
  const id = String(item.target_id ?? item.targetId ?? '');
  const action = item.userAction ?? item.user_action;
  if (!(actorUid >= 10000) || !action || !/^[1-9]\d*$/.test(id)) return null;
  if (type !== 'feed' && type !== 'feed_reply') return null;
  return { id, type, liked: Number(action.like) > 0 } as const;
}

/** 提醒开关绑定通知专用字段，不能用动态跳转目标或通知 ID 代替。 */
export function getNotificationMuteTarget(item: any) {
  const noteType = item.note_type ?? item.noteType;
  const targetType = item.mute_target_type ?? item.muteTargetType;
  const targetId = String(item.mute_target_id ?? item.muteTargetId ?? '');
  if (!['feed_reply', 'feed_reply_reply', 'feed_like', 'reply_like'].includes(noteType)
    || !['feed', 'feed_reply'].includes(targetType) || !/^[1-9]\d*$/.test(targetId)) return null;
  return { noteType, targetType, targetId, key: `${noteType}:${targetType}:${targetId}`, muted: Number(item.disallow_notify ?? item.disallowNotify) > 0 };
}

/** 官方点赞卡保留在点赞分类。单条删除只使用通知自身的 ID。 */
export function getNotificationDeleteTarget(item: any, inGroup: boolean) {
  const entityType = item.entityType ?? item.entity_type;
  const id = String(item.id ?? '');
  const noteType = String(item.note_type ?? item.noteType ?? '');
  if (entityType && !['notification', 'notificationV18', 'notificationV18Subitem'].includes(entityType)) return null;
  if (!/^[1-9]\d*$/.test(id) || noteType.includes('like') || isLikeNotificationItem(item)) return null;
  const subitem = entityType ? entityType === 'notificationV18Subitem' : inGroup;
  return { id, subitem, key: `${subitem ? 'subitem' : 'notification'}:${id}` };
}

/** 官方 NotificationRightInfo 仅将独立的酷安图片地址作为右侧缩略图。 */
export function getNotificationImage(item: any): string {
  const value = item?.addition_info || item?.additionInfo;
  if (typeof value !== 'string') return '';
  const text = value.trim();
  try {
    const url = new URL(text);
    return /^https?:$/.test(url.protocol) && url.hostname === 'image.coolapk.com' && !/\s/.test(text) ? text : '';
  } catch { return ''; }
}

/**
 * 点赞通知同时包含动态作者和点赞人，必须优先显示 like 字段，避免把自己显示成点赞人。
 */
export function getNotificationActor(
  item: any,
  category: NotificationCategory
): NotificationActor {
  if (category === 'like') {
    return {
      username: item?.likeUsername || item?.likeUserInfo?.username || '酷友',
      avatar: item?.likeAvatar || item?.likeUserInfo?.userAvatar || '',
    };
  }
  return {
    username: item?.fromusername
      || item?.fromUserInfo?.username
      || item?.username
      || item?.userInfo?.username
      || item?.title
      || '酷友',
    avatar: item?.fromUserAvatar
      || item?.fromUserInfo?.userAvatar
      || item?.userAvatar
      || item?.userInfo?.userAvatar
      || item?.pic
      || '',
  };
}
