<template>
  <button
    v-if="mobileOpen"
    type="button"
    class="mobile-sidebar-backdrop"
    aria-label="关闭导航菜单"
    @click="emit('closeMobile')"
  ></button>

  <aside :class="['main-sidebar', { 'is-collapsed': isCollapsed, 'is-compact': compact, 'is-mobile-open': mobileOpen, 'has-window-controls': mobileWindowControls }]">
    <div class="mobile-navigation-header">
      <strong>快捷入口</strong>
      <span>频道与常用功能</span>
    </div>

    <nav class="sidebar-nav custom-scrollbar" aria-label="主导航">
      <div class="nav-section">
        <div v-if="showLabels" class="nav-section-label">浏览</div>
        <div class="nav-group">
          <router-link
            v-for="item in primaryNavs"
            :key="item.path"
            :to="item.path"
            class="nav-item"
            active-class="is-active"
            :title="item.label"
            :aria-label="showLabels ? undefined : item.label"
            @click="handleRootNavClick($event, item.path)"
          >
            <OfficialNavIcon v-if="useOfficialIcons" class="nav-icon" :route="item.path" :active="isNavIconActive(item.path)" />
            <SidebarNavIcon v-else class="nav-icon" :route="item.path" :active="isNavIconActive(item.path)" />
            <span v-if="showLabels" class="nav-label">{{ item.label }}</span>
          </router-link>

          <button
            v-if="webDesktopNavigation"
            type="button"
            class="nav-item action-item"
            data-overlay-trigger="search"
            title="搜索"
            aria-label="搜索"
            @click="appStore.openSearch"
          >
            <SidebarNavIcon class="nav-icon" name="search" />
            <span v-if="!isCollapsed" class="nav-label">搜索</span>
          </button>

          <router-link
            v-if="moreVisible"
            to="/more"
            class="nav-item"
            :class="{ 'is-active': isMoreActive }"
            title="更多服务与专区"
            :aria-label="showLabels ? undefined : '更多'"
            @click="handleNavSelection"
          >
            <OfficialNavIcon v-if="useOfficialIcons" class="nav-icon" route="/more" :active="isMoreActive" />
            <SidebarNavIcon v-else class="nav-icon" route="/more" :active="isMoreActive" />
            <span v-if="showLabels" class="nav-label">更多</span>
          </router-link>
        </div>
      </div>

      <div v-if="hasPersonalSection" class="nav-divider" aria-hidden="true"></div>

      <div v-if="hasPersonalSection" class="nav-section">
        <div v-if="showLabels" class="nav-section-label">个人</div>
        <div class="nav-group">
          <button
            v-if="webDesktopNavigation && !authStore.isWebDemo"
            type="button"
            class="nav-item action-item"
            data-overlay-trigger="publish"
            title="写动态"
            aria-label="写动态"
            @click="appStore.openPublish"
          >
            <SidebarNavIcon class="nav-icon" name="publish" />
            <span v-if="!isCollapsed" class="nav-label">写动态</span>
          </button>

          <router-link
            v-for="item in secondaryNavs"
            :key="item.path"
            :to="item.path"
            class="nav-item"
            active-class="is-active"
            :title="getNavTitle(item)"
            :aria-label="showLabels ? undefined : getNavTitle(item)"
            @click="handleNavSelection"
            @mouseenter="openSidebarPreview(item.key, $event)"
            @mouseleave="closeSidebarPreview(item.key)"
            @keydown.down="openSidebarPreview(item.key, $event, true)"
            @keydown.esc="closeSidebarPreview(item.key, $event)"
          >
            <OfficialNavIcon v-if="useOfficialIcons" class="nav-icon" :route="item.path" :active="isNavIconActive(item.path)" />
            <SidebarNavIcon v-else class="nav-icon" :route="item.path" :active="isNavIconActive(item.path)" />
            <span v-if="showLabels" class="nav-label">{{ item.label }}</span>
            <span
              v-if="getNavBadge(item.key) > 0"
              :class="['nav-badge', { 'is-wide': getNavBadge(item.key) > 9 }]"
            >
              {{ getNavBadge(item.key) > 99 ? '99+' : getNavBadge(item.key) }}
            </span>
          </router-link>

          <router-link
            v-if="myVisible"
            to="/my"
            class="nav-item"
            :class="{ 'is-active': isMyActive }"
            active-class="is-active"
            title="我的"
            :aria-label="showLabels ? undefined : '我的'"
            @click="handleRootNavClick($event, '/my')"
          >
            <OfficialNavIcon v-if="useOfficialIcons" class="nav-icon" route="/my" :active="isMyActive" />
            <SidebarNavIcon v-else class="nav-icon" route="/my" :active="isMyActive" />
            <span v-if="showLabels" class="nav-label">我的</span>
          </router-link>
        </div>
      </div>

      <button
        v-if="webDesktopNavigation"
        type="button"
        class="nav-item action-item sidebar-account"
        :title="accountLabel"
        :aria-label="accountLabel"
        @click="openAccount($event)"
        @mouseenter="openSidebarPreview('account', $event)"
        @mouseleave="closeSidebarPreview('account')"
        @keydown.esc="closeSidebarPreview('account', $event)"
      >
        <span class="sidebar-account-avatar" aria-hidden="true">
          <AppAvatar v-if="!authStore.isWebDemo && authStore.isLoggedIn && authStore.user?.userAvatar" :src="authStore.user.userAvatar" :size="32" />
          <SidebarNavIcon v-else name="my" />
        </span>
        <span v-if="!isCollapsed" class="nav-label">{{ accountLabel }}</span>
      </button>

      <div class="sidebar-settings">
        <div class="nav-divider nav-divider-footer" aria-hidden="true"></div>
        <div class="nav-group sidebar-footer-group">
          <button
            v-if="webDesktopNavigation"
            type="button"
            class="nav-item action-item"
            :title="themeLabel"
            :aria-label="themeLabel"
            @click="settingsStore.setTheme(isDark ? 'light' : 'dark')"
          >
            <SidebarNavIcon class="nav-icon" :name="isDark ? 'sun' : 'moon'" />
            <span v-if="!isCollapsed" class="nav-label">{{ isDark ? '日间' : '夜间' }}</span>
          </button>

          <div class="sidebar-footer-row">
            <router-link
              to="/settings"
              class="nav-item sidebar-settings-link"
              active-class="is-active"
              title="设置"
              :aria-label="showLabels ? undefined : '设置'"
              @click="handleNavSelection"
            >
              <OfficialNavIcon v-if="useOfficialIcons" class="nav-icon" route="/settings" :active="isNavIconActive('/settings')" />
              <SidebarNavIcon v-else class="nav-icon" route="/settings" :active="isNavIconActive('/settings')" />
              <span v-if="showLabels" class="nav-label">设置</span>
            </router-link>

            <button
              v-if="!mobileLayout && !mobileOpen"
              type="button"
              class="nav-item action-item sidebar-toggle-btn"
              :title="isCollapsed ? '展开侧边栏' : '收起侧边栏'"
              :aria-label="isCollapsed ? '展开侧边栏' : '收起侧边栏'"
              :aria-expanded="!isCollapsed"
              @click="settingsStore.toggleSidebar"
            >
              <SidebarNavIcon class="nav-icon" :name="isCollapsed ? 'sidebar-expand' : 'sidebar-collapse'" />
            </button>
          </div>
        </div>
      </div>
    </nav>
  </aside>
</template>

<script setup lang="ts">
import OfficialNavIcon from './OfficialNavIcon.vue';
import SidebarNavIcon from './SidebarNavIcon.vue';
import AppAvatar from '../common/AppAvatar.vue';
import type { SidebarPreview } from './sidebarPreview';
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useSettingsStore } from '../../stores/settings';
import { useAuthStore } from '../../stores/auth';
import { useAppStore } from '../../stores/app';
import { useNotificationStore } from '../../stores/notifications';
import { useDownloadStore } from '../../stores/downloads';
import { triggerSidebarTransition } from '../../utils/routeTransition';
import { activateRootTab } from '../../utils/homeTab';
import { useMobileLayout } from '../../composables/useOfficialMobileFeedDetail';

const mobileLayout = useMobileLayout();

const route = useRoute();
const router = useRouter();
const settingsStore = useSettingsStore();
const authStore = useAuthStore();
const appStore = useAppStore();
const accountLabel = computed(() => authStore.isWebDemo || authStore.isLoggedIn ? '资料' : '登录');

function openAccount(event: MouseEvent) {
  if (event.detail === 0 || authStore.isWebDemo) {
    openSidebarPreview('account', event, event.detail === 0);
    return;
  }
  if (authStore.isLoggedIn) void router.push('/user/me');
  else authStore.openLoginModal();
}

function openSidebarPreview(key: string, event: Event, focus = false) {
  if (!props.webDesktopNavigation || !(event.currentTarget instanceof HTMLElement)) return;
  if (key === 'notifications' || key === 'messages' || key === 'account') {
    if (focus) event.preventDefault();
    emit('openPreview', key, event.currentTarget, focus);
  }
}

function closeSidebarPreview(key: string, event?: KeyboardEvent) {
  if (props.webDesktopNavigation && (key === 'notifications' || key === 'messages' || key === 'account')) emit('closePreview', key, event);
}
const notificationStore = useNotificationStore();
const downloadStore = useDownloadStore();
const props = withDefaults(defineProps<{ compact?: boolean; mobileOpen?: boolean; mobileWindowControls?: boolean; webDesktopNavigation?: boolean }>(), { compact: false, mobileOpen: false, mobileWindowControls: false, webDesktopNavigation: false });
const emit = defineEmits<{ closeMobile: []; openPreview: [key: SidebarPreview, anchor: HTMLElement, focus: boolean]; closePreview: [key: SidebarPreview, event?: KeyboardEvent] }>();

const mobileOpen = computed(() => props.mobileOpen);
const isCollapsed = computed(() => settingsStore.settings.sidebarCollapsed);
const useOfficialIcons = computed(() => mobileLayout.value || mobileOpen.value);
const showLabels = computed(() => (!isCollapsed.value && !props.compact) || mobileLayout.value || mobileOpen.value);

function handleNavSelection() {
  emit('closeMobile');
  triggerSidebarTransition();
}

/**
 * 一级导航（首页 / 数码 / 发现 / 我的等根栏目）点击。
 *
 * 已经在该栏目时 router-link 的重复导航会被 vue-router 中止，页面停留原地；
 * 这里接管成「单击回到顶部、双击回到顶部并刷新当前栏目」，与移动端底栏一致。
 * 不在该栏目时仍交给 router-link 正常跳转。
 */
function handleRootNavClick(event: MouseEvent, path: string) {
  handleNavSelection();
  if (router.currentRoute.value.path !== path) return;
  event.preventDefault();
  activateRootTab(router, path);
}

const isDark = computed(() => {
  return settingsStore.resolvedTheme === 'dark';
});
const themeLabel = computed(() => isDark.value ? '切换日间模式' : '切换夜间模式');

// 主侧边栏精简保留核心主干
const allPrimaryNavs = [
  { key: 'home', path: '/', label: '首页' },
  { key: 'digital', path: '/digital', label: '数码' },
  { key: 'discover', path: '/discover', label: '发现' },
  { key: 'topics', path: '/topics', label: '话题' },
  { key: 'pictures', path: '/pictures', label: '酷图' },
];

const allSecondaryNavs = [
  { key: 'notifications', path: '/notifications', label: '通知' },
  { key: 'messages', path: '/messages', label: '消息' },
  { key: 'history', path: '/history', label: '历史' },
  { key: 'favorites', path: '/favorites', label: '收藏' },
];

const primaryNavs = computed(() => {
  const vis = settingsStore.settings.navVisibility;
  if (!vis) return allPrimaryNavs;
  return allPrimaryNavs.filter((item) => vis[item.key as keyof typeof vis] !== false);
});

const secondaryNavs = computed(() => {
  const vis = settingsStore.settings.navVisibility;
  if (!vis) return allSecondaryNavs;
  return allSecondaryNavs.filter((item) => vis[item.key as keyof typeof vis] !== false);
});

// 属于“更多专区”的下属路由集合
const moreSubPaths = [
  '/more',
  '/apps',
  '/downloads',
  '/my-products',
  '/goods',
  '/center',
  '/albums',
  '/pictures',
  '/secondhand',
  '/reviews',
  '/digital',
  '/digital-library',
  '/games',
  '/events',
  '/event',
  '/anylist',
  '/my-dyh',
  '/product-compare',
  '/product-selector',
  '/headline',
  '/blacklist',
];

// 当处于 /more 或下属未在侧边栏独立展示的专区时，“更多”保持高亮
const isMoreActive = computed(() => {
  const currentPath = route.path;
  if (currentPath === '/more') return true;

  const currentVisiblePaths = [
    ...primaryNavs.value.map((n) => n.path),
    ...secondaryNavs.value.map((n) => n.path),
  ];

  // 如果当前路由已经在主侧边栏独立显示，则不重复高亮“更多”
  if (currentVisiblePaths.some((p) => p === currentPath || (p !== '/' && currentPath.startsWith(p)))) {
    return false;
  }

  // 属于更多子路由集合时高亮
  return moreSubPaths.some((sub) => currentPath === sub || (sub !== '/' && currentPath.startsWith(sub)));
});

const isMyActive = computed(() => {
  const currentPath = route.path;
  return currentPath === '/my'
    || currentPath === '/my-likes'
    || currentPath === '/followed-nodes'
    || currentPath === '/followed-topics'
    || currentPath === '/recent-contacts'
    || currentPath === '/recycle-bin'
    || currentPath === '/hidden-replies'
    || currentPath === '/my-devices'
    || currentPath === '/my-albums'
    || currentPath === '/my-votes';
});

const moreVisible = computed(() => settingsStore.settings.navVisibility?.more !== false);
const myVisible = computed(() => settingsStore.settings.navVisibility?.my !== false);
const hasPersonalSection = computed(() => secondaryNavs.value.length > 0 || myVisible.value || (props.webDesktopNavigation && !authStore.isWebDemo));

function getNavBadge(key: string): number {
  if (key === 'notifications') return notificationStore.notificationCount;
  if (key === 'messages') return notificationStore.messageCount;
  if (key === 'downloads') return downloadStore.activeCount;
  return 0;
}

function isNavIconActive(path: string): boolean {
  if (path === '/') return route.path === '/';
  return route.path === path || route.path.startsWith(path + '/');
}

function getNavTitle(item: { key: string; label: string }): string {
  const count = getNavBadge(item.key);
  return count > 0 ? `${item.label}（${count} 条未读）` : item.label;
}
</script>

<style scoped>
.mobile-navigation-header {
  display: none;
}

.main-sidebar {
  --sidebar-bg: var(--surface);
  --sidebar-hover-bg: var(--surface-hover);
  --sidebar-active-bg: var(--brand-soft);
  --sidebar-active-border: transparent;
  --sidebar-active-shadow: none;
  position: relative;
  width: var(--sidebar-width);
  background-color: var(--sidebar-bg);
  border-right: 1px solid var(--border-light);
  display: flex;
  flex-direction: column;
  height: 100%;
  flex-shrink: 0;
  /* 侧边栏切换宽度时直接单帧完成，避免逐帧宽度变化带动右侧整栏重排与重绘 */
  z-index: 750;
}

@supports (color: color-mix(in srgb, #000, #fff)) {
  .main-sidebar {
    --sidebar-hover-bg: color-mix(in srgb, var(--text-primary) 4.5%, transparent);
    --sidebar-active-bg: color-mix(in srgb, var(--brand-primary) 10%, var(--surface));
  }
}

:global([data-theme='dark']) .main-sidebar {
  --sidebar-bg: var(--surface);
  --sidebar-hover-bg: var(--surface-hover);
  --sidebar-active-bg: var(--brand-soft);
  --sidebar-active-border: transparent;
  --sidebar-active-shadow: none;
}

@supports (color: color-mix(in srgb, #000, #fff)) {
  :global([data-theme='dark']) .main-sidebar {
    --sidebar-hover-bg: rgba(255, 255, 255, 0.06);
    --sidebar-active-bg: color-mix(in srgb, var(--brand-primary) 16%, var(--surface));
  }
}

.main-sidebar.is-collapsed,
.main-sidebar.is-compact {
  width: var(--sidebar-collapsed-width);
}

.sidebar-nav {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 12px 10px 10px;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-width: none;
}

.sidebar-nav::-webkit-scrollbar {
  display: none;
}

.sidebar-nav > * {
  flex-shrink: 0;
}

.nav-section {
  display: flex;
  flex-direction: column;
}

.nav-section + .nav-divider + .nav-section {
  margin-top: 16px;
}

.nav-section-label {
  padding: 0 10px 6px;
  color: var(--text-tertiary);
  font-size: 12px;
  font-weight: var(--font-weight-semibold);
  letter-spacing: 0.03em;
  line-height: 1.35;
  user-select: none;
}

/* 展开态由留白与分组标题区分层级；收起态才显示居中短分隔线。 */
.nav-divider {
  display: none;
  height: 1px;
  background-color: var(--divider);
}

.main-sidebar.is-collapsed .nav-section + .nav-divider + .nav-section,
.main-sidebar.is-compact .nav-section + .nav-divider + .nav-section {
  margin-top: 0;
}

.main-sidebar.is-collapsed .nav-divider:not(.nav-divider-footer),
.main-sidebar.is-compact .nav-divider:not(.nav-divider-footer) {
  display: block;
  width: 22px;
  margin: 10px auto;
  border-radius: var(--radius-pill);
  background-color: var(--border);
  opacity: 0.7;
}

/* 桌面侧栏将设置与折叠入口沉底固定，空间不足时随菜单自然滚动。 */
.main-sidebar:not(.is-mobile-open) .sidebar-settings {
  margin-top: auto;
  padding-top: 10px;
}

.main-sidebar:not(.is-mobile-open) .nav-divider-footer {
  display: block;
  width: 100%;
  margin: 0 0 8px;
  background-color: var(--border-light);
}

.main-sidebar.is-collapsed:not(.is-mobile-open) .nav-divider-footer,
.main-sidebar.is-compact:not(.is-mobile-open) .nav-divider-footer {
  width: 22px;
  margin: 0 auto 8px;
  border-radius: var(--radius-pill);
  background-color: var(--border);
  opacity: 0.7;
}

.nav-group {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.nav-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  height: 40px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: 10px;
  color: var(--text-secondary);
  font-size: var(--font-size-sub);
  font-weight: var(--font-weight-medium);
  letter-spacing: 0.01em;
  line-height: 1;
  text-decoration: none;
  background: transparent;
  width: 100%;
  box-sizing: border-box;
  user-select: none;
  transition:
    background-color var(--duration-fast) var(--ease-default),
    border-color var(--duration-fast) var(--ease-default),
    color var(--duration-fast) var(--ease-default),
    box-shadow var(--duration-fast) var(--ease-default),
    transform var(--duration-fast) var(--ease-default);
}

.nav-item:hover {
  background-color: var(--sidebar-hover-bg);
  color: var(--text-primary);
}

.nav-item:active {
  transform: scale(0.985);
}

.nav-item:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: -2px;
}

.nav-item.is-active {
  background-color: var(--sidebar-active-bg);
  border-color: var(--sidebar-active-border);
  box-shadow: var(--sidebar-active-shadow);
  color: var(--text-primary);
  font-weight: var(--font-weight-semibold);
}

.nav-item.is-active .nav-icon {
  color: var(--brand-primary);
}

.nav-icon {
  flex-shrink: 0;
  color: var(--text-secondary);
  transition: color var(--duration-fast) var(--ease-default);
}

.nav-item:hover .nav-icon {
  color: var(--text-primary);
}

.nav-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.action-item {
  cursor: pointer;
}

.action-item .nav-label {
  text-align: start;
}

.nav-badge {
  flex: 0 0 auto;
  min-width: 18px;
  height: 18px;
  margin-left: auto;
  padding: 0 5px;
  border-radius: var(--radius-pill);
  background-color: var(--danger);
  color: #ffffff;
  font-size: 10.5px;
  font-weight: var(--font-weight-semibold);
  font-variant-numeric: tabular-nums;
  line-height: 18px;
  text-align: center;
  box-sizing: border-box;
}

.sidebar-footer-row {
  display: flex;
  align-items: center;
  gap: 4px;
}

.sidebar-settings-link {
  flex: 1;
  min-width: 0;
}

.sidebar-toggle-btn {
  flex: 0 0 34px;
  width: 34px;
  padding: 0;
  justify-content: center;
  color: var(--text-tertiary);
}

.sidebar-toggle-btn .nav-icon {
  color: currentColor;
}

.sidebar-toggle-btn:hover {
  color: var(--text-primary);
}

.sidebar-account {
  flex-direction: column;
  justify-content: center;
  gap: var(--space-1);
}

.sidebar-account-avatar {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: var(--brand-soft);
  color: var(--brand-primary);
}

.sidebar-account .nav-label {
  font-weight: var(--font-weight-semibold);
}

@media (min-width: 1101px) {
  .main-sidebar:not(.is-collapsed) .sidebar-account {
    height: 64px;
    margin-top: var(--space-2);
    background: var(--surface);
    border-color: var(--border-light);
  }

  .main-sidebar:not(.is-collapsed) .sidebar-account:hover,
  .main-sidebar:not(.is-collapsed) .sidebar-account:focus-visible {
    background: var(--surface-hover);
  }
}

/* 收起态与紧凑态：居中 40×40 圆角图标轨 */
.main-sidebar.is-collapsed .sidebar-nav,
.main-sidebar.is-compact .sidebar-nav {
  padding: 12px 8px 10px;
}

.main-sidebar.is-collapsed .nav-group,
.main-sidebar.is-compact .nav-group {
  align-items: center;
  gap: 4px;
}

.main-sidebar.is-collapsed .nav-item,
.main-sidebar.is-compact .nav-item {
  width: 40px;
  height: 40px;
  padding: 0;
  gap: 0;
  justify-content: center;
  border-radius: 10px;
}

.main-sidebar.is-collapsed .nav-badge,
.main-sidebar.is-compact .nav-badge {
  position: absolute;
  top: 2px;
  right: 2px;
  min-width: 15px;
  height: 15px;
  padding: 0 3.5px;
  font-size: 9.5px;
  line-height: 15px;
  box-shadow: 0 0 0 2px var(--sidebar-bg);
}

.main-sidebar.is-collapsed .sidebar-footer-row,
.main-sidebar.is-compact .sidebar-footer-row {
  flex-direction: column;
  width: 100%;
  align-items: center;
  gap: 4px;
}

.main-sidebar.is-collapsed .sidebar-settings-link,
.main-sidebar.is-compact .sidebar-settings-link {
  flex: 0 0 40px;
}

.main-sidebar.is-collapsed .sidebar-toggle-btn {
  flex: 0 0 40px;
  width: 40px;
}

.main-sidebar.is-compact .sidebar-toggle-btn {
  display: none;
}

.main-sidebar.is-compact .nav-label,
.main-sidebar.is-compact .nav-section-label {
  display: none !important;
}

@media (prefers-reduced-motion: reduce) {
  .nav-item,
  .nav-icon {
    transition: none;
  }

  .nav-item:active {
    transform: none;
  }
}

@media (max-width: 720px) {
  .mobile-sidebar-backdrop {
    position: absolute;
    /* Keep this inside AppShell to share its floating-nav and safe-area space. */
    top: calc(var(--mobile-navigation-top) - 8px);
    right: 0;
    bottom: var(--mobile-bottom-overlay-space);
    left: 0;
    z-index: 1000;
    display: block;
    padding: 0;
    border: 0;
    background: rgba(15, 23, 42, 0.3);
    touch-action: manipulation;
  }
}
</style>
