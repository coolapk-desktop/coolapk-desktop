import { describe, expect, it } from 'vitest';
import {
  extractArticleImages,
  extractArticleSegments,
  extractFeedSharedLinks,
  isArticleFeed,
  normalizeSharedLink,
} from '../articleContent';

describe('articleContent', () => {
  it('按原始顺序解析图文动态的文字、图片与 shareUrl 下载链接块', () => {
    const feed = {
      feedType: 'feedArticle',
      is_html_article: 1,
      message_raw_output: JSON.stringify([
        { type: 'text', message: '<a class="feed-link-tag" href="/t/poweramp?type=12">#poweramp#</a>' },
        { type: 'image', url: 'https://image.coolapk.com/1.jpg', description: '' },
        { type: 'image', url: 'https://image.coolapk.com/2.jpg', description: '' },
        { type: 'text', message: '运行系统要求：Android 5.0+' },
        { type: 'shareUrl', title: '夸克网盘分享', subTitle: '', url: 'https://pan.quark.cn/s/471042825416', logo: '' },
        { type: 'text', message: '提取码：8vPJ' },
      ]),
    };

    expect(isArticleFeed(feed)).toBe(true);
    expect(extractArticleImages(feed)).toEqual([
      'https://image.coolapk.com/1.jpg',
      'https://image.coolapk.com/2.jpg',
    ]);
    expect(extractArticleSegments(feed)).toEqual([
      { type: 'text', message: '<a class="feed-link-tag" href="/t/poweramp?type=12">#poweramp#</a>' },
      {
        type: 'images',
        startIndex: 0,
        images: [
          { url: 'https://image.coolapk.com/1.jpg', description: '' },
          { url: 'https://image.coolapk.com/2.jpg', description: '' },
        ],
      },
      { type: 'text', message: '运行系统要求：Android 5.0+' },
      {
        type: 'shareUrl',
        link: {
          title: '夸克网盘分享',
          url: 'https://pan.quark.cn/s/471042825416',
          image: '',
          description: 'https://pan.quark.cn/s/471042825416',
        },
      },
      { type: 'text', message: '提取码：8vPJ' },
    ]);
    expect(extractFeedSharedLinks(feed)).toEqual([
      {
        title: '夸克网盘分享',
        url: 'https://pan.quark.cn/s/471042825416',
        image: '',
        description: 'https://pan.quark.cn/s/471042825416',
      },
    ]);
  });

  it('为带独立图注的图片单独成段并保留全部图片的全局索引偏移', () => {
    const feed = {
      is_html_article: 1,
      message_raw_output: JSON.stringify([
        { type: 'image', url: 'https://img.example/1.jpg', description: '' },
        { type: 'image', url: 'https://img.example/2.jpg', description: '带说明的截图' },
        { type: 'image', url: 'https://img.example/3.jpg', description: '' },
      ]),
    };

    expect(extractArticleSegments(feed)).toEqual([
      { type: 'images', startIndex: 0, images: [{ url: 'https://img.example/1.jpg', description: '' }] },
      { type: 'images', startIndex: 1, images: [{ url: 'https://img.example/2.jpg', description: '带说明的截图' }] },
      { type: 'images', startIndex: 2, images: [{ url: 'https://img.example/3.jpg', description: '' }] },
    ]);
  });

  it('过滤非法协议链接，并支持无标题 shareUrl 回退到域名', () => {
    expect(normalizeSharedLink({ title: '危险', url: 'javascript:alert(1)' })).toBeNull();
    expect(normalizeSharedLink({ title: '', url: 'https://www.123pan.com/s/abc' })).toEqual({
      title: '123pan.com',
      url: 'https://www.123pan.com/s/abc',
      image: '',
      description: 'https://www.123pan.com/s/abc',
    });
    expect(normalizeSharedLink({ title: '', url: 'https://www.123pan.com/s/abc' }, { requireTitle: true })).toBeNull();
  });

  it('解析图文中的 card 块并与 extra_entities 关联', () => {
    const feed = {
      feedType: 'feedArticle',
      message_raw_output: JSON.stringify([
        { type: 'card', url: 'https://item.example.com/1' },
      ]),
      extra_entities: [
        {
          url: 'https://item.example.com/1',
          title: '测试商品',
          price: '199',
          cover: 'https://img.example.com/goods.jpg',
        },
      ],
    };

    expect(extractArticleSegments(feed)).toEqual([
      {
        type: 'shareUrl',
        link: {
          title: '测试商品',
          url: 'https://item.example.com/1',
          image: 'https://img.example.com/goods.jpg',
          description: '¥199',
        },
      },
    ]);
  });
});
