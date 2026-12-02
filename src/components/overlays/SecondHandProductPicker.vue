<template>
  <PublishOptionSheet :is-open="true" :title="product ? '选择商品配置' : '选择商品型号'" :back-label="product ? '返回型号列表' : '返回二手发布'" @close="back">
    <section class="device-picker">
      <template v-if="product">
        <div class="device-model-card">
          <AppImage v-if="product.logo" :src="product.logo" alt="" class="device-thumb" fit="cover" />
          <span v-else class="device-thumb device-thumb-placeholder" aria-hidden="true"><i class="fas fa-mobile-alt"></i></span>
          <div class="device-model-copy">
            <strong class="device-model">{{ product.title }}</strong>
            <span class="device-model-hint">选择对应配置版本，可同步查看回收参考价</span>
          </div>
        </div>
        <div v-if="configs.length" class="device-config-list">
          <button v-for="config in configs" :key="config.id" type="button" class="publish-picker-item device-config-item" @click="chooseConfig(config)">
            <span class="device-config-badge" aria-hidden="true"><i class="fas fa-microchip"></i></span>
            <span class="publish-picker-name">{{ config.title }}</span>
            <i class="fas fa-chevron-right publish-picker-arrow" aria-hidden="true"></i>
          </button>
        </div>
        <p v-if="!loading && !error && !configs.length" class="publish-picker-state">暂无可选配置</p>
      </template>
      <template v-else>
        <label class="publish-search">
          <i class="fas fa-search" aria-hidden="true"></i>
          <input v-model="query" type="search" placeholder="搜索商品型号" aria-label="搜索商品型号" />
          <button v-if="query" type="button" class="device-search-clear" aria-label="清空搜索" @click.prevent="query = ''">
            <i class="fas fa-times-circle" aria-hidden="true"></i>
          </button>
        </label>
        <div v-if="products.length" class="device-product-list">
          <button v-for="item in products" :key="item.id" type="button" class="publish-picker-item device-product-item" @click="loadConfigs(item)">
            <AppImage v-if="item.logo" :src="item.logo" alt="" class="device-thumb" fit="cover" />
            <span v-else class="device-thumb device-thumb-placeholder" aria-hidden="true"><i class="fas fa-mobile-alt"></i></span>
            <span class="publish-picker-name">{{ item.title }}</span>
            <i class="fas fa-chevron-right publish-picker-arrow" aria-hidden="true"></i>
          </button>
        </div>
        <p v-if="!loading && !error && !products.length" class="publish-picker-state">{{ query.trim() ? '没有找到相关型号' : '输入型号名称搜索（如 小米15、iPhone 16）' }}</p>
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
import AppImage from '../common/AppImage.vue';
import PublishOptionSheet from './PublishOptionSheet.vue';
import '../../styles/publish.css';

interface PickerProduct extends PublishSecondHandProduct {
  logo?: string;
}

const emit = defineEmits<{ close: []; select: [product: PublishSecondHandProduct] }>();
const query = ref('');
const products = ref<PickerProduct[]>([]);
const product = ref<PickerProduct | null>(null);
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
      const logo = typeof row?.logo === 'string' ? row.logo.trim() : typeof row?.pic === 'string' ? row.pic.trim() : '';
      if (/^[1-9]\d*$/.test(id) && title && (!row.entityType || ['product', 'product_phone'].includes(row.entityType))) {
        merged.set(id, { id, title, ...(logo ? { logo } : {}) });
      }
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

async function loadConfigs(selectedProduct: PickerProduct) {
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
  if (!product.value) return;
  // 仅提交后端协议定义的字段，logo 仅用于选择器列表预览。
  const { id, title } = product.value;
  emit('select', { id, title, config });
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
.device-picker { min-height: 240px; }
.publish-search { margin-bottom: 10px; }
.device-search-clear { display: grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; color: var(--text-tertiary); font-size: 14px; cursor: pointer; }
.device-search-clear:hover { color: var(--text-secondary); }
.device-product-list,
.device-config-list { display: flex; flex-direction: column; gap: 6px; }
.device-product-item {
  padding: 9px 10px;
  border-bottom: 0;
  border-radius: var(--radius-control);
  transition: background-color var(--duration-fast) var(--ease-default);
}
.device-thumb {
  width: 36px;
  height: 36px;
  flex: 0 0 36px;
  border-radius: var(--radius-control);
  overflow: hidden;
  border: 1px solid var(--border-light);
  background: var(--background);
}
.device-thumb-placeholder {
  display: grid;
  place-items: center;
  color: var(--brand-primary);
  background: var(--brand-soft);
  border-color: transparent;
  font-size: 14px;
}
.device-model-card {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 14px;
  padding: 12px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-card);
  background: var(--background);
}
.device-model-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.device-model { color: var(--text-primary); font-size: 15px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.device-model-hint { color: var(--text-tertiary); font-size: 12px; }
.device-config-item {
  padding: 11px 12px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-control);
  background: var(--surface);
  font-weight: 500;
  transition: border-color var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default);
}
.device-config-item:hover {
  border-color: var(--brand-primary);
  background: var(--brand-soft);
}
.device-config-item:hover .publish-picker-name,
.device-config-item:hover .publish-picker-arrow {
  color: var(--brand-primary);
}
.device-config-badge {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  flex: 0 0 28px;
  border-radius: var(--radius-sm);
  background: var(--background);
  color: var(--text-secondary);
  font-size: 12px;
}
.device-config-item:hover .device-config-badge {
  background: var(--surface);
  color: var(--brand-primary);
}
@media (max-width: 600px) {
  .device-picker { padding-top: 10px; }
  .device-product-item,
  .device-config-item { min-height: 48px; }
}
</style>
