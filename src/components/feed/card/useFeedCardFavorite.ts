import { ref, watch } from 'vue';
import type { FeedItem } from '../../../types/feed';
import { CoolapkTauriAPI } from '../../../api/coolapk';
import { useAuthStore } from '../../../stores/auth';
import { getFeedFavoriteState, setFeedFavoriteState } from '../../../stores/feedFavorites';
import { syncFavoriteToFeed as writeFavoriteToFeed } from '../../../utils/feedFavorite';
import { queueFavoriteContentIndexEntry, removeFavoriteContentIndexEntry } from '../../../utils/favoriteContentIndex';
import { triggerHapticFeedback } from '../../../utils/haptics';
import { showToast } from '../../../utils/toast';
import { getErrorMessage } from '../../../utils/errors';

function collectionId(collection: any): string {
  return String(collection?.id ?? collection?.collectionId ?? collection?.entityId ?? '');
}

function isCollectionSelected(collection: any): boolean {
  const value = collection?.isBeCollected ?? collection?.is_be_collected;
  return value === true || value === 1 || value === '1' || value === 'true';
}

export interface UseFeedCardFavoriteOptions {
  feed: () => FeedItem;
  cloudFavorite: () => boolean | undefined;
  favoritePickerOnRemove: () => boolean | undefined;
  replyMode: () => boolean | undefined;
  onFavoriteChanged: (payload: { id: string | number; favorited: boolean }) => void;
}

export function useFeedCardFavorite(options: UseFeedCardFavoriteOptions) {
  const authStore = useAuthStore();

  // 收藏态读取优先级：cloudFavorite（收藏单入口语义强制已收藏）>
  // 全局注册表（任何宿主收藏动作经 syncFavoriteToFeed 广播的跨副本覆盖）>
  // feed 实体字段（既有真源）。只做浅层读取，不深 watch props.feed。
  function resolveInitialFavorited(): boolean {
    if (options.cloudFavorite() === true) return true;
    const feed = options.feed();
    const override = getFeedFavoriteState(feed.id)?.favorited;
    if (override !== undefined) return override;
    return feed.userAction?.collect === 1 || feed.userAction?.favorite === 1;
  }

  function resolveInitialFavnum(): number {
    const feed = options.feed();
    const override = getFeedFavoriteState(feed.id)?.favnum;
    if (override !== undefined) return override;
    return Number(feed.favnum) || 0;
  }

  const isFav = ref(resolveInitialFavorited());
  const favnum = ref(resolveInitialFavnum());

  // feed 对象被父级换成另一份副本（如收藏页切换收藏单）时，按优先级重新取值。
  watch(() => options.feed().id, () => {
    isFav.value = resolveInitialFavorited();
    favnum.value = resolveInitialFavnum();
  });

  // 实体字段变化只在注册表没有覆盖时生效，避免旧副本把新收藏态冲回去。
  watch(() => options.feed().favnum, (value) => {
    if (value === undefined || getFeedFavoriteState(options.feed().id)?.favnum !== undefined) return;
    favnum.value = Number(value) || 0;
  });

  // 收藏态回写到 feed 实体后，同一个 feed 对象在收藏页/详情页/列表里的其它卡片
  // 也要跟着变（避免一处已收藏、另一处显示未收藏）。
  watch(
    () => options.feed().userAction?.collect ?? options.feed().userAction?.favorite,
    (value) => {
      if (value === undefined || value === null) return;
      if (options.cloudFavorite() === true || getFeedFavoriteState(options.feed().id)?.favorited !== undefined) return;
      isFav.value = Number(value) === 1;
    },
  );

  // 注册表被其它宿主的收藏动作更新时（跨副本广播），覆盖本地显示值。
  watch(
    () => getFeedFavoriteState(options.feed().id),
    (state) => {
      if (!state) return;
      if (state.favorited !== undefined && options.cloudFavorite() !== true) isFav.value = state.favorited;
      if (state.favnum !== undefined) favnum.value = state.favnum;
    },
  );

  const favoritePending = ref(false);
  const collectionPickerOpen = ref(false);
  const collectionPickerLoading = ref(false);
  const collectionPickerSubmitting = ref(false);
  const collectionOptions = ref<any[]>([]);
  const collectionInitialSelectedIds = ref<string[]>([]);

  /** 收藏状态同样回写实体字段，列表与详情不再各自保存一份副本。 */
  function syncFavoriteToFeed() {
    writeFavoriteToFeed(options.feed(), { favorited: isFav.value, favnum: favnum.value });
  }

  async function openCollectionPicker(feedId: string) {
    if (collectionPickerOpen.value || collectionPickerLoading.value) return;
    favoritePending.value = true;
    collectionPickerLoading.value = true;
    try {
      const result = await CoolapkTauriAPI.getFeedCollectionOptions(feedId);
      const validOptions = result.filter((item: any) => collectionId(item));
      if (validOptions.length === 0) {
        throw new Error('酷安未返回可用收藏夹，请先在酷安创建收藏夹');
      }
      collectionOptions.value = validOptions;
      collectionInitialSelectedIds.value = validOptions
        .filter(isCollectionSelected)
        .map(collectionId);
      collectionPickerOpen.value = true;
    } catch (err) {
      showToast(getErrorMessage(err, '加载收藏夹失败'), 'error');
    } finally {
      collectionPickerLoading.value = false;
      favoritePending.value = false;
    }
  }

  function closeCollectionPicker() {
    if (collectionPickerSubmitting.value) return;
    collectionPickerOpen.value = false;
    collectionOptions.value = [];
    collectionInitialSelectedIds.value = [];
  }

  async function toggleFav() {
    if (!authStore.isLoggedIn) {
      authStore.openLoginModal();
      return;
    }
    // 评论记录没有独立收藏语义，不能拿评论 id 去查收藏夹或收藏动态。
    if (options.replyMode()) {
      showToast('评论暂不支持收藏');
      return;
    }
    if (favoritePending.value) return;

    const feed = options.feed();
    const id = String(feed.id);
    const target = !isFav.value;
    triggerHapticFeedback('light');
    const feedType = String((feed as any).entityType || (feed as any).feedType || 'feed');
    const trace = String((feed as any).trace || (feed as any).extra_key || '');

    if (target || options.favoritePickerOnRemove()) {
      await openCollectionPicker(id);
      return;
    }

    favoritePending.value = true;
    try {
      await CoolapkTauriAPI.setFeedCloudFavorite(id, target, feedType, trace);
      isFav.value = target;
      favnum.value = Math.max(0, favnum.value + (target ? 1 : -1));
      // 直接取消收藏不走收藏夹选择器，必须显式把注册表覆盖值同步为最新状态；
      // 否则其它副本卡片初始化时会读到旧的「已收藏」覆盖值，与云端不一致。
      setFeedFavoriteState(id, { favorited: target, favnum: favnum.value });
      if (target) void queueFavoriteContentIndexEntry(authStore.user?.uid || '', feed).catch((error) => console.warn('更新收藏正文索引失败:', error));
      else void removeFavoriteContentIndexEntry(authStore.user?.uid || '', id).catch((error) => console.warn('移除收藏正文索引失败:', error));
      showToast(target ? '已收藏到云端' : '已取消云端收藏', 'success');
      syncFavoriteToFeed();
      options.onFavoriteChanged({ id: feed.id, favorited: target });
    } catch (err) {
      showToast(getErrorMessage(err, target ? '收藏失败' : '取消收藏失败'), 'error');
    } finally {
      favoritePending.value = false;
    }
  }

  async function confirmCollectionSelection(selectedIds: string[]) {
    if (collectionPickerSubmitting.value) return;
    const ids = Array.from(new Set(selectedIds.filter(Boolean)));
    if (ids.length === 0 && !options.favoritePickerOnRemove()) {
      showToast('请至少选择一个收藏夹', 'error');
      return;
    }
    triggerHapticFeedback(ids.length > 0 ? 'medium' : 'light');

    const feed = options.feed();
    const previousIds = new Set(collectionInitialSelectedIds.value);
    const cancelIds = collectionInitialSelectedIds.value.filter((id) => !ids.includes(id));
    const feedType = String((feed as any).entityType || (feed as any).feedType || 'feed');
    const trace = String((feed as any).trace || (feed as any).extra_key || '');
    collectionPickerSubmitting.value = true;
    favoritePending.value = true;
    try {
      await CoolapkTauriAPI.updateFeedCloudCollections(
        String(feed.id),
        ids.join(','),
        cancelIds.join(','),
        feedType,
        trace,
      );
      const remainsFavorited = ids.length > 0;
      isFav.value = remainsFavorited;
      if (previousIds.size === 0 && remainsFavorited) {
        favnum.value = Math.max(0, favnum.value + 1);
      } else if (previousIds.size > 0 && !remainsFavorited) {
        favnum.value = Math.max(0, favnum.value - 1);
      }
      if (remainsFavorited) void queueFavoriteContentIndexEntry(authStore.user?.uid || '', feed).catch((error) => console.warn('更新收藏正文索引失败:', error));
      else void removeFavoriteContentIndexEntry(authStore.user?.uid || '', feed.id).catch((error) => console.warn('移除收藏正文索引失败:', error));
      showToast(remainsFavorited ? '收藏夹已更新' : '已取消全部云端收藏', 'success');
      syncFavoriteToFeed();
      collectionPickerOpen.value = false;
      options.onFavoriteChanged({ id: feed.id, favorited: remainsFavorited });
    } catch (err) {
      showToast(getErrorMessage(err, '收藏失败'), 'error');
    } finally {
      collectionPickerSubmitting.value = false;
      favoritePending.value = false;
    }
  }

  return {
    isFav,
    favnum,
    favoritePending,
    collectionPickerOpen,
    collectionPickerLoading,
    collectionPickerSubmitting,
    collectionOptions,
    collectionInitialSelectedIds,
    toggleFav,
    openCollectionPicker,
    closeCollectionPicker,
    confirmCollectionSelection,
  };
}
