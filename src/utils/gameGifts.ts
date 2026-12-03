import { showToast } from './toast';

export const GIFT_CLAIMED_EVENT = 'coolapk:gift-claimed';

export function giftDocId(gift: Record<string, unknown>): string {
  const id = String(gift.docId ?? gift.id ?? gift.entityId ?? '').trim();
  return /^[1-9]\d*$/.test(id) ? id : '';
}

export function giftWasClaimed(gift: Record<string, unknown>): boolean {
  return Number(gift.isGet ?? gift.is_get ?? 0) === 1;
}

export async function copyGiftCode(code: string) {
  try {
    await navigator.clipboard.writeText(code);
    showToast('已复制兑换码', 'success');
  } catch {
    showToast('复制失败，可选中兑换码手动复制', 'error');
  }
}
