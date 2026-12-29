import { ref, watch, type Ref } from 'vue';
import { isWebBuild } from '../../../api/runtime';
import { CoolapkTauriAPI } from '../../../api/coolapk';
import { getReplyData, getReplyPageCursor, hasMoreReplyPages, mergeReplies } from '../../../utils/commentList';
import { logDiagnostic, summarizeDiagnosticError } from '../../../utils/diagnosticLogger';
import {
  collectReplyIds,
  getEmbeddedSubReplies,
  getSubReplyTotal,
  hasExplicitSubReplyMore,
} from './commentDisplayHelpers';

export type SubReplyState = {
  items: any[];
  nextPage: number;
  lastItem: string;
  hasMore: boolean;
  loaded: boolean;
  loading: boolean;
  error: string;
};

export interface UseCommentSubRepliesOptions {
  feedId: () => string | number | undefined;
  firstComment: () => any;
  conversationReplyId: () => string | undefined;
  preserveApiOrder: () => boolean;
  authorOnly: Ref<boolean>;
  deletedCommentIds: Ref<Set<string>>;
  hiddenReplyIds: Ref<Set<string>>;
  mergeReplyDetail: (item: any) => any;
  scheduleReplyDetails: (ids: string[]) => void;
  collectAuthorReplies: (items: any[]) => any[];
  getSearchTerms: () => string[];
  getSearchMatches: () => Map<any, any[]>;
  getNestedComments: () => any[];
}

export function subReplyFloorId(floor: any): string {
  return String(floor?.id ?? '').trim();
}

export function useCommentSubReplies(options: UseCommentSubRepliesOptions) {
  const expandedFloorIds = ref<Set<string>>(new Set());
  const subReplyStates = ref<Record<string, SubReplyState>>({});

  function mergeSubReplyRows(embedded: any[], fetched: any[]): any[] {
    // 尚未加载完整会话时合并本地新增回复；完整分页不经过此预览合并。
    return mergeReplies(fetched, embedded).map(options.mergeReplyDetail);
  }

  function getSubReplyRows(floor: any): any[] {
    const floorId = subReplyFloorId(floor);
    const state = floorId ? subReplyStates.value[floorId] : undefined;
    // 完整会话只显示已返回的分页，不能把预览中的末尾回复提前接在第一页后面。
    const rows = state?.loaded
      ? state.items.map(options.mergeReplyDetail)
      : mergeSubReplyRows(getEmbeddedSubReplies(floor), state?.items || []);
    const visibleRows = rows.filter(
      item => !options.deletedCommentIds.value.has(String(item.id)) && !options.hiddenReplyIds.value.has(String(item.id))
    );
    return options.authorOnly.value && !options.preserveApiOrder()
      ? options.collectAuthorReplies(visibleRows)
      : visibleRows;
  }

  function ensureSubReplyState(floor: any): SubReplyState | null {
    const floorId = subReplyFloorId(floor);
    if (!floorId) return null;
    const existing = subReplyStates.value[floorId];
    if (existing) return existing;

    const embedded = getEmbeddedSubReplies(floor);
    const total = getSubReplyTotal(floor);
    const state: SubReplyState = {
      items: [],
      nextPage: 1,
      lastItem: '',
      hasMore: total === null
        ? hasExplicitSubReplyMore(floor)
        : embedded.length < total || hasExplicitSubReplyMore(floor),
      loaded: false,
      loading: false,
      error: '',
    };
    subReplyStates.value = { ...subReplyStates.value, [floorId]: state };
    return state;
  }

  function updateSubReplyState(floorId: string, patch: Partial<SubReplyState>) {
    const current = subReplyStates.value[floorId];
    if (!current) return;
    subReplyStates.value = {
      ...subReplyStates.value,
      [floorId]: { ...current, ...patch },
    };
  }

  function hasSubReplyMore(floor: any): boolean {
    const floorId = subReplyFloorId(floor);
    const rows = getSubReplyRows(floor);
    const total = getSubReplyTotal(floor);
    const state = floorId ? subReplyStates.value[floorId] : undefined;
    if (state?.loaded) return state.hasMore;
    if (total !== null && rows.length < total) return true;

    return hasExplicitSubReplyMore(floor) || (state ? state.hasMore : false);
  }

  function getCollapsedSubReplyRows(floor: any): any[] {
    const previewRows = getEmbeddedSubReplies(floor)
      .map(options.mergeReplyDetail)
      .filter(
        item => !options.deletedCommentIds.value.has(String(item.id)) && !options.hiddenReplyIds.value.has(String(item.id)),
      );
    return options.authorOnly.value && !options.preserveApiOrder()
      ? options.collectAuthorReplies(previewRows)
      : previewRows;
  }

  function canExpandSubReplies(floor: any): boolean {
    return hasSubReplyMore(floor) || getSubReplyRows(floor).length > getCollapsedSubReplyRows(floor).length;
  }

  function getVisibleSubReplies(floor: any): any[] {
    if (options.getSearchTerms().length) return options.getSearchMatches().get(floor) ?? [];
    const rows = getSubReplyRows(floor);
    const floorId = subReplyFloorId(floor);
    const state = floorId ? subReplyStates.value[floorId] : undefined;
    // APK 直接渲染 replyRows；这里不能再固定截断成前两条。只有点击“展开更多”
    // 后拿到的远端分页数据，才由 expandedFloorIds 控制是否显示。
    if (expandedFloorIds.value.has(floorId) || !state?.loaded) return rows;
    return getCollapsedSubReplyRows(floor);
  }

  function getSubReplyLoading(floor: any): boolean {
    const floorId = subReplyFloorId(floor);
    return floorId ? subReplyStates.value[floorId]?.loading === true : false;
  }

  function getSubReplyError(floor: any): string {
    const floorId = subReplyFloorId(floor);
    return floorId ? subReplyStates.value[floorId]?.error || '' : '';
  }

  function toggleExpandedFloor(floorId: string) {
    const nextSet = new Set(expandedFloorIds.value);
    if (nextSet.has(floorId)) nextSet.delete(floorId);
    else nextSet.add(floorId);
    expandedFloorIds.value = nextSet;
  }

  async function loadSubReplies(floor: any, reset: boolean) {
    const floorId = subReplyFloorId(floor);
    const feedId = String(options.feedId() || '').trim();
    if (!floorId || !feedId) return;

    const state = ensureSubReplyState(floor);
    if (!state || state.loading) return;
    if (!reset && !state.hasMore) return;

    const page = reset ? 1 : state.nextPage;
    const requestedFeedId = feedId;
    updateSubReplyState(floorId, { loading: true, error: '' });

    try {
      const response: any = await CoolapkTauriAPI.getSubReplies(feedId, floorId, page, {
        lastItem: reset ? '' : state.lastItem,
      });
      if (String(options.feedId() || '').trim() !== requestedFeedId) return;
      const pageRows = Array.isArray(response?.data) ? response.data : [];
      const previousRows = reset ? [] : state.items;
      const fetchedRows = reset ? pageRows : mergeReplies(state.items, pageRows);
      const total = getSubReplyTotal(floor);
      const cursor = getReplyPageCursor(pageRows);
      const hasMore = hasMoreReplyPages(pageRows, previousRows, fetchedRows, total);

      updateSubReplyState(floorId, {
        items: fetchedRows,
        nextPage: page + 1,
        lastItem: cursor.lastItem || state.lastItem,
        hasMore,
        loaded: true,
        loading: false,
        error: '',
      });
      if (!isWebBuild) options.scheduleReplyDetails(collectReplyIds(pageRows));
    } catch (error) {
      if (String(options.feedId() || '').trim() !== requestedFeedId) return;
      updateSubReplyState(floorId, {
        loading: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async function toggleExpandSub(floor: any) {
    const floorId = subReplyFloorId(floor);
    if (!floorId) return;
    if (expandedFloorIds.value.has(floorId)) {
      toggleExpandedFloor(floorId);
      return;
    }

    toggleExpandedFloor(floorId);
    const state = ensureSubReplyState(floor);
    if (state && !state.loaded && hasSubReplyMore(floor)) await loadSubReplies(floor, true);
  }

  function loadMoreSubReplies(floor: any) {
    if (!expandedFloorIds.value.has(subReplyFloorId(floor))) return;
    void loadSubReplies(floor, false);
  }

  function retrySubReplies(floor: any) {
    const floorId = subReplyFloorId(floor);
    const state = floorId ? subReplyStates.value[floorId] : undefined;
    void loadSubReplies(floor, !state || state.nextPage <= 1);
  }

  /** 只合并回复所属楼层，不清空主评论和已加载的楼中楼分页。 */
  async function updateRepliedFloor(feedId: string, replyId: string, returnedReply: any) {
    if (String(options.feedId()) !== feedId) return;
    const floor = options.getNestedComments().find(
      item => String(item.id) === replyId || getSubReplyRows(item).some(sub => String(sub.id) === replyId)
    );
    if (!floor) return;
    const floorId = subReplyFloorId(floor);
    try {
      const hasReplyData = returnedReply && !Array.isArray(returnedReply) && returnedReply.id;
      const rows = hasReplyData ? [returnedReply] : getReplyData(await CoolapkTauriAPI.getSubReplies(feedId, floorId, 1, { lastItem: '' }));
      if (String(options.feedId()) !== feedId) return;
      const state = ensureSubReplyState(floor);
      if (!state) return;
      // 成功返回的回复直接追加；接口未返回回复内容时，仅补取当前楼层第一页。
      updateSubReplyState(floorId, { items: mergeReplies(state.items, rows).map(options.mergeReplyDetail) });
      expandedFloorIds.value = new Set([...expandedFloorIds.value, floorId]);
    } catch (error) {
      logDiagnostic('warn', 'comment', 'reply_floor_refresh_failed', summarizeDiagnosticError(error));
    }
  }

  watch(
    () => String(options.feedId() || ''),
    () => {
      expandedFloorIds.value = new Set();
      subReplyStates.value = {};
      options.deletedCommentIds.value = new Set();
    },
  );

  // 会话页只显示所选评论与它后续的回复，沿用原有楼中楼分页。
  watch(options.firstComment, (floor) => {
    const convId = options.conversationReplyId();
    if (!convId || String(floor?.id) !== convId) return;
    expandedFloorIds.value.add(convId);
    if (!ensureSubReplyState(floor)?.loaded) void loadSubReplies(floor, true);
  }, { immediate: true });

  return {
    expandedFloorIds,
    getSubReplyRows,
    hasSubReplyMore,
    canExpandSubReplies,
    getVisibleSubReplies,
    getSubReplyLoading,
    getSubReplyError,
    toggleExpandSub,
    loadMoreSubReplies,
    retrySubReplies,
    updateRepliedFloor,
  };
}
