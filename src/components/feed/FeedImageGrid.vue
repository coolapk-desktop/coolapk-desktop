<template>
  <div
    v-if="!noImageMode && processedImages && processedImages.length > 0"
    :class="['feed-image-grid', `count-${gridCount}`, `variant-${variant}`, { 'adaptive-images': adaptiveImages }]"
  >
    <div
      v-for="(item, index) in visibleImages"
      :key="item.key"
      :style="gridCount === 1 && !isLongImage && effectiveImageRatios[item.key] ? { aspectRatio: String(effectiveImageRatios[item.key]) } : undefined"
      :class="[
        'grid-item',
        {
          'has-natural-size': Boolean(effectiveImageRatios[item.key]),
          'is-long-image': gridCount === 1 && isLongImage,
        },
      ]"
      data-context-kind="image"
      :data-context-image-url="item.sourceUrl"
      @click.stop="openViewer(index, $event)"
    >
      <LivePhotoPreview
        :item="item"
        :content-id="contentId"
        :content-type="contentType"
        :is-single="gridCount === 1"
        :is-long="gridCount === 1 && isLongImage"
        :compact-thumb="gridCount >= 2 || isComment"
        :auto-play-gif="settingsStore.settings.autoPlayGif"
        :gif-auto-play="settingsStore.settings.autoPlayGif && index === firstGifIndex"
        :gif-viewport-only="isComment"
        @load="handleImageLoad(item.key, $event)"
      />
      <div
        v-if="processedImages.length > visibleImages.length && index === visibleImages.length - 1"
        class="image-count-badge"
      >
        {{ processedImages.length }}图
      </div>
      <div v-if="gridCount === 1 && isLongImage" class="long-image-badge">
        <i class="fas fa-arrows-alt-v"></i>
        <span>长图，点击查看完整图片</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, inject, ref } from 'vue';
import { useAppStore } from '../../stores/app';
import { useSettingsStore } from '../../stores/settings';
import { useNoImageMode, detailImageScopeKey } from '../../composables/useNoImageMode';
import { useMobileLayout } from '../../composables/useOfficialMobileFeedDetail';
import LivePhotoPreview from './LivePhotoPreview.vue';
import { isAnimatedImageUrl, isPortraitLongImage, parseUrlImageRatio } from '../../utils/image';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { getErrorMessage } from '../../utils/errors';
import { captureImageViewerAnchor } from '../../utils/imageViewerTransform';
import { showToast } from '../../utils/toast';
import { isTouchMobilePlatform } from '../../utils/platform';
import {
  normalizeFeedImageItems,
  type LivePhotoContextType,
} from '../../utils/livePhoto';

const props = defineProps<{
  images?: unknown[];
  viewerImages?: unknown[];
  viewerIndexOffset?: number;
  variant?: 'feed' | 'comment';
  contentId?: string | number;
  contentType?: LivePhotoContextType;
}>();

const variant = computed(() => props.variant || 'feed');
const contentId = computed(() => props.contentId);
const contentType = computed<LivePhotoContextType>(() => props.contentType || 'feed');

const appStore = useAppStore();
const settingsStore = useSettingsStore();
const mobileLayout = useMobileLayout();
// 仅扩展桌面正文多图，保留移动端、单图与评论的原有布局。
const adaptiveImages = computed(() => settingsStore.settings.adaptiveFeedImages && !mobileLayout.value && variant.value === 'feed' && processedImages.value.length > 1);
const noImageMode = useNoImageMode();
const detailImageScope = inject(detailImageScopeKey, ref(false));
const LONG_IMAGE_RATIO = 1.8;
const imageRatios = defineModel<Record<string, number>>('imageRatios', { default: () => ({}) });

const MAX_GRID_DISPLAY = 9;
const processedImages = computed(() => normalizeFeedImageItems(props.images));
const visibleImages = computed(() => processedImages.value.slice(0, MAX_GRID_DISPLAY));
const parsedUrlRatios = computed<Record<string, number>>(() => {
  const next: Record<string, number> = {};
  for (const item of processedImages.value) {
    const ratio = parseUrlImageRatio(item.coverUrl || item.sourceUrl);
    if (ratio > 0) next[item.key] = ratio;
  }
  return next;
});
const effectiveImageRatios = computed<Record<string, number>>(() => ({
  ...parsedUrlRatios.value,
  ...imageRatios.value,
}));
const isComment = computed(() => variant.value === 'comment' && contentType.value === 'reply');
const isGif = (item: (typeof processedImages.value)[number]) => !item.isLivePhoto && isAnimatedImageUrl(item.sourceUrl);
// 每组图片只自动播放第一张 GIF，跳过排在前面的静态图和实况图。
const firstGifIndex = computed(() => visibleImages.value.findIndex(isGif));

const gridCount = computed(() => {
  return visibleImages.value.length;
});

const singleImageRatio = computed(() => {
  const item = processedImages.value[0];
  return item ? effectiveImageRatios.value[item.key] || 0 : 0;
});

const isLongImage = computed(() => isPortraitLongImage(singleImageRatio.value, LONG_IMAGE_RATIO));

function handleImageLoad(key: string, event: Event) {
  const image = event.target as HTMLImageElement;
  if (!image.naturalWidth || !image.naturalHeight) return;
  const nextRatio = image.naturalWidth / image.naturalHeight;
  const currentRatio = effectiveImageRatios.value[key] || 0;
  if (currentRatio > 0 && Math.abs(currentRatio - nextRatio) < 0.005) return;
  imageRatios.value = {
    ...imageRatios.value,
    [key]: nextRatio,
  };
}

function openViewer(index: number, event?: MouseEvent) {
  const images = processedImages.value;
  const item = images[index];
  if (!item) return;
  // 系统查看器模式：先缓存原图文件，再交给系统默认图片程序。
  // iOS 上 Rust 端没有对应实现（open_image_in_system_viewer 走的是桌面 opener），
  // 触摸移动端一律回落到内置查看器，避免每次点图都弹「系统图片查看器打开失败」。
  if (settingsStore.settings.imageOpenMode === 'system' && !isTouchMobilePlatform()) {
    void CoolapkTauriAPI.openImageInSystemViewer(item.sourceUrl, settingsStore.settings.cachePath)
      .catch((error) => showToast(getErrorMessage(error, '系统图片查看器打开失败'), 'error'));
    return;
  }
  const sourceEl = event?.currentTarget instanceof HTMLElement ? event.currentTarget : null;
  captureImageViewerAnchor(sourceEl, item.sourceUrl);
  const galleryImages = props.viewerImages?.length ? normalizeFeedImageItems(props.viewerImages) : images;
  const galleryIndex = props.viewerImages?.length
    ? Math.min(Math.max(0, (props.viewerIndexOffset ?? 0) + index), Math.max(0, galleryImages.length - 1))
    : index;
  appStore.openImageViewer(galleryImages, galleryIndex, {
    contentId: props.contentId,
    contentType: contentType.value,
    fromDetail: detailImageScope.value,
  });
}
</script>

<style scoped>
.feed-image-grid {
  display: grid;
  gap: 8px;
  margin-bottom: var(--space-3, 12px);
  width: 100%;
}

.count-1 {
  grid-template-columns: 1fr;
  max-width: 380px;
}

.count-1 .grid-item {
  /* 封面脱离文档流，单图高度只由占位尺寸和测得的比例决定。 */
  aspect-ratio: auto;
  min-height: 180px;
  max-height: 520px;
}

.count-1 .grid-item.has-natural-size:not(.is-long-image) {
  /* 已测量的单图用宽高比保留空间，图片离屏释放后也不能让上方动态塌缩。 */
  min-height: 0;
  max-height: 520px;
}

.count-1 .grid-img {
  height: auto;
}

.count-1 .grid-img :deep(img) {
  width: 100%;
  height: auto;
  object-fit: contain;
  border-radius: 12px;
}

.count-1 .grid-item.is-long-image {
  height: 420px;
  max-height: 420px;
  background: var(--background-secondary, #f0f0f0);
}

.count-1 .grid-item.is-long-image::after {
  content: '';
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 72px;
  background: linear-gradient(transparent, rgba(0, 0, 0, 0.62));
  pointer-events: none;
}

.long-image-badge {
  position: absolute;
  right: 10px;
  bottom: 10px;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 5px;
  color: #ffffff;
  font-size: 11px;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.45);
  pointer-events: none;
}

.count-2 {
  grid-template-columns: repeat(2, 1fr);
  max-width: 480px;
}

.count-3, .count-5, .count-6, .count-7, .count-8, .count-9 {
  grid-template-columns: repeat(3, 1fr);
  max-width: 520px;
}

.count-4 {
  grid-template-columns: repeat(2, 1fr);
  max-width: 380px;
}

/* 评论/回复配图统一采用紧凑缩略图尺寸，点击后进入大图查看器。 */
.feed-image-grid.variant-comment {
  max-width: 280px;
  gap: 6px;
  margin-top: 6px;
  margin-bottom: 8px;
}

.feed-image-grid.variant-comment .grid-item {
  border-radius: 9px;
  box-shadow: none;
}

.feed-image-grid.variant-comment.count-1 {
  max-width: 148px;
}

.feed-image-grid.variant-comment.count-1 .grid-item,
.feed-image-grid.variant-comment.count-1 .grid-item.has-natural-size:not(.is-long-image) {
  min-height: 60px;
  max-height: 160px !important;
  overflow: hidden;
}

.feed-image-grid.variant-comment.count-1 .grid-item.is-long-image {
  height: 160px;
  max-height: 160px !important;
}

.feed-image-grid.variant-comment.count-1 :deep(.live-photo-preview.is-single .grid-img img) {
  max-height: 160px;
  border-radius: 9px;
}

.feed-image-grid.variant-comment.count-1 :deep(.live-photo-preview.is-single.is-long .grid-img img) {
  height: 160px;
}

/* 以接近原三列缩略图的尺寸填满可用空间，不受窗口宽度或三列上限限制。 */
.feed-image-grid.adaptive-images {
  max-width: none;
  grid-template-columns: repeat(auto-fill, min(100%, 160px));
}

.grid-item {
  position: relative;
  aspect-ratio: 1 / 1;
  border-radius: 12px;
  overflow: hidden;
  isolation: isolate;
  /* 宫格保持正常布局；整张卡片统一回收离屏内容，避免嵌套跳过绘制引起滚动补偿。 */
  background-color: var(--background-secondary, rgba(0, 0, 0, 0.03));
  cursor: pointer;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
}

.grid-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.image-count-badge {
  position: absolute;
  top: 8px;
  right: 8px;
  background: rgba(0, 0, 0, 0.6);
  color: #ffffff;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 10px;
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border: 1px solid rgba(255, 255, 255, 0.2);
  pointer-events: none;
}
</style>
