import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { KeepAlive, computed, defineComponent, nextTick, ref } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';

const mocks = vi.hoisted(() => ({
  getFeedReplies: vi.fn(),
  getReplyDetail: vi.fn(),
  getSubReplies: vi.fn(),
  deleteReply: vi.fn(),
  setFeedReplyTop: vi.fn(),
  setFeedReplyHidden: vi.fn(),
  getHiddenReplies: vi.fn(),
  likeReply: vi.fn(),
  unlikeReply: vi.fn(),
  replyFeed: vi.fn(),
  uploadImage: vi.fn(),
  getDeviceInfo: vi.fn(),
  requestConfirmation: vi.fn(),
  showToast: vi.fn(),
  triggerHapticFeedback: vi.fn(),
  logDiagnostic: vi.fn(),
  loadCommentDraft: vi.fn(),
  saveCommentDraft: vi.fn(),
  clearCommentDraft: vi.fn(),
  verifyWithCaptcha: vi.fn(),
  extractCaptchaParamsFromResponse: vi.fn(),
  hasActiveShuzilmDeviceId: vi.fn(),
  isRiskControlError: vi.fn(),
  openShuzilmGuide: vi.fn(),
}));

vi.mock('../../../../api/coolapk', () => ({
  CoolapkTauriAPI: {
    getFeedReplies: mocks.getFeedReplies,
    getReplyDetail: mocks.getReplyDetail,
    getSubReplies: mocks.getSubReplies,
    deleteReply: mocks.deleteReply,
    setFeedReplyTop: mocks.setFeedReplyTop,
    setFeedReplyHidden: mocks.setFeedReplyHidden,
    getHiddenReplies: mocks.getHiddenReplies,
    likeReply: mocks.likeReply,
    unlikeReply: mocks.unlikeReply,
    replyFeed: mocks.replyFeed,
    uploadImage: mocks.uploadImage,
    getDeviceInfo: mocks.getDeviceInfo,
  },
}));

vi.mock('../../../../utils/confirm', () => ({
  requestConfirmation: mocks.requestConfirmation,
}));

vi.mock('../../../../utils/toast', () => ({
  showToast: mocks.showToast,
}));

vi.mock('../../../../utils/haptics', () => ({
  triggerHapticFeedback: mocks.triggerHapticFeedback,
}));

vi.mock('../../../../utils/diagnosticLogger', async (original) => ({
  ...await original<typeof import('../../../../utils/diagnosticLogger')>(),
  logDiagnostic: mocks.logDiagnostic,
}));

vi.mock('../../../../utils/commentDrafts', () => ({
  loadCommentDraft: mocks.loadCommentDraft,
  saveCommentDraft: mocks.saveCommentDraft,
  clearCommentDraft: mocks.clearCommentDraft,
}));

vi.mock('../../../../utils/neteaseCaptcha', () => ({
  verifyWithCaptcha: mocks.verifyWithCaptcha,
  extractCaptchaParamsFromResponse: mocks.extractCaptchaParamsFromResponse,
}));

vi.mock('../../../../utils/shuzilmDeviceGuide', () => ({
  hasActiveShuzilmDeviceId: mocks.hasActiveShuzilmDeviceId,
  isRiskControlError: mocks.isRiskControlError,
  openShuzilmGuide: mocks.openShuzilmGuide,
}));

import {
  collectReplyIds,
  createEmojiImg,
  formatLikeCount,
  getCommentAvatar,
  getCommentDeviceTooltip,
  getCommentFloor,
  getCommentPluginUrl,
  getCommentText,
  getCommentUid,
  getEditorText,
  getEmbeddedSubReplies,
  getPositiveNumber,
  getSubReplyTotal,
  hasExplicitSubReplyMore,
  itemKey,
  mergeReplyDetailItem,
  resolveUploadedUrl,
} from '../commentDisplayHelpers';
import { useCommentReplyDetails } from '../useCommentReplyDetails';
import { useCommentLikes } from '../useCommentLikes';
import { useCommentManagement } from '../useCommentManagement';
import { useCommentSubReplies } from '../useCommentSubReplies';
import { useCommentTreeAndSearch } from '../useCommentTreeAndSearch';
import { useCommentComposer } from '../useCommentComposer';
import FeedCommentSection from '../../FeedCommentSection.vue';
import { useAuthStore } from '../../../../stores/auth';
import { useSettingsStore } from '../../../../stores/settings';
import { reactiveUserProfileMap } from '../../../../utils/userProfilePreloader';
import type { CommentSortMode } from '../../../../utils/commentList';

function mountComposable<T>(setupFn: () => T, pinia: ReturnType<typeof createPinia>) {
  let exposed!: T;
  const Host = defineComponent({
    setup() {
      exposed = setupFn();
      return () => null;
    },
  });
  const wrapper = mount(Host, {
    global: { plugins: [pinia] },
  });
  return { wrapper, result: exposed };
}

function createListenerTracker() {
  // DOM EventTarget 对相同 (target, type, listener, capture) 自动去重，用 Map 精确模拟注册集合。
  const active = new Map<string, { target: string; type: string }>();
  const origWinAdd = window.addEventListener.bind(window);
  const origWinRemove = window.removeEventListener.bind(window);
  const origDocAdd = document.addEventListener.bind(document);
  const origDocRemove = document.removeEventListener.bind(document);
  const ids = new WeakMap<EventListenerOrEventListenerObject, number>();
  let nextId = 1;
  const getId = (fn: EventListenerOrEventListenerObject) => {
    let id = ids.get(fn);
    if (!id) {
      id = nextId++;
      ids.set(fn, id);
    }
    return id;
  };
  const flag = (opt?: boolean | AddEventListenerOptions) => (typeof opt === 'boolean' ? opt : Boolean(opt?.capture));
  const add = (target: string, type: string, listener: EventListenerOrEventListenerObject | null, opt?: boolean | AddEventListenerOptions) => {
    if (!listener) return;
    const key = `${target}:${type}:${getId(listener)}:${flag(opt)}`;
    active.set(key, { target, type });
  };
  const remove = (target: string, type: string, listener: EventListenerOrEventListenerObject | null, opt?: boolean | AddEventListenerOptions) => {
    if (!listener) return;
    const key = `${target}:${type}:${getId(listener)}:${flag(opt)}`;
    active.delete(key);
  };
  const winAdd = vi.spyOn(window, 'addEventListener').mockImplementation((t, l, o) => { add('window', t, l, o); return origWinAdd(t, l, o); });
  const winRem = vi.spyOn(window, 'removeEventListener').mockImplementation((t, l, o) => { remove('window', t, l, o); return origWinRemove(t, l, o); });
  const docAdd = vi.spyOn(document, 'addEventListener').mockImplementation((t, l, o) => { add('document', t, l, o); return origDocAdd(t, l, o); });
  const docRem = vi.spyOn(document, 'removeEventListener').mockImplementation((t, l, o) => { remove('document', t, l, o); return origDocRemove(t, l, o); });
  return {
    leaked: () => [...active.values()],
    restore: () => {
      winAdd.mockRestore();
      winRem.mockRestore();
      docAdd.mockRestore();
      docRem.mockRestore();
    },
  };
}

describe('FeedCommentSection composables 深度特征测试', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setActivePinia(createPinia());
    mocks.getReplyDetail.mockResolvedValue({ data: null });
    mocks.getSubReplies.mockResolvedValue({ code: 200, data: [] });
    mocks.getFeedReplies.mockResolvedValue({ code: 200, data: [] });
    mocks.loadCommentDraft.mockResolvedValue('');
    mocks.saveCommentDraft.mockResolvedValue(undefined);
    mocks.clearCommentDraft.mockResolvedValue(undefined);
    mocks.extractCaptchaParamsFromResponse.mockReturnValue(null);
    mocks.hasActiveShuzilmDeviceId.mockResolvedValue(true);
    mocks.isRiskControlError.mockReturnValue(false);
    mocks.requestConfirmation.mockResolvedValue(true);
  });

  afterEach(() => {
    delete reactiveUserProfileMap['777'];
    vi.restoreAllMocks();
  });

  describe('commentDisplayHelpers 纯函数边界', () => {
    it('getCommentText 仅在有配图时剔除 [图片] 占位，无配图时保留原文本', () => {
      expect(getCommentText({ message: '看看 [图片] 效果', picArr: ['/a.jpg'] })).toBe('看看  效果');
      expect(getCommentText({ message: '[ 图片 ]', pic: '/a.jpg' })).toBe('');
      expect(getCommentText({ message: '[图片]' })).toBe('[图片]');
      expect(getCommentText({ replyRowsText: '回退正文' })).toBe('回退正文');
    });

    it('getCommentAvatar / getCommentPluginUrl 优先读直接字段并回退 reactiveUserProfileMap', () => {
      expect(getCommentAvatar({ userAvatar: ' https://a.jpg ' })).toBe('https://a.jpg');
      expect(getCommentAvatar({ userInfo: { avatar: 'https://b.jpg' } })).toBe('https://b.jpg');
      reactiveUserProfileMap['777'] = {
        userAvatar: 'https://cached.jpg',
        avatar_plugin_url: 'https://plugin.png',
      };
      expect(getCommentAvatar({ fromUid: '777' })).toBe('https://cached.jpg');
      expect(getCommentPluginUrl({ fromUid: '777' })).toBe('https://plugin.png');
      expect(getCommentPluginUrl({ avatar_plugin_url: ' https://direct.png ' })).toBe('https://direct.png');
    });

    it('getCommentFloor / getCommentDeviceTooltip / getCommentUid / itemKey / formatLikeCount', () => {
      expect(getCommentFloor({ floor: 0 })).toBe('0');
      expect(getCommentFloor({ rank: ' 18 ' })).toBe('18');
      expect(getCommentDeviceTooltip({ device_title: 'Xiaomi 15', deviceRom: 'HyperOS 2', device_build: 'OS2.0' }))
        .toBe('Xiaomi 15 · HyperOS 2 · OS2.0');
      expect(getCommentUid({ fromuid: 301 })).toBe('301');
      expect(getCommentUid({ user_info: { uid: '302' } })).toBe('302');
      expect(itemKey({ id: '9' })).toBe('9');
      expect(itemKey({ uid: '12', dateline: 100 })).toBe('12:100');
      expect(formatLikeCount(999)).toBe('999');
      expect(formatLikeCount(1000)).toBe('1k');
      expect(formatLikeCount(1550)).toBe('1.6k');
      expect(formatLikeCount(10000)).toBe('1万');
      expect(formatLikeCount(12345)).toBe('1.2万');
    });

    it('resolveUploadedUrl 规范化协议相对路径和根路径并在缺值时抛错', () => {
      expect(resolveUploadedUrl('//image.coolapk.com/a.jpg')).toBe('https://image.coolapk.com/a.jpg');
      expect(resolveUploadedUrl({ path: '/feed/b.jpg' })).toBe('https://image.coolapk.com/feed/b.jpg');
      expect(resolveUploadedUrl({ filename: 'https://cdn.example.com/c.png' })).toBe('https://cdn.example.com/c.png');
      expect(() => resolveUploadedUrl({})).toThrow('上传图片失败：服务端未返回图片地址');
    });

    it('getPositiveNumber / getEmbeddedSubReplies / getSubReplyTotal / hasExplicitSubReplyMore / collectReplyIds', () => {
      expect(getPositiveNumber('0')).toBeNull();
      expect(getPositiveNumber('5')).toBe(5);
      expect(getEmbeddedSubReplies({ rlist: [{ id: '1' }] })).toHaveLength(1);
      expect(getSubReplyTotal({ replyRows: [{ id: '1' }, { id: '2' }], replynum: 1 })).toBe(2);
      expect(getSubReplyTotal({ replyRows: [{ id: '1' }], replyRowsCount: 3, replyRowsMore: 9 })).toBe(3);
      expect(getSubReplyTotal({ replyRowsMore: 1 })).toBeNull();
      expect(hasExplicitSubReplyMore({ replyRowsMore: 1 })).toBe(true);
      expect(hasExplicitSubReplyMore({ replyRowsMore: 0 })).toBe(false);
      expect(collectReplyIds([
        { id: '1', replyRows: [{ id: '2' }, { id: '1' }] },
        { id: '3', rlist: [{ id: '4' }, { id: '' }] },
      ])).toEqual(['1', '2', '3', '4']);
    });

    it('mergeReplyDetailItem 跳过相对时间字段、保护实时计数字段与已有时间戳、合并静态详情', () => {
      const base = {
        id: '10',
        likenum: 0,
        dateline: 1700000000,
        infoHtml: '1小时前',
        replyRows: [],
      };
      const merged = mergeReplyDetailItem(base, {
        id: '10',
        likenum: 99,
        dateline: 1600000000,
        dateline_text: '刚刚',
        infoHtml: '刚刚',
        replyRows: [{ id: 'old' }],
        deviceTitle: 'OnePlus 13',
        deviceRom: '',
        ip_location: '上海',
        emptyArr: [],
      });
      expect(merged.likenum).toBe(0);
      expect(merged.dateline).toBe(1700000000);
      expect(merged.infoHtml).toBe('1小时前');
      expect(merged.dateline_text).toBeUndefined();
      expect(merged.replyRows).toEqual([]);
      expect(merged.deviceTitle).toBe('OnePlus 13');
      expect(merged.deviceRom).toBeUndefined();
      expect(merged.ip_location).toBe('上海');
      expect(merged.emptyArr).toBeUndefined();
    });

    it('createEmojiImg 与 getEditorText 正确提取混合表情、换行与块级节点文本', () => {
      const editor = document.createElement('div');
      const line1 = document.createElement('div');
      line1.appendChild(document.createTextNode('你好'));
      line1.appendChild(createEmojiImg('哈哈'));
      const line2 = document.createElement('div');
      line2.appendChild(document.createTextNode('世界'));
      line2.appendChild(document.createElement('br'));
      line2.appendChild(document.createTextNode('结束'));
      editor.appendChild(line1);
      editor.appendChild(line2);
      expect(getEditorText(editor)).toBe('你好[哈哈]\n世界\n结束');
      expect(getEditorText(null)).toBe('');
    });
  });

  describe('useCommentReplyDetails 并发详情补齐队列与查看更多', () => {
    it('按最大并发 4 分批补齐详情、自动去重，且单项失败不阻塞后续队列', async () => {
      const pinia = createPinia();
      setActivePinia(pinia);
      let active = 0;
      let maxActive = 0;
      const resolvers: Array<{ id: string; resolve: (val: any) => void; reject: (err: any) => void }> = [];

      mocks.getReplyDetail.mockImplementation((id: string) => new Promise((resolve, reject) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        resolvers.push({
          id,
          resolve: (val) => { active -= 1; resolve(val); },
          reject: (err) => { active -= 1; reject(err); },
        });
      }));

      const comments = ref<any[]>([]);
      const pinned = ref<any[]>([]);
      const { wrapper, result } = mountComposable(
        () => useCommentReplyDetails({
          feedId: () => 'feed-1',
          comments: () => comments.value,
          pinnedComments: () => pinned.value,
        }),
        pinia,
      );

      try {
        result.scheduleReplyDetails(['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r2', 'r7']);
        expect(mocks.getReplyDetail).toHaveBeenCalledTimes(4);
        expect(maxActive).toBe(4);

        // 第 1 个失败，第 2 个成功 -> 立即拉起 r5, r6
        resolvers[0]!.reject(new Error('network fail'));
        resolvers[1]!.resolve({ data: { id: 'r2', deviceTitle: 'Pixel 9' } });
        await flushPromises();
        expect(mocks.getReplyDetail).toHaveBeenCalledTimes(6);
        expect(maxActive).toBe(4);

        // 结束剩余任务
        while (resolvers.length) {
          const item = resolvers.shift()!;
          item.resolve({ data: { id: item.id, deviceTitle: `Device-${item.id}` } });
          await flushPromises();
        }
        expect(mocks.getReplyDetail).toHaveBeenCalledTimes(7);
        expect(result.mergeReplyDetail({ id: 'r2', likenum: 0 }).deviceTitle).toBe('Pixel 9');
        expect(result.mergeReplyDetail({ id: 'r7' }).deviceTitle).toBe('Device-r7');
        expect(result.mergeReplyDetail({ id: 'r1' }).deviceTitle).toBeUndefined();
      } finally {
        wrapper.unmount();
      }
    });

    it('handleCommentMoreClick 在接口返回未展开正文或报错时给出失败提示', async () => {
      const pinia = createPinia();
      setActivePinia(pinia);
      const { wrapper, result } = mountComposable(
        () => useCommentReplyDetails({ feedId: () => 'feed-9', comments: () => [], pinnedComments: () => [] }),
        pinia,
      );
      try {
        const anchor = document.createElement('a');
        anchor.textContent = '查看更多';
        const evt = { target: anchor, preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as MouseEvent;

        mocks.getReplyDetail.mockResolvedValueOnce({ data: { message: '还是截断...查看更多' } });
        expect(result.handleCommentMoreClick(evt, { id: 'c-more' })).toBe(true);
        await flushPromises();
        expect(mocks.showToast).toHaveBeenCalledWith('加载完整评论失败，请稍后重试', 'error');
        expect(mocks.logDiagnostic).toHaveBeenCalledWith('warn', 'comment', 'expand_failed', expect.stringContaining('reply_id=c-more'));

        const normalLink = document.createElement('a');
        normalLink.textContent = '@用户';
        expect(result.handleCommentMoreClick({ target: normalLink } as unknown as MouseEvent, { id: 'c-more' })).toBe(false);
      } finally {
        wrapper.unmount();
      }
    });
  });

  describe('useCommentLikes 点赞乐观更新、去重与回滚', () => {
    it('未登录打开登录框；登录后乐观更新、并发去重并在失败时精准回滚', async () => {
      const pinia = createPinia();
      setActivePinia(pinia);
      const auth = useAuthStore(pinia);
      const openLogin = vi.spyOn(auth, 'openLoginModal');

      const { wrapper, result } = mountComposable(() => useCommentLikes(), pinia);
      try {
        const comment = { id: '100', likenum: 5, userAction: { like: 0 } };
        await result.toggleLike(comment);
        expect(openLogin).toHaveBeenCalledOnce();
        expect(mocks.likeReply).not.toHaveBeenCalled();

        auth.isLoggedIn = true;
        let finishLike!: () => void;
        mocks.likeReply.mockReturnValueOnce(new Promise<void>((resolve) => { finishLike = resolve; }));

        const firstCall = result.toggleLike(comment);
        expect(result.isLiked(comment)).toBe(true);
        expect(result.getLikeCount(comment)).toBe(6);
        expect(result.isLikePending(comment)).toBe(true);
        expect(mocks.triggerHapticFeedback).toHaveBeenCalledWith('medium');

        // 并发二次点击被忽略
        await result.toggleLike(comment);
        expect(mocks.likeReply).toHaveBeenCalledTimes(1);

        finishLike();
        await firstCall;
        expect(result.isLikePending(comment)).toBe(false);

        // 取消点赞失败 -> 回滚为 liked=true, count=6
        mocks.unlikeReply.mockRejectedValueOnce(new Error('服务繁忙'));
        await result.toggleLike(comment);
        expect(mocks.triggerHapticFeedback).toHaveBeenLastCalledWith('light');
        expect(result.isLiked(comment)).toBe(true);
        expect(result.getLikeCount(comment)).toBe(6);
        expect(mocks.showToast).toHaveBeenCalledWith('服务繁忙', 'error');
      } finally {
        wrapper.unmount();
      }
    });
  });

  describe('useCommentManagement 置顶替换、隐藏恢复与上下文切换竞态', () => {
    it('替换置顶回复会把旧置顶转入 releasedPinnedReplies；隐藏分页与恢复正常工作', async () => {
      const pinia = createPinia();
      setActivePinia(pinia);
      const auth = useAuthStore(pinia);
      auth.isLoggedIn = true;
      auth.user = { uid: 'owner', username: '楼主', userAvatar: '' };

      const feedId = ref('42');
      const pinned = ref<any[]>([{ id: 'p-old', uid: 'u1', message: '旧置顶' }]);
      const onPinnedChange = vi.fn();
      const onRetry = vi.fn();
      const onDelete = vi.fn();

      mocks.setFeedReplyTop.mockResolvedValue({ code: 200 });
      mocks.setFeedReplyHidden.mockResolvedValue({ code: 200 });
      mocks.getHiddenReplies
        .mockResolvedValueOnce({ code: 200, data: [{ id: 'h1', uid: 'u2', message: '隐藏1' }] })
        .mockResolvedValueOnce({ code: 200, data: [] });

      const { wrapper, result } = mountComposable(
        () => useCommentManagement({
          feedId: () => feedId.value,
          feedUid: () => 'owner',
          pinnedComments: () => pinned.value,
          isOwn: (item) => String(item.uid) === 'owner',
          onDeleteComment: onDelete,
          onPinnedCommentsChange: onPinnedChange,
          onRetryComments: onRetry,
        }),
        pinia,
      );

      try {
        const newPin = { id: 'p-new', uid: 'u2', message: '新置顶' };
        await result.manageReply('pin', newPin);
        expect(mocks.setFeedReplyTop).toHaveBeenCalledWith('42', 'p-new', true);
        expect(result.pinnedReplies.value.map(r => r.id)).toEqual(['p-new']);
        expect(result.releasedPinnedReplies.value.map(r => r.id)).toEqual(['p-old']);
        expect(onPinnedChange).toHaveBeenCalledWith([newPin]);

        // 取消置顶无需二次确认，旧新置顶都保存在 releasedPinnedReplies 中
        mocks.requestConfirmation.mockClear();
        await result.manageReply('pin', newPin);
        expect(mocks.requestConfirmation).not.toHaveBeenCalled();
        expect(result.pinnedReplies.value).toEqual([]);
        expect(result.releasedPinnedReplies.value.map(r => r.id)).toEqual(['p-old', 'p-new']);

        // 隐藏与恢复
        await result.manageReply('hide', { id: 'h1', uid: 'u2' });
        expect(result.hiddenReplyIds.value.has('h1')).toBe(true);
        result.openHiddenReplies();
        await flushPromises();
        expect(result.hiddenReplies.value.map(r => r.id)).toEqual(['h1']);
        expect(result.hiddenRepliesDone.value).toBe(false);
        await result.loadHiddenReplies();
        expect(result.hiddenRepliesDone.value).toBe(true);

        mocks.getHiddenReplies.mockResolvedValueOnce({ code: 200, data: [] });
        await result.manageReply('restore', { id: 'h1', uid: 'u2' });
        expect(result.hiddenReplyIds.value.has('h1')).toBe(false);
        expect(onRetry).toHaveBeenCalledOnce();

        // 切换 feedId 时清理状态并丢弃在途请求结果
        let resolveStaleHide!: (value: any) => void;
        mocks.setFeedReplyHidden.mockReturnValueOnce(new Promise((resolve) => { resolveStaleHide = resolve; }));
        const pendingHide = result.manageReply('hide', { id: 'h2', uid: 'u3' });
        await flushPromises();
        feedId.value = '43';
        await nextTick();
        expect(result.replyManagePending.value).toBe(false);
        expect(result.hiddenRepliesOpen.value).toBe(false);
        resolveStaleHide({ code: 200 });
        await pendingHide;
        expect(result.hiddenReplyIds.value.has('h2')).toBe(false);
      } finally {
        wrapper.unmount();
      }
    });
  });

  describe('useCommentSubReplies 楼中楼状态机、会话自动展开与 updateRepliedFloor', () => {
    it('会话模式自动展开首楼并请求第一页；分页错误可重试；updateRepliedFloor 按需追加或回拉', async () => {
      const pinia = createPinia();
      setActivePinia(pinia);
      const feedId = ref('50');
      const authorOnly = ref(false);
      const deletedIds = ref(new Set<string>());
      const hiddenIds = ref(new Set<string>());
      const floor = {
        id: 'f1',
        message: '一级楼',
        replynum: 3,
        replyRowsMore: 1,
        replyRows: [{ id: 'preview-3', message: '预览末尾' }],
      };
      const firstComment = ref<any>(floor);

      mocks.getSubReplies
        .mockRejectedValueOnce(new Error('楼中楼超时'))
        .mockResolvedValueOnce({ data: [{ id: 's1', message: '第一条' }, { id: 's2', message: '第二条' }] })
        .mockResolvedValueOnce({ data: [{ id: 's3', message: '新补拉' }] });

      const { wrapper, result } = mountComposable(
        () => useCommentSubReplies({
          feedId: () => feedId.value,
          firstComment: () => firstComment.value,
          conversationReplyId: () => 'f1',
          preserveApiOrder: () => false,
          authorOnly,
          deletedCommentIds: deletedIds,
          hiddenReplyIds: hiddenIds,
          mergeReplyDetail: (x) => x,
          scheduleReplyDetails: vi.fn(),
          collectAuthorReplies: (items) => items,
          getSearchTerms: () => [],
          getSearchMatches: () => new Map(),
          getNestedComments: () => [floor],
        }),
        pinia,
      );

      try {
        await flushPromises();
        expect(result.expandedFloorIds.value.has('f1')).toBe(true);
        expect(result.getSubReplyError(floor)).toBe('楼中楼超时');

        // 重试成功 -> 完整会话模式不混入预览末尾
        result.retrySubReplies(floor);
        await flushPromises();
        expect(result.getSubReplyError(floor)).toBe('');
        expect(result.getVisibleSubReplies(floor).map(r => r.id)).toEqual(['s1', 's2']);

        // 收起后恢复原始预览
        await result.toggleExpandSub(floor);
        expect(result.getVisibleSubReplies(floor).map(r => r.id)).toEqual(['preview-3']);

        // updateRepliedFloor 直接追加返回的新回复并自动展开
        await result.updateRepliedFloor('50', 's2', { id: 's-new', message: '刚刚回复' });
        expect(result.expandedFloorIds.value.has('f1')).toBe(true);
        expect(result.getVisibleSubReplies(floor).map(r => r.id)).toEqual(['s1', 's2', 's-new']);

        // 接口未返回对象时回拉第一页
        await result.updateRepliedFloor('50', 'f1', null);
        expect(result.getVisibleSubReplies(floor).map(r => r.id)).toEqual(['s1', 's2', 's-new', 's3']);

        // 切换 feedId 重置楼中楼与删除状态
        deletedIds.value.add('s1');
        feedId.value = '51';
        await nextTick();
        expect(result.expandedFloorIds.value.size).toBe(0);
        expect(deletedIds.value.size).toBe(0);
      } finally {
        wrapper.unmount();
      }
    });
  });

  describe('useCommentTreeAndSearch 两遍扫描树聚合、楼主筛选与搜索中断', () => {
    it('两遍扫描把游离二级回复挂回父楼层，找不到父楼层的游离回复升格为楼层', async () => {
      const pinia = createPinia();
      setActivePinia(pinia);
      const feedId = ref('1000');
      const comments = ref<any[]>([
        { id: 'c1', rid: '0', rrid: '0', uid: 'u1', username: '路人', message: '一级评论', replyRows: [] },
        { id: 'c2', rid: 'c1', rrid: 'c1', uid: 'owner', username: '楼主', message: '挂回 c1 的回复' },
        { id: 'c3', rid: 'missing', rrid: 'missing', uid: 'u2', username: '孤儿', message: '无父楼层' },
      ]);
      const pinnedReplies = ref<any[]>([{ id: 'p1', rid: '0', rrid: '0', uid: 'u3', username: '置顶路人', message: '置顶' }]);
      const releasedPinnedReplies = ref<any[]>([]);
      const deletedCommentIds = ref(new Set<string>());
      const hiddenReplyIds = ref(new Set<string>());
      const expandedFloorIds = ref(new Set<string>());
      const commentSortMode = ref<CommentSortMode>('default');
      const authorOnly = ref(false);
      const sectionRef = ref<HTMLElement | null>(null);
      const isAuthor = (item: any) => String(item.uid) === 'owner';
      const collectAuthorReplies = (items: any[]) => items.filter(isAuthor);

      const { wrapper, result } = mountComposable(
        () => useCommentTreeAndSearch({
          feedId: () => feedId.value,
          targetReplyId: () => '',
          preserveApiOrder: () => false,
          comments: () => comments.value,
          pinnedComments: () => pinnedReplies.value,
          totalCommentCount: () => undefined,
          loading: () => false,
          error: () => '',
          hasMoreComments: () => false,
          loadingMoreComments: () => false,
          loadMoreError: () => '',
          sectionRef,
          commentSortMode,
          authorOnly,
          pinnedReplies,
          releasedPinnedReplies,
          deletedCommentIds,
          hiddenReplyIds,
          expandedFloorIds,
          isAuthor,
          isPinnedComment: (c) => String(c.id) === 'p1',
          mergeReplyDetail: (x) => x,
          getSubReplyRows: (floor) => floor.replyRows || [],
          getVisibleSubReplies: (floor) => floor.replyRows || [],
          collectAuthorReplies,
          onLoadMoreComments: vi.fn(),
        }),
        pinia,
      );

      try {
        expect(result.nestedComments.value.map(c => c.id)).toEqual(['p1', 'c1', 'c3']);
        const c1 = result.nestedComments.value.find(c => c.id === 'c1');
        expect(c1.replyRows.map((s: any) => s.id)).toEqual(['c2']);
        expect(result.commentCount.value).toBe(3);

        // 开启楼主筛选：c1 因有楼主回复 c2 被保留并标为 authorOnlyContext，非楼主置顶 p1 与 c3 被过滤
        authorOnly.value = true;
        expect(result.sortedComments.value).toHaveLength(1);
        expect(result.sortedComments.value[0].id).toBe('c1');
        expect(result.sortedComments.value[0].authorOnlyContext).toBe(true);
        expect(result.sortedComments.value[0].replyRows.map((s: any) => s.id)).toEqual(['c2']);
      } finally {
        wrapper.unmount();
      }
    });

    it('搜索全部评论在关闭或卸载时正确中止 AbortController', async () => {
      const pinia = createPinia();
      setActivePinia(pinia);
      let capturedSignal: AbortSignal | undefined;
      mocks.getFeedReplies.mockImplementationOnce(() => new Promise(() => {}));

      const feedId = ref('2000');
      const sectionRef = ref<HTMLElement | null>(null);
      const { wrapper, result } = mountComposable(
        () => useCommentTreeAndSearch({
          feedId: () => feedId.value,
          targetReplyId: () => '',
          preserveApiOrder: () => false,
          comments: () => [],
          pinnedComments: () => [],
          totalCommentCount: () => 0,
          loading: () => false,
          error: () => '',
          hasMoreComments: () => false,
          loadingMoreComments: () => false,
          loadMoreError: () => '',
          sectionRef,
          commentSortMode: ref<CommentSortMode>('default'),
          authorOnly: ref(false),
          pinnedReplies: ref([]),
          releasedPinnedReplies: ref([]),
          deletedCommentIds: ref(new Set()),
          hiddenReplyIds: ref(new Set()),
          expandedFloorIds: ref(new Set()),
          isAuthor: () => false,
          isPinnedComment: () => false,
          mergeReplyDetail: (x) => x,
          getSubReplyRows: () => [],
          getVisibleSubReplies: () => [],
          collectAuthorReplies: () => [],
          onLoadMoreComments: vi.fn(),
        }),
        pinia,
      );

      const abortSpy = vi.spyOn(AbortController.prototype, 'abort').mockImplementation(function (this: AbortController) {
        capturedSignal = this.signal;
      });
      try {
        expect(result.commentCount.value).toBe(0);
        void result.loadAllCommentsForSearch();
        expect(result.commentSearchLoading.value).toBe(true);
        result.closeCommentSearch();
        expect(abortSpy).toHaveBeenCalledOnce();
        expect(capturedSignal).toBeDefined();
        expect(result.commentSearchLoading.value).toBe(false);
      } finally {
        abortSpy.mockRestore();
        wrapper.unmount();
      }
    });
  });

  describe('useCommentComposer 滑块验证、风控拦截、草稿竞态与账号切换守卫', () => {
    it('提交评论触发滑块验证（异常分支与非 200 响应分支）后自动携带 token 重试成功', async () => {
      const pinia = createPinia();
      setActivePinia(pinia);
      const auth = useAuthStore(pinia);
      auth.isLoggedIn = true;
      auth.user = { uid: '9', username: '测试用户', userAvatar: '' };
      const settings = useSettingsStore(pinia);
      settings.settings.deviceFingerprint.deviceId = 'DU-TEST-ID';
      settings.settings.publishDeviceSignature = true;
      settings.settings.deviceSignature = 'Coolapk Desktop';

      const onCreated = vi.fn();
      const onRetry = vi.fn();
      const onSend = vi.fn();

      const { wrapper, result } = mountComposable(
        () => useCommentComposer({
          feedId: () => '3000',
          conversationReplyId: () => undefined,
          officialDetail: () => false,
          asideLayout: () => false,
          hideCollapseButton: () => false,
          standaloneTarget: () => undefined,
          repliesClosed: computed(() => false),
          sectionRef: ref(null),
          hasCommentCreatedListener: () => true,
          updateRepliedFloor: vi.fn().mockResolvedValue(undefined),
          onSendComment: onSend,
          onCommentCreated: onCreated,
          onRetryComments: onRetry,
          onCollapse: vi.fn(),
          onCloseComposer: vi.fn(),
        }),
        pinia,
      );

      try {
        // 1. 抛错触发滑块验证
        const captchaErr = { message: '需要验证', captchaId: 'cap-1' };
        mocks.extractCaptchaParamsFromResponse.mockImplementation((obj: any) => (obj?.captchaId ? { captchaId: obj.captchaId } : null));
        mocks.verifyWithCaptcha.mockResolvedValueOnce('token-abc');
        mocks.replyFeed
          .mockRejectedValueOnce(captchaErr)
          .mockResolvedValueOnce({ code: 200, data: { id: 'new-1', message: 'ok' } });

        result.inputMsg.value = '验证测试';
        await result.handleSend();

        expect(mocks.verifyWithCaptcha).toHaveBeenCalledWith('cap-1');
        expect(mocks.replyFeed).toHaveBeenNthCalledWith(1, '3000', '验证测试\n来自 Coolapk Desktop', undefined, undefined);
        expect(mocks.replyFeed).toHaveBeenNthCalledWith(2, '3000', '验证测试\n来自 Coolapk Desktop', undefined, undefined, 'token-abc');
        expect(mocks.clearCommentDraft).toHaveBeenCalledWith('9', '3000', undefined);
        expect(onCreated).toHaveBeenCalledWith({ comment: { id: 'new-1', message: 'ok' } });
        expect(onRetry).not.toHaveBeenCalled();

        // 2. 非 200 响应触发风控拦截 -> 打开设备认证引导并停止发表
        mocks.isRiskControlError.mockReturnValueOnce(true);
        mocks.replyFeed.mockResolvedValueOnce({ code: 403, message: 'risk' });
        result.inputMsg.value = '风控测试';
        await result.handleSend();
        expect(mocks.openShuzilmGuide).toHaveBeenCalledWith(expect.objectContaining({ reason: 'risk_controlled' }));
        expect(result.inputMsg.value).toBe('风控测试');
      } finally {
        wrapper.unmount();
      }
    });

    it('standaloneTarget 在发送前切换登录账号会被拒绝，防止发错账号', async () => {
      const pinia = createPinia();
      setActivePinia(pinia);
      const auth = useAuthStore(pinia);
      auth.isLoggedIn = true;
      auth.user = { uid: '101', username: '账号A', userAvatar: '' };
      useSettingsStore(pinia).settings.deviceFingerprint.deviceId = '';

      mocks.hasActiveShuzilmDeviceId.mockImplementationOnce(async () => {
        auth.user = { uid: '202', username: '账号B', userAvatar: '' };
        return true;
      });

      const { wrapper, result } = mountComposable(
        () => useCommentComposer({
          feedId: () => '3001',
          conversationReplyId: () => undefined,
          officialDetail: () => false,
          asideLayout: () => false,
          hideCollapseButton: () => false,
          standaloneTarget: () => ({ rid: 'r1', username: '目标' }),
          repliesClosed: computed(() => false),
          sectionRef: ref(null),
          hasCommentCreatedListener: () => false,
          updateRepliedFloor: vi.fn().mockResolvedValue(undefined),
          onSendComment: vi.fn(),
          onCommentCreated: vi.fn(),
          onRetryComments: vi.fn(),
          onCollapse: vi.fn(),
          onCloseComposer: vi.fn(),
        }),
        pinia,
      );

      try {
        result.inputMsg.value = '独立回复';
        await result.handleSend();
        expect(mocks.replyFeed).not.toHaveBeenCalled();
        expect(mocks.showToast).toHaveBeenCalledWith('登录账号已切换，请重新打开回复', 'error');
      } finally {
        wrapper.unmount();
      }
    });

    it('草稿恢复竞态丢弃旧 token；卸载时清理系统栏暗化并立即落盘草稿', async () => {
      vi.useFakeTimers();
      const pinia = createPinia();
      setActivePinia(pinia);
      const settings = useSettingsStore(pinia);
      const dimSpy = vi.spyOn(settings, 'setAndroidSystemBarDimmed');
      const feedId = ref('f-a');
      let resolveOldDraft!: (v: string) => void;
      mocks.loadCommentDraft
        .mockReturnValueOnce(new Promise<string>((r) => { resolveOldDraft = r; }))
        .mockResolvedValueOnce('新帖草稿');

      const { wrapper, result } = mountComposable(
        () => useCommentComposer({
          feedId: () => feedId.value,
          conversationReplyId: () => undefined,
          officialDetail: () => true,
          asideLayout: () => false,
          hideCollapseButton: () => false,
          standaloneTarget: () => undefined,
          repliesClosed: computed(() => false),
          sectionRef: ref(null),
          hasCommentCreatedListener: () => true,
          updateRepliedFloor: vi.fn().mockResolvedValue(undefined),
          onSendComment: vi.fn(),
          onCommentCreated: vi.fn(),
          onRetryComments: vi.fn(),
          onCollapse: vi.fn(),
          onCloseComposer: vi.fn(),
        }),
        pinia,
      );

      try {
        result.mount();
        // 快速切换到 f-b 后，旧的 f-a 草稿才返回 -> 必须被 token 丢弃
        feedId.value = 'f-b';
        await flushPromises();
        resolveOldDraft('旧帖过期草稿');
        await flushPromises();
        expect(result.inputMsg.value).toBe('新帖草稿');

        // 恢复出来的草稿不触发冗余写盘
        vi.advanceTimersByTime(500);
        expect(mocks.saveCommentDraft).not.toHaveBeenCalled();

        // 继续编辑后立刻卸载，必须补一次落盘并复位系统栏暗化
        result.composerOpen.value = true;
        result.inputMsg.value = '新帖草稿-继续编辑';
        await nextTick();
        result.unmount();
        expect(mocks.saveCommentDraft).toHaveBeenCalledWith('guest', 'f-b', undefined, '新帖草稿-继续编辑');
        expect(dimSpy).toHaveBeenLastCalledWith(expect.any(Symbol), false);
      } finally {
        wrapper.unmount();
        vi.useRealTimers();
      }
    });
  });

  describe('FeedCommentSection KeepAlive 生命周期与零资源泄漏验证', () => {
    it('KeepAlive 失活/激活/卸载全周期严格清理事件监听、定时器与 IntersectionObserver', async () => {
      vi.useFakeTimers();
      const pinia = createPinia();
      setActivePinia(pinia);
      // 预热全局 Pinia Store（排除 Store 级一次性生命周期监听干扰组件级断言）
      useSettingsStore(pinia);
      useAuthStore(pinia);
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/', component: { template: '<div />' } }],
      });
      await router.push('/');

      const observerInstances: Array<{ observe: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = [];
      const origIO = globalThis.IntersectionObserver;
      globalThis.IntersectionObserver = class {
        observe = vi.fn();
        disconnect = vi.fn();
        unobserve = vi.fn();
        constructor() {
          observerInstances.push({ observe: this.observe, disconnect: this.disconnect });
        }
      } as unknown as typeof IntersectionObserver;

      const activeIntervals = new Set<unknown>();
      const origSetInterval = window.setInterval.bind(window);
      const origClearInterval = window.clearInterval.bind(window);
      const setIntSpy = vi.spyOn(window, 'setInterval').mockImplementation(((fn: TimerHandler, ms?: number) => {
        const id = origSetInterval(fn, ms);
        activeIntervals.add(id);
        return id;
      }) as typeof window.setInterval);
      const clearIntSpy = vi.spyOn(window, 'clearInterval').mockImplementation(((id?: unknown) => {
        if (id !== undefined) activeIntervals.delete(id);
        origClearInterval(id as number);
      }) as typeof window.clearInterval);

      const tracker = createListenerTracker();
      const active = ref(true);
      const Host = defineComponent({
        components: { KeepAlive, FeedCommentSection },
        setup() {
          return {
            active,
            comments: [{ id: 'k1', uid: '1', username: '酷友', message: 'KeepAlive测试', dateline: Math.floor(Date.now() / 1000) }],
          };
        },
        template: '<KeepAlive><FeedCommentSection v-if="active" feed-id="ka-1" :comments="comments" :has-more-comments="true" /></KeepAlive>',
      });

      const wrapper = mount(Host, {
        attachTo: document.body,
        global: { plugins: [pinia, router], stubs: { AppAvatar: true, AppImage: true, EmojiPanel: true, UserHoverCard: { template: '<span><slot /></span>' } } },
      });

      try {
        await nextTick();
        await nextTick();
        expect(activeIntervals.size).toBe(1);
        expect(observerInstances.length).toBeGreaterThanOrEqual(1);
        expect(tracker.leaked().map(item => `${item.target}:${item.type}`)).toEqual(
          expect.arrayContaining(['window:click', 'document:visibilitychange', 'window:coolapk-context-reply-comment']),
        );

        // 在活跃态触发右键回复事件，浮层正常打开
        window.dispatchEvent(new CustomEvent('coolapk-context-reply-comment', {
          detail: { feedId: 'ka-1', username: '酷友', commentId: 'k1' },
        }));
        await nextTick();
        expect(document.body.querySelector('.desktop-reply-composer')).not.toBeNull();

        // KeepAlive 失活：浮层关闭、组件自身三个全局监听解除、定时器清零、Observer 断开
        active.value = false;
        await nextTick();
        expect(document.body.querySelector('.desktop-reply-composer')).toBeNull();
        expect(tracker.leaked().filter(item => item.type !== 'resize')).toEqual([]);
        expect(activeIntervals.size).toBe(0);
        expect(observerInstances.every(o => o.disconnect.mock.calls.length > 0)).toBe(true);

        // 失活期间派发全局回复事件不再误响应
        window.dispatchEvent(new CustomEvent('coolapk-context-reply-comment', {
          detail: { feedId: 'ka-1', username: '酷友', commentId: 'k1' },
        }));
        await nextTick();
        expect(document.body.querySelector('.desktop-reply-composer')).toBeNull();

        // 重新激活：定时器与三个全局监听恢复
        active.value = true;
        await nextTick();
        await nextTick();
        expect(activeIntervals.size).toBe(1);
        expect(tracker.leaked().map(item => `${item.target}:${item.type}`)).toEqual(
          expect.arrayContaining(['window:click', 'document:visibilitychange', 'window:coolapk-context-reply-comment']),
        );

        // 最终卸载：彻底零泄漏（含 useShortcutHints 的 resize）
        wrapper.unmount();
        expect(tracker.leaked()).toEqual([]);
        expect(activeIntervals.size).toBe(0);
        expect(observerInstances.every(o => o.disconnect.mock.calls.length > 0)).toBe(true);
      } finally {
        if (wrapper.exists()) wrapper.unmount();
        tracker.restore();
        setIntSpy.mockRestore();
        clearIntSpy.mockRestore();
        globalThis.IntersectionObserver = origIO;
        vi.useRealTimers();
      }
    });
  });
});
