<template>
  <AppDialog :is-open="true" title="编辑我的商品店铺" :width="520" :close-on-backdrop="!saving" @close="close">
    <p v-if="loading" role="status">正在读取店铺信息…</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <AppButton v-if="!loaded && !loading" size="sm" variant="secondary" @click="load">重试</AppButton>
    <div v-if="loaded" class="store-edit-form">
      <label>店铺名称 <input v-model.trim="name" maxlength="30" :disabled="saving" /></label>
      <label>店铺简介 <textarea v-model.trim="description" rows="3" maxlength="200" :disabled="saving" /></label>
      <label>店铺封面 <input type="file" accept="image/jpeg,image/png,image/webp" :disabled="saving" @change="pickCover" /></label>
      <AppImage v-if="preview || cover" :src="preview || cover" alt="店铺封面" class="store-edit-cover" fit="cover" />
      <fieldset v-if="options.length || topIds.length" :disabled="saving">
        <legend>置顶商品</legend>
        <label v-for="item in options" :key="item.id" class="store-edit-item"><input v-model="topIds" type="checkbox" :value="item.id" /> {{ item.title }}</label>
      </fieldset>
    </div>
    <template #footer>
      <AppButton variant="secondary" :disabled="saving" @click="close">取消</AppButton>
      <AppButton :disabled="!loaded || !name" :loading="saving" @click="save">保存</AppButton>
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
.store-edit-form { display: grid; gap: 12px; }
.store-edit-form label { display: grid; gap: 4px; }
.store-edit-form label > input:not([type="checkbox"]), textarea { width: 100%; padding: 8px; border: 1px solid var(--border); border-radius: 6px; color: inherit; background: var(--surface); }
.store-edit-cover { width: 100px; height: 72px; overflow: hidden; border-radius: 8px; }
.store-edit-form fieldset { max-height: 180px; overflow: auto; border: 1px solid var(--border); border-radius: 6px; }
.store-edit-form .store-edit-item { display: flex; padding: 5px; overflow-wrap: anywhere; }
</style>
