<template>
  <AppDialog :is-open="true" title="加入应用集" :width="480" :close-on-backdrop="!saving" @close="close">
    <form class="album-picker-form" id="add-app-to-album" @submit.prevent="save">
      <div class="app-summary-row">
        <AppImage v-if="logo" :src="logo" :alt="title" image-class="app-summary-logo" />
        <div v-else class="app-summary-logo-fallback" aria-hidden="true">
          <i class="fas fa-cube"></i>
        </div>
        <div class="app-summary-text">
          <p class="app-title">{{ title }}</p>
          <span class="app-package">{{ packageName }}</span>
        </div>
      </div>

      <LoadingState v-if="loading && !albums.length" text="正在加载应用集..." />

      <div v-else-if="!albums.length && !listError" class="album-empty-state">
        <i class="fas fa-layer-group" aria-hidden="true"></i>
        <p class="album-empty-title">还没有应用集</p>
        <span class="album-empty-desc">在酷安或「更多 → 我的应用集」创建应用集后即可收录应用</span>
      </div>

      <template v-else-if="albums.length">
        <label class="album-field">
          <span class="album-field-label">选择应用集</span>
          <select v-model="selected" class="album-select" :disabled="saving">
            <option value="" disabled>请选择目标应用集</option>
            <option v-for="album in albums" :key="album.id" :value="album.id">{{ album.title }}</option>
          </select>
        </label>
        <div v-if="hasMore" class="album-more-row">
          <AppButton variant="ghost" size="sm" :loading="loading" @click="loadAlbums">加载更多应用集</AppButton>
        </div>
      </template>

      <p v-if="listError" class="album-alert" role="alert">
        <i class="fas fa-circle-exclamation" aria-hidden="true"></i>
        <span>{{ listError }}</span>
      </p>

      <div v-if="checking" class="album-status-loading" role="status">
        <i class="fas fa-spinner fa-spin" aria-hidden="true"></i>
        <span>正在检查收录状态…</span>
      </div>

      <div v-if="membershipError" class="album-alert-row">
        <p class="album-alert" role="alert">
          <i class="fas fa-circle-exclamation" aria-hidden="true"></i>
          <span>{{ membershipError }}</span>
        </p>
        <AppButton variant="secondary" size="sm" @click="checkMembership">重试</AppButton>
      </div>

      <template v-if="selected && ready">
        <div v-if="included" class="album-included-badge" role="status">
          <i class="fas fa-check-circle" aria-hidden="true"></i>
          <span>已收录在此应用集，可更新推荐语</span>
        </div>
        <label class="album-field">
          <span class="album-field-label">推荐语 <span class="album-field-optional">（选填）</span></span>
          <textarea v-model.trim="note" class="album-textarea" :disabled="saving" rows="3" placeholder="写一句推荐理由，帮助酷友了解这个应用…" />
        </label>
      </template>

      <p v-if="saveError" class="album-alert" role="alert">
        <i class="fas fa-circle-exclamation" aria-hidden="true"></i>
        <span>{{ saveError }}</span>
      </p>
    </form>
    <template #footer>
      <AppButton variant="secondary" :disabled="saving" @click="close">{{ albums.length ? '取消' : '关闭' }}</AppButton>
      <AppButton v-if="albums.length" form="add-app-to-album" type="submit" :disabled="!selected || !ready || (included && note === originalNote)" :loading="saving">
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
import AppImage from '../common/AppImage.vue';
import LoadingState from '../common/LoadingState.vue';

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
.album-picker-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-size: 13.5px;
}
.album-picker-form p { margin: 0; }
.app-summary-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--border-light, var(--border));
  border-radius: 10px;
  background: var(--background-secondary);
}
.app-summary-row :deep(.app-summary-logo) {
  width: 36px;
  height: 36px;
  border-radius: 9px;
  flex-shrink: 0;
  object-fit: cover;
}
.app-summary-logo-fallback {
  width: 36px;
  height: 36px;
  border-radius: 9px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--brand-soft, rgba(15, 157, 88, 0.12));
  color: var(--brand-primary);
  font-size: 16px;
}
.app-summary-text {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.app-title {
  color: var(--text-primary);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.35;
  overflow-wrap: anywhere;
}
.app-package {
  color: var(--text-tertiary);
  font-size: 12px;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.album-empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 24px 16px;
  border-radius: 10px;
  background: var(--background-secondary);
  text-align: center;
}
.album-empty-state i {
  font-size: 24px;
  color: var(--text-tertiary);
  margin-bottom: 2px;
}
.album-empty-title {
  color: var(--text-primary);
  font-size: 14px;
  font-weight: 600;
}
.album-empty-desc {
  color: var(--text-tertiary);
  font-size: 12.5px;
  line-height: 1.5;
}
.album-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.album-field-label {
  color: var(--text-secondary);
  font-size: 12.5px;
  font-weight: 500;
}
.album-field-optional {
  color: var(--text-tertiary);
  font-weight: 400;
}
.album-select,
.album-textarea {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid var(--border);
  border-radius: 8px;
  color: var(--text-primary);
  background: var(--background-secondary);
  font-family: inherit;
  font-size: 13.5px;
  outline: none;
  color-scheme: light;
  transition: border-color var(--duration-fast) var(--ease-default), box-shadow var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default);
}
:global([data-theme="dark"] .album-select),
:global([data-theme="dark"] .album-textarea) {
  color-scheme: dark;
}
.album-select {
  height: 38px;
  padding: 0 10px;
}
.album-textarea {
  min-height: 78px;
  padding: 8px 10px;
  line-height: 1.5;
  resize: vertical;
}
.album-select:focus,
.album-textarea:focus {
  border-color: var(--brand-primary);
  background: var(--surface);
  box-shadow: 0 0 0 2px var(--brand-soft, rgba(15, 157, 88, 0.12));
}
.album-more-row {
  display: flex;
  justify-content: flex-end;
  margin-top: -6px;
}
.album-status-loading {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-secondary);
  font-size: 12.5px;
}
.album-included-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  align-self: flex-start;
  padding: 5px 10px;
  border-radius: 999px;
  background: var(--brand-soft, rgba(15, 157, 88, 0.12));
  color: var(--brand-primary);
  font-size: 12.5px;
  font-weight: 500;
}
.album-alert-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.album-alert-row .album-alert {
  flex: 1;
}
.album-alert {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(239, 68, 68, 0.1);
  color: var(--danger, #dc2626);
  font-size: 12.5px;
  line-height: 1.45;
}
</style>
