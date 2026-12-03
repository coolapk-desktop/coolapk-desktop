import { showToast } from './toast';

export const GIFT_CLAIMED_EVENT = 'coolapk:gift-claimed';

export function giftDocId(gift: Record<string, unknown>): string {
  const id = String(gift.docId ?? gift.id ?? gift.entityId ?? '').trim();
  return /^[1-9]\d*$/.test(id) ? id : '';
}

export function giftWasClaimed(gift: Record<string, unknown>): boolean {
  return Number(gift.isGet ?? gift.is_get ?? 0) === 1;
}

export function parseGiftCount(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 0 ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) return Number.parseInt(trimmed, 10);
  }
  return null;
}

export function getGiftStock(gift: Record<string, unknown>): { total: number; used: number; remaining: number; percent: number } | null {
  const total = parseGiftCount(gift.totalCount ?? gift.total_count);
  const used = parseGiftCount(gift.useCount ?? gift.use_count);
  if (total === null || used === null) return null;
  const remaining = Math.max(total - used, 0);
  const percent = total > 0 ? Math.min(100, Math.max(0, Math.round((remaining / total) * 100))) : 0;
  return { total, used, remaining, percent };
}

export function extractClaimedGiftCode(data: unknown): string {
  if (typeof data === 'string') return data.trim();
  if (data && typeof data === 'object') {
    const record = data as Record<string, unknown>;
    for (const key of ['gift_data', 'giftData', 'code', 'gift']) {
      if (typeof record[key] === 'string' && record[key].trim()) return record[key].trim();
    }
  }
  return '';
}

export async function copyGiftCode(code: string) {
  try {
    await navigator.clipboard.writeText(code);
    showToast('已复制兑换码', 'success');
  } catch {
    showToast('复制失败，可选中兑换码手动复制', 'error');
  }
}
