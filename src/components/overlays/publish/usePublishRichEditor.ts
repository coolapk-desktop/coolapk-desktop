import { computed, nextTick, ref, watch, type ComputedRef, type Ref } from 'vue';
import { getEmojiUrl, renderCoolapkEmoji } from '../../../utils/coolapkEmoji';
import { useRecentEmojis } from '../../../utils/recentEmojis';
import { isSystemEmoji, type EmojiPicture } from '../../../utils/emojiPanel';
import { showToast } from '../../../utils/toast';
import { shuzilmGuideState } from '../../../utils/shuzilmDeviceGuide';
import type { PublishMode } from '../../../types/publish';
import type { PublishImage } from '../../../utils/publishMedia';
import type { PublishVideo } from '../../../utils/publishVideo';
import type { PublishTopic } from '../../../utils/publishTopics';
import type { MentionUser } from '../PublishMentionPicker.vue';

export const MAX_PUBLISH_IMAGES = 9;
// 每条候选 52px（含条目内外边距），可见条数完全由可用高度决定。
const TOPIC_SUGGEST_ITEM_HEIGHT = 52;

export function escapeEditorText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// 编辑区显示表情图片，实际草稿和发布内容仍保留酷安使用的 [表情名] 文本。
export function editorText(node: Node | null): string {
  if (!node) return '';
  if (node.nodeType === Node.TEXT_NODE) return node.textContent || '';
  if (node instanceof HTMLImageElement) return node.alt || '';
  return Array.from(node.childNodes).map(editorText).join('');
}

export function isTopicChip(node: Node | null): boolean {
  return node instanceof HTMLElement && node.classList.contains('publish-topic');
}

export function editorTopics(value: string) {
  return Array.from(value.matchAll(/#[^#\r\n]+#/g))
    .filter((match) => match[0].slice(1, -1).trim())
    .map((match) => ({ text: match[0], index: match.index! }));
}

export function emojiCount(value: string): number {
  return Array.from(value.matchAll(/\[([^\]\r\n]{1,20})\]/g)).filter((match) => !!getEmojiUrl(match[1])).length;
}

export interface UsePublishRichEditorOptions {
  isPublishOpen: () => boolean;
  publishMode: Ref<PublishMode>;
  message: Ref<string>;
  images: Ref<PublishImage[]>;
  videoAttachment: Ref<PublishVideo | undefined>;
  selectedFavoriteUrls: ComputedRef<string[]>;
  previewMode: Ref<boolean>;
  showMore: Ref<boolean>;
  submitting: Ref<boolean>;
  processingMedia: Ref<boolean>;
  errorMessage: Ref<string>;
  messageInput: Ref<HTMLDivElement | null>;
  articleComposer: Ref<{
    insertPreparedPicture?: (image: PublishImage) => void;
    insertTextAtCaret?: (text: string) => void;
  } | null>;
}

export function usePublishRichEditor(options: UsePublishRichEditorOptions) {
  const showEmojiPanel = ref(false);
  const { addRecent } = useRecentEmojis();
  const showTopicPanel = ref(false);
  // 正文里输入「#」后就地展开联想候选，与独立的话题搜索页分开维护。
  const showTopicSuggest = ref(false);
  const topicSuggestAnchor = ref<HTMLElement | null>(null);
  const topicSuggestRef = ref<{ move: (delta: number) => void; selectActive: () => boolean } | null>(null);
  const topicSuggestMaxHeight = ref(300);
  const topicSuggestLimit = computed(() => Math.max(3, Math.min(8, Math.floor(topicSuggestMaxHeight.value / TOPIC_SUGGEST_ITEM_HEIGHT))));
  const showMentionPanel = ref(false);
  const mentionQuery = ref('');
  const mentionTriggerStart = ref<number | null>(null);
  const mentionInsertOffset = ref(0);
  const topicQuery = ref('');
  const topicRefresh = ref(0);
  // 话题搜索页接管焦点后，仍使用切换前的完整替换范围。
  const topicTriggerRange = ref<{ start: number; end: number } | null>(null);
  const topicInsertOffset = ref(0);

  function editorOffset(): number {
    const editor = options.messageInput.value;
    const selection = window.getSelection();
    if (!editor || !selection?.rangeCount || !editor.contains(selection.anchorNode)) return options.message.value.length;
    const range = selection.getRangeAt(0).cloneRange();
    range.selectNodeContents(editor);
    range.setEnd(selection.anchorNode!, selection.anchorOffset);
    return editorText(range.cloneContents()).length;
  }

  function setEditorOffset(offset: number) {
    const editor = options.messageInput.value;
    if (!editor) return;
    const selection = window.getSelection();
    const range = document.createRange();
    let remaining = offset;
    let found = false;
    // 话题块和表情图片都是原子节点，光标只能落在它们前后。
    const walk = (parent: Node): boolean => {
      for (const node of Array.from(parent.childNodes)) {
        const atomLength = isTopicChip(node)
          ? (node as HTMLElement).textContent?.length || 0
          : node instanceof HTMLImageElement ? node.alt.length : -1;
        if (atomLength >= 0) {
          if (remaining === 0) { range.setStartBefore(node); found = true; return true; }
          if (remaining <= atomLength) { range.setStartAfter(node); found = true; return true; }
          remaining -= atomLength;
        } else if (node.nodeType === Node.TEXT_NODE) {
          const length = node.textContent?.length || 0;
          if (remaining <= length) { range.setStart(node, remaining); found = true; return true; }
          remaining -= length;
        } else if (node.nodeType === Node.ELEMENT_NODE && walk(node)) {
          return true;
        }
      }
      return false;
    };
    walk(editor);
    if (!found) range.selectNodeContents(editor);
    range.collapse(!found ? false : true);
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  function renderEditor(caret?: number) {
    const editor = options.messageInput.value;
    if (!editor) return;
    // 先按原始文本切分完整话题，再转义和渲染表情；保存、复制和发送仍使用纯文本。
    let html = '', end = 0;
    for (const topic of editorTopics(options.message.value)) {
      html += renderCoolapkEmoji(escapeEditorText(options.message.value.slice(end, topic.index)));
      // 话题渲染成不可编辑的整体块：起始井号可见，结尾井号只留在文本里、视觉上隐藏；
      // 删除时浏览器按原子节点处理，不会留下半截纯文本。
      html += `<span class="publish-topic" contenteditable="false">${escapeEditorText(topic.text.slice(0, -1))}<span class="publish-topic-tail" aria-hidden="true">#</span></span>`;
      end = topic.index + topic.text.length;
    }
    const nextHtml = html + renderCoolapkEmoji(escapeEditorText(options.message.value.slice(end)));
    // 幂等：内容未变化时不再改写 DOM，避免重复插入内容或打乱已有节点与选区。
    if (editor.innerHTML !== nextHtml) editor.innerHTML = nextHtml;
    if (caret !== undefined) setEditorOffset(caret);
  }

  // 把 DOM 位置换算成纯文本偏移，供话题整块删除使用。
  function offsetAtPoint(node: Node, offset: number): number {
    const editor = options.messageInput.value;
    if (!editor) return 0;
    const range = document.createRange();
    range.selectNodeContents(editor);
    try { range.setEnd(node, offset); } catch { range.collapse(true); }
    return editorText(range.cloneContents()).length;
  }

  function topicChipRanges(): Array<{ chip: HTMLElement; start: number; end: number }> {
    const editor = options.messageInput.value;
    if (!editor) return [];
    return Array.from(editor.querySelectorAll<HTMLElement>('.publish-topic')).map((chip) => {
      const before = document.createRange();
      before.selectNodeContents(editor);
      before.setEndBefore(chip);
      const start = editorText(before.cloneContents()).length;
      return { chip, start, end: start + (chip.textContent?.length || 0) };
    });
  }

  // 话题是不可分割的整体：光标紧邻、或选区部分盖住话题时，都按整块删除。
  function deleteTopicOccurrence(direction: 'backward' | 'forward'): boolean {
    const editor = options.messageInput.value;
    const selection = window.getSelection();
    if (!editor || !selection?.rangeCount) return false;
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.startContainer)) return false;
    let start = offsetAtPoint(range.startContainer, range.startOffset);
    let end = range.collapsed ? start : offsetAtPoint(range.endContainer, range.endOffset);
    const hits = topicChipRanges().filter(item => range.collapsed
      ? (direction === 'backward' ? item.end === start : item.start === end)
      : range.intersectsNode(item.chip));
    if (!hits.length) return false;
    for (const item of hits) { start = Math.min(start, item.start); end = Math.max(end, item.end); }
    options.message.value = options.message.value.slice(0, start) + options.message.value.slice(end);
    renderEditor(start);
    return true;
  }

  // 只在话题结构变化时重绘，普通输入保留原 DOM；删除井号或在话题末尾输入时清除颜色继承。
  function topicHighlightChanged(editor: HTMLElement, value: string): boolean {
    const topics = editorTopics(value);
    const spans = Array.from(editor.querySelectorAll('.publish-topic'));
    if (topics.length !== spans.length) return true;
    return spans.some((span, index) => {
      const before = document.createRange();
      before.selectNodeContents(editor);
      before.setEndBefore(span);
      return editorText(span) !== topics[index].text || editorText(before.cloneContents()).length !== topics[index].index;
    });
  }

  function syncEditor() {
    const editor = options.messageInput.value;
    if (!editor) return;
    const caret = editorOffset();
    const value = editorText(editor);
    if (value.length > 1000) {
      options.message.value = value.slice(0, 1000);
      renderEditor(Math.min(caret, 1000));
      return;
    }
    options.message.value = value;
    if (editor.querySelectorAll('img.coolapk-emoji').length !== emojiCount(value) || topicHighlightChanged(editor, value)) renderEditor(caret);
  }

  // 候选条目数根据可用高度决定：都不需要滚动，屏幕上看到几条就是几条。
  function measureTopicSuggest() {
    const anchor = topicSuggestAnchor.value;
    if (!anchor) return;
    const dialog = anchor.closest<HTMLElement>('.publish-dialog') || anchor.parentElement;
    const bottom = anchor.getBoundingClientRect().top;
    const top = (dialog?.getBoundingClientRect().top ?? 0) + 48;
    topicSuggestMaxHeight.value = Math.max(150, Math.min(bottom - top - 8, Math.round(window.innerHeight * 0.45)));
  }

  function closeTopicPanels() {
    showTopicPanel.value = false;
    showTopicSuggest.value = false;
    topicTriggerRange.value = null;
    topicQuery.value = '';
  }

  function handleTopicSuggestOutside(event: PointerEvent) {
    const target = event.target as Node | null;
    if (!target) return;
    if (topicSuggestAnchor.value?.contains(target) || options.messageInput.value?.contains(target)) return;
    closeTopicPanels();
  }

  function cleanupTopicSuggestListeners() {
    document.removeEventListener('pointerdown', handleTopicSuggestOutside, true);
    window.removeEventListener('resize', measureTopicSuggest);
  }

  function openTopicSuggest() {
    if (showTopicSuggest.value) return;
    showTopicSuggest.value = true;
    showTopicPanel.value = false;
    showEmojiPanel.value = false;
    showMentionPanel.value = false;
    options.showMore.value = false;
    void nextTick(() => measureTopicSuggest());
  }

  // 光标所在的未闭合话题（如「#摄」）就地展开联想候选，不再跳转到单独的话题搜索页。
  function updateTopicTrigger() {
    if (options.previewMode.value || showTopicPanel.value) return;
    const offset = editorOffset();
    const fragment = options.message.value.slice(0, offset).match(/(?:^|[\s])#([^#\n]{0,80})$/);
    if (fragment) {
      topicTriggerRange.value = { start: offset - fragment[1].length - 1, end: offset };
      topicInsertOffset.value = offset;
      topicQuery.value = fragment[1];
      openTopicSuggest();
      return;
    }
    if (showTopicSuggest.value) closeTopicPanels();
  }

  function handleEditorInput(event: InputEvent) {
    const editor = options.messageInput.value;
    if (!editor || event.currentTarget !== editor) return;
    if (event.isComposing) { options.message.value = editorText(editor); return; }
    syncEditor();
    // 输入或删除未闭合的话题时都刷新联想候选；粘贴整段文字不触发联想。
    if (event.inputType !== 'insertFromPaste' && event.inputType !== 'insertFromDrop') updateTopicTrigger();
    if (event.inputType === 'insertText') {
      const offset = editorOffset();
      const mention = options.message.value.slice(0, offset).match(/(?:^|[\s])@([^@\s]{0,40})$/);
      if (mention) {
        mentionTriggerStart.value = offset - mention[1].length - 1;
        mentionInsertOffset.value = offset;
        mentionQuery.value = mention[1];
        showMentionPanel.value = true;
        closeTopicPanels();
        showEmojiPanel.value = false;
      } else if (mentionTriggerStart.value !== null) { showMentionPanel.value = false; mentionTriggerStart.value = null; }
    }
  }

  function openFullTopicPicker(query: string) {
    showTopicSuggest.value = false;
    topicQuery.value = query;
    showTopicPanel.value = true;
  }

  function syncTopicTriggerOnCaret() {
    topicInsertOffset.value = editorOffset();
    if (showTopicSuggest.value) updateTopicTrigger();
  }

  function insertAtCursor(text: string, offset?: number) {
    const editor = options.messageInput.value;
    if (!editor) return;
    editor.focus();
    if (offset !== undefined) setEditorOffset(offset);
    const selection = window.getSelection();
    const range = selection?.rangeCount && editor.contains(selection.anchorNode) ? selection.getRangeAt(0) : document.createRange();
    if (!editor.contains(range.startContainer)) { range.selectNodeContents(editor); range.collapse(false); }
    range.deleteContents();
    const node = document.createTextNode(text);
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    selection?.removeAllRanges();
    selection?.addRange(range);
    syncEditor();
  }

  function handleEditorKeydown(event: KeyboardEvent) {
    if (event.isComposing) return;
    // 联想列表展开时，方向键选择、回车确认、Esc 关闭都由编辑器接管，保证焦点不离开正文。
    if (showTopicSuggest.value) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); topicSuggestRef.value?.move(event.key === 'ArrowDown' ? 1 : -1); return; }
      if (event.key === 'Escape') { event.preventDefault(); closeTopicPanels(); return; }
      if (event.key === 'Enter' && topicSuggestRef.value?.selectActive()) { event.preventDefault(); return; }
    }
    if (event.key === 'Backspace' || event.key === 'Delete') {
      if (deleteTopicOccurrence(event.key === 'Backspace' ? 'backward' : 'forward')) { event.preventDefault(); return; }
    }
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); insertAtCursor('\n'); }
  }

  function handleEditorPaste(event: ClipboardEvent) {
    event.preventDefault();
    insertAtCursor(event.clipboardData?.getData('text/plain') || '');
  }

  function handleEditorCopy(event: ClipboardEvent) {
    const selection = window.getSelection();
    if (!selection?.rangeCount || !options.messageInput.value?.contains(selection.anchorNode)) return;
    event.preventDefault();
    event.clipboardData?.setData('text/plain', editorText(selection.getRangeAt(0).cloneContents()));
  }

  function handleEditorCut(event: ClipboardEvent) {
    handleEditorCopy(event);
    const selection = window.getSelection();
    if (!selection?.rangeCount) return;
    selection.getRangeAt(0).deleteContents();
    syncEditor();
  }

  function insertPublishText(text: string) {
    if (options.publishMode.value === 'article') options.articleComposer.value?.insertTextAtCaret?.(text);
    else insertAtCursor(text);
  }

  function insertEmoji(name: string) {
    addRecent(name);
    insertPublishText(isSystemEmoji(name) ? name : `[${name}]`);
  }

  function selectFavoritePicture(picture: EmojiPicture) {
    if (options.submitting.value || options.processingMedia.value || options.videoAttachment.value) return;
    if (options.selectedFavoriteUrls.value.includes(picture.url)) { showToast('已经添加了', 'info'); return; }
    if (options.publishMode.value !== 'article' && options.images.value.length >= MAX_PUBLISH_IMAGES) {
      options.errorMessage.value = `最多只能添加 ${MAX_PUBLISH_IMAGES} 张图片`;
      return;
    }
    const image: PublishImage = { url: picture.url, preview: picture.url };
    if (options.publishMode.value === 'article') options.articleComposer.value?.insertPreparedPicture?.(image);
    else options.images.value.push(image);
  }

  function insertRecommendedTopic(title: string) {
    closeTopicPanels();
    insertPublishText(`#${title}# `);
    if (options.publishMode.value !== 'article') topicInsertOffset.value = editorOffset();
  }

  function selectPublishTopic(topic: PublishTopic) {
    topicRefresh.value++;
    const range = topicTriggerRange.value;
    closeTopicPanels();
    if (options.publishMode.value === 'article') {
      options.articleComposer.value?.insertTextAtCaret?.(`#${topic.title}# `);
      return;
    }
    if (range) {
      options.message.value = options.message.value.slice(0, range.start) + options.message.value.slice(range.end);
      renderEditor(range.start);
    }
    insertAtCursor(`#${topic.title}# `, range?.start ?? topicInsertOffset.value);
  }

  async function insertAtMention() {
    if (options.publishMode.value === 'article') {
      mentionTriggerStart.value = null;
      mentionQuery.value = '';
      showMentionPanel.value = !showMentionPanel.value;
      if (showMentionPanel.value) { closeTopicPanels(); showEmojiPanel.value = false; options.showMore.value = false; }
      return;
    }
    if (options.previewMode.value) { options.previewMode.value = false; await nextTick(); renderEditor(); }
    mentionInsertOffset.value = editorOffset();
    mentionTriggerStart.value = null;
    mentionQuery.value = '';
    showMentionPanel.value = !showMentionPanel.value;
    if (showMentionPanel.value) { closeTopicPanels(); showEmojiPanel.value = false; options.showMore.value = false; }
  }

  function selectMentionUsers(users: MentionUser[]) {
    if (options.publishMode.value === 'article') {
      options.articleComposer.value?.insertTextAtCaret?.(users.map((user) => `@${user.username} `).join(''));
      showMentionPanel.value = false;
      return;
    }
    const start = mentionTriggerStart.value;
    if (start !== null) {
      options.message.value = options.message.value.slice(0, start) + options.message.value.slice(mentionInsertOffset.value);
      renderEditor(start);
    }
    insertAtCursor(users.map((user) => `@${user.username} `).join(''), start ?? mentionInsertOffset.value);
    showMentionPanel.value = false;
    mentionTriggerStart.value = null;
  }

  function toggleEmojiPanel() {
    showEmojiPanel.value = !showEmojiPanel.value;
    if (showEmojiPanel.value) { closeTopicPanels(); showMentionPanel.value = false; options.showMore.value = false; }
  }

  async function toggleTopicPanel() {
    const open = !showTopicPanel.value;
    closeTopicPanels();
    if (!open) return;
    if (options.publishMode.value !== 'article') {
      if (options.previewMode.value) { options.previewMode.value = false; await nextTick(); renderEditor(); }
      topicInsertOffset.value = editorOffset();
    }
    showTopicPanel.value = true;
    showEmojiPanel.value = false;
    showMentionPanel.value = false;
    options.showMore.value = false;
  }

  function toggleMorePanel() {
    options.showMore.value = !options.showMore.value;
    if (options.showMore.value) { showEmojiPanel.value = false; closeTopicPanels(); showMentionPanel.value = false; }
  }

  // 联想面板展开时随窗口尺寸重算可用高度，点面板外部则收起。
  watch(showTopicSuggest, (open) => {
    if (open) {
      document.addEventListener('pointerdown', handleTopicSuggestOutside, true);
      window.addEventListener('resize', measureTopicSuggest);
      void nextTick(() => measureTopicSuggest());
    } else {
      cleanupTopicSuggestListeners();
    }
  });

  watch(options.previewMode, async (preview) => {
    if (!preview) { await nextTick(); renderEditor(); }
  });

  // 数盟设备指引弹窗关闭后发布页重新可见，补一次幂等重绘兜底：
  // 即使内容 DOM 曾被重建，也能按 message 还原正文，避免出现空编辑框。
  watch(() => shuzilmGuideState.visible, async (visible) => {
    if (visible || !options.isPublishOpen()) return;
    await nextTick();
    renderEditor();
  });

  return {
    showEmojiPanel,
    showTopicPanel,
    showTopicSuggest,
    topicSuggestAnchor,
    topicSuggestRef,
    topicSuggestMaxHeight,
    topicSuggestLimit,
    showMentionPanel,
    mentionQuery,
    mentionTriggerStart,
    topicQuery,
    topicRefresh,
    topicInsertOffset,
    renderEditor,
    syncEditor,
    closeTopicPanels,
    cleanupTopicSuggestListeners,
    handleEditorInput,
    openFullTopicPicker,
    syncTopicTriggerOnCaret,
    handleEditorKeydown,
    handleEditorPaste,
    handleEditorCopy,
    handleEditorCut,
    insertEmoji,
    selectFavoritePicture,
    insertRecommendedTopic,
    selectPublishTopic,
    insertAtMention,
    selectMentionUsers,
    toggleEmojiPanel,
    toggleTopicPanel,
    toggleMorePanel,
  };
}
