<template>
  <div class="secondhand-composer">
    <div class="secondhand-title-row">
      <input
        ref="titleInput"
        v-model="model.title"
        class="secondhand-title-input"
        type="text"
        maxlength="50"
        placeholder="填写商品标题..."
        aria-label="商品标题"
      />
      <span class="secondhand-title-count">{{ model.title.length }} / 50</span>
    </div>

    <div class="secondhand-mode-bar">
      <div class="segmented-group">
        <span class="segmented-label">交易类型</span>
        <div class="segmented-control" role="group" aria-label="交易类型">
          <button
            v-for="item in dealTypeOptions"
            :key="item.value"
            type="button"
            :class="{ 'is-selected': model.dealType === item.value }"
            :aria-pressed="model.dealType === item.value"
            @click="selectDealType(item.value)"
          >{{ item.label }}</button>
        </div>
      </div>

      <div v-if="model.dealType !== 2" class="segmented-group">
        <span class="segmented-label">卖家身份</span>
        <div class="segmented-control" role="group" aria-label="卖家身份">
          <button
            v-for="item in storeTypeOptions"
            :key="item.value"
            type="button"
            :class="{ 'is-selected': model.storeType === item.value }"
            :aria-pressed="model.storeType === item.value"
            @click="model.storeType = item.value"
          >{{ item.label }}</button>
        </div>
      </div>
    </div>

    <div class="secondhand-panel">
      <div class="listing-product" :class="{ 'is-selected': Boolean(model.product) }">
        <button type="button" class="listing-product-picker" @click="productPickerOpen = true">
          <span class="listing-product-icon" aria-hidden="true">
            <i class="fas fa-mobile-alt"></i>
          </span>
          <span class="listing-product-copy">
            <strong>{{ model.product?.title || '关联商品型号' }}</strong>
            <small v-if="model.product?.config" class="listing-product-config">{{ model.product.config.title }}</small>
            <small v-else-if="!model.product" class="listing-product-placeholder">选择型号与配置，可查看酷回收参考价</small>
          </span>
          <i class="fas fa-chevron-right listing-product-arrow" aria-hidden="true"></i>
        </button>
        <button v-if="model.product" type="button" class="listing-product-clear" title="移除商品型号" aria-label="移除商品型号" @click="model.product = undefined">
          <i class="fas fa-times" aria-hidden="true"></i>
        </button>
      </div>
      <SecondHandRecoveryPrice v-if="active && model.product?.config" :config-id="model.product.config.id" />
      <div class="secondhand-fields" :class="{ 'is-negotiable': model.priceType === 3 }">
        <label class="field-item">
          <span class="field-label">商品分类</span>
          <span class="field-select-wrap">
            <select v-model="model.categoryId" class="field-select" :disabled="loadingCategories" aria-label="商品分类">
              <option value="" disabled>{{ loadingCategories ? '正在加载…' : '选择分类' }}</option>
              <option v-for="category in categories" :key="category.id" :value="category.id">{{ category.title }}</option>
            </select>
            <i class="fas fa-chevron-down field-select-arrow" aria-hidden="true"></i>
          </span>
        </label>

        <label class="field-item">
          <span class="field-label">报价方式</span>
          <span class="field-select-wrap">
            <select v-model.number="model.priceType" class="field-select" aria-label="报价方式">
              <option :value="0">填写价格</option>
              <option v-if="model.dealType === 2" :value="1">卖家加钱</option>
              <option v-if="model.dealType === 2" :value="2">买家加钱</option>
              <option :value="3">价格面议</option>
            </select>
            <i class="fas fa-chevron-down field-select-arrow" aria-hidden="true"></i>
          </span>
        </label>

        <label v-if="model.priceType !== 3" class="field-item">
          <span class="field-label">价格（元）</span>
          <span class="field-input-wrap">
            <span class="field-prefix" aria-hidden="true">¥</span>
            <input
              v-model="model.price"
              class="field-input is-price"
              type="text"
              inputmode="decimal"
              placeholder="输入金额"
            />
          </span>
        </label>

        <label class="field-item listing-link">
          <span class="field-label">
            商品链接
            <span v-if="model.dealType === 1" class="optional-badge">选填</span>
          </span>
          <span class="field-input-wrap">
            <i class="fas fa-link field-prefix-icon" aria-hidden="true"></i>
            <input
              v-model="model.link"
              class="field-input"
              type="text"
              inputmode="url"
              placeholder="粘贴交易平台的商品链接"
              maxlength="2048"
            />
          </span>
        </label>
      </div>

      <div v-if="categoryError" class="listing-error" role="alert">
        <i class="fas fa-exclamation-circle" aria-hidden="true"></i>
        <span>{{ categoryError }}</span>
        <button type="button" class="listing-retry" @click="loadCategories">重试</button>
      </div>

      <div class="listing-location">
        <div class="location-summary">
          <i class="fas fa-map-marker-alt location-icon" aria-hidden="true"></i>
          <strong class="location-label">交易地区</strong>
          <span v-if="model.city || model.country" class="location-value is-set">{{ model.city || model.country }}</span>
          <span v-else-if="locating" class="location-value" role="status"><i class="fas fa-circle-notch fa-spin" aria-hidden="true"></i> 正在获取…</span>
          <span v-else class="location-value">未定位</span>
        </div>
        <div class="location-actions">
          <button type="button" class="location-btn" :disabled="locating" @click="locate(true)">
            <i class="fas fa-location-crosshairs" aria-hidden="true"></i>
            <span>使用设备位置</span>
          </button>
          <button type="button" class="location-btn" :disabled="locating" @click="locate(false)">
            <i class="fas fa-globe" aria-hidden="true"></i>
            <span>按网络位置查找</span>
          </button>
        </div>
      </div>

      <p v-if="locationError" class="listing-error" role="alert">
        <i class="fas fa-exclamation-circle" aria-hidden="true"></i>
        <span>{{ locationError }}</span>
      </p>
    </div>

    <button v-if="!hasImages" type="button" class="listing-add" @click="emit('images')">
      <span class="listing-add-icon" aria-hidden="true"><i class="fas fa-camera"></i></span>
      <span class="listing-add-copy">
        <span class="listing-add-title">
          <strong>添加商品图片</strong>
          <span class="required-badge">必填</span>
        </span>
        <small>添加商品实拍图后即可发布</small>
      </span>
      <span class="listing-add-plus" aria-hidden="true"><i class="fas fa-plus"></i></span>
    </button>
    <SecondHandProductPicker v-if="active && productPickerOpen" @select="selectProduct" @close="productPickerOpen = false" />
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import type { PublishSecondHand, PublishSecondHandProduct } from '../../types/publish';
import { getErrorMessage } from '../../utils/errors';
import { getSecondHandCoordinates } from '../../utils/secondHandPublish';
import SecondHandRecoveryPrice from '../feed/SecondHandRecoveryPrice.vue';
import SecondHandProductPicker from './SecondHandProductPicker.vue';

const dealTypeOptions = [
  { value: 0, label: '出售' },
  { value: 1, label: '收购' },
  { value: 2, label: '换机' },
] as const;

const storeTypeOptions = [
  { value: 2, label: '个人' },
  { value: 1, label: '商家' },
] as const;

const { active = true } = defineProps<{ hasImages: boolean; active?: boolean }>();
const emit = defineEmits<{ images: [] }>();
const model = defineModel<PublishSecondHand>({ required: true });
const titleInput = ref<HTMLInputElement | null>(null);
const categories = ref<{ id: string; title: string }[]>([]);
const loadingCategories = ref(false);
const categoryError = ref('');
const locating = ref(false);
const locationError = ref('');
const productPickerOpen = ref(false);

onMounted(() => void loadCategories());
watch(() => active, (visible) => { if (!visible) productPickerOpen.value = false; });

function selectProduct(product: PublishSecondHandProduct) {
  model.value = { ...model.value, product };
  productPickerOpen.value = false;
}

function selectDealType(value: PublishSecondHand['dealType']) {
  model.value.dealType = value;
  resetPriceType();
}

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
    type Category = {
      id?: string | number;
      entityId?: string | number;
      ershouTypeId?: string | number;
      entityType?: string;
      type?: string;
      title?: string;
      entityTitle?: string;
      entities?: Category[] | Record<string, Category>;
      items?: Category[] | Record<string, Category>;
    };
    const rows: Category[] = Array.isArray(result?.data) ? result.data : [];
    const childList = (source?: Category[] | Record<string, Category>): Category[] => {
      if (Array.isArray(source)) return source;
      if (source && typeof source === 'object') return Object.values(source);
      return [];
    };
    // 酷安 /v6/erShou/categoryList 将可发布的商品类型（ershouTypeId: 100..106）放在 type=ershouType 的 entities 对象字典里；
    // 其余 productBrand 条目（id=1000+）用于列表筛选，不能直接作为 ershouTypeId 提交。
    const ershouTypeGroup = rows.find(item => item?.type === 'ershouType' || childList(item?.entities).some(child => child?.entityType === 'mainErshouType'));
    const candidates = ershouTypeGroup
      ? childList(ershouTypeGroup.entities || ershouTypeGroup.items)
      : rows.flatMap(item => {
          const children = childList(item?.entities || item?.items);
          return children.length ? children : [item];
        });
    categories.value = candidates.flatMap(item => {
      const id = String(item?.id ?? item?.entityId ?? item?.ershouTypeId ?? '');
      const title = String(item?.title || item?.entityTitle || '');
      if (!id || id === '0' || !title || seen.has(id)) return [];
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
.listing-product {
  display: flex;
  align-items: stretch;
  gap: 6px;
}
.listing-product-picker {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 10px;
  min-width: 0;
  min-height: 44px;
  padding: 6px 12px 6px 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--surface);
  color: var(--text-primary);
  text-align: left;
  cursor: pointer;
  transition: border-color var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default);
}
.listing-product-picker:hover {
  border-color: var(--brand-primary);
  background: var(--surface-hover);
}
.listing-product-icon {
  display: grid;
  place-items: center;
  flex: 0 0 30px;
  width: 30px;
  height: 30px;
  border-radius: var(--radius-sm);
  background: var(--background);
  color: var(--text-secondary);
  font-size: 13px;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}
.listing-product.is-selected .listing-product-icon {
  background: var(--brand-soft);
  color: var(--brand-primary);
}
.listing-product-copy {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.listing-product-copy strong {
  color: var(--text-primary);
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.3;
}
.listing-product-config {
  display: inline-flex;
  align-self: flex-start;
  padding: 1px 7px;
  border-radius: var(--radius-pill);
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.4;
}
.listing-product-placeholder {
  color: var(--text-tertiary);
  font-size: 12px;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.listing-product-arrow {
  flex-shrink: 0;
  color: var(--text-tertiary);
  font-size: 11px;
}
.listing-product-clear {
  display: grid;
  place-items: center;
  flex: 0 0 38px;
  min-height: 44px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--surface);
  color: var(--text-tertiary);
  font-size: 13px;
  cursor: pointer;
  transition: border-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default);
}
.listing-product-clear:hover {
  border-color: rgba(240, 68, 68, 0.35);
  background: rgba(240, 68, 68, 0.08);
  color: var(--danger);
}
.listing-product-picker:focus-visible,
.listing-product-clear:focus-visible { outline: 2px solid var(--brand-primary); outline-offset: -2px; }

.secondhand-composer {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 2px 0 14px;
  margin-bottom: 6px;
  border-bottom: 1px solid var(--border-light);
}

.secondhand-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 4px 2px;
  border-bottom: 1.5px solid var(--border-light);
  transition: border-color var(--duration-normal) var(--ease-default);
}

.secondhand-title-row:focus-within {
  border-bottom-color: var(--brand-primary);
}

.secondhand-title-input {
  flex: 1;
  min-width: 0;
  padding: 6px 0;
  border: 0;
  background: transparent;
  color: var(--text-primary);
  caret-color: var(--brand-primary);
  font-size: 20px;
  font-weight: 600;
  line-height: 1.4;
}

.secondhand-title-input:focus {
  outline: none;
}

.secondhand-title-input::placeholder {
  color: var(--text-tertiary);
  font-weight: 400;
}

.secondhand-title-count {
  flex-shrink: 0;
  color: var(--text-tertiary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.secondhand-mode-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 16px;
}

.segmented-group {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.segmented-label {
  color: var(--text-secondary);
  font-size: 13px;
  white-space: nowrap;
}

.segmented-control {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-pill);
  background: var(--background);
}

.segmented-control button {
  min-height: 28px;
  padding: 0 12px;
  border-radius: var(--radius-pill);
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 500;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default), box-shadow var(--duration-fast) var(--ease-default);
}

.segmented-control button:hover {
  color: var(--text-primary);
}

.segmented-control button.is-selected {
  background: var(--surface);
  color: var(--brand-primary);
  font-weight: 600;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
}

.secondhand-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-card);
  background: var(--background);
  --recovery-bg: var(--surface);
  --recovery-border: var(--border);
}

.secondhand-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 12px;
}

.secondhand-fields.is-negotiable .listing-link {
  grid-column: 1 / -1;
}

.field-item {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.field-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-secondary);
  font-size: 12.5px;
  font-weight: 500;
}

.optional-badge,
.required-badge {
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  font-size: 11px;
  font-weight: 500;
}

.optional-badge {
  background: var(--surface-active);
  color: var(--text-tertiary);
}

.required-badge {
  background: var(--brand-soft);
  color: var(--brand-primary);
}

.field-select-wrap,
.field-input-wrap {
  position: relative;
  display: flex;
  align-items: center;
  min-height: 36px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--surface);
  transition: border-color var(--duration-fast) var(--ease-default);
}

.field-select-wrap:hover,
.field-input-wrap:hover {
  border-color: var(--text-tertiary);
}

.field-select-wrap:focus-within,
.field-input-wrap:focus-within {
  border-color: var(--brand-primary);
}

.field-input-wrap {
  gap: 8px;
  padding: 0 10px;
}

.field-select {
  appearance: none;
  -webkit-appearance: none;
  width: 100%;
  min-width: 0;
  height: 34px;
  padding: 0 30px 0 10px;
  border: 0;
  border-radius: var(--radius-control);
  background: var(--surface);
  color: var(--text-primary);
  font-size: 13.5px;
  cursor: pointer;
}

.field-select option {
  background: var(--surface);
  color: var(--text-primary);
}

.field-select:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.field-select:focus {
  outline: none;
}

.field-select-arrow {
  position: absolute;
  right: 10px;
  color: var(--text-tertiary);
  font-size: 10px;
  pointer-events: none;
}

.field-prefix {
  flex-shrink: 0;
  color: var(--text-tertiary);
  font-size: 14px;
  font-weight: 600;
}

.field-prefix-icon {
  flex-shrink: 0;
  width: 14px;
  text-align: center;
  color: var(--text-tertiary);
  font-size: 12px;
}

.field-input {
  flex: 1;
  min-width: 0;
  height: 34px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-primary);
  caret-color: var(--brand-primary);
  font-size: 13.5px;
}

.field-input.is-price {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.field-input:focus {
  outline: none;
}

.field-input::placeholder {
  color: var(--text-tertiary);
  font-weight: 400;
}

.listing-location {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding-top: 10px;
  border-top: 1px solid var(--border-light);
}

.location-summary {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  font-size: 13px;
}

.location-icon {
  color: var(--brand-primary);
  font-size: 13px;
}

.location-label {
  color: var(--text-secondary);
  font-weight: 500;
}

.location-value {
  color: var(--text-tertiary);
  font-size: 12.5px;
}

.location-value.is-set {
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-weight: 500;
}

.location-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.location-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 30px;
  padding: 0 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--surface);
  color: var(--text-secondary);
  font-size: 12.5px;
  font-weight: 500;
  transition: border-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default);
}

.location-btn:hover:not(:disabled) {
  border-color: var(--brand-primary);
  background: var(--brand-soft);
  color: var(--brand-primary);
}

.location-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.listing-error {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 7px 10px;
  border: 1px solid rgba(240, 68, 68, 0.25);
  border-radius: var(--radius-control);
  background: rgba(240, 68, 68, 0.08);
  color: var(--danger);
  font-size: 12.5px;
}

.listing-retry {
  margin-left: auto;
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  background: var(--surface);
  color: var(--brand-primary);
  font-size: 12px;
  font-weight: 500;
}

.listing-retry:hover {
  background: var(--brand-soft);
}

.listing-add {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 46px;
  padding: 8px 12px;
  border: 1px dashed var(--border);
  border-radius: var(--radius-card);
  background: transparent;
  color: var(--text-primary);
  text-align: left;
  transition: border-color var(--duration-normal) var(--ease-default), background-color var(--duration-normal) var(--ease-default);
}

.listing-add:hover {
  border-color: var(--brand-primary);
  background: var(--brand-soft);
}

.listing-add-icon {
  display: grid;
  place-items: center;
  flex: 0 0 32px;
  width: 32px;
  height: 32px;
  border-radius: var(--radius-control);
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-size: 14px;
}

.listing-add-copy {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 10px;
  min-width: 0;
}

.listing-add-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.listing-add-title strong {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-primary);
}

.listing-add-copy small {
  color: var(--text-tertiary);
  font-size: 12px;
}

.listing-add-plus {
  display: grid;
  place-items: center;
  flex: 0 0 24px;
  width: 24px;
  height: 24px;
  color: var(--brand-primary);
  font-size: 13px;
}

.secondhand-composer :is(button, select):focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: 2px;
}

@media (max-width: 600px) {
  .secondhand-composer {
    margin: 0 16px 6px;
    padding-top: 8px;
  }

  .secondhand-title-input {
    font-size: 18px;
  }

  .secondhand-fields {
    grid-template-columns: 1fr;
  }

  .field-select-wrap,
  .field-input-wrap {
    min-height: 42px;
  }

  .field-select,
  .field-input {
    height: 40px;
    font-size: 15px;
  }

  .segmented-control button {
    min-height: 34px;
    padding: 0 12px;
  }

  .location-btn {
    min-height: 36px;
    padding: 0 12px;
    font-size: 13px;
  }
}
</style>
