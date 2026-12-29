import { nextTick, ref, type ComputedRef, type Ref } from 'vue';
import { CoolapkTauriAPI } from '../../../api/coolapk';
import { useSettingsStore } from '../../../stores/settings';
import { showLivePhotoCodecPrompt } from '../../../utils/livePhotoCodecPrompt';
import { resolveLivePhotoVideo, type FeedImageItem, type LivePhotoContextType } from '../../../utils/livePhoto';
import { detectLiveVideoCodec, getLiveVideoCodecSupport, logLiveVideoState, waitForDecodedVideoFrame, type LiveVideoCodec } from '../../../utils/liveVideoCodec';

export interface UseImageViewerLivePhotoOptions {
  viewerData: ComputedRef<{ contentId?: string | number; contentType?: LivePhotoContextType } | null>;
  currentItem: ComputedRef<FeedImageItem | null>;
  noImageMode: ComputedRef<boolean>;
  onClearMediaForNoImageMode: () => void;
}

export function decodeVideoHeader(encodedHeader: string): Uint8Array | null {
  try {
    const binary = atob(encodedHeader);
    return Uint8Array.from(binary, char => char.charCodeAt(0));
  } catch {
    return null;
  }
}

export function useImageViewerLivePhoto(options: UseImageViewerLivePhotoOptions) {
  const settingsStore = useSettingsStore();

  const liveVideoRef = ref<HTMLVideoElement | null>(null);
  const liveVideoUrl = ref('');
  const liveResolving = ref(false);
  const liveVideoPlaying = ref(false);
  const liveSoundEnabled = ref(false);
  const liveVideoError = ref(false);
  const liveVideoUnsupported = ref<LiveVideoCodec | null>(null);
  const liveVideoSource = ref<'metadata' | 'resolver' | 'none'>('none');
  const liveVideoFallbackAttempted = ref(false);

  let liveResolveSequence = 0;
  let livePlaybackSequence = 0;
  let liveUnsupportedNoticeUrl = '';
  const liveVideoCodecChecks = new Map<string, Promise<{ codec: LiveVideoCodec | null; unsupported: boolean }>>();

  function resetLiveState() {
    liveResolveSequence += 1;
    livePlaybackSequence += 1;
    liveResolving.value = false;
    liveVideoPlaying.value = false;
    liveSoundEnabled.value = settingsStore.settings.autoPlayLivePhotoSound;
    liveVideoError.value = false;
    liveVideoUnsupported.value = null;
    liveVideoFallbackAttempted.value = false;
    liveUnsupportedNoticeUrl = '';
    liveVideoSource.value = options.currentItem.value?.liveVideoUrl ? 'metadata' : 'none';
    const video = liveVideoRef.value;
    if (video) {
      video.pause();
      try {
        video.currentTime = 0;
      } catch {
        // 切图时旧视频还没有元数据时无需处理。
      }
    }
    liveVideoUrl.value = options.currentItem.value?.liveVideoUrl || '';
  }

  function clearLiveMedia() {
    liveResolveSequence += 1;
    livePlaybackSequence += 1;
    liveResolving.value = false;
    liveVideoUrl.value = '';
    liveVideoPlaying.value = false;
    liveVideoError.value = false;
    liveVideoUnsupported.value = null;
    liveVideoSource.value = 'none';
    liveVideoFallbackAttempted.value = false;
    liveUnsupportedNoticeUrl = '';
    liveVideoCodecChecks.clear();
    const video = liveVideoRef.value;
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
  }

  async function checkLiveVideoCodec(videoUrl: string): Promise<{ codec: LiveVideoCodec | null; unsupported: boolean }> {
    const cached = liveVideoCodecChecks.get(videoUrl);
    if (cached) return await cached;
    const check = (async () => {
      try {
        const header = decodeVideoHeader(await CoolapkTauriAPI.getLivePhotoVideoHeader(videoUrl));
        const codec = header ? detectLiveVideoCodec(header) : null;
        if (!codec) return { codec: null, unsupported: false };
        return { codec, unsupported: await getLiveVideoCodecSupport(codec) === 'unsupported' };
      } catch {
        return { codec: null, unsupported: false };
      }
    })();
    liveVideoCodecChecks.set(videoUrl, check);
    return await check;
  }

  function showUnsupportedLiveVideoToast(codec: LiveVideoCodec, force = false) {
    if (settingsStore.settings.suppressUnsupportedLivePhotoCodecPrompt) return;
    if (!force && liveUnsupportedNoticeUrl === liveVideoUrl.value) return;
    liveUnsupportedNoticeUrl = liveVideoUrl.value;
    void showLivePhotoCodecPrompt(codec, () => {
      settingsStore.settings.suppressUnsupportedLivePhotoCodecPrompt = true;
    });
  }

  async function playLiveVideo(forceUnsupportedNotice = false): Promise<boolean> {
    const video = liveVideoRef.value;
    if (!video || !liveVideoUrl.value || liveVideoError.value) return false;
    const playbackSequence = ++livePlaybackSequence;
    liveVideoPlaying.value = false;
    const codecCheck = await checkLiveVideoCodec(liveVideoUrl.value);
    if (playbackSequence !== livePlaybackSequence || video !== liveVideoRef.value) return false;
    if (codecCheck.unsupported && codecCheck.codec) {
      liveVideoUnsupported.value = codecCheck.codec;
      video.pause();
      showUnsupportedLiveVideoToast(codecCheck.codec, forceUnsupportedNotice);
      return false;
    }
    liveVideoUnsupported.value = null;
    video.loop = true;
    video.muted = !liveSoundEnabled.value;
    try {
      await video.play();
      const hasFrame = await waitForDecodedVideoFrame(video);
      if (playbackSequence !== livePlaybackSequence || video !== liveVideoRef.value) return false;
      liveVideoPlaying.value = hasFrame;
      logLiveVideoState(hasFrame ? 'viewer_playing' : 'viewer_frame_failed', video);
      return hasFrame;
    } catch (error) {
      if (playbackSequence !== livePlaybackSequence || video !== liveVideoRef.value) return false;
      logLiveVideoState('viewer_play_failed', video, error);
      liveVideoPlaying.value = false;
      // 自动播放策略拒绝时保留静态封面，用户点击播放按钮仍可重试。
      return false;
    }
  }

  async function resolveCurrentLiveVideo(force = false) {
    if (options.noImageMode.value) {
      options.onClearMediaForNoImageMode();
      return;
    }
    const item = options.currentItem.value;
    const sequence = ++liveResolveSequence;
    if (!item?.isLivePhoto) return;

    if (item.liveVideoUrl && !force) {
      liveVideoSource.value = 'metadata';
      await nextTick();
      if (sequence === liveResolveSequence) await playLiveVideo();
      return;
    }

    liveResolving.value = true;
    try {
      const videoUrl = await resolveLivePhotoVideo(
        item,
        options.viewerData.value?.contentId,
        options.viewerData.value?.contentType || 'feed',
        { force },
      );
      if (sequence !== liveResolveSequence) return;
      if (!videoUrl) {
        liveVideoError.value = true;
        return;
      }
      liveVideoSource.value = 'resolver';
      liveVideoUrl.value = videoUrl;
      await nextTick();
      await playLiveVideo();
    } catch (error) {
      if (sequence === liveResolveSequence) {
        liveVideoError.value = true;
        console.warn('Live Photo 查看器加载失败：', error);
      }
    } finally {
      if (sequence === liveResolveSequence) liveResolving.value = false;
    }
  }

  function handleLiveCanPlay() {
    void playLiveVideo();
  }

  async function retryLiveVideoThroughResolver() {
    const item = options.currentItem.value;
    if (!item?.isLivePhoto || liveVideoFallbackAttempted.value || !item.sourceUrl) return;

    liveVideoFallbackAttempted.value = true;
    livePlaybackSequence += 1;
    liveVideoError.value = false;
    liveVideoPlaying.value = false;
    liveVideoUnsupported.value = null;
    liveVideoSource.value = 'none';
    liveVideoUrl.value = '';
    await nextTick();
    await resolveCurrentLiveVideo(true);
  }

  async function handleLiveVideoError(event: Event) {
    // 切换地址时旧 video 节点可能晚到一步派发 error，不能覆盖新解析结果。
    const video = liveVideoRef.value;
    if (!video || event.target !== video) return;
    logLiveVideoState('viewer_media_failed', video);
    const codecCheck = await checkLiveVideoCodec(liveVideoUrl.value);
    if (event.target !== liveVideoRef.value) return;
    if (codecCheck.unsupported && codecCheck.codec) {
      liveVideoUnsupported.value = codecCheck.codec;
      liveVideoPlaying.value = false;
      showUnsupportedLiveVideoToast(codecCheck.codec);
      return;
    }
    liveVideoError.value = true;
    liveVideoPlaying.value = false;
    // imageUriList 里的 liveVideoUrl 可能是旧的直链；失败后按 APK 重新解析一次。
    if (liveVideoSource.value === 'metadata') {
      void retryLiveVideoThroughResolver();
    }
  }

  async function toggleLivePlayback() {
    const video = liveVideoRef.value;
    if (!video || !liveVideoUrl.value) return;
    if (liveVideoUnsupported.value) {
      showUnsupportedLiveVideoToast(liveVideoUnsupported.value, true);
      return;
    }
    if (video.paused) {
      if (liveVideoError.value && liveVideoSource.value === 'metadata') {
        await retryLiveVideoThroughResolver();
        return;
      }
      liveVideoError.value = false;
      await playLiveVideo(true);
    } else {
      livePlaybackSequence += 1;
      video.pause();
      liveVideoPlaying.value = false;
    }
  }

  async function toggleLiveSound() {
    if (!liveVideoUrl.value) return;
    liveSoundEnabled.value = !liveSoundEnabled.value;
    const video = liveVideoRef.value;
    if (!video) return;
    video.muted = !liveSoundEnabled.value;
    if (liveSoundEnabled.value && video.paused) await playLiveVideo();
  }

  return {
    liveVideoRef,
    liveVideoUrl,
    liveResolving,
    liveVideoPlaying,
    liveSoundEnabled,
    liveVideoError,
    liveVideoUnsupported,
    liveVideoSource,
    liveVideoFallbackAttempted,
    resetLiveState,
    clearLiveMedia,
    playLiveVideo,
    resolveCurrentLiveVideo,
    handleLiveCanPlay,
    retryLiveVideoThroughResolver,
    handleLiveVideoError,
    toggleLivePlayback,
    toggleLiveSound,
  };
}
