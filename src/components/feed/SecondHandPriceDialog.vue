<template>
  <AppDialog :is-open="true" title="修改交易价格" :width="440" @close="close">
    <form class="listing-price-form" @submit.prevent="save">
      <label>报价方式
        <select v-model.number="priceType" :disabled="saving">
          <option :value="0">填写价格</option>
          <option v-if="exchange" :value="1">卖家加钱</option>
          <option v-if="exchange" :value="2">买家加钱</option>
          <option :value="3">价格面议</option>
        </select>
      </label>
      <label v-if="priceType !== 3">价格（元）
        <input v-model="price" type="text" inputmode="decimal" placeholder="输入金额" :disabled="saving" />
      </label>
      <p v-if="error" class="listing-price-error" role="alert">{{ error }}</p>
      <button type="submit" hidden></button>
    </form>
    <template #footer>
      <AppButton variant="ghost" :disabled="saving" @click="close">取消</AppButton>
      <AppButton :disabled="!isValidSecondHandPrice(price, priceType)" :loading="saving" @click="save">保存价格</AppButton>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { getErrorMessage } from '../../utils/errors';
import { isValidSecondHandPrice } from '../../utils/secondHandPublish';
import { extractCaptchaParamsFromError, verifyWithCaptcha } from '../../utils/neteaseCaptcha';
import AppButton from '../common/AppButton.vue';
import AppDialog from '../common/AppDialog.vue';

const props = defineProps<{ feedId: string; initialPrice: string; initialPriceType: number; exchange: boolean }>();
const emit = defineEmits<{ close: []; saved: [data: unknown, price: string, priceType: number] }>();
const price = ref(props.initialPrice);
const priceType = ref(props.initialPriceType);
const saving = ref(false);
const error = ref('');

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
.listing-price-form { display: grid; gap: 14px; }
.listing-price-form label { display: grid; gap: 6px; color: var(--text-secondary); font-size: 13px; }
.listing-price-form input, .listing-price-form select {
  min-width: 0;
  min-height: 44px;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--surface);
  color: var(--text-primary);
  font-size: 16px;
}
.listing-price-error { color: var(--danger, #c13030); }
</style>
