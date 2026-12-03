import { describe, expect, it } from 'vitest';
import { createPrivateFeedCard, createPrivateReplyCard, parsePrivateFeedCard, privateCardRoute } from '../privateFeedCard';
import { chatSearchMatches, extractChatLinks } from '../chatHistoryIndex';
import { isFeedReportUrl } from '../feedReport';

describe('评论举报和私信内容', () => {
  it('接受官方 feed_reply 类型，限制站点和回复 ID', () => {
    expect(isFeedReportUrl('https://m.coolapk.com/mp/do?c=feed&m=report&type=feed_reply&id=12')).toBe(true);
    expect(isFeedReportUrl('https://m.coolapk.com/mp/do?c=feed&m=report&type=feed_reply&id=abc')).toBe(false);
    expect(isFeedReportUrl('https://evil.test/mp/do?c=feed&m=report&type=feed_reply&id=12')).toBe(false);
  });

  it('按官方动态格式构造卡片并安全读取收到的卡片', () => {
    const card = createPrivateFeedCard({ id: 75, username: '酷友', message: '<b>正文</b>', userAvatar: '//image.coolapk.com/avatar.png' }, []);
    expect(parsePrivateFeedCard(JSON.stringify(card))).toMatchObject({
      type: 'feed', url: '/feed/75', pic: 'https://image.coolapk.com/avatar.png', sub_title: '正文', extra_text: '酷友的动态',
    });
    expect(parsePrivateFeedCard({ type: 'feed', url: 'https://evil.test/feed/75' })).toBeNull();
    expect(parsePrivateFeedCard({ type: 'feed', url: '/feed/75', pic: 'https://evil.test/p.png' })?.pic).toBe('');
  });

  it('回复保留楼层定位，应用和话题只允许相应的酷安站内路径', () => {
    expect(createPrivateReplyCard({ username: '酷友', message: '<b>楼层内容</b>' }, 'https://www.coolapk.com/feed/75?rid=90')).toMatchObject({ url: '/feed/75?rid=90', sub_title: '楼层内容' });
    expect(privateCardRoute(parsePrivateFeedCard({ type: 'apk', url: '/apk/com.coolapk.app' })!)).toBe('/app/com.coolapk.app');
    expect(privateCardRoute(parsePrivateFeedCard({ type: 'topic', url: '/t/Android' })!)).toBe('/topic/Android');
    expect(parsePrivateFeedCard({ type: 'topic', url: '/feed/75' })).toBeNull();
    expect(parsePrivateFeedCard({ type: 'feed', url: '/feed/75?rid=abc' })).toBeNull();
    expect(parsePrivateFeedCard({ type: 'apk', url: 'https://user@www.coolapk.com/apk/com.coolapk.app' })).toBeNull();
  });

  it('聊天汇总只提取可打开的链接，搜索匹配正文与全角关键词', () => {
    expect(extractChatLinks('<a href="/feed/75">动态</a><a href="javascript:alert(1)">无效链接</a> https://www.coolapk.com/feed/75。'))
      .toEqual(['https://www.coolapk.com/feed/75']);
    expect(chatSearchMatches('<b>酷安 ＡＢＣ</b>', 'abc 酷安')).toBe(true);
    expect(chatSearchMatches('<b>酷安</b>', 'abc 酷安')).toBe(false);
  });
});
