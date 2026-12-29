import { computed, ref, watch, type Ref } from 'vue';
import type { FeedItem } from '../../../types/feed';
import { CoolapkTauriAPI } from '../../../api/coolapk';
import { useAuthStore } from '../../../stores/auth';
import { getSecondHandRecoveryConfigId } from '../../../utils/secondHandPublish';
import { requestConfirmation } from '../../../utils/confirm';
import { showToast } from '../../../utils/toast';
import { getErrorMessage } from '../../../utils/errors';

export interface UseFeedCardSecondHandOptions {
  feed: () => FeedItem;
  isMyFeed: Ref<boolean>;
  canEditFeed: Ref<boolean>;
  closeMoreMenu: () => void;
}

export function useFeedCardSecondHand(options: UseFeedCardSecondHandOptions) {
  const authStore = useAuthStore();

  const secondHandInfo = computed<Record<string, any> | null>(() => {
    const feed = options.feed() as any;
    const raw = feed.ershou_info || feed.ershouInfo || feed.second_hand_info || feed.secondHandInfo;
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
    if (typeof raw !== 'string') return null;
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  });

  const secondHandLink = computed(() => {
    const rawUrl = secondHandInfo.value?.link_url || secondHandInfo.value?.linkUrl || secondHandInfo.value?.url || secondHandInfo.value?.link;
    const url = String(rawUrl || '').trim();
    return /^https?:\/\//i.test(url) ? url : '';
  });

  const secondHandRecoveryConfigId = computed(() => (
    secondHandInfo.value ? getSecondHandRecoveryConfigId(secondHandInfo.value) : ''
  ));

  const secondHandPrice = computed(() => {
    const info = secondHandInfo.value;
    if (!info) return '';
    if (Number(info.is_face_deal) === 1) return '价格面议';
    const rawPrice = info.product_price;
    if (typeof rawPrice !== 'string' && typeof rawPrice !== 'number') return '';
    const price = String(rawPrice).trim();
    return price ? `¥${price}` : '';
  });

  const secondHandClosed = computed(() => (
    Number(secondHandInfo.value?.ershou_status ?? secondHandInfo.value?.ershouStatus) < 0
  ));

  const secondHandPriceOpen = ref(false);
  const secondHandClosing = ref(false);

  watch([() => options.feed().id, () => authStore.user?.uid], () => {
    secondHandPriceOpen.value = false;
  });

  function openSecondHandPrice() {
    if (!options.isMyFeed.value || !options.canEditFeed.value || secondHandClosed.value) return;
    secondHandPriceOpen.value = true;
    options.closeMoreMenu();
  }

  function applySecondHandUpdate(data: unknown, fallback: Record<string, unknown>) {
    const returned = data as Record<string, any> | null;
    const info = returned?.ershou_info || returned?.ershouInfo || returned?.second_hand_info || returned?.secondHandInfo;
    const updated = info && typeof info === 'object' && !Array.isArray(info) ? info : {};
    Object.assign(options.feed(), { ershou_info: { ...secondHandInfo.value, ...fallback, ...updated } });
  }

  function applySecondHandPrice(data: unknown, price: string, priceType: number) {
    if (!options.isMyFeed.value) return;
    applySecondHandUpdate(data, {
      product_price: priceType === 3 ? '' : price,
      is_face_deal: priceType === 3 ? 1 : 0,
      exchange_price_type: priceType,
    });
    showToast('价格已更新', 'success');
  }

  async function closeSecondHandTrade() {
    if (!options.isMyFeed.value || secondHandClosed.value || secondHandClosing.value) return;
    const id = String(options.feed().id);
    const uid = String(authStore.user?.uid);
    secondHandClosing.value = true;
    options.closeMoreMenu();
    try {
      const confirmed = await requestConfirmation({
        title: '结束交易',
        message: '结束后无法重新开启这笔交易。',
        confirmText: '结束交易',
        danger: true,
      });
      if (!confirmed || id !== String(options.feed().id) || uid !== String(authStore.user?.uid)) return;
      const response = await CoolapkTauriAPI.closeSecondHandListing(id);
      if (response?.code !== 200) throw new Error(response?.message || '结束交易失败');
      if (id !== String(options.feed().id)) return;
      applySecondHandUpdate(response.data, { ershou_status: -1 });
      showToast('交易已结束', 'success');
    } catch (error) {
      showToast(getErrorMessage(error, '结束交易失败'), 'error');
    } finally {
      secondHandClosing.value = false;
    }
  }

  const secondHandLinkSource = computed(() => (
    String(secondHandInfo.value?.link_source || secondHandInfo.value?.linkSource || '闲鱼').trim() || '闲鱼'
  ));

  function openSecondHandLink() {
    if (secondHandLink.value) void CoolapkTauriAPI.openUrl(secondHandLink.value, 'internal');
  }

  return {
    secondHandInfo,
    secondHandLink,
    secondHandRecoveryConfigId,
    secondHandPrice,
    secondHandClosed,
    secondHandPriceOpen,
    secondHandClosing,
    secondHandLinkSource,
    openSecondHandPrice,
    applySecondHandPrice,
    closeSecondHandTrade,
    openSecondHandLink,
  };
}
