<template>
  <div v-pull-refresh="{ refresh, disabled: !canLoad || loading }" class="my-gifts-page custom-scrollbar" :class="{ 'is-embedded': embedded }" data-resource-scroll-root :data-reading-scroll="!embedded ? '' : undefined">
    <div class="my-gifts-shell">
      <header class="my-gifts-header" :class="{ 'is-embedded-header': embedded }">
        <div v-if="!embedded" class="my-gifts-title-group">
          <h1>{{ title }}</h1>
          <nav class="gift-mode-switch" aria-label="礼包视图切换">
            <RouterLink to="/gifts" class="gift-mode-pill" :class="{ 'is-active': publicCatalog }">
              <i class="fas fa-gift" aria-hidden="true"></i>
              <span>礼包中心</span>
            </RouterLink>
            <RouterLink to="/my-gifts" class="gift-mode-pill" :class="{ 'is-active': !publicCatalog }">
              <i class="fas fa-ticket" aria-hidden="true"></i>
              <span>我的礼包</span>
            </RouterLink>
          </nav>
        </div>
        <div class="gift-header-actions">
          <RouterLink v-if="embedded" to="/gifts" class="gift-embedded-link">
            <i class="fas fa-gift" aria-hidden="true"></i>
            <span>前往礼包中心</span>
            <i class="fas fa-chevron-right" aria-hidden="true"></i>
          </RouterLink>
          <AppButton v-if="canLoad" variant="secondary" size="sm" icon="fas fa-rotate-right" :disabled="loading" @click="refresh">刷新</AppButton>
        </div>
      </header>

      <DemoLoginState v-if="auth.isWebDemo && !canLoad" />
      <div v-else-if="!canLoad" class="my-gifts-login">
        <EmptyState title="登录后查看我的礼包" description="已领取的游戏礼包兑换码将同步保存在这里" />
        <AppButton size="sm" @click="auth.openLoginModal()">立即登录</AppButton>
      </div>
      <LoadingState v-else-if="loading && !gifts.length" :text="`正在加载${title}…`" />
      <ErrorState v-else-if="error && !gifts.length" :title="`无法读取${title}`" :message="error" @retry="refresh" />
      <EmptyState
        v-else-if="!gifts.length"
        :title="publicCatalog ? '暂无游戏礼包' : '暂无已领取礼包'"
        :description="publicCatalog ? '当前没有开放领取的游戏礼包，稍后再来看看' : '在礼包中心或游戏详情页领取后，兑换码会显示在这里'"
      />

      <div v-else class="my-gift-list">
        <article v-for="gift in gifts" :key="gift.id" class="my-gift-card">
          <div class="my-gift-heading">
            <AppImage v-if="gift.logo" :src="gift.logo" class="my-gift-logo" alt="" fit="cover" />
            <div v-else class="my-gift-logo-fallback" aria-hidden="true">
              <i class="fas fa-gift"></i>
            </div>

            <div class="my-gift-meta">
              <h2 class="my-gift-title">{{ gift.title }}</h2>
              <div class="my-gift-subrow">
                <RouterLink v-if="gift.appRoute" class="my-gift-app-link" :to="gift.appRoute">
                  <span>{{ gift.appTitle || '查看应用' }}</span>
                  <i class="fas fa-chevron-right" aria-hidden="true"></i>
                </RouterLink>
                <span v-else-if="gift.appTitle" class="my-gift-app-name">{{ gift.appTitle }}</span>
                <time v-if="gift.time" class="my-gift-time">{{ gift.time }}</time>
              </div>
            </div>

            <div class="my-gift-trailing">
              <GiftClaimButton
                v-if="publicCatalog"
                :gift="gift.source"
                :title="gift.title"
                :remaining="gift.stock?.remaining ?? null"
                @claimed="markGiftClaimed(gift)"
              />
              <AppButton
                v-else-if="giftDocId(gift.source)"
                class="gift-remove"
                variant="ghost"
                size="sm"
                icon="fas fa-trash-can"
                aria-label="移除礼包记录"
                title="移除礼包记录"
                :disabled="Boolean(giftRemoval)"
                @click="removeGift(gift)"
              />
            </div>
          </div>

          <div v-if="publicCatalog && gift.stock" class="gift-stock-row">
            <div class="gift-stock-track" aria-hidden="true">
              <span
                class="gift-stock-fill"
                :class="{ 'is-low': gift.stock.remaining > 0 && gift.stock.remaining <= 10, 'is-empty': gift.stock.remaining === 0 }"
                :style="{ width: `${gift.stock.percent}%` }"
              ></span>
            </div>
            <span
              class="gift-stock-label"
              :class="{ 'is-low': gift.stock.remaining > 0 && gift.stock.remaining <= 10, 'is-empty': gift.stock.remaining === 0 }"
            >
              {{ gift.stock.remaining ? `剩余 ${gift.stock.remaining} 份` : '已领完' }}
            </span>
          </div>

          <div v-if="!publicCatalog && gift.code" class="my-gift-code">
            <code class="my-gift-code-value">{{ gift.code }}</code>
            <AppButton variant="secondary" size="sm" icon="far fa-copy" @click="copyGiftCode(gift.code)">复制兑换码</AppButton>
          </div>

          <details v-if="gift.instructions" class="my-gift-instructions">
            <summary>
              <span>使用说明</span>
              <i class="fas fa-chevron-down summary-chevron" aria-hidden="true"></i>
            </summary>
            <p>{{ gift.instructions }}</p>
          </details>
        </article>

        <p v-if="error" role="alert" class="my-gift-error">{{ error }}</p>
        <div v-if="hasMore" class="my-gifts-more">
          <AppButton variant="secondary" size="sm" :loading="loading" @click="load">{{ error ? '重试' : '加载更多' }}</AppButton>
        </div>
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
import { formatFeedInteractionDate } from '../utils/feedInteractions';
import { htmlToPlainText } from '../utils/htmlText';
import { copyGiftCode, getGiftStock, giftDocId, GIFT_CLAIMED_EVENT } from '../utils/gameGifts';
import { showToast } from '../utils/toast';
import GiftClaimButton from '../components/app/GiftClaimButton.vue';
import AppButton from '../components/common/AppButton.vue';
import AppImage from '../components/common/AppImage.vue';
import DemoLoginState from '../components/common/DemoLoginState.vue';
import EmptyState from '../components/common/EmptyState.vue';
import ErrorState from '../components/common/ErrorState.vue';
import LoadingState from '../components/common/LoadingState.vue';

const auth = useAuthStore();
const props = withDefaults(defineProps<{ publicCatalog?: boolean; embedded?: boolean }>(), { publicCatalog: false, embedded: false });
const accountUid = computed(() => auth.isLoggedIn ? String(auth.user?.uid || '') : '');
const canLoad = computed(() => props.publicCatalog || Boolean(accountUid.value));
const title = computed(() => props.publicCatalog ? '游戏礼包中心' : '我的礼包');

type GiftStock = { total: number; used: number; remaining: number; percent: number };
type Gift = {
  id: string;
  title: string;
  appTitle: string;
  appRoute: string;
  logo: string;
  code: string;
  time: string;
  instructions: string;
  stock: GiftStock | null;
  source: Record<string, unknown>;
};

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
  const appPackage = String(row.apk_name ?? row.apkName ?? row.apkname ?? row.packageName ?? '').trim();
  const instructions = [...new Set([row.giftIntro, row.giftUseable, row.description, row.content]
    .filter(value => typeof value === 'string')
    .map(value => htmlToPlainText(String(value), true).trim())
    .filter(Boolean))].join('\n\n');
  return {
    id,
    title: String(row.title || '游戏礼包'),
    appTitle: String(row.apk_title ?? row.apkTitle ?? ''),
    appRoute: /^[a-z0-9_]+(?:\.[a-z0-9_]+)+$/i.test(appPackage) ? '/app/' + appPackage : '',
    logo: String(row.apk_logo ?? row.apkLogo ?? row.logo ?? ''),
    code: String(row.gift_data ?? row.giftData ?? '').trim(),
    time: formatFeedInteractionDate(row.dateline ?? row.created_at),
    instructions,
    stock: getGiftStock(row),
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
    const merged = new Map(gifts.value.map(gift => [gift.id, gift]));
    const beforeSize = merged.size;
    for (const gift of items) merged.set(gift.id, gift);
    const added = merged.size - beforeSize;
    const next = items.at(-1)?.id || '';
    hasMore.value = added > 0 && Boolean(next && next !== lastItem);
    firstItem ||= items[0]?.id || '';
    lastItem = next;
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
  if (gift.stock && gift.stock.remaining > 0) {
    const remaining = gift.stock.remaining - 1;
    const used = gift.stock.used + 1;
    const percent = gift.stock.total > 0 ? Math.min(100, Math.max(0, Math.round((remaining / gift.stock.total) * 100))) : 0;
    gift.stock = { ...gift.stock, used, remaining, percent };
  }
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
.my-gifts-page {
  height: 100%;
  overflow-y: auto;
  padding: var(--space-5);
  box-sizing: border-box;
  background: var(--background-secondary);
}

.my-gifts-page.is-embedded {
  height: auto;
  overflow: visible;
  padding: var(--space-4) var(--space-5) var(--space-6);
  background: transparent;
}

.my-gifts-shell {
  max-width: var(--feed-max-width);
  margin: 0 auto;
}

.my-gifts-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: var(--space-4);
}

.my-gifts-header.is-embedded-header {
  justify-content: flex-end;
  margin-bottom: var(--space-3);
}

.my-gifts-title-group {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 14px;
}

.my-gifts-header h1 {
  margin: 0;
  font-size: var(--font-size-title-md);
  font-weight: var(--font-weight-bold);
  color: var(--text-primary);
}

.gift-mode-switch {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px;
  border-radius: var(--radius-pill);
  background: var(--surface);
  border: 1px solid var(--border-light, var(--border));
}

.gift-mode-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 30px;
  padding: 0 12px;
  border-radius: var(--radius-pill);
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 500;
  text-decoration: none;
  white-space: nowrap;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}

.gift-mode-pill:hover {
  color: var(--text-primary);
  background: var(--surface-hover);
}

.gift-mode-pill.is-active {
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-weight: 600;
}

.gift-header-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.gift-embedded-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 0 12px;
  border-radius: var(--radius-pill);
  background: var(--surface);
  border: 1px solid var(--border-light, var(--border));
  color: var(--brand-primary);
  font-size: 13px;
  font-weight: 500;
  text-decoration: none;
  transition: border-color var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default);
}

.gift-embedded-link:hover {
  border-color: var(--brand-primary);
  background: var(--brand-soft);
}

.gift-embedded-link .fa-chevron-right {
  font-size: 10px;
  opacity: 0.72;
}

.my-gifts-login,
.my-gifts-more {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  text-align: center;
  padding: 12px 0;
}

.my-gift-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.my-gift-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--border-light, var(--border));
  border-radius: 12px;
  background: var(--surface);
  transition: border-color var(--duration-fast) var(--ease-default);
}

.my-gift-card:hover {
  border-color: var(--border);
}

.my-gift-heading {
  display: flex;
  align-items: center;
  gap: 12px;
}

.my-gift-logo {
  flex: 0 0 46px;
  width: 46px;
  height: 46px;
  border-radius: 11px;
  overflow: hidden;
  border: 1px solid var(--border-light, var(--border));
}

.my-gift-logo-fallback {
  flex: 0 0 46px;
  width: 46px;
  height: 46px;
  border-radius: 11px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-size: 18px;
}

.my-gift-meta {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.my-gift-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--text-primary);
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.my-gift-subrow {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 10px;
  font-size: 12.5px;
}

.my-gift-app-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--brand-primary);
  font-weight: 500;
  text-decoration: none;
}

.my-gift-app-link:hover {
  text-decoration: underline;
}

.my-gift-app-link i {
  font-size: 10px;
  opacity: 0.72;
}

.my-gift-app-name,
.my-gift-time {
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
}

.my-gift-trailing {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  margin-left: auto;
}

.gift-remove {
  min-width: 34px;
  min-height: 34px;
  color: var(--text-tertiary);
}

.gift-remove:hover {
  color: var(--danger);
}

.gift-stock-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.gift-stock-track {
  flex: 1;
  height: 5px;
  border-radius: 999px;
  background: var(--surface-hover);
  overflow: hidden;
}

.gift-stock-fill {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--brand-primary);
  transition: width var(--duration-normal) var(--ease-default);
}

.gift-stock-fill.is-low {
  background: #f59e0b;
}

.gift-stock-fill.is-empty {
  background: var(--text-tertiary);
}

.gift-stock-label {
  flex-shrink: 0;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--text-secondary);
}

.gift-stock-label.is-low {
  color: #d97706;
  font-weight: 600;
}

:global([data-theme='dark']) .gift-stock-label.is-low {
  color: #fbbf24;
}

.gift-stock-label.is-empty {
  color: var(--text-tertiary);
}

.my-gift-code {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  padding: 10px 12px;
  border: 1px dashed var(--border);
  border-radius: 10px;
  background: var(--background);
}

.my-gift-code-value {
  flex: 1 1 140px;
  min-width: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--text-primary);
  overflow-wrap: anywhere;
  user-select: text;
}

.my-gift-instructions {
  border-top: 1px solid var(--border-light, var(--border));
  padding-top: 10px;
}

.my-gift-instructions summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  list-style: none;
  cursor: pointer;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-secondary);
  user-select: none;
}

.my-gift-instructions summary::-webkit-details-marker {
  display: none;
}

.my-gift-instructions summary:hover {
  color: var(--text-primary);
}

.summary-chevron {
  font-size: 11px;
  color: var(--text-tertiary);
  transition: transform var(--duration-fast) var(--ease-default);
}

.my-gift-instructions[open] .summary-chevron {
  transform: rotate(180deg);
}

.my-gift-instructions p {
  margin: 8px 0 0;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--background);
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.my-gift-error {
  margin: 0;
  font-size: 13px;
  color: var(--danger);
  text-align: center;
}

@media (max-width: 720px) {
  .my-gifts-page {
    padding: 12px;
  }
  .my-gifts-page.is-embedded {
    padding: 10px 12px 20px;
  }
  .my-gifts-header h1 {
    display: none;
  }
  .my-gifts-header {
    gap: 8px;
  }
  .my-gifts-title-group {
    flex: 1;
  }
  .my-gift-heading {
    flex-wrap: wrap;
  }
}
</style>
