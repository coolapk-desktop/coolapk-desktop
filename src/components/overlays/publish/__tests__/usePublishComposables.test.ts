import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { computed, defineComponent, nextTick, ref } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import {
  MAX_PUBLISH_IMAGES,
  editorText,
  editorTopics,
  emojiCount,
  escapeEditorText,
  isTopicChip,
  usePublishRichEditor,
} from '../usePublishRichEditor';
import { isVideoLikeFile, usePublishMediaManager } from '../usePublishMediaManager';
import {
  PUBLISH_MODE_LABELS,
  VISIBILITY_CHOICES,
  draftImageCount,
  emptyArticle,
  emptyVote,
  questionLocation,
  usePublishDraftManager,
  type PublishSessionState,
} from '../usePublishDraftManager';
import { usePublishSubmission } from '../usePublishSubmission';
import PublishDialog from '../../PublishDialog.vue';
import { useAppStore } from '../../../../stores/app';
import { useAuthStore } from '../../../../stores/auth';
import { useSettingsStore } from '../../../../stores/settings';
import { CoolapkTauriAPI } from '../../../../api/coolapk';
import {
  deleteFullPublishDraft,
  listFullPublishDrafts,
  saveFullPublishDraft,
  type FullPublishDraft,
} from '../../../../utils/publishDrafts';
import { originalLiveCompanions, preparePublishImage, type PublishImage } from '../../../../utils/publishMedia';
import { preparePublishVideo, type PublishVideo } from '../../../../utils/publishVideo';
import { emptySecondHand } from '../../../../utils/secondHandPublish';
import { shuzilmGuideState } from '../../../../utils/shuzilmDeviceGuide';
import { confirmationState, settleConfirmation } from '../../../../utils/confirm';
import type { PublishMode, PublishOptions, PublishTarget, PublishVote } from '../../../../types/publish';
import type { PublishArticleState } from '../../../../utils/publishArticle';

vi.mock('../../../../api/coolapk', () => ({
  CoolapkTauriAPI: {
    getRelatedQuestions: vi.fn(),
    getEditableFeed: vi.fn(),
    getDeviceInfo: vi.fn(),
    createFeed: vi.fn(),
    updateFeed: vi.fn(),
    checkArticleToFeed: vi.fn(),
    uploadImage: vi.fn(),
    uploadPublishVideo: vi.fn(),
    secondHandAgreement: vi.fn(),
    searchPublishTopics: vi.fn(async () => ({ code: 200, data: [] })),
  },
}));

vi.mock('../../../../utils/tauriStore', () => ({
  readTauriStoreValue: vi.fn(async () => []),
  writeTauriStoreValue: vi.fn(async () => {}),
}));

vi.mock('../../../../utils/publishDrafts', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../../utils/publishDrafts')>(),
  listFullPublishDrafts: vi.fn(async () => []),
  saveFullPublishDraft: vi.fn(async () => {}),
  deleteFullPublishDraft: vi.fn(async () => {}),
}));

vi.mock('../../../../utils/publishMedia', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../../utils/publishMedia')>(),
  preparePublishImage: vi.fn(),
  originalLiveCompanions: vi.fn(async () => new Map<string, File>()),
}));

vi.mock('../../../../utils/publishVideo', () => ({
  preparePublishVideo: vi.fn(),
}));

vi.mock('../../../../utils/shuzilmDeviceGuide', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../../utils/shuzilmDeviceGuide')>(),
  openShuzilmGuide: vi.fn(),
  hasActiveShuzilmDeviceId: vi.fn(async () => true),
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

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/question/:questionId', name: 'QuestionDetail', component: { template: '<div />' } },
      { path: '/feed/:feedId', name: 'FeedDetail', component: { template: '<div />' } },
    ],
  });
}

function makeFakeVideo(preview = 'blob:http://localhost/publish-video-1'): PublishVideo {
  return {
    file: new File(['vid'], 'clip.mp4', { type: 'video/mp4' }),
    cover: new File(['jpg'], 'cover.jpg', { type: 'image/jpeg' }),
    coverPreview: 'data:image/jpeg;base64,AA==',
    preview,
    duration: 5000,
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
  shuzilmGuideState.visible = false;
  vi.mocked(listFullPublishDrafts).mockResolvedValue([]);
  vi.mocked(saveFullPublishDraft).mockResolvedValue(undefined);
  vi.mocked(deleteFullPublishDraft).mockResolvedValue(undefined);
  vi.mocked(originalLiveCompanions).mockResolvedValue(new Map());
});

afterEach(() => {
  vi.useRealTimers();
  if (confirmationState.isOpen) settleConfirmation(false);
  document.querySelectorAll('.app-toast-container, .publish-success-tip').forEach((node) => node.remove());
  shuzilmGuideState.visible = false;
});

describe('Publish composables 纯函数与基础数据结构', () => {
  it('escapeEditorText / editorText / isTopicChip / editorTopics / emojiCount 行为等价', () => {
    expect(escapeEditorText(`<a href="x">&'1'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;1&#39;&lt;/a&gt;');

    const root = document.createElement('div');
    root.appendChild(document.createTextNode('你好 '));
    const img = document.createElement('img');
    img.alt = '[哈哈]';
    root.appendChild(img);
    const chip = document.createElement('span');
    chip.className = 'publish-topic';
    chip.textContent = '#摄影#';
    root.appendChild(chip);

    expect(isTopicChip(chip)).toBe(true);
    expect(isTopicChip(img)).toBe(false);
    expect(isTopicChip(null)).toBe(false);
    expect(editorText(root)).toBe('你好 [哈哈]#摄影#');
    expect(editorText(null)).toBe('');

    expect(editorTopics('前 #有效话题# 中 #   # 后 #酷安#\n#多行')).toEqual([
      { text: '#有效话题#', index: 2 },
      { text: '#酷安#', index: 19 },
    ]);
    expect(emojiCount('[哈哈哈] 普通 [不存在的表情名] [滑稽]')).toBe(2);
    expect(MAX_PUBLISH_IMAGES).toBe(9);
  });

  it('isVideoLikeFile 与草稿辅助纯函数行为等价', () => {
    expect(isVideoLikeFile(new File([''], 'a.mp4', { type: '' }))).toBe(true);
    expect(isVideoLikeFile(new File([''], 'b.MOV', { type: '' }))).toBe(true);
    expect(isVideoLikeFile(new File([''], 'c.m4v', { type: '' }))).toBe(true);
    expect(isVideoLikeFile(new File([''], 'd.bin', { type: 'video/quicktime' }))).toBe(true);
    expect(isVideoLikeFile(new File([''], 'photo.heic', { type: 'image/heic' }))).toBe(false);

    expect(PUBLISH_MODE_LABELS.secondHand).toBe('二手');
    expect(VISIBILITY_CHOICES.map((c) => c.value)).toEqual([1, -1]);
    expect(emptyVote()).toEqual({ title: '', options: ['', ''], type: 1, maxChoices: 1, duration: 604800, showAuthor: true });
    const art = emptyArticle('初始');
    expect(art.title).toBe('');
    expect(art.cover).toBeNull();
    expect(art.blocks).toHaveLength(1);
    expect(art.blocks[0]).toMatchObject({ type: 'text', text: '初始' });
    expect(questionLocation('42')).toEqual({ name: 'QuestionDetail', params: { questionId: '42' } });

    const articleDraft = {
      id: 'd1',
      title: 't',
      updatedAt: 1,
      state: {
        mode: 'article',
        text: '',
        images: [],
        article: {
          title: 't',
          cover: { preview: 'c' },
          blocks: [
            { id: '1', type: 'text', text: 'a' },
            { id: '2', type: 'image', image: { preview: 'i1' } },
          ],
        },
        target: null,
        productOptions: {},
        visibleStatus: 1,
        largeCover: false,
        extraOptions: {},
        attachmentTitle: '',
      },
    } as FullPublishDraft;
    expect(draftImageCount(articleDraft)).toBe(2);
  });
});

describe('usePublishRichEditor 话题原子块与联想监听清理', () => {
  it('话题渲染为不可编辑原子块，紧邻 Backspace 整块删除且联想外部点击监听可彻底清理', async () => {
    const tracker = createGlobalListenerTracker();
    const editorEl = document.createElement('div');
    editorEl.setAttribute('contenteditable', 'true');
    const anchorEl = document.createElement('div');
    document.body.append(editorEl, anchorEl);

    const publishMode = ref<PublishMode>('feed');
    const message = ref('前置 #摄影# 尾');
    const images = ref<PublishImage[]>([]);
    const videoAttachment = ref<PublishVideo | undefined>();
    const selectedFavoriteUrls = computed(() => images.value.flatMap((i) => (i.url ? [i.url] : [])));
    const previewMode = ref(false);
    const showMore = ref(false);
    const submitting = ref(false);
    const processingMedia = ref(false);
    const errorMessage = ref('');
    const messageInput = ref<HTMLDivElement | null>(editorEl);
    const articleComposer = ref(null);

    const { result, wrapper } = mountComposable(() =>
      usePublishRichEditor({
        isPublishOpen: () => true,
        publishMode,
        message,
        images,
        videoAttachment,
        selectedFavoriteUrls,
        previewMode,
        showMore,
        submitting,
        processingMedia,
        errorMessage,
        messageInput,
        articleComposer,
      }),
    );

    try {
      result.topicSuggestAnchor.value = anchorEl;
      result.renderEditor();
      const chip = editorEl.querySelector('.publish-topic');
      expect(chip).not.toBeNull();
      expect(chip?.getAttribute('contenteditable')).toBe('false');
      expect(editorText(editorEl)).toBe('前置 #摄影# 尾');

      // 幂等性验证：相同内容再次 renderEditor 不替换已有节点
      result.renderEditor();
      expect(editorEl.querySelector('.publish-topic')).toBe(chip);

      // 光标紧贴话题块末尾按下 Backspace -> 整块删除 #摄影#
      const range = document.createRange();
      range.setStartAfter(chip!);
      range.collapse(true);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);

      const preventDefault = vi.fn();
      result.handleEditorKeydown({
        key: 'Backspace',
        isComposing: false,
        preventDefault,
      } as unknown as KeyboardEvent);
      expect(preventDefault).toHaveBeenCalledOnce();
      expect(message.value).toBe('前置  尾');
      expect(editorEl.querySelector('.publish-topic')).toBeNull();

      // 输入未闭合 #摄 触发就地话题联想并挂上 document pointerdown + window resize
      editorEl.textContent = '内容 #摄';
      const endRange = document.createRange();
      endRange.selectNodeContents(editorEl);
      endRange.collapse(false);
      selection.removeAllRanges();
      selection.addRange(endRange);
      result.handleEditorInput({
        currentTarget: editorEl,
        isComposing: false,
        inputType: 'insertText',
      } as unknown as InputEvent);
      await nextTick();

      expect(result.showTopicSuggest.value).toBe(true);
      expect(result.topicQuery.value).toBe('摄');
      expect(tracker.leaked().some((l) => l.target === 'document' && l.type === 'pointerdown')).toBe(true);
      expect(tracker.leaked().some((l) => l.target === 'window' && l.type === 'resize')).toBe(true);

      // 点面板外部自动收起并移除全局监听
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      await nextTick();
      expect(result.showTopicSuggest.value).toBe(false);
      expect(tracker.leaked()).toEqual([]);

      // 再次打开联想后模拟组件卸载调用 cleanupTopicSuggestListeners -> 零泄漏
      result.handleEditorInput({
        currentTarget: editorEl,
        isComposing: false,
        inputType: 'insertText',
      } as unknown as InputEvent);
      await nextTick();
      expect(result.showTopicSuggest.value).toBe(true);
      result.cleanupTopicSuggestListeners();
      wrapper.unmount();
      expect(tracker.leaked()).toEqual([]);
    } finally {
      wrapper.unmount();
      editorEl.remove();
      anchorEl.remove();
      tracker.restore();
    }
  });
});

describe('usePublishMediaManager 指针拖拽重排、视频释放与监听清理', () => {
  it('指针拖拽重排保持 imageDragKey 稳定，卸载/中止时彻底移除 document/window 监听', () => {
    const tracker = createGlobalListenerTracker();
    const grid = document.createElement('div');
    grid.className = 'publish-media-preview';
    const items = [0, 1, 2].map((i) => {
      const item = document.createElement('div');
      item.className = 'media-item';
      vi.spyOn(item, 'getBoundingClientRect').mockReturnValue(new DOMRect(i * 100, 0, 90, 90));
      const thumb = document.createElement('div');
      thumb.className = 'media-thumb';
      item.appendChild(thumb);
      grid.appendChild(item);
      return { item, thumb };
    });
    document.body.appendChild(grid);

    const imgA: PublishImage = { preview: 'a' };
    const imgB: PublishImage = { preview: 'b' };
    const imgC: PublishImage = { preview: 'c' };
    const images = ref<PublishImage[]>([imgA, imgB, imgC]);
    const videoAttachment = ref<PublishVideo | undefined>();
    const publishMode = ref<PublishMode>('feed');
    const isEditMode = computed(() => false);
    const canAttachVideo = computed(() => true);
    const submitting = ref(false);
    const processingMedia = ref(false);
    const showMore = ref(false);
    const errorMessage = ref('');
    const articleComposer = ref(null);

    const { result, wrapper } = mountComposable(() =>
      usePublishMediaManager({
        isPublishOpen: () => true,
        getOpenRevision: () => 1,
        publishMode,
        isEditMode,
        canAttachVideo,
        images,
        videoAttachment,
        submitting,
        processingMedia,
        showMore,
        errorMessage,
        articleComposer,
      }),
    );

    try {
      const keyA = result.imageDragKey(imgA);
      const keyC = result.imageDragKey(imgC);

      result.beginImageDrag({
        button: 0,
        pointerId: 7,
        clientX: 40,
        clientY: 40,
        target: items[0].thumb,
        currentTarget: items[0].thumb,
        preventDefault: vi.fn(),
      } as unknown as PointerEvent, 0);

      expect(tracker.leaked().some((l) => l.target === 'document' && l.type === 'pointermove')).toBe(true);
      expect(tracker.leaked().some((l) => l.target === 'window' && l.type === 'blur')).toBe(true);

      // 拖到第 3 格（x=240）触发重排
      const moveEvent = new Event('pointermove', { cancelable: true }) as PointerEvent;
      Object.defineProperties(moveEvent, {
        pointerId: { value: 7 },
        clientX: { value: 240 },
        clientY: { value: 40 },
      });
      document.dispatchEvent(moveEvent);

      expect(images.value).toEqual([imgB, imgC, imgA]);
      expect(result.imageDragKey(imgA)).toBe(keyA);
      expect(result.imageDragKey(imgC)).toBe(keyC);
      expect(result.dragImageIndex.value).toBe(2);

      // 中途卸载（未收到 pointerup）调用 finishImageDrag -> 零监听残留
      result.finishImageDrag();
      expect(result.dragImageIndex.value).toBe(-1);
      expect(tracker.leaked()).toEqual([]);
    } finally {
      wrapper.unmount();
      grid.remove();
      tracker.restore();
    }
  });

  it('clearVideo 释放视频 Blob URL，选择视频时若 openRevision 已过期立即 revokeObjectURL', async () => {
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const fakeVideo = makeFakeVideo('blob:http://localhost/stale-video');
    let resolveVideo!: (v: PublishVideo) => void;
    vi.mocked(preparePublishVideo).mockReturnValue(new Promise((resolve) => { resolveVideo = resolve; }));

    let revision = 1;
    const images = ref<PublishImage[]>([]);
    const videoAttachment = ref<PublishVideo | undefined>();
    const publishMode = ref<PublishMode>('feed');
    const isEditMode = computed(() => false);
    const canAttachVideo = computed(() => true);
    const submitting = ref(false);
    const processingMedia = ref(false);
    const showMore = ref(false);
    const errorMessage = ref('');
    const articleComposer = ref(null);

    const { result, wrapper } = mountComposable(() =>
      usePublishMediaManager({
        isPublishOpen: () => true,
        getOpenRevision: () => revision,
        publishMode,
        isEditMode,
        canAttachVideo,
        images,
        videoAttachment,
        submitting,
        processingMedia,
        showMore,
        errorMessage,
        articleComposer,
      }),
    );

    try {
      const input = document.createElement('input');
      Object.defineProperty(input, 'files', {
        configurable: true,
        value: [new File(['v'], 'a.mp4', { type: 'video/mp4' })],
      });
      const pending = result.handleVideoSelected({ target: input } as unknown as Event);
      revision = 2; // 模拟切换草稿或关闭
      resolveVideo(fakeVideo);
      await pending;

      expect(videoAttachment.value).toBeUndefined();
      expect(revokeSpy).toHaveBeenCalledWith('blob:http://localhost/stale-video');
    } finally {
      wrapper.unmount();
      revokeSpy.mockRestore();
    }
  });

  it('handleImageSelected 将实况伴生 MOV 绑定到对应照片，并隔离普通视频与图片混选', async () => {
    const companionMov = new File(['mov'], 'IMG_001.MOV', { type: 'video/quicktime' });
    const standaloneMp4 = new File(['mp4'], 'clip.mp4', { type: 'video/mp4' });
    const photoFile = new File(['jpg'], 'IMG_001.JPG', { type: 'image/jpeg' });
    vi.mocked(originalLiveCompanions).mockResolvedValue(new Map([['asset-1', companionMov]]));
    vi.mocked(preparePublishImage).mockResolvedValue({
      file: photoFile,
      preview: 'data:image/jpeg;base64,AA==',
      liveIdentifier: 'asset-1',
      liveEnabled: true,
    });

    const images = ref<PublishImage[]>([]);
    const videoAttachment = ref<PublishVideo | undefined>();
    const publishMode = ref<PublishMode>('feed');
    const isEditMode = computed(() => false);
    const canAttachVideo = computed(() => true);
    const submitting = ref(false);
    const processingMedia = ref(false);
    const showMore = ref(false);
    const errorMessage = ref('');
    const articleComposer = ref(null);

    const { result, wrapper } = mountComposable(() =>
      usePublishMediaManager({
        isPublishOpen: () => true,
        getOpenRevision: () => 1,
        publishMode,
        isEditMode,
        canAttachVideo,
        images,
        videoAttachment,
        submitting,
        processingMedia,
        showMore,
        errorMessage,
        articleComposer,
      }),
    );

    try {
      const input = document.createElement('input');
      Object.defineProperty(input, 'files', {
        configurable: true,
        value: [photoFile, companionMov, standaloneMp4],
      });
      await result.handleImageSelected({ target: input } as unknown as Event);

      expect(images.value).toHaveLength(1);
      expect(images.value[0]?.liveVideo).toBe(companionMov);
      expect(videoAttachment.value).toBeUndefined();
      expect(errorMessage.value).toBe('视频和图片不能同时发布，请分开选择');
    } finally {
      wrapper.unmount();
    }
  });
});

describe('usePublishDraftManager 与 PublishDialog 卸载兜底及全链路零泄漏', () => {
  it('防抖计时器未触发时卸载组件：兜底落盘草稿、释放视频 Blob URL 并清零全部监听与定时器', async () => {
    vi.useFakeTimers();
    const appStore = useAppStore();
    const authStore = useAuthStore();
    const settingsStore = useSettingsStore();
    authStore.user = { uid: '888', username: 'tester' } as never;
    settingsStore.settings.deviceFingerprint.deviceId = 'dev-id';
    // 先预热全局 store（避免统计应用级单次初始化监听），再追踪组件生命周期内新增监听
    const tracker = createGlobalListenerTracker();
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const router = makeRouter();

    const wrapper = mount(PublishDialog, {
      global: {
        plugins: [activePinia, router],
        stubs: {
          AppDialog: {
            props: ['isOpen', 'keepContent'],
            template: '<div class="publish-dialog" v-if="isOpen || keepContent" v-show="isOpen"><slot name="header"/><slot/><slot name="footer"/></div>',
          },
          AppButton: { props: ['disabled'], template: '<button :disabled="disabled" @click="$emit(\'click\')"><slot/></button>' },
          teleport: true,
          AppImage: true,
          PublishTargetPicker: true,
          PublishTopicPicker: true,
          PublishTopicRecommendations: true,
          PublishMentionPicker: true,
          PublishProductOptions: true,
          PublishExtras: true,
        },
      },
    });

    try {
      appStore.isPublishOpen = true;
      await flushPromises();

      // 输入触发 # 话题联想（挂上 document pointerdown + window resize）与 600ms 草稿防抖计时器
      const editor = wrapper.get('[role=textbox]').element as HTMLDivElement;
      editor.textContent = '卸载前未落盘正文 #测试';
      const range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      await wrapper.get('[role=textbox]').trigger('input', { inputType: 'insertText' });
      await nextTick();

      // 同时附加一段视频，验证卸载时 clearVideo 触发 URL.revokeObjectURL
      const fakeVideo = makeFakeVideo('blob:http://localhost/unmount-video');
      vi.mocked(preparePublishVideo).mockResolvedValue(fakeVideo);
      const videoInput = wrapper.get('input[accept*="video/mp4"]');
      Object.defineProperty(videoInput.element, 'files', {
        configurable: true,
        value: [fakeVideo.file],
      });
      await videoInput.trigger('change');
      await flushPromises();

      expect(saveFullPublishDraft).not.toHaveBeenCalled();

      // 推进 300ms（尚未到达 600ms 防抖阈值）直接卸载组件
      vi.advanceTimersByTime(300);
      wrapper.unmount();
      await flushPromises();

      // 1) 卸载兜底落盘调用了 1 次 saveFullPublishDraft
      expect(saveFullPublishDraft).toHaveBeenCalledTimes(1);
      // 2) 视频 Blob URL 被释放
      expect(revokeSpy).toHaveBeenCalledWith('blob:http://localhost/unmount-video');
      // 3) 全部全局事件监听清理完毕（净增为 0）
      expect(tracker.leaked()).toEqual([]);
      // 4) 无残留待执行定时器（再推进 2000ms 不再重复触发草稿保存）
      vi.advanceTimersByTime(2000);
      await flushPromises();
      expect(saveFullPublishDraft).toHaveBeenCalledTimes(1);
    } finally {
      wrapper.unmount();
      revokeSpy.mockRestore();
      tracker.restore();
    }
  });

  it('usePublishDraftManager 直接卸载清理钩子清空 timer 并递增 openRevision', async () => {
    vi.useFakeTimers();
    const appStore = useAppStore();
    const authStore = useAuthStore();
    authStore.user = { uid: '555', username: 'u' } as never;
    const router = makeRouter();
    const session: PublishSessionState = { openRevision: 0, draftAccount: '', draftTimer: undefined };
    const finishImageDrag = vi.fn();
    const cleanupTopicSuggestListeners = vi.fn();
    const clearVideo = vi.fn();
    const publishMode = ref<PublishMode>('feed');
    const message = ref('');

    const { result, wrapper } = mountComposable(() =>
      usePublishDraftManager({
        router,
        session,
        publishMode,
        isQuestion: computed(() => publishMode.value === 'question'),
        isVote: computed(() => publishMode.value === 'vote'),
        isSecondHand: computed(() => publishMode.value === 'secondHand'),
        isEditMode: computed(() => false),
        questionTitle: ref(''),
        questionTitleTooLong: computed(() => false),
        voteDraft: ref<PublishVote>(emptyVote()),
        secondHandDraft: ref(emptySecondHand()),
        articleState: ref<PublishArticleState>(emptyArticle()),
        message,
        images: ref<PublishImage[]>([]),
        videoAttachment: ref<PublishVideo | undefined>(),
        topicSeedText: ref(''),
        publishTarget: ref<PublishTarget | null>(null),
        productOptions: ref<PublishOptions>({}),
        visibleStatus: ref<1 | -1>(1),
        largeCover: ref(false),
        extraOptions: ref<PublishOptions>({}),
        defaultIncludeDeviceModel: ref(true),
        attachmentTitle: ref(''),
        showMore: ref(false),
        showVisibility: ref(false),
        previewMode: ref(false),
        submitting: ref(false),
        processingMedia: ref(false),
        uploadingImages: ref(false),
        uploadingVideo: ref(false),
        errorMessage: ref(''),
        videoPickerHint: ref(''),
        showEmojiPanel: ref(false),
        showMentionPanel: ref(false),
        mentionTriggerStart: ref<number | null>(null),
        messageInput: ref<HTMLDivElement | null>(null),
        questionTitleInput: ref<HTMLInputElement | null>(null),
        voteComposer: ref(null),
        secondHandComposer: ref(null),
        renderEditor: vi.fn(),
        closeTopicPanels: vi.fn(),
        cleanupTopicSuggestListeners,
        clearVideo,
        finishImageDrag,
      }),
    );

    try {
      appStore.isPublishOpen = true;
      await flushPromises();
      const revBefore = session.openRevision;
      message.value = '待防抖保存';
      await nextTick();
      expect(session.draftTimer).toBeDefined();
      clearVideo.mockClear();

      result.cleanupDraftOnUnmount();
      await flushPromises();

      expect(finishImageDrag).toHaveBeenCalledOnce();
      expect(cleanupTopicSuggestListeners).toHaveBeenCalledOnce();
      expect(clearVideo).toHaveBeenCalledOnce();
      expect(session.draftTimer).toBeUndefined();
      expect(session.openRevision).toBe(revBefore + 1);
      expect(saveFullPublishDraft).toHaveBeenCalledTimes(1);
    } finally {
      wrapper.unmount();
    }
  });
});

describe('usePublishSubmission 校验边界与可见错误分流', () => {
  it('图片超限提示不进入顶部 visibleError，缺失实况 MOV 与指引显示期间阻断发布', async () => {
    const authStore = useAuthStore();
    authStore.user = { uid: '321', username: 'user' } as never;
    const router = makeRouter();
    const session: PublishSessionState = { openRevision: 1, draftAccount: '321', draftTimer: undefined };
    const errorMessage = ref('最多只能添加 9 张图片');
    const images = ref<PublishImage[]>([{ preview: 'p', file: new File(['x'], 'a.jpg', { type: 'image/jpeg' }), liveIdentifier: 'id-1', liveEnabled: true }]);
    const publishMode = ref<PublishMode>('feed');

    const { result, wrapper } = mountComposable(() =>
      usePublishSubmission({
        router,
        session,
        publishMode,
        publishModeLabel: computed(() => PUBLISH_MODE_LABELS[publishMode.value]),
        isEditMode: computed(() => false),
        isQuestion: computed(() => false),
        isVote: computed(() => false),
        isSecondHand: computed(() => false),
        canPublish: computed(() => true),
        uploadableImageCount: computed(() => 1),
        normalizedQuestionTitle: computed(() => ''),
        votePayload: computed(() => emptyVote()),
        secondHandDraft: ref(emptySecondHand()),
        articleState: ref<PublishArticleState>(emptyArticle()),
        message: ref('测试'),
        images,
        videoAttachment: ref<PublishVideo | undefined>(),
        publishTarget: ref<PublishTarget | null>(null),
        productOptions: ref<PublishOptions>({}),
        extraOptions: ref<PublishOptions>({}),
        includeDeviceModel: computed(() => true),
        visibleStatus: ref<1 | -1>(1),
        largeCover: ref(false),
        submitting: ref(false),
        processingMedia: ref(false),
        uploadingImages: ref(false),
        uploadingVideo: ref(false),
        editLoading: ref(false),
        editLoadError: ref(''),
        errorMessage,
        draftId: ref('draft-1'),
        messageInput: ref<HTMLDivElement | null>(null),
        closePublish: vi.fn(async () => {}),
        clearVideo: vi.fn(),
      }),
    );

    try {
      expect(result.visibleError.value).toBe('');
      errorMessage.value = '网络异常';
      expect(result.visibleError.value).toBe('网络异常');
      result.dismissPublishError();
      expect(result.visibleError.value).toBe('');

      // 数盟指引弹窗覆盖期间直接忽略发布
      shuzilmGuideState.visible = true;
      await result.handlePublish();
      expect(errorMessage.value).toBe('');
      expect(CoolapkTauriAPI.createFeed).not.toHaveBeenCalled();

      // 指引关闭后命中缺少实况 MOV 校验
      shuzilmGuideState.visible = false;
      await result.handlePublish();
      expect(errorMessage.value).toContain('实况照片缺少原始动态文件');
      expect(CoolapkTauriAPI.createFeed).not.toHaveBeenCalled();
    } finally {
      wrapper.unmount();
    }
  });
});
