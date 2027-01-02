<template>
  <div v-pull-refresh="{ refresh: refreshMobilePage, disabled: mobileRefreshBusy || !authStore.isLoggedIn }" :data-reading-scroll="!embedded ? '' : undefined" :class="['page-container', { 'is-embedded': embedded }]" class="custom-scrollbar">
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
          <div class="album-info"><strong>{{ albumTitle(album) }}</strong><span>{{ album.intro || album.description || '暂无简介' }}</span><small>{{ Number(album.apknum ?? album.apkCount ?? album.apk_count ?? album.itemNum ?? 0) }} 个应用</small></div>
          <button type="button" class="edit-button" title="编辑专辑" @click.stop="openEdit(album)"><i class="fas fa-pen"></i></button>
        </article>
      </div>

      <section v-if="selectedAlbum" class="detail-panel">
        <div class="detail-header">
          <div class="detail-header-copy">
            <h3>{{ albumTitle(selectedAlbum) }}</h3>
            <p>{{ selectedAlbum.intro || selectedAlbum.description || '暂无简介' }}</p>
          </div>
          <div class="album-detail-actions">
            <AppButton variant="secondary" size="sm" icon="fas fa-arrow-up-wide-short" :disabled="detailLoading || actionLoading" @click="openOrder">调整顺序</AppButton>
            <AppButton variant="soft" size="sm" icon="fas fa-plus" :disabled="detailLoading || actionLoading" @click="openAppPicker">添加应用</AppButton>
          </div>
        </div>
        <LoadingState v-if="detailLoading" text="正在读取专辑应用..." />
        <EmptyState v-else-if="!albumItems.length" title="专辑暂无应用" />
        <div v-else class="apk-list">
          <div v-for="item in albumItems" :key="appPackage(item) || String(item.id || item.aid)" class="apk-row">
            <AppImage v-if="item.logo || item.icon || item.pic" :src="item.logo || item.icon || item.pic" class="apk-logo" fit="contain" alt="" />
            <div v-else class="apk-logo apk-logo-fallback" aria-hidden="true"><i class="fas fa-cube"></i></div>
            <div class="apk-copy">
              <span class="apk-title">{{ appTitle(item) }}</span>
              <small v-if="appPackage(item)" class="apk-pkg">{{ appPackage(item) }}</small>
            </div>
            <button type="button" class="remove-button" title="从专辑移除" aria-label="从专辑移除" :disabled="actionLoading" @click="removeApk(item)"><i class="fas fa-trash"></i></button>
          </div>
        </div>
      </section>
    </template>

    <AppDialog :is-open="editorOpen" :title="editingId ? '编辑专辑' : '新建专辑'" :width="460" @close="editorOpen = false">
      <form class="album-form" @submit.prevent="saveAlbum"><label>标题<input v-model.trim="form.title" required maxlength="80" /></label><label>简介<textarea v-model.trim="form.intro" maxlength="300" rows="4"></textarea></label><label>封面<input type="file" accept="image/*" @change="uploadCover" /><span class="form-hint">{{ form.cover ? '已上传封面' : '可选，使用真实 uploadImage 接口' }}</span></label><div class="dialog-actions"><AppButton variant="secondary" type="button" @click="editorOpen = false">取消</AppButton><AppButton variant="primary" type="submit" :loading="actionLoading">保存</AppButton></div></form>
    </AppDialog>

    <AppDialog :is-open="addApkOpen" title="添加应用到专辑" :width="480" @close="!actionLoading && (addApkOpen = false)">
      <div class="album-search">
        <div class="album-search-field">
          <i class="fas fa-search album-search-icon" aria-hidden="true"></i>
          <input v-model="apkQuery" aria-label="搜索应用名称或包名" placeholder="搜索应用名称或包名" @keydown.enter.prevent="searchApps(true)" />
          <button v-if="apkQuery" type="button" class="album-search-clear" aria-label="清空搜索" @click="apkQuery = ''"><i class="fas fa-times" aria-hidden="true"></i></button>
        </div>
        <AppButton size="sm" :disabled="!apkQuery.trim()" :loading="searchingApps" @click="searchApps(true)">搜索</AppButton>
      </div>
      <LoadingState v-if="searchingApps && !apkMatches.length" text="正在搜索应用…" />
      <p v-if="searchAppsError" role="alert" class="form-error">{{ searchAppsError }}</p>
      <p v-else-if="searchedApps && !searchingApps && !apkMatches.length" class="search-empty-hint">未找到相关应用，可尝试更换关键词或手动填写</p>
      <div v-if="apkMatches.length" class="apk-list album-search-results custom-scrollbar">
        <button
          v-for="item in apkMatches"
          :key="item.packageName"
          type="button"
          class="apk-row album-search-result"
          :disabled="actionLoading || albumItems.some(app => appPackage(app) === item.packageName)"
          @click="addApk(item)"
        >
          <AppImage v-if="item.logo" :src="item.logo" class="apk-logo" fit="contain" alt="" />
          <div v-else class="apk-logo apk-logo-fallback" aria-hidden="true"><i class="fas fa-cube"></i></div>
          <div class="apk-copy">
            <span class="apk-title">{{ item.title }}</span>
            <small class="apk-pkg">{{ item.packageName }}</small>
          </div>
          <span v-if="albumItems.some(app => appPackage(app) === item.packageName)" class="search-result-badge is-added">
            <i class="fas fa-check" aria-hidden="true"></i>已添加
          </span>
          <span v-else class="search-result-badge is-add">
            <i class="fas fa-plus" aria-hidden="true"></i>添加
          </span>
        </button>
        <div v-if="moreApps && !searchingApps" class="search-load-more">
          <AppButton variant="ghost" size="sm" @click="searchApps(false)">加载更多</AppButton>
        </div>
      </div>
      <details class="album-manual">
        <summary><i class="fas fa-pen-to-square" aria-hidden="true"></i><span>手动填写包名添加</span></summary>
        <form class="album-form" @submit.prevent="addApk()"><label>包名<input v-model.trim="apkForm.packageName" required placeholder="com.example.app" /></label><label>应用名称<input v-model.trim="apkForm.title" required placeholder="输入应用名称" /></label><label>应用链接<input v-model.trim="apkForm.url" placeholder="https://www.coolapk.com/apk/..." /></label><div class="dialog-actions"><AppButton variant="primary" size="sm" type="submit" :loading="actionLoading">添加</AppButton></div></form>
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
const orderItems = ref<{ id: string; title: string; subtitle?: string; icon?: string }[]>([]);
let originalOrder: string[] = [];
const orderChanged = computed(() => orderItems.value.some((item, index) => item.id !== originalOrder[index]));

function albumId(album: any) { return String(album?.id || album?.albumId || album?.album_id || album?.entityId || ''); }
function albumTitle(album: any) { return album?.title || album?.name || '未命名专辑'; }
function albumCover(album: any) { return album?.cover || album?.pic || album?.logo || ''; }
function appPackage(app: any) { return String(app?.packageName || app?.package_name || app?.apkname || app?.apkName || '').trim(); }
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
  try {
    const id = albumId(album);
    const res = await CoolapkTauriAPI.getAlbumDetail(id);
    if (sequence !== selectSequence) return;
    const detail = res?.data || {};
    selectedAlbum.value = { ...album, ...detail };
    let list: any[] = Array.isArray(detail.apkList) ? detail.apkList : (Array.isArray(detail.apkRows) ? detail.apkRows : (Array.isArray(detail.data) ? detail.data : []));
    // 酷安 /v6/album/detail 不返回应用清单，改用 /v6/album/allApkList 补齐完整应用列表。
    const uid = String(authStore.user?.uid || '');
    if (!list.length && uid && typeof CoolapkTauriAPI.getAlbumAppsForOrder === 'function') {
      try {
        const full = await CoolapkTauriAPI.getAlbumAppsForOrder(id, uid);
        if (sequence !== selectSequence) return;
        if (full?.code === 200 && Array.isArray(full.data)) {
          list = full.data.filter((item: any) => !item?.entityType || /^(?:albumItem|apk|app)$/i.test(item.entityType));
        }
      } catch { /* 回退接口失败时保留详情已有数据 */ }
    }
    albumItems.value = list;
    const card = albums.value.find(item => albumId(item) === id);
    if (card) card.apknum = list.length;
  }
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
    const entries = items.map(item => ({ id: appPackage(item), title: appTitle(item), subtitle: appPackage(item), icon: item.logo || item.icon || item.pic || '' }));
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
  const packageName = appPackage(item); if (!packageName) return;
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
.edit-button, .remove-button { display: inline-flex; align-items: center; justify-content: center; border: 0; cursor: pointer; transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default); }
.edit-button { position: absolute; top: 10px; right: 10px; width: 30px; height: 30px; border-radius: 50%; background: rgba(15, 23, 42, 0.5); color: #ffffff; font-size: 12px; }
.edit-button:hover { background: var(--brand-primary); color: #ffffff; }
.remove-button { width: 32px; height: 32px; flex-shrink: 0; border-radius: var(--radius-control); background: transparent; color: var(--text-tertiary); font-size: 13px; }
.remove-button:hover { background: rgba(239, 68, 68, 0.1); color: var(--danger); }
.detail-panel { margin-top: var(--space-5); padding: var(--space-4); border: 1px solid var(--border); border-radius: var(--radius-card); background: var(--surface); }
.detail-header { flex-wrap: wrap; gap: 12px; }
.detail-header-copy { min-width: 0; flex: 1 1 200px; }
.detail-header h3 { margin: 0; font-size: 16px; color: var(--text-primary); }
.detail-header p { margin: 4px 0 0; }
.album-detail-actions, .album-search { display: flex; align-items: center; gap: 8px; }
.album-detail-actions { justify-content: flex-end; flex-wrap: wrap; flex-shrink: 0; }
.album-search-field { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; height: 38px; padding: 0 10px; border: 1px solid var(--border); border-radius: var(--radius-control); background: var(--background); transition: border-color var(--duration-fast) var(--ease-default), box-shadow var(--duration-fast) var(--ease-default); }
.album-search-field:focus-within { border-color: var(--brand-primary); box-shadow: 0 0 0 3px var(--brand-soft); }
.album-search-icon { color: var(--text-tertiary); font-size: 13px; flex-shrink: 0; }
.album-search input { min-width: 0; width: 100%; padding: 0; border: 0; background: transparent; color: var(--text-primary); font-size: 14px; outline: none; }
.album-search-clear { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border: 0; border-radius: 50%; background: var(--surface-hover); color: var(--text-tertiary); font-size: 11px; cursor: pointer; }
.album-search-clear:hover { color: var(--text-primary); }
.album-search-results { max-height: 272px; overflow-y: auto; padding-right: 2px; }
.album-search-result { width: 100%; text-align: left; border: 1px solid var(--border-light); cursor: pointer; transition: background-color var(--duration-fast) var(--ease-default), border-color var(--duration-fast) var(--ease-default); }
.album-search-result:hover:not(:disabled) { background: var(--surface-hover); border-color: var(--brand-primary); }
.album-search-result:disabled { opacity: 0.68; cursor: default; }
.search-result-badge { flex-shrink: 0; display: inline-flex; align-items: center; gap: 4px; padding: 3px 9px; border-radius: var(--radius-pill); font-size: 12px; font-weight: 500; }
.search-result-badge.is-add { background: var(--brand-soft); color: var(--brand-primary); }
.search-result-badge.is-added { background: var(--surface-hover); color: var(--text-tertiary); }
.search-result-badge i { font-size: 10px; }
.search-load-more { display: flex; justify-content: center; padding-top: 4px; }
.search-empty-hint { margin: 14px 0 0; text-align: center; color: var(--text-tertiary); font-size: 13px; }
.album-manual { margin-top: 14px; padding: 10px 12px; border: 1px solid var(--border-light); border-radius: var(--radius-control); background: var(--background); color: var(--text-secondary); }
.album-manual summary { display: flex; align-items: center; gap: 8px; cursor: pointer; font-size: 13px; font-weight: 500; color: var(--text-secondary); list-style: none; }
.album-manual summary::-webkit-details-marker { display: none; }
.album-manual summary::after { content: '\f078'; font-family: 'Font Awesome 6 Free', 'Font Awesome 7 Free'; font-weight: 900; margin-left: auto; font-size: 11px; color: var(--text-tertiary); transition: transform var(--duration-fast) var(--ease-default); }
.album-manual[open] summary { margin-bottom: 12px; color: var(--text-primary); }
.album-manual[open] summary::after { transform: rotate(180deg); }
.form-error { margin: 10px 0 0; padding: 8px 12px; border-radius: var(--radius-control); background: rgba(239, 68, 68, 0.08); color: var(--danger); font-size: 13px; }
.apk-list { display: flex; flex-direction: column; gap: 8px; margin-top: var(--space-4); }
.apk-row { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: var(--radius-control); background: var(--background); color: var(--text-primary); }
.apk-logo { width: 34px; height: 34px; flex-shrink: 0; border-radius: 8px; overflow: hidden; }
.apk-logo-fallback { display: flex; align-items: center; justify-content: center; background: var(--surface-hover); color: var(--text-tertiary); font-size: 15px; }
.apk-copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.apk-title { color: var(--text-primary); font-size: 14px; font-weight: 500; line-height: 1.35; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.apk-pkg { color: var(--text-tertiary); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.album-form { display: flex; flex-direction: column; gap: 12px; }
.album-form label { display: flex; flex-direction: column; gap: 6px; color: var(--text-secondary); font-size: 13px; }
.album-form input, .album-form textarea { padding: 8px 10px; border: 1px solid var(--border); border-radius: var(--radius-control); background: var(--surface); color: var(--text-primary); font-size: 14px; font-family: inherit; outline: none; }
.album-form input:focus, .album-form textarea:focus { border-color: var(--brand-primary); box-shadow: 0 0 0 3px var(--brand-soft); }
.dialog-actions { justify-content: flex-end; }
.empty-wrapper { display: flex; flex-direction: column; align-items: center; gap: var(--space-4); padding: var(--space-10) 0; }
</style>
