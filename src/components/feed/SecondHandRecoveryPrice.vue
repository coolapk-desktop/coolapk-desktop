<template>
  <button v-if="quote" type="button" class="recovery-price" @click.stop="openQuote">
    <span class="recovery-icon" aria-hidden="true"><i class="fas fa-recycle"></i></span>
    <span class="recovery-copy">
      <span class="recovery-title">酷回收预估价格</span>
      <small class="recovery-sub">点击前往官方回收查看详细估价</small>
    </span>
    <span class="recovery-value">
      <strong>{{ formattedPrice }}</strong>
      <i class="fas fa-arrow-up-right-from-square recovery-arrow" aria-hidden="true"></i>
    </span>
  </button>
  <div v-else-if="loading" class="recovery-state" role="status">
    <i class="fas fa-circle-notch fa-spin" aria-hidden="true"></i>
    <span>正在读取回收参考价…</span>
  </div>
  <div v-else-if="failed" class="recovery-state is-error" role="status">
    <i class="fas fa-exclamation-circle" aria-hidden="true"></i>
    <span>回收参考价加载失败</span>
    <button type="button" class="recovery-retry" @click.stop="retry += 1">重试</button>
  </div>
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
.recovery-price,
.recovery-state {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 44px;
  padding: 8px 12px;
  border: 1px solid var(--recovery-border, var(--border-light));
  border-radius: var(--radius-control);
  background: var(--recovery-bg, var(--background));
  color: var(--text-secondary);
  text-align: left;
  font-size: 13px;
  transition: border-color var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default);
}
.recovery-price { cursor: pointer; }
.recovery-price:hover { border-color: var(--brand-primary); background: var(--surface-hover); }
.recovery-price:focus-visible { outline: 2px solid var(--brand-primary); outline-offset: -2px; }
.recovery-icon {
  display: grid;
  place-items: center;
  flex: 0 0 30px;
  width: 30px;
  height: 30px;
  border-radius: var(--radius-sm);
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-size: 13px;
}
.recovery-copy {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.recovery-title {
  color: var(--text-primary);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.3;
}
.recovery-sub {
  color: var(--text-tertiary);
  font-size: 11.5px;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.recovery-value {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  margin-inline-start: auto;
}
.recovery-price strong {
  color: var(--brand-primary);
  font-size: 16px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.recovery-arrow {
  color: var(--text-tertiary);
  font-size: 11px;
  transition: color var(--duration-fast) var(--ease-default), transform var(--duration-fast) var(--ease-default);
}
.recovery-price:hover .recovery-arrow {
  color: var(--brand-primary);
  transform: translate(1px, -1px);
}
.recovery-state.is-error {
  border-color: rgba(240, 68, 68, 0.25);
  color: var(--text-secondary);
}
.recovery-state.is-error > i { color: var(--danger); }
.recovery-retry {
  margin-inline-start: auto;
  padding: 4px 10px;
  border-radius: var(--radius-pill);
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}
.recovery-retry:hover { opacity: 0.88; }
</style>
