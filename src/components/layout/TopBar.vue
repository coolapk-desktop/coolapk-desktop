<template>
  <header
    class="top-bar"
    :class="{ 'is-macos': usesMacOverlay, 'has-window-controls': showWindowControls }"
    data-tauri-drag-region="deep"
  >
    <div v-if="showWindowControls" class="narrow-titlebar-edge-blur" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
    <slot name="narrow-navigation"></slot>
    <div
      class="titlebar-sidebar-offset"
      :class="{ 'is-collapsed': settingsStore.settings.sidebarCollapsed }"
      data-tauri-drag-region
    >
      <div class="titlebar-brand" data-tauri-drag-region>
        <img
          class="titlebar-brand-logo"
          src="../../assets/coolapk-logo-rounded.png"
          alt=""
          draggable="false"
          data-tauri-drag-region
        />
        <span class="titlebar-brand-name" data-tauri-drag-region>酷安</span>
      </div>
    </div>

    <div class="top-bar-center" data-tauri-drag-region="false">
      <PageNavigation />
      <button type="button" class="search-input-wrapper" data-overlay-trigger="search" aria-label="搜索应用、动态、用户、话题" @click="openSearchFromTrigger">
        <SidebarNavIcon name="search" class="search-icon" />
        <span class="placeholder-text">搜索应用、动态、用户、话题</span>
        <kbd v-if="showShortcutHints" class="shortcut-kbd">{{ formatShortcut('Ctrl+K') }}</kbd>
      </button>
      <AppIconButton
        :title="isDark ? '切换日间模式' : '切换夜间模式'"
        :aria-label="isDark ? '切换日间模式' : '切换夜间模式'"
        size="md"
        class="theme-toggle-icon-btn"
        @click="toggleTheme"
      >
        <SidebarNavIcon :name="isDark ? 'sun' : 'moon'" />
      </AppIconButton>
    </div>

    <div class="top-bar-right" data-tauri-drag-region="false">
      <AppIconButton
        v-if="!authStore.isWebDemo"
        class="publish-action"
        data-overlay-trigger="publish"
        title="发布动态"
        aria-label="发布动态"
        @click="openPublishFromTrigger"
      >
        <SidebarNavIcon name="publish" />
      </AppIconButton>

      <div
        class="notification-wrapper"
        @mouseenter="handleNotificationMouseEnter"
        @mouseleave="handleNotificationMouseLeave"
      >
        <AppIconButton
          :title="notificationStore.notificationCount > 0 ? `${notificationStore.notificationCount} 条未读通知` : '通知'"
          aria-label="通知"
          :badge="notificationStore.notificationCount"
          @click="openNotificationCenter"
        >
          <SidebarNavIcon name="notifications" />
        </AppIconButton>

        <Teleport to="body" :disabled="!sidebarMode">
        <Transition name="popover-fade">
          <div
            v-if="isNotificationPopoverVisible"
            class="notification-popover"
            :class="{ 'sidebar-preview': sidebarMode }"
            :style="sidebarMode ? sidebarPreviewStyle : undefined"
            :ref="element => setSidebarPanel('notifications', element)"
            :tabindex="sidebarMode ? -1 : undefined"
            @keydown.esc="dismissSidebarPreview($event)"
            @focusout="handleSidebarPanelFocusOut"
            @mouseenter="handleNotificationMouseEnter"
            @mouseleave="handleNotificationMouseLeave"
          >
            <div class="notification-popover-header">
              <div>
                <strong>通知</strong>
                <span v-if="notificationStore.notificationCount > 0">
                  {{ notificationStore.notificationCount }} 条未读
                </span>
              </div>
              <button type="button" @click="openNotificationCenter">查看全部</button>
            </div>

            <div v-if="notificationPreviewLoading" class="notification-popover-state">
              <i class="fas fa-circle-notch fa-spin"></i>
              <span>正在加载通知...</span>
            </div>
            <div v-else-if="notificationPreviews.length === 0" class="notification-popover-state">
              <i class="far fa-bell-slash"></i>
              <span>暂无未读通知</span>
            </div>
            <div v-else class="notification-preview-list">
              <button
                v-for="preview in notificationPreviews"
                :key="preview.key"
                type="button"
                class="notification-preview-item"
                @click="openNotificationPreview(preview)"
              >
                <AppAvatar :src="getNotificationPreviewAvatar(preview)" size="sm" />
                <span class="notification-preview-content">
                  <span class="notification-preview-meta">
                    <strong>{{ getNotificationPreviewUsername(preview) }}</strong>
                    <em>{{ preview.label }}</em>
                  </span>
                  <span class="notification-preview-text">{{ getNotificationPreviewText(preview) }}</span>
                </span>
                <i class="fas fa-chevron-right"></i>
              </button>
            </div>
          </div>
        </Transition>
        </Teleport>
      </div>

      <div
        class="message-wrapper"
        @mouseenter="handleMessageMouseEnter"
        @mouseleave="handleMessageMouseLeave"
      >
        <AppIconButton
          :title="notificationStore.messageCount > 0 ? `${notificationStore.messageCount} 条未读私信` : '私信'"
          aria-label="私信"
          :badge="notificationStore.messageCount"
          @click="openMessagesPage"
        >
          <SidebarNavIcon name="messages" />
        </AppIconButton>

        <Teleport to="body" :disabled="!sidebarMode">
        <Transition name="popover-fade">
          <div
            v-if="isMessagePopoverVisible"
            class="notification-popover message-popover"
            :class="{ 'sidebar-preview': sidebarMode }"
            :style="sidebarMode ? sidebarPreviewStyle : undefined"
            :ref="element => setSidebarPanel('messages', element)"
            :tabindex="sidebarMode ? -1 : undefined"
            @keydown.esc="dismissSidebarPreview($event)"
            @focusout="handleSidebarPanelFocusOut"
            @mouseenter="handleMessageMouseEnter"
            @mouseleave="handleMessageMouseLeave"
          >
            <div class="notification-popover-header">
              <div>
                <strong>私信</strong>
                <span v-if="notificationStore.messageCount > 0">
                  {{ notificationStore.messageCount }} 条未读
                </span>
              </div>
              <button type="button" @click="openMessagesPage">查看全部</button>
            </div>

            <div v-if="messagePreviewLoading" class="notification-popover-state">
              <i class="fas fa-circle-notch fa-spin"></i>
              <span>正在加载私信...</span>
            </div>
            <div v-else-if="messagePreviews.length === 0" class="notification-popover-state">
              <i class="far fa-envelope-open"></i>
              <span>暂无未读私信</span>
            </div>
            <div v-else class="message-preview-list">
              <button
                v-for="preview in messagePreviews"
                :key="preview.key"
                type="button"
                class="notification-preview-item message-preview-item"
                @click="openMessagePreview(preview)"
              >
                <AppAvatar :src="getMessagePreviewAvatar(preview)" size="sm" />
                <span class="notification-preview-content">
                  <span class="message-preview-meta">
                    <strong>{{ getMessagePreviewUsername(preview) }}</strong>
                    <em>{{ getMessagePreviewTime(preview) }}</em>
                  </span>
                  <span class="notification-preview-text">{{ getMessagePreviewText(preview) }}</span>
                </span>
                <span class="message-preview-badge">{{ getMessagePreviewUnreadLabel(preview) }}</span>
              </button>
            </div>
          </div>
        </Transition>
        </Teleport>
      </div>

      <div
        class="user-profile-wrapper"
        @mouseenter="handleMouseEnter"
        @mouseleave="handleMouseLeave"
        @focusout="handleProfileFocusOut"
        @keydown.esc="closeProfileFromKeyboard"
      >
        <button
          ref="profileTrigger"
          type="button"
          class="user-profile-trigger"
          :aria-label="authStore.isWebDemo ? '演示模式' : authStore.isLoggedIn ? '个人中心' : '账号'"
          :aria-expanded="isPopoverVisible"
          aria-controls="topbar-account-panel"
          @click="handleProfileTrigger"
        >
          <AppAvatar :src="authStore.user?.userAvatar" size="sm" />
        </button>

        <Teleport to="body" :disabled="!sidebarMode">
        <Transition name="popover-fade">
          <div
            v-show="isPopoverVisible"
            id="topbar-account-panel"
            class="user-profile-popover"
            :class="{ 'sidebar-preview': sidebarMode }"
            :style="sidebarMode ? sidebarPreviewStyle : undefined"
            :ref="element => setSidebarPanel('account', element)"
            :tabindex="sidebarMode ? -1 : undefined"
            @keydown.esc="dismissSidebarPreview($event)"
            @focusout="handleSidebarPanelFocusOut"
            @mouseenter="handleMouseEnter"
            @mouseleave="handleMouseLeave"
          >
            <!-- 已登录状态浮层 -->
            <template v-if="authStore.isLoggedIn && authStore.user">
              <div class="popover-header">
                <div class="popover-user-row">
                  <AppAvatar :src="authStore.user.userAvatar" size="md" class="popover-avatar" />
                  <div class="popover-user-info">
                    <div class="popover-username-row">
                      <span class="popover-username">{{ authStore.user.username }}</span>
                      <span class="popover-level">Lv.{{ authStore.user.level || 1 }}</span>
                    </div>

                    <!-- 经验升级进度条 + 30/100 实际数字 -->
                    <div class="exp-row">
                      <div class="exp-progress-bar">
                        <div class="exp-progress-fill" :style="{ width: `${getExpPercent(authStore.user)}%` }"></div>
                      </div>
                      <span class="exp-num-text">{{ getExpCurrent(authStore.user) }}/{{ getExpMax(authStore.user) }}</span>
                    </div>

                    <!-- 签名 (取消活跃时间) -->
                    <p class="popover-bio" :title="authStore.user.bio">
                      <i class="fas fa-pen bio-icon"></i>
                      <span class="bio-text">{{ authStore.user.bio || '点击设置我的签名' }}</span>
                    </p>
                  </div>
                </div>

                <!-- 获赞 · 关注 · 粉丝 核心数据列 (关注 & 粉丝均支持定向精准跳转) -->
                <div class="popover-stats-row">
                  <div class="stat-col">
                    <span class="stat-num">{{ formatNum(authStore.user.likenum) }}</span>
                    <span class="stat-text">获赞</span>
                  </div>
                  <div class="stat-col clickable" title="查看我关注的人" @click="handleMenuClick('/following?tab=users')">
                    <span class="stat-num">{{ formatNum(authStore.user.follow) }}</span>
                    <span class="stat-text">关注</span>
                  </div>
                  <div class="stat-col clickable" title="查看我的粉丝" @click="handleMenuClick('/following?tab=fans')">
                    <span class="stat-num">{{ formatNum(authStore.user.fans) }}</span>
                    <span class="stat-text">粉丝</span>
                  </div>
                </div>
              </div>

              <div class="popover-divider"></div>

              <div class="popover-menu">
                <button class="popover-menu-item" @click="handleMenuClick('/user/me')">
                  <i class="fas fa-user-circle menu-icon"></i>
                  <span>个人主页</span>
                </button>
                <button class="popover-menu-item" @click="handleMenuClick('/favorites')">
                  <i class="far fa-bookmark menu-icon"></i>
                  <span>我的收藏</span>
                </button>
                <button class="popover-menu-item" @click="handleMenuClick('/history')">
                  <i class="far fa-clock menu-icon"></i>
                  <span>浏览历史</span>
                </button>
                <button class="popover-menu-item" @click="handleMenuClick('/settings')">
                  <i class="fas fa-cog menu-icon"></i>
                  <span>应用设置</span>
                </button>
              </div>

              <div class="popover-divider"></div>

              <div class="popover-footer">
                <button class="popover-logout-btn" @click="handleLogout">
                  <i class="fas fa-sign-out-alt"></i>
                  <span>退出当前账号</span>
                </button>
              </div>
            </template>

            <!-- 未登录状态浮层 -->
            <template v-else>
              <div class="popover-guest">
                <div class="guest-icon-box">
                  <i class="fas fa-user-shield"></i>
                </div>
                <span class="guest-title">{{ authStore.isWebDemo ? '演示模式' : '未登录酷安账号' }}</span>
                <template v-if="!authStore.isWebDemo">
                  <span class="guest-desc">登录后即可发表动态、参与评论互动</span>
                  <AppButton variant="primary" size="sm" class="guest-login-btn" @click="handleGuestLogin">
                    <i class="fas fa-sign-in-alt"></i> 登录账号
                  </AppButton>
                </template>
              </div>
            </template>
          </div>
        </Transition>
        </Teleport>
      </div>
    </div>

    <div class="titlebar-drag-spacer" data-tauri-drag-region></div>

    <WindowControls
      v-if="showWindowControls"
      :is-maximized="isMaximized"
      @minimize="minimize"
      @toggle-maximize="toggleMaximize"
      @close="close"
    />
  </header>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { SidebarPreview } from './sidebarPreview';
import { useAppStore } from '../../stores/app';
import { useAuthStore } from '../../stores/auth';
import { useNotificationStore } from '../../stores/notifications';
import { useSettingsStore } from '../../stores/settings';
import { captureOverlayTriggerAnchor } from '../../utils/overlayTransform';
import AppButton from '../common/AppButton.vue';
import AppIconButton from '../common/AppIconButton.vue';
import AppAvatar from '../common/AppAvatar.vue';
import PageNavigation from './PageNavigation.vue';
import SidebarNavIcon from './SidebarNavIcon.vue';
import WindowControls from './WindowControls.vue';
import { usePlatformShortcuts } from '../../utils/shortcuts';
import { useShortcutHints } from '../../composables/useShortcutHints';
import { useDesktopWindow } from '../../composables/useDesktopWindow';
import { useTopBarNotifications } from './topbar/useTopBarNotifications';
import { useTopBarAccountMenu } from './topbar/useTopBarAccountMenu';
import { useSidebarPreviewPositioning } from './topbar/useSidebarPreviewPositioning';

const router = useRouter();
const props = defineProps<{ sidebarMode?: boolean }>();
const route = useRoute();
const appStore = useAppStore();
const authStore = useAuthStore();
const notificationStore = useNotificationStore();
const settingsStore = useSettingsStore();
const { formatShortcut } = usePlatformShortcuts();
const showShortcutHints = useShortcutHints();
const {
  isMaximized,
  usesMacOverlay,
  showWindowControls,
  minimize,
  toggleMaximize,
  close,
} = useDesktopWindow();

const isDark = computed(() => settingsStore.resolvedTheme === 'dark');

function toggleTheme() {
  const nextTheme = settingsStore.resolvedTheme === 'dark' ? 'light' : 'dark';
  settingsStore.setTheme(nextTheme);
}

function openSearchFromTrigger(event?: MouseEvent) {
  captureOverlayTriggerAnchor('search', event?.currentTarget instanceof HTMLElement ? event.currentTarget : null);
  appStore.openSearch();
}

function openPublishFromTrigger(event?: MouseEvent) {
  captureOverlayTriggerAnchor('publish', event?.currentTarget instanceof HTMLElement ? event.currentTarget : null);
  appStore.openPublish();
}

const sidebarPanels: Partial<Record<SidebarPreview, HTMLElement>> = {};
const isSidebarMode = () => Boolean(props.sidebarMode);
const getSidebarPanel = (key: SidebarPreview) => sidebarPanels[key];

const {
  isNotificationPopoverVisible,
  notificationPreviewLoading,
  notificationPreviews,
  isMessagePopoverVisible,
  messagePreviewLoading,
  messagePreviews,
  handleNotificationMouseEnter,
  handleNotificationMouseLeave,
  handleMessageMouseEnter,
  handleMessageMouseLeave,
  openMessagesPage,
  openMessagePreview,
  openNotificationCenter,
  openNotificationPreview,
  getNotificationPreviewAvatar,
  getNotificationPreviewUsername,
  getNotificationPreviewText,
  getMessagePreviewAvatar,
  getMessagePreviewUsername,
  getMessagePreviewTime,
  getMessagePreviewText,
  getMessagePreviewUnreadLabel,
} = useTopBarNotifications({
  router,
  sidebarMode: isSidebarMode,
  getSidebarPanel,
});

const {
  isPopoverVisible,
  profileTrigger,
  formatNum,
  getExpCurrent,
  getExpMax,
  getExpPercent,
  handleMouseEnter,
  handleMouseLeave,
  handleProfileTrigger,
  handleProfileFocusOut,
  closeProfileFromKeyboard,
  handleMenuClick,
  handleGuestLogin,
  handleLogout,
} = useTopBarAccountMenu({
  router,
  sidebarMode: isSidebarMode,
  getSidebarPanel,
});

const {
  sidebarPreviewStyle,
  setSidebarPanel,
  openSidebarPreview,
  closeSidebarPreview,
  dismissSidebarPreview,
  handleSidebarPanelFocusOut,
} = useSidebarPreviewPositioning({
  sidebarMode: isSidebarMode,
  routeFullPath: () => route.fullPath,
  sidebarPanels,
  visibility: {
    notifications: isNotificationPopoverVisible,
    messages: isMessagePopoverVisible,
    account: isPopoverVisible,
  },
  handlers: {
    openNotifications: handleNotificationMouseEnter,
    closeNotifications: handleNotificationMouseLeave,
    openMessages: handleMessageMouseEnter,
    closeMessages: handleMessageMouseLeave,
    openAccount: handleMouseEnter,
    closeAccount: handleMouseLeave,
  },
});

defineExpose({ openSidebarPreview, closeSidebarPreview });
</script>

<style scoped>
.top-bar {
  position: relative;
  height: var(--topbar-height);
  min-height: var(--topbar-height);
  background-color: var(--titlebar-background);
  border-bottom: 1px solid var(--titlebar-divider);
  display: flex;
  align-items: center;
  user-select: none;
  z-index: 800;
}

/* 改编自 Motion Patterns · Edge Blur，MIT 许可随 index.html 一起打包。 */
/* 仅窄窗口浮动标题栏开启；避免在容器本身设 opacity，确保内层 backdrop-filter 正常采样正文。 */
.narrow-titlebar-edge-blur {
  display: none;
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
}

.narrow-titlebar-edge-blur::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(to bottom, var(--surface) 45%, transparent);
  opacity: 0;
  visibility: hidden;
  transition: opacity 180ms ease, visibility 0s linear 180ms;
}

.narrow-titlebar-edge-blur > span {
  display: none;
}

@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) and ((mask-image: linear-gradient(#000, transparent)) or (-webkit-mask-image: linear-gradient(#000, transparent))) {
  .narrow-titlebar-edge-blur::after {
    background: linear-gradient(
      to bottom,
      color-mix(in srgb, var(--surface) 84%, transparent) 0%,
      color-mix(in srgb, var(--surface) 48%, transparent) 55%,
      transparent 100%
    );
  }

  .narrow-titlebar-edge-blur > span {
    display: block;
    position: absolute;
    inset: 0;
    -webkit-backdrop-filter: blur(var(--blur-radius));
    backdrop-filter: blur(var(--blur-radius));
    -webkit-mask-image: linear-gradient(#000 var(--blur-start), transparent var(--blur-end));
    mask-image: linear-gradient(#000 var(--blur-start), transparent var(--blur-end));
    opacity: 0;
    visibility: hidden;
    transition: opacity 180ms ease, visibility 0s linear 180ms;
  }

  .narrow-titlebar-edge-blur > :nth-child(1) { --blur-radius: 1px; --blur-start: 50%; --blur-end: 100%; }
  .narrow-titlebar-edge-blur > :nth-child(2) { --blur-radius: 2px; --blur-start: 28%; --blur-end: 78%; }
  .narrow-titlebar-edge-blur > :nth-child(3) { --blur-radius: 4px; --blur-start: 10%; --blur-end: 58%; }
  .narrow-titlebar-edge-blur > :nth-child(4) { --blur-radius: 8px; --blur-start: 0%; --blur-end: 40%; }
}

@media (prefers-reduced-motion: reduce) {
  .narrow-titlebar-edge-blur::after,
  .narrow-titlebar-edge-blur > span {
    transition: none;
  }
}

@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
  .narrow-titlebar-edge-blur > span { display: none; }
  .narrow-titlebar-edge-blur::after { background: var(--surface); }
}

.titlebar-sidebar-offset {
  align-self: stretch;
  flex: 0 0 var(--sidebar-width);
  display: flex;
  align-items: center;
}

.titlebar-brand {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding-left: 20px;
  color: var(--text-primary);
}

/* macOS Overlay 的原生红黄绿按钮占用左侧区域，桌面标题栏不显示品牌。 */
.top-bar.is-macos .titlebar-brand {
  display: none;
}

.titlebar-brand-logo {
  width: 30px;
  height: 30px;
  flex: 0 0 auto;
  border-radius: 8px;
  user-select: none;
  -webkit-user-drag: none;
}

.titlebar-brand-name {
  overflow: hidden;
  font-size: 16px;
  font-weight: var(--font-weight-bold);
  letter-spacing: -0.3px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.titlebar-sidebar-offset.is-collapsed {
  flex-basis: var(--sidebar-collapsed-width);
}

.titlebar-sidebar-offset.is-collapsed .titlebar-brand {
  padding-left: 13px;
}

.titlebar-sidebar-offset.is-collapsed .titlebar-brand-name {
  display: none;
}

.top-bar.is-macos .titlebar-sidebar-offset.is-collapsed {
  flex-basis: var(--macos-traffic-light-safe-width);
}

.top-bar.is-macos .titlebar-sidebar-offset.is-collapsed .titlebar-brand {
  display: none;
}

.top-bar-center {
  flex: 0 1 640px;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  overflow: hidden;
}

.top-bar.is-macos .top-bar-center {
  flex-basis: 620px;
}

.titlebar-drag-spacer {
  align-self: stretch;
  flex: 1 1 40px;
  min-width: var(--space-2);
}

.search-input-wrapper {
  flex: 1 1 260px;
  min-width: 88px;
  display: flex;
  align-items: center;
  gap: 9px;
  height: 36px;
  background-color: var(--background);
  border: 1px solid transparent;
  border-radius: var(--radius-pill);
  padding: 0 12px 0 14px;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    border-color var(--duration-fast) var(--ease-default),
    background-color var(--duration-fast) var(--ease-default);
  overflow: hidden;
}

.search-input-wrapper:hover,
.search-input-wrapper:focus-visible {
  background-color: var(--surface-hover);
  border-color: var(--border-light);
}

.search-input-wrapper:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: -2px;
}

@supports (color: color-mix(in srgb, #000, #fff)) {
  .search-input-wrapper {
    background-color: color-mix(in srgb, var(--text-primary) 3.8%, transparent);
  }

  .search-input-wrapper:hover,
  .search-input-wrapper:focus-visible {
    background-color: color-mix(in srgb, var(--text-primary) 6%, transparent);
    border-color: color-mix(in srgb, var(--border) 78%, transparent);
  }
}

:global([data-theme='dark']) .search-input-wrapper {
  background-color: rgba(255, 255, 255, 0.055);
}

:global([data-theme='dark']) .search-input-wrapper:hover,
:global([data-theme='dark']) .search-input-wrapper:focus-visible {
  background-color: rgba(255, 255, 255, 0.085);
  border-color: rgba(255, 255, 255, 0.1);
}

.theme-toggle-icon-btn {
  flex-shrink: 0;
  color: var(--text-secondary);
}

.search-input-wrapper:hover .search-icon,
.search-input-wrapper:focus-visible .search-icon {
  color: var(--text-secondary);
}

.search-input-wrapper:hover .shortcut-kbd,
.search-input-wrapper:focus-visible .shortcut-kbd {
  color: var(--text-secondary);
}

.search-icon {
  --sidebar-nav-icon-size: 18px;
  color: var(--text-tertiary);
  flex-shrink: 0;
  transition: color var(--duration-fast) var(--ease-default);
}

.placeholder-text {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  color: var(--text-tertiary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.shortcut-kbd {
  background-color: var(--surface-hover);
  border: 0;
  border-radius: 5px;
  padding: 2px 6px;
  font-family: inherit;
  font-size: 11px;
  font-weight: var(--font-weight-medium);
  letter-spacing: 0.02em;
  line-height: 1.3;
  color: var(--text-tertiary);
  white-space: nowrap;
  flex-shrink: 0;
  transition: color var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default);
}

@supports (color: color-mix(in srgb, #000, #fff)) {
  .shortcut-kbd {
    background-color: color-mix(in srgb, var(--text-primary) 5%, transparent);
  }
}

:global([data-theme='dark']) .shortcut-kbd {
  background-color: rgba(255, 255, 255, 0.08);
}

.top-bar-right {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  margin-left: var(--space-2);
  margin-right: var(--space-4);
}

.notification-wrapper {
  position: relative;
  display: flex;
  align-items: center;
}

.message-wrapper {
  position: relative;
  display: flex;
  align-items: center;
}

.notification-popover {
  position: absolute;
  top: calc(100% + 10px);
  right: -44px;
  width: 360px;
  overflow: hidden;
  background-color: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-dropdown, 0 10px 30px rgba(0, 0, 0, 0.15));
  z-index: 1000;
}

.notification-popover-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-3) var(--space-4);
  border-bottom: 1px solid var(--border-light);
}

.notification-popover-header > div {
  display: flex;
  align-items: baseline;
  gap: var(--space-2);
}

.notification-popover-header strong {
  color: var(--text-primary);
  font-size: var(--font-size-sub);
}

.notification-popover-header span {
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
}

.notification-popover-header button {
  color: var(--brand-primary);
  font-size: var(--font-size-caption);
  cursor: pointer;
}

.notification-popover-state {
  min-height: 112px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
}

.notification-popover-state i {
  font-size: 20px;
}

.notification-preview-list {
  display: flex;
  flex-direction: column;
  padding: var(--space-2);
}

.notification-preview-item {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  width: 100%;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-control);
  color: var(--text-primary);
  text-align: left;
  cursor: pointer;
}

.notification-preview-item:hover {
  background-color: var(--surface-hover);
}

.notification-preview-content {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.notification-preview-meta {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
}

.notification-preview-meta strong {
  overflow: hidden;
  color: var(--text-primary);
  font-size: var(--font-size-caption);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.notification-preview-meta em {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: var(--radius-full);
  background-color: var(--brand-soft);
  color: var(--brand-primary);
  font-size: 10px;
  font-style: normal;
}

.notification-preview-text {
  overflow: hidden;
  color: var(--text-secondary);
  font-size: var(--font-size-caption);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.notification-preview-item > i {
  flex-shrink: 0;
  color: var(--text-tertiary);
  font-size: 10px;
}

.message-preview-list {
  display: flex;
  flex-direction: column;
  padding: var(--space-2);
}

.message-preview-item {
  min-height: 58px;
}

.message-preview-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  min-width: 0;
}

.message-preview-meta strong {
  overflow: hidden;
  color: var(--text-primary);
  font-size: var(--font-size-caption);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.message-preview-meta em {
  flex-shrink: 0;
  color: var(--text-tertiary);
  font-size: 10px;
  font-style: normal;
}

.message-preview-badge {
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  border-radius: var(--radius-full);
  background-color: var(--danger);
  color: #ffffff;
  font-size: 10px;
  font-weight: var(--font-weight-bold);
  line-height: 18px;
}

@media (max-width: 1100px) {
  .titlebar-sidebar-offset {
    flex-basis: var(--sidebar-collapsed-width);
  }

  .titlebar-sidebar-offset .titlebar-brand {
    padding-left: 13px;
  }

  .titlebar-sidebar-offset .titlebar-brand-name {
    display: none;
  }

  .top-bar.is-macos .titlebar-sidebar-offset {
    flex-basis: var(--macos-traffic-light-safe-width);
  }

  .top-bar.is-macos .titlebar-sidebar-offset .titlebar-brand {
    display: none;
  }

  .top-bar-center {
    flex-basis: 520px;
  }

  .top-bar-right :deep(.app-button .icon-left) {
    margin-right: 0;
  }
}

@media (max-width: 860px) {
  .placeholder-text {
    display: none;
  }

  .search-input-wrapper {
    flex-basis: 120px;
    justify-content: space-between;
    padding: 0 10px 0 12px;
  }
}

@media (max-width: 800px) {
  .shortcut-kbd {
    display: none;
  }

  .titlebar-drag-spacer {
    min-width: var(--space-1);
  }

  .top-bar-right {
    gap: var(--space-1);
    margin-left: var(--space-1);
    margin-right: var(--space-2);
  }

  .top-bar.has-window-controls {
    --window-control-width: 36px;
  }
}

@media (max-width: 720px) {
  .search-input-wrapper {
    flex: 0 0 36px;
    min-width: 36px;
    padding: 0;
    justify-content: center;
  }

  .top-bar-right {
    margin-right: var(--space-1);
    margin-left: 2px;
    gap: 2px;
  }
}

@media (max-width: 560px) {
  .theme-toggle-icon-btn,
  .message-wrapper,
  .publish-action {
    display: none;
  }
}

.user-profile-wrapper {
  position: relative;
  display: flex;
  align-items: center;
  margin-left: 4px;
}

.user-profile-trigger {
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  cursor: pointer;
  transition: transform var(--duration-fast);
}

.user-profile-trigger:hover {
  transform: scale(1.06);
}

.user-profile-trigger:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: 3px;
}

.user-profile-popover {
  position: absolute;
  top: calc(100% + 10px);
  right: 0;
  width: 270px;
  background-color: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-dropdown, 0 10px 30px rgba(0, 0, 0, 0.15));
  padding: 16px;
  z-index: 1000;
  cursor: default;
}

.popover-header {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.popover-user-row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.popover-avatar {
  flex-shrink: 0;
}

.popover-user-info {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  gap: 4px;
}

.popover-username-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.popover-username {
  font-size: 16px;
  font-weight: 750;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.popover-level {
  font-size: 10px;
  background: linear-gradient(135deg, #10b981 0%, #059669 100%);
  color: #ffffff;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  font-weight: 800;
  font-style: italic;
  box-shadow: 0 1px 4px rgba(16, 185, 129, 0.35);
}

.exp-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 2px;
}

.exp-progress-bar {
  width: 68px;
  height: 4px;
  background-color: var(--background-secondary, rgba(0, 0, 0, 0.08));
  border-radius: 4px;
  overflow: hidden;
  flex-shrink: 0;
}

.exp-progress-fill {
  height: 100%;
  background: linear-gradient(90deg, #10b981 0%, #3b82f6 100%);
  border-radius: 4px;
  transition: width var(--duration-normal) var(--ease-default);
}

.exp-num-text {
  font-size: 11px;
  color: var(--text-tertiary);
  font-family: var(--font-family-base);
  font-weight: 550;
  white-space: nowrap;
}

.popover-bio {
  font-size: 12px;
  color: var(--text-tertiary);
  display: flex;
  align-items: center;
  gap: 4px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-top: 2px;
  margin-bottom: 0;
}

.bio-icon {
  font-size: 10px;
  opacity: 0.7;
  flex-shrink: 0;
}

.bio-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 获赞 · 关注 · 粉丝 核心统计栏 (清爽 3 列式) */
.popover-stats-row {
  display: flex;
  align-items: center;
  justify-content: space-around;
  padding: 6px 0;
}

.stat-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  cursor: default;
}

.stat-col.clickable {
  cursor: pointer;
}

.stat-col.clickable:hover .stat-num,
.stat-col.clickable:hover .stat-text {
  color: var(--brand-primary);
}

.stat-num {
  font-size: 16px;
  font-weight: 750;
  color: var(--text-primary);
  line-height: 1.2;
}

.stat-text {
  font-size: 11px;
  color: var(--text-tertiary);
}

.popover-divider {
  height: 1px;
  background-color: var(--border-light);
  margin: 10px 0;
}

.popover-menu {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.popover-menu-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  border: none;
  background: transparent;
  color: var(--text-primary);
  font-size: 13px;
  cursor: pointer;
  transition: background-color var(--duration-fast), color var(--duration-fast);
  width: 100%;
}

.popover-menu-item:hover {
  background-color: var(--surface-hover);
  color: var(--brand-primary);
}

.menu-icon {
  font-size: 14px;
  width: 16px;
  text-align: center;
  color: var(--text-tertiary);
  transition: color var(--duration-fast);
}

.popover-menu-item:hover .menu-icon {
  color: var(--brand-primary);
}

.popover-footer {
  display: flex;
}

.popover-logout-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-radius: var(--radius-sm);
  border: none;
  background: transparent;
  color: var(--danger);
  font-size: 13px;
  cursor: pointer;
  width: 100%;
  transition: background-color var(--duration-fast);
}

.popover-logout-btn:hover {
  background-color: rgba(240, 68, 68, 0.1);
}

.popover-guest {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding: 6px 0;
}

.guest-icon-box {
  width: 42px;
  height: 42px;
  border-radius: 50%;
  background-color: var(--brand-soft);
  color: var(--brand-primary);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  margin-bottom: 8px;
}

.guest-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}

.guest-desc {
  font-size: 12px;
  color: var(--text-tertiary);
  margin-top: 4px;
  margin-bottom: 12px;
}

.guest-login-btn {
  width: 100%;
}

/* 浮层流体弹簧入场动画 */
.popover-fade-enter-active {
  transform-origin: top center;
  transition: opacity 200ms ease, transform 260ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform, opacity;
}

.popover-fade-leave-active {
  transform-origin: top center;
  transition: opacity 150ms ease, transform 180ms cubic-bezier(0.32, 0, 0.24, 1);
  will-change: transform, opacity;
}

.popover-fade-enter-from,
.popover-fade-leave-to {
  opacity: 0;
  transform: translate3d(0, -6px, 0) scale3d(0.96, 0.96, 1);
}

.sidebar-preview {
  position: fixed;
  right: auto;
  max-width: calc(100vw - 16px);
  max-height: calc(100vh - 16px);
  overflow-y: auto;
  box-sizing: border-box;
}
</style>
