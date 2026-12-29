import { nextTick, ref, watch, type ComputedRef, type Ref } from 'vue';
import type { Router } from 'vue-router';
import { createUuid } from '../../../utils/uuid';
import { CoolapkTauriAPI } from '../../../api/coolapk';
import { useAppStore } from '../../../stores/app';
import { useAuthStore } from '../../../stores/auth';
import { getQuestionTitle } from '../../../utils/question';
import { requestConfirmation } from '../../../utils/confirm';
import { extractFeedImageInputs, normalizeFeedImageItems } from '../../../utils/livePhoto';
import {
  deleteFullPublishDraft,
  listFullPublishDrafts,
  restoreFullPublishDraft,
  saveFullPublishDraft,
  type FullPublishDraft,
  type PublishDraftState,
} from '../../../utils/publishDrafts';
import type { PublishMode, PublishOptions, PublishTarget, PublishVote } from '../../../types/publish';
import type { PublishImage } from '../../../utils/publishMedia';
import type { PublishVideo } from '../../../utils/publishVideo';
import { emptySecondHand } from '../../../utils/secondHandPublish';
import { parsePublishArticleMessage, type PublishArticleState } from '../../../utils/publishArticle';

type SecondHandDraft = ReturnType<typeof emptySecondHand>;

export const PUBLISH_MODE_LABELS: Record<PublishMode, string> = {
  feed: '动态',
  article: '图文',
  question: '提问',
  vote: '投票',
  secondHand: '二手',
};

export const VISIBILITY_CHOICES = [
  { value: 1, title: '所有人', icon: 'fas fa-globe-asia' },
  { value: -1, title: '仅自己', icon: 'fas fa-lock' },
] as const;

export function emptyVote(): PublishVote {
  return { title: '', options: ['', ''], type: 1, maxChoices: 1, duration: 604800, showAuthor: true };
}

export function emptyArticle(text = ''): PublishArticleState {
  return { title: '', cover: null, blocks: [{ id: createUuid(), type: 'text', text }] };
}

export function questionLocation(id: string) {
  return { name: 'QuestionDetail', params: { questionId: id } };
}

export function draftImageCount(draft: FullPublishDraft): number {
  const article = draft.state.article;
  return draft.state.mode === 'article'
    ? (article?.cover ? 1 : 0) + (article?.blocks.filter((block) => block.type === 'image').length || 0)
    : draft.state.images.length;
}

export interface PublishSessionState {
  openRevision: number;
  draftAccount: string;
  draftTimer: ReturnType<typeof setTimeout> | undefined;
  closePublishTimer?: ReturnType<typeof setTimeout>;
  successTipTimer?: ReturnType<typeof setTimeout>;
  successTipEl?: HTMLElement;
}

export interface UsePublishDraftManagerOptions {
  router: Router;
  session: PublishSessionState;
  publishMode: Ref<PublishMode>;
  isQuestion: ComputedRef<boolean>;
  isVote: ComputedRef<boolean>;
  isSecondHand: ComputedRef<boolean>;
  isEditMode: ComputedRef<boolean>;
  questionTitle: Ref<string>;
  questionTitleTooLong: ComputedRef<boolean>;
  voteDraft: Ref<PublishVote>;
  secondHandDraft: Ref<SecondHandDraft>;
  articleState: Ref<PublishArticleState>;
  message: Ref<string>;
  images: Ref<PublishImage[]>;
  videoAttachment: Ref<PublishVideo | undefined>;
  topicSeedText: Ref<string>;
  publishTarget: Ref<PublishTarget | null>;
  productOptions: Ref<PublishOptions>;
  visibleStatus: Ref<1 | -1>;
  largeCover: Ref<boolean>;
  extraOptions: Ref<PublishOptions>;
  defaultIncludeDeviceModel: Ref<boolean>;
  attachmentTitle: Ref<string>;
  showMore: Ref<boolean>;
  showVisibility: Ref<boolean>;
  previewMode: Ref<boolean>;
  submitting: Ref<boolean>;
  processingMedia: Ref<boolean>;
  uploadingImages: Ref<boolean>;
  uploadingVideo: Ref<boolean>;
  errorMessage: Ref<string>;
  videoPickerHint: Ref<string>;
  showEmojiPanel: Ref<boolean>;
  showMentionPanel: Ref<boolean>;
  mentionTriggerStart: Ref<number | null>;
  messageInput: Ref<HTMLDivElement | null>;
  questionTitleInput: Ref<HTMLInputElement | null>;
  voteComposer: Ref<{ focusTitle?: () => void } | null>;
  secondHandComposer: Ref<{ focusTitle?: () => void } | null>;
  renderEditor: (caret?: number) => void;
  closeTopicPanels: () => void;
  cleanupTopicSuggestListeners: () => void;
  clearVideo: () => void;
  finishImageDrag: () => void;
}

export function usePublishDraftManager(options: UsePublishDraftManagerOptions) {
  const appStore = useAppStore();
  const authStore = useAuthStore();

  const relatedQuestions = ref<{ id: string; title: string }[]>([]);
  const restoredDraftNotice = ref(false);
  const editLoading = ref(false);
  const editLoadError = ref('');
  const draftId = ref('');
  const draftList = ref<FullPublishDraft[]>([]);
  const showDrafts = ref(false);
  const savingDraft = ref(false);

  let restoringDraft = false;
  let sessionIsEdit = false;
  let editBaseline = '';
  let topicDraftSeed = '';
  let saveRevision = 0;
  let pendingDraftSave: Promise<void> | null = null;

  function hasVoteDraftContent() {
    return !!options.voteDraft.value.title.trim() || options.voteDraft.value.options.some(option => option.trim());
  }

  function secondHandDraftSnapshot() {
    const { title, categoryId, price, priceType, dealType, storeType, link, product } = options.secondHandDraft.value;
    if (!title.trim() && !categoryId && !price.trim() && !link.trim() && !product) return undefined;
    // 草稿保存交易表单，当前位置只用于本次发布。
    return { ...emptySecondHand(), title, categoryId, price, priceType, dealType, storeType, link, product };
  }

  function draftSnapshot(): PublishDraftState {
    return {
      mode: options.publishMode.value,
      secondHand: secondHandDraftSnapshot(),
      ...(options.questionTitle.value ? { questionTitle: options.questionTitle.value } : {}),
      ...(hasVoteDraftContent() ? { vote: { ...options.voteDraft.value, options: [...options.voteDraft.value.options] } } : {}),
      article: {
        title: options.articleState.value.title,
        cover: options.articleState.value.cover ? { ...options.articleState.value.cover } : null,
        blocks: options.articleState.value.blocks.map((block) => block.type === 'image' ? { ...block, image: { ...block.image } } : { ...block }),
      },
      text: options.message.value,
      images: options.images.value.map((image) => ({ ...image })),
      target: options.publishTarget.value ? JSON.parse(JSON.stringify(options.publishTarget.value)) : null,
      productOptions: { ...options.productOptions.value },
      visibleStatus: options.visibleStatus.value,
      largeCover: options.largeCover.value,
      extraOptions: { ...options.extraOptions.value },
      attachmentTitle: options.attachmentTitle.value,
      video: options.videoAttachment.value ? { ...options.videoAttachment.value } : undefined,
    };
  }

  async function persistCurrentDraft() {
    clearTimeout(options.session.draftTimer);
    options.session.draftTimer = undefined;
    if (sessionIsEdit || !draftId.value || !options.session.draftAccount) return;
    // 串行化写入：上一次保存未完成时先等它结束，避免两次快照互相覆盖。
    if (pendingDraftSave) await pendingDraftSave.catch(() => {});
    const request = ++saveRevision;
    const uid = options.session.draftAccount;
    const id = draftId.value;
    const state = draftSnapshot();
    savingDraft.value = true;
    const task = (async () => {
      try {
        const articleHasContent = !!state.article?.title.trim() || !!state.article?.cover || !!state.article?.blocks.some((block) =>
          block.type === 'image' || block.type === 'preserved' || (block.type === 'text' && block.text.trim()),
        );
        const hasContent = state.questionTitle?.trim() || state.vote || state.secondHand || state.text.trim() || state.images.length || state.video || articleHasContent || state.target || state.extraOptions.extraUrl || state.extraOptions.dyhId || state.extraOptions.originalType || state.visibleStatus !== 1 || state.largeCover;
        if (hasContent && (!topicDraftSeed || JSON.stringify(state) !== topicDraftSeed)) await saveFullPublishDraft(uid, id, state);
        else await deleteFullPublishDraft(uid, id);
        if (uid === options.session.draftAccount) draftList.value = await listFullPublishDrafts(uid);
      } finally { if (request === saveRevision) savingDraft.value = false; }
    })();
    pendingDraftSave = task;
    try { await task; } finally { if (pendingDraftSave === task) pendingDraftSave = null; }
  }

  async function applyDraftState(state: PublishDraftState, id: string) {
    // 切换/删除草稿必须使仍在途的图片解析失效，否则慢解析结果会落进切换后的草稿。
    ++options.session.openRevision;
    restoringDraft = true;
    restoredDraftNotice.value = false;
    clearTimeout(options.session.draftTimer);
    options.session.draftTimer = undefined;
    draftId.value = id;
    topicDraftSeed = '';
    options.topicSeedText.value = '';
    options.publishMode.value = state.mode || 'feed';
    options.questionTitle.value = state.questionTitle || '';
    options.voteDraft.value = state.vote || emptyVote();
    options.secondHandDraft.value = state.secondHand || emptySecondHand();
    options.articleState.value = state.article || emptyArticle();
    options.message.value = state.text;
    options.images.value = state.images;
    options.clearVideo();
    options.videoAttachment.value = state.video;
    options.publishTarget.value = state.target;
    options.productOptions.value = state.productOptions;
    options.visibleStatus.value = state.visibleStatus;
    options.largeCover.value = state.largeCover;
    options.extraOptions.value = state.extraOptions;
    options.attachmentTitle.value = state.attachmentTitle;
    options.closeTopicPanels();
    options.showMentionPanel.value = false;
    options.previewMode.value = false;
    await nextTick();
    options.renderEditor();
    restoringDraft = false;
  }

  async function removeDraft(id: string) {
    try {
      clearTimeout(options.session.draftTimer);
      options.session.draftTimer = undefined;
      await deleteFullPublishDraft(options.session.draftAccount, id);
      if (id === draftId.value) {
        await applyDraftState({ mode: 'feed', article: emptyArticle(), text: '', images: [], target: null, productOptions: {}, visibleStatus: 1, largeCover: false, extraOptions: {}, attachmentTitle: '' }, createUuid());
      }
      draftList.value = await listFullPublishDrafts(options.session.draftAccount);
    } catch (failure) { options.errorMessage.value = `删除草稿失败：${failure instanceof Error ? failure.message : String(failure)}`; }
  }

  async function switchDraft(draft: FullPublishDraft) {
    try { await persistCurrentDraft(); await applyDraftState(restoreFullPublishDraft(draft), draft.id); showDrafts.value = false; }
    catch (failure) {
      const reason = failure instanceof Error ? failure.message : String(failure);
      options.errorMessage.value = `读取草稿失败：${reason}`;
      // 媒体彻底损坏的草稿要有出路：确认后允许删除，避免每次点开都失败。
      const confirmed = await requestConfirmation({ title: '草稿读取失败', message: `这份草稿的媒体数据已损坏（${reason}）。是否删除这份草稿？`, confirmText: '删除草稿', danger: true });
      if (confirmed) await removeDraft(draft.id);
    }
  }

  async function newDraft() {
    try {
      await persistCurrentDraft();
      await applyDraftState({ mode: 'feed', article: emptyArticle(), text: '', images: [], target: null, productOptions: {}, visibleStatus: 1, largeCover: false, extraOptions: {}, attachmentTitle: '' }, createUuid());
      showDrafts.value = false;
    } catch (failure) { options.errorMessage.value = `保存草稿失败：${failure instanceof Error ? failure.message : String(failure)}`; }
  }

  function currentDraftAccount(): string {
    return appStore.isPublishOpen && options.session.draftAccount ? options.session.draftAccount : String(authStore.user?.uid || 'guest');
  }

  function focusPublishEditor() {
    if (options.isSecondHand.value) options.secondHandComposer.value?.focusTitle?.();
    else if (options.isVote.value) options.voteComposer.value?.focusTitle?.();
    else if (options.isQuestion.value) options.questionTitleInput.value?.focus();
    else options.messageInput.value?.focus();
  }

  async function setPublishMode(mode: PublishMode) {
    if (options.isEditMode.value || options.submitting.value || options.publishMode.value === mode) return;
    if (mode === 'secondHand' && options.videoAttachment.value) {
      const confirmed = await requestConfirmation({ title: '移除已选视频？', message: '二手商品需要图片。移除视频后可继续编辑商品。', confirmText: '移除视频' });
      if (!confirmed || !appStore.isPublishOpen) return;
      options.clearVideo();
    }
    options.publishMode.value = mode;
    options.previewMode.value = false;
    options.showEmojiPanel.value = false;
    options.closeTopicPanels();
    options.showMentionPanel.value = false;
    options.showMore.value = false;
    options.errorMessage.value = '';
    await nextTick();
    options.renderEditor();
    if (options.isQuestion.value || options.isVote.value || options.isSecondHand.value) focusPublishEditor();
  }

  async function closePublish() {
    if (options.submitting.value || options.processingMedia.value) return;
    options.finishImageDrag();
    // 编辑模式不落草稿：有关键改动时关闭前必须二次确认，无改动则直接关闭。
    if (sessionIsEdit && editBaseline && !editLoading.value && !editLoadError.value && JSON.stringify(draftSnapshot()) !== editBaseline) {
      const confirmed = await requestConfirmation({ title: '放弃修改？', message: '当前编辑内容尚未保存，关闭后将丢失这些修改。', confirmText: '放弃修改', danger: true });
      if (!confirmed) return;
    }
    try {
      // 正在进行的保存先结束，避免关闭瞬间用旧快照覆盖新草稿。
      if (pendingDraftSave) await pendingDraftSave.catch(() => {});
      await persistCurrentDraft();
      appStore.closePublish();
    } catch (failure) {
      options.errorMessage.value = `保存草稿失败：${failure instanceof Error ? failure.message : String(failure)}`;
    }
  }

  async function viewRelatedQuestion(id: string) {
    await closePublish();
    if (!appStore.isPublishOpen) await options.router.push(questionLocation(id));
  }

  function cleanupDraftOnUnmount() {
    options.finishImageDrag();
    options.cleanupTopicSuggestListeners();
    // 兜底：防抖计时器还在等待时组件被卸载，也要把当前内容落盘一次。
    const hadPendingDraftTimer = options.session.draftTimer !== undefined;
    clearTimeout(options.session.draftTimer);
    options.session.draftTimer = undefined;
    if (options.session.closePublishTimer) {
      clearTimeout(options.session.closePublishTimer);
      options.session.closePublishTimer = undefined;
    }
    if (options.session.successTipTimer) {
      clearTimeout(options.session.successTipTimer);
      options.session.successTipTimer = undefined;
    }
    if (options.session.successTipEl) {
      options.session.successTipEl.remove();
      options.session.successTipEl = undefined;
    }
    ++options.session.openRevision;
    options.clearVideo();
    if (hadPendingDraftTimer) void persistCurrentDraft().catch(() => {});
  }

  // 标题更新、切换草稿或关闭编辑器后，放弃旧查询的结果。
  watch([() => appStore.isPublishOpen, options.isQuestion, options.questionTitle, options.questionTitleTooLong], ([open, question, title, tooLong], _, onCleanup) => {
    relatedQuestions.value = [];
    const query = title.trim();
    if (!open || !question || tooLong || !query) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const response = await CoolapkTauriAPI.getRelatedQuestions(query);
        if (!active || !Array.isArray(response?.data)) return;
        relatedQuestions.value = response.data.flatMap((item: { id?: string | number }) =>
          item?.id ? [{ id: String(item.id), title: getQuestionTitle(item) }] : [],
        ).slice(0, 5);
      } catch {
        // 推荐查询失败时仍可继续编辑和发布。
      }
    }, 350);
    onCleanup(() => {
      active = false;
      clearTimeout(timer);
    });
  });

  watch(options.publishTarget, () => {
    if (!restoringDraft) options.productOptions.value = {};
  });

  // 账号切换时先保存原账号草稿再退出编辑，避免草稿和发布凭据跨账号混用。
  watch(() => authStore.user?.uid, () => {
    if (appStore.isPublishOpen && options.session.draftAccount !== String(authStore.user?.uid || 'guest')) void closePublish();
  });

  watch(() => appStore.isPublishOpen, async (open) => {
    const revision = ++options.session.openRevision;
    if (options.session.closePublishTimer) {
      clearTimeout(options.session.closePublishTimer);
      options.session.closePublishTimer = undefined;
    }
    if (open) {
      restoringDraft = true;
      options.session.draftAccount = String(authStore.user?.uid || 'guest');
      sessionIsEdit = options.isEditMode.value;
      editBaseline = '';
      topicDraftSeed = '';
      options.topicSeedText.value = '';
      draftId.value = createUuid();
      showDrafts.value = false;
      options.showVisibility.value = false;
      options.showMore.value = false;
      options.videoPickerHint.value = '';
      clearTimeout(options.session.draftTimer);
      options.session.draftTimer = undefined;
      options.message.value = '';
      options.publishMode.value = 'feed';
      options.questionTitle.value = '';
      options.voteDraft.value = emptyVote();
      options.secondHandDraft.value = emptySecondHand();
      options.articleState.value = emptyArticle();
      options.publishTarget.value = null;
      options.productOptions.value = {};
      options.visibleStatus.value = 1;
      options.largeCover.value = false;
      options.extraOptions.value = { originalType: 0, extraUrl: '', dyhId: '' };
      options.attachmentTitle.value = '';
      options.images.value = [];
      options.clearVideo();
      options.uploadingImages.value = false;
      options.uploadingVideo.value = false;
      options.errorMessage.value = '';
      restoredDraftNotice.value = false;
      options.previewMode.value = false;
      options.showEmojiPanel.value = false;
      options.closeTopicPanels();
      options.showMentionPanel.value = false;
      options.mentionTriggerStart.value = null;
      editLoadError.value = '';
      if (appStore.editFeedTarget) {
        editLoading.value = true;
        try {
          const response = await CoolapkTauriAPI.getEditableFeed(String(appStore.editFeedTarget.id));
          if (revision !== options.session.openRevision || !appStore.isPublishOpen) return;
          const feed = response?.data;
          if (!feed || String(feed.id) !== String(appStore.editFeedTarget.id)) throw new Error('获取可编辑动态失败');
          const authorUid = feed.uid ?? feed.userInfo?.uid;
          if (authorUid && String(authorUid) !== String(authStore.user?.uid)) throw new Error('只能编辑自己发布的动态');
          const canEdit = feed.enableModify ?? feed.enable_modify;
          if (canEdit !== undefined && Number(canEdit) !== 1) throw new Error('此动态当前不允许编辑或编辑次数已用尽');
          const articleType = Number(feed.isHtmlArticle ?? feed.is_html_article ?? 0);
          if (String(feed.feedType ?? feed.feed_type ?? 'feed') !== 'feed' && articleType !== 1) throw new Error('目前只支持重新编辑普通动态和图文');
          if (Number(feed.mediaType ?? feed.media_type ?? 0) > 0 || String(feed.mediaUrl ?? feed.media_url ?? '')) throw new Error('暂不支持重新编辑视频动态');
          const cardFeed = appStore.editFeedTarget;
          if (articleType === 1) {
            options.publishMode.value = 'article';
            // changeDetail may put a display placeholder in `message` (for example "图文动态").
            // The editable ArticleModel array is carried by message_raw_input/output.
            const articleMessage = [feed.messageRawInput, feed.message_raw_input, feed.messageRawOutput, feed.message_raw_output, feed.message]
              .find((value) => {
                if (Array.isArray(value)) return true;
                if (typeof value !== 'string' || !value.trim()) return false;
                try { return Array.isArray(JSON.parse(value)); } catch { return false; }
              });
            options.articleState.value = parsePublishArticleMessage(articleMessage, {
              title: [feed.messageTitle, feed.message_title, cardFeed.messageTitle, cardFeed.message_title, cardFeed.title]
                .find((value) => typeof value === 'string' && value.trim().length > 0),
              cover: [feed.messageCover, feed.message_cover, cardFeed.messageCover, cardFeed.message_cover]
                .find((value) => typeof value === 'string' && value.trim().length > 0),
            });
          } else {
            if (articleType !== 0) throw new Error('暂不支持重新编辑大封面动态');
            options.message.value = [feed.messageRawInput, feed.message_raw_input, feed.message, feed.messageRawOutput, cardFeed.message, cardFeed.message_raw_output].find((value) => typeof value === 'string' && value.trim()) || '';
            const imageInputs = extractFeedImageInputs(feed);
            const detailItems = normalizeFeedImageItems(imageInputs.length === 1 && typeof imageInputs[0] === 'string' && imageInputs[0].includes(',') ? imageInputs[0].split(',') : imageInputs);
            const cardItems = normalizeFeedImageItems(extractFeedImageInputs(cardFeed));
            if (imageInputs.length > 0 && detailItems.length === 0 && cardItems.length === 0) throw new Error('无法识别原动态图片，为避免丢失图片，已停止编辑');
            if ([...detailItems, ...cardItems].some((item) => item.isLivePhoto)) throw new Error('暂不支持重新编辑实况照片动态，以免丢失照片信息');
            const originalPics = typeof feed.pic === 'string' ? feed.pic.split(',').filter(Boolean) : [];
            const imageCount = Math.max(detailItems.length, cardItems.length, originalPics.length);
            options.images.value = Array.from({ length: imageCount }, (_, index) => ({
              url: originalPics.length === imageCount ? originalPics[index] : cardItems[index]?.sourceUrl || detailItems[index]?.sourceUrl || '',
              preview: cardItems[index]?.coverUrl || detailItems[index]?.coverUrl || '',
            }));
            if (options.images.value.some((image) => !image.url || !image.preview)) throw new Error('原动态图片信息不完整，为避免丢失图片，已停止编辑');
          }
        } catch (error: any) {
          if (revision === options.session.openRevision) editLoadError.value = error?.message || String(error);
        } finally {
          if (revision === options.session.openRevision) editLoading.value = false;
        }
      } else {
        options.defaultIncludeDeviceModel.value = true;
        try {
          draftList.value = await listFullPublishDrafts(options.session.draftAccount);
          if (revision !== options.session.openRevision || !appStore.isPublishOpen) return;
          if (appStore.publishTopicContext) {
            const { mode, target } = appStore.publishTopicContext;
            const text = `#${target.title}# `;
            options.publishMode.value = mode;
            options.publishTarget.value = target;
            options.topicSeedText.value = text;
            options.message.value = text;
            options.articleState.value = emptyArticle(text);
            options.largeCover.value = true;
            // 仅预填了话题的编辑器关闭时不产生空草稿。
            topicDraftSeed = JSON.stringify(draftSnapshot());
          } else if (appStore.publishInitialText) options.message.value = appStore.publishInitialText;
          else if (draftList.value[0]) {
            await applyDraftState(restoreFullPublishDraft(draftList.value[0]), draftList.value[0].id);
            if (appStore.isPublishOpen) restoredDraftNotice.value = true;
          }
        } catch (failure) { editLoadError.value = `草稿读取失败：${failure instanceof Error ? failure.message : String(failure)}`; }
      }
      await nextTick();
      options.renderEditor();
      restoringDraft = false;
      if (sessionIsEdit && !editLoadError.value) editBaseline = JSON.stringify(draftSnapshot());
      nextTick(focusPublishEditor);
    }
  }, { immediate: true });

  watch([
    options.publishMode,
    options.questionTitle,
    options.voteDraft,
    options.secondHandDraft,
    options.articleState,
    options.message,
    options.images,
    options.videoAttachment,
    options.publishTarget,
    options.productOptions,
    options.visibleStatus,
    options.largeCover,
    options.extraOptions,
    options.attachmentTitle,
  ], () => {
    if (restoringDraft || sessionIsEdit || !appStore.isPublishOpen) return;
    clearTimeout(options.session.draftTimer);
    options.session.draftTimer = setTimeout(() => {
      options.session.draftTimer = undefined;
      void persistCurrentDraft().catch((failure) => { options.errorMessage.value = `保存草稿失败：${String(failure)}`; });
    }, 600);
  }, { deep: true });

  return {
    relatedQuestions,
    restoredDraftNotice,
    editLoading,
    editLoadError,
    draftId,
    draftList,
    showDrafts,
    savingDraft,
    closePublish,
    viewRelatedQuestion,
    switchDraft,
    newDraft,
    removeDraft,
    currentDraftAccount,
    setPublishMode,
    cleanupDraftOnUnmount,
  };
}
