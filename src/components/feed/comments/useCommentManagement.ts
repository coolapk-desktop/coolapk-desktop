import { computed, ref, watch } from 'vue';
import { CoolapkTauriAPI } from '../../../api/coolapk';
import { useAuthStore } from '../../../stores/auth';
import { buildCoolapkReplyLink } from '../../../utils/feedNavigation';
import { getReplyData, mergeReplies } from '../../../utils/commentList';
import { requestConfirmation } from '../../../utils/confirm';
import { showToast } from '../../../utils/toast';
import { getErrorMessage } from '../../../utils/errors';

export interface UseCommentManagementOptions {
  feedId: () => string | number | undefined;
  feedUid: () => string | number | undefined;
  pinnedComments: () => any[];
  isOwn: (item: any) => boolean;
  onDeleteComment: (id: string | number) => void;
  onPinnedCommentsChange: (rows: any[]) => void;
  onRetryComments: () => void;
}

export function useCommentManagement(options: UseCommentManagementOptions) {
  const authStore = useAuthStore();

  const deletedCommentIds = ref<Set<string>>(new Set());
  const deletingSubReplyIds = ref(new Set<string>());
  const locallyPinnedReplies = ref<any[] | null>(null);
  const releasedPinnedReplies = ref<any[]>([]);
  const pinnedReplies = computed(() => locallyPinnedReplies.value ?? options.pinnedComments());
  watch(() => options.pinnedComments(), () => { locallyPinnedReplies.value = null; });
  const pinnedCommentIds = computed(() => new Set(pinnedReplies.value.map(item => String(item.id))));

  function isPinnedComment(comment: any): boolean {
    return pinnedCommentIds.value.has(String(comment.id));
  }

  const canManageReplies = computed(() => Boolean(
    options.feedId() && options.feedUid() && authStore.isLoggedIn && String(options.feedUid()) === String(authStore.user?.uid)
  ));
  const forwardReply = ref<{ row: any; link: string } | null>(null);
  const privateReply = ref<{ row: any; link: string } | null>(null);
  const replyManagePending = ref(false);
  const hiddenReplyIds = ref(new Set<string>());
  const hiddenRepliesOpen = ref(false);
  const hiddenReplies = ref<any[]>([]);
  const hiddenRepliesLoading = ref(false);
  const hiddenRepliesDone = ref(false);
  const hiddenRepliesError = ref('');
  let hiddenRepliesPage = 1;
  let replyContextVersion = 0;
  let hiddenRepliesRequest = 0;

  async function handleDeleteComment(comment: any) {
    const confirmed = await requestConfirmation({
      title: '删除评论',
      message: '确定要删除这条评论吗？',
      confirmText: '删除',
      danger: true,
    });
    if (!confirmed) return;
    try {
      const res = await CoolapkTauriAPI.deleteReply(String(comment.id));
      if (res && res.code === 200) {
        showToast('评论已删除');
        deletedCommentIds.value = new Set([...deletedCommentIds.value, String(comment.id)]);
        options.onDeleteComment(comment.id);
      } else {
        showToast(res?.message || '删除评论失败', 'error');
      }
    } catch (err: any) {
      showToast(getErrorMessage(err, '删除评论失败'), 'error');
    }
  }

  async function handleDeleteSubReply(sub: any) {
    const replyId = String(sub?.id ?? '').trim();
    if (!replyId || !options.isOwn(sub) || deletingSubReplyIds.value.has(replyId) || deletedCommentIds.value.has(replyId)) return;
    const feedId = options.feedId();
    deletingSubReplyIds.value.add(replyId);
    try {
      const confirmed = await requestConfirmation({
        title: '删除回复',
        message: '确定要删除这条回复吗？',
        confirmText: '删除',
        danger: true,
      });
      if (!confirmed || !options.isOwn(sub) || options.feedId() !== feedId) return;
      const res = await CoolapkTauriAPI.deleteReply(replyId);
      if (res?.code === 200) {
        // 预览、置顶和分页回复共享同一个删除标记，后到的列表也不会重新显示该回复。
        if (options.feedId() === feedId) deletedCommentIds.value.add(replyId);
        showToast('回复已删除');
      } else {
        showToast(res?.message || '删除回复失败', 'error');
      }
    } catch (error) {
      showToast(getErrorMessage(error, '删除回复失败'), 'error');
    } finally {
      deletingSubReplyIds.value.delete(replyId);
    }
  }

  function handleReplyAction(event: Event, row: any, canPin: boolean) {
    const feedId = options.feedId();
    if (!feedId || !row.id || replyManagePending.value) return;
    const action = (event as CustomEvent<string>).detail;
    if (action === 'forward' || action === 'private') {
      if (!authStore.isLoggedIn) { authStore.openLoginModal(); return; }
      const link = buildCoolapkReplyLink(feedId, row.id);
      if (action === 'forward') forwardReply.value = { row, link };
      else privateReply.value = { row, link };
    } else if ((action === 'pin' && canPin) || (action === 'hide' && !options.isOwn(row))) {
      void manageReply(action, row);
    }
  }

  async function loadHiddenReplies() {
    if (!canManageReplies.value || hiddenRepliesLoading.value || hiddenRepliesDone.value) return;
    const request = ++hiddenRepliesRequest;
    const feedId = String(options.feedId());
    hiddenRepliesLoading.value = true;
    hiddenRepliesError.value = '';
    try {
      const rows = getReplyData(await CoolapkTauriAPI.getHiddenReplies(feedId, hiddenRepliesPage));
      if (request !== hiddenRepliesRequest) return;
      const merged = mergeReplies(hiddenReplies.value, rows);
      hiddenRepliesDone.value = merged.length === hiddenReplies.value.length;
      hiddenReplies.value = merged;
      hiddenRepliesPage++;
    } catch (error) {
      if (request === hiddenRepliesRequest) hiddenRepliesError.value = getErrorMessage(error, '请稍后重试');
    } finally {
      if (request === hiddenRepliesRequest) hiddenRepliesLoading.value = false;
    }
  }

  function openHiddenReplies() {
    hiddenRepliesOpen.value = true;
    hiddenReplies.value = [];
    hiddenRepliesDone.value = false;
    hiddenRepliesLoading.value = false;
    hiddenRepliesPage = 1;
    void loadHiddenReplies();
  }

  function applyPinnedReplies(rows: any[]) {
    // 置顶区可能独立于普通分页。取消或替换后保留旧置顶回复，避免楼层凭空消失。
    releasedPinnedReplies.value = mergeReplies(
      releasedPinnedReplies.value,
      pinnedReplies.value.filter(reply => !rows.some(row => String(row.id) === String(reply.id))),
    );
    locallyPinnedReplies.value = rows;
    options.onPinnedCommentsChange(rows);
  }

  async function manageReply(action: 'pin' | 'hide' | 'restore', row: any) {
    const replyId = String(row?.id ?? '');
    if (!replyId || !canManageReplies.value || replyManagePending.value) return;
    const context = replyContextVersion;
    const feedId = String(options.feedId());
    const top = !isPinnedComment(row);
    replyManagePending.value = true;
    try {
      if (action === 'pin' && top) {
        const confirmed = await requestConfirmation({
          title: '置顶回复',
          message: '确定置顶这条回复吗？已有的置顶回复会被替换。',
          confirmText: '置顶',
        });
        if (!confirmed) return;
      }
      if (action === 'hide') {
        const confirmed = await requestConfirmation({
          title: '隐藏回复',
          message: '隐藏后会减少这条回复的曝光，之后可以在「隐藏的回复」中恢复。',
          confirmText: '隐藏',
        });
        if (!confirmed) return;
      }
      if (context !== replyContextVersion || !canManageReplies.value) return;
      if (action === 'pin') await CoolapkTauriAPI.setFeedReplyTop(feedId, replyId, top);
      else await CoolapkTauriAPI.setFeedReplyHidden(feedId, replyId, action === 'hide');
      if (context !== replyContextVersion) return;
      if (action === 'pin') applyPinnedReplies(top ? [row] : []);
      if (action === 'hide') hiddenReplyIds.value.add(replyId);
      if (action === 'restore') {
        hiddenReplyIds.value.delete(replyId);
        if (hiddenRepliesOpen.value) openHiddenReplies();
        options.onRetryComments();
      }
      showToast(action === 'pin' ? (top ? '回复已置顶' : '已取消置顶') : action === 'hide' ? '回复已隐藏' : '已取消隐藏');
    } catch (error) {
      if (context === replyContextVersion) showToast(getErrorMessage(error, '回复操作失败'), 'error');
    } finally {
      if (context === replyContextVersion) replyManagePending.value = false;
    }
  }

  function closeReplyOverlays() {
    forwardReply.value = null;
    privateReply.value = null;
    hiddenRepliesOpen.value = false;
  }

  watch([() => options.feedId(), () => authStore.user?.uid, () => authStore.isLoggedIn], () => {
    replyContextVersion++;
    hiddenRepliesRequest++;
    replyManagePending.value = false;
    locallyPinnedReplies.value = null;
    releasedPinnedReplies.value = [];
    hiddenReplyIds.value = new Set();
    closeReplyOverlays();
  });

  return {
    deletedCommentIds,
    deletingSubReplyIds,
    pinnedReplies,
    releasedPinnedReplies,
    isPinnedComment,
    canManageReplies,
    forwardReply,
    privateReply,
    replyManagePending,
    hiddenReplyIds,
    hiddenRepliesOpen,
    hiddenReplies,
    hiddenRepliesLoading,
    hiddenRepliesDone,
    hiddenRepliesError,
    handleDeleteComment,
    handleDeleteSubReply,
    handleReplyAction,
    openHiddenReplies,
    loadHiddenReplies,
    manageReply,
    closeReplyOverlays,
  };
}
