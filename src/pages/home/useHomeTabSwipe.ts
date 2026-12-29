import type { ComputedRef, Ref } from 'vue';
import type { ConfigPageTab } from '../../types/settings';
import { getTabKey } from './homeTabHelpers';

export interface UseHomeTabSwipeOptions {
  embedded: () => boolean;
  feedScrollContainer: Ref<HTMLElement | null>;
  subChannelsContainer: Ref<HTMLElement | null>;
  followSubChannelsContainer: Ref<HTMLElement | null>;
  orderedDynamicTabs: ComputedRef<ConfigPageTab[]>;
  activeTab: Ref<string>;
}

const HOME_TAB_SWIPE_THRESHOLD = 56;

export function useHomeTabSwipe(options: UseHomeTabSwipeOptions) {
  let feedPointerStart: { pointerId: number; x: number; y: number } | null = null;
  let wheelGestureDelta = 0;
  let wheelGestureHandled = false;
  let wheelGestureIdleTimer: ReturnType<typeof setTimeout> | null = null;
  let suppressNextFeedClick = false;

  function handleSubChannelsWheel(e: WheelEvent) {
    if (options.subChannelsContainer.value && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      options.subChannelsContainer.value.scrollLeft += e.deltaY;
    }
  }

  function handleFollowSubChannelsWheel(e: WheelEvent) {
    if (options.followSubChannelsContainer.value && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      options.followSubChannelsContainer.value.scrollLeft += e.deltaY;
    }
  }

  function isInsideHorizontalScroller(target: EventTarget | null): boolean {
    const feedContainer = options.feedScrollContainer.value;
    let element = target instanceof Element ? target as HTMLElement : null;
    while (element && element !== feedContainer) {
      const overflowX = window.getComputedStyle(element).overflowX;
      if ((overflowX === 'auto' || overflowX === 'scroll') && element.scrollWidth > element.clientWidth + 1) {
        return true;
      }
      element = element.parentElement;
    }
    return false;
  }

  function activateAdjacentHomeTab(direction: -1 | 1): boolean {
    const tabs = options.orderedDynamicTabs.value;
    const currentIndex = tabs.findIndex((tab) => getTabKey(tab) === options.activeTab.value);
    const nextTab = tabs[currentIndex + direction];
    if (!nextTab) return false;
    options.activeTab.value = getTabKey(nextTab);
    return true;
  }

  function handleFeedHorizontalWheel(event: WheelEvent) {
    if (options.embedded()) return;
    if (Math.abs(event.deltaX) <= Math.abs(event.deltaY) || isInsideHorizontalScroller(event.target)) return;

    wheelGestureDelta += event.deltaX;
    if (!wheelGestureHandled && Math.abs(wheelGestureDelta) >= HOME_TAB_SWIPE_THRESHOLD) {
      const changed = activateAdjacentHomeTab(wheelGestureDelta > 0 ? 1 : -1);
      wheelGestureHandled = changed;
      wheelGestureDelta = 0;
      if (changed) event.preventDefault();
    }

    if (wheelGestureIdleTimer) clearTimeout(wheelGestureIdleTimer);
    wheelGestureIdleTimer = setTimeout(() => {
      wheelGestureDelta = 0;
      wheelGestureHandled = false;
      wheelGestureIdleTimer = null;
    }, 260);
  }

  function handleFeedPointerDown(event: PointerEvent) {
    if (options.embedded()) return;
    if (!event.isPrimary || event.pointerType === 'mouse' || isInsideHorizontalScroller(event.target)) return;
    if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    feedPointerStart = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  }

  function handleFeedPointerUp(event: PointerEvent) {
    const start = feedPointerStart;
    if (!start || event.pointerId !== start.pointerId) return;
    feedPointerStart = null;

    const deltaX = event.clientX - start.x;
    const deltaY = event.clientY - start.y;
    if (Math.abs(deltaX) < HOME_TAB_SWIPE_THRESHOLD || Math.abs(deltaX) < Math.abs(deltaY) * 1.25) return;
    if (activateAdjacentHomeTab(deltaX < 0 ? 1 : -1)) {
      suppressNextFeedClick = true;
      window.setTimeout(() => { suppressNextFeedClick = false; }, 0);
      event.preventDefault();
    }
  }

  function handleFeedPointerCancel(event: PointerEvent) {
    if (feedPointerStart?.pointerId === event.pointerId) feedPointerStart = null;
  }

  function handleFeedClickCapture(event: MouseEvent) {
    if (!suppressNextFeedClick) return;
    suppressNextFeedClick = false;
    event.preventDefault();
    event.stopPropagation();
  }

  function resetHomeTabSwipeState() {
    feedPointerStart = null;
    suppressNextFeedClick = false;
    wheelGestureDelta = 0;
    wheelGestureHandled = false;
    if (wheelGestureIdleTimer) {
      clearTimeout(wheelGestureIdleTimer);
      wheelGestureIdleTimer = null;
    }
  }

  return {
    handleSubChannelsWheel,
    handleFollowSubChannelsWheel,
    handleFeedHorizontalWheel,
    handleFeedPointerDown,
    handleFeedPointerUp,
    handleFeedPointerCancel,
    handleFeedClickCapture,
    resetHomeTabSwipeState,
  };
}
