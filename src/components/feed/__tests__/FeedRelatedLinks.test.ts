import { mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { describe, expect, it } from 'vitest';
import FeedRelatedLinks from '../FeedRelatedLinks.vue';

describe('FeedRelatedLinks', () => {
  it('展示相关阅读的标题、作者互动元信息、问答徽标及缩略图', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div />' } },
        { path: '/feed/:id', component: { template: '<div />' } },
        { path: '/question/:id', component: { template: '<div />' } },
      ],
    });
    await router.push('/');
    await router.isReady();

    const wrapper = mount(FeedRelatedLinks, {
      props: {
        links: [
          {
            to: '/feed/101',
            title: '#酷安夜话# 一条有内容的动态',
            author: '酷友甲',
            stats: '88 赞 · 12 评论',
            thumbnail: 'https://image.coolapk.com/feed/a.jpg',
          },
          {
            to: '/question/202',
            title: '桌面端怎么配置代理？',
            stats: '6 回答',
            isQuestion: true,
          },
        ],
      },
      global: {
        plugins: [router],
        stubs: {
          AppImage: { props: ['src', 'imageClass'], template: '<img class="stub-thumb" :class="imageClass" :src="src" />' },
        },
      },
    });

    const items = wrapper.findAll('.related-link-item');
    expect(items).toHaveLength(2);
    expect(items[0].text()).toContain('#酷安夜话# 一条有内容的动态');
    expect(items[0].text()).toContain('酷友甲');
    expect(items[0].text()).toContain('88 赞 · 12 评论');
    expect(items[0].find('.stub-thumb.related-link-thumb').exists()).toBe(true);
    expect(items[0].find('.related-link-arrow').exists()).toBe(false);

    expect(items[1].find('.related-link-badge').text()).toBe('问答');
    expect(items[1].find('.related-link-arrow').exists()).toBe(true);
    wrapper.unmount();
  });

  it('空列表时不渲染区块', () => {
    const wrapper = mount(FeedRelatedLinks, {
      props: { links: [] },
      global: { stubs: { RouterLink: true } },
    });
    expect(wrapper.find('.feed-related-links').exists()).toBe(false);
    wrapper.unmount();
  });
});
