<template>
  <AppDialog
    :is-open="appStore.isPublishOpen && !shuzilmGuideState.visible"
    :keep-content="true"
    trigger-key="publish"
    :title="isEditMode ? (publishMode === 'article' ? '重新编辑图文' : '重新编辑动态') : publishMode === 'feed' ? '发布新动态' : publishModeLabel"
    :width="760"
    dialog-class="publish-dialog"
    @close="closePublish"
  >
    <template #header>
      <button type="button" class="publish-back" aria-label="返回" :disabled="submitting || savingDraft" @click="closePublish"><PublishIcon name="close" /></button>
      <div v-if="!isEditMode" class="header-mode-switch" role="tablist" aria-label="发布类型">
        <button
          type="button"
          role="tab"
          :aria-selected="publishMode === 'feed'"
          :class="{ 'is-selected': publishMode === 'feed' }"
          :disabled="submitting"
          @click="setPublishMode('feed')"
        >动态</button>
        <button
          type="button"
          role="tab"
          :aria-selected="publishMode === 'article'"
          :class="{ 'is-selected': publishMode === 'article' }"
          :disabled="submitting"
          @click="setPublishMode('article')"
        >图文</button>
        <button type="button" role="tab" :aria-selected="isQuestion" :class="{ 'is-selected': isQuestion }" :disabled="submitting" @click="setPublishMode('question')">提问</button>
        <button type="button" role="tab" :aria-selected="isVote" :class="{ 'is-selected': isVote }" :disabled="submitting" @click="setPublishMode('vote')">投票</button>
        <button type="button" role="tab" :aria-selected="isSecondHand" :class="{ 'is-selected': isSecondHand }" :disabled="submitting" @click="setPublishMode('secondHand')">二手</button>
      </div>
      <h3 v-else class="publish-title">{{ publishMode === 'article' ? '重新编辑图文' : '重新编辑动态' }}</h3>
      <button v-if="!isEditMode" type="button" class="header-drafts" :disabled="submitting || savingDraft" @click="showDrafts = true">
        <i class="far fa-file-alt"></i> 草稿（{{ draftList.length }}）
      </button>
      <button v-if="publishMode === 'feed'" type="button" class="mobile-preview" @click="previewMode = !previewMode">{{ previewMode ? '编辑' : '预览' }}</button>
      <AppButton class="mobile-publish" variant="primary" :disabled="editLoading || !!editLoadError || processingMedia || !canPublish || submitting" :loading="submitting" @click="handlePublish">{{ isEditMode ? '保存' : '发布' }}</AppButton>
    </template>
    <div class="publish-container">
      <div v-if="editLoading" class="panel-tip">正在读取可编辑动态...</div>
      <div v-else-if="editLoadError" class="error-tip"><i class="fas fa-exclamation-circle"></i> {{ editLoadError }}</div>
      <template v-else>
      <input ref="videoInputRef" type="file" accept="video/mp4,video/quicktime,.mp4,.mov" style="display:none" @change="handleVideoSelected" />
      <fieldset :disabled="submitting" class="publish-fields">
      <div class="publish-fields-layout">
      <PublishOptionSheet :is-open="showDrafts && !isEditMode" title="草稿箱" @close="showDrafts = false">
        <div class="draft-list"><div v-for="draft in draftList" :key="draft.id" class="draft-card"><button type="button" class="draft-open" @click="switchDraft(draft)"><span class="draft-title">{{ draft.title }}</span><span class="draft-meta">{{ publishModeLabels[draft.state.mode || 'feed'] }} · {{ draftImageCount(draft) }} 张图片 · {{ draft.state.target?.title || '未选择板块' }}</span></button><button type="button" class="draft-delete" :disabled="savingDraft" :aria-label="`删除草稿${draft.title}`" @click="removeDraft(draft.id)"><i class="far fa-trash-alt"></i></button></div><p v-if="!draftList.length" class="publish-picker-state">暂无草稿</p></div>
        <template #footer><button type="button" class="publish-confirm" :disabled="savingDraft" @click="newDraft">新建草稿</button></template>
      </PublishOptionSheet>
      <div class="publish-compose-scroll custom-scrollbar">
      <!-- 失败原因固定在编辑区首行悬浮，长正文或已滚动到底部时也能立刻看到。 -->
      <div v-if="visibleError" class="publish-error-banner" role="alert" aria-live="assertive">
        <i class="fas fa-exclamation-circle" aria-hidden="true"></i>
        <span class="publish-error-text">{{ visibleError }}</span>
        <button type="button" class="publish-error-dismiss" aria-label="关闭提示" @click="dismissPublishError"><i class="fas fa-times" aria-hidden="true"></i></button>
      </div>
      <!-- 关联板块与权限设置合并在顶部，方案1：发到哪里与谁能看并排一目了然 -->
      <div v-if="isQuestion" class="publish-question">
        <div class="question-title-row" :class="{ 'is-over-limit': questionTitleTooLong }">
          <input ref="questionTitleInput" v-model="questionTitle" type="text" maxlength="60" placeholder="你想问什么？" aria-label="问题标题" :aria-invalid="questionTitleTooLong" />
          <span class="question-count" :class="{ 'is-over-limit': questionTitleTooLong }">{{ normalizedQuestionTitle.length }} / {{ QUESTION_TITLE_LIMIT }}</span>
        </div>
        <p v-if="questionTitleTooLong" class="question-hint" role="alert"><i class="fas fa-exclamation-circle" aria-hidden="true"></i> 问题标题最多 60 个字符（含问号）</p>
        <div v-if="relatedQuestions.length" class="question-matches">
          <div class="question-matches-header">
            <span class="question-matches-title"><i class="far fa-question-circle" aria-hidden="true"></i> 相似问题</span>
            <span class="question-matches-sub">点击查看已有讨论</span>
          </div>
          <div class="question-matches-list">
            <a
              v-for="question in relatedQuestions"
              :key="question.id"
              class="question-match-item"
              :href="router.resolve(questionLocation(question.id)).href"
              @click.exact.prevent="viewRelatedQuestion(question.id)"
            >
              <span class="question-match-text">{{ question.title }}</span>
              <i class="fas fa-chevron-right question-match-arrow" aria-hidden="true"></i>
            </a>
          </div>
        </div>
      </div>
      <PublishVoteComposer v-if="isVote" ref="voteComposer" v-model="voteDraft" />
      <PublishSecondHandComposer v-if="isSecondHand" ref="secondHandComposer" :key="draftId" v-model="secondHandDraft" :has-images="images.length > 0" :active="appStore.isPublishOpen" @images="triggerImageUpload" />
      <div v-if="!isEditMode && !isQuestion && !isVote && !isSecondHand" class="publish-target-area">
        <div class="publish-target-header">
          <PublishTargetPicker ref="targetPicker" v-model="publishTarget" />
          <button type="button" class="publish-visibility" title="谁可以看" @click="showVisibility = true">
            <i :class="visibleStatus === 1 ? 'fas fa-globe-asia' : 'fas fa-lock'"></i>
            <span>{{ visibleStatus === 1 ? '所有人可见' : '仅自己可见' }}</span>
            <i class="fas fa-chevron-down visibility-arrow"></i>
          </button>
        </div>
        <PublishProductOptions v-if="publishTarget?.type === 'product_phone'" :target="publishTarget" v-model="productOptions" />
      </div>
      <PublishArticleComposer v-if="publishMode === 'article'" v-show="!previewMode" ref="articleComposer" :model-value="articleState" :disabled="submitting || processingMedia" @update:model-value="articleState = $event" />
      <div v-if="previewMode && publishMode === 'article'" class="publish-article-preview preview-box custom-scrollbar" v-html="articlePreviewHtml"></div>
      <div v-else-if="previewMode" class="preview-box custom-scrollbar">
        <div class="preview-content" v-html="previewHtml"></div>
        <div v-if="!message.trim()" class="preview-empty">输入内容后此处显示预览效果</div>
      </div>
      <div
        v-else
        ref="messageInput"
        :contenteditable="!submitting"
        role="textbox"
        :aria-label="isQuestion ? '问题描述' : isVote ? '投票描述' : isSecondHand ? '商品描述' : '动态内容'"
        aria-multiline="true"
        :data-placeholder="isQuestion ? '补充问题描述（选填）' : isVote ? '补充投票描述（选填）' : isSecondHand ? '描述商品成色、配件和交易方式' : '分享这一刻的酷搞感受，与酷友讨论数码生活...'"
        class="publish-textarea custom-scrollbar"
        @input="handleEditorInput"
        @keydown="handleEditorKeydown"
        @keyup="syncTopicTriggerOnCaret"
        @mouseup="syncTopicTriggerOnCaret"
        @paste="handleEditorPaste"
        @copy="handleEditorCopy"
        @cut="handleEditorCut"
        @compositionend="syncEditor"
      ></div>

      <div v-if="publishMode !== 'article' && videoAttachment" class="publish-video-preview"><video :src="videoAttachment.preview" :poster="videoAttachment.coverPreview" controls preload="metadata"></video><button type="button" aria-label="移除视频" :disabled="submitting" @click="clearVideo"><i class="fas fa-times"></i></button><p v-if="uploadingVideo">正在上传视频…</p></div>
      <div v-if="errorMessage.startsWith('最多只能添加')" class="publish-image-limit-tip"><i class="fas fa-exclamation-circle"></i> {{ errorMessage }}</div>
      <div v-if="publishMode !== 'article' && images.length > 0" class="publish-media-area">
        <div v-if="!isEditMode && !isQuestion && !isVote && !isSecondHand && !['3', '4'].includes(productOptions.subTypeId || '')" class="publish-cover-mode" role="group" aria-label="图片展示模式">
          <span class="publish-cover-mode-indicator" :class="{ 'is-large-cover': largeCover }" aria-hidden="true"></span>
          <button type="button" :class="{ 'is-selected': largeCover }" :aria-pressed="largeCover" :disabled="submitting" @click="largeCover = true">大封面</button>
          <button type="button" :class="{ 'is-selected': !largeCover }" :aria-pressed="!largeCover" :disabled="submitting" @click="largeCover = false">九宫格</button>
        </div>
        <TransitionGroup name="publish-image" tag="div" class="publish-media-preview" :class="{ 'large-cover-mode': largeCover }">
        <div v-for="(img, i) in images" :key="imageDragKey(img)" :data-image-key="imageDragKey(img)" class="media-item" :class="{ 'is-dragging': dragImageIndex === i }">
          <div class="media-thumb" @pointerdown="beginImageDrag($event, i)" @dragstart.prevent>
            <AppImage :src="img.preview" alt="动态图片" image-class="media-thumb-image" :draggable="false" />
            <button class="remove-img" :disabled="submitting" aria-label="移除图片" @click="removeImage(i)"><i class="fas fa-times"></i></button>
          </div>
          <label v-if="img.liveVideo || img.liveIdentifier" class="live-photo-mode"><select :value="img.liveEnabled ? 'live' : 'still'" :disabled="submitting" aria-label="实况上传方式" @change="img.liveEnabled = ($event.target as HTMLSelectElement).value === 'live'; img.url = undefined"><option value="live">上传实况</option><option value="still">仅静态照片</option></select></label>
          <span v-if="img.liveIdentifier && !img.liveVideo && img.liveEnabled" class="live-photo-missing">缺少原始 MOV</span>
        </div>
        <div v-if="uploadingImages" key="upload-tip" class="upload-tip">
          <i class="fas fa-circle-notch fa-spin"></i> 正在上传图片 {{ uploadedCount }}/{{ imageUploadTotal }}...
        </div>
        </TransitionGroup>
      </div>
      <input
        v-if="publishMode !== 'article'"
        ref="imageInputRef"
        type="file"
        accept="image/*,.heic,.heif,.mov,.mp4"
        multiple
        style="display: none"
        @change="handleImageSelected"
      />

      <div class="publish-settings">
      <PublishExtras ref="extrasPicker" v-if="!isEditMode" :uid="currentDraftAccount()" v-model="extraOptions" :attachment-title="attachmentTitle" @attachment-title="attachmentTitle = $event" />
      <!-- 官方仅自己可见使用 publish_status=1，不能直接把 -1 写到请求表单。 -->
      <PublishOptionSheet :is-open="showVisibility" title="谁可以看" @close="showVisibility = false"><button v-for="choice in visibilityChoices" :key="choice.value" type="button" class="publish-choice" :class="{ 'is-selected': visibleStatus === choice.value }" @click="visibleStatus = choice.value; showVisibility = false"><i :class="choice.icon"></i><span>{{ choice.title }}</span><i :class="visibleStatus === choice.value ? 'fas fa-check-circle' : 'far fa-circle'"></i></button></PublishOptionSheet>
      </div>
      <!-- 打开发布框时会自动恢复最近一份草稿：明确告知，避免看着像“暂存区没刷新”。 -->
      <div v-if="restoredDraftNotice" class="draft-restored-tip" role="status">
        <i class="fas fa-history" aria-hidden="true"></i>
        <span>已恢复到上次未发布的草稿</span>
        <button type="button" class="draft-restored-action" :disabled="savingDraft || submitting" @click="newDraft">改发新内容</button>
      </div>
      </div>
      <!-- APK submit_feed_v8 的推荐区与工具区固定在编辑区底部。 -->
      <div class="publish-bottom-area">
      <!-- 输入「#」后就地展开话题联想：不跳页、选中即插入，候选条数随可用高度变化。 -->
      <div ref="topicSuggestAnchor" class="topic-suggest-anchor">
        <PublishTopicSuggestions
          v-if="showTopicSuggest && !previewMode"
          ref="topicSuggestRef"
          :uid="currentDraftAccount()"
          :query="topicQuery"
          :max-items="topicSuggestLimit"
          :max-height="topicSuggestMaxHeight"
          @select="selectPublishTopic"
          @more="openFullTopicPicker"
        />
      </div>
      <PublishTopicRecommendations :node-type="publishTarget?.type === 'tag' || publishTarget?.type === 'phone' ? '3' : publishTarget?.type === 'apk' ? '1' : publishTarget?.type === 'product_phone' ? '7' : '0'" :node-name="publishTarget?.title || ''" :uid="currentDraftAccount()" :text="topicSourceText" :cursor="topicInsertOffset" :refresh="topicRefresh" @select="insertRecommendedTopic" />

      <!-- 分类表情面板 -->
      <div v-if="showEmojiPanel" class="emoji-panel custom-scrollbar"><EmojiPanel :key="publishMode" :disabled="submitting || processingMedia" :selected-urls="selectedFavoriteUrls" @select="insertEmoji" @picture="selectFavoritePicture" /></div>

      <!-- 话题选择器保留正文光标，选择后替换正在输入的井号片段。 -->
      <PublishTopicPicker v-if="showTopicPanel" :uid="currentDraftAccount()" :initial-query="topicQuery" @select="selectPublishTopic" @close="closeTopicPanels" />
      <PublishMentionPicker v-if="showMentionPanel" :uid="currentDraftAccount()" :initial-query="mentionQuery" @select="selectMentionUsers" @close="showMentionPanel = false" />

      <div class="publish-toolbar">
        <div class="toolbar-tools">
          <button
            class="tool-btn"
            :class="{ 'is-active': showEmojiPanel }"
            title="插入表情"
            @mousedown.prevent
            @click="toggleEmojiPanel"
          >
            <PublishIcon name="emotion" /> <span>表情</span>
          </button>
          <button class="tool-btn" :disabled="publishMode !== 'article' && !!videoAttachment" :title="canAttachVideo ? '添加图片或视频' : '添加图片'" @click="triggerImageUpload"><PublishIcon name="photo" /> <span>图片</span></button>
          <button class="tool-btn" title="@酷友" @mousedown.prevent @click="insertAtMention"><PublishIcon name="mention" /> <span>提醒</span></button>
          <button
            class="tool-btn"
            :class="{ 'is-active': showTopicPanel }"
            title="插入话题"
            @mousedown.prevent
            @click="toggleTopicPanel"
          >
            <PublishIcon name="topic" /> <span>话题</span>
          </button>

          <button v-if="!isEditMode && !isQuestion && !isVote && !isSecondHand" class="tool-btn" title="添加应用" @click="targetPicker?.openPicker('apk')"><PublishIcon name="app" /><span>应用</span></button>
          <button v-if="!isEditMode && !isQuestion && !isVote && !isSecondHand" class="tool-btn" title="添加好物" @click="extrasPicker?.openGoods()"><PublishIcon name="goods" /><span>好物</span></button>
          <button class="tool-btn" title="更多" :aria-expanded="showMore" aria-controls="publish-more-panel" @click="toggleMorePanel"><PublishIcon name="more" /><span>更多</span></button>
          <button v-if="publishMode === 'article'" class="tool-btn article-preview-toggle" :title="previewMode ? '返回编辑' : '预览效果'" :aria-label="previewMode ? '返回编辑' : '预览效果'" @click="previewMode = !previewMode">
            <PublishIcon name="eye" /> <span>{{ previewMode ? '编辑' : '预览' }}</span>
          </button>
          <button v-else-if="publishMode === 'feed'" class="tool-btn desktop-preview" title="预览效果" @click="previewMode = !previewMode">
            <PublishIcon name="eye" /> <span>{{ previewMode ? '编辑' : '预览' }}</span>
          </button>
        </div>
        <span class="word-count" :class="{ 'is-over-limit': publishMode === 'article' && (articleBodyLength > 12000 || articleEmojiCount > 100) }"><template v-if="publishMode === 'article'">{{ articleBodyLength }} / 12,000 字 · 特殊表情 {{ articleEmojiCount }} / 100</template><template v-else>{{ message.length }} / 1000</template></span>
      </div>
      <!-- APK 的更多区域使用图标网格，在工具栏下方展开。 -->
      <div v-if="showMore" id="publish-more-panel" class="publish-more-grid" aria-label="更多发布选项">
        <button v-if="!isEditMode" type="button" class="mobile-device-option" role="switch" aria-label="发动态时附带型号" :aria-checked="includeDeviceModel" :class="{ 'is-active': includeDeviceModel }" :disabled="submitting" @click="includeDeviceModel = !includeDeviceModel"><span class="more-icon"><i class="fas fa-mobile-alt"></i></span><span>附带型号</span><small>{{ includeDeviceModel ? '已开启' : '已关闭' }}</small></button>
        <button v-if="canAttachVideo" type="button" :disabled="processingMedia" @click="openVideoPicker"><span class="more-icon"><i class="fas fa-video"></i></span><span>视频</span></button>
        <button v-if="!isEditMode && !isQuestion && !isVote && !isSecondHand" type="button" @click="showMore = false; extrasPicker?.openDeclaration()"><span class="more-icon"><i class="far fa-file-alt"></i></span><span>内容声明</span></button>
        <button v-if="!isEditMode && !isQuestion && !isVote && !isSecondHand && extrasPicker?.hasDyhs" type="button" @click="showMore = false; extrasPicker?.openDyh()"><span class="more-icon"><i class="far fa-newspaper"></i></span><span>订阅号</span></button>
        <button type="button" @click="showMore = false; showDrafts = true"><span class="more-icon"><i class="far fa-save"></i></span><span>草稿箱</span></button>
        <button v-if="publishMode === 'feed'" type="button" @click="showMore = false; previewMode = !previewMode"><span class="more-icon"><PublishIcon name="eye" /></span><span>{{ previewMode ? '返回编辑' : '预览' }}</span></button>
        <p v-if="videoPickerHint" class="publish-more-hint">{{ videoPickerHint }}</p>
      </div>
      </div>
      </div>
      </fieldset>
      </template>
    </div>

    <template #footer>
      <div class="footer-actions">
        <button v-if="!isEditMode" type="button" class="publish-device-option" role="switch" aria-label="发动态时附带型号" :aria-checked="includeDeviceModel" :class="{ 'is-active': includeDeviceModel }" :disabled="submitting" @click="includeDeviceModel = !includeDeviceModel"><i class="fas fa-mobile-alt" aria-hidden="true"></i><span>附带型号</span><span class="device-switch-track" aria-hidden="true"></span></button>
        <span v-if="savingDraft" class="publish-saving-tip" role="status">正在保存草稿…</span>
        <span v-if="checkingArticle" class="publish-saving-tip" role="status">正在检查图文内容…</span>
        <AppButton variant="ghost" :disabled="submitting || savingDraft" @click="closePublish">取消</AppButton>
        <AppButton
          variant="primary"
          :disabled="editLoading || !!editLoadError || processingMedia || !canPublish || submitting"
          :loading="submitting"
          @click="handlePublish"
        >
          {{ isEditMode ? '保存修改' : '立即发布' }}
        </AppButton>
      </div>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import type { PublishVideo } from '../../utils/publishVideo';
import { ref, computed, onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';
import { normalizeQuestionTitle, QUESTION_TITLE_LIMIT } from '../../utils/question';
import { useAppStore } from '../../stores/app';
import { useAuthStore } from '../../stores/auth';
import EmojiPanel from '../common/EmojiPanel.vue';
import { renderCoolapkRichText } from '../../utils/richText';
import { shuzilmGuideState } from '../../utils/shuzilmDeviceGuide';
import PublishIcon from './PublishIcon.vue';
import PublishOptionSheet from './PublishOptionSheet.vue';
import '../../styles/publish.css';
import PublishTopicPicker from './PublishTopicPicker.vue';
import PublishTopicSuggestions from './PublishTopicSuggestions.vue';
import PublishTargetPicker from './PublishTargetPicker.vue';
import PublishExtras from './PublishExtras.vue';
import type { PublishMode, PublishTarget, PublishOptions, PublishVote } from '../../types/publish';
import PublishProductOptions from './PublishProductOptions.vue';
import type { PublishImage } from '../../utils/publishMedia';
import PublishMentionPicker from './PublishMentionPicker.vue';
import PublishTopicRecommendations from './PublishTopicRecommendations.vue';
import AppDialog from '../common/AppDialog.vue';
import AppButton from '../common/AppButton.vue';
import AppImage from '../common/AppImage.vue';
import PublishArticleComposer from './PublishArticleComposer.vue';
import PublishVoteComposer from './PublishVoteComposer.vue';
import PublishSecondHandComposer from './PublishSecondHandComposer.vue';
import { emptySecondHand, extractSecondHandUrl, isValidSecondHandPrice } from '../../utils/secondHandPublish';
import { hasPublishableArticleText, type PublishArticleState } from '../../utils/publishArticle';
import { renderPublishArticlePreview } from '../../utils/publishArticleMarkdown';
import { emojiCount, usePublishRichEditor } from './publish/usePublishRichEditor';
import { usePublishMediaManager } from './publish/usePublishMediaManager';
import {
  PUBLISH_MODE_LABELS,
  VISIBILITY_CHOICES,
  draftImageCount,
  emptyArticle,
  emptyVote,
  questionLocation,
  usePublishDraftManager,
  type PublishSessionState,
} from './publish/usePublishDraftManager';
import { usePublishSubmission } from './publish/usePublishSubmission';

const appStore = useAppStore();
const router = useRouter();
const authStore = useAuthStore();

const message = ref('');
const images = ref<PublishImage[]>([]);
const videoAttachment = ref<PublishVideo>();
const publishMode = ref<PublishMode>('feed');
const isQuestion = computed(() => publishMode.value === 'question');
const isVote = computed(() => publishMode.value === 'vote');
const isSecondHand = computed(() => publishMode.value === 'secondHand');
const secondHandComposer = ref<InstanceType<typeof PublishSecondHandComposer> | null>(null);
const secondHandDraft = ref(emptySecondHand());
const canPublishSecondHand = computed(() => {
  const listing = secondHandDraft.value;
  return !!(listing.title.trim() && listing.categoryId && (listing.city || listing.country))
    && images.value.length > 0
    && (listing.dealType === 1 && !listing.link.trim() || !!extractSecondHandUrl(listing.link))
    && isValidSecondHandPrice(listing.price, listing.priceType);
});
const publishModeLabels = PUBLISH_MODE_LABELS;
const publishModeLabel = computed(() => publishModeLabels[publishMode.value]);

const voteComposer = ref<InstanceType<typeof PublishVoteComposer> | null>(null);
const voteDraft = ref<PublishVote>(emptyVote());
const votePayload = computed<PublishVote>(() => {
  const vote = voteDraft.value;
  const options = vote.type === 0 ? vote.options.slice(0, 2) : vote.options;
  return { ...vote, title: vote.title.trim(), options: options.map(option => option.trim()) };
});
const canPublishVote = computed(() => {
  const vote = votePayload.value;
  const limit = vote.type === 0 ? 10 : 20;
  return vote.title.length > 0 && vote.title.length <= 50
    && vote.options.every(option => option.length > 0 && option.length <= limit)
    && new Set(vote.options).size === vote.options.length;
});

const questionTitle = ref('');
const questionTitleInput = ref<HTMLInputElement | null>(null);
const normalizedQuestionTitle = computed(() => normalizeQuestionTitle(questionTitle.value));
const questionTitleTooLong = computed(() => normalizedQuestionTitle.value.length > QUESTION_TITLE_LIMIT);

const articleState = ref<PublishArticleState>(emptyArticle());
const selectedFavoriteUrls = computed(() => (publishMode.value === 'article'
  ? articleState.value.blocks.flatMap(block => block.type === 'image' ? [block.image] : [])
  : images.value).flatMap(image => image.url ? [image.url] : []));
const articleComposer = ref<InstanceType<typeof PublishArticleComposer> | null>(null);
const articleBodyLength = computed(() => articleState.value.blocks.reduce((count, block) => count + (block.type === 'text' ? block.text.length : 0), 0));
const articleEmojiCount = computed(() => articleState.value.blocks.reduce((count, block) => count + (block.type === 'text' ? emojiCount(block.text) : 0), 0));
const topicSourceText = computed(() => publishMode.value === 'article'
  ? articleState.value.blocks.filter((block) => block.type === 'text').map((block) => block.text).join('\n')
  : message.value);
const topicSeedText = ref('');
const hasNewText = computed(() => topicSourceText.value.trim() !== topicSeedText.value.trim());
const canPublish = computed(() => publishMode.value === 'article'
  ? !articleComposer.value?.isPreparing() && !!articleState.value.title.trim() && articleBodyLength.value <= 12000 && articleEmojiCount.value <= 100 && hasNewText.value && hasPublishableArticleText(articleState.value)
  : isQuestion.value
    ? !!normalizedQuestionTitle.value && !questionTitleTooLong.value && message.value.length <= 1000
    : isVote.value ? canPublishVote.value && message.value.length <= 1000
    : isSecondHand.value ? canPublishSecondHand.value && message.value.length <= 1000
    : (!!message.value.trim() && hasNewText.value) || images.value.length > 0 || !!videoAttachment.value);
const uploadableImageCount = computed(() => publishMode.value === 'article'
  ? [articleState.value.cover, ...articleState.value.blocks.filter((block) => block.type === 'image').map((block) => block.image)].filter((image) => !!image?.file && !image.url).length
  : images.value.filter((image) => !!image.file && !image.url).length);

const publishTarget = ref<PublishTarget | null>(null);
const productOptions = ref<PublishOptions>({});
const extraOptions = ref<PublishOptions>({ originalType: 0, extraUrl: '', dyhId: '' });
const defaultIncludeDeviceModel = ref(true);
const includeDeviceModel = computed({
  get: () => extraOptions.value.includeDeviceModel ?? defaultIncludeDeviceModel.value,
  set: (value: boolean) => { extraOptions.value = { ...extraOptions.value, includeDeviceModel: value }; },
});
const attachmentTitle = ref('');
const targetPicker = ref<InstanceType<typeof PublishTargetPicker> | null>(null);
const extrasPicker = ref<InstanceType<typeof PublishExtras> | null>(null);
const showMore = ref(false);
const visibleStatus = ref<1 | -1>(1);
const showVisibility = ref(false);
const visibilityChoices = VISIBILITY_CHOICES;
const largeCover = ref(false);
const processingMedia = ref(false);
const uploadingVideo = ref(false);
const uploadingImages = ref(false);
const submitting = ref(false);
const errorMessage = ref('');
const previewMode = ref(false);
const isEditMode = computed(() => !!appStore.editFeedTarget);
const canAttachVideo = computed(() => !isEditMode.value && !isSecondHand.value && publishMode.value !== 'article');
const messageInput = ref<HTMLDivElement | null>(null);

const session: PublishSessionState = {
  openRevision: 0,
  draftAccount: '',
  draftTimer: undefined,
};

const {
  dragImageIndex,
  videoInputRef,
  imageInputRef,
  videoPickerHint,
  clearVideo,
  openVideoPicker,
  triggerImageUpload,
  handleVideoSelected,
  handleImageSelected,
  imageDragKey,
  beginImageDrag,
  finishImageDrag,
  removeImage,
} = usePublishMediaManager({
  isPublishOpen: () => appStore.isPublishOpen,
  getOpenRevision: () => session.openRevision,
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
});

const {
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
} = usePublishRichEditor({
  isPublishOpen: () => appStore.isPublishOpen,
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
});

const {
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
} = usePublishDraftManager({
  router,
  session,
  publishMode,
  isQuestion,
  isVote,
  isSecondHand,
  isEditMode,
  questionTitle,
  questionTitleTooLong,
  voteDraft,
  secondHandDraft,
  articleState,
  message,
  images,
  videoAttachment,
  topicSeedText,
  publishTarget,
  productOptions,
  visibleStatus,
  largeCover,
  extraOptions,
  defaultIncludeDeviceModel,
  attachmentTitle,
  showMore,
  showVisibility,
  previewMode,
  submitting,
  processingMedia,
  uploadingImages,
  uploadingVideo,
  errorMessage,
  videoPickerHint,
  showEmojiPanel,
  showMentionPanel,
  mentionTriggerStart,
  messageInput,
  questionTitleInput,
  voteComposer,
  secondHandComposer,
  renderEditor,
  closeTopicPanels,
  cleanupTopicSuggestListeners,
  clearVideo,
  finishImageDrag,
});

const {
  uploadedCount,
  imageUploadTotal,
  checkingArticle,
  visibleError,
  dismissPublishError,
  handlePublish,
} = usePublishSubmission({
  router,
  session,
  publishMode,
  publishModeLabel,
  isEditMode,
  isQuestion,
  isVote,
  isSecondHand,
  canPublish,
  uploadableImageCount,
  normalizedQuestionTitle,
  votePayload,
  secondHandDraft,
  articleState,
  message,
  images,
  videoAttachment,
  publishTarget,
  productOptions,
  extraOptions,
  includeDeviceModel,
  visibleStatus,
  largeCover,
  submitting,
  processingMedia,
  uploadingImages,
  uploadingVideo,
  editLoading,
  editLoadError,
  errorMessage,
  draftId,
  messageInput,
  closePublish,
  clearVideo,
});

const previewHtml = computed(() => {
  // 预览统一走安全化渲染（先 sanitize 再渲染酷安表情），
  // 与正文实际展示逻辑一致，防止预览阶段注入 HTML
  return renderCoolapkRichText(message.value);
});
const articlePreviewHtml = computed(() => renderPublishArticlePreview(articleState.value));

onBeforeUnmount(cleanupDraftOnUnmount);
</script>

<style scoped>
.publish-device-option { display: inline-flex; align-items: center; gap: 8px; margin-right: auto; padding: 8px 10px; border: 1px solid var(--border-light); border-radius: 20px; background: var(--bg-primary); color: var(--text-secondary); font-size: 12px; cursor: pointer; }
.publish-device-option.is-active { color: var(--brand-primary); }
.publish-device-option:focus-visible { outline: 2px solid var(--brand-primary); outline-offset: 3px; }
.publish-device-option:disabled { opacity: .5; cursor: not-allowed; }
.device-switch-track { display: block; width: 28px; height: 16px; border-radius: 9px; background: var(--border); transition: background .15s; }
.device-switch-track::after { content: ''; display: block; width: 12px; height: 12px; margin: 2px; border-radius: 50%; background: white; box-shadow: 0 1px 3px rgb(0 0 0 / 15%); transition: transform .15s; }
.is-active .device-switch-track { background: var(--brand-primary); }
.is-active .device-switch-track::after { transform: translateX(12px); }
.publish-more-grid > .mobile-device-option { display: none; }
.mobile-device-option small { font-size: 10px; color: var(--text-tertiary); }
.mobile-device-option.is-active, .mobile-device-option.is-active small { color: var(--brand-primary); }
@media (max-width: 600px) { .publish-more-grid > .mobile-device-option { display: flex; } }
.publish-visibility { display: flex; gap: 8px; align-items: center; margin-top: 10px; color: var(--text-secondary); font-size: var(--font-size-sub); }
.publish-visibility select { padding: 6px; background: var(--surface); color: var(--text-primary); border: 1px solid var(--border); border-radius: var(--radius-control); }

.draft-tools { display: flex; gap: 10px; align-items: center; margin-bottom: 10px; font-size: var(--font-size-caption); color: var(--text-secondary); }
.draft-tools button, .draft-list button { color: var(--brand-primary); }
.draft-list { max-height: 180px; overflow: auto; padding: 8px; border: 1px solid var(--border); margin-bottom: 10px; }
.draft-list > div { display: flex; justify-content: space-between; gap: 10px; margin: 8px 0; }

.publish-container {
  display: flex;
  flex-direction: column;
}

.publish-textarea {
  width: 100%;
  border: none;
  min-height: 140px;
  max-height: 220px;
  overflow-y: auto;
  outline: none;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: var(--font-size-body);
  line-height: var(--line-height-body);
  color: var(--text-primary);
  background: transparent;
}

.publish-textarea:empty::before {
  content: attr(data-placeholder);
  color: var(--text-tertiary);
}

.publish-textarea :deep(.coolapk-emoji) {
  width: 24px;
  height: 24px;
  object-fit: contain;
  vertical-align: middle;
}

.publish-textarea :deep(.publish-topic) { color: var(--brand-primary); cursor: default; }
/* 话题结尾井号只存在于文本里：视觉上隐藏，删除时随整块一起移除。 */
.publish-textarea :deep(.publish-topic-tail) { display: none; }

.topic-suggest-anchor { position: relative; height: 0; z-index: 20; }

.preview-box {
  min-height: 140px;
  max-height: 220px;
  overflow-y: auto;
  font-size: var(--font-size-body);
  line-height: var(--line-height-body);
  color: var(--text-primary);
  background-color: var(--background);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: var(--space-3);
}

.preview-empty {
  color: var(--text-tertiary);
  font-size: var(--font-size-sub);
}

.publish-article-preview {
  max-height: min(62vh, 640px);
  padding: clamp(16px, 4vw, 28px);
  line-height: 1.75;
}

.publish-article-preview :deep(.article-preview-cover) {
  display: block;
  width: 100%;
  max-height: 360px;
  margin: 0 0 20px;
  border-radius: 10px;
  object-fit: cover;
}

.publish-article-preview :deep(.article-preview-title) {
  margin: 0 0 22px;
  color: var(--text-primary);
  font-size: 1.65em;
  font-weight: 700;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.publish-article-preview :deep(.article-preview-markdown) {
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.publish-article-preview :deep(.article-preview-heading-1) { font-size: 1.125em; font-weight: 700; }
.publish-article-preview :deep(.article-preview-heading-2),
.publish-article-preview :deep(.article-preview-heading-3) { font-weight: 700; }
.publish-article-preview :deep(.article-preview-markdown a) { color: var(--brand-primary); }
.publish-article-preview :deep(.article-preview-image) {
  display: block;
  max-width: 100%;
  max-height: 520px;
  margin: 18px auto;
  object-fit: contain;
  border-radius: 8px;
}
.publish-article-preview :deep(.article-preview-image-description) {
  margin: -10px 0 18px;
  color: var(--text-secondary);
  font-size: 14px;
  line-height: 1.6;
  overflow-wrap: anywhere;
  text-align: center;
  white-space: pre-wrap;
}
.publish-article-preview :deep(.article-preview-preserved) {
  margin: 12px 0;
  padding: 10px 12px;
  border: 1px dashed var(--border);
  border-radius: 8px;
  color: var(--text-tertiary);
  font-size: 13px;
}
.publish-article-preview :deep(.article-preview-empty) { color: var(--text-tertiary); }

.publish-media-preview {
  display: flex;
  gap: var(--space-2);
  margin-top: var(--space-3);
  flex-wrap: wrap;
}

.media-item { width: 90px; display: flex; flex-direction: column; gap: 4px; font-size: var(--font-size-caption); }
.media-controls { display: flex; gap: 6px; color: var(--brand-primary); }
.media-controls button:disabled { opacity: .4; }

.media-thumb {
  position: relative;
  width: 72px;
  height: 72px;
  border-radius: var(--radius-sm);
  overflow: hidden;
}

.media-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.media-thumb :deep(.app-image-container),
.media-thumb :deep(.app-image-container img) {
  width: 100%;
  height: 100%;
}

.remove-img {
  position: absolute;
  top: 2px;
  right: 2px;
  background: rgba(0, 0, 0, 0.6);
  color: #fff;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  font-size: 10px;
}

.remove-img:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.upload-tip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
  align-self: center;
}

.publish-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: var(--space-4);
  padding-top: var(--space-3);
  border-top: 1px solid var(--border-light);
}

.toolbar-tools {
  display: flex;
  gap: var(--space-3);
  flex-wrap: wrap;
}

.tool-btn {
  font-size: var(--font-size-sub);
  color: var(--text-secondary);
  display: flex;
  align-items: center;
  gap: 4px;
}

.tool-btn:hover,
.tool-btn.is-active {
  color: var(--brand-primary);
}

.word-count {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}

.emoji-panel {
  margin-bottom: 8px;
  margin-top: 4px;
  overflow: hidden;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-sm, 10px);
  padding: 0;
  background-color: var(--background);
  animation: panelSlideDown 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}

.emoji-section-title {
  font-size: 0.75rem;
  color: var(--text-tertiary);
  padding: 4px 4px 6px 4px;
  user-select: none;
  font-weight: 500;
  line-height: 1;
}

.emoji-section-title:not(:first-child) {
  margin-top: 8px;
}

.emoji-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(36px, 1fr));
  gap: 4px;
}

.emoji-grid-recent {
  margin-bottom: 2px;
}

.emoji-item {
  width: 36px;
  height: 36px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-xs);
  transition: background-color var(--duration-fast) var(--ease-default);
}

.emoji-item:hover {
  background-color: var(--surface-hover);
}

.emoji-item img {
  width: 28px;
  height: 28px;
  object-fit: contain;
}

.topic-panel {
  margin-top: var(--space-3);
  max-height: 150px;
  overflow-y: auto;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-control);
  padding: var(--space-3);
  background-color: var(--background);
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.topic-create { display: flex; width: 100%; gap: var(--space-2); }
.topic-create input { flex: 1; min-width: 0; padding: 8px 10px; border: 1px solid var(--border-light); border-radius: var(--radius-control); background: var(--surface); color: var(--text-primary); outline: none; }
.topic-create input:focus { border-color: var(--brand-primary); }
.topic-create button { flex: 0 0 auto; padding: 8px 12px; border-radius: var(--radius-control); background: var(--brand-primary); color: #fff; cursor: pointer; }
.topic-create button:disabled { opacity: .5; cursor: not-allowed; }
.topic-panel-label { width: 100%; color: var(--text-secondary); font-size: var(--font-size-caption); }

.panel-tip {
  width: 100%;
  text-align: center;
  padding: var(--space-3);
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}

.topic-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 5px 12px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border-light);
  background-color: var(--surface);
  color: var(--text-primary);
  font-size: 13px;
  cursor: pointer;
  transition: all var(--duration-fast) var(--ease-default);
  max-width: 220px;
}

.topic-item:hover {
  background-color: var(--brand-soft);
  border-color: var(--brand-primary);
  color: var(--brand-primary);
}

.topic-hash {
  font-size: 12px;
  color: var(--brand-primary);
}

.topic-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 550;
}

.error-tip {
  margin-top: var(--space-3);
  color: var(--danger);
  font-size: var(--font-size-caption);
}

/* 悬浮在正文首行：粘性定位保证滚动到正文中后仍然可见。 */
.publish-error-banner {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0 0 8px;
  padding: 9px 10px;
  border: 1px solid var(--border);
  border-left: 3px solid var(--danger);
  border-radius: var(--radius-control, 8px);
  background: var(--surface, #fff);
  box-shadow: var(--shadow-dropdown, 0 4px 16px rgba(0, 0, 0, 0.08));
  color: var(--danger);
  font-size: var(--font-size-caption);
  line-height: 1.5;
  animation: publishErrorIn 0.2s ease-out;
}
.publish-error-banner > i { margin-top: 2px; flex-shrink: 0; }
.publish-error-text { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.publish-error-dismiss {
  flex-shrink: 0;
  width: 22px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  color: var(--text-tertiary);
  font-size: 12px;
}
.publish-error-dismiss:hover { color: var(--text-primary); background: var(--surface-hover); }
@keyframes publishErrorIn {
  from { opacity: 0; transform: translateY(-6px); }
  to { opacity: 1; transform: translateY(0); }
}

.draft-restored-tip {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-top: var(--space-3);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md, 10px);
  background: var(--fill-2, rgba(127, 127, 127, 0.12));
  color: var(--text-secondary);
  font-size: var(--font-size-caption);
}

.draft-restored-action {
  margin-left: auto;
  padding: 0;
  border: none;
  background: none;
  color: var(--brand-primary);
  font-size: var(--font-size-caption);
  cursor: pointer;
}

.draft-restored-action:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>

<style>
.publish-success-tip {
  position: fixed;
  top: 20px;
  left: 50%;
  transform: translateX(-50%);
  background: var(--brand-primary, #10b981);
  color: #fff;
  padding: 10px 22px;
  border-radius: var(--radius-pill, 9999px);
  font-size: 14px;
  font-weight: 600;
  box-shadow: 0 6px 20px rgba(16, 185, 129, 0.35);
  z-index: 9999;
  animation: successTipIn 0.25s cubic-bezier(0.16, 1, 0.3, 1);
}

@keyframes successTipIn {
  from {
    opacity: 0;
    transform: translate(-50%, -12px);
  }
  to {
    opacity: 1;
    transform: translate(-50%, 0);
  }
}
</style>

<style scoped>
.publish-back {
  width: 34px;
  height: 34px;
  color: var(--text-primary);
  border-radius: var(--radius-sm, 8px);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: all 0.18s ease;
}
.publish-back:hover:not(:disabled) {
  background: var(--surface-hover);
  color: var(--brand-primary);
  transform: scale(1.05);
}
.publish-title { flex: 1; font-size: 16px; font-weight: 600; margin: 0 12px; }
.header-mode-switch {
  position: relative;
  display: inline-flex;
  align-items: center;
  padding: 3px;
  background: var(--surface-hover, rgba(0, 0, 0, 0.04));
  border: 1px solid var(--border-light, rgba(0, 0, 0, 0.05));
  border-radius: 999px;
  gap: 2px;
  margin: 0 auto;
}
.header-mode-switch button {
  position: relative;
  z-index: 1;
  min-width: 68px;
  padding: 5px 16px;
  border-radius: 999px;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: color 0.2s cubic-bezier(0.4, 0, 0.2, 1),
              background-color 0.2s cubic-bezier(0.4, 0, 0.2, 1),
              box-shadow 0.2s cubic-bezier(0.4, 0, 0.2, 1),
              transform 0.15s ease;
}
.header-mode-switch button:hover:not(:disabled) {
  color: var(--text-primary);
}
.header-mode-switch button.is-selected {
  background: var(--surface, #ffffff);
  color: var(--brand-primary, #10b981);
  font-weight: 600;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
}
.header-mode-switch button:active:not(:disabled) {
  transform: scale(0.96);
}
.header-drafts {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-secondary);
  font-size: 13px;
  padding: 5px 10px;
  border-radius: 999px;
  border: none;
  background: transparent;
  cursor: pointer;
  transition: all 0.2s ease;
}
.header-drafts:hover:not(:disabled) {
  color: var(--brand-primary);
  background: var(--brand-soft, rgba(16, 185, 129, 0.08));
  transform: translateY(-1px);
}
.header-drafts:active:not(:disabled) {
  transform: scale(0.96);
}
.mobile-publish { display: none; }
.publish-settings { margin-top: 8px; }
.publish-visibility { margin: 0; font-size: 14px; color: var(--text-primary); }
.draft-list { border: 0; max-height: none; padding: 0; }
.draft-card { display: flex; align-items: center; border-bottom: 1px solid var(--border-light); padding: 14px 0; }
.draft-open { flex: 1; min-width: 0; text-align: left; display: grid; gap: 8px; }
.draft-title { color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.draft-meta { color: var(--text-tertiary); font-size: 12px; }
.draft-delete { color: var(--text-tertiary); padding: 12px; transition: color 0.18s ease; }
.draft-delete:hover:not(:disabled) { color: var(--danger); }
.media-thumb { width: 100%; height: auto; aspect-ratio: 1; }
.media-item { width: 110px; }
@media (max-width: 600px) {
  .mobile-publish { display: inline-flex; margin-left: 14px; }
  .publish-textarea { min-height: 240px; max-height: none; font-size: 16px; }
  .publish-media-preview { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .media-item { width: 100%; }
  .toolbar-tools { flex: 1; justify-content: space-around; gap: 0; flex-wrap: nowrap; }
  .tool-btn { font-size: 0; width: 40px; height: 44px; justify-content: center; }
  .tool-btn i { font-size: 22px; }
  .word-count { font-size: 10px; }
  .publish-toolbar { margin-top: 16px; padding-top: 0; }
}
</style>

<style scoped>
.publish-container { flex: 1 1 0; min-height: 0; min-width: 0; }
/* fieldset 保留原生禁用行为，内部独立分配正文与底部栏的高度，避免被媒体撑开。 */
.publish-fields { display: block; flex: 1 1 0; height: 100%; min-height: 0; min-width: 0; border: 0; padding: 0; margin: 0; }
.publish-fields-layout { display: flex; flex-direction: column; height: 100%; min-height: 0; min-width: 0; }
.publish-compose-scroll { flex: 1 1 0; min-height: 0; overflow-y: auto; }
.word-count.is-over-limit { color: var(--danger); font-weight: 600; }
.publish-target-area { margin-bottom: 10px; }
.publish-bottom-area { flex-shrink: 0; padding-top: 6px; }
.publish-toolbar {
  margin-top: 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
}
.mobile-tool, .mobile-preview { display: none; }
.toolbar-tools {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: nowrap;
}
.tool-btn {
  position: relative;
  width: 36px;
  height: 36px;
  border-radius: var(--radius-sm, 8px);
  color: var(--text-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  cursor: pointer;
  transition: transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1),
              color 0.18s ease,
              background-color 0.18s ease,
              box-shadow 0.18s ease;
}
.tool-btn:hover:not(:disabled) {
  color: var(--brand-primary);
  background-color: var(--brand-soft, rgba(16, 185, 129, 0.1));
  transform: translateY(-2px) scale(1.08);
  box-shadow: 0 3px 8px rgba(16, 185, 129, 0.16);
}
.tool-btn:active:not(:disabled) {
  transform: scale(0.92);
  transition-duration: 0.08s;
}
.tool-btn.is-active {
  color: var(--brand-primary);
  background-color: var(--brand-soft, rgba(16, 185, 129, 0.12));
  box-shadow: 0 0 0 1px var(--brand-primary);
}
.tool-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
  transform: none !important;
}
.tool-btn span:not(.publish-icon) { display: none; }
.publish-visibility {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 999px;
  background: var(--surface);
  color: var(--text-secondary);
  font-size: 13px;
  border: 1px solid var(--border-light);
  white-space: nowrap;
  cursor: pointer;
  transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}
.publish-visibility:hover {
  color: var(--brand-primary);
  border-color: var(--brand-primary);
  background: var(--brand-soft, rgba(16, 185, 129, 0.08));
  transform: translateY(-1px);
}
.publish-visibility:active {
  transform: scale(0.96);
}
.visibility-arrow {
  font-size: 10px;
  color: var(--text-tertiary);
  transition: transform 0.2s ease, color 0.2s ease;
}
.publish-visibility:hover .visibility-arrow {
  color: var(--brand-primary);
}
.publish-target-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  border-bottom: 1px solid var(--border-light);
  padding: 0 4px;
}
.publish-target-header :deep(.target-picker) {
  flex: 1;
  min-width: 0;
}
.publish-target-header :deep(.publish-setting-row) {
  border-bottom: none !important;
}
.publish-target-header .publish-visibility {
  flex-shrink: 0;
  margin-right: 2px;
}
.footer-actions {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 10px;
  margin-left: auto;
}
.publish-saving-tip {
  margin-right: auto;
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}
.publish-settings:has(.publish-extras) { margin-top: 6px; }
.publish-more-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, 74px);
  justify-content: space-around;
  gap: 16px;
  padding: 14px 16px;
  margin-top: 8px;
  max-height: min(180px, 25dvh);
  overflow-y: auto;
  background: var(--background);
  border-radius: var(--radius-sm, 10px);
  border: 1px solid var(--border-light);
  animation: panelSlideDown 0.22s cubic-bezier(0.16, 1, 0.3, 1);
}
@keyframes panelSlideDown {
  from { opacity: 0; transform: translateY(-6px); }
  to { opacity: 1; transform: translateY(0); }
}
.publish-more-grid > button {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 8px 0;
  font-size: 13px;
  color: var(--text-secondary);
  border: none;
  background: transparent;
  cursor: pointer;
}
.publish-more-grid > button:disabled { cursor: not-allowed; opacity: .45; }
.publish-more-hint { grid-column: 1 / -1; margin: 0; text-align: center; color: var(--text-tertiary); font-size: 12px; }
.more-icon {
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  background: var(--surface);
  border-radius: 16px;
  font-size: 26px;
  transition: all 0.2s cubic-bezier(0.34, 1.56, 0.64, 1);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.04);
}
.more-icon .publish-icon { width: 30px; height: 30px; }
.publish-more-grid > button:hover .more-icon {
  color: var(--brand-primary);
  background: var(--brand-soft);
  transform: translateY(-2px) scale(1.06);
  box-shadow: 0 4px 12px rgba(16, 185, 129, 0.16);
}
.publish-more-grid > button:active .more-icon {
  transform: scale(0.94);
}
.publish-media-area { position: relative; width: 100%; margin-top: 8px; }
.publish-cover-mode { position: relative; display: grid; grid-template-columns: 72px 72px; width: 152px; height: 34px; padding: 2px; margin: 0 auto 8px; border: 1px solid var(--border-light); border-radius: 999px; background: var(--background); }
.publish-cover-mode-indicator { position: absolute; top: 2px; left: 2px; width: 72px; height: 28px; border-radius: 999px; background: var(--brand-soft, rgba(16, 185, 129, .12)); box-shadow: 0 1px 3px rgb(0 0 0 / 16%); transition: transform 180ms ease; }
.publish-cover-mode-indicator.is-large-cover { transform: translateX(76px); }
.publish-cover-mode > button { position: relative; z-index: 1; width: 72px; height: 28px; border-radius: 999px; color: var(--text-secondary); font-size: 12px; cursor: pointer; transition: color 120ms ease; }
.publish-cover-mode > button.is-selected { color: var(--brand-primary); font-weight: 600; }
.publish-cover-mode > button:disabled { cursor: not-allowed; }
.publish-media-preview { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; width: 100%; }
.publish-media-preview.large-cover-mode { display: flex; flex-wrap: nowrap; align-items: flex-start; max-width: 100%; overflow-x: auto; overflow-y: hidden; padding: 4px 2px 10px; scroll-snap-type: x proximity; }
.publish-media-preview.large-cover-mode > .media-item { flex: 0 0 clamp(148px, 34vw, 220px); width: clamp(148px, 34vw, 220px); scroll-snap-align: start; }
.media-item { width: 100%; min-width: 0; cursor: grab; }
.media-item:active { cursor: grabbing; }
.publish-image-move { transition: transform 130ms ease-out; }
.media-item.is-dragging { position: relative; z-index: 1; opacity: .82; outline: 2px solid var(--brand-primary); border-radius: 8px; }
.media-item.is-dragging .media-thumb { transform: scale(.96); box-shadow: 0 8px 20px rgb(0 0 0 / 18%); }
.media-thumb { width: 100%; aspect-ratio: 1; overflow: hidden; border-radius: 8px; }
.media-thumb { touch-action: none; user-select: none; transition: transform 120ms ease, box-shadow 120ms ease; }
.media-thumb :deep(img) { width: 100%; height: 100%; object-fit: cover; }
.live-photo-mode { display: block; margin-top: 4px; }
.live-photo-mode select { max-width: 100%; border: 0; background: transparent; color: var(--brand-primary); font-size: 12px; }
.live-photo-missing { display: block; font-size: 11px; color: var(--text-tertiary); }
.publish-image-limit-tip { display: flex; align-items: center; gap: 5px; margin: 4px 16px 8px; color: var(--danger); font-size: var(--font-size-caption); }
.publish-video-preview { position: relative; max-width: 420px; margin-top: 16px; }
.publish-video-preview video { display: block; width: 100%; max-height: 280px; border-radius: 8px; background: #111; }
.publish-video-preview > button { position: absolute; top: 8px; right: 8px; width: 24px; height: 24px; color: white; background: rgb(0 0 0 / 55%); border-radius: 50%; }
.publish-video-preview p { margin-top: 8px; color: var(--text-tertiary); font-size: 12px; }
.publish-question {
  margin-bottom: 10px;
}
.question-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 46px;
  padding: 4px 2px;
  border-bottom: 1.5px solid var(--border-light);
  transition: border-color var(--duration-normal) var(--ease-default);
}
.question-title-row:focus-within {
  border-bottom-color: var(--brand-primary);
}
.question-title-row.is-over-limit {
  border-bottom-color: var(--danger);
}
.question-title-row input {
  flex: 1;
  min-width: 0;
  padding: 6px 0;
  border: 0;
  background: transparent;
  color: var(--text-primary);
  caret-color: var(--brand-primary);
  font-size: 20px;
  font-weight: 600;
  line-height: 1.4;
}
.question-title-row input:focus {
  outline: none;
}
.question-title-row input::placeholder {
  color: var(--text-tertiary);
  font-weight: 400;
}
.question-count {
  flex-shrink: 0;
  color: var(--text-tertiary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.question-count.is-over-limit {
  color: var(--danger);
  font-weight: 600;
}
.question-hint {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
  color: var(--danger);
  font-size: 12px;
}
.question-matches {
  margin-top: 10px;
  padding: 10px 12px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-card);
  background: var(--background);
}
.question-matches-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
  font-size: 12px;
}
.question-matches-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-secondary);
  font-weight: 600;
}
.question-matches-title i {
  color: var(--brand-primary);
}
.question-matches-sub {
  color: var(--text-tertiary);
}
.question-matches-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.question-match-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 8px;
  border-radius: var(--radius-sm);
  color: var(--text-primary);
  font-size: 13.5px;
  line-height: 1.45;
  text-decoration: none;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}
.question-match-text {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.question-match-arrow {
  flex-shrink: 0;
  color: var(--text-tertiary);
  font-size: 10px;
  transition: transform var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}
.question-match-item:hover,
.question-match-item:focus-visible {
  background: var(--surface);
  color: var(--brand-primary);
  text-decoration: none;
}
.question-match-item:hover .question-match-arrow,
.question-match-item:focus-visible .question-match-arrow {
  transform: translateX(2px);
  color: var(--brand-primary);
}
.question-match-item:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: -2px;
}
@media (max-width: 600px) {
  .publish-title { font-size: 18px; font-weight: 500; color: var(--text-primary); }
  .publish-back { width: 38px; height: 38px; }
  .header-mode-switch {
    padding: 2px;
    gap: 1px;
    margin: 0 auto;
  }
  .header-mode-switch button {
    min-width: 45px;
    padding: 4px 8px;
    font-size: 12px;
  }
  .header-drafts { display: none; }
  .mobile-preview { display: block; min-width: 56px; height: 32px; color: var(--brand-primary); font-size: 14px; }
  .mobile-publish {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 56px;
    height: 32px;
    margin: 0 4px 0 0;
    padding: 0 10px;
    background: transparent;
    color: var(--brand-primary);
    box-shadow: none;
    font-size: 14px;
    font-weight: 600;
  }
  .mobile-publish:disabled { background: transparent; color: var(--text-tertiary); opacity: 1; }
  .publish-question { margin: 0 16px 6px; }
  .question-title-row input { font-size: 18px; }
  .publish-target-area { margin-bottom: 0; }
  .publish-target-header {
    gap: 8px;
    padding: 0 16px;
    height: 46px;
    border-bottom: 0.5px solid var(--border-light);
  }
  .publish-target-header :deep(.publish-setting-row) {
    height: 46px;
    min-height: 46px;
    padding-left: 0;
    padding-right: 0;
  }
  .publish-target-header :deep(.setting-value:not(.selected)) {
    display: none;
  }
  .publish-target-header .publish-visibility {
    padding: 4px 10px;
    font-size: 12px;
  }
  .publish-textarea { padding: 14px 16px; min-height: 160px; max-height: none; font-size: 15px; }
  .publish-media-area { margin: 0 16px; width: calc(100% - 32px); }
  .publish-media-preview { width: 100%; }
  .publish-video-preview { margin: 0 16px; }
  .publish-settings { margin: 0 16px; }
  .publish-bottom-area { padding: 0; border-top: 0.5px solid var(--border-light); }
  .publish-bottom-area :deep(.recommendations) { padding: 0 16px; margin: 4px 0; }
  .publish-toolbar { padding: 0; margin: 0; }
  .toolbar-tools { gap: 0; width: 100%; }
  .tool-btn { flex: 1; min-width: 0; width: auto; height: 40px; }
  .tool-btn span:not(.publish-icon), .desktop-preview, .word-count { display: none; }
  .article-preview-toggle { display: flex; }
  .publish-toolbar { gap: 0; }
  .publish-visibility { margin: 0; }
  .mobile-tool { display: flex; }
  .emoji-panel { margin: 0; border: 0; border-radius: 0; }
}
@media (max-width: 360px) {
  .header-mode-switch button { min-width: 39px; padding-inline: 6px; }
}
</style>
