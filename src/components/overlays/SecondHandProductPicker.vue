<template>
  <PublishOptionSheet :is-open="true" :title="product ? '选择商品配置' : '选择商品型号'" :back-label="product ? '返回型号列表' : '返回二手发布'" @close="back">
    <section class="device-picker">
      <template v-if="product">
        <p class="device-model">{{ product.title }}</p>
        <button v-for="config in configs" :key="config.id" type="button" class="publish-picker-item" @click="chooseConfig(config)">
          <span class="publish-picker-name">{{ config.title }}</span>
          <i class="fas fa-chevron-right publish-picker-arrow" aria-hidden="true"></i>
        </button>
        <p v-if="!loading && !error && !configs.length" class="publish-picker-state">暂无可选配置</p>
      </template>
      <template v-else>
        <label class="publish-search">
          <i class="fas fa-search" aria-hidden="true"></i>
          <input v-model="query" type="search" placeholder="搜索商品型号" aria-label="搜索商品型号" />
        </label>
        <button v-for="item in products" :key="item.id" type="button" class="publish-picker-item" @click="loadConfigs(item)">
          <span class="publish-picker-name">{{ item.title }}</span>
          <i class="fas fa-chevron-right publish-picker-arrow" aria-hidden="true"></i>
        </button>
        <p v-if="!loading && !error && !products.length" class="publish-picker-state">{{ query.trim() ? '没有找到相关型号' : '输入型号名称搜索' }}</p>
        <button v-if="hasMore && !loading && !error" type="button" class="publish-picker-more" @click="search(page + 1)">加载更多</button>
      </template>
      <p v-if="loading" class="publish-picker-state" role="status">{{ product ? '正在读取配置…' : '正在搜索型号…' }}</p>
      <p v-else-if="error" class="publish-picker-state" role="alert">
        {{ error }} <button type="button" @click="product ? loadConfigs(product) : search(page + 1)">重试</button>
      </p>
    </section>
    <template v-if="product && !loading && !error && !configs.length" #footer>
      <button type="button" class="publish-confirm" @click="chooseConfig()">关联型号</button>
    </template>
  </PublishOptionSheet>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import type { PublishSecondHandConfig, PublishSecondHandProduct } from '../../types/publish';
import { getErrorMessage } from '../../utils/errors';
import { normalizeSecondHandConfigId } from '../../utils/secondHandPublish';
import PublishOptionSheet from './PublishOptionSheet.vue';
import '../../styles/publish.css';

const emit = defineEmits<{ close: []; select: [product: PublishSecondHandProduct] }>();
const query = ref('');
const products = ref<PublishSecondHandProduct[]>([]);
const product = ref<PublishSecondHandProduct | null>(null);
const configs = ref<PublishSecondHandConfig[]>([]);
const loading = ref(false);
const error = ref('');
const hasMore = ref(false);
const page = ref(0);
let revision = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

async function search(nextPage: number) {
  const keyword = query.value.trim();
  const request = ++revision;
  if (!keyword) return;
  loading.value = true;
  error.value = '';
  try {
    const result = await CoolapkTauriAPI.searchByType({ searchType: 'product', query: keyword, page: nextPage });
    if (request !== revision) return;
    if (result?.code !== 200 || !Array.isArray(result.data)) throw new Error(result?.message || '搜索商品型号失败');
    const previous = products.value.length;
    const merged = new Map(products.value.map(item => [item.id, item]));
    for (const row of result.data) {
      const id = normalizeSecondHandConfigId(row?.id);
      const title = String(row?.title || row?.entityTitle || '').trim();
      if (/^[1-9]\d*$/.test(id) && title && (!row.entityType || ['product', 'product_phone'].includes(row.entityType))) merged.set(id, { id, title });
    }
    products.value = [...merged.values()];
    page.value = nextPage;
    hasMore.value = products.value.length > previous;
  } catch (failure) {
    if (request === revision) error.value = getErrorMessage(failure, '搜索商品型号失败');
  } finally {
    if (request === revision) loading.value = false;
  }
}

async function loadConfigs(selectedProduct: PublishSecondHandProduct) {
  const request = ++revision;
  product.value = selectedProduct;
  configs.value = [];
  loading.value = true;
  error.value = '';
  try {
    const result = await CoolapkTauriAPI.getSecondHandConfigs(selectedProduct.id);
    if (request !== revision) return;
    if (result?.code !== 200 || !Array.isArray(result.data)) throw new Error(result?.message || '读取商品配置失败');
    const rows = new Map<string, PublishSecondHandConfig>();
    for (const row of result.data) {
      const id = normalizeSecondHandConfigId(row?.configId) || normalizeSecondHandConfigId(row?.id);
      const title = String(row?.configTitle || row?.title || '').trim();
      if (id && title) rows.set(id, { id, title, ram: String(row?.ram ?? ''), rom: String(row?.rom ?? '') });
    }
    configs.value = [...rows.values()];
  } catch (failure) {
    if (request === revision) error.value = getErrorMessage(failure, '读取商品配置失败');
  } finally {
    if (request === revision) loading.value = false;
  }
}

function chooseConfig(config?: PublishSecondHandConfig) {
  if (product.value) emit('select', { ...product.value, config });
}

function back() {
  if (!product.value) { emit('close'); return; }
  ++revision;
  product.value = null;
  loading.value = false;
  error.value = '';
}

// 搜索词变化或退出选择页后，只接受当前操作的结果。
watch(query, () => {
  ++revision;
  clearTimeout(timer);
  page.value = 0;
  hasMore.value = false;
  products.value = [];
  error.value = '';
  loading.value = Boolean(query.value.trim());
  if (loading.value) timer = setTimeout(() => void search(1), 350);
});
onBeforeUnmount(() => { ++revision; clearTimeout(timer); });
</script>

<style scoped>
.device-picker { min-height: 220px; }
.device-model { margin: 0; padding: 12px 4px; color: var(--text-secondary); font-size: 14px; }
.publish-search { margin-bottom: 6px; }
@media (max-width: 600px) { .device-picker { padding-top: 8px; } }
</style>
