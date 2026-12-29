import { ref, watch } from 'vue';
import { isWebBuild } from '../../../api/runtime';
import { CoolapkTauriAPI } from '../../../api/coolapk';
import { hasFeedMoreSuffix } from '../../../utils/feedContent';
import { logDiagnostic, summarizeDiagnosticError } from '../../../utils/diagnosticLogger';
import { showToast } from '../../../utils/toast';
import { collectReplyIds, mergeReplyDetailItem } from './commentDisplayHelpers';

const MAX_REPLY_DETAIL_CONCURRENCY = 4;

export interface UseCommentReplyDetailsOptions {
  feedId: () => string | number | undefined;
  comments: () => any[];
  pinnedComments: () => any[];
}

export function useCommentReplyDetails(options: UseCommentReplyDetailsOptions) {
  const replyDetails = ref<Record<string, any>>({});
  const requestedReplyDetailIds = new Set<string>();
  const replyDetailQueue: string[] = [];
  let activeReplyDetailRequests = 0;

  function mergeReplyDetail(item: any): any {
    const detail = replyDetails.value[String(item?.id ?? '')];
    return mergeReplyDetailItem(item, detail);
  }

  function pumpReplyDetailQueue() {
    while (activeReplyDetailRequests < MAX_REPLY_DETAIL_CONCURRENCY && replyDetailQueue.length > 0) {
      const replyId = replyDetailQueue.shift();
      if (!replyId) continue;
      activeReplyDetailRequests += 1;
      void CoolapkTauriAPI.getReplyDetail(replyId, { preferLocal: true })
        .then((response: any) => {
          if (!response?.data) return;
          replyDetails.value = {
            ...replyDetails.value,
            [replyId]: response.data,
          };
        })
        .catch(() => {
          // 补充元数据失败不影响评论正文、点赞和回复等主要功能。
        })
        .finally(() => {
          activeReplyDetailRequests -= 1;
          pumpReplyDetailQueue();
        });
    }
  }

  function scheduleReplyDetails(ids: string[]) {
    ids.forEach((id) => {
      if (requestedReplyDetailIds.has(id)) return;
      requestedReplyDetailIds.add(id);
      replyDetailQueue.push(id);
    });
    pumpReplyDetailQueue();
  }

  watch(
    () => isWebBuild ? '' : collectReplyIds([...options.pinnedComments(), ...options.comments()]).join(','),
    (ids) => {
      if (ids) scheduleReplyDetails(collectReplyIds([...options.pinnedComments(), ...options.comments()]));
    },
    { immediate: true },
  );

  function handleCommentMoreClick(e: MouseEvent, comment: any): boolean {
    const anchor = (e.target as HTMLElement).closest('a');
    if (!anchor?.textContent?.trim().includes('查看更多')) return false;
    e.preventDefault();
    e.stopPropagation();
    const replyId = String(comment?.id ?? '').trim();
    const feedId = String(options.feedId() ?? '').trim();
    // 只记录所属动态和评论 ID，便于从用户诊断日志定位原文章，不记录正文。
    logDiagnostic('info', 'comment', 'expand_requested', `feed_id=${feedId} reply_id=${replyId}`);
    if (!replyId) return true;
    // 评论的“查看更多”指向评论 ID，必须读取评论详情，不能作为动态 ID 打开。
    void CoolapkTauriAPI.getReplyDetail(replyId).then((response: any) => {
      const message = response?.data?.message;
      if (typeof message !== 'string' || !message.trim() || hasFeedMoreSuffix(message)) {
        throw new Error('评论详情没有返回完整正文');
      }
      replyDetails.value = {
        ...replyDetails.value,
        [replyId]: { ...replyDetails.value[replyId], ...response.data },
      };
      logDiagnostic('info', 'comment', 'expand_succeeded', `feed_id=${feedId} reply_id=${replyId}`);
    }).catch((error: unknown) => {
      logDiagnostic('warn', 'comment', 'expand_failed', `feed_id=${feedId} reply_id=${replyId} reason=${summarizeDiagnosticError(error)}`);
      showToast('加载完整评论失败，请稍后重试', 'error');
    });
    return true;
  }

  return {
    replyDetails,
    mergeReplyDetail,
    scheduleReplyDetails,
    handleCommentMoreClick,
  };
}
