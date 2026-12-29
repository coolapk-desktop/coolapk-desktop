import { ref } from 'vue';
import { CoolapkTauriAPI } from '../../../api/coolapk';
import { useAuthStore } from '../../../stores/auth';
import { triggerHapticFeedback } from '../../../utils/haptics';
import { showToast } from '../../../utils/toast';
import { getErrorMessage } from '../../../utils/errors';
import { itemKey } from './commentDisplayHelpers';

export type CommentLikeState = { liked: boolean; count: number };

function initialLikeState(item: any): CommentLikeState {
  const like = item?.userAction?.like;
  const count = Number(item?.likenum ?? item?.likeNum ?? item?.like_num ?? 0);
  return {
    liked: like === 1 || like === '1' || like === true,
    count: Number.isFinite(count) ? Math.max(0, count) : 0,
  };
}

export function useCommentLikes() {
  const authStore = useAuthStore();
  const likeStates = ref<Record<string, CommentLikeState>>({});
  const likePending = ref<Record<string, boolean>>({});

  function getLikeState(item: any): CommentLikeState {
    const key = itemKey(item);
    return likeStates.value[key] || initialLikeState(item);
  }

  function isLiked(item: any): boolean {
    return getLikeState(item).liked;
  }

  function getLikeCount(item: any): number {
    return getLikeState(item).count;
  }

  function isLikePending(item: any): boolean {
    return likePending.value[itemKey(item)] === true;
  }

  async function toggleLike(item: any) {
    if (!authStore.isLoggedIn) {
      authStore.openLoginModal();
      return;
    }

    const id = item?.id;
    if (id === undefined || id === null || String(id).trim() === '') return;

    const key = itemKey(item);
    if (isLikePending(item)) return;

    const previous = getLikeState(item);
    const next: CommentLikeState = {
      liked: !previous.liked,
      count: Math.max(0, previous.count + (previous.liked ? -1 : 1)),
    };
    triggerHapticFeedback(next.liked ? 'medium' : 'light');
    likeStates.value = { ...likeStates.value, [key]: next };
    likePending.value = { ...likePending.value, [key]: true };

    try {
      if (next.liked) {
        await CoolapkTauriAPI.likeReply(String(id));
      } else {
        await CoolapkTauriAPI.unlikeReply(String(id));
      }
    } catch (error) {
      likeStates.value = { ...likeStates.value, [key]: previous };
      console.error('Failed to toggle comment like', error);
      // 与动态点赞一致：失败必须显式反馈，否则按钮只是悄悄回弹。
      showToast(getErrorMessage(error, '点赞失败'), 'error');
    } finally {
      const pending = { ...likePending.value };
      delete pending[key];
      likePending.value = pending;
    }
  }

  return {
    isLiked,
    getLikeCount,
    isLikePending,
    toggleLike,
  };
}
