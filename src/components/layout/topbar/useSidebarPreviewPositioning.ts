import { nextTick, onUnmounted, ref, watch, type ComponentPublicInstance, type Ref } from 'vue';
import type { SidebarPreview } from '../sidebarPreview';

export interface UseSidebarPreviewPositioningOptions {
  sidebarMode: () => boolean;
  routeFullPath: () => string;
  sidebarPanels: Partial<Record<SidebarPreview, HTMLElement>>;
  visibility: {
    notifications: Ref<boolean>;
    messages: Ref<boolean>;
    account: Ref<boolean>;
  };
  handlers: {
    openNotifications: () => void;
    closeNotifications: () => void;
    openMessages: () => void;
    closeMessages: () => void;
    openAccount: () => void;
    closeAccount: () => void;
  };
}

export function useSidebarPreviewPositioning(options: UseSidebarPreviewPositioningOptions) {
  // 侧栏本身可滚动，浮层挂到 body 后使用触发项的实际位置，避免被侧栏裁切。
  const sidebarPreviewStyle = ref<{ left: string; top: string }>({ left: '0px', top: '0px' });
  let sidebarPreview: { key: SidebarPreview; anchor: HTMLElement } | undefined;
  let sidebarPanelObserver: ResizeObserver | undefined;

  function setSidebarPanel(key: SidebarPreview, element: Element | ComponentPublicInstance | null) {
    if (element instanceof HTMLElement) options.sidebarPanels[key] = element;
    else delete options.sidebarPanels[key];
  }

  function resetSidebarPreview() {
    sidebarPanelObserver?.disconnect();
    sidebarPreview = undefined;
    options.visibility.notifications.value = false;
    options.visibility.messages.value = false;
    options.visibility.account.value = false;
  }

  async function openSidebarPreview(key: SidebarPreview, anchor: HTMLElement, focus: boolean) {
    if (!options.sidebarMode()) return;
    if (sidebarPreview?.key !== key) resetSidebarPreview();
    const preview = { key, anchor };
    sidebarPreview = preview;
    const sidebar = anchor.closest('.main-sidebar');
    const panelLeft = () => (sidebar ?? anchor).getBoundingClientRect().right + 8;
    sidebarPreviewStyle.value = { left: `${panelLeft()}px`, top: `${anchor.getBoundingClientRect().top}px` };
    if (key === 'notifications') options.handlers.openNotifications();
    if (key === 'messages') options.handlers.openMessages();
    if (key === 'account') options.handlers.openAccount();
    await nextTick();
    const panel = options.sidebarPanels[key];
    if (sidebarPreview !== preview || !panel) return;
    const position = () => {
      if (sidebarPreview !== preview) return;
      const current = anchor.getBoundingClientRect();
      sidebarPreviewStyle.value = {
        left: `${Math.max(8, Math.min(panelLeft(), window.innerWidth - panel.offsetWidth - 8))}px`,
        top: `${Math.max(8, Math.min(current.top, window.innerHeight - panel.offsetHeight - 8))}px`,
      };
    };
    position();
    sidebarPanelObserver?.disconnect();
    if (typeof ResizeObserver !== 'undefined') {
      sidebarPanelObserver = new ResizeObserver(position);
      sidebarPanelObserver.observe(panel);
    }
    if (focus) panel.focus();
  }

  function dismissSidebarPreview(event: KeyboardEvent) {
    if (!options.sidebarMode() || !sidebarPreview) return;
    event.preventDefault();
    event.stopPropagation();
    const { anchor } = sidebarPreview;
    resetSidebarPreview();
    anchor.focus();
  }

  function handleSidebarPanelFocusOut(event: FocusEvent) {
    if (!options.sidebarMode() || !sidebarPreview) return;
    const panel = event.currentTarget as HTMLElement;
    if (!(event.relatedTarget instanceof Node) || !panel.contains(event.relatedTarget)) resetSidebarPreview();
  }

  function closeSidebarPreview(key: SidebarPreview, event?: KeyboardEvent) {
    if (sidebarPreview?.key !== key) return;
    if (event) {
      dismissSidebarPreview(event);
      return;
    }
    if (key === 'notifications') options.handlers.closeNotifications();
    if (key === 'messages') options.handlers.closeMessages();
    if (key === 'account') options.handlers.closeAccount();
  }

  watch(
    () => [options.sidebarMode(), options.routeFullPath()],
    () => { if (sidebarPreview) resetSidebarPreview(); }
  );

  watch(
    [options.visibility.notifications, options.visibility.messages, options.visibility.account],
    (states) => {
      if (sidebarPreview && !states.some(Boolean)) resetSidebarPreview();
    }
  );

  onUnmounted(() => {
    sidebarPanelObserver?.disconnect();
  });

  return {
    sidebarPreviewStyle,
    setSidebarPanel,
    openSidebarPreview,
    closeSidebarPreview,
    dismissSidebarPreview,
    handleSidebarPanelFocusOut,
  };
}
