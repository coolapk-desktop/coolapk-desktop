<template>
  <div v-pull-refresh="{ refresh, disabled: !accountUid || loading }" class="my-gifts-page custom-scrollbar" data-resource-scroll-root>
    <header class="my-gifts-header">
      <h1>我的礼包</h1>
      <AppButton v-if="accountUid" variant="secondary" size="sm" icon="fas fa-rotate-right" :disabled="loading" @click="refresh">刷新</AppButton>
    </header>
    <DemoLoginState v-if="auth.isWebDemo && !accountUid" />
    <div v-else-if="!accountUid" class="my-gifts-login">
      <EmptyState title="登录后查看我的礼包" />
      <AppButton size="sm" @click="auth.openLoginModal()">登录</AppButton>
    </div>
    <LoadingState v-else-if="loading && !gifts.length" text="正在加载我的礼包…" />
    <ErrorState v-else-if="error && !gifts.length" title="无法读取我的礼包" :message="error" @retry="refresh" />
    <EmptyState v-else-if="!gifts.length" title="暂无已领取礼包" />
    <div v-else class="my-gift-list">
      <article v-for="gift in gifts" :key="gift.id" class="my-gift-card">
        <div class="my-gift-heading">
          <AppImage v-if="gift.logo" :src="gift.logo" class="my-gift-logo" alt="" fit="cover" />
          <div>
            <h2>{{ gift.title }}</h2>
            <RouterLink v-if="gift.appRoute" :to="gift.appRoute">{{ gift.appTitle || '查看应用' }}</RouterLink>
            <span v-else-if="gift.appTitle">{{ gift.appTitle }}</span>
          </div>
        </div>
        <div v-if="gift.code" class="my-gift-code">
          <code>{{ gift.code }}</code>
          <AppButton variant="secondary" size="sm" icon="far fa-copy" @click="copyCode(gift.code)">复制兑换码</AppButton>
        </div>
        <details v-if="gift.instructions" class="my-gift-instructions">
          <summary>使用说明</summary>
          <p>{{ gift.instructions }}</p>
        </details>
      </article>
      <p v-if="error" role="alert" class="my-gift-error">{{ error }}</p>
      <div v-if="hasMore" class="my-gifts-more">
        <AppButton variant="secondary" size="sm" :loading="loading" @click="load">{{ error ? '重试' : '加载更多' }}</AppButton>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { CoolapkTauriAPI } from '../api/coolapk';
import { vPullRefresh } from '../directives/pullRefresh';
import { useAuthStore } from '../stores/auth';
import { getErrorMessage } from '../utils/errors';
import { htmlToPlainText } from '../utils/htmlText';
import { showToast } from '../utils/toast';
import AppButton from '../components/common/AppButton.vue';
import AppImage from '../components/common/AppImage.vue';
import DemoLoginState from '../components/common/DemoLoginState.vue';
import EmptyState from '../components/common/EmptyState.vue';
import ErrorState from '../components/common/ErrorState.vue';
import LoadingState from '../components/common/LoadingState.vue';

const auth = useAuthStore();
const accountUid = computed(() => auth.isLoggedIn ? String(auth.user?.uid || '') : '');
type Gift = { id: string; title: string; appTitle: string; appRoute: string; logo: string; code: string; instructions: string };
const gifts = ref<Gift[]>([]);
const loading = ref(false);
const hasMore = ref(true);
const error = ref('');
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
  return {
    id,
    title: String(row.title || '游戏礼包'),
    appTitle: String(row.apk_title ?? row.apkTitle ?? ''),
    appRoute: /^[a-z0-9_]+(?:\.[a-z0-9_]+)+$/i.test(appPackage) ? '/app/' + appPackage : '',
    logo: String(row.apk_logo ?? row.apkLogo ?? row.logo ?? ''),
    code: String(row.gift_data ?? row.giftData ?? '').trim(),
    instructions,
  };
}

async function load() {
  const owner = accountUid.value;
  if (!owner || loading.value || !hasMore.value) return;
  const request = revision;
  loading.value = true;
  error.value = '';
  try {
    const response = await CoolapkTauriAPI.getMyGiftList(owner, page, firstItem, lastItem);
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
    if (request === revision) error.value = getErrorMessage(failure, '加载我的礼包失败');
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

async function copyCode(code: string) {
  try {
    await navigator.clipboard.writeText(code);
    showToast('已复制兑换码', 'success');
  } catch {
    showToast('复制失败，可选中兑换码手动复制', 'error');
  }
}

watch(accountUid, refresh, { immediate: true });
onBeforeUnmount(() => { revision++; });
</script>

<style scoped>
.my-gifts-page { height: 100%; overflow-y: auto; padding: var(--space-4); }
.my-gifts-header, .my-gift-list, .my-gifts-login { max-width: 760px; margin: 0 auto; }
.my-gifts-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: var(--space-4); }
.my-gifts-header h1 { margin: 0; font-size: var(--font-size-title-lg); }
.my-gifts-login, .my-gifts-more { text-align: center; }
.my-gift-list { display: grid; gap: 12px; }
.my-gift-card { display: grid; gap: 10px; padding: 14px; border: 1px solid var(--border); border-radius: var(--radius-card); background: var(--surface); }
.my-gift-heading, .my-gift-code { display: flex; align-items: center; gap: 10px; }
.my-gift-heading > div { min-width: 0; overflow-wrap: anywhere; }
.my-gift-heading h2 { font-size: var(--font-size-body); margin: 0 0 3px; }
.my-gift-heading a { color: var(--brand-primary); }
.my-gift-logo { flex: 0 0 40px; width: 40px; height: 40px; border-radius: 8px; overflow: hidden; }
.my-gift-code { flex-wrap: wrap; }
.my-gift-code code { flex: 1 1 130px; min-width: 0; padding: 8px; background: var(--background); border-radius: 6px; overflow-wrap: anywhere; user-select: text; }
.my-gift-instructions summary { cursor: pointer; color: var(--text-secondary); }
.my-gift-instructions p { margin: 8px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.my-gift-error { color: var(--danger); }
</style>
