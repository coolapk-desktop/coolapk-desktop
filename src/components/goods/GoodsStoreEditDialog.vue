<template>
  <AppDialog :is-open="true" title="编辑我的商品店铺" :width="520" :close-on-backdrop="!saving" @close="close">
    <div v-if="loading" class="store-edit-state" role="status">
      <LoadingState text="正在读取店铺信息…" />
    </div>
    <div v-else-if="!loaded" class="store-edit-unavailable">
      <div class="store-unavailable-icon" :class="{ 'is-error': error && !isNoStoreError }" aria-hidden="true">
        <i :class="isNoStoreError ? 'fas fa-store-slash' : 'fas fa-circle-exclamation'"></i>
      </div>
      <p class="store-unavailable-msg" role="alert">{{ error || '未能读取店铺信息' }}</p>
      <p v-if="isNoStoreError" class="store-unavailable-hint">开通商品店铺后，可在此编辑店铺名称、简介、封面和置顶商品</p>
      <AppButton size="sm" variant="secondary" @click="load">重试</AppButton>
    </div>
    <div v-else class="store-edit-form">
      <p v-if="error" class="store-form-error" role="alert">
        <i class="fas fa-circle-exclamation" aria-hidden="true"></i>
        <span>{{ error }}</span>
      </p>

      <div class="store-field">
        <div class="store-field-head">
          <label for="store-edit-name">店铺名称</label>
          <span class="store-char-count">{{ name.length }} / 30</span>
        </div>
        <input id="store-edit-name" v-model.trim="name" class="store-input" maxlength="30" placeholder="输入店铺名称" :disabled="saving" />
      </div>

      <div class="store-field">
        <div class="store-field-head">
          <label for="store-edit-desc">店铺简介</label>
          <span class="store-char-count">{{ description.length }} / 200</span>
        </div>
        <textarea id="store-edit-desc" v-model.trim="description" class="store-textarea" rows="3" maxlength="200" placeholder="介绍一下你的小店…" :disabled="saving" />
      </div>

      <div class="store-field">
        <div class="store-field-head">
          <span class="store-field-label">店铺封面</span>
          <span class="store-char-count">JPG / PNG / WebP，最大 20 MB</span>
        </div>
        <div class="store-cover-row">
          <AppImage v-if="preview || cover" :src="preview || cover" alt="店铺封面" class="store-edit-cover" fit="cover" />
          <div v-else class="store-edit-cover store-cover-placeholder" aria-hidden="true">
            <i class="far fa-image"></i>
          </div>
          <label class="store-upload-trigger" :class="{ 'is-disabled': saving }">
            <i class="fas fa-upload" aria-hidden="true"></i>
            <span>{{ preview || cover ? '更换封面图片' : '选择封面图片' }}</span>
            <input type="file" accept="image/jpeg,image/png,image/webp" :disabled="saving" @change="pickCover" />
          </label>
        </div>
      </div>

      <div v-if="options.length || topIds.length" class="store-field">
        <div class="store-field-head">
          <span class="store-field-label">置顶商品</span>
          <span v-if="topIds.length" class="store-top-count">已选 {{ topIds.length }} 件</span>
        </div>
        <fieldset :disabled="saving" class="store-top-fieldset custom-scrollbar">
          <legend class="sr-only">置顶商品</legend>
          <label
            v-for="item in options"
            :key="item.id"
            class="store-edit-item"
            :class="{ 'is-checked': topIds.includes(item.id) }"
          >
            <input v-model="topIds" type="checkbox" :value="item.id" />
            <span class="store-edit-item-title">{{ item.title }}</span>
          </label>
        </fieldset>
      </div>
    </div>

    <template #footer>
      <AppButton variant="secondary" :disabled="saving" @click="close">{{ loaded ? '取消' : '关闭' }}</AppButton>
      <AppButton v-if="loaded" :disabled="!name" :loading="saving" @click="save">保存</AppButton>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useAuthStore } from '../../stores/auth';
import { getErrorMessage } from '../../utils/errors';
import AppButton from '../common/AppButton.vue';
import AppDialog from '../common/AppDialog.vue';
import AppImage from '../common/AppImage.vue';
import LoadingState from '../common/LoadingState.vue';

const props = defineProps<{ goods: any[] }>();
const emit = defineEmits<{ close: []; saved: [] }>();
const auth = useAuthStore();
const account = computed(() => auth.isLoggedIn ? String(auth.user?.uid || '') : '');
const name = ref(''), description = ref(''), cover = ref(''), preview = ref('');
const file = ref<File | null>(null);
const topIds = ref<string[]>([]);
const oldTopIds = ref<string[]>([]);
const loading = ref(false), loaded = ref(false), saving = ref(false);
const error = ref('');
let revision = 0;

const isNoStoreError = computed(() => error.value.includes('没有可编辑的商品店铺'));

const options = computed(() => {
  const result = new Map<string, { id: string; title: string }>();
  for (const item of props.goods) {
    const id = String(item?.id || item?.entityId || '');
    if (/^[1-9]\d*$/.test(id)) result.set(id, { id, title: item.title || item.name || '商品 ' + id });
  }
  for (const id of oldTopIds.value) if (!result.has(id)) result.set(id, { id, title: '商品 ' + id });
  return [...result.values()];
});

async function load() {
  const uid = account.value;
  const version = ++revision;
  if (!uid) return;
  loading.value = true; loaded.value = false; error.value = '';
  try {
    const result = await CoolapkTauriAPI.getMyProfile(uid);
    if (version !== revision || account.value !== uid) return;
    if (result?.code !== 200 || !result.data) throw new Error(result?.message || '读取个人资料失败');
    const store = result.data.goods_store_row ?? result.data.goodsStoreRow ?? result.data.userStore;
    if (!store || typeof store !== 'object' || Array.isArray(store)) throw new Error('当前账号没有可编辑的商品店铺');
    if (store.uid && String(store.uid) !== uid) throw new Error('店铺所属账号与当前账号不一致');
    name.value = String(store.store_name ?? store.storeName ?? (auth.user?.username || '酷友') + '的小店');
    description.value = String(store.description || '');
    const url = String(store.cover || '');
    cover.value = url.startsWith('//') ? 'https:' + url : url;
    const rawIds = store.top_ids ?? store.topIds ?? '';
    oldTopIds.value = [...new Set(String(rawIds).split(',').map(part => part.trim()).filter(id => /^[1-9]\d*$/.test(id)))];
    topIds.value = [...oldTopIds.value];
    loaded.value = true;
  } catch (failure) {
    if (version === revision) error.value = getErrorMessage(failure, '读取店铺信息失败');
  } finally {
    if (version === revision) loading.value = false;
  }
}

function pickCover(event: Event) {
  const input = event.target as HTMLInputElement;
  const selected = input.files?.[0];
  input.value = '';
  if (!selected) return;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(selected.type) || selected.size > 20 * 1024 * 1024) { error.value = '请选择不超过 20 MB 的 JPG、PNG 或 WebP 图片'; return; }
  if (preview.value) URL.revokeObjectURL(preview.value);
  file.value = selected;
  preview.value = URL.createObjectURL(selected);
  error.value = '';
}

async function save() {
  const uid = account.value;
  const version = revision;
  if (!uid || !loaded.value || !name.value || saving.value) return;
  saving.value = true; error.value = '';
  try {
    const selected = file.value;
    if (selected) {
      const result = await CoolapkTauriAPI.uploadImage(new Uint8Array(await selected.arrayBuffer()), selected.name, selected.type, 'cover');
      if (version !== revision || account.value !== uid) return;
      const uploaded = typeof result === 'string' ? result : result?.url || result?.data?.url || (typeof result?.data === 'string' ? result.data : '');
      if (!uploaded) throw new Error('上传封面失败');
      cover.value = uploaded.startsWith('//') ? 'https:' + uploaded : uploaded;
      file.value = null;
    }
    const result = await CoolapkTauriAPI.editGoodsStore(name.value, cover.value, description.value, topIds.value, uid);
    if (version !== revision || account.value !== uid) return;
    if (result?.code !== 200) throw new Error(result?.message || '保存店铺失败');
    emit('saved');
  } catch (failure) {
    if (version === revision) error.value = getErrorMessage(failure, '保存店铺失败');
  } finally { saving.value = false; }
}

function close() { if (!saving.value) emit('close'); }
watch(account, (next, previous) => {
  if (previous && next !== previous) { revision++; emit('close'); }
  else void load();
}, { immediate: true });
onBeforeUnmount(() => { revision++; if (preview.value) URL.revokeObjectURL(preview.value); });
</script>

<style scoped>
.store-edit-state {
  padding: 20px 0;
}
.store-edit-unavailable {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 24px 16px 12px;
  text-align: center;
}
.store-unavailable-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: var(--background-secondary);
  color: var(--text-tertiary);
  font-size: 20px;
  margin-bottom: 4px;
}
.store-unavailable-icon.is-error {
  background: rgba(239, 68, 68, 0.1);
  color: var(--danger);
}
.store-unavailable-msg {
  margin: 0;
  font-size: 14.5px;
  font-weight: 600;
  color: var(--text-primary);
  line-height: 1.45;
}
.store-unavailable-hint {
  margin: 0 0 6px;
  max-width: 390px;
  font-size: 12.5px;
  color: var(--text-secondary);
  line-height: 1.5;
}
.store-edit-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.store-form-error {
  margin: 0;
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 8px 11px;
  border-radius: 8px;
  background: rgba(239, 68, 68, 0.08);
  color: var(--danger);
  font-size: 13px;
  line-height: 1.45;
}
.store-form-error i {
  margin-top: 2px;
  flex-shrink: 0;
}
.store-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.store-field-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.store-field-head label,
.store-field-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}
.store-char-count {
  font-size: 11.5px;
  color: var(--text-tertiary);
}
.store-top-count {
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--brand-soft, rgba(15, 157, 88, 0.12));
  color: var(--brand-primary);
  font-size: 11.5px;
  font-weight: 500;
}
.store-input,
.store-textarea {
  width: 100%;
  box-sizing: border-box;
  padding: 9px 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  color: var(--text-primary);
  background: var(--surface);
  font-size: 14px;
  line-height: 1.45;
  outline: none;
  transition: border-color var(--duration-fast) var(--ease-default), box-shadow var(--duration-fast) var(--ease-default);
}
.store-textarea {
  resize: vertical;
  min-height: 78px;
}
.store-input:focus,
.store-textarea:focus {
  border-color: var(--brand-primary);
  box-shadow: 0 0 0 3px var(--brand-soft, rgba(15, 157, 88, 0.12));
}
.store-cover-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.store-edit-cover {
  width: 112px;
  height: 72px;
  flex-shrink: 0;
  overflow: hidden;
  border-radius: 8px;
  border: 1px solid var(--border);
}
.store-cover-placeholder {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--background-secondary);
  color: var(--text-tertiary);
  font-size: 22px;
  border-style: dashed;
}
.store-upload-trigger {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 14px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  color: var(--text-primary);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  overflow: hidden;
  transition: border-color var(--duration-fast) var(--ease-default), background var(--duration-fast) var(--ease-default);
}
.store-upload-trigger:hover:not(.is-disabled) {
  border-color: var(--brand-primary);
  background: var(--surface-hover);
  color: var(--brand-primary);
}
.store-upload-trigger.is-disabled {
  opacity: 0.5;
  cursor: default;
}
.store-upload-trigger input {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  opacity: 0;
  width: 100%;
  height: 100%;
  cursor: pointer;
}
.store-top-fieldset {
  margin: 0;
  padding: 6px;
  max-height: 180px;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--background-secondary);
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
.store-edit-item {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 10px;
  border-radius: 8px;
  background: var(--surface);
  border: 1px solid transparent;
  font-size: 13.5px;
  color: var(--text-primary);
  cursor: pointer;
  transition: border-color var(--duration-fast) var(--ease-default), background var(--duration-fast) var(--ease-default);
}
.store-edit-item:hover {
  background: var(--surface-hover);
}
.store-edit-item.is-checked {
  border-color: var(--brand-primary);
  background: var(--brand-soft, rgba(15, 157, 88, 0.08));
}
.store-edit-item input[type="checkbox"] {
  accent-color: var(--brand-primary);
  width: 15px;
  height: 15px;
  margin: 0;
  flex-shrink: 0;
}
.store-edit-item-title {
  overflow-wrap: anywhere;
  line-height: 1.4;
}
</style>
