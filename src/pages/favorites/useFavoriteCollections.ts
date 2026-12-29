import { computed, ref, watch, type Ref } from 'vue';
import type { RouteLocationNormalizedLoaded, Router } from 'vue-router';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useAuthStore } from '../../stores/auth';
import { useSettingsStore } from '../../stores/settings';
import type {
  FavoriteCollectionSortDirection,
  FavoriteCollectionSortMode,
  FavoriteCollectionViewMode,
} from '../../types/settings';
import { requestConfirmation } from '../../utils/confirm';
import { getErrorMessage } from '../../utils/errors';
import { showToast } from '../../utils/toast';
import { loadAllFavoriteCollections } from '../../utils/favoriteFeeds';
import { syncFavoriteContentIndex } from '../../utils/favoriteContentIndex';
import {
  COLLECTION_SORT_DIRECTIONS,
  COLLECTION_SORT_MODES,
  COLLECTION_VIEW_MODES,
  canManageCollectionForUser,
  collectionCover,
  collectionId,
  firstValue,
  getCollectionFavoriteCount,
  getCollectionFollowerCount,
  getCollectionItemCount,
  responseData,
  toBool,
} from './favoriteCollectionHelpers';

export interface UseFavoriteCollectionsOptions {
  route: RouteLocationNormalizedLoaded;
  router: Router;
  collections: Ref<any[]>;
  activeCollectionId: Ref<string>;
  activeCollectionTitle: Ref<string>;
  collectionDetail: Ref<any>;
  collectionItemNum: Ref<number>;
  collectionMoreMenuOpen: Ref<boolean>;
  fetchCollectionDetail: () => Promise<void>;
  resetCollectionState: () => void;
}

export function useFavoriteCollections(options: UseFavoriteCollectionsOptions) {
  const authStore = useAuthStore();
  const settingsStore = useSettingsStore();

  function favoriteAccountId(): string {
    return String(authStore.user?.uid || '').trim();
  }

  const favoriteExportOpen = ref(false);
  const favoriteSearchOpen = ref(false);
  watch(favoriteAccountId, () => { favoriteSearchOpen.value = false; });
  // 本次导出来源列表：列表页「导出收藏」传全部，详情页「导出此收藏单」只传当前收藏单，二者互不污染。
  const favoriteExportSourceCollections = ref<any[]>([]);

  function openFavoriteExport() {
    favoriteExportSourceCollections.value = options.collections.value;
    favoriteExportOpen.value = true;
  }

  function handleMenuExportCollection() {
    options.collectionMoreMenuOpen.value = false;
    const detail = options.collectionDetail.value || {};
    favoriteExportSourceCollections.value = [{
      id: collectionId(detail) || options.activeCollectionId.value,
      title: detail.title || options.activeCollectionTitle.value || '收藏单',
      itemNum: options.collectionItemNum.value,
    }];
    favoriteExportOpen.value = true;
  }

  const collectionsLoading = ref(false);
  const collectionFilterKeyword = ref('');

  const collectionViewModes = COLLECTION_VIEW_MODES;
  const collectionSortModes = COLLECTION_SORT_MODES;
  const collectionSortDirections = COLLECTION_SORT_DIRECTIONS;

  const collectionViewMode = computed<FavoriteCollectionViewMode>({
    get: () => settingsStore.settings.favoriteCollectionViewMode,
    set: (value) => { settingsStore.settings.favoriteCollectionViewMode = value; },
  });

  const collectionSortMode = computed<FavoriteCollectionSortMode>({
    get: () => settingsStore.settings.favoriteCollectionSortMode,
    set: (value) => { settingsStore.settings.favoriteCollectionSortMode = value; },
  });

  const collectionSortDirection = computed<FavoriteCollectionSortDirection>({
    get: () => settingsStore.settings.favoriteCollectionSortDirection,
    set: (value) => { settingsStore.settings.favoriteCollectionSortDirection = value; },
  });

  const currentCollectionSortLabel = computed(() => collectionSortModes.find(mode => mode.key === collectionSortMode.value)?.label || '默认顺序');
  const currentCollectionSortDirectionLabel = computed(() => collectionSortDirections.find(direction => direction.key === collectionSortDirection.value)?.label || '升序');

  const collectionSortMenuOpen = ref<'mode' | 'direction' | null>(null);
  const collectionSortPickerRef = ref<HTMLElement | null>(null);

  function setCollectionViewMode(mode: FavoriteCollectionViewMode) {
    collectionViewMode.value = mode;
  }

  function toggleCollectionSortMenu(type: 'mode' | 'direction') {
    collectionSortMenuOpen.value = collectionSortMenuOpen.value === type ? null : type;
  }

  function closeCollectionSortMenu() {
    collectionSortMenuOpen.value = null;
  }

  function handleSortMenuOutsideClick(event: MouseEvent) {
    if (!collectionSortMenuOpen.value) return;
    if (collectionSortPickerRef.value && event.target instanceof Node && collectionSortPickerRef.value.contains(event.target)) return;
    closeCollectionSortMenu();
  }

  function selectCollectionSortMode(mode: FavoriteCollectionSortMode) {
    collectionSortMode.value = mode;
    closeCollectionSortMenu();
  }

  function selectCollectionSortDirection(direction: FavoriteCollectionSortDirection) {
    collectionSortDirection.value = direction;
    closeCollectionSortMenu();
  }

  const filteredCollections = computed(() => {
    const keyword = collectionFilterKeyword.value.trim().toLowerCase();
    let list = options.collections.value;
    if (keyword) {
      list = list.filter((item) => {
        const title = String(item?.title || item?.name || '').toLowerCase();
        const desc = String(item?.description || item?.summary || '').toLowerCase();
        return title.includes(keyword) || desc.includes(keyword);
      });
    }

    const mode = collectionSortMode.value;
    const direction = collectionSortDirection.value;
    if (mode === 'default') return list;

    return [...list].sort((a, b) => {
      let result = 0;
      if (mode === 'name') {
        const nameA = String(a?.title || a?.name || '').trim();
        const nameB = String(b?.title || b?.name || '').trim();
        result = nameA.localeCompare(nameB, 'zh-CN');
      } else if (mode === 'item-count') {
        result = getCollectionItemCount(a) - getCollectionItemCount(b);
      } else if (mode === 'favorite-count') {
        result = getCollectionFavoriteCount(a) - getCollectionFavoriteCount(b);
      } else if (mode === 'follower-count') {
        result = getCollectionFollowerCount(a) - getCollectionFollowerCount(b);
      }
      return direction === 'desc' ? -result : result;
    });
  });

  const collectionEditorOpen = ref(false);
  const editingCollectionId = ref('');
  const collectionActionLoading = ref(false);
  const collectionCoverUploading = ref(false);
  const collectionActionError = ref('');
  const collectionForm = ref({ title: '', description: '', cover: '', isOpen: true });

  function backToCollections() {
    const { collectionId: _collectionId, collectionTitle: _collectionTitle, ...query } = options.route.query;
    void options.router.push({ path: options.route.path, query });
  }

  let collectionsRequest = 0;
  async function fetchCollections() {
    const uid = authStore.user?.uid;
    if (!uid) return;
    const request = ++collectionsRequest;
    const current = () => request === collectionsRequest && authStore.user?.uid === uid;
    collectionsLoading.value = true;
    try {
      const result = await loadAllFavoriteCollections();
      if (!current()) return;
      options.collections.value = result.collections;
      if (!result.complete) console.warn('收藏单列表分页未完整结束');
    } catch (err) {
      if (current()) console.warn('获取收藏单失败', err);
    } finally {
      if (current()) collectionsLoading.value = false;
    }
  }

  function openCollectionEditor(collection?: any) {
    const id = collectionId(collection);
    const openValue = firstValue(collection, ['isOpen', 'is_open', 'isOpened', 'is_opened']);
    editingCollectionId.value = id;
    collectionForm.value = {
      title: String(collection?.title || collection?.name || '').trim(),
      description: String(collection?.description || collection?.summary || '').trim(),
      cover: collectionCover(collection),
      isOpen: openValue === undefined ? true : toBool(openValue),
    };
    collectionActionError.value = '';
    collectionEditorOpen.value = true;
  }

  function closeCollectionEditor() {
    if (collectionActionLoading.value || collectionCoverUploading.value) return;
    collectionEditorOpen.value = false;
    collectionActionError.value = '';
  }

  async function uploadCollectionCover(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      collectionActionError.value = '请选择图片文件';
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      collectionActionError.value = '封面不能超过 10MB';
      return;
    }
    collectionCoverUploading.value = true;
    collectionActionError.value = '';
    try {
      const res: any = await CoolapkTauriAPI.uploadImage(new Uint8Array(await file.arrayBuffer()), file.name, file.type, 'feed_image');
      const data = responseData(res);
      const url = String(data?.url || data?.imageUrl || data || '').trim();
      if (!url) throw new Error('上传接口未返回图片地址');
      collectionForm.value.cover = url;
      showToast('封面上传成功', 'success');
    } catch (err) {
      collectionActionError.value = getErrorMessage(err, '封面上传失败');
      showToast(collectionActionError.value, 'error');
    } finally {
      collectionCoverUploading.value = false;
    }
  }

  async function saveCollection() {
    const title = collectionForm.value.title.trim();
    if (!title) {
      collectionActionError.value = '收藏单标题不能为空';
      return;
    }
    if (collectionActionLoading.value || collectionCoverUploading.value) return;
    collectionActionLoading.value = true;
    collectionActionError.value = '';
    try {
      const description = collectionForm.value.description.trim();
      const cover = collectionForm.value.cover.trim();
      const isOpen = collectionForm.value.isOpen ? 1 : 0;
      const saved = editingCollectionId.value
        ? await CoolapkTauriAPI.updateCollection(editingCollectionId.value, title, description, cover, isOpen)
        : await CoolapkTauriAPI.createCollection({ title, description, cover, isOpen, sourceId: '' });
      const savedData = responseData(saved);
      const savedId = String(savedData?.id || savedData?.collectionId || editingCollectionId.value || '').trim();
      if (editingCollectionId.value) {
        const targetId = editingCollectionId.value;
        const index = options.collections.value.findIndex(item => collectionId(item) === targetId);
        const updated = { ...(index >= 0 ? options.collections.value[index] : {}), ...(savedData && typeof savedData === 'object' ? savedData : {}), id: targetId, title, description, cover, isOpen };
        if (index >= 0) options.collections.value[index] = updated;
        if (options.activeCollectionId.value === targetId) {
          options.collectionDetail.value = { ...options.collectionDetail.value, ...updated };
          options.activeCollectionTitle.value = title;
        }
      }
      collectionEditorOpen.value = false;
      await fetchCollections();
      if (savedId && options.activeCollectionId.value === savedId) await options.fetchCollectionDetail();
      showToast(editingCollectionId.value ? '收藏单已更新' : '收藏单已创建', 'success');
    } catch (err) {
      collectionActionError.value = getErrorMessage(err, editingCollectionId.value ? '更新收藏单失败' : '创建收藏单失败');
      showToast(collectionActionError.value, 'error');
    } finally {
      collectionActionLoading.value = false;
    }
  }

  async function deleteCollection(collection: any) {
    const id = collectionId(collection);
    if (!id || !canManageCollectionForUser(collection, authStore.user?.uid) || collectionActionLoading.value) return;
    const confirmed = await requestConfirmation({ title: '删除收藏单', message: `确定删除“${collection?.title || options.activeCollectionTitle.value || '收藏单'}”吗？删除后会取消其中内容的归属。`, confirmText: '删除', danger: true });
    if (!confirmed) return;
    collectionActionLoading.value = true;
    try {
      await CoolapkTauriAPI.deleteCollection(id);
      // 删除收藏单会取消其中内容的归属（确认文案口径）：触发一次全量同步，
      // 由 removed 剪枝统一清理这些条目的正文索引，聚合为一次列表遍历而非逐条写盘。
      void syncFavoriteContentIndex(favoriteAccountId()).catch((error) => console.warn('删除收藏单后同步正文索引失败:', error));
      options.collections.value = options.collections.value.filter(item => collectionId(item) !== id);
      if (options.activeCollectionId.value === id) {
        options.resetCollectionState();
        const currentId = options.route.query.collectionId;
        if (options.route.path === '/favorites' && (Array.isArray(currentId) ? currentId[0] : currentId) === id) backToCollections();
      }
      showToast('收藏单已删除', 'success');
    } catch (err) {
      showToast(getErrorMessage(err, '删除收藏单失败'), 'error');
    } finally {
      collectionActionLoading.value = false;
    }
  }

  async function handleShareCollection() {
    options.collectionMoreMenuOpen.value = false;
    const col = options.collectionDetail.value;
    const colId = options.activeCollectionId.value;
    if (!colId) return;

    const isOpen = col.isOpen ?? col.is_open;
    if (isOpen === 0 || isOpen === false) {
      showToast('该收藏单为私密收藏单，无法分享', 'warning');
      return;
    }

    const shareUrl = col.url
      ? (col.url.startsWith('http') ? col.url : `https://www.coolapk.com${col.url}`)
      : `https://www.coolapk.com/collection/${colId}`;
    const authorName = col.username || col.userInfo?.username || authStore.user?.username || '酷安用户';
    const title = col.title || options.activeCollectionTitle.value || '收藏单';
    const shareText = `推荐酷安用户@${authorName} 的收藏单：${title} ${shareUrl} 分享自【酷安App】`;

    try {
      if (navigator.share) {
        await navigator.share({
          title: `酷安收藏单 - ${title}`,
          text: shareText,
          url: shareUrl,
        });
        showToast('分享成功', 'success');
        return;
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
    }

    try {
      await navigator.clipboard.writeText(shareText);
      showToast('收藏单分享链接已复制到剪贴板', 'success');
    } catch {
      showToast('复制链接失败，请重试', 'error');
    }
  }

  function openCollection(collection: any) {
    const id = collectionId(collection);
    if (!id) return;
    void options.router.push({
      path: options.route.path,
      query: {
        ...options.route.query,
        collectionId: id,
        collectionTitle: collection.title || '收藏单',
      },
    });
  }

  return {
    favoriteAccountId,
    favoriteExportOpen,
    favoriteSearchOpen,
    favoriteExportSourceCollections,
    openFavoriteExport,
    handleMenuExportCollection,
    collectionsLoading,
    collectionFilterKeyword,
    collectionViewModes,
    collectionSortModes,
    collectionSortDirections,
    collectionViewMode,
    collectionSortMode,
    collectionSortDirection,
    currentCollectionSortLabel,
    currentCollectionSortDirectionLabel,
    collectionSortMenuOpen,
    collectionSortPickerRef,
    setCollectionViewMode,
    toggleCollectionSortMenu,
    closeCollectionSortMenu,
    handleSortMenuOutsideClick,
    selectCollectionSortMode,
    selectCollectionSortDirection,
    filteredCollections,
    collectionEditorOpen,
    editingCollectionId,
    collectionActionLoading,
    collectionCoverUploading,
    collectionActionError,
    collectionForm,
    backToCollections,
    fetchCollections,
    openCollectionEditor,
    closeCollectionEditor,
    uploadCollectionCover,
    saveCollection,
    deleteCollection,
    handleShareCollection,
    openCollection,
  };
}
