import { CoolapkTauriAPI } from '../api/coolapk';
import { getFeedDetailMessage } from './feedContent';
import { logDiagnostic, summarizeDiagnosticError } from './diagnosticLogger';

const MAX_CONCURRENT_REQUESTS = 3;

type QueueTask = {
  run: () => Promise<void>;
};

const fullTextCache = new Map<string, string>();
const fullDetailCache = new Map<string, Record<string, unknown>>();
const pendingRequests = new Map<string, Promise<string>>();
// 写后失效的代次：动态被编辑/删除后在途请求不得把旧正文回写到缓存。
const invalidationEpoch = new Map<string, number>();
const requestQueue: QueueTask[] = [];
let activeRequestCount = 0;

function runNextRequests() {
  while (activeRequestCount < MAX_CONCURRENT_REQUESTS && requestQueue.length > 0) {
    const task = requestQueue.shift();
    if (!task) return;
    activeRequestCount += 1;
    void task.run().finally(() => {
      activeRequestCount -= 1;
      runNextRequests();
    });
  }
}

function enqueueRequest<T>(loader: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    requestQueue.push({
      run: async () => {
        try {
          resolve(await loader());
        } catch (error) {
          reject(error);
        }
      },
    });
    runNextRequests();
  });
}

// 通知自动补摘要只共享并发限制。登录详情会写入浏览历史，游客结果也不能替代点击时的访问检查。
export function loadPublicFeedText(feedId: string): Promise<string> {
  return enqueueRequest(async () => {
    const response = await CoolapkTauriAPI.getPublicFeedDetail(feedId);
    return getFeedDetailMessage(response?.data);
  });
}

/**
 * 用户主动展开正文时读取完整内容，并复用详情接口的网页兜底。同一条动态的并发调用共享请求，
 * 完成后保存在当前应用会话中，避免重复访问详情接口。
 */
export function loadFeedFullText(feedId: string | number): Promise<string> {
  const key = String(feedId).trim();
  if (!key) return Promise.reject(new Error('动态编号为空'));

  const cached = fullTextCache.get(key);
  if (cached) {
    logDiagnostic('info', 'feed_full_text', 'cache_hit', `feed_id=${key}`);
    return Promise.resolve(cached);
  }

  const pending = pendingRequests.get(key);
  if (pending) {
    logDiagnostic('info', 'feed_full_text', 'request_joined', `feed_id=${key}`);
    return pending;
  }

  const epoch = invalidationEpoch.get(key) || 0;
  const request = enqueueRequest(async () => {
    const started = Date.now();
    logDiagnostic('info', 'feed_full_text', 'request_started', `feed_id=${key}`);
    try {
      const response: any = await CoolapkTauriAPI.getFeedDetail(key);
      const detail = response?.data && typeof response.data === 'object' && !Array.isArray(response.data)
        ? (response.data as Record<string, unknown>)
        : null;
      const message = getFeedDetailMessage(response?.data);
      if (!message) throw new Error('动态详情没有返回完整正文');
      // 请求期间动态被编辑或删除时不再回写，避免缓存旧正文。
      if ((invalidationEpoch.get(key) || 0) === epoch) {
        fullTextCache.set(key, message);
        if (detail) fullDetailCache.set(key, detail);
      }
      logDiagnostic('info', 'feed_full_text', 'request_succeeded', `feed_id=${key} elapsed_ms=${Date.now() - started} length=${message.length}`);
      return message;
    } catch (error) {
      logDiagnostic('warn', 'feed_full_text', 'request_failed', `feed_id=${key} elapsed_ms=${Date.now() - started} reason=${summarizeDiagnosticError(error)}`);
      throw error;
    }
  });
  pendingRequests.set(key, request);
  void request.then(
    () => pendingRequests.delete(key),
    () => pendingRequests.delete(key)
  );
  return request;
}

export function getCachedFeedFullText(feedId: string | number): string {
  return fullTextCache.get(String(feedId).trim()) || '';
}

export function getCachedFeedFullDetail(feedId: string | number): Record<string, unknown> | null {
  return fullDetailCache.get(String(feedId).trim()) || null;
}

/**
 * 动态正文被编辑或删除后立即失效该条缓存（写后失效）。
 * 只做写后失效：缓存命中时再比对 lastupdate 需要额外请求，展开正文时成本更高，
 * 而编辑/删除都会经过 updateFeed / deleteFeed，写侧失效已能覆盖陈旧正文。
 */
export function invalidateFeedFullText(feedId: string | number | undefined | null) {
  const key = String(feedId ?? '').trim();
  if (!key) return;
  invalidationEpoch.set(key, (invalidationEpoch.get(key) || 0) + 1);
  fullTextCache.delete(key);
  fullDetailCache.delete(key);
  // 放弃在途请求的共享入口，下次展开会重新拉取最新正文。
  pendingRequests.delete(key);
  logDiagnostic('info', 'feed_full_text', 'cache_invalidated', `feed_id=${key}`);
}

/** 仅供测试或账号上下文重置时清空内存正文缓存。 */
export function clearFeedFullTextCache() {
  fullTextCache.clear();
  fullDetailCache.clear();
  pendingRequests.clear();
  requestQueue.splice(0, requestQueue.length);
}

/** 仅用于验证全文请求没有超过并发上限。 */
export function getFeedFullTextRequestStats() {
  return {
    active: activeRequestCount,
    queued: requestQueue.length,
  };
}
