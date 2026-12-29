import { computed, ref, watch, type ComputedRef, type Ref } from 'vue';
import type { RouteLocationNormalizedLoaded } from 'vue-router';
import { usePersistedColumnResize } from '../../composables/usePersistedColumnResize';
import type { useAppStore } from '../../stores/app';
import type { useSettingsStore } from '../../stores/settings';
import { observeResizeOnFrame } from '../../utils/observeResizeOnFrame';
import {
  DEFAULT_LEFT_WIDTH,
  DEFAULT_RIGHT_WIDTH,
  MAX_LEFT_WIDTH,
  MAX_RIGHT_WIDTH,
  MIN_CENTER_WIDTH,
  MIN_LEFT_WIDTH,
  MIN_RIGHT_WIDTH,
} from './topicHubHelpers';

export interface UseTopicHubLayoutOptions {
  route: RouteLocationNormalizedLoaded;
  settingsStore: ReturnType<typeof useSettingsStore>;
  appStore: ReturnType<typeof useAppStore>;
  viewMode: ComputedRef<'grid' | 'split'>;
  activeTopicTag: ComputedRef<string>;
  readingNavigation: { hidden: Readonly<Ref<boolean>> } | undefined;
  onBackToGrid: () => void;
}

export function useTopicHubLayout(options: UseTopicHubLayoutOptions) {
  const {
    route,
    settingsStore,
    appStore,
    viewMode,
    activeTopicTag,
    readingNavigation,
    onBackToGrid,
  } = options;

  const topicGlassJoined = ref(false);

  /** 聚合页的标题条覆盖在滚动内容上，栏目吸顶后使用同一玻璃表面，所有平台保持一致。 */
  function updateTopicGlass(event: Event) {
    const scroller = event.target;
    if (!(scroller instanceof Element) || !scroller.classList.contains('page-container')) return;
    const header = scroller.closest('.split-center-main')?.querySelector('.single-column-top-nav');
    const controls = scroller.querySelector('.topic-sticky-controls');
    topicGlassJoined.value = Boolean(header && controls && controls.getBoundingClientRect().top <= header.getBoundingClientRect().bottom + 1);
  }
  watch(activeTopicTag, () => { topicGlassJoined.value = false; });

  const isCategoryPickerOpen = ref(false);
  const isMobileSubtopicPickerOpen = ref(false);
  const isRightAsideUserClosed = ref(!settingsStore.settings.desktopCommentsOnRight);
  const isLeftSidebarCollapsed = ref(false);
  const isSidebarHovered = ref(false);
  watch(() => settingsStore.settings.desktopCommentsOnRight, (show) => { isRightAsideUserClosed.value = !show; }, { immediate: true });

  const leftSidebarWidth = ref(DEFAULT_LEFT_WIDTH);
  // 共用调节逻辑，沿用话题栏已有的存储键以保留之前保存的宽度。
  const {
    visibleWidth: rightAsideWidth,
    startResize: startResizeRight,
    resetWidth: resetRightWidth,
    resizeWithKeyboard: resizeRightWithKeyboard,
  } = usePersistedColumnResize({
    storageKey: 'coolapk_topic_hub_right_width',
    defaultWidth: () => DEFAULT_RIGHT_WIDTH,
    limits: () => ({ min: MIN_RIGHT_WIDTH, max: MAX_RIGHT_WIDTH }),
    direction: -1,
  });

  const pageRootRef = ref<HTMLElement | null>(null);
  const categoryPickerRef = ref<HTMLElement | null>(null);
  const subtopicPickerRef = ref<HTMLElement | null>(null);

  // 窗口与版面自适应监听
  const viewportWidth = ref(typeof window !== 'undefined' ? window.innerWidth : 1280);
  const pageContentWidth = ref(viewportWidth.value);
  let stopObservingPageResize: (() => void) | undefined;

  function updatePageContentWidth() {
    const width = pageRootRef.value?.clientWidth || 0;
    if (width > 0) pageContentWidth.value = width;
  }

  function handleResize() {
    if (typeof window !== 'undefined') {
      viewportWidth.value = window.innerWidth;
    }
    updatePageContentWidth();
  }

  function startObservingPageResize() {
    if (pageRootRef.value) stopObservingPageResize = observeResizeOnFrame(pageRootRef.value, updatePageContentWidth);
  }

  function stopPageResizeObserver() {
    stopObservingPageResize?.();
    stopObservingPageResize = undefined;
  }

  // 响应式断点判定：
  // 三栏模式: >= 1150px (左子话题 + 中动态流 + 右评论面板)
  // 双栏模式: 768px ~ 1149px (去掉右边评论，左子话题 + 中动态流)
  // 单栏模式: < 768px (去掉左边和右边，仅展示中间动态信息流)
  const isThreeColumnMode = computed(() => viewportWidth.value >= 1150);
  const isTwoColumnMode = computed(() => viewportWidth.value >= 768 && viewportWidth.value < 1150);
  const isOneColumnMode = computed(() => viewportWidth.value < 768);
  const topicReadingHidden = computed(() => isOneColumnMode.value && Boolean(readingNavigation?.hidden.value));
  watch(topicReadingHidden, (hidden) => { if (hidden) isMobileSubtopicPickerOpen.value = false; });

  // 左侧子话题栏实际展示判定（需屏幕允许且未被手动折叠）
  const showLeftSidebarActual = computed(() => {
    return viewportWidth.value >= 768 && !isLeftSidebarCollapsed.value;
  });

  // 右侧评论区至少需要为中间动态流和自身保留最小宽度，避免超出应用窗口后被裁切。
  const availableRightWidth = computed(() => {
    const leftWidth = showLeftSidebarActual.value ? leftSidebarWidth.value : 0;
    return pageContentWidth.value - leftWidth - MIN_CENTER_WIDTH;
  });

  // 总开关关闭时禁止显示右侧评论，页面内的临时展开状态不能绕过设置。
  const showRightAsidePanel = computed(() => {
    return settingsStore.settings.desktopCommentsOnRight
      && isThreeColumnMode.value
      && !isRightAsideUserClosed.value
      && availableRightWidth.value >= MIN_RIGHT_WIDTH;
  });

  const activeColumnCount = computed(() => {
    if (showRightAsidePanel.value && showLeftSidebarActual.value) return 3;
    if (isOneColumnMode.value || (!showLeftSidebarActual.value && (!isThreeColumnMode.value || isRightAsideUserClosed.value))) return 1;
    return 2;
  });

  // 兼容历史上保存过的较大右栏宽度：随当前窗口可用空间收缩，但不修改用户偏好值。
  const visibleRightAsideWidth = computed(() => {
    return Math.min(
      rightAsideWidth.value,
      Math.max(MIN_RIGHT_WIDTH, availableRightWidth.value),
    );
  });

  // 浮动展开按钮仅在三栏模式且被手动关闭时展示
  const canShowFloatingExpandBtn = computed(() => {
    return settingsStore.settings.desktopCommentsOnRight && isThreeColumnMode.value && isRightAsideUserClosed.value;
  });

  function toggleLeftSidebar() {
    isLeftSidebarCollapsed.value = !isLeftSidebarCollapsed.value;
    try {
      localStorage.setItem('coolapk_topic_hub_left_collapsed', isLeftSidebarCollapsed.value ? '1' : '0');
    } catch {}
  }

  /* ================= 宽度拖拽调节逻辑 ================= */
  let isDraggingLeft = false;
  let startLeftX = 0;
  let startLeftW = DEFAULT_LEFT_WIDTH;

  function startResizeLeft(e: MouseEvent) {
    isDraggingLeft = true;
    startLeftX = e.clientX;
    startLeftW = leftSidebarWidth.value;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    window.addEventListener('mousemove', onMouseMoveLeft);
    window.addEventListener('mouseup', stopResizeLeft);
  }

  function onMouseMoveLeft(e: MouseEvent) {
    if (!isDraggingLeft) return;
    const delta = e.clientX - startLeftX;
    const newWidth = Math.min(MAX_LEFT_WIDTH, Math.max(MIN_LEFT_WIDTH, startLeftW + delta));
    leftSidebarWidth.value = newWidth;
  }

  function stopResizeLeft() {
    if (!isDraggingLeft) return;
    isDraggingLeft = false;
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    window.removeEventListener('mousemove', onMouseMoveLeft);
    window.removeEventListener('mouseup', stopResizeLeft);
    try {
      localStorage.setItem('coolapk_topic_hub_left_width', String(leftSidebarWidth.value));
    } catch {}
  }

  function resetLeftWidth() {
    leftSidebarWidth.value = DEFAULT_LEFT_WIDTH;
    try {
      localStorage.setItem('coolapk_topic_hub_left_width', String(DEFAULT_LEFT_WIDTH));
    } catch {}
  }

  function loadPersistedSettings() {
    try {
      const savedLeftW = localStorage.getItem('coolapk_topic_hub_left_width');
      if (savedLeftW) {
        const n = Number(savedLeftW);
        if (!isNaN(n) && n >= MIN_LEFT_WIDTH && n <= MAX_LEFT_WIDTH) {
          leftSidebarWidth.value = n;
        }
      }
      const savedLeftCollapsed = localStorage.getItem('coolapk_topic_hub_left_collapsed');
      if (savedLeftCollapsed === '1') {
        isLeftSidebarCollapsed.value = true;
      }
    } catch {}
  }

  function toggleCategoryPicker() {
    isCategoryPickerOpen.value = !isCategoryPickerOpen.value;
  }

  function handleGlobalKeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape' || e.defaultPrevented || route.path !== '/topics' || viewMode.value !== 'split' || appStore.isPublishOpen) return;
    if (isMobileSubtopicPickerOpen.value) { isMobileSubtopicPickerOpen.value = false; return; }
    onBackToGrid();
  }

  function handleClickOutside(e: MouseEvent) {
    if (categoryPickerRef.value && !categoryPickerRef.value.contains(e.target as Node)) {
      isCategoryPickerOpen.value = false;
    }
    if (subtopicPickerRef.value && !subtopicPickerRef.value.contains(e.target as Node)) {
      isMobileSubtopicPickerOpen.value = false;
    }
  }

  return {
    topicGlassJoined,
    updateTopicGlass,
    isCategoryPickerOpen,
    isMobileSubtopicPickerOpen,
    isRightAsideUserClosed,
    isLeftSidebarCollapsed,
    isSidebarHovered,
    leftSidebarWidth,
    rightAsideWidth,
    startResizeRight,
    resetRightWidth,
    resizeRightWithKeyboard,
    pageRootRef,
    categoryPickerRef,
    subtopicPickerRef,
    viewportWidth,
    pageContentWidth,
    updatePageContentWidth,
    handleResize,
    startObservingPageResize,
    stopPageResizeObserver,
    isThreeColumnMode,
    isTwoColumnMode,
    isOneColumnMode,
    topicReadingHidden,
    activeColumnCount,
    showLeftSidebarActual,
    availableRightWidth,
    showRightAsidePanel,
    visibleRightAsideWidth,
    canShowFloatingExpandBtn,
    toggleLeftSidebar,
    startResizeLeft,
    stopResizeLeft,
    resetLeftWidth,
    loadPersistedSettings,
    toggleCategoryPicker,
    handleGlobalKeydown,
    handleClickOutside,
  };
}
