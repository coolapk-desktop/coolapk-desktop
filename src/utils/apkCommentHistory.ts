import { formatFeedInteractionDate } from './feedInteractions';
import { htmlToPlainText } from './htmlText';
import { getAppEntityRoute } from './searchEntities';

export interface ApkCommentHistoryItem {
  id: string;
  appRoute: string | null;
  appTitle: string;
  message: string;
  dateline: unknown;
  time: string;
}

export function normalizeApkCommentHistory(item: unknown): ApkCommentHistoryItem | null {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const row = item as Record<string, unknown>;
  const id = String(row.id ?? row.entityId ?? '');
  if (!/^[1-9]\d*$/.test(id) || /^card/i.test(String(row.entityType ?? row.entity_type ?? ''))) return null;
  const appSource = row.apk ?? row.app ?? row.targetRow ?? row.apkInfo ?? row.appInfo;
  const app = appSource && typeof appSource === 'object' ? appSource as Record<string, unknown> : {};
  const packageName = app.packageName || app.apk_name || row.packageName || row.apk_name;
  // 优先使用评论里关联的应用信息，动态 ID 只作为评论标识。
  const appRoute = getAppEntityRoute({ ...app, packageName }) ?? getAppEntityRoute(row);
  const dateline = row.dateline ?? row.created_at;
  return {
    id,
    appRoute,
    appTitle: String(app.title || app.appName || row.appName || row.apkTitle || row.apk_title || row.targetTitle || '应用详情'),
    message: htmlToPlainText(String(row.message ?? row.content ?? ''), true),
    dateline,
    time: formatFeedInteractionDate(dateline),
  };
}
