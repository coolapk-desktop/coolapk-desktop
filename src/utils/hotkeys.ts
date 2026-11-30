import { useRouter } from 'vue-router';
import { isWebDemo } from '../api/runtime';
import { webRouteFallback } from '../router/webRoutes';
import { useAppStore } from '../stores/app';
import { useSettingsStore } from '../stores/settings';
import { hasActiveComments, collapseActiveComments } from './activeCommentTracker';
import { usePageTabsStore } from '../stores/pageTabs';
import { refreshPageTabGeneration } from './pageTabs';
import { navigateBack } from './navigation';
import { triggerPageTabTransition } from './routeTransition';
import { HOME_TAB_CYCLE_EVENT } from './homeTab';
import type { ShortcutBranchId } from './shortcuts';

/**
 * 本文件 keydown 中实际处理的注册分支 id。
 * 元素类型是 utils/shortcuts.ts 的 `ShortcutBranchId` 字面量联合：新增分支时
 * 写未登记的 id 会编译期报错；登记后若忘记补 SHORTCUT_DEFINITIONS 帮助页条目，
 * utils/__tests__/hotkeys.test.ts 的覆盖断言会失败。两道闸共同防止清单漂移。
 */
export const REGISTERED_HOTKEY_IDS: ReadonlySet<ShortcutBranchId> = new Set([
  'closeTab',
  'reopenTab',
  'tabCycle',
  'homeTabCycle',
  'navBack',
  'navForward',
  'toggleSidebar',
  'quickRoutes',
  'publish',
  'openSettings',
  'refresh',
  'zoomIn',
  'zoomOut',
  'escape',
  'feedNavNext',
  'feedNavPrev',
  'feedNavComment',
]);

/** 由其它组件注册、但收录进快捷键帮助清单的分支 id（如 Ctrl+K 由 SearchCommand 处理）。 */
export const EXTERNAL_HOTKEY_IDS: ReadonlySet<ShortcutBranchId> = new Set([
  'search',
]);

/**
 * 全局快捷键注册：
 *  - Ctrl+N 发布动态
 *  - Ctrl+, 打开设置
 *  - Ctrl+R 与工具栏一致，刷新当前页面或首页的当前栏目
 *  - Ctrl+ / Ctrl- 调整界面缩放
 *  - Ctrl+1..9 快速切换常用页面
 *  - Ctrl+Shift+B 折叠或展开侧边栏
 *  - Ctrl+W 关闭当前标签页，Ctrl+Tab / Ctrl+Shift+Tab 循环切换标签页
 *  - Ctrl+Shift+T 恢复最近关闭的标签页
 *  - Ctrl+PageUp / PageDown、⌘⇧[ / ⌘⇧] 切换上一个 / 下一个标签页
 *  - Alt+Left / Alt+Right 前进后退页面
 *  - H / L 循环切换首页栏目
 *  - J / K 上下一条动态（派发 feed-nav-next / feed-nav-prev，由首页监听）
 *  - J / K / C 单键导航忽略修饰键，保留 Ctrl+C 等系统快捷键
 *  - Ctrl+K / Esc 由 SearchCommand 及各浮层组件自行处理
 * 焦点在输入框/文本域/下拉框时忽略 J/K 等单键快捷键。
 */

/**
 * 会自行处理 Esc 的浮层根节点。
 * 这些类名取自各自组件的真实模板：AppDialog 的 .dialog-wrapper、ImageViewer 的
 * .image-viewer-backdrop、LoginModal 的 .login-overlay、AppContextMenu 的
 * .app-context-menu 以及 .more-menu；与 AppShell 的手势守卫保持一致。
 */
const OVERLAY_ESCAPE_SELECTOR = '.dialog-wrapper, .image-viewer-backdrop, .login-overlay, .app-context-menu, .more-menu';

export function registerGlobalHotkeys() {
  const router = useRouter();
  const settingsStore = useSettingsStore();
  let reopeningTab = false;

  function isTypingTarget(e: KeyboardEvent): boolean {
    const target = e.target as HTMLElement | null;
    if (!target) return false;
    const tag = target.tagName;
    return (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      target.isContentEditable
    );
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.defaultPrevented || e.isComposing) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const isAltArrow = e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight');

    if (isAltArrow && isTypingTarget(e)) return;

    if (ctrl && e.shiftKey && !e.altKey && e.key.toLowerCase() === 't') {
      e.preventDefault();
      if (reopeningTab || e.repeat) return;
      const route = usePageTabsStore().getRecentlyClosedRoute();
      if (!route || router.currentRoute.value.fullPath === route) return;
      // 让路由守卫先完成，避免连续按键对同一个页面发起多次离开确认。
      reopeningTab = true;
      triggerPageTabTransition();
      void router.push(route).catch(() => { /* 路由异常由全局处理器记录。 */ }).finally(() => { reopeningTab = false; });
      return;
    }

    if (ctrl && e.key.toLowerCase() === 'w') {
      e.preventDefault();
      const tabsStore = usePageTabsStore();
      // 关闭前守卫（如代理页未应用修改的确认）是异步的，确认通过后才离开当前页面。
      void tabsStore.closeTab(tabsStore.activeId).then(route => {
        // 关闭页签沿用 replace：历史里不应留下已经关掉的页面，否则后退会回到不存在的标签。
        if (route && router.currentRoute?.value?.fullPath !== route) {
          triggerPageTabTransition();
          void router.replace(route);
        }
      });
      return;
    }

    // macOS 的 ⌘Tab 由系统切换应用；标签切换使用真正的 Control 键。
    const controlTab = e.ctrlKey && !e.metaKey && !e.altKey && e.key === 'Tab';
    const controlPage = e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey
      && (e.key === 'PageUp' || e.key === 'PageDown');
    // Shift 后 key 可能是花括号，code 则仍是方括号物理键。
    const commandBracket = e.metaKey && e.shiftKey && !e.ctrlKey && !e.altKey
      && (['[', ']', '{', '}'].includes(e.key) || ['BracketLeft', 'BracketRight'].includes(e.code));
    if (controlTab || controlPage || commandBracket) {
      e.preventDefault();
      const previous = controlTab ? e.shiftKey : controlPage ? e.key === 'PageUp'
        : e.code === 'BracketLeft' || e.key === '[' || e.key === '{';
      const route = usePageTabsStore().cycle(previous ? -1 : 1);
      // 切换页签属于「打开另一个页面」，用 push 保证随后后退能回到刚看过的那一页。
      if (route && router.currentRoute?.value?.fullPath !== route) {
        triggerPageTabTransition();
        void router.push(route);
      }
      return;
    }

    if (e.altKey && e.key === 'ArrowLeft') {
      e.preventDefault();
      // 兜底页面由 navigation.ts 统一按当前路由给出语义上级栏目。
      navigateBack(router);
      return;
    }

    if (e.altKey && e.key === 'ArrowRight') {
      e.preventDefault();
      router.forward();
      return;
    }

    if (ctrl && e.shiftKey && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      settingsStore.toggleSidebar();
      return;
    }

    if (ctrl && !e.shiftKey && /^[1-9]$/.test(e.key)) {
      const quickRoutes = ['/', '/discover', '/apps', '/games', '/topics', '/favorites', '/history', '/notifications', '/messages'];
      const path = quickRoutes[Number(e.key) - 1];
      if (path) {
        e.preventDefault();
        router.push(path);
        return;
      }
    }

    if (ctrl && e.key.toLowerCase() === 'n') {
      if (isWebDemo) return;
      e.preventDefault();
      useAppStore().openPublish();
      return;
    }

    if (ctrl && e.key === ',') {
      e.preventDefault();
      router.push(webRouteFallback('/settings/startup') ?? '/settings/startup');
      return;
    }

    if (ctrl && e.key.toLowerCase() === 'r') {
      e.preventDefault();
      refreshPageTabGeneration(usePageTabsStore().tabs, router.currentRoute.value);
      return;
    }

    if (ctrl && (e.key === '+' || e.key === '=')) {
      e.preventDefault();
      settingsStore.setZoom(settingsStore.settings.zoom + 10);
      return;
    }

    if (ctrl && e.key === '-') {
      e.preventDefault();
      settingsStore.setZoom(settingsStore.settings.zoom - 10);
      return;
    }

    if (e.key === 'Escape' && !e.defaultPrevented) {
      const appStore = useAppStore();
      if (appStore.isSearchOpen || appStore.isPublishOpen || appStore.activeImageViewer) return;
      if (typeof document !== 'undefined' && document.querySelector(OVERLAY_ESCAPE_SELECTOR)) return;
      if (hasActiveComments()) {
        e.preventDefault();
        collapseActiveComments();
        return;
      }
    }

    if (isTypingTarget(e) || ctrl || e.altKey || e.shiftKey) return;
    const key = e.key.toLowerCase();
    if ((key === 'h' || key === 'l') && router.currentRoute.value.path === '/') {
      const appStore = useAppStore();
      if (appStore.isSearchOpen || appStore.isPublishOpen || appStore.activeImageViewer
        || document.querySelector(`${OVERLAY_ESCAPE_SELECTOR}, .channel-manager-overlay, [aria-modal="true"], dialog[open]`)) return;
      const direction = key === 'h' ? -1 : 1;
      // 首页可能尚未挂载或正在加载栏目，只有实际切换时才消费按键。
      if (!window.dispatchEvent(new CustomEvent(HOME_TAB_CYCLE_EVENT, { detail: direction, cancelable: true }))) e.preventDefault();
    } else if (key === 'j') {
      e.preventDefault();
      window.dispatchEvent(new Event('feed-nav-next'));
    } else if (key === 'k') {
      e.preventDefault();
      window.dispatchEvent(new Event('feed-nav-prev'));
    } else if (key === 'c') {
      e.preventDefault();
      window.dispatchEvent(new Event('feed-nav-comment'));
    }
  }

  window.addEventListener('keydown', handleKeydown);
  return () => window.removeEventListener('keydown', handleKeydown);
}
