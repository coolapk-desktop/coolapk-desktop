import { getUserUid, normalizeUserUid } from './userRoute';

/** 主页动态与卡片作者使用同一个 UID 解析规则，保留缺少有效作者 UID 的条目。 */
export function filterUserOwnedFeeds<T>(items: T[], uid: string): T[] {
  const targetUid = normalizeUserUid(uid);
  if (!targetUid) return items;
  return items.filter((item) => {
    const authorUid = getUserUid(item);
    return !authorUid || authorUid === targetUid;
  });
}
