import type { DiscoveryEntity } from '../types/discovery';
import { normalizeCoolapkRoute } from './coolapkRoute';
import { getFeedRelationRows } from './feedRelations';

export interface HomeBlockedNode {
  id: string;
  title: string;
  url: string;
}

const nodePrefixes: Record<string, number> = {
  apk: 1, app: 1, game: 1, serviceapp: 1, '1': 1,
  tag: 3, topic: 3, '3': 3,
  product: 7, product_phone: 7, phone: 7, '7': 7,
};

export function homeNodeFullId(type: unknown, identifier: unknown): string {
  const raw = String(identifier ?? '').trim();
  const prefix = nodePrefixes[String(type ?? '').trim().toLowerCase()];
  const id = Number(raw);
  if (!prefix || !/^\d+$/.test(raw) || !Number.isSafeInteger(id) || id <= 0) return '';
  // APK 将数码、话题、应用分别映射到固定的 10 亿段。
  return String(prefix * 1_000_000_000 + id % 1_000_000_000);
}

export function normalizeHomeBlockedNode(value: any): HomeBlockedNode | null {
  const id = String(value?.targetFullId ?? value?.target_full_id ?? value?.tid ?? '').trim();
  const title = String(value?.title || value?.name || '').trim();
  if (!/^[137]\d{9}$/.test(id) || !title) return null;
  return { id, title, url: String(value?.url || '') };
}

export function toHomeBlockedCandidate(entity: DiscoveryEntity): HomeBlockedNode | null {
  const rawType = entity.entityType || entity.entityTypeName || entity.entity_type || entity.type;
  const id = homeNodeFullId(rawType, entity.id || entity.entityId);
  const title = String(entity.title || entity.entityTitle || entity.name || '').trim();
  return id && title ? { id, title, url: String(entity.url || '') } : null;
}

export function homeBlockNodeLabel(id: string) {
  return id.startsWith('7') ? '数码' : id.startsWith('3') ? '话题' : '应用';
}

function canonicalNodePath(url: unknown): string {
  return typeof url === 'string' && url ? (normalizeCoolapkRoute(url)?.split('?')[0] || '').replace(/\/$/, '') : '';
}

function inferNodeTypeFromUrl(url: unknown): string {
  const path = canonicalNodePath(url);
  if (/^\/(?:t|topic)\//i.test(path)) return 'topic';
  if (/^\/product\//i.test(path)) return 'product';
  if (/^\/(?:apk|app|game)\//i.test(path)) return 'apk';
  return '';
}

export function matchesHomeBlockedNode(feed: any, ids: ReadonlySet<string>, paths: ReadonlySet<string>): boolean {
  if ((!ids.size && !paths.size) || !feed) return false;
  const nodeId = homeNodeFullId(feed.targetNodeType || feed.target_type || feed.targetType, feed.targetNodeId || feed.targetId || feed.target_id);
  if (ids.has(nodeId) || ids.has(String(feed.targetFullId ?? feed.target_full_id ?? ''))) return true;
  for (const row of [feed.targetRow || feed.target_row, ...getFeedRelationRows(feed)]) {
    if (!row) continue;
    const rawId = row.targetId || row.target_id || row.id || row.entityId;
    const type = row.targetType || row.target_type || row.entityType || row.entity_type || row.entityTypeName;
    const id = homeNodeFullId(type, rawId) || homeNodeFullId(inferNodeTypeFromUrl(row.url), rawId);
    if (ids.has(id) || ids.has(String(row.targetFullId ?? row.target_full_id ?? '')) || paths.has(canonicalNodePath(row.url))) return true;
  }
  return false;
}

export function homeBlockedNodePaths(nodes: HomeBlockedNode[]): Set<string> {
  return new Set(nodes.map(item => canonicalNodePath(item.url)).filter(Boolean));
}
