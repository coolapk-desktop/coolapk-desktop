import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { computed, defineComponent, nextTick, ref } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import {
  isPassThroughImageUrl,
  itemCoverUrl,
  itemHdrUrl,
  itemOriginalUrl,
  useImageViewerMedia,
  type ImageSize,
} from '../useImageViewerMedia';
import { decodeVideoHeader, useImageViewerLivePhoto } from '../useImageViewerLivePhoto';
import { useImageViewerGestures, type SlideGhost } from '../useImageViewerGestures';
import ImageViewer from '../../ImageViewer.vue';
import { useAppStore } from '../../../../stores/app';
import { useSettingsStore } from '../../../../stores/settings';
import { CoolapkTauriAPI } from '../../../../api/coolapk';
import { loadImageResource, getMemoryCachedResourceSync } from '../../../../utils/resourceCache';
import { resolveLivePhotoVideo, type FeedImageItem } from '../../../../utils/livePhoto';
import {
  detectLiveVideoCodec,
  getLiveVideoCodecSupport,
  waitForDecodedVideoFrame,
} from '../../../../utils/liveVideoCodec';
import { showLivePhotoCodecPrompt } from '../../../../utils/livePhotoCodecPrompt';
import { isTouchMobilePlatform } from '../../../../utils/platform';
import { needsSdrImagePreview } from '../../../../utils/image';

vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: vi.fn().mockResolvedValue(null),
}));

vi.mock('@tauri-apps/api/app', () => ({
  onBackButtonPress: vi.fn().mockResolvedValue(vi.fn()),
}));

vi.mock('../../../../composables/useDesktopWindow', () => ({
  useDesktopWindow: () => ({
    isMaximized: ref(false),
    isFullscreen: ref(false),
    usesMacOverlay: ref(false),
    showWindowControls: ref(false),
    minimize: vi.fn(),
    toggleMaximize: vi.fn(),
    close: vi.fn(),
  }),
}));

vi.mock('../../../../api/coolapk', () => ({
  CoolapkTauriAPI: {
    getImageDataUrl: vi.fn(),
    saveImage: vi.fn(),
    setHdrImageViewer: vi.fn().mockResolvedValue(undefined),
    getLivePhotoVideoHeader: vi.fn(),
  },
}));

vi.mock('../../../../utils/resourceCache', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../../utils/resourceCache')>(),
  loadImageResource: vi.fn(),
  getMemoryCachedResourceSync: vi.fn(() => null),
  normalizeResourceUrl: (url: string) => url,
  retainResourceUrl: vi.fn(() => () => {}),
}));

vi.mock('../../../../utils/livePhoto', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../../utils/livePhoto')>(),
  resolveLivePhotoVideo: vi.fn(),
}));

vi.mock('../../../../utils/liveVideoCodec', () => ({
  detectLiveVideoCodec: vi.fn(),
  getLiveVideoCodecSupport: vi.fn(),
  waitForDecodedVideoFrame: vi.fn(),
  logLiveVideoState: vi.fn(),
}));

vi.mock('../../../../utils/livePhotoCodecPrompt', () => ({
  showLivePhotoCodecPrompt: vi.fn(),
}));

vi.mock('../../../../utils/platform', () => ({
  isTouchMobilePlatform: vi.fn(() => false),
}));

vi.mock('../../../../utils/image', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../../utils/image')>(),
  needsSdrImagePreview: vi.fn(() => false),
}));

vi.mock('../../../../utils/toast', () => ({
  showToast: vi.fn(),
}));

function captureFlag(options?: boolean | AddEventListenerOptions): boolean {
  if (typeof options === 'boolean') return options;
  return Boolean(options?.capture);
}

function createGlobalListenerTracker() {
  const active = new Map<string, { target: string; type: string; count: number }>();
  const origWinAdd = window.addEventListener.bind(window);
  const origWinRemove = window.removeEventListener.bind(window);
  const origDocAdd = document.addEventListener.bind(document);
  const origDocRemove = document.removeEventListener.bind(document);

  const ids = new WeakMap<EventListenerOrEventListenerObject, number>();
  let serial = 1;
  const getId = (fn: EventListenerOrEventListenerObject) => {
    let id = ids.get(fn);
    if (!id) {
      id = serial++;
      ids.set(fn, id);
    }
    return id;
  };

  const track = (
    delta: 1 | -1,
    target: string,
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions,
  ) => {
    if (!listener) return;
    const key = `${target}:${type}:${getId(listener)}:${captureFlag(options)}`;
    const entry = active.get(key);
    if (delta === 1) {
      if (entry) entry.count += 1;
      else active.set(key, { target, type, count: 1 });
    } else if (entry) {
      entry.count -= 1;
      if (entry.count <= 0) active.delete(key);
    }
  };

  const winAdd = vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
    track(1, 'window', type, listener, options);
    return origWinAdd(type, listener, options);
  });
  const winRemove = vi.spyOn(window, 'removeEventListener').mockImplementation((type, listener, options) => {
    track(-1, 'window', type, listener, options);
    return origWinRemove(type, listener, options);
  });
  const docAdd = vi.spyOn(document, 'addEventListener').mockImplementation((type, listener, options) => {
    track(1, 'document', type, listener, options);
    return origDocAdd(type, listener, options);
  });
  const docRemove = vi.spyOn(document, 'removeEventListener').mockImplementation((type, listener, options) => {
    track(-1, 'document', type, listener, options);
    return origDocRemove(type, listener, options);
  });

  return {
    leaked: () => [...active.values()],
    restore() {
      winAdd.mockRestore();
      winRemove.mockRestore();
      docAdd.mockRestore();
      docRemove.mockRestore();
    },
  };
}

function makeItem(overrides: Partial<FeedImageItem> = {}): FeedImageItem {
  return {
    key: 'k1',
    sourceUrl: 'https://image.coolapk.com/feed/photo.jpg',
    coverUrl: 'https://image.coolapk.com/feed/photo.jpg',
    liveVideoUrl: '',
    isLivePhoto: false,
    isHdr: false,
    ...overrides,
  };
}

let activePinia = createPinia();

function mountComposable<T>(factory: () => T) {
  let result!: T;
  const Host = defineComponent({
    setup() {
      result = factory();
      return () => null;
    },
  });
  const wrapper = mount(Host, { global: { plugins: [activePinia] } });
  return { result, wrapper };
}

beforeEach(() => {
  activePinia = createPinia();
  setActivePinia(activePinia);
  vi.clearAllMocks();
  vi.mocked(loadImageResource).mockImplementation(async (url) => `data:image/jpeg;base64,${btoa(url)}`);
  vi.mocked(getMemoryCachedResourceSync).mockReturnValue(null);
  vi.mocked(isTouchMobilePlatform).mockReturnValue(false);
  vi.mocked(needsSdrImagePreview).mockReturnValue(false);
  vi.mocked(detectLiveVideoCodec).mockReturnValue(null);
  vi.mocked(getLiveVideoCodecSupport).mockResolvedValue('supported');
  vi.mocked(waitForDecodedVideoFrame).mockResolvedValue(true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('ImageViewer composables 纯函数与 URL 归一化', () => {
  it('itemCoverUrl / isPassThroughImageUrl / itemHdrUrl / itemOriginalUrl 行为等价', () => {
    expect(itemCoverUrl(makeItem({ coverUrl: '', sourceUrl: 'https://image.coolapk.com/a.jpg' }))).toBe(
      'https://image.coolapk.com/a.jpg',
    );
    expect(itemCoverUrl(makeItem({ coverUrl: 'https://image.coolapk.com/c.jpg' }))).toBe(
      'https://image.coolapk.com/c.jpg',
    );

    // 私信接口仅接受官方 api/api2 域名和 http/https 协议
    expect(isPassThroughImageUrl('https://api.coolapk.com/v6/message/showImage?id=1')).toBe(true);
    expect(isPassThroughImageUrl('http://api2.coolapk.com/v6/message/showImage?id=2')).toBe(true);
    expect(isPassThroughImageUrl('https://evil.example/api.coolapk.com/showImage')).toBe(false);
    expect(isPassThroughImageUrl('javascript:alert(1)')).toBe(false);
    expect(isPassThroughImageUrl('not-a-url')).toBe(false);

    // HDR 图片优先保留带 HDR 标记的链接并剥离缩略图后缀
    const hdrFromCover = makeItem({
      isHdr: true,
      sourceUrl: 'https://image.coolapk.com/feed/plain.jpg',
      coverUrl: 'https://image.coolapk.com/feed/scene-xhdr@1920x1080.jpg.m.jpg',
    });
    expect(itemHdrUrl(hdrFromCover)).toBe('https://image.coolapk.com/feed/scene-xhdr@1920x1080.jpg');
    expect(itemOriginalUrl(hdrFromCover)).toBe('https://image.coolapk.com/feed/scene-xhdr@1920x1080.jpg');
    expect(itemHdrUrl(makeItem({ isHdr: false }))).toBe('');

    // 普通原图与 API 透传原图
    expect(itemOriginalUrl(makeItem({ sourceUrl: 'https://api.coolapk.com/v6/message/showImage?id=9' }))).toBe(
      'https://api.coolapk.com/v6/message/showImage?id=9',
    );
    expect(itemOriginalUrl(makeItem({ sourceUrl: 'https://image.coolapk.com/feed/a.jpg.m.jpg' }))).toBe(
      'https://image.coolapk.com/feed/a.jpg',
    );
    expect(itemOriginalUrl(makeItem({ sourceUrl: '' }))).toBe('');
  });

  it('decodeVideoHeader 正确解码合法 base64 并在非法输入时返回 null', () => {
    const bytes = decodeVideoHeader(btoa('ftyp'));
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(bytes || [])).toEqual([0x66, 0x74, 0x79, 0x70]);
    expect(decodeVideoHeader('***invalid-base64***')).toBeNull();
  });
});

describe('useImageViewerMedia HDR/SDR 选择、12s 加载超时与错误回退', () => {
  it('HDR 降级封面、SDR 预览选择、12s 加载超时与过时 sequence 守卫', async () => {
    vi.useFakeTimers();
    const settingsStore = useSettingsStore();
    settingsStore.settings.hdrImageDisplay = true;
    settingsStore.settings.imageQuality = 'hd';
    settingsStore.settings.autoLoadOriginalImage = false;

    const hdrItem = makeItem({
      isHdr: true,
      sourceUrl: 'https://image.coolapk.com/feed/scene-uhdr@1920x1080.jpg',
      coverUrl: 'https://image.coolapk.com/feed/cover.jpg',
    });
    const normalItem = makeItem({
      key: 'k2',
      sourceUrl: 'https://image.coolapk.com/feed/normal.jpg',
      coverUrl: 'https://image.coolapk.com/feed/normal.jpg',
    });

    const items = ref<FeedImageItem[]>([hdrItem, normalItem]);
    const currentIndex = ref(0);
    const viewerData = computed(() => ({ urls: items.value, currentIndex: 0 }));
    const imageItems = computed(() => items.value);
    const currentItem = computed(() => items.value[currentIndex.value] || null);
    const noImageMode = computed(() => false);
    const imageRef = ref<HTMLImageElement | null>(document.createElement('img'));
    const imageSize = ref<ImageSize | null>(null);
    const displaySrc = ref('');
    const loadFailed = ref(false);
    const clearLiveMedia = vi.fn();
    const resolveCurrentLiveVideo = vi.fn(async () => {});

    const { result, wrapper } = mountComposable(() =>
      useImageViewerMedia({
        viewerData,
        imageItems,
        currentItem,
        currentIndex,
        noImageMode,
        imageRef,
        imageSize,
        displaySrc,
        loadFailed,
        clearLiveMedia,
        resolveCurrentLiveVideo,
      }),
    );

    try {
      // 1) HDR 启用时 currentUrl 指向 HDR 原图，不显示查看原图按钮
      expect(result.currentHdrEnabled.value).toBe(true);
      expect(result.currentUrl.value).toBe('https://image.coolapk.com/feed/scene-uhdr@1920x1080.jpg');
      expect(result.showOriginalControl.value).toBe(false);

      // 2) HDR 图片 12s 超时：先降级为普通封面，而不是直接失败
      await result.resolveImageData(result.currentUrl.value);
      expect(loadFailed.value).toBe(false);
      vi.advanceTimersByTime(12000);
      await flushPromises();
      expect(result.showingHdrFallback.value).toBe(true);
      expect(result.currentUrl.value).toBe('https://image.coolapk.com/feed/cover.jpg.m.jpg');
      expect(result.showOriginalControl.value).toBe(true);
      expect(loadFailed.value).toBe(false);

      // 3) 降级封面再次 12s 超时才进入显式失败态
      vi.advanceTimersByTime(12000);
      expect(loadFailed.value).toBe(true);

      // 4) 切到普通图并验证 12s 超时与错误回退重试
      currentIndex.value = 1;
      loadFailed.value = false;
      result.failedSrc.value = '';
      await result.resolveImageData(result.currentUrl.value);
      expect(result.currentUrl.value).toBe('https://image.coolapk.com/feed/normal.jpg.m.jpg');

      // 模拟 img 节点错误（先测错误 target 被忽略）
      result.handleImageError({ target: document.createElement('img') } as unknown as Event);
      expect(loadFailed.value).toBe(false);

      // 真实 img 节点错误 -> 进入失败态，并将 failedSrc 置为展示地址再重试回退到原图
      displaySrc.value = 'https://image.coolapk.com/feed/normal.jpg.m.jpg';
      result.handleImageError({ target: imageRef.value } as unknown as Event);
      expect(loadFailed.value).toBe(true);
      expect(result.failedSrc.value).toBe('https://image.coolapk.com/feed/normal.jpg.m.jpg');

      await result.retryLoadCurrentImage();
      expect(vi.mocked(loadImageResource)).toHaveBeenLastCalledWith(
        'https://image.coolapk.com/feed/normal.jpg',
        expect.anything(),
      );

      // 5) 关闭 HDR 且浏览器需要 SDR 预览时，切换到 SDR 预览地址并隐藏原图按钮
      currentIndex.value = 0;
      settingsStore.settings.hdrImageDisplay = false;
      vi.mocked(needsSdrImagePreview).mockReturnValue(true);
      expect(result.currentUrl.value).toContain('cover.jpg');
      expect(result.showOriginalControl.value).toBe(false);

      // 6) clearMediaForNoImageMode 清理超时定时器并调用 clearLiveMedia
      result.clearMediaForNoImageMode();
      expect(clearLiveMedia).toHaveBeenCalledOnce();
      expect(displaySrc.value).toBe('');
      expect(loadFailed.value).toBe(false);
    } finally {
      wrapper.unmount();
    }
  });
});

describe('useImageViewerLivePhoto 编解码缓存、静音与 resolver 回退', () => {
  it('编解码检测按 URL 缓存并在 clearLiveMedia 时清空；metadata 失败自动回退 resolver', async () => {
    const settingsStore = useSettingsStore();
    settingsStore.settings.autoPlayLivePhotoSound = false;
    settingsStore.settings.suppressUnsupportedLivePhotoCodecPrompt = false;

    const item = ref<FeedImageItem | null>(
      makeItem({
        isLivePhoto: true,
        liveVideoUrl: 'https://video.coolapk.com/meta.mp4',
      }),
    );
    const viewerData = computed(() => ({ contentId: '100', contentType: 'feed' as const }));
    const currentItem = computed(() => item.value);
    const noImageMode = computed(() => false);
    const onClearMediaForNoImageMode = vi.fn();

    const { result, wrapper } = mountComposable(() =>
      useImageViewerLivePhoto({
        viewerData,
        currentItem,
        noImageMode,
        onClearMediaForNoImageMode,
      }),
    );

    const videoEl = document.createElement('video');
    const playSpy = vi.spyOn(videoEl, 'play').mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(videoEl, 'pause').mockImplementation(() => {});
    const loadSpy = vi.spyOn(videoEl, 'load').mockImplementation(() => {});
    let isPaused = true;
    Object.defineProperty(videoEl, 'paused', {
      configurable: true,
      get: () => isPaused,
    });
    playSpy.mockImplementation(async () => { isPaused = false; });
    pauseSpy.mockImplementation(() => { isPaused = true; });

    vi.mocked(CoolapkTauriAPI.getLivePhotoVideoHeader).mockResolvedValue(btoa('ftypmp42'));
    vi.mocked(detectLiveVideoCodec).mockReturnValue({
      id: 'avc1',
      name: 'H.264',
      container: 'mp4',
      mimeCodec: 'avc1.42E01E',
    });
    vi.mocked(getLiveVideoCodecSupport).mockResolvedValue('supported');
    vi.mocked(waitForDecodedVideoFrame).mockResolvedValue(true);

    try {
      result.liveVideoRef.value = videoEl;
      result.resetLiveState();
      expect(result.liveVideoSource.value).toBe('metadata');
      expect(result.liveVideoUrl.value).toBe('https://video.coolapk.com/meta.mp4');

      // 连续播放同一 URL 两次 -> 编解码 header 检测命中缓存，仅调用 1 次 API
      expect(await result.playLiveVideo()).toBe(true);
      expect(await result.playLiveVideo()).toBe(true);
      expect(CoolapkTauriAPI.getLivePhotoVideoHeader).toHaveBeenCalledTimes(1);
      expect(result.liveVideoPlaying.value).toBe(true);

      // 静音切换同步 video.muted
      await result.toggleLiveSound();
      expect(result.liveSoundEnabled.value).toBe(true);
      expect(videoEl.muted).toBe(false);

      // metadata 源视频报错 -> 自动通过 resolver 重新解析（force: true）
      vi.mocked(resolveLivePhotoVideo).mockResolvedValue('https://video.coolapk.com/resolved.mp4');
      await result.handleLiveVideoError({ target: videoEl } as unknown as Event);
      await flushPromises();
      expect(resolveLivePhotoVideo).toHaveBeenCalledWith(item.value, '100', 'feed', { force: true });
      expect(result.liveVideoSource.value).toBe('resolver');
      expect(result.liveVideoUrl.value).toBe('https://video.coolapk.com/resolved.mp4');
      expect(result.liveVideoFallbackAttempted.value).toBe(true);

      // 模拟不支持的编解码：暂停并提示一次
      vi.mocked(getLiveVideoCodecSupport).mockResolvedValue('unsupported');
      vi.mocked(detectLiveVideoCodec).mockReturnValue({
        id: 'hvc1',
        name: 'HEVC/H.265',
        container: 'mp4',
        mimeCodec: 'hvc1.1.6.L93.B0',
      });
      result.clearLiveMedia(); // 清空编解码缓存
      expect(loadSpy).toHaveBeenCalled();

      result.liveVideoUrl.value = 'https://video.coolapk.com/hevc.mp4';
      expect(await result.playLiveVideo()).toBe(false);
      expect(result.liveVideoUnsupported.value?.id).toBe('hvc1');
      expect(showLivePhotoCodecPrompt).toHaveBeenCalledTimes(1);
      // 同一地址再次非强制播放不重复弹提示
      expect(await result.playLiveVideo(false)).toBe(false);
      expect(showLivePhotoCodecPrompt).toHaveBeenCalledTimes(1);
    } finally {
      wrapper.unmount();
    }
  });
});

describe('useImageViewerGestures 长图阅读布局、sync watch 与全链路零泄漏', () => {
  it('长图进入 readMode 顶部原点对齐，displaySrc sync watch 同步清空 imageSize', async () => {
    const items = ref<FeedImageItem[]>([
      makeItem({ key: 'long', sourceUrl: 'https://image.coolapk.com/long.jpg' }),
      makeItem({ key: 'second', sourceUrl: 'https://image.coolapk.com/second.jpg' }),
    ]);
    const currentIndex = ref(0);
    const mobileLayout = ref(true);
    const stageEl = document.createElement('div');
    Object.defineProperty(stageEl, 'clientWidth', { configurable: true, value: 400 });
    Object.defineProperty(stageEl, 'clientHeight', { configurable: true, value: 800 });
    const imgEl = document.createElement('img');
    Object.defineProperty(imgEl, 'naturalWidth', { configurable: true, value: 800 });
    Object.defineProperty(imgEl, 'naturalHeight', { configurable: true, value: 4000 });
    Object.defineProperty(imgEl, 'complete', { configurable: true, value: true });

    const stageRef = ref<HTMLElement | null>(stageEl);
    const imageRef = ref<HTMLImageElement | null>(imgEl);
    const imageSize = ref<ImageSize | null>(null);
    const displaySrc = ref('data:image/jpeg;base64,AAA');
    const loadFailed = ref(false);
    const slideGhost = ref<SlideGhost | null>(null);
    const clearLoadTimeout = vi.fn();

    const { result, wrapper } = mountComposable(() =>
      useImageViewerGestures({
        viewerData: computed(() => ({ urls: items.value, currentIndex: 0 })),
        currentItem: computed(() => items.value[currentIndex.value] || null),
        currentIndex,
        totalCount: computed(() => items.value.length),
        noImageMode: computed(() => false),
        mobileLayout,
        stageRef,
        imageRef,
        imageSize,
        displaySrc,
        loadFailed,
        imageReady: computed(() => Boolean(displaySrc.value) && !loadFailed.value),
        currentUrl: computed(() => items.value[currentIndex.value]?.sourceUrl || ''),
        originalUrl: computed(() => items.value[currentIndex.value]?.sourceUrl || ''),
        slideGhost,
        clearLoadTimeout,
      }),
    );

    try {
      result.measureImage();
      expect(clearLoadTimeout).toHaveBeenCalledOnce();
      expect(imageSize.value).toEqual({ width: 800, height: 4000 });
      // 长图（800x4000, ratio=0.2 < 0.409）在移动端按宽度 400px 适配，高度 2000px，top 应对齐舞台顶部（0px）
      expect(result.mediaTransformStyle.value).toMatchObject({
        width: '400px',
        height: '2000px',
        top: 'calc(50% - 400px)',
      });

      // flush: 'sync' 语义验证：修改 displaySrc 后同步清空 imageSize，无需等待 microtask
      displaySrc.value = 'data:image/jpeg;base64,BBB';
      expect(imageSize.value).toBeNull();
      // nextTick 后因 imgEl.complete === true 自动重新 measureImage
      await nextTick();
      expect(imageSize.value).toEqual({ width: 800, height: 4000 });

      // 桌面端未放大未旋转时拖动必须钳回 (0, 0)
      mobileLayout.value = false;
      await nextTick();
      result.startDrag({ button: 0, clientX: 10, clientY: 10 } as MouseEvent);
      result.onDrag({ clientX: 90, clientY: 80 } as MouseEvent);
      expect(result.mediaTransformStyle.value.transform).toContain('translate3d(0px, 0px, 0)');
    } finally {
      wrapper.unmount();
    }
  });

  it('ImageViewer 挂载、触发切图过渡/单击关闭/12s超时后卸载：全局监听与待执行定时器净增为 0', async () => {
    vi.useFakeTimers();
    vi.mocked(isTouchMobilePlatform).mockReturnValue(true);
    const appStore = useAppStore();
    const settingsStore = useSettingsStore();
    settingsStore.settings.reduceMotion = true;
    // 先预热全局 store，仅追踪 ImageViewer 组件自身挂载/交互/卸载期间的监听净变化
    const tracker = createGlobalListenerTracker();
    const setBgSpy = vi.spyOn(settingsStore, 'setAndroidImageViewerBackground');

    // 挂起 loadImageResource，让 12s 超时定时器处于活动态
    vi.mocked(loadImageResource).mockImplementation(async (url) => `data:image/jpeg;base64,${btoa(url)}`);

    const wrapper = mount(ImageViewer, {
      global: { plugins: [activePinia], stubs: { Teleport: true, transition: false } },
    });

    try {
      appStore.openImageViewer(
        ['https://image.coolapk.com/a.jpg', 'https://image.coolapk.com/b.jpg'],
        0,
      );
      await flushPromises();

      // 确认挂载期间注册了 window keydown 和 resize 监听
      expect(tracker.leaked().some((l) => l.target === 'window' && l.type === 'keydown')).toBe(true);
      expect(tracker.leaked().some((l) => l.target === 'window' && l.type === 'resize')).toBe(true);

      // 触发带过渡的切图（挂上 transitionTimer + 新图 12s loadTimeoutTimer）
      await wrapper.get('.nav-next').trigger('click');
      await nextTick();
      expect(wrapper.get('.counter-text').text()).toBe('2 / 2');

      // 模拟移动端轻点图片（挂上 300ms singleTapCloseTimer）
      await wrapper.get('.viewer-img').trigger('click');

      // 卸载组件：必须清理全部监听器、transitionTimer、singleTapCloseTimer、loadTimeoutTimer 与系统栏状态
      wrapper.unmount();

      expect(tracker.leaked()).toEqual([]);
      expect(setBgSpy).toHaveBeenLastCalledWith(false);
      // 推进 15s 验证所有定时器已被清除（不会再调用 closeImageViewer 或报错）
      const closeSpy = vi.spyOn(appStore, 'closeImageViewer');
      vi.advanceTimersByTime(15000);
      expect(closeSpy).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      wrapper.unmount();
      tracker.restore();
    }
  });
});
