import { ref, type ComputedRef, type Ref } from 'vue';
import { preparePublishVideo, type PublishVideo } from '../../../utils/publishVideo';
import { movePublishImage, originalLiveCompanions, preparePublishImage, type PublishImage } from '../../../utils/publishMedia';
import { showToast } from '../../../utils/toast';
import type { PublishMode } from '../../../types/publish';
import { MAX_PUBLISH_IMAGES } from './usePublishRichEditor';

export interface UsePublishMediaManagerOptions {
  isPublishOpen: () => boolean;
  getOpenRevision: () => number;
  publishMode: Ref<PublishMode>;
  isEditMode: ComputedRef<boolean>;
  canAttachVideo: ComputedRef<boolean>;
  images: Ref<PublishImage[]>;
  videoAttachment: Ref<PublishVideo | undefined>;
  submitting: Ref<boolean>;
  processingMedia: Ref<boolean>;
  showMore: Ref<boolean>;
  errorMessage: Ref<string>;
  articleComposer: Ref<{ openImagePicker?: () => void } | null>;
}

// 图片入口也接受视频：选中视频时按视频动态处理，避免系统相册「图片与视频」入口选到视频后被拒绝。
export function isVideoLikeFile(file: File) {
  return /^video\//i.test(file.type) || /\.(mov|mp4|m4v)$/i.test(file.name);
}

export function usePublishMediaManager(options: UsePublishMediaManagerOptions) {
  const dragImageIndex = ref(-1);
  const videoInputRef = ref<HTMLInputElement | null>(null);
  const imageInputRef = ref<HTMLInputElement | null>(null);
  const videoPickerHint = ref('');

  function clearVideo() {
    if (options.videoAttachment.value) URL.revokeObjectURL(options.videoAttachment.value.preview);
    options.videoAttachment.value = undefined;
  }

  function openVideoPicker() {
    videoPickerHint.value = '';
    if (options.submitting.value || options.processingMedia.value) return;
    if (options.images.value.length) { videoPickerHint.value = '视频和图片不能同时发布，请先移除已选图片'; return; }
    const input = videoInputRef.value;
    if (!input) { videoPickerHint.value = '视频选择器暂不可用，请重新打开发布窗口'; return; }
    options.showMore.value = false;
    try { if (typeof input.showPicker === 'function') input.showPicker(); else input.click(); }
    catch { input.click(); }
  }

  function triggerImageUpload() {
    if (options.publishMode.value === 'article') {
      options.articleComposer.value?.openImagePicker?.();
      return;
    }
    if (options.images.value.length >= MAX_PUBLISH_IMAGES) {
      options.errorMessage.value = `最多只能添加 ${MAX_PUBLISH_IMAGES} 张图片`;
      return;
    }
    imageInputRef.value?.click();
  }

  async function attachVideoFile(file: File, revision: number) {
    const video = await preparePublishVideo(file);
    if (revision !== options.getOpenRevision() || !options.isPublishOpen() || !options.canAttachVideo.value) {
      URL.revokeObjectURL(video.preview);
      return;
    }
    clearVideo();
    options.videoAttachment.value = video;
    options.showMore.value = false;
  }

  async function handleVideoSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !options.canAttachVideo.value || options.submitting.value || options.processingMedia.value || options.images.value.length) return;
    videoPickerHint.value = '';
    const revision = options.getOpenRevision();
    options.processingMedia.value = true;
    options.errorMessage.value = '';
    try { await attachVideoFile(file, revision); }
    catch (error) { options.errorMessage.value = error instanceof Error ? error.message : String(error); }
    finally { options.processingMedia.value = false; }
  }

  async function handleImageSelected(e: Event) {
    const target = e.target as HTMLInputElement;
    const files = target.files ? Array.from(target.files) : [];
    target.value = '';
    if (!files.length || options.submitting.value || options.processingMedia.value || options.videoAttachment.value) return;
    videoPickerHint.value = '';
    const revision = options.getOpenRevision();
    options.processingMedia.value = true;
    options.errorMessage.value = '';
    try {
      const companions = await originalLiveCompanions(files);
      if (revision !== options.getOpenRevision()) { showToast('已切换草稿，本次选择的图片已丢弃', 'info'); return; }
      // 实况原片的动态文件只作为照片的伴生文件；其余视频按普通视频动态处理。
      const companionFiles = new Set(companions.values());
      const videoFiles = files.filter(file => isVideoLikeFile(file) && !companionFiles.has(file));
      if (options.canAttachVideo.value && videoFiles.length > 1) {
        options.errorMessage.value = '一次只能添加一个视频，请重新选择';
        return;
      }
      for (const image of options.images.value) {
        if (image.liveIdentifier && !image.liveVideo && companions.has(image.liveIdentifier)) {
          image.liveVideo = companions.get(image.liveIdentifier);
          image.url = undefined;
        }
      }
      const photoFiles = files.filter(file => !/\.(mov|mp4)$/i.test(file.name) && !isVideoLikeFile(file));
      const remain = MAX_PUBLISH_IMAGES - options.images.value.length;
      let dropped = 0;
      if (photoFiles.length > remain) options.errorMessage.value = `最多只能添加 ${MAX_PUBLISH_IMAGES} 张图片`;
      // 顺序读取保证选择顺序，某张图片出错时保留其他可用图片。
      for (const file of photoFiles.slice(0, remain)) {
        try {
          const image = await preparePublishImage(file);
          if (image.liveIdentifier && !image.liveVideo) image.liveVideo = companions.get(image.liveIdentifier);
          if (revision !== options.getOpenRevision() || !options.isPublishOpen()) dropped++;
          else if (options.images.value.length < MAX_PUBLISH_IMAGES) options.images.value.push(image);
        } catch (failure) {
          options.errorMessage.value = `${file.name}：${failure instanceof Error ? failure.message : String(failure)}`;
        }
      }
      if (dropped) showToast(`已切换草稿，${dropped} 张解析完成的图片未添加`, 'info');
      if (videoFiles.length) {
        // 保留实况照片的伴生文件，单独选中的普通视频受当前发布模式限制。
        if (options.isEditMode.value) options.errorMessage.value = '编辑已有动态时无法添加视频，请选择图片';
        else if (!options.canAttachVideo.value) options.errorMessage.value = '当前发布类型不支持视频，请选择图片';
        else if (photoFiles.length) options.errorMessage.value = '视频和图片不能同时发布，请分开选择';
        else if (options.images.value.length) options.errorMessage.value = '视频和图片不能同时发布，请先移除已选图片';
        else await attachVideoFile(videoFiles[0], revision);
      } else if (!photoFiles.length && !companions.size) {
        options.errorMessage.value = '所选文件既不是图片也不是可上传的视频，请重新选择';
      }
    } catch (failure) {
      options.errorMessage.value = failure instanceof Error ? failure.message : String(failure);
    } finally {
      options.processingMedia.value = false;
    }
  }

  // 保持照片的 DOM 标识稳定，排序时不因下标变化而重建图片和实况选项。
  const imageDragKeys = new WeakMap<PublishImage, string>();
  let imageDragSerial = 0;
  function imageDragKey(image: PublishImage): string {
    let key = imageDragKeys.get(image);
    if (!key) { key = String(++imageDragSerial); imageDragKeys.set(image, key); }
    return key;
  }

  let imageDrag: {
    pointerId: number;
    key: string;
    x: number;
    y: number;
    scroll: HTMLElement | null;
    scrollTop: number;
    slots: DOMRect[];
    active: boolean;
  } | null = null;

  function finishImageDrag() {
    imageDrag = null;
    dragImageIndex.value = -1;
    document.removeEventListener('pointermove', moveImageDrag);
    document.removeEventListener('pointerup', endImageDrag);
    document.removeEventListener('pointercancel', endImageDrag);
    window.removeEventListener('blur', finishImageDrag);
  }

  function moveImageDrag(event: PointerEvent) {
    const drag = imageDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (options.submitting.value) { finishImageDrag(); return; }
    if (!drag.active && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
    drag.active = true;
    event.preventDefault();
    const from = options.images.value.findIndex(image => imageDragKey(image) === drag.key);
    const scrollDelta = (drag.scroll?.scrollTop ?? drag.scrollTop) - drag.scrollTop;
    const pointerY = event.clientY + scrollDelta;
    let to = drag.slots.findIndex(slot => event.clientX >= slot.left && event.clientX <= slot.right && pointerY >= slot.top && pointerY <= slot.bottom);
    if (to < 0 && drag.slots.length) {
      to = drag.slots.reduce((closest, slot, slotIndex) => {
        const distance = Math.hypot(event.clientX - (slot.left + slot.right) / 2, pointerY - (slot.top + slot.bottom) / 2);
        const closestSlot = drag.slots[closest];
        return distance < Math.hypot(event.clientX - (closestSlot.left + closestSlot.right) / 2, pointerY - (closestSlot.top + closestSlot.bottom) / 2) ? slotIndex : closest;
      }, 0);
    }
    if (from >= 0 && to >= 0 && from !== to) options.images.value = movePublishImage(options.images.value, from, to);
    dragImageIndex.value = options.images.value.findIndex(image => imageDragKey(image) === drag.key);
    // 窗口较小时靠近编辑区边缘滚动，继续拖动时能看到下面的图片。
    if (drag.scroll) {
      const bounds = drag.scroll.getBoundingClientRect();
      if (event.clientY < bounds.top + 28) drag.scroll.scrollTop -= 16;
      else if (event.clientY > bounds.bottom - 28) drag.scroll.scrollTop += 16;
    }
  }

  function endImageDrag(event: PointerEvent) {
    if (event.pointerId === imageDrag?.pointerId) finishImageDrag();
  }

  // 用指针事件避开桌面窗口的系统文件拖放处理，实况原片始终随照片一起移动。
  function beginImageDrag(event: PointerEvent, index: number) {
    if (event.button !== 0 || options.submitting.value || options.processingMedia.value || (event.target as HTMLElement).closest('button, select, input')) return;
    const grid = (event.currentTarget as HTMLElement).closest<HTMLElement>('.publish-media-preview');
    if (!grid) return;
    finishImageDrag();
    const scroll = grid.closest<HTMLElement>('.publish-compose-scroll');
    imageDrag = {
      pointerId: event.pointerId,
      key: imageDragKey(options.images.value[index]),
      x: event.clientX,
      y: event.clientY,
      scroll,
      scrollTop: scroll?.scrollTop ?? 0,
      slots: Array.from(grid.querySelectorAll<HTMLElement>('.media-item')).map(item => item.getBoundingClientRect()),
      active: false,
    };
    event.preventDefault();
    document.addEventListener('pointermove', moveImageDrag, { passive: false });
    document.addEventListener('pointerup', endImageDrag);
    document.addEventListener('pointercancel', endImageDrag);
    window.addEventListener('blur', finishImageDrag);
  }

  function removeImage(index: number) {
    if (options.submitting.value) return;
    options.images.value.splice(index, 1);
    if (!options.images.value.length) videoPickerHint.value = '';
  }

  return {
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
  };
}
