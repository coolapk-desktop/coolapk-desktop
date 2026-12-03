import { describe, expect, it } from 'vitest';
import { normalizeApkCommentHistory } from '../apkCommentHistory';

describe('normalizeApkCommentHistory', () => {
  it('兼容 Feed 形态的 turl、ttitle、tpic 与 apkname 字段', () => {
    const item = normalizeApkCommentHistory({
      id: '75334789',
      feedType: 'comment',
      ttitle: '酷安',
      turl: '/apk/com.coolapk.market',
      tpic: 'https://image.coolapk.com/apk_logo/coolapk.png',
      message: '很好用的社区客户端',
      dateline: 1733137176,
    });
    expect(item).not.toBeNull();
    expect(item?.appRoute).toBe('/app/com.coolapk.market');
    expect(item?.appTitle).toBe('酷安');
    expect(item?.appLogo).toBe('https://image.coolapk.com/apk_logo/coolapk.png');
    expect(item?.message).toBe('很好用的社区客户端');
  });

  it('过滤卡片项和无效 ID', () => {
    expect(normalizeApkCommentHistory({ id: '0', message: 'bad' })).toBeNull();
    expect(normalizeApkCommentHistory({ id: '123', entityType: 'card', message: 'skip' })).toBeNull();
  });
});
