<template>
  <div v-pull-refresh="{ refresh: refreshMobilePage, disabled: mobileRefreshBusy || !authStore.isLoggedIn }" :class="['page-container', { 'is-embedded': embedded }]" class="custom-scrollbar">
    <div v-if="!embedded" class="page-header">
      <div class="header-main">
        <div class="header-titles"><h2 class="page-title"><i class="fas fa-layer-group icon"></i> 我的专辑</h2><span class="page-subtitle">管理账号创建的应用专辑，数据来自酷安云端</span></div>
        <div class="header-actions">
          <AppButton v-if="!embedded" variant="secondary" size="sm" icon="fas fa-sync-alt" :loading="loading" @click="loadAlbums">刷新</AppButton>
          <AppButton variant="primary" size="sm" icon="fas fa-plus" @click="openCreate">新建专辑</AppButton>
        </div>
      </div>
    </div>

    <DemoLoginState v-if="authStore.isWebDemo && !authStore.isLoggedIn" />
    <div v-else-if="!authStore.isLoggedIn" class="empty-wrapper"><EmptyState title="登录后管理我的专辑" description="专辑列表和写入操作都需要酷安登录态" /><AppButton variant="primary" size="sm" @click="authStore.openLoginModal()">立即登录</AppButton></div>
    <template v-else>
      <div v-if="embedded" class="embedded-actions">
        <AppButton variant="primary" size="sm" icon="fas fa-plus" @click="openCreate">新建专辑</AppButton>
      </div>
      <LoadingState v-if="loading && !albums.length" text="正在读取我的专辑..." />
      <ErrorState v-else-if="error && !albums.length" title="专辑加载失败" :message="error" @retry="loadAlbums" />
      <EmptyState v-else-if="!albums.length" title="暂无我的专辑" description="创建一个专辑来整理常用应用" />
      <div v-else class="album-grid">
        <article v-for="album in albums" :key="albumId(album)" class="album-card" :class="{ active: selectedId === albumId(album) }" @click="selectAlbum(album)">
          <AppImage v-if="albumCover(album)" :src="albumCover(album)" class="album-cover" fit="cover" :alt="albumTitle(album)" />
          <div v-else class="album-cover album-cover-fallback"><i class="fas fa-layer-group"></i></div>
          <div class="album-info"><strong>{{ albumTitle(album) }}</strong><span>{{ album.intro || album.description || '暂无简介' }}</span><small>{{ Number(album.apkCount || album.apk_count || album.itemNum || 0) }} 个应用</small></div>
          <button type="button" class="edit-button" title="编辑专辑" @click.stop="openEdit(album)"><i class="fas fa-pen"></i></button>
        </article>
      </div>

      <section v-if="selectedAlbum" class="detail-panel">
        <div class="detail-header"><div><h3>{{ albumTitle(selectedAlbum) }}</h3><p>{{ selectedAlbum.intro || selectedAlbum.description || '暂无简介' }}</p></div><div class="album-detail-actions"><AppButton variant="ghost" size="sm" :disabled="detailLoading || actionLoading" @click="openOrder">调整顺序</AppButton><AppButton variant="secondary" size="sm" icon="fas fa-plus" :disabled="detailLoading || actionLoading" @click="openAppPicker">添加应用</AppButton></div></div>
        <LoadingState v-if="detailLoading" text="正在读取专辑应用..." />
        <EmptyState v-else-if="!albumItems.length" title="专辑暂无应用" />
        <div v-else class="apk-list"><div v-for="item in albumItems" :key="String(item.packageName || item.package_name || item.id)" class="apk-row"><AppImage :src="item.logo || item.icon" class="apk-logo" fit="contain" alt="" /><span>{{ item.title || item.name || item.packageName }}</span><button type="button" class="remove-button" :disabled="actionLoading" @click="removeApk(item)"><i class="fas fa-trash"></i></button></div></div>
      </section>
    </template>

    <AppDialog :is-open="editorOpen" :title="editingId ? '编辑专辑' : '新建专辑'" :width="460" @close="editorOpen = false">
      <form class="album-form" @submit.prevent="saveAlbum"><label>标题<input v-model.trim="form.title" required maxlength="80" /></label><label>简介<textarea v-model.trim="form.intro" maxlength="300" rows="4"></textarea></label><label>封面<input type="file" accept="image/*" @change="uploadCover" /><span class="form-hint">{{ form.cover ? '已上传封面' : '可选，使用真实 uploadImage 接口' }}</span></label><div class="dialog-actions"><AppButton variant="secondary" type="button" @click="editorOpen = false">取消</AppButton><AppButton variant="primary" type="submit" :loading="actionLoading">保存</AppButton></div></form>
    </AppDialog>

    <AppDialog :is-open="addApkOpen" title="添加应用到专辑" :width="480" @close="!actionLoading && (addApkOpen = false)">
      <div class="album-search"><input v-model="apkQuery" aria-label="搜索应用名称或包名" placeholder="搜索应用名称或包名" @keydown.enter.prevent="searchApps(true)" /><AppButton size="sm" :disabled="!apkQuery.trim()" @click="searchApps(true)">搜索</AppButton></div>
      <LoadingState v-if="searchingApps" text="正在搜索应用…" />
      <p v-if="searchAppsError" role="alert" class="form-error">{{ searchAppsError }}</p>
      <p v-else-if="searchedApps && !searchingApps && !apkMatches.length" class="form-hint">未找到相关应用</p>
      <div v-if="apkMatches.length" class="apk-list">
        <button v-for="item in apkMatches" :key="item.packageName" type="button" class="apk-row album-search-result" :disabled="actionLoading || albumItems.some(app => appPackage(app) === item.packageName)" @click="addApk(item)">
          <AppImage v-if="item.logo" :src="item.logo" class="apk-logo" fit="contain" alt="" /><span>{{ item.title }}</span><i class="fas fa-plus" aria-hidden="true"></i>
        </button>
        <AppButton v-if="moreApps && !searchingApps" variant="ghost" size="sm" @click="searchApps(false)">加载更多</AppButton>
      </div>
      <details class="album-manual"><summary>手动填写</summary>
        <form class="album-form" @submit.prevent="addApk()"><label>包名<input v-model.trim="apkForm.packageName" required placeholder="com.example.app" /></label><label>应用名称<input v-model.trim="apkForm.title" required /></label><label>应用链接<input v-model.trim="apkForm.url" placeholder="https://www.coolapk.com/apk/..." /></label><div class="dialog-actions"><AppButton variant="primary" type="submit" :loading="actionLoading">添加</AppButton></div></form>
      </details>
    </AppDialog>

    <AppDialog :is-open="orderOpen" title="调整应用顺序" :width="480" @close="!orderSaving && (orderOpen = false)">
      <LoadingState v-if="orderLoading" text="正在读取完整应用列表…" />
      <ErrorState v-else-if="orderLoadError" title="无法读取应用列表" :message="orderLoadError" @retry="openOrder" />
      <EmptyState v-else-if="!orderItems.length" title="暂无应用可以排序" />
      <ManualOrderList v-else :items="orderItems" :disabled="orderSaving" @move="moveApp" />
      <p v-if="orderSaveError" class="form-error" role="alert">{{ orderSaveError }}</p>
      <template #footer><AppButton variant="ghost" :disabled="orderSaving" @click="orderOpen = false">取消</AppButton><AppButton :loading="orderSaving" :disabled="!orderChanged || orderLoading || !!orderLoadError" @click="saveOrder">保存顺序</AppButton></template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import DemoLoginState from '../components/common/DemoLoginState.vue';
import { vPullRefresh } from '../directives/pullRefresh';
import { computed, onMounted, ref, watch } from 'vue';
import AppButton from '../components/common/AppButton.vue';
import AppDialog from '../components/common/AppDialog.vue';
import AppImage from '../components/common/AppImage.vue';
import LoadingState from '../components/common/LoadingState.vue';
import EmptyState from '../components/common/EmptyState.vue';
import ErrorState from '../components/common/ErrorState.vue';
import ManualOrderList from '../components/common/ManualOrderList.vue';
import { CoolapkTauriAPI } from '../api/coolapk';
import { useAuthStore } from '../stores/auth';
import { showToast } from '../utils/toast';
import { requestConfirmation } from '../utils/confirm';
import { getErrorMessage } from '../utils/errors';

const authStore = useAuthStore();
const { embedded = false } = defineProps<{ embedded?: boolean }>();
const albums = ref<any[]>([]);
const selectedAlbum = ref<any>(null);
const selectedId = computed(() => selectedAlbum.value ? albumId(selectedAlbum.value) : '');
const albumItems = ref<any[]>([]);
const loading = ref(false);
const detailLoading = ref(false);
const actionLoading = ref(false);
const error = ref('');
const editorOpen = ref(false);
const addApkOpen = ref(false);
const editingId = ref('');
const form = ref({ title: '', intro: '', cover: '' });
const apkForm = ref({ packageName: '', title: '', url: '' });
const apkQuery = ref('');
const apkMatches = ref<{ packageName: string; title: string; url: string; logo: string }[]>([]);
const searchingApps = ref(false);
const searchedApps = ref(false);
const searchAppsError = ref('');
const moreApps = ref(false);
let searchRevision = 0;
let searchPage = 0;
const orderOpen = ref(false);
const orderLoading = ref(false);
const orderSaving = ref(false);
const orderLoadError = ref('');
const orderSaveError = ref('');
const orderItems = ref<{ id: string; title: string }[]>([]);
let originalOrder: string[] = [];
const orderChanged = computed(() => orderItems.value.some((item, index) => item.id !== originalOrder[index]));

function albumId(album: any) { return String(album?.id || album?.albumId || album?.album_id || album?.entityId || ''); }
function albumTitle(album: any) { return album?.title || album?.name || '未命名专辑'; }
function albumCover(album: any) { return album?.cover || album?.pic || album?.logo || ''; }
function appPackage(app: any) { return String(app?.packageName || app?.package_name || '').trim(); }
function appTitle(app: any) { return String(app?.appName || app?.title || app?.name || appPackage(app)); }

async function loadAlbums() {
  const uid = String(authStore.user?.uid || '');
  if (!uid) return;
  loading.value = true; error.value = '';
  const isCurrent = () => authStore.isLoggedIn && String(authStore.user?.uid || '') === uid;
  try { const res = await CoolapkTauriAPI.getUserAlbumList(uid); if (isCurrent()) albums.value = Array.isArray(res?.data) ? res.data : []; }
  catch (err: any) { if (isCurrent()) error.value = err?.message || '加载失败，请检查网络'; }
  finally { if (isCurrent()) loading.value = false; }
}

// 详情请求序号：快速先后点击两个专辑时，慢的旧详情响应不得覆盖新选中的专辑（R3-2.5）。
let selectSequence = 0;

async function selectAlbum(album: any) {
  const sequence = ++selectSequence;
  addApkOpen.value = false;
  orderOpen.value = false;
  selectedAlbum.value = album; detailLoading.value = true; albumItems.value = [];
  try { const res = await CoolapkTauriAPI.getAlbumDetail(albumId(album)); if (sequence !== selectSequence) return; const detail = res?.data || {}; selectedAlbum.value = { ...album, ...detail }; albumItems.value = Array.isArray(detail.apkList) ? detail.apkList : (Array.isArray(detail.data) ? detail.data : []); }
  // 专辑详情读取失败不写入列表级 error：列表级 error 仅表达「专辑列表加载失败」。
  catch (err: any) { if (sequence === selectSequence) showToast(err?.message || '读取专辑详情失败', 'error'); }
  finally { if (sequence === selectSequence) detailLoading.value = false; }
}

function openCreate() { editingId.value = ''; form.value = { title: '', intro: '', cover: '' }; editorOpen.value = true; }
function openEdit(album: any) { editingId.value = albumId(album); form.value = { title: albumTitle(album), intro: album.intro || album.description || '', cover: albumCover(album) }; editorOpen.value = true; }

async function uploadCover(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]; if (!file) return;
  try { const res: any = await CoolapkTauriAPI.uploadImage(new Uint8Array(await file.arrayBuffer()), file.name, file.type, 'album'); form.value.cover = String(res?.data?.url || res?.data || ''); }
  catch (err: any) { showToast(err?.message || '封面上传失败', 'error'); }
}

async function saveAlbum() {
  actionLoading.value = true;
  try {
    if (editingId.value) await CoolapkTauriAPI.editAlbum(editingId.value, form.value.title, form.value.intro, form.value.cover); else await CoolapkTauriAPI.createAlbum(form.value.title, form.value.intro, form.value.cover);
    editorOpen.value = false;
    // 编辑的是当前选中的专辑时，同步合并新标题/简介，详情面板不再停留旧文案（R3-2.7）。
    if (selectedAlbum.value && albumId(selectedAlbum.value) === editingId.value) {
      selectedAlbum.value = { ...selectedAlbum.value, title: form.value.title, name: form.value.title, intro: form.value.intro };
    }
    await loadAlbums();
  }
  // 写操作失败用 toast 呈现并保留对话框打开状态，不污染列表级 error。
  catch (err: any) { showToast(err?.message || '保存专辑失败', 'error'); }
  finally { actionLoading.value = false; }
}

function openAppPicker() {
  apkQuery.value = '';
  addApkOpen.value = true;
}

watch([apkQuery, addApkOpen], () => {
  ++searchRevision;
  apkMatches.value = [];
  searchPage = 0;
  searchAppsError.value = '';
  searchingApps.value = searchedApps.value = moreApps.value = false;
});

async function searchApps(reset: boolean) {
  const query = apkQuery.value.trim();
  if (!query || searchingApps.value) return;
  const revision = ++searchRevision;
  const nextPage = reset ? 1 : searchPage + 1;
  searchingApps.value = true;
  searchAppsError.value = '';
  try {
    const response = await CoolapkTauriAPI.searchApks(query, nextPage);
    if (revision !== searchRevision) return;
    if (response?.code !== 200 || !Array.isArray(response.data)) throw new Error(response?.message || '应用搜索失败');
    const unique = new Map((reset ? [] : apkMatches.value).map(item => [item.packageName, item]));
    const previousSize = unique.size;
    for (const item of response.data) {
      const packageName = appPackage(item);
      if (packageName) unique.set(packageName, { packageName, title: appTitle(item), logo: item.logo || item.icon || '', url: `https://www.coolapk.com/apk/${encodeURIComponent(packageName)}` });
    }
    apkMatches.value = [...unique.values()];
    moreApps.value = unique.size > previousSize;
    searchPage = nextPage;
    searchedApps.value = true;
  } catch (failure) {
    if (revision === searchRevision) searchAppsError.value = getErrorMessage(failure, '应用搜索失败');
  } finally {
    if (revision === searchRevision) searchingApps.value = false;
  }
}

async function openOrder() {
  const uid = String(authStore.user?.uid || '');
  if (!uid || !selectedId.value) return;
  const sequence = selectSequence;
  orderItems.value = [];
  orderOpen.value = true;
  orderLoading.value = true;
  orderLoadError.value = orderSaveError.value = '';
  try {
    const result = await CoolapkTauriAPI.getAlbumAppsForOrder(selectedId.value, uid);
    if (sequence !== selectSequence || !orderOpen.value) return;
    if (result?.code !== 200 || !Array.isArray(result.data)) throw new Error(result?.message || '读取完整应用列表失败');
    const items = (result.data as any[]).filter(item => !item.entityType || /^(?:albumItem|apk|app)$/i.test(item.entityType));
    const entries = items.map(item => ({ id: appPackage(item), title: appTitle(item) }));
    if (entries.some(item => !item.id) || new Set(entries.map(item => item.id)).size !== entries.length) throw new Error('应用列表包含无效或重复的包名');
    originalOrder = entries.map(item => item.id);
    orderItems.value = entries;
  } catch (failure) {
    if (sequence === selectSequence) orderLoadError.value = getErrorMessage(failure, '读取完整应用列表失败');
  } finally {
    if (sequence === selectSequence) orderLoading.value = false;
  }
}

function moveApp(from: number, to: number) {
  const [item] = orderItems.value.splice(from, 1);
  if (item) orderItems.value.splice(to, 0, item);
}

async function saveOrder() {
  const uid = String(authStore.user?.uid || '');
  const album = selectedAlbum.value;
  const sequence = selectSequence;
  if (!uid || !album || orderSaving.value || !orderChanged.value) return;
  orderSaving.value = true;
  orderSaveError.value = '';
  try {
    await CoolapkTauriAPI.setAlbumAppOrder(albumId(album), orderItems.value.map(item => item.id), uid);
    if (sequence !== selectSequence) return;
    showToast('已保存应用顺序', 'success');
    await selectAlbum(album);
  } catch (failure) {
    if (sequence === selectSequence) orderSaveError.value = getErrorMessage(failure, '保存应用顺序失败');
  } finally { orderSaving.value = false; }
}

async function addApk(app = apkForm.value) {
  const album = selectedAlbum.value;
  const sequence = selectSequence;
  if (!album || actionLoading.value) return;
  actionLoading.value = true;
  try { await CoolapkTauriAPI.addAlbumApk(albumId(album), app.packageName, app.title, app.url); if (sequence === selectSequence) { apkForm.value = { packageName: '', title: '', url: '' }; await selectAlbum(album); } }
  catch (err: any) { if (sequence === selectSequence) showToast(err?.message || '添加应用失败', 'error'); }
  finally { actionLoading.value = false; }
}

async function removeApk(item: any) {
  if (!selectedAlbum.value) return;
  const packageName = String(item?.packageName || item?.package_name || ''); if (!packageName) return;
  // 云端写操作加一次确认，避免误触垃圾桶直接把应用移出专辑（R3-2.6）。
  const confirmed = await requestConfirmation({
    title: '移除应用',
    message: `确定把「${String(item?.title || item?.name || packageName)}」从该专辑移除吗？`,
    confirmText: '移除',
    danger: true,
  });
  if (!confirmed) return;
  actionLoading.value = true;
  try { await CoolapkTauriAPI.deleteAlbumApk(albumId(selectedAlbum.value), packageName); await selectAlbum(selectedAlbum.value); }
  catch (err: any) { showToast(err?.message || '移除应用失败', 'error'); }
  finally { actionLoading.value = false; }
}

watch(() => authStore.user?.uid, () => {
  ++selectSequence;
  selectedAlbum.value = null;
  albumItems.value = [];
  albums.value = [];
  addApkOpen.value = orderOpen.value = false;
  if (authStore.isLoggedIn) void loadAlbums();
});
onMounted(() => { if (authStore.isLoggedIn) void loadAlbums(); });

// 移动端下拉刷新复用当前页面的数据加载，保留筛选与页面实例。
const mobileRefreshBusy = computed(() => loading.value);
async function refreshMobilePage() { await loadAlbums(); }
</script>

<style scoped>
.page-container { width: 100%; height: 100%; overflow-y: auto; padding: var(--space-5); box-sizing: border-box; }
.page-container.is-embedded { height: auto; overflow: visible; padding: 0; }
.page-header { margin-bottom: var(--space-5); }
.embedded-actions { display: flex; justify-content: flex-end; padding: var(--space-3) var(--space-4) 0; }
.header-main, .header-actions, .detail-header, .dialog-actions { display: flex; align-items: center; gap: var(--space-3); }
.header-main, .detail-header { justify-content: space-between; }
.header-titles { display: flex; flex-direction: column; gap: 4px; }
.page-title { margin: 0; display: flex; align-items: center; gap: var(--space-3); color: var(--text-primary); font-size: var(--font-size-title-lg); }
.page-title .icon { color: var(--brand-primary); }
.page-subtitle, .detail-header p, .album-info span, .album-info small, .form-hint { color: var(--text-tertiary); font-size: var(--font-size-caption); }
.album-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: var(--space-4); }
.album-card { position: relative; overflow: hidden; border: 1px solid var(--border); border-radius: var(--radius-card); background: var(--surface); cursor: pointer; }
.album-card.active, .album-card:hover { border-color: var(--brand-primary); }
.album-cover { width: 100%; height: 130px; object-fit: cover; background: var(--background); }
.album-cover-fallback { display: flex; align-items: center; justify-content: center; color: var(--brand-primary); font-size: 32px; }
.album-info { display: flex; flex-direction: column; gap: 6px; padding: var(--space-3); }
.album-info strong { color: var(--text-primary); }
.album-info span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.edit-button, .remove-button { border: 0; background: transparent; color: var(--text-tertiary); cursor: pointer; }
.edit-button { position: absolute; top: 10px; right: 10px; }
.edit-button:hover, .remove-button:hover { color: var(--danger); }
.detail-panel { margin-top: var(--space-5); padding: var(--space-4); border: 1px solid var(--border); border-radius: var(--radius-card); background: var(--surface); }
.detail-header h3, .detail-header p { margin: 0; }
.detail-header p { margin-top: 4px; }
.album-detail-actions, .album-search { display: flex; align-items: center; gap: 8px; }
.album-detail-actions { justify-content: flex-end; flex-wrap: wrap; flex-shrink: 0; }
.album-search input { min-width: 0; width: 100%; padding: 8px 10px; border: 1px solid var(--border); border-radius: var(--radius-control); color: var(--text-primary); }
.album-search-result { width: 100%; text-align: left; cursor: pointer; }
.album-search-result:hover { background: var(--surface-hover); }
.album-search-result:disabled { opacity: .55; }
.album-manual { margin-top: 14px; color: var(--text-secondary); }
.album-manual summary { cursor: pointer; margin-bottom: 8px; }
.form-error { color: var(--danger); font-size: 13px; }
.apk-list { display: flex; flex-direction: column; gap: var(--space-2); margin-top: var(--space-4); }
.apk-row { display: flex; align-items: center; gap: var(--space-3); padding: var(--space-2) var(--space-3); border-radius: var(--radius-control); background: var(--background); color: var(--text-primary); }
.apk-logo { width: 32px; height: 32px; }
.apk-row span { flex: 1; }
.album-form { display: flex; flex-direction: column; gap: var(--space-4); }
.album-form label { display: flex; flex-direction: column; gap: var(--space-2); color: var(--text-secondary); font-size: var(--font-size-sub); }
.album-form input, .album-form textarea { padding: 9px 10px; border: 1px solid var(--border); border-radius: var(--radius-control); background: var(--background); color: var(--text-primary); font: inherit; }
.dialog-actions { justify-content: flex-end; }
.empty-wrapper { display: flex; flex-direction: column; align-items: center; gap: var(--space-4); padding: var(--space-10) 0; }
</style>
