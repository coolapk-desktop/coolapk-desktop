<template>
  <AppDialog :is-open="true" title="修改交易价格" :width="420" @close="close">
    <form class="listing-price-form" @submit.prevent="save">
      <div class="price-field">
        <span class="price-field-label">报价方式</span>
        <div class="price-mode-grid" role="radiogroup" aria-label="报价方式">
          <button
            v-for="option in priceTypeOptions"
            :key="option.value"
            type="button"
            role="radio"
            class="price-mode-option"
            :class="{ 'is-selected': priceType === option.value }"
            :aria-checked="priceType === option.value"
            :disabled="saving"
            @click="priceType = option.value"
          >
            {{ option.label }}
          </button>
        </div>
      </div>

      <label v-if="priceType !== 3" class="price-field">
        <span class="price-field-label">交易价格</span>
        <span class="price-input-wrap">
          <span class="price-currency" aria-hidden="true">¥</span>
          <input
            v-model="price"
            class="price-input"
            type="text"
            inputmode="decimal"
            placeholder="输入金额"
            aria-label="价格（元）"
            :disabled="saving"
          />
          <span class="price-unit" aria-hidden="true">元</span>
        </span>
      </label>

      <p v-else class="price-negotiable-note">
        <i class="fas fa-info-circle" aria-hidden="true"></i>
        <span>保存后将显示为“价格面议”，不展示具体金额</span>
      </p>

      <SecondHandRecoveryPrice v-if="recoveryConfigId" :config-id="recoveryConfigId" />
      <p v-if="error" class="listing-price-error" role="alert">
        <i class="fas fa-exclamation-circle" aria-hidden="true"></i>
        <span>{{ error }}</span>
      </p>
      <button type="submit" hidden></button>
    </form>

    <template #footer>
      <AppButton variant="ghost" :disabled="saving" @click="close">取消</AppButton>
      <AppButton :disabled="!isValidSecondHandPrice(price, priceType)" :loading="saving" @click="save">保存价格</AppButton>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { getErrorMessage } from '../../utils/errors';
import { isValidSecondHandPrice } from '../../utils/secondHandPublish';
import { extractCaptchaParamsFromError, verifyWithCaptcha } from '../../utils/neteaseCaptcha';
import AppButton from '../common/AppButton.vue';
import AppDialog from '../common/AppDialog.vue';
import SecondHandRecoveryPrice from './SecondHandRecoveryPrice.vue';

const props = defineProps<{ feedId: string; initialPrice: string; initialPriceType: number; exchange: boolean; recoveryConfigId?: string }>();
const emit = defineEmits<{ close: []; saved: [data: unknown, price: string, priceType: number] }>();
const price = ref(props.initialPrice);
const priceType = ref(props.initialPriceType);
const saving = ref(false);
const error = ref('');

const priceTypeOptions = computed(() => props.exchange
  ? [
      { value: 0, label: '填写价格' },
      { value: 1, label: '卖家加钱' },
      { value: 2, label: '买家加钱' },
      { value: 3, label: '价格面议' },
    ]
  : [
      { value: 0, label: '填写价格' },
      { value: 3, label: '价格面议' },
    ]);

function close() {
  if (!saving.value) emit('close');
}

async function save() {
  if (saving.value || !isValidSecondHandPrice(price.value, priceType.value)) return;
  saving.value = true;
  error.value = '';
  const value = price.value.trim();
  const type = priceType.value;
  const execute = (token?: string) => CoolapkTauriAPI.changeSecondHandPrice(props.feedId, value, type, token);
  try {
    let response;
    try {
      response = await execute();
    } catch (failure) {
      const captcha = extractCaptchaParamsFromError(failure);
      if (!captcha?.captchaId) throw failure;
      response = await execute(await verifyWithCaptcha(captcha.captchaId));
    }
    if (response?.code !== 200) throw new Error(response?.message || '修改价格失败');
    emit('saved', response.data, value, type);
    emit('close');
  } catch (failure) {
    error.value = getErrorMessage(failure, '修改价格失败');
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.listing-price-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.price-field {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.price-field-label {
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 500;
}

.price-mode-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
  padding: 4px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-card);
  background: var(--background);
}

.price-mode-option {
  min-height: 36px;
  padding: 6px 10px;
  border-radius: var(--radius-control);
  color: var(--text-secondary);
  font-size: 13.5px;
  font-weight: 500;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default), box-shadow var(--duration-fast) var(--ease-default);
}

.price-mode-option:hover:not(:disabled) {
  color: var(--text-primary);
}

.price-mode-option.is-selected {
  background: var(--surface);
  color: var(--brand-primary);
  font-weight: 600;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
}

.price-mode-option:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.price-mode-option:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: -2px;
}

.price-input-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding: 0 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--background);
  transition: border-color var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default);
}

.price-input-wrap:hover {
  border-color: var(--text-tertiary);
}

.price-input-wrap:focus-within {
  border-color: var(--brand-primary);
  background: var(--surface);
}

.price-currency {
  color: var(--danger);
  font-size: 16px;
  font-weight: 700;
}

.price-input {
  flex: 1;
  min-width: 0;
  height: 42px;
  border: 0;
  background: transparent;
  color: var(--text-primary);
  caret-color: var(--brand-primary);
  font-size: 17px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.price-input:focus {
  outline: none;
}

.price-input::placeholder {
  color: var(--text-tertiary);
  font-size: 14px;
  font-weight: 400;
}

.price-unit {
  color: var(--text-tertiary);
  font-size: 13px;
}

.price-negotiable-note {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  padding: 10px 12px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-control);
  background: var(--background);
  color: var(--text-secondary);
  font-size: 13px;
}

.price-negotiable-note i {
  color: var(--brand-primary);
  flex-shrink: 0;
}

.listing-price-error {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 8px 12px;
  border: 1px solid rgba(240, 68, 68, 0.25);
  border-radius: var(--radius-control);
  background: rgba(240, 68, 68, 0.08);
  color: var(--danger);
  font-size: 13px;
}
</style>
