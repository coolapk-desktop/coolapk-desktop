import { nextTick, ref, watch, type ComputedRef, type Ref } from 'vue';
import type { RouteLocationNormalizedLoaded, Router } from 'vue-router';
import { createEditorTextNodes } from '../../utils/editorTextNodes';
import { EMOJI_BASE, EMOJI_MAP, getEmojiUrl } from '../../utils/coolapkEmoji';
import { useRecentEmojis } from '../../utils/recentEmojis';
import { isSystemEmoji, type EmojiPicture } from '../../utils/emojiPanel';
import { loadMessageDraft, saveMessageDraft } from '../../utils/messageDrafts';
import { isTouchMobilePlatform } from '../../utils/platform';
import { showToast } from '../../utils/toast';
import { getConversationKeyForSession, getSessionPartnerUid } from './messageFormatters';

export interface PendingImageItem {
  id: string;
  file?: File;
  url?: string;
  previewUrl: string;
}

export interface UseMessagesEditorAndDraftOptions {
  route: RouteLocationNormalizedLoaded;
  router: Router;
  currentUserUid: ComputedRef<string | number>;
  currentSession: Ref<any>;
  editorRef: Ref<HTMLDivElement | null>;
  sending: Ref<boolean>;
  sendingImage: Ref<boolean>;
  isInputFullscreen: Ref<boolean>;
  messageEnterBehavior: () => string;
  sendMessage: () => Promise<void>;
  sendImageFile: (file?: File, existingUrl?: string, pendingItem?: PendingImageItem) => Promise<boolean>;
}

const DRAFT_SAVE_DEBOUNCE_MS = 400;

export function createEmojiImg(name: string, _filename?: string): HTMLImageElement {
  const img = document.createElement('img');
  img.className = 'coolapk-emoji';
  img.src = getEmojiUrl(name) || `${EMOJI_BASE}coolapk_emotion_1_hahaha.png`;
  img.alt = `[${name}]`;
  img.title = name;
  img.setAttribute('data-emoji', `[${name}]`);
  img.setAttribute('contenteditable', 'false');
  return img;
}

export function parseTextToEditorNodes(text: string): Node[] {
  return createEditorTextNodes(text);
}

export function getEditorText(el: HTMLElement | null): string {
  if (!el) return '';
  let result = '';
  const traverse = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      result += node.textContent || '';
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const element = node as HTMLElement;
      if (element.tagName === 'IMG' && element.getAttribute('data-emoji')) {
        result += element.getAttribute('data-emoji');
      } else if (element.tagName === 'BR') {
        result += '\n';
      } else {
        node.childNodes.forEach(traverse);
        if (element.tagName === 'DIV' || element.tagName === 'P') {
          if (node.nextSibling) result += '\n';
        }
      }
    }
  };
  el.childNodes.forEach(traverse);
  return result;
}

export function useMessagesEditorAndDraft(options: UseMessagesEditorAndDraftOptions) {
  const inputText = ref('');
  const draftSaved = ref(false);
  const draftSaving = ref(false);
  const showEmojiPicker = ref(false);
  const emojiContainerRef = ref<HTMLElement | null>(null);
  const fileInputRef = ref<HTMLInputElement | null>(null);
  const { editorRef } = options;
  const pendingImages = ref<PendingImageItem[]>([]);
  const { addRecent } = useRecentEmojis();

  const getRouteTargetUid = () => String(options.route.query.uid || options.route.query.targetUid || '').trim();
  const getConversationKey = (session: any = options.currentSession.value) =>
    getConversationKeyForSession(session, options.currentUserUid.value);

  function syncTextToEditor(text: string) {
    const el = editorRef.value;
    if (!el) return;
    el.innerHTML = '';
    const nodes = parseTextToEditorNodes(text);
    nodes.forEach((n) => el.appendChild(n));
  }

  function appendPendingImages(files: File[]) {
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue;
      const previewUrl = URL.createObjectURL(file);
      pendingImages.value.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        file,
        previewUrl,
      });
    }
  }

  function removePendingImage(index: number, force = false) {
    if (!force && (options.sending.value || options.sendingImage.value)) return;
    const removed = pendingImages.value.splice(index, 1);
    if (removed.length > 0 && removed[0].previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(removed[0].previewUrl);
    }
  }

  function clearPendingImages() {
    for (const item of pendingImages.value) {
      if (item.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(item.previewUrl);
      }
    }
    pendingImages.value = [];
  }

  async function convertSrcToFile(src: string): Promise<File | null> {
    try {
      if (src.startsWith('data:')) {
        const parts = src.split(',');
        const mimeMatch = parts[0].match(/:(.*?);/);
        const mime = mimeMatch ? mimeMatch[1] : 'image/png';
        const bstr = atob(parts[1]);
        let n = bstr.length;
        const u8arr = new Uint8Array(n);
        while (n--) {
          u8arr[n] = bstr.charCodeAt(n);
        }
        const ext = mime.split('/')[1] || 'png';
        return new File([u8arr], `pasted_${Date.now()}.${ext}`, { type: mime });
      }
      const res = await fetch(src);
      const blob = await res.blob();
      const mime = blob.type || 'image/png';
      const ext = mime.split('/')[1] || 'png';
      return new File([blob], `pasted_${Date.now()}.${ext}`, { type: mime });
    } catch (e) {
      console.error('Failed to convert image src to file', e);
      return null;
    }
  }

  async function extractStrayImagesFromEditor() {
    const el = editorRef.value;
    if (!el) return;
    const strayImgs = el.querySelectorAll<HTMLImageElement>('img:not([data-emoji])');
    if (strayImgs.length === 0) return;

    const files: File[] = [];
    for (const img of Array.from(strayImgs)) {
      const src = img.src;
      img.remove();
      if (src) {
        const f = await convertSrcToFile(src);
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      appendPendingImages(files);
    }
    inputText.value = getEditorText(el);
  }

  function handleEditorInput() {
    const el = editorRef.value;
    if (!el) return;
    void extractStrayImagesFromEditor();
    inputText.value = getEditorText(el);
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

    if (imageFiles.length === 0 && clipboardData.files && clipboardData.files.length > 0) {
      for (let i = 0; i < clipboardData.files.length; i++) {
        const file = clipboardData.files[i];
        if (file.type.startsWith('image/')) {
          imageFiles.push(file);
        }
      }
    }

    if (imageFiles.length > 0) {
      e.preventDefault();
      appendPendingImages(imageFiles);
      return;
    }

    const text = clipboardData.getData('text/plain');
    if (text) {
      e.preventDefault();
      const el = editorRef.value;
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
      inputText.value = getEditorText(el);
    }
  }

  function handleDrop(e: DragEvent) {
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      const imgFiles: File[] = [];
      for (let i = 0; i < e.dataTransfer.files.length; i++) {
        const file = e.dataTransfer.files[i];
        if (file.type.startsWith('image/')) {
          imgFiles.push(file);
        }
      }
      if (imgFiles.length > 0) {
        e.preventDefault();
        appendPendingImages(imgFiles);
      }
    }
  }

  function handleGlobalKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      if (showEmojiPicker.value) {
        showEmojiPicker.value = false;
        return;
      }
      if (options.isInputFullscreen.value) {
        options.isInputFullscreen.value = false;
      }
    }
  }

  function handleClickOutside(event: MouseEvent) {
    if (showEmojiPicker.value && emojiContainerRef.value && !emojiContainerRef.value.contains(event.target as Node)) {
      showEmojiPicker.value = false;
    }
  }

  async function saveCurrentDraft() {
    const key = getConversationKey();
    if (!key) { draftSaving.value = false; return; }
    await saveMessageDraft(String(options.currentUserUid.value || ''), key, inputText.value);
    // 只有真正落盘后才提示“已自动保存”；输入期间显示“保存中”。
    draftSaved.value = Boolean(inputText.value.trim());
    draftSaving.value = false;
  }

  // 逐字输入时不必每次都写草稿：节流后再落盘，切换会话或离开页面时强制 flush。
  let draftSaveTimer: ReturnType<typeof setTimeout> | null = null;
  let draftSavePending = false;
  let suppressDraftWatchCount = 0;
  let suppressedDraftText: string | null = null;

  function setInputTextWithoutDraftWrite(nextText: string) {
    if (inputText.value === nextText) return;
    suppressDraftWatchCount += 1;
    suppressedDraftText = nextText;
    inputText.value = nextText;
    void nextTick(() => {
      suppressDraftWatchCount = Math.max(0, suppressDraftWatchCount - 1);
      if (suppressDraftWatchCount === 0) suppressedDraftText = null;
    });
  }

  function scheduleSaveCurrentDraft() {
    draftSavePending = true;
    if (draftSaveTimer !== null) return;
    draftSaveTimer = setTimeout(() => {
      draftSaveTimer = null;
      void flushPendingDraftSave();
    }, DRAFT_SAVE_DEBOUNCE_MS);
  }

  async function flushPendingDraftSave() {
    if (draftSaveTimer !== null) {
      clearTimeout(draftSaveTimer);
      draftSaveTimer = null;
    }
    if (!draftSavePending) return;
    // 先清标记再保存，避免保存过程中触发新的输入重复排队。
    draftSavePending = false;
    await saveCurrentDraft();
  }

  /** 预填文本只在地址栏出现一次：消费后立即清理，防止切换会话或清空后反复注入。 */
  function consumeRouteInitialText() {
    if (!String(options.route.query.initialText || options.route.query.text || '')) return;
    const cleanQuery = { ...options.route.query };
    delete cleanQuery.initialText;
    delete cleanQuery.text;
    delete cleanQuery.open;
    void options.router.replace({ path: '/messages', query: cleanQuery });
  }

  async function restoreDraft(session: any) {
    const key = getConversationKey(session);
    const savedDraft = key ? await loadMessageDraft(String(options.currentUserUid.value || ''), key) : '';

    // 检查是否从外部（如一键反馈）带入一次性预填内容
    const routeTargetUid = getRouteTargetUid();
    const sessionPartnerUid = String(getSessionPartnerUid(session, options.currentUserUid.value) || '');
    const initialText = String(options.route.query.initialText || options.route.query.text || '').trim();

    if (initialText && routeTargetUid && sessionPartnerUid === routeTargetUid && !savedDraft) {
      // 仅在当前会话是路由目标会话且没有历史草稿时，填入预设模版
      inputText.value = initialText;
      consumeRouteInitialText();
    } else {
      // 读取当前会话专属草稿，没有则为空（不触发冗余回写与“草稿保存中”闪烁）
      setInputTextWithoutDraftWrite(savedDraft || '');
    }

    draftSaved.value = Boolean(inputText.value.trim());
    draftSaving.value = false;
    syncTextToEditor(inputText.value);

    // 手机恢复草稿或分享链接时不抢焦点，避免 WebView 为显示光标上移整个页面并挤掉顶部安全区。
    if (inputText.value && !isTouchMobilePlatform()) {
      void nextTick(() => {
        if (editorRef.value) {
          editorRef.value.focus({ preventScroll: true });
          const sel = window.getSelection();
          if (sel) {
            const range = document.createRange();
            range.selectNodeContents(editorRef.value);
            range.collapse(false);
            sel.removeAllRanges();
            sel.addRange(range);
          }
        }
      });
    }
  }

  /**
   * 地址栏预填文本（如一键反馈分享链接）在同一实例内变化时也要生效：
   * 目标会话已打开且用户没有正在编辑的内容时才注入，绝不覆盖用户草稿。
   */
  watch(
    () => String(options.route.query.initialText || options.route.query.text || ''),
    () => {
      const initialText = String(options.route.query.initialText || options.route.query.text || '').trim();
      if (!initialText) return;
      const targetUid = getRouteTargetUid();
      const partnerUid = String(getSessionPartnerUid(options.currentSession.value, options.currentUserUid.value) || '').trim();
      // 目标会话还没打开时交给 openTargetConversation / restoreDraft 流程消费预填文本。
      if (!targetUid || !partnerUid || partnerUid !== targetUid) return;
      if (inputText.value.trim()) return;
      inputText.value = initialText;
      draftSaved.value = true;
      syncTextToEditor(initialText);
      consumeRouteInitialText();
    },
  );

  watch(inputText, (nextValue) => {
    if (suppressDraftWatchCount > 0 && nextValue === suppressedDraftText) return;
    // 输入首字符只进入“保存中”状态，防抖落盘成功后才显示“已自动保存”。
    draftSaved.value = false;
    draftSaving.value = true;
    scheduleSaveCurrentDraft();
  });

  const handleKeydown = (e: KeyboardEvent) => {
    if (e.key === 'Backspace' && !inputText.value && pendingImages.value.length > 0) {
      removePendingImage(pendingImages.value.length - 1);
      return;
    }

    if (e.key !== 'Enter') return;
    // 根据设置决定 Enter 是发送还是换行；换行模式使用 Ctrl/Command+Enter 发送。
    const shouldSend = options.messageEnterBehavior() === 'send'
      ? !e.shiftKey
      : e.ctrlKey || e.metaKey;
    if (shouldSend) {
      e.preventDefault();
      if ((inputText.value.trim() || pendingImages.value.length > 0) && !options.sending.value && !options.sendingImage.value) {
        void options.sendMessage();
      }
    }
  };

  const toggleEmojiPicker = () => {
    showEmojiPicker.value = !showEmojiPicker.value;
  };

  const insertEmoji = (emojiName: string) => {
    addRecent(emojiName);
    const filename = EMOJI_MAP[emojiName];
    const el = editorRef.value;
    const emojiCode = isSystemEmoji(emojiName) ? emojiName : `[${emojiName}]`;
    if (!el) {
      inputText.value += emojiCode;
      showEmojiPicker.value = false;
      return;
    }

    el.focus();
    const sel = window.getSelection();
    const img = isSystemEmoji(emojiName) ? document.createTextNode(emojiName) : createEmojiImg(emojiName, filename);

    if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      range.insertNode(img);

      const newRange = document.createRange();
      newRange.setStartAfter(img);
      newRange.setEndAfter(img);
      sel.removeAllRanges();
      sel.addRange(newRange);
    } else {
      el.appendChild(img);
    }

    inputText.value = getEditorText(el);
    showEmojiPicker.value = false;
  };

  const triggerImageSelect = () => {
    showEmojiPicker.value = false;
    if (fileInputRef.value) {
      fileInputRef.value.click();
    }
  };

  const selectFavoritePicture = (picture: EmojiPicture) => {
    if (options.sending.value || options.sendingImage.value) return;
    if (pendingImages.value.some(image => image.url === picture.url)) { showToast('已经添加了', 'info'); return; }
    pendingImages.value.push({ id: `favorite_${picture.id}`, url: picture.url, previewUrl: picture.url });
  };

  const handleImageSelected = async (e: Event) => {
    const target = e.target as HTMLInputElement;
    const file = target.files && target.files[0];
    if (!file) return;

    try {
      await options.sendImageFile(file);
    } finally {
      if (target) target.value = '';
    }
  };

  return {
    inputText,
    draftSaved,
    draftSaving,
    showEmojiPicker,
    emojiContainerRef,
    fileInputRef,
    editorRef,
    pendingImages,
    syncTextToEditor,
    appendPendingImages,
    removePendingImage,
    clearPendingImages,
    extractStrayImagesFromEditor,
    handleEditorInput,
    handlePaste,
    handleDrop,
    handleGlobalKeydown,
    handleClickOutside,
    flushPendingDraftSave,
    restoreDraft,
    handleKeydown,
    toggleEmojiPicker,
    insertEmoji,
    triggerImageSelect,
    selectFavoritePicture,
    handleImageSelected,
  };
}
