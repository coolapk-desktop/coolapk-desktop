import { computed, nextTick, ref, type ComputedRef, type Ref } from 'vue';
import type { Router } from 'vue-router';
import { CoolapkTauriAPI } from '../../../api/coolapk';
import { isWebBuild } from '../../../api/runtime';
import { useAppStore } from '../../../stores/app';
import { useAuthStore } from '../../../stores/auth';
import { useSettingsStore } from '../../../stores/settings';
import { showToast } from '../../../utils/toast';
import { requestConfirmation } from '../../../utils/confirm';
import { deleteFullPublishDraft } from '../../../utils/publishDrafts';
import { extractCaptchaParamsFromError, extractCaptchaParamsFromResponse, verifyWithCaptcha } from '../../../utils/neteaseCaptcha';
import { hasActiveShuzilmDeviceId, isRiskControlError, openShuzilmGuide, shuzilmGuideState } from '../../../utils/shuzilmDeviceGuide';
import { validateProductPublish } from '../../../utils/publishProduct';
import { resolveUploadedUrl, type PublishImage } from '../../../utils/publishMedia';
import type { PublishVideo } from '../../../utils/publishVideo';
import type { PublishMode, PublishOptions, PublishTarget, PublishVote } from '../../../types/publish';
import { emptySecondHand, extractSecondHandUrl } from '../../../utils/secondHandPublish';
import { htmlToPlainText } from '../../../utils/htmlText';
import { buildArticlePreflightMessage, buildPublishArticleMessage, type PublishArticleState } from '../../../utils/publishArticle';

type SecondHandDraft = ReturnType<typeof emptySecondHand>;
import { emptyArticle, questionLocation, type PublishSessionState } from './usePublishDraftManager';

export interface UsePublishSubmissionOptions {
  router: Router;
  session: PublishSessionState;
  publishMode: Ref<PublishMode>;
  publishModeLabel: ComputedRef<string>;
  isEditMode: ComputedRef<boolean>;
  isQuestion: ComputedRef<boolean>;
  isVote: ComputedRef<boolean>;
  isSecondHand: ComputedRef<boolean>;
  canPublish: ComputedRef<boolean>;
  uploadableImageCount: ComputedRef<number>;
  normalizedQuestionTitle: ComputedRef<string>;
  votePayload: ComputedRef<PublishVote>;
  secondHandDraft: Ref<SecondHandDraft>;
  articleState: Ref<PublishArticleState>;
  message: Ref<string>;
  images: Ref<PublishImage[]>;
  videoAttachment: Ref<PublishVideo | undefined>;
  publishTarget: Ref<PublishTarget | null>;
  productOptions: Ref<PublishOptions>;
  extraOptions: Ref<PublishOptions>;
  includeDeviceModel: ComputedRef<boolean>;
  visibleStatus: Ref<1 | -1>;
  largeCover: Ref<boolean>;
  submitting: Ref<boolean>;
  processingMedia: Ref<boolean>;
  uploadingImages: Ref<boolean>;
  uploadingVideo: Ref<boolean>;
  editLoading: Ref<boolean>;
  editLoadError: Ref<string>;
  errorMessage: Ref<string>;
  draftId: Ref<string>;
  messageInput: Ref<HTMLDivElement | null>;
  closePublish: () => Promise<void>;
  clearVideo: () => void;
}

export function usePublishSubmission(options: UsePublishSubmissionOptions) {
  const appStore = useAppStore();
  const authStore = useAuthStore();
  const settingsStore = useSettingsStore();

  const uploadedCount = ref(0);
  const imageUploadTotal = ref(0);
  const checkingArticle = ref(false);

  // 图片数量超限提示贴近图片区展示，其余失败原因统一提到编辑区首行，避免长正文下必须滚到底才能看到。
  const visibleError = computed(() => options.errorMessage.value.startsWith('最多只能添加') ? '' : options.errorMessage.value);
  function dismissPublishError() {
    options.errorMessage.value = '';
  }

  async function uploadArticleImage(image: PublishImage): Promise<string> {
    if (image.url) return image.url;
    if (!image.file) throw new Error('图文中有图片尚未准备好，请重新选择');
    const bytes = new Uint8Array(await image.file.arrayBuffer());
    const liveVideo = image.liveEnabled && image.liveVideo ? new Uint8Array(await image.liveVideo.arrayBuffer()) : undefined;
    const result = await CoolapkTauriAPI.uploadImage(bytes, image.file.name, image.file.type || 'image/jpeg', 'feed', undefined, liveVideo, image.hdr || 0);
    image.url = resolveUploadedUrl(result?.data);
    uploadedCount.value += 1;
    return image.url;
  }

  function buildFinalMessage(): string {
    const base = options.message.value.trim();
    if (options.isEditMode.value) return options.message.value;
    if (
      settingsStore.settings.publishDeviceSignature
      && settingsStore.settings.deviceSignature
      && base.length > 0
    ) {
      return `${base}\n来自 ${settingsStore.settings.deviceSignature.trim()}`;
    }
    return base;
  }

  async function confirmSecondHandAgreement(): Promise<boolean> {
    const agreement = await CoolapkTauriAPI.secondHandAgreement('check');
    if (!agreement?.data?.needsAcceptance) return true;
    const details = await CoolapkTauriAPI.secondHandAgreement('detail');
    const agreementMessage = typeof details?.data === 'string' ? htmlToPlainText(details.data, true).trim() : '';
    if (!agreementMessage) throw new Error('酷安未返回二手交易协议，请稍后重试');
    const confirmed = await requestConfirmation({ title: '二手交易协议', message: agreementMessage, confirmText: '同意并发布' });
    if (!confirmed) return false;
    if (options.session.draftAccount !== String(authStore.user?.uid || 'guest')) throw new Error('账号已切换，已停止发布');
    await CoolapkTauriAPI.secondHandAgreement('accept');
    return true;
  }

  async function handlePublish() {
    // 设备指引弹窗覆盖期间不接受发布操作，避免在被遮挡的发布页上重复提交。
    if (shuzilmGuideState.visible) return;
    if (!options.canPublish.value || options.submitting.value || options.processingMedia.value || options.editLoading.value || options.editLoadError.value) return;
    if ((options.publishMode.value === 'article' || options.isQuestion.value || options.isVote.value || options.isSecondHand.value) && !authStore.isLoggedIn) {
      await options.closePublish();
      if (!appStore.isPublishOpen) authStore.openLoginModal();
      return;
    }
    const articleImages = [options.articleState.value.cover, ...options.articleState.value.blocks.filter((block) => block.type === 'image').map((block) => block.image)].filter((image): image is PublishImage => !!image);
    const selectedImages = options.publishMode.value === 'article' ? articleImages : options.images.value;
    if (selectedImages.some(image => image.liveEnabled && !image.liveVideo)) {
      options.errorMessage.value = '实况照片缺少原始动态文件，请同时选择原片及对应 MOV，或选择仅静态照片';
      return;
    }
    const missingImage = selectedImages.findIndex(image => !image.url && !image.file);
    if (missingImage >= 0) {
      options.errorMessage.value = `第 ${missingImage + 1} 张图片缺少图片数据，请移除后重新选择该图片`;
      return;
    }
    if (options.session.draftAccount !== String(authStore.user?.uid || 'guest')) {
      options.errorMessage.value = '账号已切换，请重新打开发帖页';
      return;
    }

    if (!options.isEditMode.value && !options.isQuestion.value && !options.isVote.value && !options.isSecondHand.value) {
      const validation = validateProductPublish(options.publishTarget.value, options.productOptions.value, options.publishMode.value === 'article' ? articleImages.length : options.images.value.length);
      if (validation) { options.errorMessage.value = validation; return; }
    }

    const proceedPublish = async () => {
      if (options.submitting.value) return;
      const publishRevision = options.session.openRevision;
      const owner = String(authStore.user?.uid || 'guest');
      options.submitting.value = true;
      imageUploadTotal.value = options.uploadableImageCount.value;
      uploadedCount.value = 0;
      options.errorMessage.value = '';
      try {
        // 查询设备 ID 期间也保持发布按钮锁定，避免重复上传和发布。
        if (!options.isEditMode.value && !settingsStore.settings.deviceFingerprint.deviceId?.trim() && !(await hasActiveShuzilmDeviceId())) {
          openShuzilmGuide({ reason: 'missing_id', onConfirmContinue: () => { void proceedPublish(); } });
          return;
        }
        if (options.isSecondHand.value && !(await confirmSecondHandAgreement())) return;
        if (!options.isEditMode.value && options.publishMode.value === 'article') {
          if (owner === 'guest' || owner !== options.session.draftAccount) throw new Error('账号已切换，已停止发布');
          checkingArticle.value = true;
          const check = await CoolapkTauriAPI.checkArticleToFeed(buildArticlePreflightMessage(options.articleState.value), options.publishTarget.value?.type === 'apk', owner);
          checkingArticle.value = false;
          if (publishRevision !== options.session.openRevision || !appStore.isPublishOpen) return;
          if (check?.code !== 200) throw new Error(check?.message || '无法检查图文内容，请稍后重试');
          const converts = check.data?.isArticleToFeed;
          if (![true, false, 'true', 'false', 1, 0, '1', '0'].includes(converts)) throw new Error('酷安未返回图文发布类型，请稍后重试');
          if ([true, 'true', 1, '1'].includes(converts)) {
            const confirmed = await requestConfirmation({ title: '内容过少', message: '当前图文内容较少，发布后会变为普通动态。你可以返回修改，补充图片或文字。', confirmText: '发布动态', cancelText: '返回修改' });
            if (!confirmed) return;
          }
          if (publishRevision !== options.session.openRevision || !appStore.isPublishOpen) return;
          if (owner !== String(authStore.user?.uid || 'guest')) throw new Error('账号已切换，已停止发布');
        }
        options.uploadingImages.value = options.uploadableImageCount.value > 0;
        let pic = '';
        let requestMessage = '';
        let articleCoverUrl = '';
        let articleImageUrls: Record<string, string> = {};
        if (options.publishMode.value !== 'article' && options.videoAttachment.value && !options.videoAttachment.value.mediaUrl) {
          options.uploadingVideo.value = true;
          const video = options.videoAttachment.value;
          const result = await CoolapkTauriAPI.uploadPublishVideo(new Uint8Array(await video.file.arrayBuffer()), video.file.name, new Uint8Array(await video.cover.arrayBuffer()), video.duration);
          if (!result?.data?.mediaUrl || !result?.data?.mediaInfo) throw new Error(result?.message || '视频上传未返回结果');
          video.mediaUrl = result.data.mediaUrl;
          video.mediaInfo = result.data.mediaInfo;
          options.uploadingVideo.value = false;
        }
        if (options.publishMode.value === 'article') {
          articleImageUrls = {};
          if (options.articleState.value.cover) articleCoverUrl = await uploadArticleImage(options.articleState.value.cover);
          for (const block of options.articleState.value.blocks) {
            if (block.type === 'image') articleImageUrls[block.id] = await uploadArticleImage(block.image);
          }
          requestMessage = buildPublishArticleMessage(options.articleState.value, { cover: articleCoverUrl || null, images: articleImageUrls });
        } else if (options.images.value.length > 0) {
          const urls: string[] = [];
          for (const img of options.images.value) {
            if (img.url) { urls.push(img.url); continue; }
            if (img.file) {
              const bytes = new Uint8Array(await img.file.arrayBuffer());
              const contentType = img.file.type || 'image/jpeg';
              const video = img.liveEnabled && img.liveVideo ? new Uint8Array(await img.liveVideo.arrayBuffer()) : undefined;
              const res = await CoolapkTauriAPI.uploadImage(bytes, img.file.name, contentType, 'feed', undefined, video, img.hdr || 0);
              img.url = resolveUploadedUrl(res?.data);
              urls.push(img.url);
              uploadedCount.value += 1;
            }
          }
          pic = urls.join(',');
          requestMessage = buildFinalMessage();
        } else {
          requestMessage = buildFinalMessage();
        }

        const executeCreate = async (postToken?: string) => {
          if (options.session.draftAccount !== String(authStore.user?.uid || 'guest')) throw new Error('账号已切换，已停止发布');
          if (appStore.editFeedTarget) {
            const editOptions: PublishOptions | undefined = options.publishMode.value === 'article'
              ? { htmlArticle: true, messageTitle: options.articleState.value.title, messageCover: articleCoverUrl }
              : undefined;
            return await CoolapkTauriAPI.updateFeed(String(appStore.editFeedTarget.id), requestMessage, pic, postToken, editOptions);
          }
          if (options.isSecondHand.value) {
            const listing = options.secondHandDraft.value;
            return await CoolapkTauriAPI.createFeed(requestMessage, pic || undefined, postToken, {
              secondHand: { ...listing, link: extractSecondHandUrl(listing.link) },
              includeDeviceModel: options.includeDeviceModel.value,
            });
          }
          if (options.isQuestion.value || options.isVote.value) {
            return await CoolapkTauriAPI.createFeed(requestMessage, pic || undefined, postToken, {
              ...(options.isVote.value ? { vote: options.votePayload.value } : { questionTitle: options.normalizedQuestionTitle.value }),
              includeDeviceModel: options.includeDeviceModel.value,
              ...(options.videoAttachment.value ? { mediaUrl: options.videoAttachment.value.mediaUrl, mediaInfo: options.videoAttachment.value.mediaInfo } : {}),
            });
          }
          const createOptions: PublishOptions = {
            targetType: options.publishTarget.value?.type || '',
            targetId: options.publishTarget.value?.id || '',
            visibleStatus: options.visibleStatus.value,
            ...(options.publishMode.value === 'article'
              ? { htmlArticle: true, messageTitle: options.articleState.value.title, messageCover: articleCoverUrl }
              : { largeCover: options.largeCover.value && !['3', '4'].includes(options.productOptions.value.subTypeId || '') }),
            ...options.productOptions.value,
            ...options.extraOptions.value,
            includeDeviceModel: options.includeDeviceModel.value,
            ...(options.publishMode.value === 'feed' && options.videoAttachment.value ? { mediaUrl: options.videoAttachment.value.mediaUrl, mediaInfo: options.videoAttachment.value.mediaInfo } : {}),
          };
          return await CoolapkTauriAPI.createFeed(requestMessage, pic || undefined, postToken, createOptions);
        };

        let res: any;
        try {
          res = await executeCreate();
        } catch (err: any) {
          const captchaParams = extractCaptchaParamsFromError(err);
          if (captchaParams?.captchaId) {
            const token = await verifyWithCaptcha(captchaParams.captchaId);
            res = await executeCreate(token);
          } else if (isRiskControlError(err)) {
            options.errorMessage.value = isWebBuild
              ? `酷安拒绝了本次${options.isEditMode.value ? '修改' : '发布'}请求，提示网络或设备环境异常。编辑内容已保留。`
              : `酷安服务端风控拦截（需官方设备认证），${options.isEditMode.value ? '修改' : '发布'}失败`;
            if (isWebBuild) return;
            openShuzilmGuide({
              reason: 'risk_controlled',
              message: '请求被酷安服务端拦截。请到设备信息设置粘贴手机官方酷安复制的设备日志，保存后重试。',
              onConfirmContinue: () => {
                options.errorMessage.value = '';
                void proceedPublish();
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
            const token = await verifyWithCaptcha(captchaParams.captchaId);
            res = await executeCreate(token);
          } else if (isRiskControlError(res)) {
            options.errorMessage.value = isWebBuild
              ? `酷安拒绝了本次${options.isEditMode.value ? '修改' : '发布'}请求，提示网络或设备环境异常。编辑内容已保留。`
              : `酷安服务端风控拦截（需官方设备认证），${options.isEditMode.value ? '修改' : '发布'}失败`;
            if (isWebBuild) return;
            openShuzilmGuide({
              reason: 'risk_controlled',
              message: '请求被酷安服务端拦截。请到设备信息设置粘贴手机官方酷安复制的设备日志，保存后重试。',
              onConfirmContinue: () => {
                options.errorMessage.value = '';
                void proceedPublish();
              },
            });
            return;
          }
        }

        if (res && res.code === 200) {
          if (appStore.editFeedTarget) {
            const updatedPictures = pic ? pic.split(',') : [];
            if (options.publishMode.value === 'article') {
              const articleSummary = options.articleState.value.blocks
                .flatMap((block) => block.type === 'text' && block.text.trim() ? [block.text] : [])
                .join('\n');
              Object.assign(appStore.editFeedTarget, {
                title: options.articleState.value.title,
                // Feed cards display the API's plain-text summary. Keep the serialized
                // ArticleModel in raw_output for article thumbnails and future editing.
                message: articleSummary,
                messageRawInput: requestMessage,
                message_raw_input: requestMessage,
                messageRawOutput: requestMessage,
                message_raw_output: requestMessage,
                messageTitle: options.articleState.value.title,
                message_title: options.articleState.value.title,
                messageCover: articleCoverUrl,
                message_cover: articleCoverUrl,
                isHtmlArticle: 1,
                is_html_article: 1,
                // FeedArticle thumbnails are sourced from ArticleModel.image entries,
                // not the ordinary feed pic array.
                pics: [],
                picArr: [],
                imageUriList: [],
                pic: '',
                isModified: 1,
              });
            } else {
              Object.assign(appStore.editFeedTarget, { message: buildFinalMessage(), messageRawInput: buildFinalMessage(), message_raw_output: buildFinalMessage(), pics: updatedPictures, picArr: updatedPictures, imageUriList: updatedPictures, pic, isModified: 1 });
            }
          } else {
            clearTimeout(options.session.draftTimer);
            options.session.draftTimer = undefined;
            await deleteFullPublishDraft(options.session.draftAccount, options.draftId.value);
            options.draftId.value = '';
          }
          const publishedId = (options.isQuestion.value || options.isVote.value || options.isSecondHand.value) ? res.data?.id : null;
          if (publishedId) {
            const location = options.isQuestion.value ? questionLocation(String(publishedId)) : { name: 'FeedDetail', params: { feedId: String(publishedId) } };
            showToast(`${options.publishModeLabel.value}已发布`, 'success');
            appStore.closePublish();
            void options.router.push(location);
            return;
          }
          options.message.value = '';
          options.images.value = [];
          options.clearVideo();
          options.articleState.value = emptyArticle();
          // 给用户明确反馈后延迟关闭
          options.errorMessage.value = '';
          const publishRevision = options.session.openRevision;
          if (options.session.successTipTimer) {
            clearTimeout(options.session.successTipTimer);
            options.session.successTipTimer = undefined;
          }
          if (options.session.successTipEl) {
            options.session.successTipEl.remove();
            options.session.successTipEl = undefined;
          }
          const successTip = document.createElement('div');
          successTip.className = 'publish-success-tip';
          successTip.textContent = options.isEditMode.value ? '修改成功！' : '发布成功！';
          document.body.appendChild(successTip);
          options.session.successTipEl = successTip;
          options.session.successTipTimer = setTimeout(() => {
            options.session.successTipTimer = undefined;
            if (options.session.successTipEl === successTip) options.session.successTipEl = undefined;
            successTip.remove();
          }, 1500);
          if (options.session.closePublishTimer) clearTimeout(options.session.closePublishTimer);
          options.session.closePublishTimer = setTimeout(() => {
            options.session.closePublishTimer = undefined;
            if (options.session.openRevision === publishRevision) {
              appStore.closePublish();
            }
          }, 600);
        } else {
          options.errorMessage.value = res?.message || `${options.isEditMode.value ? '修改' : '发布'}${options.publishModeLabel.value}失败`;
        }
      } catch (err: any) {
        options.errorMessage.value = typeof err === 'string' ? err : (err?.message || `${options.isEditMode.value ? '修改' : '发布'}${options.publishModeLabel.value}服务异常`);
        // 失败时保持弹窗打开并聚焦输入框，便于用户修改重试
        nextTick(() => options.messageInput.value?.focus());
      } finally {
        checkingArticle.value = false;
        options.uploadingImages.value = false;
        options.uploadingVideo.value = false;
        options.submitting.value = false;
      }
    };

    await proceedPublish();
  }

  return {
    uploadedCount,
    imageUploadTotal,
    checkingArticle,
    visibleError,
    dismissPublishError,
    handlePublish,
  };
}
