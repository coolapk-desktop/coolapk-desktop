<template>
  <Teleport to="body">
    <Transition
      :name="useFluidImageMorph ? '' : 'fade'"
      :css="!useFluidImageMorph"
      :on-enter="useFluidImageMorph ? onViewerEnter : undefined"
      :on-leave="useFluidImageMorph ? onViewerLeave : undefined"
      :on-enter-cancelled="cancelActiveImageViewerMorph"
      :on-leave-cancelled="cancelActiveImageViewerMorph"
      @after-leave="restoreViewerSystemBars"
    >
      <div
        v-if="viewerData && !noImageMode"
        class="image-viewer-backdrop"
        :class="{ 'no-image-detail-enabled': detailImagesEnabled, 'is-mobile-layout': mobileLayout }"
        role="dialog"
        aria-modal="true"
        aria-label="图片查看器"
        @click="handleBackdropClick"
      >
        <!-- 顶部工具栏 -->
        <div class="viewer-topbar" :class="{ 'has-window-controls': showWindowControls, 'has-macos-controls': usesMacOverlay && !isFullscreen }">
          <div class="topbar-left">
            <button
              v-if="showWindowControls"
              type="button"
              class="viewer-back-btn"
              data-tauri-drag-region="false"
              aria-label="退出看图"
              :title="showShortcutHints ? '退出看图 (Esc)' : '退出看图'"
              @click="close"
            >
              <i class="fas fa-arrow-left" aria-hidden="true"></i>
              <span>返回</span>
            </button>
            <span class="counter-text">{{ currentIndex + 1 }} / {{ totalCount }}</span>
            <button
              v-if="currentItem?.isLivePhoto"
              type="button"
              class="topbar-live-badge"
              :class="{ 'is-playing': liveVideoPlaying }"
              :title="liveVideoPlaying ? '点击暂停实况' : '点击播放实况'"
              @click.stop="toggleLivePlayback"
            >
              <span>Live</span>
              <span v-if="liveResolving" class="viewer-live-loading"><i class="fas fa-circle-notch fa-spin"></i></span>
            </button>
          </div>
          <div v-if="showWindowControls || (usesMacOverlay && !isFullscreen)" class="viewer-drag-region" data-tauri-drag-region></div>
          <div class="topbar-actions">
            <button class="viewer-btn" :disabled="!imageReady" title="缩小" @click="zoomOut"><i class="fas fa-search-minus"></i></button>
            <span class="zoom-text">{{ Math.round(scale * 100) }}%</span>
            <button class="viewer-btn" :disabled="!imageReady" title="放大" @click="zoomIn"><i class="fas fa-search-plus"></i></button>
            <button class="viewer-btn" :disabled="!imageReady" title="向左旋转 90°" @click="rotateLeft"><i class="fas fa-undo"></i></button>
            <button class="viewer-btn" :disabled="!imageReady" title="向右旋转 90°" @click="rotateRight"><i class="fas fa-redo"></i></button>
            <button class="viewer-btn" :disabled="!imageReady" title="重置" @click="resetTransform"><i class="fas fa-compress-arrows-alt"></i></button>
            <button class="viewer-btn" title="复制链接" @click="copyLink"><i class="fas fa-link"></i></button>
            <button
              class="viewer-btn"
              :class="{ 'is-busy': savingOriginal }"
              :disabled="savingOriginal || !canSaveOriginal"
              :title="saveOriginalTitle"
              @click.stop="saveOriginal"
            >
              <i :class="savingOriginal ? 'fas fa-circle-notch fa-spin' : 'fas fa-download'"></i>
            </button>
            <button
              v-if="!showWindowControls"
              type="button"
              class="viewer-btn"
              aria-label="退出看图"
              :title="showShortcutHints ? '退出看图 (Esc)' : '退出看图'"
              @click="close"
            ><i class="fas fa-times" aria-hidden="true"></i></button>
          </div>
          <div v-if="showWindowControls" class="viewer-drag-region viewer-drag-region-trailing" data-tauri-drag-region></div>
          <WindowControls v-if="showWindowControls" class="viewer-window-controls" :is-maximized="isMaximized" @minimize="minimizeWindow" @toggle-maximize="toggleMaximize" @close="closeWindow" />
        </div>

        <!-- 左右导航 -->
        <button v-if="currentIndex > 0" class="nav-arrow nav-prev" @click="slideTo(-1)">
          <i class="fas fa-chevron-left"></i>
        </button>

        <button v-if="currentIndex < totalCount - 1" class="nav-arrow nav-next" @click="slideTo(1)">
          <i class="fas fa-chevron-right"></i>
        </button>

        <!-- 主图片显示区 -->
        <div
          ref="stageRef"
          class="image-stage"
          :data-context-image-url="currentItem?.isLivePhoto ? currentItem.sourceUrl : undefined"
          :data-context-live-photo="currentItem?.isLivePhoto ? JSON.stringify({ ...currentItem, liveVideoUrl: liveVideoUrl || currentItem.liveVideoUrl }) : undefined"
          :data-context-content-id="viewerData.contentId"
          :data-context-content-type="viewerData.contentType"
          @dblclick="handleDoubleClick"
          @mousedown="startDrag"
          @mousemove="onDrag"
          @mouseup="stopDrag"
          @mouseleave="stopDrag"
          @touchstart="onTouchStart"
          @touchmove="onTouchMove"
          @touchend="onTouchEnd"
          @touchcancel="onTouchCancel"
          @wheel.prevent="handleWheel"
        >
          <img
            v-if="displaySrc && !loadFailed"
            ref="imageRef"
            :src="displaySrc"
            :referrerpolicy="isWebBuild ? 'no-referrer' : undefined"
            :data-original-url="originalUrl || undefined"
            :data-resource-url="currentUrl || undefined"
            alt="Viewer Image"
            class="viewer-img"
            :style="mediaTransformStyle"
            :class="{ 'is-hdr': currentHdrEnabled, 'is-touch-dragging': isDragging || touchDragging || mediaTransition === 'none', 'is-sliding': mediaTransition === 'smooth' }"
            @dragstart.prevent
            @load="measureImage"
            @error="handleImageError"
          />
          <video
            v-if="currentItem?.isLivePhoto && liveVideoUrl"
            ref="liveVideoRef"
            :key="liveVideoUrl"
            class="viewer-live-video"
            :src="liveVideoUrl"
            :poster="displaySrc || undefined"
            :muted="!liveSoundEnabled"
            loop
            playsinline
            preload="auto"
            :style="{ ...mediaTransformStyle, opacity: liveVideoPlaying ? 1 : 0 }"
            aria-label="Live Photo 实况视频"
            @canplay="handleLiveCanPlay"
            @pause="liveVideoPlaying = false"
            @error="handleLiveVideoError"
          ></video>
          <div v-if="!displaySrc" class="viewer-loading">
            <i class="fas fa-spinner fa-spin"></i>
            <span>正在载入高清大图...</span>
          </div>
          <!-- 加载失败兜底：与实况视频的 liveVideoError 同一套提示口径（说明 + 重试）。 -->
          <div v-else-if="loadFailed" class="viewer-load-error">
            <i class="fas fa-triangle-exclamation"></i>
            <span>图片加载失败</span>
            <button type="button" class="viewer-retry-btn" @click.stop="retryLoadCurrentImage">
              <i class="fas fa-redo"></i>
              <span>重试</span>
            </button>
          </div>
          <!-- 切图过渡：旧画面留在这层继续滑出，避免换图瞬间变成硬切。 -->
          <img
            v-if="slideGhost"
            :src="slideGhost.src"
            class="viewer-ghost"
            :class="{ 'is-sliding': mediaTransition === 'smooth' }"
            :style="ghostTransformStyle"
            alt=""
            aria-hidden="true"
            @dragstart.prevent
          />
        </div>

        <!-- 底部一体化灵动毛玻璃控制岛 -->
        <div v-if="currentItem?.isLivePhoto || showOriginalControl" class="viewer-bottombar" @click.stop>
          <div class="viewer-control-island">
            <template v-if="currentItem?.isLivePhoto">
              <button
                type="button"
                class="island-btn live-play-btn"
                :class="{ 'is-active': liveVideoPlaying }"
                :disabled="!liveVideoUrl || liveResolving"
                :title="liveVideoUnsupported ? `当前系统不支持 ${liveVideoUnsupported.name}` : (liveVideoError ? '重新解析并播放实况' : (liveVideoPlaying ? '暂停实况' : '播放实况'))"
                @click.stop="toggleLivePlayback"
              >
                <i :class="liveVideoPlaying ? 'fas fa-pause' : (liveVideoUnsupported ? 'fas fa-ban' : 'fas fa-play')"></i>
                <span>{{ liveResolving ? '加载中' : (liveVideoUnsupported ? '不支持' : (liveVideoError ? '重试' : (liveVideoPlaying ? '实况' : '播放'))) }}</span>
              </button>

              <button
                type="button"
                class="island-btn live-sound-btn"
                :class="{ 'is-active': liveSoundEnabled }"
                :disabled="!liveVideoUrl || liveResolving"
                :title="liveSoundEnabled ? '关闭声音' : '开启原声'"
                @click.stop="toggleLiveSound"
              >
                <i :class="liveSoundEnabled ? 'fas fa-volume-high' : 'fas fa-volume-xmark'"></i>
                <span>{{ liveSoundEnabled ? '原声' : '静音' }}</span>
              </button>

              <div v-if="showOriginalControl" class="island-divider"></div>
            </template>

            <button
              v-if="showOriginalControl"
              class="island-btn raw-image-btn"
              :class="{ 'is-loading': isCurrentOriginalLoading }"
              :disabled="isCurrentOriginalLoading"
              @click.stop="loadOriginal"
            >
              <i :class="[
                isCurrentOriginalLoading ? 'fas fa-circle-notch fa-spin' : 'fas fa-file-image'
              ]"></i>
              <span>
                {{ isCurrentOriginalLoading ? '正在加载原图...' : '查看原图' }}
              </span>
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue';
import { useAppStore } from '../../stores/app';
import { useShortcutHints } from '../../composables/useShortcutHints';
import { useDesktopWindow } from '../../composables/useDesktopWindow';
import { useMobileLayout } from '../../composables/useOfficialMobileFeedDetail';
import { useSettingsStore } from '../../stores/settings';
import { useNoImageMode, provideDetailImageScope } from '../../composables/useNoImageMode';
import { isWebBuild } from '../../api/runtime';
import { useResourceUrlLifetime } from '../../composables/useResourceUrlLifetime';
import { useAndroidBackButton } from '../../utils/androidBackButton';
import WindowControls from '../layout/WindowControls.vue';
import { normalizeFeedImageItems } from '../../utils/livePhoto';
import { cancelActiveImageViewerMorph, notifyImageViewerImageReady } from '../../utils/imageViewerTransform';
import { useImageViewerLivePhoto } from './imageViewer/useImageViewerLivePhoto';
import { useImageViewerMedia, type ImageSize } from './imageViewer/useImageViewerMedia';
import { useImageViewerGestures, type SlideGhost } from './imageViewer/useImageViewerGestures';

const appStore = useAppStore();
const showShortcutHints = useShortcutHints();
const settingsStore = useSettingsStore();
const { isMaximized, isFullscreen, usesMacOverlay, showWindowControls, minimize: minimizeWindow, toggleMaximize, close: closeWindow } = useDesktopWindow();
// 与页面共用移动布局判定，桌面浏览器窄窗口也必须进入长图阅读模式。
const mobileLayout = useMobileLayout();
const useFluidImageMorph = computed(() => !settingsStore.settings.reduceMotion && settingsStore.settings.pageTransitionStyle !== 'native');
const viewerData = computed(() => appStore.activeImageViewer);
const viewerDetailScope = computed(() => Boolean(viewerData.value?.fromDetail));
const detailImagesEnabled = provideDetailImageScope(viewerDetailScope);
const noImageMode = useNoImageMode(viewerDetailScope);

// 看图关闭动效结束后再恢复 Android 系统栏，避免底边提前露出页面底色。
watch([viewerData, noImageMode, mobileLayout], ([viewer, hidden, mobile]) => {
  if (viewer && !hidden) settingsStore.setAndroidImageViewerBackground(mobile);
}, { immediate: true });

const currentIndex = ref(0);
const stageRef = ref<HTMLElement | null>(null);
const imageRef = ref<HTMLImageElement | null>(null);
const imageSize = ref<ImageSize | null>(null);
const displaySrc = ref<string>('');
const loadFailed = ref(false);
const slideGhost = ref<SlideGhost | null>(null);

useResourceUrlLifetime(displaySrc);
useResourceUrlLifetime(computed(() => slideGhost.value?.src));

const imageItems = computed(() => normalizeFeedImageItems(viewerData.value?.urls || []));
const currentItem = computed(() => imageItems.value[currentIndex.value] || null);
const totalCount = computed(() => imageItems.value.length);

const livePhoto = useImageViewerLivePhoto({
  viewerData,
  currentItem,
  noImageMode,
  onClearMediaForNoImageMode: () => media.clearMediaForNoImageMode(),
});

const {
  liveVideoRef,
  liveVideoUrl,
  liveResolving,
  liveVideoPlaying,
  liveSoundEnabled,
  liveVideoError,
  liveVideoUnsupported,
  resetLiveState,
  clearLiveMedia,
  resolveCurrentLiveVideo,
  handleLiveCanPlay,
  handleLiveVideoError,
  toggleLivePlayback,
  toggleLiveSound,
} = livePhoto;

const media = useImageViewerMedia({
  viewerData,
  imageItems,
  currentItem,
  currentIndex,
  noImageMode,
  imageRef,
  imageSize,
  displaySrc,
  loadFailed,
  clearLiveMedia,
  resolveCurrentLiveVideo,
});

const {
  failedSrc,
  imageReady,
  originalLoadedMap,
  originalLoadingMap,
  savingOriginal,
  currentHdrEnabled,
  currentUrl,
  originalUrl,
  isCurrentOriginalLoading,
  showOriginalControl,
  nativeHdrEnabled,
  canSaveOriginal,
  saveOriginalTitle,
  setNativeHdrMode,
  clearLoadTimeout,
  handleImageError,
  retryLoadCurrentImage,
  clearMediaForNoImageMode,
  loadCurrentImage,
  loadCurrentMedia,
  loadOriginal,
  copyLink,
  saveOriginal,
} = media;

const {
  scale,
  isDragging,
  touchDragging,
  mediaTransition,
  mediaTransformStyle,
  ghostTransformStyle,
  measureImage,
  updateViewportSize,
  captureViewerCloseSnapshot,
  hasPendingCloseSnapshot,
  prepareViewerOpen,
  onViewerEnter,
  onViewerLeave,
  restoreViewerSystemBars,
  resetTransform,
  rotateRight,
  rotateLeft,
  clearTransitionTimer,
  settleTransitionNow,
  clearSingleTapClose,
  resetTapState,
  close,
  slideTo,
  zoomIn,
  zoomOut,
  handleWheel,
  handleDoubleClick,
  startDrag,
  onDrag,
  stopDrag,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onTouchCancel,
  handleBackdropClick,
  handleKeydown,
} = useImageViewerGestures({
  viewerData,
  currentItem,
  currentIndex,
  totalCount,
  noImageMode,
  mobileLayout,
  stageRef,
  imageRef,
  imageSize,
  displaySrc,
  loadFailed,
  imageReady,
  currentUrl,
  originalUrl,
  slideGhost,
  clearLoadTimeout,
});

watch(viewerData, (val, oldVal) => {
  resetTapState();
  settleTransitionNow();
  if (val) {
    currentIndex.value = Math.min(Math.max(val.currentIndex, 0), Math.max(imageItems.value.length - 1, 0));
    prepareViewerOpen(imageItems.value[currentIndex.value]?.sourceUrl || '');
    originalLoadedMap.value = {};
    originalLoadingMap.value = {};
    loadFailed.value = false;
    failedSrc.value = '';
    resetTransform();
  } else {
    if (!hasPendingCloseSnapshot()) captureViewerCloseSnapshot(oldVal);
    clearMediaForNoImageMode();
  }
});

watch(currentItem, () => {
  // 失败态按图片索引重置：一张失败不能影响其它图片。
  notifyImageViewerImageReady();
  loadFailed.value = false;
  failedSrc.value = '';
  resetTransform();
  if (!currentItem.value) {
    clearMediaForNoImageMode();
    return;
  }
  resetLiveState();
  loadCurrentMedia();
}, { immediate: true });

watch(liveVideoPlaying, (playing) => {
  if (playing) notifyImageViewerImageReady();
});

watch(nativeHdrEnabled, (enabled, previousEnabled) => {
  if (enabled || previousEnabled) setNativeHdrMode(enabled);
}, { immediate: true });

watch(() => settingsStore.settings.hdrImageDisplay, () => {
  if (currentItem.value?.isHdr) loadCurrentImage();
});

watch(noImageMode, (enabled) => {
  if (enabled) clearMediaForNoImageMode();
  else if (viewerData.value) loadCurrentMedia();
});

useAndroidBackButton(() => Boolean(viewerData.value), close);

onMounted(() => {
  window.addEventListener('keydown', handleKeydown);
  window.addEventListener('resize', updateViewportSize);
});

onUnmounted(() => {
  if (nativeHdrEnabled.value) setNativeHdrMode(false);
  settingsStore.setAndroidImageViewerBackground(false);
  clearSingleTapClose();
  window.removeEventListener('keydown', handleKeydown);
  window.removeEventListener('resize', updateViewportSize);
  clearTransitionTimer();
  clearLoadTimeout();
  cancelActiveImageViewerMorph();
  clearMediaForNoImageMode();
});
</script>

<style scoped>
.image-viewer-backdrop {
  position: fixed;
  inset: 0;
  background-color: var(--image-viewer-background, rgba(0, 0, 0, 0.92));
  z-index: 3000;
  display: flex;
  flex-direction: column;
}

.viewer-topbar {
  flex-shrink: 0;
  height: 56px;
  padding: 0 var(--space-5);
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: #ffffff;
  z-index: 3002;
}

.viewer-topbar.has-window-controls,
.viewer-topbar.has-macos-controls {
  background: #151515;
  gap: 0 var(--space-2);
}

.viewer-drag-region {
  align-self: stretch;
  flex: 1 1 16px;
  min-width: 12px;
}

.viewer-topbar .viewer-window-controls {
  --text-primary: rgba(255, 255, 255, 0.86);
  --window-control-hover: rgba(255, 255, 255, 0.1);
  --window-control-active: rgba(255, 255, 255, 0.16);
  border-left-color: rgba(255, 255, 255, 0.12);
  height: auto;
}

.topbar-left {
  display: flex;
  align-items: center;
  gap: 10px;
}

.viewer-back-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px 0 10px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.1);
  color: rgba(255, 255, 255, 0.92);
  font-size: 13px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease;
}

.viewer-back-btn i {
  font-size: 12px;
}

.viewer-back-btn:hover {
  background: rgba(255, 255, 255, 0.18);
  border-color: rgba(255, 255, 255, 0.26);
  color: #ffffff;
}

.viewer-back-btn:active {
  background: rgba(255, 255, 255, 0.24);
}

.viewer-back-btn:focus-visible {
  outline: 2px solid var(--brand-primary, #10b966);
  outline-offset: 2px;
}

.counter-text {
  white-space: nowrap;
  font-size: var(--font-size-sub, 14px);
  font-weight: var(--font-weight-medium, 500);
}

.topbar-live-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
  padding: 0 7px;
  border-radius: 4px;
  border: none;
  color: #ffffff;
  background: rgba(255, 255, 255, 0.15);
  font-size: 11px;
  font-weight: 600;
  transition: background-color 0.18s ease, color 0.18s ease;
  user-select: none;
  cursor: pointer;
}

.topbar-live-badge:hover {
  background: rgba(255, 255, 255, 0.25);
}

.topbar-live-badge.is-playing {
  background: rgba(16, 185, 129, 0.8);
  color: #ffffff;
}

.live-badge-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.9);
  transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.18s ease;
}

.topbar-live-badge.is-playing .live-badge-dot {
  background: #ffffff;
  transform: scale(1.2);
}

.topbar-actions {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.has-window-controls .topbar-actions { gap: var(--space-1); }

.viewer-btn {
  background: transparent;
  color: rgba(255, 255, 255, 0.8);
  font-size: 16px;
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: var(--radius-control, 8px);
  cursor: pointer;
  transition: background-color 0.18s ease, color 0.18s ease, opacity 0.18s ease;
}

.viewer-btn:hover {
  background: rgba(255, 255, 255, 0.15);
  color: #ffffff;
}

.viewer-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

/* 保存进行中：保持等待手势，与「画面不可用」的禁用态区分开。 */
.viewer-btn.is-busy:disabled {
  opacity: 0.55;
  cursor: wait;
}

.zoom-text {
  font-size: 13px;
  min-width: 44px;
  text-align: center;
}

.nav-arrow {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  width: 48px;
  height: 48px;
  border-radius: 50%;
  border: none;
  background: rgba(255, 255, 255, 0.15);
  color: #ffffff;
  font-size: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  z-index: 3002;
  transition: background 0.2s ease;
}

.nav-arrow:hover {
  background: rgba(255, 255, 255, 0.3);
}

.nav-prev { left: 24px; }
.nav-next { right: 24px; }

.image-stage {
  flex: 1;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  position: relative;
  user-select: none;
  /* 触摸端由脚本接管横滑切图与放大后平移，避免被 WebView 当成滚动/回弹。 */
  touch-action: none;
}

.viewer-img {
  flex-shrink: 0;
  max-width: 90vw;
  max-height: 88vh;
  width: auto;
  height: auto;
  object-fit: contain;
  display: block;
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.6);
  border-radius: 4px;
  will-change: transform;
  transition: transform 0.05s ease-out;
  pointer-events: auto;
}

.viewer-img.is-hdr {
  dynamic-range-limit: no-limit;
}

/* 解码慢时主图可能在动画中途才挂载，也要等代理层交接后再显示。 */
.image-viewer-backdrop[data-image-morph-cover] .viewer-img { opacity: 0; }

.image-viewer-backdrop.is-mobile-layout .viewer-img,
.image-viewer-backdrop.is-mobile-layout .viewer-ghost,
.image-viewer-backdrop.is-mobile-layout .viewer-live-video {
  max-width: 100%;
  max-height: 100%;
}

/* 触摸拖动期间取消过渡，保证位移严格跟手。 */
.viewer-img.is-touch-dragging {
  transition: none;
}

/* 切图/回弹过渡：时长必须与脚本里的 SLIDE_DURATION_MS 保持一致。 */
.viewer-img.is-sliding,
.viewer-ghost.is-sliding {
  transition: transform 0.28s cubic-bezier(0.32, 0.72, 0, 1);
}

/* 切图时继续滑出的旧画面；盒子与 .viewer-img 对齐，盖在新图之上。 */
.viewer-ghost {
  position: absolute;
  inset: 0;
  width: auto;
  height: auto;
  max-width: 90vw;
  max-height: 88vh;
  margin: auto;
  object-fit: contain;
  display: block;
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.6);
  border-radius: 4px;
  will-change: transform;
  pointer-events: none;
}

.viewer-live-video {
  position: absolute;
  inset: 0;
  width: auto;
  height: auto;
  max-width: 90vw;
  max-height: 88vh;
  margin: auto;
  object-fit: contain;
  border-radius: 4px;
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.6);
  pointer-events: none;
  transition: opacity 0.18s ease;
}

.viewer-live-badge {
  position: absolute;
  top: 20px;
  left: 24px;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 9px 0 6px;
  border: 1px solid rgba(255, 255, 255, 0.25);
  border-radius: 999px;
  color: #ffffff;
  background: rgba(15, 23, 42, 0.55);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.28);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
  cursor: pointer;
  user-select: none;
  transition: background-color 0.18s ease, border-color 0.18s ease, transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);
}

.viewer-live-badge:hover {
  background: rgba(15, 23, 42, 0.75);
  border-color: rgba(255, 255, 255, 0.45);
  transform: scale(1.04);
}

.viewer-live-badge.is-playing {
  background: rgba(16, 185, 129, 0.75);
  border-color: rgba(255, 255, 255, 0.5);
  box-shadow: 0 4px 16px rgba(16, 185, 129, 0.45);
}

.live-badge-rings,
.live-badge-rings::before,
.live-badge-rings::after,
.live-badge-rings span {
  display: block;
  width: 9px;
  height: 9px;
  border-radius: 50%;
}

.live-badge-rings {
  position: relative;
  flex: 0 0 9px;
  background: #ffffff;
  box-shadow: 0 0 0 1.5px rgba(255, 255, 255, 0.4);
}

.viewer-live-badge.is-playing .live-badge-rings {
  background: #ffffff;
  box-shadow: 0 0 0 1.5px rgba(255, 255, 255, 0.6);
}

.live-badge-rings::before,
.live-badge-rings::after,
.live-badge-rings span {
  position: absolute;
  top: 50%;
  left: 50%;
  content: '';
  border: 1px solid rgba(255, 255, 255, 0.75);
  transform: translate(-50%, -50%) scale(0.6);
  animation: live-viewer-ring-pulse 1.8s ease-out infinite;
}

.live-badge-rings::after {
  animation-delay: 0.6s;
}

.live-badge-rings span {
  animation-delay: 1.2s;
}

.viewer-live-loading {
  margin-left: 2px;
  font-size: 10px;
}

.viewer-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  color: rgba(255, 255, 255, 0.8);
  font-size: 14px;
}

.viewer-loading i {
  font-size: 32px;
  color: var(--brand-primary, #10b966);
}

/* 图片加载失败兜底：与实况视频失败提示保持同一套「说明 + 重试」样式。 */
.viewer-load-error {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 20px 24px;
  color: rgba(255, 255, 255, 0.8);
  font-size: 14px;
  border-radius: var(--radius-control, 8px);
}

.viewer-load-error > i {
  font-size: 32px;
  color: rgba(255, 255, 255, 0.55);
}

.viewer-retry-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 14px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.12);
  color: rgba(255, 255, 255, 0.9);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.18s ease, color 0.18s ease, border-color 0.18s ease;
}

.viewer-retry-btn:hover {
  background: rgba(255, 255, 255, 0.2);
  color: #ffffff;
}

.viewer-retry-btn i {
  font-size: 11px;
}

.viewer-bottombar {
  position: absolute;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 3002;
  display: flex;
  align-items: center;
  justify-content: center;
}

.viewer-control-island {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  background: rgba(15, 23, 42, 0.65);
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 999px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  transition: background-color 0.2s ease, border-color 0.2s ease, transform 0.2s ease;
}

.island-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: rgba(255, 255, 255, 0.85);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.18s cubic-bezier(0.4, 0, 0.2, 1), color 0.18s cubic-bezier(0.4, 0, 0.2, 1);
  white-space: nowrap;
}

.island-btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.12);
  color: #ffffff;
}

.island-btn.is-active {
  background: rgba(16, 185, 129, 0.28);
  color: #10b981;
  font-weight: 600;
}

.island-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.live-play-btn i {
  font-size: 11px;
}

.live-sound-btn i {
  font-size: 12px;
}

.island-divider {
  width: 1px;
  height: 16px;
  background: rgba(255, 255, 255, 0.16);
  margin: 0 2px;
}

.raw-image-btn i {
  font-size: 12px;
}

.raw-image-btn.is-loaded {
  color: #10b981;
  cursor: default;
}

@keyframes live-viewer-ring-pulse {
  0% {
    opacity: 0.84;
    transform: translate(-50%, -50%) scale(0.55);
  }
  100% {
    opacity: 0;
    transform: translate(-50%, -50%) scale(1.9);
  }
}

@media (prefers-reduced-motion: reduce) {
  .live-badge-rings::before,
  .live-badge-rings::after,
  .live-badge-rings span,
  .viewer-live-video {
    animation: none;
    transition: none;
  }

  .viewer-img.is-sliding,
  .viewer-ghost.is-sliding {
    transition: none;
  }
}

.image-viewer-backdrop.is-mobile-layout {
  --image-viewer-background: #000;
}

/* 横屏手机和平板同样避开状态栏和屏幕开孔。 */
.is-mobile-layout .viewer-topbar {
  height: auto;
  min-height: 44px;
  padding: var(--app-safe-area-top, 0px) calc(10px + var(--android-safe-area-right, 0px)) 0 calc(10px + var(--android-safe-area-left, 0px));
  padding-right: max(10px, var(--app-safe-area-right));
  padding-left: max(10px, var(--app-safe-area-left));
}

.is-mobile-layout .viewer-bottombar { bottom: calc(16px + var(--app-safe-area-bottom)); }
.is-mobile-layout .nav-prev { left: calc(8px + var(--app-safe-area-left)); }
.is-mobile-layout .nav-next { right: calc(8px + var(--app-safe-area-right)); }

@media (max-width: 720px) {
  .viewer-topbar {
    height: auto;
    min-height: 44px;
    flex-wrap: wrap;
    gap: 4px 8px;
    padding: var(--app-safe-area-top, 0px) calc(10px + var(--android-safe-area-right, 0px)) 0 calc(10px + var(--android-safe-area-left, 0px));
    padding-right: max(10px, var(--app-safe-area-right));
    padding-left: max(10px, var(--app-safe-area-left));
  }

  /* 桌面版整排按钮宽度（约 428px）超过手机可用宽度，这里压缩到能完整放下关闭按钮。 */
  .topbar-actions {
    gap: 2px;
    flex-wrap: wrap;
    justify-content: flex-end;
    margin-left: auto;
  }

  /* 桌面窄窗先留出固定的窗口按钮行，图片操作在下方居中完整显示。 */
  .viewer-topbar.has-window-controls .viewer-drag-region-trailing {
    display: none;
  }

  .viewer-topbar.has-window-controls .topbar-actions {
    flex: 1 0 100%;
    order: 1;
    gap: 2px;
    justify-content: center;
    margin-left: 0;
    padding-right: 0;
    padding-bottom: 4px;
  }

  .viewer-back-btn {
    height: 28px;
    padding: 0 10px 0 8px;
    font-size: 12px;
    gap: 4px;
  }

  .viewer-window-controls { min-height: 36px; }

  .viewer-btn {
    flex-shrink: 0;
    width: 32px;
    height: 32px;
    font-size: 14px;
  }

  .zoom-text {
    min-width: 32px;
    font-size: 12px;
  }

  .counter-text {
    font-size: 13px;
  }

  .nav-arrow {
    width: 40px;
    height: 40px;
    font-size: 16px;
    background: rgba(255, 255, 255, 0.1);
  }

  .nav-prev { left: 8px; }
  .nav-next { right: 8px; }

  .viewer-bottombar {
    bottom: calc(16px + var(--app-safe-area-bottom));
  }
}

.viewer-topbar.has-window-controls { padding-right: 0; }
.viewer-topbar.has-macos-controls { padding-left: var(--macos-traffic-light-safe-width); }
</style>
