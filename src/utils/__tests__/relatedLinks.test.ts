import { afterEach, describe, expect, it } from 'vitest';
import {
  buildFeedRelatedLinks,
  clearFeedRelatedCache,
  extractRelatedEntities,
  readCachedFeedRelatedEntities,
  writeCachedFeedRelatedEntities,
} from '../relatedLinks';

afterEach(() => {
  clearFeedRelatedCache();
});

describe('buildFeedRelatedLinks', () => {
  it('优先提取动态正文摘要，避免显示无意义的“xxx的动态”占位标题', () => {
    const links = buildFeedRelatedLinks([
      {
        id: '101',
        entityType: 'feed',
        title: 'x游魂混的动态',
        message_title: '',
        message: '<a href="/t/酷安夜话">#酷安夜话#</a> 真正有价值的动态正文内容',
        username: 'x游魂混',
        likenum: 128,
        replynum: 45,
        pic: 'https://image.coolapk.com/feed/cover.jpg',
      },
      {
        id: '102',
        entityType: 'feed',
        title: '乌冬冬呜咚咚咚的动态',
        message_title: '图文真实标题',
        message: '正文摘要',
        username: '乌冬冬呜咚咚咚',
        likenum: 12500,
        replynum: 0,
        pic: '//image.coolapk.com/feed/proto-relative.jpg',
      },
    ], '999');

    expect(links).toEqual([
      {
        to: '/feed/101',
        title: '#酷安夜话# 真正有价值的动态正文内容',
        author: 'x游魂混',
        stats: '128 赞 · 45 评论',
        thumbnail: 'https://image.coolapk.com/feed/cover.jpg',
        isQuestion: undefined,
      },
      {
        to: '/feed/102',
        title: '图文真实标题',
        author: '乌冬冬呜咚咚咚',
        stats: '1.3万 赞',
        thumbnail: 'https://image.coolapk.com/feed/proto-relative.jpg',
        isQuestion: undefined,
      },
    ]);
  });

  it('纯图片动态或无正文时回退到原始标题，并跳过当前动态、广告与重复项', () => {
    const links = buildFeedRelatedLinks([
      { id: '42', entityType: 'feed', message: '当前动态自己' },
      { id: '201', entityType: 'sponsorCard', title: '广告' },
      { id: '202', entityType: 'feed', title: '纯图作者的动态', message: '[图片] [图片]', username: '纯图作者' },
      { id: '202', entityType: 'feed', message: '重复条目' },
      {
        id: '303',
        entityType: 'feed',
        feedType: 'question',
        title: '哪款手机续航最好？',
        question_answer_num: 18,
        question_follow_num: 64,
      },
    ], '42');

    expect(links).toEqual([
      {
        to: '/feed/202',
        title: '纯图作者的动态',
        author: '纯图作者',
        stats: undefined,
        thumbnail: undefined,
        isQuestion: undefined,
      },
      {
        to: '/question/303',
        title: '哪款手机续航最好？',
        author: undefined,
        stats: '18 回答 · 64 关注',
        thumbnail: undefined,
        isQuestion: true,
      },
    ]);
  });

  it('展开嵌套实体卡片并过滤推广卡片', () => {
    const entities = extractRelatedEntities([
      { entityType: 'sponsorCard', entities: [{ id: '1', entityType: 'feed', message: '广告内容' }] },
      {
        entityType: 'card',
        entities: [
          { id: '101', entityType: 'feed', message: '相关动态 A', username: '甲' },
          { entityType: 'card', entityList: [{ id: '102', entityType: 'feed', message: '相关动态 B', username: '乙' }] },
        ],
      },
    ]);

    expect(entities.map(item => item.id)).toEqual(['101', '102']);
  });

  it('缓存非空相关阅读结果以便重开同一动态时保留展示', () => {
    writeCachedFeedRelatedEntities('75394260', [
      {
        id: '75400212',
        entityType: 'feed',
        title: 'x游魂混的动态',
        message: '真实正文内容',
        userInfo: { username: 'x游魂混' },
        likenum: 20,
        picArr: ['https://image.coolapk.com/feed/a.jpg'],
      },
    ]);

    const cached = readCachedFeedRelatedEntities('75394260');
    expect(buildFeedRelatedLinks(cached, '75394260')).toEqual([
      {
        to: '/feed/75400212',
        title: '真实正文内容',
        author: 'x游魂混',
        stats: '20 赞',
        thumbnail: 'https://image.coolapk.com/feed/a.jpg',
        isQuestion: undefined,
      },
    ]);
  });
});
