import { onUnmounted, ref, watch, type Ref } from 'vue';
import type { FeedItem } from '../../../types/feed';
import { CoolapkTauriAPI } from '../../../api/coolapk';
import { useAuthStore } from '../../../stores/auth';
import { renderCoolapkRichText } from '../../../utils/richText';
import { generateTextDiffHtml, getDiffSummary } from '../../../utils/textDiff';
import { getErrorMessage } from '../../../utils/errors';

export function historyVersionId(item: any): string {
  return [item?.historyId, item?.history_id, item?.id, item?.entityId]
    .map(value => String(value ?? ''))
    .find(id => /^[1-9]\d*$/.test(id)) || '';
}

export function formatHistoryDate(item: any): string {
  const value = item?.last_change_time || item?.lastChangeTime || item?.date || item?.dateline || item?.createTime || item?.create_time;
  if (!value) return '';
  const number = Number(value);
  if (!Number.isFinite(number)) return String(value);
  const date = new Date(number > 9_999_999_999 ? number : number * 1000);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('zh-CN', { hour12: false });
}

export function isCurrentHistory(item: any, index: number): boolean {
  return index === 0 && Number(item?.isHistory ?? item?.is_history ?? 0) === 0;
}

export function formatHistoryVersion(item: any, index: number): string {
  if (isCurrentHistory(item, index)) return '当前版本';
  const changeCount = Number(item?.change_count ?? item?.changeCount ?? 0);
  return changeCount > 0 ? `第 ${changeCount} 次编辑` : '原始版本';
}

export function getHistoryTitle(item: any): string {
  return String(item?.message_title || item?.title || '').trim();
}

export function formatHistoryContent(item: any): string {
  if (!item || typeof item !== 'object') return '（无详细内容）';
  return item.message
    || item.message_raw_output
    || item.messageRawOutput
    || item.content
    || item.text
    || item.change_content
    || item.description
    || (item.title ? `标题：${item.title}` : '')
    || '（无详细内容）';
}

export function formatHistoryHtml(item: any): string {
  return renderCoolapkRichText(formatHistoryContent(item));
}

export function getHistoryImages(item: any): string[] {
  if (Array.isArray(item?.picArr)) return item.picArr;
  if (Array.isArray(item?.pics)) return item.pics;
  return item?.pic ? [item.pic] : [];
}

export interface UseFeedCardHistoryOptions {
  feed: () => FeedItem;
  isEdited: Ref<boolean>;
}

export function useFeedCardHistory(options: UseFeedCardHistoryOptions) {
  const authStore = useAuthStore();

  const historyDialogOpen = ref(false);
  const historyLoading = ref(false);
  const historyError = ref('');
  const historyList = ref<any[]>([]);
  const historyLoaded = ref(false);
  const historyVersionTarget = ref<{ id: string; title: string; date: string } | null>(null);
  const historyVersion = ref<Record<string, unknown> | null>(null);
  const historyVersionLoading = ref(false);
  const historyVersionError = ref('');
  let historyVersionRevision = 0;
  let historyListRevision = 0;

  function closeHistoryVersion() {
    ++historyVersionRevision;
    historyVersionTarget.value = null;
    historyVersion.value = null;
  }

  watch([() => options.feed().id, () => authStore.user?.uid], () => {
    ++historyListRevision;
    historyDialogOpen.value = historyLoaded.value = historyLoading.value = false;
    historyList.value = [];
    historyError.value = '';
    closeHistoryVersion();
  });

  onUnmounted(() => {
    ++historyListRevision;
    ++historyVersionRevision;
  });

  async function loadHistoryVersion() {
    const target = historyVersionTarget.value;
    if (!target) return;
    const request = ++historyVersionRevision;
    historyVersionLoading.value = true;
    historyVersionError.value = '';
    historyVersion.value = null;
    try {
      const result = await CoolapkTauriAPI.getFeedHistoryVersion(target.id);
      if (request !== historyVersionRevision) return;
      const body = result?.data;
      if (result?.code !== 200 || !body || typeof body !== 'object' || Array.isArray(body)) {
        throw new Error(result?.message || '未找到历史版本');
      }
      historyVersion.value = body;
    } catch (failure) {
      if (request === historyVersionRevision) {
        historyVersionError.value = getErrorMessage(failure, '读取历史版本失败');
      }
    } finally {
      if (request === historyVersionRevision) historyVersionLoading.value = false;
    }
  }

  function openHistoryVersion(item: any, index: number) {
    const id = historyVersionId(item);
    if (!id) return;
    historyVersionTarget.value = { id, title: formatHistoryVersion(item, index), date: formatHistoryDate(item) };
    void loadHistoryVersion();
  }

  async function loadHistory() {
    const request = ++historyListRevision;
    historyLoading.value = true;
    historyError.value = '';
    try {
      const response: any = await CoolapkTauriAPI.getFeedChangeHistory(String(options.feed().id));
      if (request !== historyListRevision) return;
      historyList.value = Array.isArray(response?.data) ? response.data : [];
      historyLoaded.value = true;
    } catch (error) {
      if (request !== historyListRevision) return;
      console.warn('加载动态编辑记录失败：', error);
      historyError.value = '编辑记录加载失败';
    } finally {
      if (request === historyListRevision) historyLoading.value = false;
    }
  }

  async function openHistoryDialog() {
    if (!options.isEdited.value) return;
    historyDialogOpen.value = true;
    if (!historyLoaded.value) {
      await loadHistory();
    }
  }

  function getPreviousHistoryItem(index: number): any | null {
    if (index + 1 < historyList.value.length) {
      return historyList.value[index + 1];
    }
    return null;
  }

  function getHistoryDiffHtml(item: any, index: number): string {
    const prevItem = getPreviousHistoryItem(index);
    if (!prevItem) {
      return formatHistoryHtml(item);
    }
    const oldText = formatHistoryContent(prevItem);
    const newText = formatHistoryContent(item);
    return generateTextDiffHtml(oldText, newText);
  }

  function getHistoryDiffBadge(item: any, index: number): { text: string; type: 'diff' | 'same' } | null {
    const prevItem = getPreviousHistoryItem(index);
    if (!prevItem) return null;
    const oldText = formatHistoryContent(prevItem);
    const newText = formatHistoryContent(item);
    const summary = getDiffSummary(oldText, newText);
    if (summary.isSame) {
      return { text: '文本无改动', type: 'same' };
    }
    const parts: string[] = [];
    if (summary.addedChars > 0) parts.push(`+${summary.addedChars}`);
    if (summary.deletedChars > 0) parts.push(`-${summary.deletedChars}`);
    return { text: parts.join(' / '), type: 'diff' };
  }

  return {
    historyDialogOpen,
    historyLoading,
    historyError,
    historyList,
    historyLoaded,
    historyVersionTarget,
    historyVersion,
    historyVersionLoading,
    historyVersionError,
    historyVersionId,
    openHistoryVersion,
    closeHistoryVersion,
    loadHistoryVersion,
    openHistoryDialog,
    loadHistory,
    formatHistoryDate,
    isCurrentHistory,
    formatHistoryVersion,
    getHistoryTitle,
    formatHistoryHtml,
    getHistoryDiffHtml,
    getHistoryDiffBadge,
    getHistoryImages,
  };
}
