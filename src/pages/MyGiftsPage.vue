<template>
  <div v-pull-refresh="{ refresh, disabled: !canLoad || loading }" class="my-gifts-page custom-scrollbar" data-resource-scroll-root>
    <header class="my-gifts-header">
      <h1>{{ title }}</h1>
      <div class="gift-header-actions">
        <RouterLink :to="publicCatalog ? '/my-gifts' : '/gifts'">{{ publicCatalog ? '我的礼包' : '礼包中心' }}</RouterLink>
        <AppButton v-if="canLoad" variant="secondary" size="sm" icon="fas fa-rotate-right" :disabled="loading" @click="refresh">刷新</AppButton>
      </div>
    </header>
    <DemoLoginState v-if="auth.isWebDemo && !canLoad" />
    <div v-else-if="!canLoad" class="my-gifts-login">
      <EmptyState title="登录后查看我的礼包" />
      <AppButton size="sm" @click="auth.openLoginModal()">登录</AppButton>
    </div>
    <LoadingState v-else-if="loading && !gifts.length" :text="`正在加载${title}…`" />
    <ErrorState v-else-if="error && !gifts.length" :title="`无法读取${title}`" :message="error" @retry="refresh" />
    <EmptyState v-else-if="!gifts.length" :title="publicCatalog ? '暂无游戏礼包' : '暂无已领取礼包'" />
    <div v-else class="my-gift-list">
      <article v-for="gift in gifts" :key="gift.id" class="my-gift-card">
        <div class="my-gift-heading">
          <AppImage v-if="gift.logo" :src="gift.logo" class="my-gift-logo" alt="" fit="cover" />
          <div>
            <h2>{{ gift.title }}</h2>
            <RouterLink v-if="gift.appRoute" :to="gift.appRoute">{{ gift.appTitle || '查看应用' }}</RouterLink>
            <span v-else-if="gift.appTitle">{{ gift.appTitle }}</span>
          </div>
          <AppButton v-if="!publicCatalog && giftDocId(gift.source)" class="gift-remove" variant="ghost" size="sm" icon="fas fa-trash-can" aria-label="移除礼包记录" title="移除礼包记录" :disabled="Boolean(giftRemoval)" @click="removeGift(gift)" />
        </div>
        <div v-if="publicCatalog && gift.remaining !== null" class="gift-stock">
          {{ gift.remaining ? `剩余 ${gift.remaining} 份` : '已领完' }}
        </div>
        <div v-if="!publicCatalog && gift.code" class="my-gift-code">
          <code>{{ gift.code }}</code>
          <AppButton variant="secondary" size="sm" icon="far fa-copy" @click="copyGiftCode(gift.code)">复制兑换码</AppButton>
        </div>
        <details v-if="gift.instructions" class="my-gift-instructions">
          <summary>使用说明</summary>
          <p>{{ gift.instructions }}</p>
        </details>
        <div v-if="publicCatalog" class="gift-catalog-actions">
          <GiftClaimButton :gift="gift.source" :title="gift.title" :remaining="gift.remaining" @claimed="markGiftClaimed(gift)" />
        </div>
      </article>
      <p v-if="error" role="alert" class="my-gift-error">{{ error }}</p>
      <div v-if="hasMore" class="my-gifts-more">
        <AppButton variant="secondary" size="sm" :loading="loading" @click="load">{{ error ? '重试' : '加载更多' }}</AppButton>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { CoolapkTauriAPI } from '../api/coolapk';
import { vPullRefresh } from '../directives/pullRefresh';
import { useAuthStore } from '../stores/auth';
import { getErrorMessage } from '../utils/errors';
import { requestConfirmation } from '../utils/confirm';
import { htmlToPlainText } from '../utils/htmlText';
import { copyGiftCode, giftDocId, GIFT_CLAIMED_EVENT } from '../utils/gameGifts';
import { showToast } from '../utils/toast';
import GiftClaimButton from '../components/app/GiftClaimButton.vue';
import AppButton from '../components/common/AppButton.vue';
import AppImage from '../components/common/AppImage.vue';
import DemoLoginState from '../components/common/DemoLoginState.vue';
import EmptyState from '../components/common/EmptyState.vue';
import ErrorState from '../components/common/ErrorState.vue';
import LoadingState from '../components/common/LoadingState.vue';

const auth = useAuthStore();
const props = withDefaults(defineProps<{ publicCatalog?: boolean }>(), { publicCatalog: false });
const accountUid = computed(() => auth.isLoggedIn ? String(auth.user?.uid || '') : '');
const canLoad = computed(() => props.publicCatalog || Boolean(accountUid.value));
const title = computed(() => props.publicCatalog ? '游戏礼包中心' : '我的礼包');
type Gift = { id: string; title: string; appTitle: string; appRoute: string; logo: string; code: string; instructions: string; remaining: number | null; source: Record<string, unknown> };
const gifts = ref<Gift[]>([]);
const loading = ref(false);
const hasMore = ref(true);
const error = ref('');
const giftRemoval = ref<symbol | null>(null);
let firstItem = '', lastItem = '', page = 1, revision = 0;

function normalize(row: Record<string, unknown>): Gift | null {
  if (!row || typeof row !== 'object') return null;
  const id = String(row.id ?? row.entityId ?? '');
  if (!id) return null;
  const appPackage = String(row.apk_name ?? row.apkName ?? row.packageName ?? '').trim();
  const instructions = [...new Set([row.giftIntro, row.giftUseable, row.description, row.content]
    .filter(value => typeof value === 'string')
    .map(value => htmlToPlainText(String(value), true).trim())
    .filter(Boolean))].join('\n\n');
  const total = Number(row.totalCount ?? row.total_count ?? NaN);
  const used = Number(row.useCount ?? row.use_count ?? NaN);
  return {
    id,
    title: String(row.title || '游戏礼包'),
    appTitle: String(row.apk_title ?? row.apkTitle ?? ''),
    appRoute: /^[a-z0-9_]+(?:\.[a-z0-9_]+)+$/i.test(appPackage) ? '/app/' + appPackage : '',
    logo: String(row.apk_logo ?? row.apkLogo ?? row.logo ?? ''),
    code: String(row.gift_data ?? row.giftData ?? '').trim(),
    instructions,
    remaining: Number.isInteger(total) && Number.isInteger(used) && total >= 0 && used >= 0 ? Math.max(total - used, 0) : null,
    source: row,
  };
}

async function load() {
  const owner = accountUid.value;
  if (!canLoad.value || loading.value || !hasMore.value) return;
  const request = revision;
  loading.value = true;
  error.value = '';
  try {
    const response = props.publicCatalog
      ? await CoolapkTauriAPI.getApkGiftList(null, page, firstItem, lastItem)
      : await CoolapkTauriAPI.getMyGiftList(owner, page, firstItem, lastItem);
    if (request !== revision || accountUid.value !== owner) return;
    if (response?.code !== 200 || !Array.isArray(response.data)) throw new Error(response?.message || '礼包数据格式不正确');
    const items = response.data.map(normalize).filter((gift: Gift | null): gift is Gift => gift !== null);
    const next = items.at(-1)?.id || '';
    hasMore.value = Boolean(next && next !== lastItem);
    firstItem ||= items[0]?.id || '';
    lastItem = next;
    const merged = new Map(gifts.value.map(gift => [gift.id, gift]));
    for (const gift of items) merged.set(gift.id, gift);
    gifts.value = [...merged.values()];
    page++;
  } catch (failure) {
    if (request === revision) error.value = getErrorMessage(failure, `加载${title.value}失败`);
  } finally {
    if (request === revision) loading.value = false;
  }
}

async function refresh() {
  // 换号时立即移除旧账号的兑换码，并使它尚未结束的分页失效。
  revision++;
  gifts.value = [];
  page = 1;
  firstItem = lastItem = '';
  loading.value = false;
  hasMore.value = true;
  error.value = '';
  await load();
}

function markGiftClaimed(gift: Gift) {
  gift.source.isGet = 1;
  if (gift.remaining != null && gift.remaining > 0) gift.remaining--;
}

async function removeGift(gift: Gift) {
  const uid = accountUid.value;
  const docId = giftDocId(gift.source);
  if (!uid || !docId || giftRemoval.value) return;
  const mutation = Symbol();
  giftRemoval.value = mutation;
  const isCurrent = () => giftRemoval.value === mutation && accountUid.value === uid;
  try {
    const confirmed = await requestConfirmation({ title: '移除礼包记录', message: `从我的礼包中移除「${gift.title}」？`, confirmText: '移除', danger: true });
    if (!confirmed || !isCurrent()) return;
    const code = gift.source.gift_data ?? gift.source.giftData;
    const result = await CoolapkTauriAPI.deleteMyGift(docId, typeof code === 'string' ? code : undefined, uid);
    if (!isCurrent()) return;
    if (result?.code !== 200) throw new Error(result?.message || '移除礼包记录失败');
    showToast('已移除礼包记录', 'success');
    // 重新取得服务端游标，避免已删除的记录继续作为下一页的起点。
    await refresh();
  } catch (failure) {
    if (isCurrent()) showToast(getErrorMessage(failure, '移除礼包记录失败'), 'error');
  } finally {
    if (giftRemoval.value === mutation) giftRemoval.value = null;
  }
}

function refreshAfterClaim(event: Event) {
  if (!props.publicCatalog && accountUid.value && (event as CustomEvent<string>).detail === accountUid.value) void refresh();
}
watch([accountUid, () => props.publicCatalog], () => { giftRemoval.value = null; void refresh(); }, { immediate: true });
onMounted(() => window.addEventListener(GIFT_CLAIMED_EVENT, refreshAfterClaim));
onBeforeUnmount(() => { revision++; giftRemoval.value = null; window.removeEventListener(GIFT_CLAIMED_EVENT, refreshAfterClaim); });
</script>

<style scoped>
.my-gifts-page { height: 100%; overflow-y: auto; padding: var(--space-4); }
.my-gifts-header, .my-gift-list, .my-gifts-login { max-width: 760px; margin: 0 auto; }
.my-gifts-header { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin-bottom: var(--space-4); }
.gift-header-actions { display: flex; align-items: center; gap: 12px; }
.gift-header-actions a { color: var(--brand-primary); }
.gift-stock { color: var(--text-secondary); font-size: var(--font-size-sub); }
.gift-catalog-actions { display: flex; justify-content: flex-end; }
.my-gifts-header h1 { margin: 0; font-size: var(--font-size-title-lg); }
.my-gifts-login, .my-gifts-more { text-align: center; }
.my-gift-list { display: grid; gap: 12px; }
.my-gift-card { display: grid; gap: 10px; padding: 14px; border: 1px solid var(--border); border-radius: var(--radius-card); background: var(--surface); }
.my-gift-heading, .my-gift-code { display: flex; align-items: center; gap: 10px; }
.my-gift-heading > div { min-width: 0; overflow-wrap: anywhere; }
.gift-remove { flex: 0 0 auto; min-width: 40px; min-height: 40px; margin-left: auto; }
.my-gift-heading h2 { font-size: var(--font-size-body); margin: 0 0 3px; }
.my-gift-heading a { color: var(--brand-primary); }
.my-gift-logo { flex: 0 0 40px; width: 40px; height: 40px; border-radius: 8px; overflow: hidden; }
.my-gift-code { flex-wrap: wrap; }
.my-gift-code code { flex: 1 1 130px; min-width: 0; padding: 8px; background: var(--background); border-radius: 6px; overflow-wrap: anywhere; user-select: text; }
.my-gift-instructions summary { cursor: pointer; color: var(--text-secondary); }
.my-gift-instructions p { margin: 8px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.my-gift-error { color: var(--danger); }
@media (max-width: 720px) {
  .my-gifts-header h1 { display: none; }
  .gift-header-actions { width: 100%; justify-content: space-between; }
}
</style>
