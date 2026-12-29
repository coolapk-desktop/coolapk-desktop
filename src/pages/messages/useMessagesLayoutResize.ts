import { computed, nextTick, ref, type Ref } from 'vue';

export const DEFAULT_SIDEBAR_WIDTH = 320;
export const MIN_SIDEBAR_WIDTH = 220;
export const MAX_SIDEBAR_WIDTH = 500;

export const DEFAULT_INPUT_HEIGHT = 160;
// 最小高度需容纳工具栏、正文和发送按钮，避免拖小时底部操作区被裁切。
export const MIN_INPUT_HEIGHT = 160;
export const MAX_INPUT_HEIGHT = 600;

function getStoredNumber(key: string, fallback: number, min: number, max: number): number {
  try {
    const saved = localStorage.getItem(key);
    if (saved) {
      const val = parseInt(saved, 10);
      if (!Number.isNaN(val) && val >= min && val <= max) return val;
    }
  } catch {}
  return fallback;
}

export interface UseMessagesLayoutResizeOptions {
  pendingImageCount: () => number;
  editorRef: Ref<HTMLDivElement | null>;
}

export function useMessagesLayoutResize(options: UseMessagesLayoutResizeOptions) {
  const sidebarWidth = ref<number>(getStoredNumber('coolapk_messages_sidebar_width', DEFAULT_SIDEBAR_WIDTH, MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH));
  const inputAreaHeight = ref<number>(getStoredNumber('coolapk_messages_input_height', DEFAULT_INPUT_HEIGHT, MIN_INPUT_HEIGHT, MAX_INPUT_HEIGHT));
  const visibleInputHeight = computed(() => Math.max(options.pendingImageCount() > 0 ? 240 : MIN_INPUT_HEIGHT, inputAreaHeight.value));
  const isInputFullscreen = ref(false);

  function toggleInputFullscreen() {
    isInputFullscreen.value = !isInputFullscreen.value;
    void nextTick(() => {
      options.editorRef.value?.focus();
    });
  }

  // 侧边栏宽度拖拽
  let isDraggingSidebar = false;
  let startSidebarX = 0;
  let startSidebarWidth = DEFAULT_SIDEBAR_WIDTH;

  function onMouseMoveSidebar(event: MouseEvent) {
    if (!isDraggingSidebar) return;
    const delta = event.clientX - startSidebarX;
    const newWidth = Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, startSidebarWidth + delta));
    sidebarWidth.value = newWidth;
  }

  function stopResizeSidebar() {
    if (!isDraggingSidebar) return;
    isDraggingSidebar = false;
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    window.removeEventListener('mousemove', onMouseMoveSidebar);
    window.removeEventListener('mouseup', stopResizeSidebar);
    try {
      localStorage.setItem('coolapk_messages_sidebar_width', String(sidebarWidth.value));
    } catch {}
  }

  function startResizeSidebar(event: MouseEvent) {
    event.preventDefault();
    isDraggingSidebar = true;
    startSidebarX = event.clientX;
    startSidebarWidth = sidebarWidth.value;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    window.addEventListener('mousemove', onMouseMoveSidebar);
    window.addEventListener('mouseup', stopResizeSidebar);
  }

  function resetSidebarWidth() {
    sidebarWidth.value = DEFAULT_SIDEBAR_WIDTH;
    try {
      localStorage.setItem('coolapk_messages_sidebar_width', String(DEFAULT_SIDEBAR_WIDTH));
    } catch {}
  }

  // 输入框高度拖拽
  let isDraggingInput = false;
  let startInputY = 0;
  let startInputHeight = DEFAULT_INPUT_HEIGHT;

  function onMouseMoveInput(event: PointerEvent) {
    if (!isDraggingInput) return;
    const delta = startInputY - event.clientY; // 向上拖拽增大输入框高度
    const maxAllowed = typeof window !== 'undefined' ? Math.floor(window.innerHeight * 0.8) : MAX_INPUT_HEIGHT;
    const minAllowed = options.pendingImageCount() > 0 ? 240 : MIN_INPUT_HEIGHT;
    const newHeight = Math.max(minAllowed, Math.min(maxAllowed, startInputHeight + delta));
    inputAreaHeight.value = newHeight;
  }

  function stopResizeInput() {
    if (!isDraggingInput) return;
    isDraggingInput = false;
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    window.removeEventListener('pointermove', onMouseMoveInput);
    window.removeEventListener('pointerup', stopResizeInput);
    window.removeEventListener('pointercancel', stopResizeInput);
    try {
      localStorage.setItem('coolapk_messages_input_height', String(inputAreaHeight.value));
    } catch {}
  }

  function startResizeInput(event: PointerEvent) {
    if (event.button !== 0) return;
    event.preventDefault();
    isDraggingInput = true;
    startInputY = event.clientY;
    startInputHeight = visibleInputHeight.value;
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';

    window.addEventListener('pointermove', onMouseMoveInput);
    window.addEventListener('pointerup', stopResizeInput);
    window.addEventListener('pointercancel', stopResizeInput);
  }

  function resetInputHeight() {
    inputAreaHeight.value = DEFAULT_INPUT_HEIGHT;
    try {
      localStorage.setItem('coolapk_messages_input_height', String(DEFAULT_INPUT_HEIGHT));
    } catch {}
  }

  function cleanupResizeListeners() {
    if (isDraggingSidebar) stopResizeSidebar();
    if (isDraggingInput) stopResizeInput();
  }

  return {
    sidebarWidth,
    inputAreaHeight,
    visibleInputHeight,
    isInputFullscreen,
    toggleInputFullscreen,
    startResizeSidebar,
    stopResizeSidebar,
    resetSidebarWidth,
    startResizeInput,
    stopResizeInput,
    resetInputHeight,
    cleanupResizeListeners,
  };
}
