import { describe, expect, it } from 'vitest';
import { filterUserOwnedFeeds } from '../userFeedOwnership';

describe('用户主页动态作者归属', () => {
  it('移除接口混入的其他作者动态，同时保留目标用户动态和无作者字段的实体', () => {
    const own = { id: '1', uid: '42', message: '自己的动态' };
    const foreign = { id: '2', userInfo: { uid: '99' }, message: '其他人的帖子' };
    const unknown = { id: '3', entityType: 'feed', message: '没有作者字段' };
    const ownForward = { id: '4', uid: 42, forwardFeed: { uid: '99' }, message: '本人转发' };
    const foreignWithPlaceholder = { id: '5', uid: '0', author: { id: 99 } };

    expect(filterUserOwnedFeeds([own, foreign, unknown, ownForward, foreignWithPlaceholder], '42')).toEqual([own, unknown, ownForward]);
  });

  it('未解析到主页 UID 时不丢弃数据', () => {
    const items = [{ id: '1', uid: '99' }];
    expect(filterUserOwnedFeeds(items, '')).toBe(items);
  });
});
