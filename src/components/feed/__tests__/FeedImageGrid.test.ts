import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../../../stores/app';
import { useSettingsStore } from '../../../stores/settings';
import { ref } from 'vue';
import { detailImageScopeKey } from '../../../composables/useNoImageMode';

const mocks = vi.hoisted(() => ({
  openImageInSystemViewer: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../../api/coolapk', () => ({
  CoolapkTauriAPI: {
    openImageInSystemViewer: mocks.openImageInSystemViewer,
    getImageDataUrl: vi.fn().mockResolvedValue('data:image/png;base64,AA'),
  },
}));

import FeedImageGrid from '../FeedImageGrid.vue';

const originalUserAgent = navigator.userAgent;
const originalPlatform = navigator.platform;

function stubIOSDevice() {
  Object.defineProperty(window.navigator, 'userAgent', {
    value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15',
    configurable: true,
  });
  Object.defineProperty(window.navigator, 'platform', { value: 'iPhone', configurable: true });
}

function mountGrid() {
  return mount(FeedImageGrid, {
    props: { images: ['https://img.example/1.jpg', 'https://img.example/2.jpg'] },
    global: { stubs: { LivePhotoPreview: true } },
  });
}

describe('FeedImageGrid 点击打开方式', () => {
  it('只自动播放第一张 GIF，即使前面有普通图片', async () => {
    const settings = useSettingsStore();
    settings.settings.autoPlayGif = true;
    const wrapper = mount(FeedImageGrid, {
      props: { images: ['https://image.coolapk.com/1.gif', 'https://image.coolapk.com/2.jpg'] },
      global: { stubs: { LivePhotoPreview: true } },
    });
    try {
      expect(wrapper.findComponent({ name: 'LivePhotoPreview' }).props('gifAutoPlay')).toBe(true);
      await wrapper.setProps({ images: ['https://image.coolapk.com/2.jpg', 'https://image.coolapk.com/1.gif', 'https://image.coolapk.com/3.gif'] });
      expect(wrapper.findAllComponents({ name: 'LivePhotoPreview' }).map(preview => preview.props('gifAutoPlay'))).toEqual([false, true, false]);
      await wrapper.setProps({ images: ['https://image.coolapk.com/1.gif'] });
      settings.settings.autoPlayGif = false;
      await flushPromises();
      expect(wrapper.findComponent({ name: 'LivePhotoPreview' }).props('gifAutoPlay')).toBe(false);
    } finally { wrapper.unmount(); }
  });
  it('桌面多图响应排列开关，单图和评论保留原布局', async () => {
    const settings = useSettingsStore();
    const wrapper = mountGrid();
    try {
      expect(wrapper.classes()).not.toContain('adaptive-images');
      settings.settings.adaptiveFeedImages = true;
      await flushPromises();
      expect(wrapper.classes()).toContain('adaptive-images');
      await wrapper.setProps({ variant: 'comment' });
      expect(wrapper.classes()).not.toContain('adaptive-images');
      await wrapper.setProps({ variant: 'feed', images: ['https://img.example/1.jpg'] });
      expect(wrapper.classes()).not.toContain('adaptive-images');
      await wrapper.setProps({ images: ['https://img.example/1.jpg', 'https://img.example/2.jpg'] });
      settings.settings.adaptiveFeedImages = false;
      await flushPromises();
      expect(wrapper.classes()).not.toContain('adaptive-images');
    } finally { wrapper.unmount(); }
  });

  it('移动设备开启自适应排列仍保留原宫格', () => {
    stubIOSDevice();
    useSettingsStore().settings.adaptiveFeedImages = true;
    const wrapper = mountGrid();
    try { expect(wrapper.classes()).not.toContain('adaptive-images'); }
    finally { wrapper.unmount(); }
  });
  it('无图模式下详情配图可进入大图查看器，列表继续隐藏配图', async () => {
    const settings = useSettingsStore();
    settings.settings.noImageMode = settings.settings.showImagesInDetail = true;
    settings.settings.imageOpenMode = 'internal';
    const list = mountGrid();
    const detail = mount(FeedImageGrid, { props: { images: ['https://img.example/detail.jpg'] }, global: { provide: { [detailImageScopeKey as symbol]: ref(true) }, stubs: { LivePhotoPreview: true } } });
    try {
      expect(list.find('.feed-image-grid').exists()).toBe(false);
      await detail.get('.grid-item').trigger('click');
      expect(useAppStore().activeImageViewer?.fromDetail).toBe(true);
      expect(settings.settings.noImageMode).toBe(true);
    } finally { list.unmount(); detail.unmount(); }
  });
  it('retains measured image ratios across recycling so long-image layout does not jump', async () => {
    const images = ['https://img.example/tall.jpg'];
    const first = mount(FeedImageGrid, { props: { images }, global: { stubs: { LivePhotoPreview: true } } });
    first.findComponent({ name: 'LivePhotoPreview' }).vm.$emit('load', { target: { naturalWidth: 800, naturalHeight: 2400 } });
    await flushPromises();
    const ratios = first.emitted('update:imageRatios')?.[0]?.[0] as Record<string, number>;
    expect(first.find('.long-image-badge').exists()).toBe(true);
    first.unmount();
    const restored = mount(FeedImageGrid, { props: { images, imageRatios: ratios }, global: { stubs: { LivePhotoPreview: true } } });
    expect(restored.find('.long-image-badge').exists()).toBe(true);
    expect(restored.find('.grid-item').classes()).toContain('has-natural-size');
    restored.unmount();
  });
  it.each([[1200, 800], [800, 1080]])('保留普通单图的布局比例，避免图片释放或子树重建后高度塌缩（%s×%s）', async (width, height) => {
    const images = ['https://img.example/single.jpg'];
    const first = mount(FeedImageGrid, { props: { images }, global: { stubs: { LivePhotoPreview: true } } });
    first.findComponent({ name: 'LivePhotoPreview' }).vm.$emit('load', { target: { naturalWidth: width, naturalHeight: height } });
    await flushPromises();
    const ratios = first.emitted('update:imageRatios')?.[0]?.[0] as Record<string, number>;
    expect((first.get('.grid-item').element as HTMLElement).style.aspectRatio).toBe(`${width / height} / 1`);
    first.unmount();
    const restored = mount(FeedImageGrid, { props: { images, imageRatios: ratios }, global: { stubs: { LivePhotoPreview: true } } });
    // 图片尚未重新加载时，父卡片保存的尺寸就应当能撑住布局。
    expect((restored.get('.grid-item').element as HTMLElement).style.aspectRatio).toBe(`${width / height} / 1`);
    expect(restored.find('.is-long-image').exists()).toBe(false);
    restored.unmount();
  });

  it('从图片 URL 的 @WxH 标记提前预留单图宽高比与长图状态，加载后同比例不再重复触发更新', async () => {
    const normal = mount(FeedImageGrid, {
      props: { images: ['https://image.coolapk.com/feed/2026/sample@1200x800.jpg.m.jpg'] },
      global: { stubs: { LivePhotoPreview: true } },
    });
    expect(normal.find('.grid-item').classes()).toContain('has-natural-size');
    expect((normal.get('.grid-item').element as HTMLElement).style.aspectRatio).toBe('1.5 / 1');
    normal.findComponent({ name: 'LivePhotoPreview' }).vm.$emit('load', { target: { naturalWidth: 1200, naturalHeight: 800 } });
    await flushPromises();
    expect(normal.emitted('update:imageRatios')).toBeUndefined();
    normal.unmount();

    const longImg = mount(FeedImageGrid, {
      props: { images: ['https://image.coolapk.com/feed/2026/long@1000x3000.jpg.m.jpg'] },
      global: { stubs: { LivePhotoPreview: true } },
    });
    expect(longImg.find('.grid-item').classes()).toContain('is-long-image');
    expect(longImg.find('.long-image-badge').exists()).toBe(true);
    longImg.unmount();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    setActivePinia(createPinia());
  });

  afterEach(() => {
    Object.defineProperty(window.navigator, 'userAgent', { value: originalUserAgent, configurable: true });
    Object.defineProperty(window.navigator, 'platform', { value: originalPlatform, configurable: true });
  });

  it('桌面端选择系统查看器时交给系统打开', async () => {
    useSettingsStore().settings.imageOpenMode = 'system';
    const wrapper = mountGrid();

    await wrapper.findAll('.grid-item')[0].trigger('click');
    await flushPromises();

    expect(mocks.openImageInSystemViewer).toHaveBeenCalledTimes(1);
    expect(useAppStore().activeImageViewer).toBeNull();
    wrapper.unmount();
  });

  it('iOS 上即使选了系统查看器也回落到内置查看器', async () => {
    stubIOSDevice();
    useSettingsStore().settings.imageOpenMode = 'system';
    const wrapper = mountGrid();

    await wrapper.findAll('.grid-item')[0].trigger('click');
    await flushPromises();

    expect(mocks.openImageInSystemViewer).not.toHaveBeenCalled();
    expect(useAppStore().activeImageViewer?.currentIndex).toBe(0);
    wrapper.unmount();
  });

  it('iOS 内置查看器模式按点击顺序打开对应图片', async () => {
    stubIOSDevice();
    const wrapper = mountGrid();

    await wrapper.findAll('.grid-item')[1].trigger('click');
    await flushPromises();

    expect(useAppStore().activeImageViewer?.currentIndex).toBe(1);
    wrapper.unmount();
  });

  it('仅在图片超过 9 张被折叠时才于末张显示总图数角标，点击仍可查看全部图片', async () => {
    const makeImages = (n: number) => Array.from({ length: n }, (_, i) => `https://img.example/${i + 1}.jpg`);
    const nine = mount(FeedImageGrid, {
      props: { images: makeImages(9) },
      global: { stubs: { LivePhotoPreview: true } },
    });
    expect(nine.findAll('.grid-item')).toHaveLength(9);
    expect(nine.find('.image-count-badge').exists()).toBe(false);
    nine.unmount();

    const twelve = mount(FeedImageGrid, {
      props: { images: makeImages(12) },
      global: { stubs: { LivePhotoPreview: true } },
    });
    const items = twelve.findAll('.grid-item');
    expect(items).toHaveLength(9);
    expect(twelve.findAll('.image-count-badge')).toHaveLength(1);
    expect(items[8].find('.image-count-badge').text()).toBe('12图');

    useSettingsStore().settings.imageOpenMode = 'internal';
    await items[8].trigger('click');
    await flushPromises();
    expect(useAppStore().activeImageViewer?.urls).toHaveLength(12);
    expect(useAppStore().activeImageViewer?.currentIndex).toBe(8);
    twelve.unmount();
  });
});
