<template>
  <div class="feed-article-body">
    <h3 v-if="shouldShowTitle || questionMode || answerMode" class="feed-title">
      <span v-if="questionMode" class="question-title-badge" title="提问" aria-label="提问">
        <i class="fas fa-circle-question" aria-hidden="true"></i>
        <span>提问</span>
      </span>
      <span v-if="answerMode" class="answer-title-badge" title="回答" aria-label="回答">
        <i class="fas fa-comment-dots" aria-hidden="true"></i>
        <span>回答</span>
      </span>
      <span v-if="shouldShowTitle" v-html="formattedTitle"></span>
    </h3>

    <template v-for="(segment, index) in segments" :key="`${segment.type}-${index}`">
      <div
        v-if="segment.type === 'text'"
        class="feed-body article-text-block"
        v-html="formatText(segment.message)"
        @click="onBodyClick"
      ></div>

      <figure v-else-if="segment.type === 'images'" class="article-image-block">
        <FeedImageGrid
          :images="segment.images.map((item) => item.url)"
          :viewer-images="allImages"
          :viewer-index-offset="segment.startIndex"
          :content-id="feedId"
          :content-type="contentType"
          :variant="variant"
        />
        <figcaption
          v-if="segment.images.length === 1 && segment.images[0].description"
          class="article-image-caption"
        >
          {{ segment.images[0].description }}
        </figcaption>
      </figure>

      <a
        v-else-if="segment.type === 'shareUrl'"
        :href="segment.link.url"
        class="shared-link-card article-share-link"
        :title="segment.link.url"
        @click.stop.prevent="$emit('open-link', segment.link)"
      >
        <AppImage
          v-if="segment.link.image"
          :src="segment.link.image"
          image-class="shared-link-image"
          alt=""
          fit="cover"
        />
        <span v-else class="shared-link-icon-badge" aria-hidden="true">
          <i class="fas fa-link"></i>
        </span>
        <span class="shared-link-copy">
          <span class="shared-link-title">{{ segment.link.title }}</span>
          <span class="shared-link-description">{{ segment.link.description }}</span>
        </span>
        <i class="fas fa-arrow-up-right-from-square shared-link-arrow" aria-hidden="true"></i>
      </a>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import AppImage from '../common/AppImage.vue';
import FeedImageGrid from './FeedImageGrid.vue';
import { renderCoolapkRichText } from '../../utils/richText';
import { handleAnchorClick } from '../../utils/anchorClick';
import { stripFeedMoreSuffix } from '../../utils/feedContent';
import type { FeedArticleSegment, FeedSharedLink } from '../../utils/articleContent';
import type { LivePhotoContextType } from '../../utils/livePhoto';

const props = withDefaults(defineProps<{
  feedId?: string | number;
  title?: string;
  username?: string;
  segments: FeedArticleSegment[];
  allImages?: unknown[];
  highlightKeyword?: string;
  questionMode?: boolean;
  answerMode?: boolean;
  contentType?: LivePhotoContextType;
  variant?: 'feed' | 'comment';
}>(), {
  allImages: () => [],
  highlightKeyword: '',
  questionMode: false,
  answerMode: false,
  contentType: 'feed',
  variant: 'feed',
});

defineEmits<{
  (e: 'open-link', link: FeedSharedLink): void;
}>();

const router = useRouter();

const shouldShowTitle = computed(() => {
  if (!props.title) return false;
  const trimmed = props.title.trim();
  if (trimmed.endsWith('的动态')) return false;
  if (props.username && (trimmed === `${props.username}的动态` || trimmed === `${props.username} 的动态`)) return false;
  return true;
});

const formattedTitle = computed(() => {
  if (!props.title) return '';
  return renderCoolapkRichText(props.title, props.highlightKeyword);
});

function formatText(message: string): string {
  return renderCoolapkRichText(stripFeedMoreSuffix(message), props.highlightKeyword);
}

function onBodyClick(e: Event) {
  handleAnchorClick(router, e, props.feedId);
}
</script>

<style scoped>
.feed-article-body {
  margin-bottom: 10px;
  user-select: text;
}

.feed-article-body * {
  user-select: text;
}

.feed-title {
  font-size: calc(var(--font-size-body, 15px) + 2px);
  font-weight: 700;
  color: var(--text-primary);
  margin-bottom: 10px;
  line-height: 1.4;
  letter-spacing: -0.2px;
}

.answer-title-badge,
.question-title-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-right: 7px;
  padding: 2px 7px;
  border-radius: 6px;
  color: var(--brand-primary, #10b981);
  background: var(--brand-soft, rgba(16, 185, 129, 0.1));
  font-size: 12px;
  font-weight: 600;
  line-height: 1.35;
  vertical-align: 2px;
  white-space: nowrap;
}

.answer-title-badge i,
.question-title-badge i {
  font-size: 11px;
}

.feed-body {
  font-size: var(--font-size-body, 15.5px);
  line-height: 1.65;
  color: var(--text-primary);
  word-break: break-word;
  position: relative;
}

.article-text-block + .article-text-block {
  margin-top: 8px;
}

.feed-body :deep(a) {
  color: var(--brand-primary, #10b981);
  font-weight: 600;
  text-decoration: none;
  padding: 0 4px;
  border-radius: 4px;
  transition: background-color 0.18s ease, color 0.18s ease;
}

.feed-body :deep(a):hover {
  background-color: var(--brand-soft, rgba(16, 185, 129, 0.12));
  text-decoration: underline;
}

.feed-body :deep(mark.search-highlight),
.feed-body :deep(.search-highlight) {
  background-color: rgba(245, 158, 11, 0.22);
  color: #d97706;
  font-weight: 700;
  border-radius: 3px;
  padding: 1px 3px;
  margin: 0 1px;
}

[data-theme='dark'] .feed-body :deep(mark.search-highlight),
[data-theme='dark'] .feed-body :deep(.search-highlight) {
  background-color: rgba(245, 158, 11, 0.35);
  color: #fbbf24;
}

.article-image-block {
  margin: 10px 0;
}

.article-image-block :deep(.feed-image-grid) {
  margin-bottom: 0;
}

.article-image-caption {
  margin-top: 6px;
  color: var(--text-tertiary);
  font-size: 12.5px;
  line-height: 1.45;
}

.article-share-link {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 56px;
  max-width: 680px;
  padding: 8px 12px;
  margin: 10px 0;
  border-radius: 10px;
  background: var(--background-secondary);
  border: 1px solid var(--border-light, transparent);
  color: var(--text-primary);
  text-decoration: none;
  transition: background-color var(--duration-fast, 160ms) var(--ease-default, ease), border-color var(--duration-fast, 160ms) var(--ease-default, ease);
}

.article-share-link:hover,
.article-share-link:focus-visible {
  background: var(--surface-hover);
  border-color: var(--border-color, var(--border-light));
}

.article-share-link:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: 2px;
}

.article-share-link :deep(.shared-link-image),
.shared-link-icon-badge {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  flex-shrink: 0;
  border-radius: 8px;
  overflow: hidden;
}

.shared-link-icon-badge {
  background: var(--brand-primary, #10b981);
  color: #ffffff;
  font-size: 16px;
}

.shared-link-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.shared-link-title {
  color: var(--text-primary);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.35;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
}

.shared-link-description {
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.shared-link-arrow {
  flex-shrink: 0;
  font-size: 12px;
  color: var(--text-tertiary);
  opacity: 0.75;
}

.article-share-link:hover .shared-link-arrow {
  color: var(--brand-primary);
  opacity: 1;
}
</style>
