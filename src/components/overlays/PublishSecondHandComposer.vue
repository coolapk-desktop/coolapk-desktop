<template>
  <div class="secondhand-composer">
    <input ref="titleInput" v-model="model.title" type="text" maxlength="50" placeholder="商品标题" aria-label="商品标题" />
    <div class="secondhand-fields">
      <label>交易类型
        <select v-model.number="model.dealType" @change="resetPriceType">
          <option :value="0">出售</option>
          <option :value="1">收购</option>
          <option :value="2">换机</option>
        </select>
      </label>
      <label v-if="model.dealType !== 2">卖家身份
        <select v-model.number="model.storeType">
          <option :value="2">个人</option>
          <option :value="1">商家</option>
        </select>
      </label>
      <label>商品分类
        <select v-model="model.categoryId" :disabled="loadingCategories">
          <option value="" disabled>{{ loadingCategories ? '正在加载…' : '选择分类' }}</option>
          <option v-for="category in categories" :key="category.id" :value="category.id">{{ category.title }}</option>
        </select>
      </label>
      <label>报价方式
        <select v-model.number="model.priceType">
          <option :value="0">填写价格</option>
          <option v-if="model.dealType === 2" :value="1">卖家加钱</option>
          <option v-if="model.dealType === 2" :value="2">买家加钱</option>
          <option :value="3">价格面议</option>
        </select>
      </label>
      <label v-if="model.priceType !== 3">价格（元）
        <input v-model="model.price" type="text" inputmode="decimal" placeholder="输入金额" />
      </label>
      <label class="listing-link">商品链接{{ model.dealType === 1 ? '（选填）' : '' }}
        <input v-model="model.link" type="text" inputmode="url" placeholder="粘贴交易平台的商品链接" maxlength="2048" />
      </label>
    </div>
    <div v-if="categoryError" class="listing-error" role="alert">
      {{ categoryError }} <button type="button" @click="loadCategories">重试</button>
    </div>
    <div class="listing-location">
      <strong>交易地区</strong>
      <span v-if="model.city || model.country">{{ model.city || model.country }}</span>
      <span v-else-if="locating" role="status">正在获取…</span>
      <button type="button" :disabled="locating" @click="locate(true)">使用设备位置</button>
      <button type="button" :disabled="locating" @click="locate(false)">按网络位置查找</button>
    </div>
    <p v-if="locationError" class="listing-error" role="alert">{{ locationError }}</p>
    <button v-if="!hasImages" type="button" class="listing-add" @click="emit('images')"><i class="fas fa-camera" aria-hidden="true"></i> 添加商品图片</button>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import type { PublishSecondHand } from '../../types/publish';
import { getErrorMessage } from '../../utils/errors';
import { getSecondHandCoordinates } from '../../utils/secondHandPublish';

defineProps<{ hasImages: boolean }>();
const emit = defineEmits<{ images: [] }>();
const model = defineModel<PublishSecondHand>({ required: true });
const titleInput = ref<HTMLInputElement | null>(null);
const categories = ref<{ id: string; title: string }[]>([]);
const loadingCategories = ref(false);
const categoryError = ref('');
const locating = ref(false);
const locationError = ref('');

onMounted(() => void loadCategories());

function resetPriceType() {
  if (model.value.dealType === 2) model.value.storeType = 2;
  else if ([1, 2].includes(model.value.priceType)) model.value.priceType = 0;
}

async function loadCategories() {
  if (loadingCategories.value) return;
  categoryError.value = '';
  loadingCategories.value = true;
  try {
    const result = await CoolapkTauriAPI.getSecondHandCategories();
    const seen = new Set<string>();
    type Category = { id?: string | number; ershouTypeId?: string | number; title?: string; entityTitle?: string; entities?: Category[]; items?: Category[] };
    const rows: Category[] = Array.isArray(result?.data) ? result.data : [];
    categories.value = rows.flatMap(item => {
      const children = item?.entities || item?.items;
      return Array.isArray(children) && children.length ? children : [item];
    }).flatMap(item => {
      const id = String(item?.id ?? item?.ershouTypeId ?? '');
      const title = String(item?.title || item?.entityTitle || '');
      if (!id || !title || seen.has(id)) return [];
      seen.add(id);
      return [{ id, title }];
    });
    if (!categories.value.length) categoryError.value = '酷安未返回商品分类';
  } catch (error) {
    categoryError.value = getErrorMessage(error, '加载商品分类失败');
  } finally {
    loadingCategories.value = false;
  }
}

async function locate(useDevice: boolean) {
  locating.value = true;
  locationError.value = '';
  try {
    const coords = useDevice ? await getSecondHandCoordinates() : undefined;
    const result = await CoolapkTauriAPI.getSecondHandLocation(coords);
    const location = result?.data;
    if (!location?.city && !location?.country) throw new Error('未识别到交易地区，请尝试其他定位方式');
    model.value = {
      ...model.value,
      city: String(location.city || ''),
      province: String(location.province || location.region || ''),
      country: String(location.country || ''),
      cityCode: String(location.city_code || location.cityCode || ''),
      latitude: coords?.latitude,
      longitude: coords?.longitude,
    };
  } catch (error) {
    locationError.value = getErrorMessage(error, '无法获取交易地区，请尝试其他定位方式');
  } finally {
    locating.value = false;
  }
}

defineExpose({ focusTitle: () => titleInput.value?.focus() });
</script>

<style scoped>
.secondhand-composer { display: grid; gap: 14px; padding-bottom: 12px; border-bottom: 1px solid var(--border-light); }
.secondhand-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 14px; }
.secondhand-fields label { display: grid; align-content: start; gap: 5px; color: var(--text-secondary); font-size: 13px; }
.secondhand-composer input, .secondhand-composer select {
  min-width: 0;
  min-height: 42px;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--surface);
  color: var(--text-primary);
}
.secondhand-composer > input { font-size: 18px; font-weight: 600; }
.secondhand-composer input::placeholder { color: var(--text-secondary); }
.secondhand-composer :is(input, select, button):focus-visible { outline: 2px solid var(--brand-primary); outline-offset: 2px; }
.listing-link { grid-column: 1 / -1; }
.listing-location { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; font-size: 13px; }
.listing-location strong { font-weight: 500; color: var(--text-secondary); }
.listing-location button, .listing-add, .listing-error button { min-height: 40px; color: var(--brand-primary); }
.listing-error { color: var(--danger, #c13030); font-size: 13px; }
.listing-add { justify-self: start; }
@media (max-width: 600px) {
  .secondhand-composer { margin: 0 16px; padding-top: 10px; }
  .secondhand-composer input, .secondhand-composer select { min-height: 44px; font-size: 16px; }
  .listing-location button, .listing-add { min-height: 44px; }
}
</style>
