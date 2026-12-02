<template>
  <button v-if="quote" type="button" class="recovery-price" @click.stop="openQuote">
    <span>酷回收预估价格</span>
    <strong>{{ formattedPrice }}</strong>
    <i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i>
  </button>
  <div v-else-if="loading" class="recovery-state" role="status">正在读取回收参考价…</div>
  <div v-else-if="failed" class="recovery-state" role="status">回收参考价加载失败 <button type="button" @click.stop="retry += 1">重试</button></div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { normalizeSecondHandConfigId } from '../../utils/secondHandPublish';

const props = defineProps<{ configId: string }>();
const quote = ref<{ price: number; url: string } | null>(null);
const loading = ref(false);
const failed = ref(false);
const retry = ref(0);
const formattedPrice = computed(() => quote.value ? `¥${quote.value.price.toLocaleString('zh-CN')}` : '');
const partnerUrl = 'https://www.coolapk.com/link?url=https%3A%2F%2Fdiy.miwuhuishou.com%2F%23%2F&partner=miwuhuishou';

watch([() => props.configId, retry], async ([configId], _, onCleanup) => {
  const id = normalizeSecondHandConfigId(configId);
  let current = true;
  onCleanup(() => { current = false; });
  quote.value = null;
  failed.value = false;
  loading.value = Boolean(id);
  if (!id) return;
  try {
    const result = await CoolapkTauriAPI.getSecondHandRecoveryPrice(id);
    if (!current) return;
    if (result?.code !== 200) throw new Error(result?.message || '读取回收参考价失败');
    const rawPrice = result.data?.price;
    const price = typeof rawPrice === 'string' || typeof rawPrice === 'number' ? Number(rawPrice) : 0;
    if (Number.isSafeInteger(price) && price > 0) {
      quote.value = { price, url: quoteUrl(result.data?.url) };
    }
  } catch {
    if (current) failed.value = true;
  } finally {
    if (current) loading.value = false;
  }
}, { immediate: true });

function quoteUrl(value: unknown) {
  try {
    const url = new URL(typeof value === 'string' ? value : '');
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch { /* 服务端链接缺失时使用官方回收入口。 */ }
  return partnerUrl;
}

function openQuote() {
  if (quote.value) void CoolapkTauriAPI.openUrl(quote.value.url, 'system');
}
</script>

<style scoped>
.recovery-price, .recovery-state {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 42px;
  padding: 8px 12px;
  border-radius: var(--radius-control);
  background: var(--background);
  color: var(--text-secondary);
  text-align: left;
  font-size: 13px;
}
.recovery-price { cursor: pointer; }
.recovery-price:hover { background: var(--surface-hover); }
.recovery-price:focus-visible { outline: 2px solid var(--brand-primary); outline-offset: -2px; }
.recovery-price strong { margin-inline-start: auto; color: var(--text-primary); font-size: 16px; font-variant-numeric: tabular-nums; }
.recovery-state button { color: var(--brand-primary); cursor: pointer; }
</style>
