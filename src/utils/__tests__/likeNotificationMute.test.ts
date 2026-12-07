import { describe, expect, it } from 'vitest';
import {
  LIKE_MUTE_PERMANENT,
  formatLikeNotificationMuteDescription,
  formatLikeNotificationMuteRemaining,
  formatLikeNotificationMuteTriggerLabel,
  getSelectedLikeMuteKey,
  isLikeNotificationItem,
  isLikeNotificationMuted,
  isLikeNotificationPermanentlyMuted,
  normalizeLikeNotificationMuteUntil,
  resolveLikeNotificationMuteUntil,
} from '../likeNotificationMute';

describe('点赞通知免打扰工具函数', () => {
  it('归一化合法与非法截止时间戳（保留永久忽略标记 -1）', () => {
    expect(normalizeLikeNotificationMuteUntil(0)).toBe(0);
    expect(normalizeLikeNotificationMuteUntil(LIKE_MUTE_PERMANENT)).toBe(LIKE_MUTE_PERMANENT);
    expect(normalizeLikeNotificationMuteUntil(-2)).toBe(0);
    expect(normalizeLikeNotificationMuteUntil(-100)).toBe(0);
    expect(normalizeLikeNotificationMuteUntil(1700000000123.9)).toBe(1700000000123);
    expect(normalizeLikeNotificationMuteUntil('invalid')).toBe(0);
    expect(normalizeLikeNotificationMuteUntil(NaN)).toBe(0);
  });

  it('按预设时长或永久忽略计算状态并生成简短文案', () => {
    const now = 1_000_000;
    expect(formatLikeNotificationMuteTriggerLabel(0, now)).toBe('忽略点赞');
    expect(formatLikeNotificationMuteDescription(0, now)).toContain('按时长或永久');

    const oneHourUntil = resolveLikeNotificationMuteUntil('1h', now);
    expect(oneHourUntil).toBe(now + 60 * 60 * 1000);
    expect(isLikeNotificationMuted(oneHourUntil, now)).toBe(true);
    expect(isLikeNotificationPermanentlyMuted(oneHourUntil)).toBe(false);
    expect(isLikeNotificationMuted(oneHourUntil, oneHourUntil)).toBe(false);
    expect(getSelectedLikeMuteKey(oneHourUntil, now + 10_000)).toBe('1h');
    expect(formatLikeNotificationMuteRemaining(oneHourUntil, now)).toBe('1小时');
    expect(formatLikeNotificationMuteTriggerLabel(oneHourUntil, now)).toBe('已忽略 1小时');
    expect(formatLikeNotificationMuteDescription(oneHourUntil, now)).toContain('1小时后恢复');

    const oneDayUntil = resolveLikeNotificationMuteUntil('1d', now);
    expect(getSelectedLikeMuteKey(oneDayUntil, now + 60_000)).toBe('1d');
    expect(formatLikeNotificationMuteRemaining(oneDayUntil, now)).toBe('1天');
    expect(formatLikeNotificationMuteTriggerLabel(oneDayUntil, now)).toBe('已忽略 1天');

    const threeDayUntil = resolveLikeNotificationMuteUntil('3d', now);
    expect(getSelectedLikeMuteKey(threeDayUntil, now + 60_000)).toBe('3d');
    expect(formatLikeNotificationMuteRemaining(threeDayUntil, now)).toBe('3天');
    expect(formatLikeNotificationMuteTriggerLabel(threeDayUntil, now)).toBe('已忽略 3天');

    const permanent = resolveLikeNotificationMuteUntil('permanent', now);
    expect(permanent).toBe(LIKE_MUTE_PERMANENT);
    expect(isLikeNotificationPermanentlyMuted(permanent)).toBe(true);
    expect(isLikeNotificationMuted(permanent, now)).toBe(true);
    expect(isLikeNotificationMuted(permanent, now + 365 * 24 * 60 * 60 * 1000)).toBe(true);
    expect(getSelectedLikeMuteKey(permanent, now)).toBe('permanent');
    expect(formatLikeNotificationMuteRemaining(permanent, now)).toBe('');
    expect(formatLikeNotificationMuteTriggerLabel(permanent, now)).toBe('已永久忽略');
    expect(formatLikeNotificationMuteDescription(permanent, now)).toBe('已永久忽略点赞提醒，可随时恢复');
  });

  it('准确识别普通通知流中的点赞通知条目', () => {
    expect(isLikeNotificationItem({ id: '1', url: '/feed/123?notificationV18Id=1&notificationV18Type=feedlike' })).toBe(true);
    expect(isLikeNotificationItem({ id: '2', note: '赞了你的评论' })).toBe(true);
    expect(isLikeNotificationItem({ id: '3', likeUid: '10086' })).toBe(true);
    expect(isLikeNotificationItem({ id: '5', note_type: 'reply_like', note: '小明等人赞了你的回复' })).toBe(true);
    expect(isLikeNotificationItem({ id: '4', note: '回复了你的评论', url: '/feed/123?notificationV18Id=4&notificationV18Type=reply' })).toBe(false);
  });
});
