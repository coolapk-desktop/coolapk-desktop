import { computed, nextTick, ref, watch, type Ref } from 'vue';
import { CoolapkTauriAPI } from '../../../api/coolapk';
import { useAuthStore } from '../../../stores/auth';
import { useSettingsStore } from '../../../stores/settings';
import { EMOJI_MAP } from '../../../utils/coolapkEmoji';
import { useRecentEmojis } from '../../../utils/recentEmojis';
import { isSystemEmoji, type EmojiPicture } from '../../../utils/emojiPanel';
import { isCoarsePointer, isTouchMobilePlatform } from '../../../utils/platform';
import { clearCommentDraft, loadCommentDraft, saveCommentDraft } from '../../../utils/commentDrafts';
import { verifyWithCaptcha, extractCaptchaParamsFromResponse } from '../../../utils/neteaseCaptcha';
import { hasActiveShuzilmDeviceId, isRiskControlError, openShuzilmGuide } from '../../../utils/shuzilmDeviceGuide';
import { useAndroidBackButton } from '../../../utils/androidBackButton';
import { showToast } from '../../../utils/toast';
import { getErrorMessage } from '../../../utils/errors';
import {
  createEmojiImg,
  getEditorText,
  parseTextToEditorNodes,
  resolveUploadedUrl,
} from './commentDisplayHelpers';

const MAX_IMAGES = 9;
const DRAFT_SAVE_DELAY = 400;

export type CommentCreatedPayload = {
  /** 接口返回的新评论；服务端未回包时为 undefined。 */
  comment?: any;
  /** 有值时表示这是一条楼中楼回复，只更新计数，不插入主评论列表。 */
  replyId?: string;
};

type PendingDraft = { account: string; feedId: string | number; replyId?: string; text: string };

export interface UseCommentComposerOptions {
  feedId: () => string | number | undefined;
  conversationReplyId: () => string | undefined;
  officialDetail: () => boolean | undefined;
  asideLayout: () => boolean;
  hideCollapseButton: () => boolean;
  standaloneTarget: () => { rid?: string; username: string } | undefined;
  repliesClosed: Ref<boolean>;
  sectionRef: Ref<HTMLElement | null>;
  hasCommentCreatedListener: () => boolean;
  updateRepliedFloor: (feedId: string, replyId: string, returnedReply: any) => Promise<void>;
  onSendComment: (text: string) => void;
  onCommentCreated: (payload: CommentCreatedPayload) => void;
  onRetryComments: () => void;
  onCollapse: () => void;
  onCloseComposer: () => void;
}

export function useCommentComposer(options: UseCommentComposerOptions) {
  const authStore = useAuthStore();
  const settingsStore = useSettingsStore();
  const { addRecent } = useRecentEmojis();

  const inputMsg = ref('');
  const sending = ref(false);
  const inputRef = ref<HTMLDivElement | null>(null);
  const composerOpen = ref(Boolean(options.standaloneTarget()));
  const floatingReplyComposer = ref(false);
  const inlineComposerHeight = ref(0);
  const floatingComposer = computed(() => Boolean(options.officialDetail()) || !!options.standaloneTarget() || floatingReplyComposer.value);
  const composerBackdropPressed = ref(false);

  const replyTargetUser = ref(options.standaloneTarget()?.username || '');
  const replyTargetId = ref(options.standaloneTarget()?.rid || '');

  const images = ref<{ file?: File; preview: string; url?: string }[]>([]);
  const imageUploadTotal = ref(0);
  const uploadingImages = ref(false);
  const uploadedCount = ref(0);
  const imageInputRef = ref<HTMLInputElement | null>(null);
  const showEmojiPicker = ref(false);
  const emojiContainerRef = ref<HTMLElement | null>(null);
  const inlineEmojiPanelRef = ref<HTMLElement | null>(null);

  // 恢复草稿时程序写入的正文：只跳过这一次写回，不影响后续输入落盘。
  let draftJustRestored: string | null = null;
  let pendingDraft: PendingDraft | null = null;
  let draftSaveTimer: ReturnType<typeof setTimeout> | null = null;
  let draftDirty = false;
  let draftRestoreToken = 0;

  const systemBarDimOwner = Symbol('comment-composer');
  watch([composerOpen, options.officialDetail], ([open, official]) => {
    settingsStore.setAndroidSystemBarDimmed(systemBarDimOwner, Boolean(open && official));
  }, { flush: 'sync', immediate: !!options.standaloneTarget() });

  function syncMsgToEditor(text: string) {
    const el = inputRef.value;
    if (!el) return;
    el.innerHTML = '';
    const nodes = parseTextToEditorNodes(text);
    nodes.forEach((n) => el.appendChild(n));
  }

  function handleEditorInput() {
    const el = inputRef.value;
    if (!el) return;
    const text = getEditorText(el);
    // 用户直接在编辑器里打字时立即标记 dirty，抢在异步草稿返回前生效。
    if (text.trim()) draftDirty = true;
    inputMsg.value = text;
  }

  function currentDraftAccount(): string {
    return String(authStore.user?.uid || 'guest');
  }

  /** 丢弃仍在防抖窗口内的草稿写入（发表成功、目标切换后重新开始时使用）。 */
  function cancelPendingDraft() {
    if (draftSaveTimer) {
      clearTimeout(draftSaveTimer);
      draftSaveTimer = null;
    }
    pendingDraft = null;
  }

  /** 立即落盘仍在防抖窗口内的草稿：失焦、收起评论、切换动态与卸载时调用。 */
  function flushDraft() {
    if (draftSaveTimer) {
      clearTimeout(draftSaveTimer);
      draftSaveTimer = null;
    }
    const pending = pendingDraft;
    pendingDraft = null;
    if (!pending) return;
    void saveCommentDraft(pending.account, pending.feedId, pending.replyId, pending.text);
  }

  async function restoreDraft() {
    const feedId = options.feedId();
    if (!feedId) return;
    // 每次恢复都取一个新 token：目标切换或连续触发时，只让最后一次结果生效。
    const token = ++draftRestoreToken;
    const account = currentDraftAccount();
    const replyId = replyTargetId.value || options.conversationReplyId() || undefined;
    const draft = await loadCommentDraft(account, feedId, replyId);
    if (token !== draftRestoreToken) return;
    // 编辑器已有内容或本次编辑已产生输入时不覆盖，避免异步返回的草稿盖掉用户刚打的字。
    if (draftDirty || inputMsg.value.trim()) return;
    if (String(options.feedId()) !== String(feedId)) return;
    if ((replyTargetId.value || options.conversationReplyId() || undefined) !== replyId) return;
    if (draft && inputMsg.value !== draft) {
      // 恢复草稿自身的赋值不写回磁盘，其余任何输入仍照常防抖落盘。
      draftJustRestored = draft;
      inputMsg.value = draft;
      syncMsgToEditor(draft);
    }
  }

  watch([options.feedId, replyTargetId, () => authStore.user?.uid], () => {
    // 先把旧目标尚未落盘的草稿写掉，再按新目标恢复。
    flushDraft();
    draftDirty = false;
    void restoreDraft();
  });

  watch(inputMsg, (val) => {
    if (draftJustRestored !== null) {
      const restored = draftJustRestored;
      draftJustRestored = null;
      if (val === restored) return;
    }
    const feedId = options.feedId();
    if (!feedId) return;
    draftDirty = val.trim().length > 0;
    pendingDraft = {
      account: currentDraftAccount(),
      feedId,
      replyId: replyTargetId.value || options.conversationReplyId() || undefined,
      text: val,
    };
    if (draftSaveTimer) clearTimeout(draftSaveTimer);
    draftSaveTimer = setTimeout(() => {
      draftSaveTimer = null;
      flushDraft();
    }, DRAFT_SAVE_DELAY);
  });

  async function openComposer() {
    if (options.repliesClosed.value) { showToast('动态已关闭回复'); return; }
    if (!authStore.isLoggedIn) { authStore.openLoginModal(); return; }
    composerOpen.value = true;
    await nextTick();
    syncMsgToEditor(inputMsg.value);
    inputRef.value?.focus({ preventScroll: true });
  }

  watch(composerOpen, async (visible) => {
    if (visible) {
      await nextTick();
      syncMsgToEditor(inputMsg.value);
    }
  });

  function clearReplyTarget() {
    // 收起输入框/取消回复目标时，把仍在防抖窗口内的草稿立即落盘。
    flushDraft();
    if (floatingReplyComposer.value) {
      floatingReplyComposer.value = false;
      composerOpen.value = false;
    }
    replyTargetUser.value = '';
    replyTargetId.value = '';
  }

  function closeComposer() {
    composerBackdropPressed.value = false;
    if (options.standaloneTarget()) {
      if (!sending.value) options.onCloseComposer();
      return;
    }
    composerOpen.value = false;
    clearReplyTarget();
  }

  watch(options.repliesClosed, (closed) => {
    if (closed && composerOpen.value) closeComposer();
  });

  useAndroidBackButton(() => !!options.standaloneTarget() && composerOpen.value, closeComposer);

  function setReplyTarget(username?: string, replyId?: string | number) {
    if (options.repliesClosed.value) { showToast('动态已关闭回复'); return; }
    if (!username) return;
    // 桌面回复使用浮层输入，避免浏览器把顶部编辑框滚入视口。
    if (!options.officialDetail() && !floatingReplyComposer.value) {
      inlineComposerHeight.value = options.sectionRef.value?.querySelector<HTMLElement>('.inline-composer-layer')?.getBoundingClientRect().height || 0;
      floatingReplyComposer.value = true;
    }
    composerOpen.value = true;
    replyTargetUser.value = username;
    replyTargetId.value = replyId ? String(replyId) : '';
    nextTick(() => {
      inputRef.value?.focus({ preventScroll: true });
    });
  }

  function handleComposerBackdropClick() {
    // 软键盘切换会移动浮层，只有从遮罩开始的点击才能关闭编辑框。
    if (!composerBackdropPressed.value) return;
    closeComposer();
  }

  let emojiInsertionRange: Range | null = null;
  function toggleEmojiPicker() {
    const selection = window.getSelection();
    // 收起键盘前保存光标，连续选表情仍插入原编辑位置。
    emojiInsertionRange = selection?.rangeCount && inputRef.value?.contains(selection.anchorNode)
      ? selection.getRangeAt(0).cloneRange()
      : null;
    showEmojiPicker.value = !showEmojiPicker.value;
    // 移动端用表情面板替代软键盘，插入表情时不主动唤起键盘。
    if (showEmojiPicker.value && (isTouchMobilePlatform() || isCoarsePointer())) inputRef.value?.blur();
    if (showEmojiPicker.value && options.asideLayout() && !floatingComposer.value) {
      void nextTick(() => inlineEmojiPanelRef.value?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }));
    }
  }

  function handleEditorPointerDown() {
    // 移动端浮层收起表情时会移动输入框，等输入框获得焦点再改变布局。
    if (floatingComposer.value && (isTouchMobilePlatform() || isCoarsePointer())) return;
    showEmojiPicker.value = false;
  }

  function handleEditorFocus() {
    // 软键盘出现前收起表情；桌面端插入表情后的程序聚焦保留面板。
    if (isTouchMobilePlatform() || isCoarsePointer()) showEmojiPicker.value = false;
  }

  function insertEmoji(name: string) {
    addRecent(name);
    const filename = EMOJI_MAP[name];
    const el = inputRef.value;
    const emojiCode = isSystemEmoji(name) ? name : `[${name}]`;
    if (!el) {
      inputMsg.value += emojiCode;
      return;
    }

    const mobileInput = isTouchMobilePlatform() || isCoarsePointer();
    if (!mobileInput) el.focus({ preventScroll: true });
    const sel = window.getSelection();
    const range = emojiInsertionRange && el.contains(emojiInsertionRange.startContainer)
      ? emojiInsertionRange
      : sel?.rangeCount && el.contains(sel.anchorNode) ? sel.getRangeAt(0) : null;
    const img = isSystemEmoji(name) ? document.createTextNode(name) : createEmojiImg(name, filename);

    if (range) {
      range.deleteContents();
      range.insertNode(img);

      const newRange = document.createRange();
      newRange.setStartAfter(img);
      newRange.setEndAfter(img);
      // 移动端只更新保存的光标，修改 Selection 会再次聚焦编辑器并弹出键盘。
      if (!mobileInput && sel) { sel.removeAllRanges(); sel.addRange(newRange); }
      emojiInsertionRange = newRange.cloneRange();
    } else {
      el.appendChild(img);
    }

    inputMsg.value = getEditorText(el);
  }

  function triggerImageSelect() {
    showEmojiPicker.value = false;
    if (images.value.length >= MAX_IMAGES) {
      showToast(`最多只能添加 ${MAX_IMAGES} 张配图`, 'warning');
      return;
    }
    imageInputRef.value?.click();
  }

  function selectFavoritePicture(picture: EmojiPicture) {
    if (sending.value) return;
    if (images.value.some(image => image.url === picture.url)) { showToast('已经添加了', 'info'); return; }
    if (images.value.length >= MAX_IMAGES) { showToast(`最多只能添加 ${MAX_IMAGES} 张配图`, 'warning'); return; }
    images.value.push({ url: picture.url, preview: picture.url });
  }

  function appendImageFiles(files: File[]) {
    if (!files.length) return;
    const remain = MAX_IMAGES - images.value.length;
    if (remain <= 0) {
      showToast(`最多只能添加 ${MAX_IMAGES} 张配图`, 'warning');
      return;
    }
    if (files.length > remain) {
      showToast(`最多只能添加 ${MAX_IMAGES} 张配图，已截取前 ${remain} 张`, 'warning');
    }
    files.slice(0, remain).forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        images.value.push({ file, preview: String(reader.result) });
      };
      reader.readAsDataURL(file);
    });
  }

  function handleImageSelected(e: Event) {
    const target = e.target as HTMLInputElement;
    const files = target.files ? Array.from(target.files) : [];
    target.value = '';
    if (files.length === 0) return;
    appendImageFiles(files);
  }

  function handlePaste(e: ClipboardEvent) {
    const clipboardData = e.clipboardData;
    if (!clipboardData) return;

    const imageFiles: File[] = [];
    if (clipboardData.items) {
      for (let i = 0; i < clipboardData.items.length; i++) {
        const item = clipboardData.items[i];
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) imageFiles.push(file);
        }
      }
    }

    if (imageFiles.length > 0) {
      e.preventDefault();
      appendImageFiles(imageFiles);
      return;
    }

    const text = clipboardData.getData('text/plain');
    if (text) {
      e.preventDefault();
      const el = inputRef.value;
      if (!el) return;
      const nodes = parseTextToEditorNodes(text);
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        const frag = document.createDocumentFragment();
        let lastNode: Node | null = null;
        nodes.forEach((n) => {
          lastNode = n;
          frag.appendChild(n);
        });
        range.insertNode(frag);
        if (lastNode) {
          const newRange = document.createRange();
          newRange.setStartAfter(lastNode);
          newRange.setEndAfter(lastNode);
          sel.removeAllRanges();
          sel.addRange(newRange);
        }
      } else {
        nodes.forEach((n) => el.appendChild(n));
      }
      inputMsg.value = getEditorText(el);
    }
  }

  function removeImage(index: number) {
    if (sending.value) return;
    images.value.splice(index, 1);
  }

  function handleCollapse() {
    flushDraft();
    options.onCollapse();
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void handleSend();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (options.standaloneTarget()) {
        closeComposer();
      } else if (replyTargetUser.value) {
        clearReplyTarget();
      } else if (!options.hideCollapseButton()) {
        handleCollapse();
      }
    }
  }

  function buildFinalMessage(text: string): string {
    const base = text.trim();
    if (
      settingsStore.settings.publishDeviceSignature &&
      settingsStore.settings.deviceSignature &&
      base.length > 0
    ) {
      return `${base}\n来自 ${settingsStore.settings.deviceSignature.trim()}`;
    }
    return base;
  }

  async function handleSend() {
    if (options.repliesClosed.value) return;
    const rawMsg = inputMsg.value.trim();
    if (!rawMsg && images.value.length === 0) return;
    if (sending.value) return;

    if (!authStore.isLoggedIn) {
      authStore.openLoginModal();
      return;
    }

    const currentFeedId = options.feedId();
    const draftAccount = currentDraftAccount();
    if (!currentFeedId) {
      options.onSendComment(rawMsg);
      inputMsg.value = '';
      images.value = [];
      clearReplyTarget();
      return;
    }

    const proceedSubmit = async () => {
      if (sending.value) return;
      sending.value = true;
      imageUploadTotal.value = images.value.filter(image => !image.url && image.file).length;
      uploadingImages.value = imageUploadTotal.value > 0;
      uploadedCount.value = 0;

      try {
        // 在查询设备 ID 前占用提交状态，连续点击只允许进入一次发送流程。
        if (!settingsStore.settings.deviceFingerprint.deviceId?.trim() && !(await hasActiveShuzilmDeviceId())) {
          openShuzilmGuide({ reason: 'missing_id', onConfirmContinue: () => { void proceedSubmit(); } });
          return;
        }
        let pic = '';
        if (images.value.length > 0) {
          const urls: string[] = [];
          for (const img of images.value) {
            if (img.url) { urls.push(img.url); continue; }
            if (!img.file) throw new Error('评论图片尚未准备好');
            const bytes = new Uint8Array(await img.file.arrayBuffer());
            const contentType = img.file.type || 'image/jpeg';
            const res = await CoolapkTauriAPI.uploadImage(bytes, img.file.name, contentType, 'feed');
            img.url = resolveUploadedUrl(res?.data);
            urls.push(img.url);
            uploadedCount.value += 1;
          }
          pic = urls.join(',');
        }

        // 官方 ReplyActivity 为纯图片回复补上 [图片]，服务端不接受空正文。
        const finalMessage = buildFinalMessage(rawMsg || (pic ? '[图片]' : ''));
        const targetRid = replyTargetId.value || options.conversationReplyId() || undefined;
        const executeReply = async (postToken?: string) => {
          if (options.standaloneTarget() && (!authStore.isLoggedIn || currentDraftAccount() !== draftAccount)) {
            throw new Error('登录账号已切换，请重新打开回复');
          }
          if (postToken) {
            return await CoolapkTauriAPI.replyFeed(
              String(currentFeedId),
              finalMessage,
              targetRid,
              pic || undefined,
              postToken,
            );
          }
          return await CoolapkTauriAPI.replyFeed(
            String(currentFeedId),
            finalMessage,
            targetRid,
            pic || undefined,
          );
        };

        let res: any;
        try {
          res = await executeReply();
        } catch (err: any) {
          const captchaParams = extractCaptchaParamsFromResponse(err);
          if (captchaParams?.captchaId) {
            showToast('正在调起安全滑块验证...', 'info');
            const token = await verifyWithCaptcha(captchaParams.captchaId);
            res = await executeReply(token);
          } else if (isRiskControlError(err)) {
            showToast('酷安服务端风控拦截（需官方设备认证），发表失败', 'error');
            openShuzilmGuide({
              reason: 'risk_controlled',
              message: '请求被酷安服务端拦截。请到设备信息设置粘贴手机官方酷安复制的设备日志，保存后重试。',
              onConfirmContinue: () => {
                void proceedSubmit();
              },
            });
            return;
          } else {
            throw err;
          }
        }

        if (res && res.code !== 200) {
          const captchaParams = extractCaptchaParamsFromResponse(res);
          if (captchaParams?.captchaId) {
            showToast('正在调起安全滑块验证...', 'info');
            const token = await verifyWithCaptcha(captchaParams.captchaId);
            res = await executeReply(token);
          } else if (isRiskControlError(res)) {
            showToast('酷安服务端风控拦截（需官方设备认证），发表失败', 'error');
            openShuzilmGuide({
              reason: 'risk_controlled',
              message: '请求被酷安服务端拦截。请到设备信息设置粘贴手机官方酷安复制的设备日志，保存后重试。',
              onConfirmContinue: () => {
                void proceedSubmit();
              },
            });
            return;
          }
        }

        if (res && res.code === 200) {
          // 发表成功后草稿已作废：先丢弃待写入的防抖任务，避免旧正文被写回。
          cancelPendingDraft();
          await clearCommentDraft(options.standaloneTarget() ? draftAccount : currentDraftAccount(), currentFeedId, targetRid);
          inputMsg.value = '';
          if (inputRef.value) {
            inputRef.value.innerHTML = '';
          }
          images.value = [];
          if (!options.standaloneTarget()) clearReplyTarget();
          if (options.officialDetail()) composerOpen.value = false;
          showEmojiPicker.value = false;
          showToast('评论发表成功');
          options.onSendComment(rawMsg);
          if (options.standaloneTarget()) return;
          // 楼中楼回复只补齐当前楼层，保留主评论分页和已展开的楼层；
          // 主评论把接口返回的新评论交给宿主就地插入，不再 emit retry-comments 整页重拉。
          const createdComment = res.data && typeof res.data === 'object'
            ? (Array.isArray(res.data) ? res.data[0] : res.data)
            : undefined;
          if (targetRid) {
            await options.updateRepliedFloor(String(currentFeedId), targetRid, res.data);
            options.onCommentCreated({ comment: createdComment, replyId: String(targetRid) });
          } else {
            options.onCommentCreated({ comment: createdComment });
            // 兼容只监听 retry-comments 的老宿主（详情页/话题/商品等），否则新评论要手动刷新才出现。
            if (!options.hasCommentCreatedListener()) options.onRetryComments();
          }
        } else {
          showToast(res?.message || '评论发表失败', 'error');
        }
      } catch (err: any) {
        showToast(getErrorMessage(err, '发表评论异常'), 'error');
      } finally {
        uploadingImages.value = false;
        sending.value = false;
      }
    };

    await proceedSubmit();
  }

  function handleClickOutside(event: MouseEvent) {
    if (
      showEmojiPicker.value
      && emojiContainerRef.value
      && !emojiContainerRef.value.contains(event.target as Node)
      && !inlineEmojiPanelRef.value?.contains(event.target as Node)
    ) {
      showEmojiPicker.value = false;
    }
  }

  function handleContextReplyComment(event: Event) {
    const detail = (event as CustomEvent<{ feedId?: string | number; username?: string; commentId?: string | number }>).detail;
    if (String(detail?.feedId || '') !== String(options.feedId() || '')) return;
    setReplyTarget(detail?.username || '酷友', detail?.commentId);
  }

  function mount() {
    if (inputRef.value) {
      Object.defineProperty(inputRef.value, 'value', {
        get() {
          return inputMsg.value;
        },
        set(val: string) {
          inputMsg.value = String(val ?? '');
          syncMsgToEditor(String(val ?? ''));
        },
        configurable: true,
      });
    }
    void restoreDraft();
    if (options.standaloneTarget()) inputRef.value?.focus({ preventScroll: true });
  }

  function unmount() {
    settingsStore.setAndroidSystemBarDimmed(systemBarDimOwner, false);
    // 卸载前补一次落盘，避免最后 400ms 的输入随组件销毁丢失。
    flushDraft();
  }

  return {
    inputMsg,
    sending,
    inputRef,
    composerOpen,
    floatingReplyComposer,
    inlineComposerHeight,
    floatingComposer,
    composerBackdropPressed,
    replyTargetUser,
    replyTargetId,
    images,
    imageUploadTotal,
    uploadingImages,
    uploadedCount,
    imageInputRef,
    showEmojiPicker,
    emojiContainerRef,
    inlineEmojiPanelRef,
    openComposer,
    setReplyTarget,
    handleComposerBackdropClick,
    closeComposer,
    clearReplyTarget,
    handleEditorInput,
    flushDraft,
    toggleEmojiPicker,
    handleEditorPointerDown,
    handleEditorFocus,
    insertEmoji,
    triggerImageSelect,
    selectFavoritePicture,
    handleImageSelected,
    handlePaste,
    removeImage,
    handleCollapse,
    handleKeydown,
    handleSend,
    handleClickOutside,
    handleContextReplyComment,
    mount,
    unmount,
  };
}
