<template>
  <AppDialog :is-open="true" title="加入应用集" :width="480" :close-on-backdrop="!saving" @close="close">
    <form class="album-picker-form" id="add-app-to-album" @submit.prevent="save">
      <p class="app-title">{{ title }}</p>
      <label v-if="albums.length">
        应用集
        <select v-model="selected" :disabled="saving">
          <option value="" disabled>选择应用集</option>
          <option v-for="album in albums" :key="album.id" :value="album.id">{{ album.title }}</option>
        </select>
      </label>
      <AppButton v-if="hasMore" variant="ghost" size="sm" :loading="loading" @click="loadAlbums">加载更多应用集</AppButton>
      <p v-if="!albums.length && !loading && !listError">还没有应用集</p>
      <p v-if="listError" role="alert">{{ listError }}</p>
      <p v-if="checking" role="status">正在检查收录状态…</p>
      <p v-if="membershipError" role="alert">{{ membershipError }}</p>
      <AppButton v-if="membershipError" variant="secondary" size="sm" @click="checkMembership">重试</AppButton>
      <template v-if="selected && ready">
        <p v-if="included" role="status">已收录在此应用集</p>
        <label>推荐语 <textarea v-model.trim="note" :disabled="saving" rows="3" /></label>
      </template>
      <p v-if="saveError" role="alert">{{ saveError }}</p>
    </form>
    <template #footer>
      <AppButton variant="secondary" :disabled="saving" @click="close">取消</AppButton>
      <AppButton form="add-app-to-album" type="submit" :disabled="!selected || !ready || (included && note === originalNote)" :loading="saving">
        {{ included ? '保存推荐语' : '加入应用集' }}
      </AppButton>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useAuthStore } from '../../stores/auth';
import { getErrorMessage } from '../../utils/errors';
import { showToast } from '../../utils/toast';
import AppDialog from '../common/AppDialog.vue';
import AppButton from '../common/AppButton.vue';

const props = defineProps<{ packageName: string; title: string; logo: string }>();
const emit = defineEmits<{ close: []; saved: [] }>();
const auth = useAuthStore();
const account = computed(() => auth.isLoggedIn ? String(auth.user?.uid || '') : '');
const albums = ref<{ id: string; title: string }[]>([]);
const selected = ref('');
const loading = ref(false);
const checking = ref(false);
const saving = ref(false);
const ready = ref(false);
const included = ref(false);
const hasMore = ref(true);
const listError = ref('');
const membershipError = ref('');
const saveError = ref('');
const note = ref('');
const originalNote = ref('');
const displayOrder = ref(-1);
let page = 1;
let listRequest = 0;
let selectionRequest = 0;

async function loadAlbums() {
  const uid = account.value;
  if (!uid || loading.value || !hasMore.value) return;
  const request = ++listRequest;
  listError.value = '';
  loading.value = true;
  try {
    const result = await CoolapkTauriAPI.getUserAlbumList(uid, page);
    if (uid !== account.value || request !== listRequest) return;
    if (result?.code !== 200 || !Array.isArray(result.data)) throw new Error(result?.message || '无法读取应用集');
    const known = new Set(albums.value.map(album => album.id));
    const rows = result.data.flatMap((row: Record<string, unknown>) => {
      if (!row || typeof row !== 'object') return [];
      const id = String(row.id || row.albumId || row.album_id || row.entityId || '');
      if (!/^\d+$/.test(id) || known.has(id) || (row.uid && String(row.uid) !== uid)) return [];
      known.add(id);
      return [{ id, title: String(row.title || row.name || '未命名应用集') }];
    });
    albums.value.push(...rows);
    hasMore.value = rows.length > 0;
    page++;
  } catch (error) {
    if (request === listRequest && uid === account.value) listError.value = getErrorMessage(error, '读取应用集失败');
  } finally {
    if (request === listRequest) loading.value = false;
  }
}

async function checkMembership() {
  const uid = account.value;
  const id = selected.value;
  const request = ++selectionRequest;
  ready.value = false;
  included.value = false;
  note.value = '';
  originalNote.value = '';
  displayOrder.value = -1;
  membershipError.value = '';
  saveError.value = '';
  if (!uid || !id) return;
  checking.value = true;
  try {
    const result = await CoolapkTauriAPI.getAlbumApp(id, props.packageName, uid);
    if (request !== selectionRequest || uid !== account.value) return;
    if (result?.code !== 200) throw new Error(result?.message || '无法读取收录状态');
    const item = result.data;
    included.value = Boolean(item && typeof item === 'object' && !Array.isArray(item)
      && (item.id || item.albumId || item.album_id || item.apkName || item.apkname || item.packageName || typeof item.note === 'string'));
    if (included.value) {
      note.value = originalNote.value = String(item.note ?? '');
      const order = Number(item.displayOrder ?? item.display_order ?? -1);
      if (Number.isSafeInteger(order)) displayOrder.value = order;
    }
    ready.value = true;
  } catch (error) {
    if (request === selectionRequest && uid === account.value) membershipError.value = getErrorMessage(error, '检查收录状态失败');
  } finally {
    if (request === selectionRequest) checking.value = false;
  }
}

async function save() {
  const uid = account.value;
  const id = selected.value;
  const request = selectionRequest;
  if (!uid || !id || !ready.value || saving.value || (included.value && note.value === originalNote.value)) return;
  saving.value = true;
  saveError.value = '';
  try {
    const packageName = props.packageName;
    const result = await CoolapkTauriAPI.addAlbumApk(id, packageName, props.title, 'https://www.coolapk.com/apk/' + encodeURIComponent(packageName), note.value, displayOrder.value, props.logo, uid);
    if (request !== selectionRequest || uid !== account.value) return;
    if (result?.code !== 200) throw new Error(result?.message || '保存应用失败');
    showToast(included.value ? '已保存推荐语' : '已加入应用集', 'success');
    emit('saved');
    emit('close');
  } catch (error) {
    if (request === selectionRequest && uid === account.value) saveError.value = getErrorMessage(error, '保存应用失败');
  } finally {
    saving.value = false;
  }
}

function close() { if (!saving.value) emit('close'); }
watch(selected, () => void checkMembership());
watch(account, (uid, previous) => {
  // 切换账号时关闭选择器，避免把旧账号的应用集提交给新账号。
  if (previous && uid !== previous) emit('close');
  else void loadAlbums();
}, { immediate: true });
onBeforeUnmount(() => { listRequest++; selectionRequest++; });
</script>

<style scoped>
.album-picker-form { display: grid; gap: 12px; }
.album-picker-form p { margin: 0; }
.app-title { color: var(--text-secondary); overflow-wrap: anywhere; }
.album-picker-form label { display: grid; gap: 6px; }
.album-picker-form select, .album-picker-form textarea { width: 100%; min-height: 40px; padding: 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface); color: var(--text-primary); font: inherit; }
</style>
