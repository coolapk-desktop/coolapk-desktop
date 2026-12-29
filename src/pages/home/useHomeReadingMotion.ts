import { watch, type ComputedRef, type Ref } from 'vue';
import {
  animateTransformSlide,
  cancelTransformSlide,
  prefersReducedMotion,
  readTranslateOffset,
} from '../../utils/compositorMotion';

export interface UseHomeReadingMotionOptions {
  readingNavigation: { hidden: Readonly<Ref<boolean>>; reset: () => void } | undefined;
  selected: () => boolean;
  isHotTab: ComputedRef<boolean>;
  hotChannelsFixed: Ref<boolean>;
  isFollowingTab: ComputedRef<boolean>;
  followSubChannelsLength: () => number;
  mainFeedColumnRef: Ref<HTMLElement | null>;
  hotChannelTabsRef: Ref<HTMLElement | null>;
}

export function useHomeReadingMotion(options: UseHomeReadingMotionOptions) {
  let panelActive = true;
  let pendingFollowHeaderFlip: { col: HTMLElement; beforePad: number; beforeVisual: number } | null = null;
  let pendingHotTabsFlip: { el: HTMLElement; beforeTop: number } | null = null;

  function setPanelActive(active: boolean) {
    panelActive = active;
  }

  function resetHotTabsMotion(el: HTMLElement | null = options.hotChannelTabsRef.value) {
    pendingHotTabsFlip = null;
    if (!el) return;
    cancelTransformSlide(el);
    el.style.transform = '';
    el.style.willChange = '';
  }

  function resetFollowColumnMotion(el: HTMLElement | null = options.mainFeedColumnRef.value) {
    pendingFollowHeaderFlip = null;
    resetHotTabsMotion();
    if (!el) return;
    cancelTransformSlide(el);
    el.style.paddingTop = '';
    el.style.transform = '';
    el.style.willChange = '';
  }

  watch(
    () => options.readingNavigation?.hidden.value,
    (next, prev) => {
      pendingFollowHeaderFlip = null;
      pendingHotTabsFlip = null;
      if (!panelActive || next === undefined || prev === undefined || next === prev || !options.selected()) return;
      const reduced = prefersReducedMotion();

      if (options.isHotTab.value && options.hotChannelsFixed.value) {
        const hotEl = options.hotChannelTabsRef.value;
        if (hotEl && hotEl.closest('.app-shell.has-home-navigation')) {
          if (reduced) {
            resetHotTabsMotion(hotEl);
          } else {
            const beforeTop = hotEl.getBoundingClientRect().top;
            cancelTransformSlide(hotEl);
            hotEl.style.transform = '';
            hotEl.style.willChange = '';
            pendingHotTabsFlip = { el: hotEl, beforeTop };
          }
        }
      }

      if (!options.isFollowingTab.value || options.followSubChannelsLength() === 0) return;
      const col = options.mainFeedColumnRef.value;
      if (!col || !col.closest('.app-shell.has-home-navigation')) return;
      if (reduced) {
        resetFollowColumnMotion(col);
        return;
      }
      const beforePad = parseFloat(getComputedStyle(col).paddingTop) || 0;
      const beforeOffset = readTranslateOffset(col, 'y');
      const beforeVisual = beforePad + beforeOffset;
      cancelTransformSlide(col);
      col.style.paddingTop = '';
      col.style.transform = '';
      col.style.willChange = '';
      pendingFollowHeaderFlip = { col, beforePad, beforeVisual };
    },
    { flush: 'pre' },
  );

  watch(
    () => options.readingNavigation?.hidden.value,
    () => {
      const hotPending = pendingHotTabsFlip;
      pendingHotTabsFlip = null;
      if (hotPending) {
        const { el, beforeTop } = hotPending;
        if (panelActive && options.selected() && options.isHotTab.value && el.isConnected) {
          const afterTop = el.getBoundingClientRect().top;
          const deltaY = beforeTop - afterTop;
          if (Math.abs(deltaY) >= 0.5) {
            animateTransformSlide(el, 'y', deltaY, 0, {
              onFinish: () => { el.style.willChange = ''; },
              onCancel: () => { el.style.willChange = ''; },
            });
          }
        } else {
          resetHotTabsMotion(el);
        }
      }

      const pending = pendingFollowHeaderFlip;
      pendingFollowHeaderFlip = null;
      if (!pending) return;
      const { col, beforePad, beforeVisual } = pending;
      if (!panelActive || !options.selected() || !options.isFollowingTab.value || !col.isConnected) {
        resetFollowColumnMotion(col);
        return;
      }
      const targetPad = parseFloat(getComputedStyle(col).paddingTop) || 0;
      const basePad = beforeVisual >= targetPad ? targetPad : Math.min(beforePad, targetPad);
      const fromY = beforeVisual - basePad;
      const toY = targetPad - basePad;
      if (Math.abs(fromY - toY) < 0.5) {
        resetFollowColumnMotion(col);
        return;
      }
      if (basePad !== targetPad) {
        col.style.paddingTop = `${basePad}px`;
      }
      col.style.willChange = 'transform';
      if (toY !== 0) {
        col.style.transform = `translate3d(0, ${toY}px, 0)`;
      }
      const anim = animateTransformSlide(col, 'y', fromY, toY, {
        onFinish: () => resetFollowColumnMotion(col),
        onCancel: () => {
          col.style.willChange = '';
        },
      });
      if (!anim) {
        resetFollowColumnMotion(col);
      }
    },
    { flush: 'post' },
  );

  return {
    setPanelActive,
    resetHotTabsMotion,
    resetFollowColumnMotion,
  };
}
