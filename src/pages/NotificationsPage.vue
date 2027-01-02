<template>
  <div v-pull-refresh="{ refresh: refreshMobilePage, disabled: mobileRefreshBusy }" ref="pageContainerRef" data-resource-scroll-root class="page-container custom-scrollbar" @scroll.passive="handlePageScroll">
    <div class="page-header">
      <div class="notification-title-row">
        <div class="section-header-edge-blur notification-header-edge-blur" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
        <div class="notification-heading" :class="{ 'notification-tab-heading': !subNoteType }">
          <button type="button" class="header-action-btn" :aria-label="isNotificationRoot ? '返回' : '返回通知中心'" @click="goBack"><i class="fas fa-arrow-left" aria-hidden="true"></i></button>
          <h2 class="page-title">{{ currentTabTitle }}</h2>
        </div>
        <div v-if="isNotificationRoot || currentTab === 'feedLikeList'" class="notification-actions">
          <div
            ref="likeMuteActions"
            class="notification-like-mute"
            @focusout="closeLikeMuteOnBlur"
            @keydown.esc.stop="closeLikeMuteActions"
          >
            <button
              type="button"
              class="header-action-btn like-mute-trigger"
              :class="{ 'is-active': isLikeMuted }"
              :aria-label="isLikeMuted ? `忽略点赞提醒，${likeMuteTriggerLabel}` : '忽略点赞提醒'"
              :aria-expanded="likeMuteOpen"
              :title="likeMuteTriggerTitle"
              @click="toggleLikeMuteActions"
            >
              <i :class="isLikeMuted ? ['fas', 'fa-bell-slash'] : ['far', 'fa-bell']" aria-hidden="true"></i>
            </button>
            <div v-show="likeMuteOpen" class="notification-like-mute-menu" role="menu" aria-label="忽略点赞提醒选项">
              <div class="like-mute-menu-header">
                <span class="like-mute-menu-title">点赞提醒</span>
                <span v-if="isLikeMuted" class="like-mute-menu-status">{{ likeMuteTriggerLabel }}</span>
              </div>
              <button
                v-for="option in LIKE_MUTE_OPTIONS"
                :key="option.key"
                type="button"
                class="like-mute-option"
                :class="{ 'is-selected': selectedLikeMuteKey === option.key }"
                role="menuitemradio"
                :aria-checked="selectedLikeMuteKey === option.key"
                @click="selectLikeMuteOption(option.key)"
              >
                <span>{{ option.label }}</span>
                <i v-if="selectedLikeMuteKey === option.key" class="fas fa-check" aria-hidden="true"></i>
              </button>
            </div>
          </div>
          <button v-if="isNotificationRoot" type="button" class="header-action-btn" aria-label="全部已读" title="全部已读" :disabled="!authStore.isLoggedIn || clearingNotifications || deletingNotifications" @click="markAllViewed"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19,4C19,4.17 18.96,4.34 18.87,4.49L9.87,20.49C9.6,20.97 8.99,21.14 8.51,20.87C8.39,20.8 8.28,20.71 8.2,20.6L2.2,12.6C2.07,12.43 2,12.22 2,12C2,11.45 2.45,11 3,11C3.31,11 3.61,11.15 3.8,11.4L8.88,18.17L17.13,3.51C17.31,3.2 17.64,3 18,3C18.55,3 19,3.45 19,4ZM18,11C17.45,11 17,11.45 17,12C17,12.55 17.45,13 18,13L21,13C21.55,13 22,12.55 22,12C22,11.45 21.55,11 21,11L18,11ZM16,15C15.45,15 15,15.45 15,16C15,16.55 15.45,17 16,17L21,17C21.55,17 22,16.55 22,16C22,15.45 21.55,15 21,15L16,15ZM14,19C13.45,19 13,19.45 13,20C13,20.55 13.45,21 14,21L21,21C21.55,21 22,20.55 22,20C22,19.45 21.55,19 21,19L14,19Z" /></svg></button>
          <button v-if="isNotificationRoot" type="button" class="header-action-btn notification-mobile-delete" aria-label="全部删除" title="全部删除" :disabled="!authStore.isLoggedIn || clearingNotifications || deletingNotifications" @click="deleteAllNotifications"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9,3V4H4V6H5V19A2,2 0,0 0,7 21H17A2,2 0,0 0,19 19V6H20V4H15V3H9M7,6H17V19H7V6M9,8V17H11V8H9M13,8V17H15V8H13Z" /></svg></button>
          <details v-if="isNotificationRoot" ref="desktopActions" class="notification-desktop-actions" @toggle="handleDesktopActionsToggle" @focusout="closeDesktopActionsOnBlur" @keydown.esc.stop="closeDesktopActions">
            <summary class="header-action-btn" aria-label="更多操作" title="更多操作"><i class="fas fa-ellipsis" aria-hidden="true"></i></summary>
            <button type="button" class="notification-menu-delete" :disabled="!authStore.isLoggedIn || clearingNotifications || deletingNotifications" @click="closeDesktopActions(); deleteAllNotifications()">全部删除</button>
          </details>
        </div>
      </div>
      <nav v-if="!subNoteType" class="notification-quick-nav" :class="{ 'notification-nav-desktop-only': !isNotificationRoot }" aria-label="通知分类">
        <button type="button" class="quick-nav-btn notification-list-tab" :aria-current="currentTab === 'list' ? 'page' : undefined" @click="switchTab('list')">通知</button>
        <button v-for="entry in quickEntries" :key="entry.value" type="button" :class="['quick-nav-btn', entry.countKey]" :aria-current="currentTab === entry.value ? 'page' : undefined" @click="entry.value === 'messages' ? router.push('/messages') : switchTab(entry.value)">
          <span class="quick-nav-icon">
            <i v-if="entry.countKey === 'like'" class="fas fa-thumbs-up" aria-hidden="true"></i>
            <svg v-else viewBox="0 0 24 24" aria-hidden="true"><path :d="entry.path" /></svg>
          </span>
          {{ entry.label }}
          <span v-if="notificationStore.categoryCounts[entry.countKey] > 0" class="quick-nav-badge">{{ notificationStore.categoryCounts[entry.countKey] > 99 ? '99+' : notificationStore.categoryCounts[entry.countKey] }}</span>
        </button>
      </nav>
    </div>


    <div class="content-wrapper">
      <DemoLoginState v-if="authStore.isWebDemo && !authStore.isLoggedIn" />
      <div v-else-if="!authStore.isLoggedIn" class="empty-wrapper">
        <EmptyState title="登录后查看通知" description="登录酷安账号后，可在这里查看评论回复、@ 提及、收到的赞和新关注提醒" />
        <div class="notification-login-hint">
          <AppButton variant="primary" size="sm" @click="authStore.openLoginModal()">立即登录</AppButton>
        </div>
      </div>

      <div v-else-if="currentTab === 'feedLikeList' && isLikeMuted" class="empty-wrapper">
        <EmptyState title="已忽略点赞通知提醒" :description="likeMuteMenuSubtitle" />
        <div class="notification-login-hint">
          <AppButton variant="primary" size="sm" @click="selectLikeMuteOption('0')">恢复显示</AppButton>
        </div>
      </div>

      <div v-else-if="loading && visibleItems.length === 0" class="loading-wrapper">
        <LoadingState text="正在获取通知..." />
      </div>

      <div v-else-if="notificationError && visibleItems.length === 0" class="empty-wrapper">
        <ErrorState title="通知加载失败" :message="notificationError" @retry="refreshNotifications" />
      </div>

      <div v-else-if="!loading && visibleItems.length === 0" class="empty-wrapper">
        <EmptyState title="暂无通知" description="当有新动态时会在这里提醒你" />
      </div>

      <div v-else class="notification-list">
        <div v-for="({ item, target, actionKey, muteTarget, deleteTarget }, cardIndex) in notificationCards" :key="getNotificationKey(item, cardIndex)" :class="['notify-card', { unread: isNotificationUnread(item) }]" @click="handleNotifyClick($event, item)">
          <button type="button" class="notify-avatar-wrap notify-profile" :disabled="!getActorUid(item)" :aria-label="`查看${getUsername(item)}的主页`" @click.stop="openActor(item)">
            <AppAvatar :src="getAvatar(item)" :size="40" />
          </button>
          <div class="notify-content">
            <div class="notify-body">
              <div class="notify-body-text">
                <div class="notify-header">
                  <button type="button" class="notify-user notify-profile" :disabled="!getActorUid(item)" @click.stop="openActor(item)">{{ getUsername(item) }}</button>
                  <span v-if="getNotificationUnreadCount(item) > 0" class="notify-unread-badge" aria-label="未读通知数">{{ getNotificationUnreadLabel(item) }}</span>
                  <span v-if="item.note_type_title || item.noteTypeTitle" class="notify-type">{{ item.note_type_title || item.noteTypeTitle }}</span>
                </div>
                <div v-if="getNote(item)" class="notify-action" v-html="renderNotificationText(getNote(item))"></div>
                <div v-if="getTarget(item)" class="notify-target" v-html="renderNotificationText(getTarget(item))"></div>
                <div v-if="getMessage(item)" class="notify-message" v-html="renderNotificationText(getMessage(item))"></div>
              </div>
              <button v-if="getNotificationImage(item)" type="button" class="notify-image" :data-context-image-url="getNotificationImage(item)" aria-label="查看通知图片" @click.stop="openNotificationImage(item, $event)">
                <AppImage :src="getNotificationImage(item)" alt="" />
              </button>
              <div v-else-if="getAdditionInfo(item)" class="notify-message notify-right-text" v-html="renderNotificationText(getAdditionInfo(item))"></div>
            </div>
            <div class="notify-meta" :class="{ 'with-actions': target || muteTarget || deleteTarget }">
              <div class="notify-meta-info">
                <span class="notify-time">{{ formatTime(item.likeTime || item.dateline) }}</span>
                <span v-if="muteTarget?.muted" class="notify-muted-pill" title="已关闭此通知提醒">
                  <i class="far fa-bell-slash" aria-hidden="true"></i>
                  <span>已免打扰</span>
                </span>
              </div>
              <div v-if="target || muteTarget || deleteTarget" class="notify-row-actions">
                <button v-if="target" type="button" class="notify-row-action" :aria-pressed="likedTargets.get(actionKey) ?? target.liked" :aria-label="(likedTargets.get(actionKey) ?? target.liked) ? '取消点赞' : '点赞'" :title="(likedTargets.get(actionKey) ?? target.liked) ? '取消点赞' : '点赞'" :disabled="pendingLikes.has(actionKey)" @click.stop="toggleTargetLike(target, actionKey)">
                  <i :class="[(likedTargets.get(actionKey) ?? target.liked) ? 'fas' : 'far', 'fa-thumbs-up']" aria-hidden="true"></i>
                </button>
                <button v-if="target" type="button" class="notify-row-action" aria-label="回复" title="回复" :disabled="!!pendingReply" @click.stop="openReplyComposer(item, target)">
                  <i class="far fa-comment-dots" aria-hidden="true"></i>
                </button>
                <button v-if="muteTarget || deleteTarget" type="button" class="notify-row-action notify-more" aria-label="通知操作" title="通知操作"
                  :aria-expanded="rowMenu?.item === item" :aria-disabled="!!pendingRowAction || deletingNotifications || clearingNotifications"
                  @click.stop="toggleRowMenu($event, item, muteTarget, deleteTarget)" @keydown.esc.stop="closeRowMenu(true)">
                  <i class="fas fa-ellipsis" aria-hidden="true"></i>
                </button>
              </div>
            </div>
          </div>
        </div>

        <div class="load-more-wrapper" v-if="visibleItems.length > 0">
          <div v-if="notificationError" class="notification-inline-error">{{ notificationError }} <button type="button" @click="retryFailedLoad">重试</button></div>
          <button 
            v-if="hasMore" 
            class="load-more-btn" 
            @click="loadMore" 
            :disabled="loading"
          >
            {{ loading ? '加载中...' : '加载更多' }}
          </button>
          <div v-else class="no-more">
            — 到底了 —
          </div>
        </div>
      </div>
    </div>
    <Teleport to="body">
      <div v-if="rowMenu" ref="rowMenuElement" class="notification-row-menu" role="group" aria-label="通知操作" tabindex="-1"
        :style="rowMenuPosition" @keydown.esc.stop.prevent="closeRowMenu(true)" @focusout="closeRowMenuOnBlur">
        <button v-if="rowMenu.muteTarget" type="button" class="notification-row-option" @click="changeNotificationMute(rowMenu.muteTarget)">
          <i :class="['far', rowMenu.muteTarget.muted ? 'fa-bell' : 'fa-bell-slash']" aria-hidden="true"></i>
          <span>{{ rowMenu.muteTarget.muted ? '恢复通知' : '不再通知' }}</span>
        </button>
        <div v-if="rowMenu.muteTarget && rowMenu.deleteTarget" class="notification-row-divider" role="separator"></div>
        <button v-if="rowMenu.deleteTarget" type="button" class="notification-row-option notification-row-delete" @click="deleteNotificationRow(rowMenu.deleteTarget)">
          <i class="far fa-trash-can" aria-hidden="true"></i>
          <span>删除此通知</span>
        </button>
      </div>
    </Teleport>
    <FeedCommentSection
      v-if="replyComposer"
      :feed-id="replyComposer.feedId"
      :standalone-target="replyComposer"
      :official-detail="mobileReplyComposer"
      :comments="[]"
      @close-composer="closeReplyComposer"
      @send-comment="handleReplySent"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import DemoLoginState from '../components/common/DemoLoginState.vue';
import AppButton from '../components/common/AppButton.vue';
import AppAvatar from '../components/common/AppAvatar.vue';
import AppImage from '../components/common/AppImage.vue';
import LoadingState from '../components/common/LoadingState.vue';
import EmptyState from '../components/common/EmptyState.vue';
import ErrorState from '../components/common/ErrorState.vue';
import FeedCommentSection from '../components/feed/FeedCommentSection.vue';
import { vPullRefresh } from '../directives/pullRefresh';
import { useAppStore } from '../stores/app';
import { useAuthStore } from '../stores/auth';
import { useNotificationStore } from '../stores/notifications';
import { LIKE_MUTE_OPTIONS } from '../utils/likeNotificationMute';
import { getNotificationImage } from '../utils/notificationItem';
import { routeNavigationIsHistory } from '../utils/routeScroll';
import {
  NOTIFICATION_QUICK_ENTRIES as quickEntries,
  NOTIFICATION_TABS as tabs,
  formatNotificationTime as formatTime,
  getNotificationActorUid,
  getNotificationAdditionInfo as getAdditionInfo,
  getNotificationAvatar,
  getNotificationCategoryForTab,
  getNotificationKey as formatNotificationKey,
  getNotificationMessage as getMessage,
  getNotificationNote,
  getNotificationTarget as getTarget,
  getNotificationUnreadCount,
  getNotificationUnreadLabel,
  getNotificationUsername,
  isNotificationUnread,
} from './notifications/notificationFormatters';
import { useNotificationMenusAndMute } from './notifications/useNotificationMenusAndMute';
import { useNotificationsFeed } from './notifications/useNotificationsFeed';

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();
const appStore = useAppStore();
const notificationStore = useNotificationStore();

const pageContainerRef = ref<HTMLElement | null>(null);
const currentTab = ref('list');
const currentTabTitle = computed(() => currentTab.value === 'list' ? '通知' : tabs.find((tab) => tab.value === currentTab.value)?.label);
const subNoteType = ref('');
const isNotificationRoot = computed(() => currentTab.value === 'list' && !subNoteType.value);
const loading = ref(false);
const clearingNotifications = ref(false);
const deletingNotifications = ref(false);
const items = ref<any[]>([]);
const hasMore = ref(true);

const getCurrentCategory = () => getNotificationCategoryForTab(currentTab.value);
const getAvatar = (item: any) => getNotificationAvatar(item, getCurrentCategory());
const getUsername = (item: any) => getNotificationUsername(item, getCurrentCategory());
const getActorUid = (item: any) => getNotificationActorUid(item, getCurrentCategory(), authStore.user?.uid);
const getNote = (item: any) => getNotificationNote(item, currentTab.value);
const getNotificationKey = (item: any, index = 0) => formatNotificationKey(item, currentTab.value, index);

const {
  desktopActions,
  likeMuteActions,
  likeMuteOpen,
  isLikeMuted,
  selectedLikeMuteKey,
  likeMuteTriggerLabel,
  likeMuteMenuSubtitle,
  likeMuteTriggerTitle,
  likedTargets,
  pendingLikes,
  resetTargetLikeState,
  pendingReply,
  replyComposer,
  mobileReplyComposer,
  rowMenu,
  rowMenuElement,
  rowMenuPosition,
  pendingRowAction,
  deletedRows,
  muteChanges,
  getMuteRevision,
  closeRowMenu,
  toggleRowMenu,
  closeRowMenuOnBlur,
  handleViewportResize,
  changeNotificationMute,
  deleteNotificationRow,
  toggleTargetLike,
  openReplyComposer,
  closeReplyComposer,
  closeDesktopActions,
  closeDesktopActionsOnBlur,
  handleDesktopActionsToggle,
  closeLikeMuteActions,
  closeLikeMuteOnBlur,
  toggleLikeMuteActions,
  selectLikeMuteOption,
  handleOutsideHeaderMenuPointerDown,
  startLikeMuteClock,
  stopLikeMuteClock,
  resetRowActionStateForAccountSwitch,
} = useNotificationMenusAndMute({
  authStore,
  notificationStore,
  currentTab,
  subNoteType,
  items,
  loading,
  hasMore,
  clearingNotifications,
  deletingNotifications,
  getUsername,
  onRefreshNotifications: () => feed.refreshNotifications(),
});

const feed = useNotificationsFeed({
  router,
  route,
  authStore,
  appStore,
  notificationStore,
  pageContainerRef,
  currentTab,
  subNoteType,
  items,
  loading,
  hasMore,
  clearingNotifications,
  deletingNotifications,
  isLikeMuted,
  pendingRowAction,
  replyComposer,
  deletedRows,
  muteChanges,
  getMuteRevision,
  closeRowMenu,
  closeReplyComposer,
  resetTargetLikeState,
  getCurrentCategory,
  getNote,
  getTarget,
  getMessage,
  getAdditionInfo,
  getActorUid,
});

const {
  notificationError,
  visibleItems,
  notificationCards,
  openNotificationImage,
  openActor,
  goBack,
  switchTab,
  loadMore,
  handlePageScroll,
  renderNotificationText,
  refreshNotifications,
  handleReplySent,
  handleNotificationCountIncrease,
  retryFailedLoad,
  markAllViewed,
  deleteAllNotifications,
  handleNotifyClick,
  loadNotificationEntry,
  resetFeedForAccountSwitch,
  mobileRefreshBusy,
  refreshMobilePage,
} = feed;

onMounted(() => {
  document.addEventListener('pointerdown', handleOutsideHeaderMenuPointerDown);
  window.addEventListener('resize', handleViewportResize);
  startLikeMuteClock();
});

onBeforeUnmount(() => {
  closeRowMenu();
  document.removeEventListener('pointerdown', handleOutsideHeaderMenuPointerDown);
  window.removeEventListener('resize', handleViewportResize);
  stopLikeMuteClock();
});

onActivated(() => {
  document.addEventListener('pointerdown', handleOutsideHeaderMenuPointerDown);
  startLikeMuteClock();
  window.addEventListener('coolapk-notification-count-increased', handleNotificationCountIncrease);
  loadNotificationEntry(routeNavigationIsHistory.value);
});

onDeactivated(() => {
  closeRowMenu();
  closeReplyComposer();
  closeDesktopActions();
  closeLikeMuteActions();
  document.removeEventListener('pointerdown', handleOutsideHeaderMenuPointerDown);
  stopLikeMuteClock();
  window.removeEventListener('coolapk-notification-count-increased', handleNotificationCountIncrease);
});

watch(
  [() => route.name, () => route.query.tab, () => route.query.noteType],
  ([name], [previousName]) => {
    if (name === 'Notifications' && previousName === name) loadNotificationEntry();
  }
);

watch(
  () => [authStore.isLoggedIn, authStore.user?.uid] as const,
  ([isLoggedIn]) => {
    resetRowActionStateForAccountSwitch();
    resetFeedForAccountSwitch(isLoggedIn);
  }
);
</script>

<style scoped>
.page-container {
  width: 100%;
  max-width: 100%;
  min-width: 0;
  height: 100%;
  overflow-y: auto;
  overflow-x: hidden;
  container: notification-page / inline-size;
  /* 全局字号只更新正文字号，通知的辅助文字从同一字号派生。 */
  --notification-font-secondary: calc(var(--font-size-body) - 1px);
  --notification-font-caption: max(11px, calc(var(--font-size-body) - 2px));
  padding: 0;
  margin: 0 auto;
  background-color: var(--background);
}

.page-header { display: contents; }

.notification-title-row {
  position: sticky;
  top: 0;
  z-index: 10;
  background: var(--surface);
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  padding-inline: max(4px, env(safe-area-inset-left)) max(4px, env(safe-area-inset-right));
}
.notification-heading, .notification-actions { display: flex; align-items: center; gap: 6px; }
.notification-heading { min-height: 56px; }
.notification-actions { grid-column: 2; grid-row: 1; }
.notification-desktop-actions { display: none; }
.notification-like-mute { position: relative; flex-shrink: 0; }
.like-mute-trigger {
  position: relative;
  font-size: 17px;
  line-height: 1;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}
.notification-like-mute .like-mute-trigger.is-active,
.like-mute-trigger[aria-expanded="true"] {
  background: var(--brand-soft);
  color: var(--brand-primary);
}
.notification-like-mute .like-mute-trigger.is-active::after {
  content: '';
  position: absolute;
  top: 9px;
  right: 9px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--brand-primary);
  box-shadow: 0 0 0 2px var(--surface);
}
.notification-like-mute-menu {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  left: auto;
  z-index: 30;
  min-width: 158px;
  padding: 5px;
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  background: var(--surface);
  box-shadow: var(--shadow-dropdown);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.like-mute-menu-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px 7px;
  margin-bottom: 2px;
  border-bottom: 1px solid var(--border-light);
}
.like-mute-menu-title {
  font-size: 12px;
  font-weight: var(--font-weight-semibold);
  color: var(--text-tertiary);
  white-space: nowrap;
}
.like-mute-menu-status {
  font-size: 11px;
  font-weight: var(--font-weight-semibold);
  color: var(--brand-primary);
  white-space: nowrap;
}
.like-mute-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  min-height: 34px;
  padding: 6px 10px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-primary);
  font-size: var(--font-size-sub);
  white-space: nowrap;
  text-align: left;
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}
.like-mute-option:hover { background: var(--surface-hover); }
.like-mute-option.is-selected {
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-weight: var(--font-weight-semibold);
}
.page-title { margin: 0; color: var(--text-primary); font-size: calc(var(--font-size-body) + 4px); font-weight: 500; }
.header-action-btn {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  color: var(--text-secondary);
  background: transparent;
  border: 0;
  border-radius: 50%;
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}
.header-action-btn svg { width: 22px; height: 22px; fill: currentColor; }
.header-action-btn:hover:not(:disabled) { background: var(--surface-hover); color: var(--text-primary); }
.header-action-btn:disabled { color: var(--text-disabled); cursor: default; }

.notification-quick-nav { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); padding: 16px 24px; background: var(--surface); }
.quick-nav-btn { position: relative; display: grid; justify-items: center; gap: 8px; padding: 0; border: 0; background: transparent; color: var(--text-primary); font-size: var(--font-size-body); line-height: 1.45; cursor: pointer; }
.notification-list-tab, .notification-nav-desktop-only { display: none; }
.quick-nav-btn.like { --quick-tint: #f44336; }
.quick-nav-btn.follow { --quick-tint: #2196f3; }
.quick-nav-btn.message { --quick-tint: #ff9800; }
.quick-nav-icon { position: relative; display: grid; place-items: center; width: 56px; height: 56px; border-radius: 14px; background: color-mix(in srgb, var(--quick-tint) 10%, transparent); color: var(--quick-tint); font-size: 26px; }
.quick-nav-icon svg { width: 28px; height: 28px; fill: currentColor; }
.quick-nav-badge, .notify-unread-badge { display: inline-grid; place-items: center; min-width: 16px; height: 16px; box-sizing: border-box; padding: 0 4px; border-radius: 999px; background: #f44336; color: #fff; font-size: 11px; line-height: 1; }
.quick-nav-badge { position: absolute; top: -8px; left: calc(50% + 19px); min-width: 17px; height: 17px; font-size: 12px; }

.content-wrapper { min-height: 200px; padding-bottom: var(--space-5); }

.loading-wrapper, .empty-wrapper {
  padding: var(--space-8) 0;
}

.notification-login-hint {
  display: flex;
  justify-content: center;
  margin-top: var(--space-3);
}

.notify-card {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px 16px 5px;
  background: var(--surface);
}
.notify-card + .notify-card::before {
  position: absolute;
  top: 0;
  left: 68px;
  right: 16px;
  height: 1px;
  background: var(--border-light, var(--border));
  content: '';
}
.notify-avatar-wrap { flex: 0 0 40px; }
.notify-content { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.notify-body { display: flex; align-items: flex-start; gap: 12px; }
.notify-body-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.notify-image { flex: 0 0 44px; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 8px; overflow: hidden; cursor: pointer; background: var(--background-secondary); }
.notify-image :deep(.app-image-container) { width: 100%; height: 100%; }
.notify-header { display: flex; align-items: center; gap: 6px; min-width: 0; }
.notify-user, .notify-type { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.notify-user { color: var(--text-primary); font-size: var(--font-size-body); font-weight: 400; }
.notify-card.unread .notify-user { font-weight: 500; }
.notify-type, .notify-message { color: var(--text-secondary); font-size: var(--notification-font-secondary); }
.notify-unread-badge { flex-shrink: 0; }
.notify-action { color: var(--text-primary); font-size: var(--font-size-body); line-height: 1.45; cursor: pointer; }
.notify-target { border-left: 1px solid var(--border); padding-left: 6px; color: var(--text-secondary); font-size: var(--notification-font-caption); line-height: 1.4; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; cursor: pointer; }
.notify-right-text { flex: 0 0 44px; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; font-size: max(10px, calc(var(--font-size-body) - 4px)); line-height: 1.3; }
.notify-content :deep(a) { color: var(--brand-primary); cursor: pointer; overflow-wrap: anywhere; }
.notify-profile { padding: 0; border: 0; background: transparent; text-align: left; cursor: pointer; }
.notify-profile:disabled { cursor: default; }
.notify-meta { display: flex; align-items: center; min-height: 32px; }
.notify-meta.with-actions { justify-content: space-between; gap: 8px; }
.notify-meta-info { display: inline-flex; align-items: center; gap: 8px; min-width: 0; }
.notify-muted-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
  padding: 0 7px;
  border-radius: var(--radius-pill);
  background: var(--background-secondary);
  border: 1px solid var(--border-light);
  color: var(--text-tertiary);
  font-size: 11px;
  line-height: 1;
  white-space: nowrap;
}
.notify-muted-pill i { font-size: 10px; }
.notify-row-actions { display: flex; align-items: center; gap: 2px; }
.notify-row-action { display: grid; place-items: center; width: 42px; height: 38px; padding: 0; border: 0; border-radius: var(--radius-sm); background: transparent; color: var(--text-tertiary); font-size: 15px; cursor: pointer; transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default); }
.notify-row-action[aria-pressed="true"] { color: var(--brand-primary); }
.notify-row-action:hover:not(:disabled) { background: var(--surface-hover); color: var(--text-primary); }
.notify-row-action[aria-pressed="true"]:hover:not(:disabled) { color: var(--brand-primary); }
.notify-row-action:disabled { cursor: default; opacity: 0.65; }
.notify-more[aria-expanded="true"] { color: var(--text-primary); background: var(--surface-hover); }
.notify-more[aria-disabled="true"] { opacity: 0.65; cursor: default; }
.notification-row-menu {
  position: fixed;
  z-index: 950;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 156px;
  max-width: calc(100vw - 16px);
  padding: 5px;
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  background: var(--surface);
  box-shadow: var(--shadow-dropdown);
  outline: none;
}
.notification-row-menu:focus { outline: none; }
.notification-row-option {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 36px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-primary);
  font: inherit;
  font-size: var(--font-size-sub);
  text-align: left;
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}
.notification-row-option i {
  width: 15px;
  text-align: center;
  font-size: 13.5px;
  color: var(--text-secondary);
}
.notification-row-option:hover { background: var(--surface-hover); }
.notification-row-option:focus-visible { outline: 2px solid var(--brand-primary); outline-offset: -2px; }
.notification-row-divider {
  height: 1px;
  margin: 3px 6px;
  background: var(--border-light);
}
.notification-row-menu .notification-row-delete,
.notification-row-menu .notification-row-delete i {
  color: var(--danger);
}
.notification-row-menu .notification-row-delete:hover {
  background: rgba(240, 68, 68, 0.1);
}
@media (pointer: coarse) {
  .like-mute-option { min-height: 40px; }
  .notification-row-option { min-height: 44px; }
}
.notify-time { font-size: var(--notification-font-caption); color: var(--text-tertiary); }
.page-container :is(button, summary):focus-visible { outline: 2px solid var(--brand-primary); outline-offset: 2px; }

.load-more-wrapper {
  display: flex;
  justify-content: center;
  padding: var(--space-4) 0;
}

.notification-inline-error { margin-bottom: var(--space-3); color: var(--danger); font-size: var(--notification-font-caption); }
.notification-inline-error button { margin-left: 6px; color: var(--brand-primary); background: transparent; border: 0; cursor: pointer; }

.load-more-btn {
  background: var(--surface);
  border: 1px solid var(--border);
  color: var(--text-secondary);
  font-size: var(--notification-font-secondary);
  padding: var(--space-2) var(--space-4);
  border-radius: var(--radius-full);
  cursor: pointer;
  transition: all 0.2s;
}

.load-more-btn:hover:not(:disabled) {
  border-color: var(--brand-primary);
  color: var(--brand-primary);
}

.load-more-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.no-more {
  color: var(--text-tertiary);
  font-size: var(--notification-font-caption);
}

/* 桌面卡片铺满内容区，工具栏按可用宽度切换布局。 */
@media (min-width: 721px) and (hover: hover) and (pointer: fine) {
  .content-wrapper { padding: 12px 16px var(--space-5); }
  .notification-list { display: grid; gap: 12px; }
  .notify-card {
    padding: 12px 16px;
    border: 1px solid var(--border);
    border-radius: var(--radius-card);
  }
  .notify-card:hover, .notify-card:focus-within { border-color: var(--text-secondary); }
  .notify-card + .notify-card::before { content: none; }
  /* 桌面沿用旧版卡片的昵称、时间与正文排列。 */
  .notify-content { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px 12px; }
  .notify-body { display: contents; }
  .notify-body-text { display: contents; }
  .notify-header { grid-area: 1 / 1; }
  .notify-user { font-weight: var(--font-weight-semibold); }
  .notify-meta { grid-area: 1 / 2; min-height: 0; justify-self: end; white-space: nowrap; }
  .notify-row-action { width: 32px; height: 30px; }
  .notify-action, .notify-message, .notify-target { grid-column: 1; }
  .notify-target { order: 1; }
  .notify-image { grid-area: 2 / 2; justify-self: end; }
  .notify-right-text {
    grid-column: 1 / -1;
    order: 2;
    padding: 8px 12px;
    border-radius: var(--radius-sm);
    background: var(--background);
    font-size: var(--notification-font-secondary);
    line-height: 1.45;
  }

  @container notification-page (min-width: 720px) {
    .page-header {
      position: sticky;
      top: 0;
      z-index: 10;
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      gap: 16px;
      padding-inline: 16px;
      background: var(--surface);
      border-bottom: 1px solid var(--border-light, var(--border));
    }
    .notification-title-row { display: contents; }
    .notification-tab-heading, .notification-mobile-delete, .quick-nav-icon { display: none; }
    .notification-actions { margin-left: auto; gap: 4px; }
    .notification-heading { min-height: 52px; flex-shrink: 0; }
    .notification-quick-nav { grid-area: 1 / 1; display: flex; gap: 16px; padding: 0; }
    .quick-nav-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      min-height: 48px;
      padding: 8px 6px;
      font-weight: 500;
      white-space: nowrap;
      font-size: var(--notification-font-secondary);
      color: var(--text-secondary);
    }
    .quick-nav-btn:hover, .quick-nav-btn[aria-current="page"] { color: var(--text-primary); }
    .quick-nav-btn[aria-current="page"] { font-weight: 700; }
    .quick-nav-btn[aria-current="page"]::after {
      content: '';
      position: absolute;
      bottom: 6px;
      left: 50%;
      translate: -50% 0;
      width: 22px;
      height: 3px;
      border-radius: var(--radius-full);
      background: var(--brand-primary);
    }
    .notification-menu-delete:hover:not(:disabled) { background: var(--background); }
    .quick-nav-badge { position: static; order: 1; }
    .header-action-btn { width: 36px; height: 36px; }
    .header-action-btn svg { width: 20px; height: 20px; }
    .notification-desktop-actions { display: block; position: relative; }
    .notification-desktop-actions summary { list-style: none; }
    .notification-desktop-actions summary::-webkit-details-marker { display: none; }
    .notification-menu-delete {
      position: absolute;
      right: 0;
      left: auto;
      top: calc(100% + 4px);
      z-index: 30;
      min-width: 112px;
      padding: 8px 12px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--surface);
      box-shadow: var(--shadow-dropdown, 0 8px 24px rgba(0, 0, 0, 0.14));
      color: var(--danger);
      font-size: var(--notification-font-secondary);
      white-space: nowrap;
      cursor: pointer;
    }
    .notification-menu-delete:disabled { color: var(--text-disabled); cursor: default; }
  }
}

.notification-header-edge-blur { display: none; }
@media (max-width: 720px) {
  .notification-title-row {
    padding-top: var(--app-safe-area-top, 0px);
    background: transparent;
  }
  .notification-header-edge-blur {
    display: block;
    top: 0;
    bottom: -10px;
    z-index: -1;
  }
  .notification-actions {
    gap: 4px;
    padding-right: 4px;
  }

  .empty-wrapper :deep(.error-state) {
    width: 100%;
    max-width: 100%;
    box-sizing: border-box;
  }

  .empty-wrapper :deep(.error-desc) {
    width: 100%;
    max-width: 100%;
    overflow-wrap: anywhere;
    word-break: break-word;
  }

  .notification-inline-error {
    min-width: 0;
    overflow-wrap: anywhere;
    word-break: break-word;
  }
}
</style>
