import { computed, nextTick, ref, type Ref } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import type { useAuthStore } from '../../stores/auth';
import type { useNotificationStore } from '../../stores/notifications';
import { requestConfirmation } from '../../utils/confirm';
import { triggerHapticFeedback } from '../../utils/haptics';
import {
  LIKE_MUTE_OPTIONS,
  formatLikeNotificationMuteDescription,
  formatLikeNotificationMuteTriggerLabel,
  getSelectedLikeMuteKey,
  isLikeNotificationMuted,
  resolveLikeNotificationMuteUntil,
  type LikeMuteOptionKey,
} from '../../utils/likeNotificationMute';
import {
  getNotificationActionTarget,
  getNotificationDeleteTarget,
  getNotificationMuteTarget,
} from '../../utils/notificationItem';
import { getNotificationFeedId } from '../../utils/notificationNavigation';
import { isCoarsePointer, isTouchMobilePlatform } from '../../utils/platform';
import { showToast } from '../../utils/toast';

export type NotificationActionTarget = NonNullable<ReturnType<typeof getNotificationActionTarget>>;
export type NotificationMuteTarget = NonNullable<ReturnType<typeof getNotificationMuteTarget>>;
export type NotificationDeleteTarget = NonNullable<ReturnType<typeof getNotificationDeleteTarget>>;

export interface NotificationReplyComposerTarget {
  feedId: string;
  rid?: string;
  username: string;
  item?: any;
}

export interface UseNotificationMenusAndMuteOptions {
  authStore: ReturnType<typeof useAuthStore>;
  notificationStore: ReturnType<typeof useNotificationStore>;
  currentTab: Ref<string>;
  subNoteType: Ref<string>;
  items: Ref<any[]>;
  loading: Ref<boolean>;
  hasMore: Ref<boolean>;
  clearingNotifications: Ref<boolean>;
  deletingNotifications: Ref<boolean>;
  getUsername: (item: any) => string;
  onRefreshNotifications: () => Promise<boolean>;
}

export function useNotificationMenusAndMute(options: UseNotificationMenusAndMuteOptions) {
  const {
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
    onRefreshNotifications,
  } = options;

  const desktopActions = ref<HTMLDetailsElement | null>(null);
  const likeMuteActions = ref<HTMLElement | null>(null);
  const likeMuteOpen = ref(false);
  const likeMuteNow = ref(Date.now());
  let likeMuteClockTimer: ReturnType<typeof setInterval> | null = null;
  const currentLikeMuteUntil = computed(() => notificationStore.likeMuteUntil);
  const isLikeMuted = computed(() => isLikeNotificationMuted(currentLikeMuteUntil.value, likeMuteNow.value));
  const selectedLikeMuteKey = computed(() => getSelectedLikeMuteKey(currentLikeMuteUntil.value, likeMuteNow.value));
  const likeMuteTriggerLabel = computed(() => formatLikeNotificationMuteTriggerLabel(currentLikeMuteUntil.value, likeMuteNow.value));
  const likeMuteMenuSubtitle = computed(() => formatLikeNotificationMuteDescription(currentLikeMuteUntil.value, likeMuteNow.value));
  const likeMuteTriggerTitle = computed(() => isLikeMuted.value ? likeMuteMenuSubtitle.value : '设置忽略点赞通知提醒');

  const likedTargets = ref(new Map<string, boolean>());
  const pendingLikes = ref(new Set<string>());

  /**
   * 列表被重新拉取/切分类时清空乐观点赞覆盖层：服务端才是唯一真相，
   * 否则刷新后仍显示旧高亮，且点击会按错误基准再发一次反向请求。
   */
  function resetTargetLikeState() {
    likedTargets.value = new Map();
    pendingLikes.value = new Set();
  }

  const pendingReply = ref<symbol>();
  const replyComposer = ref<NotificationReplyComposerTarget>();
  const mobileReplyComposer = isTouchMobilePlatform() || isCoarsePointer();

  const rowMenu = ref<{
    item: any;
    anchor: HTMLButtonElement;
    muteTarget: NotificationMuteTarget | null;
    deleteTarget: NotificationDeleteTarget | null;
  }>();
  const rowMenuElement = ref<HTMLElement>();
  const rowMenuPosition = ref({ left: '0px', top: '0px', visibility: 'hidden' as 'hidden' | 'visible' });
  const pendingRowAction = ref<symbol>();
  const deletedRows = new Set<string>();
  let muteRevision = 0;
  const muteChanges = new Map<string, { revision: number; muted: boolean }>();

  function getMuteRevision() {
    return muteRevision;
  }

  function closeRowMenu(restoreFocus = false) {
    const anchor = rowMenu.value?.anchor;
    rowMenu.value = undefined;
    if (restoreFocus) anchor?.focus({ preventScroll: true });
  }

  async function toggleRowMenu(
    event: MouseEvent,
    item: any,
    muteTarget: NotificationMuteTarget | null,
    deleteTarget: NotificationDeleteTarget | null,
  ) {
    if (pendingRowAction.value || deletingNotifications.value || clearingNotifications.value) return;
    const anchor = event.currentTarget as HTMLButtonElement;
    if (rowMenu.value?.anchor === anchor) { closeRowMenu(true); return; }
    rowMenuPosition.value.visibility = 'hidden';
    rowMenu.value = { item, anchor, muteTarget, deleteTarget };
    await nextTick();
    const menu = rowMenuElement.value;
    if (!menu || rowMenu.value?.anchor !== anchor) return;
    const rect = anchor.getBoundingClientRect();
    const left = Math.max(8, Math.min(rect.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - 8));
    const top = rect.bottom + menu.offsetHeight + 12 <= window.innerHeight ? rect.bottom + 4 : Math.max(8, rect.top - menu.offsetHeight - 4);
    rowMenuPosition.value = { left: `${left}px`, top: `${top}px`, visibility: 'visible' };
    await nextTick();
    // 仅键盘触发时将焦点落到首个操作项，鼠标点击或触控打开时聚焦菜单容器，避免首项出现突兀的焦点框。
    if (event.detail === 0) menu.querySelector('button')?.focus({ preventScroll: true });
    else menu.focus({ preventScroll: true });
  }

  function closeRowMenuOnBlur(event: FocusEvent) {
    if (!rowMenuElement.value?.contains(event.relatedTarget as Node) && rowMenu.value?.anchor !== event.relatedTarget) closeRowMenu();
  }

  function handleViewportResize() {
    closeRowMenu();
  }

  async function changeNotificationMute(target: NotificationMuteTarget) {
    closeRowMenu(true);
    if (pendingRowAction.value || !authStore.isLoggedIn) return;
    const operation = Symbol();
    const uid = authStore.user?.uid;
    if (!uid) return;
    const muted = !target.muted;
    pendingRowAction.value = operation;
    try {
      await CoolapkTauriAPI.setNotificationMute(target.noteType, target.targetType, target.targetId, muted, String(uid));
      if (pendingRowAction.value !== operation || authStore.user?.uid !== uid) return;
      muteChanges.set(target.key, { revision: ++muteRevision, muted });
      for (const item of items.value) {
        if (getNotificationMuteTarget(item)?.key === target.key) item.disallow_notify = muted ? 1 : 0;
      }
      showToast(muted ? '已关闭此类通知' : '已恢复此类通知', 'success');
    } catch (error) {
      if (pendingRowAction.value === operation) showToast(`设置通知失败：${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      if (pendingRowAction.value === operation) pendingRowAction.value = undefined;
    }
  }

  async function deleteNotificationRow(target: NotificationDeleteTarget) {
    closeRowMenu(true);
    if (pendingRowAction.value || !authStore.isLoggedIn) return;
    const operation = Symbol();
    const uid = authStore.user?.uid;
    if (!uid) return;
    const stillCurrent = () => pendingRowAction.value === operation && authStore.user?.uid === uid && authStore.isLoggedIn;
    pendingRowAction.value = operation;
    try {
      if (!await requestConfirmation({ title: '删除此通知', message: '确定删除这条通知？', danger: true }) || !stillCurrent()) return;
      await CoolapkTauriAPI.deleteNotification(target.id, target.subitem, String(uid));
      if (!stillCurrent()) return;
      deletedRows.add(target.key);
      notificationStore.beginNotificationClear();
      const version = notificationStore.notificationStateVersion;
      if (currentTab.value === 'list') {
        items.value = items.value.filter((item) => getNotificationDeleteTarget(item, Boolean(subNoteType.value))?.key !== target.key);
        if (!items.value.length && hasMore.value && !loading.value) void onRefreshNotifications();
      }
      // 角标刷新失败时由后续轮询同步，已删除的卡片不受影响。
      void CoolapkTauriAPI.getNotificationCount().then((count) => {
        if (count && authStore.user?.uid === uid && notificationStore.notificationStateVersion === version) notificationStore.applyServerResponse(count);
      }).catch(() => {});
    } catch (error) {
      if (stillCurrent()) showToast(`删除通知失败：${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      if (pendingRowAction.value === operation) pendingRowAction.value = undefined;
    }
  }

  async function toggleTargetLike(target: NotificationActionTarget, key: string) {
    const pending = pendingLikes.value;
    if (pending.has(key)) return;
    const previous = likedTargets.value.get(key);
    const liked = !(previous ?? target.liked);
    triggerHapticFeedback(liked ? 'medium' : 'light');
    pending.add(key);
    likedTargets.value.set(key, liked);
    try {
      if (target.type === 'feed') {
        await (liked ? CoolapkTauriAPI.likeFeed(target.id) : CoolapkTauriAPI.unlikeFeed(target.id));
      } else {
        await (liked ? CoolapkTauriAPI.likeReply(target.id) : CoolapkTauriAPI.unlikeReply(target.id));
      }
    } catch (error) {
      if (pending !== pendingLikes.value) return;
      if (previous === undefined) likedTargets.value.delete(key);
      else likedTargets.value.set(key, previous);
      showToast(`${liked ? '点赞' : '取消点赞'}失败：${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      pending.delete(key);
    }
  }

  async function openReplyComposer(item: any, target: NotificationActionTarget) {
    if (pendingReply.value || replyComposer.value) return;
    const request = Symbol();
    pendingReply.value = request;
    try {
      const rid = target.type === 'feed_reply' ? target.id : undefined;
      let feedId = rid ? getNotificationFeedId(item) : target.id;
      if (rid && !/^[1-9]\d*$/.test(feedId)) {
        const response = await CoolapkTauriAPI.getReplyDetail(rid);
        feedId = String(response?.data?.feedId || response?.data?.feed_id || '');
      }
      if (pendingReply.value !== request) return;
      if (!/^[1-9]\d*$/.test(feedId)) throw new Error('无法找到评论所属的动态');
      // 带上来源通知：发送成功后据此置读并刷新列表，否则用户无法确认回复已生效。
      replyComposer.value = { feedId, rid, username: getUsername(item), item };
    } catch (error) {
      if (pendingReply.value === request) {
        showToast(`打开回复失败：${error instanceof Error ? error.message : String(error)}`, 'error');
      }
    } finally {
      if (pendingReply.value === request) pendingReply.value = undefined;
    }
  }

  function closeReplyComposer() {
    pendingReply.value = undefined;
    replyComposer.value = undefined;
  }

  function closeDesktopActions() {
    const details = desktopActions.value;
    if (!details?.open) return;
    details.open = false;
    details.querySelector('summary')?.focus();
  }

  function closeDesktopActionsOnBlur(event: FocusEvent) {
    const details = desktopActions.value;
    if (details && event.relatedTarget instanceof Node && !details.contains(event.relatedTarget)) details.open = false;
  }

  function handleDesktopActionsToggle() {
    if (desktopActions.value?.open) likeMuteOpen.value = false;
  }

  function closeLikeMuteActions() {
    if (!likeMuteOpen.value) return;
    likeMuteOpen.value = false;
    likeMuteActions.value?.querySelector('button')?.focus();
  }

  function closeLikeMuteOnBlur(event: FocusEvent) {
    if (event.relatedTarget instanceof Node && !likeMuteActions.value?.contains(event.relatedTarget)) likeMuteOpen.value = false;
  }

  function toggleLikeMuteActions() {
    likeMuteOpen.value = !likeMuteOpen.value;
    if (!likeMuteOpen.value) return;
    likeMuteNow.value = Date.now();
    if (desktopActions.value?.open) desktopActions.value.open = false;
  }

  function selectLikeMuteOption(optionKey: LikeMuteOptionKey) {
    const now = Date.now();
    const nextMuteUntil = resolveLikeNotificationMuteUntil(optionKey, now);
    likeMuteNow.value = now;
    notificationStore.setLikeNotificationMute(nextMuteUntil);
    closeLikeMuteActions();
    const option = LIKE_MUTE_OPTIONS.find((item) => item.key === optionKey);
    if (optionKey === '0') {
      showToast('已恢复点赞通知提醒', 'success');
    } else if (optionKey === 'permanent') {
      showToast('已永久忽略点赞通知提醒', 'success');
    } else if (option) {
      showToast(`已设置点赞通知提醒：${option.label}`, 'success');
    }
  }

  function handleOutsideHeaderMenuPointerDown(event: PointerEvent) {
    const target = event.target as Node | null;
    if (rowMenu.value && !rowMenu.value.anchor.contains(target) && !rowMenuElement.value?.contains(target)) closeRowMenu();
    if (desktopActions.value?.open && (!target || !desktopActions.value.contains(target))) {
      desktopActions.value.open = false;
    }
    if (likeMuteOpen.value && !likeMuteActions.value?.contains(target)) likeMuteOpen.value = false;
  }

  function startLikeMuteClock() {
    if (likeMuteClockTimer) return;
    likeMuteNow.value = Date.now();
    likeMuteClockTimer = setInterval(() => {
      likeMuteNow.value = Date.now();
    }, 30_000);
  }

  function stopLikeMuteClock() {
    if (!likeMuteClockTimer) return;
    clearInterval(likeMuteClockTimer);
    likeMuteClockTimer = null;
  }

  function resetRowActionStateForAccountSwitch() {
    closeRowMenu();
    pendingRowAction.value = undefined;
    deletedRows.clear();
    muteChanges.clear();
    closeReplyComposer();
    resetTargetLikeState();
  }

  return {
    desktopActions,
    likeMuteActions,
    likeMuteOpen,
    likeMuteNow,
    currentLikeMuteUntil,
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
  };
}
