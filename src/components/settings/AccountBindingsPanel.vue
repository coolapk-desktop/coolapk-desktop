<template>
  <section class="binding-panel" aria-label="手机和邮箱绑定">
    <div class="binding-header">
      <div class="binding-header-text">
        <h3>账号绑定</h3>
        <span class="binding-subtitle">在酷安账号中心完成验证和换绑</span>
      </div>
      <AppButton size="sm" variant="ghost" :loading="loading" @click="load">
        <i class="fas fa-rotate-right binding-btn-icon" aria-hidden="true"></i>刷新状态
      </AppButton>
    </div>

    <div class="binding-list">
      <div v-for="item in channels" :key="item.field" class="binding-row">
        <div class="binding-row-main">
          <span class="binding-icon" :class="{ 'is-bound': isBound(item.field) }" aria-hidden="true">
            <i :class="item.icon"></i>
          </span>
          <div class="binding-info">
            <div class="binding-title-line">
              <strong>{{ item.label }}</strong>
              <span class="binding-badge" :class="statusClass(item.field)">{{ status(item.field) }}</span>
            </div>
            <small v-if="maskedContact(item.field)" class="binding-detail">{{ maskedContact(item.field) }}</small>
          </div>
        </div>
        <AppButton size="sm" variant="secondary" @click="openBinding(item.field)">管理{{ item.label }}</AppButton>
      </div>
    </div>

    <p v-if="error" class="binding-error" role="alert">
      <i class="fas fa-circle-exclamation" aria-hidden="true"></i>
      <span>{{ error }}</span>
    </p>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import AppButton from '../common/AppButton.vue';
import { useAuthStore } from '../../stores/auth';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { getErrorMessage } from '../../utils/errors';

const auth = useAuthStore();
const account = computed(() => auth.isLoggedIn ? String(auth.user?.uid || '') : '');
const channels = [
  { field: 'mobile', label: '手机号', icon: 'fas fa-mobile-screen-button' },
  { field: 'email', label: '邮箱', icon: 'far fa-envelope' },
] as const;
type Channel = typeof channels[number]['field'];
const profile = ref<Record<string, unknown>>({});
const loading = ref(false);
const error = ref('');
let revision = 0;

function rawStatus(field: Channel) {
  return profile.value[field + 'status'] ?? profile.value[field + 'Status'];
}

function isBound(field: Channel) {
  const raw = rawStatus(field);
  return raw === 1 || raw === '1' || raw === true;
}

function status(field: Channel) {
  if (loading.value) return '读取中…';
  const raw = rawStatus(field);
  if (raw === 1 || raw === '1' || raw === true) return '已绑定';
  if (raw === 0 || raw === '0' || raw === false) return '未绑定';
  return '可在账号中心查看';
}

function statusClass(field: Channel) {
  if (loading.value) return 'is-loading';
  const raw = rawStatus(field);
  if (raw === 1 || raw === '1' || raw === true) return 'is-bound';
  if (raw === 0 || raw === '0' || raw === false) return 'is-unbound';
  return 'is-unknown';
}

function maskedContact(field: Channel) {
  if (loading.value || !isBound(field)) return '';
  const value = String(profile.value[field] || '').trim();
  if (!value) return '';
  // 忽略酷安未绑邮箱时生成的占位邮箱地址。
  if (field === 'email' && /\.mobile@coolapk\.com$/i.test(value)) return '';
  return value;
}

async function load() {
  const uid = account.value;
  const version = ++revision;
  profile.value = {};
  error.value = '';
  if (!uid) { loading.value = false; return; }
  loading.value = true;
  try {
    const result = await CoolapkTauriAPI.getMyProfile(uid);
    if (version !== revision) return;
    if (result?.code !== 200 || !result.data) throw new Error(result?.message || '读取绑定状态失败');
    profile.value = result.data;
  } catch (failure) {
    if (version === revision) error.value = getErrorMessage(failure, '读取绑定状态失败');
  } finally {
    if (version === revision) loading.value = false;
  }
}

async function openBinding(field: Channel) {
  if (!account.value) return;
  error.value = '';
  try { await CoolapkTauriAPI.openUrl('https://account.coolapk.com/account/bind?type=' + field, 'system'); }
  catch (failure) { error.value = getErrorMessage(failure, '无法打开酷安账号中心'); }
}

watch(account, load, { immediate: true });
onBeforeUnmount(() => { revision++; });
</script>

<style scoped>
.binding-panel {
  border: 1px solid var(--border-light, var(--border));
  border-radius: 12px;
  background: var(--surface);
  margin: 16px 0;
  padding: 14px 16px;
}
.binding-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--border-light, var(--border));
}
.binding-header-text {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.binding-header-text h3 {
  margin: 0;
  font-size: 14.5px;
  font-weight: 600;
  color: var(--text-primary);
  line-height: 1.4;
}
.binding-subtitle {
  font-size: 12.5px;
  color: var(--text-secondary);
  line-height: 1.45;
}
.binding-btn-icon {
  margin-right: 4px;
}
.binding-list {
  display: flex;
  flex-direction: column;
}
.binding-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 0;
}
.binding-row:last-child {
  padding-bottom: 2px;
}
.binding-row + .binding-row {
  border-top: 1px solid var(--border-light, var(--border));
}
.binding-row-main {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.binding-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  flex-shrink: 0;
  border-radius: 10px;
  background: var(--background-secondary);
  color: var(--text-secondary);
  font-size: 15px;
}
.binding-icon.is-bound {
  background: var(--brand-soft, rgba(15, 157, 88, 0.12));
  color: var(--brand-primary);
}
.binding-info {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.binding-title-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.binding-title-line strong {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  line-height: 1.35;
}
.binding-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.45;
}
.binding-badge.is-bound {
  background: var(--brand-soft, rgba(15, 157, 88, 0.12));
  color: var(--brand-primary);
}
.binding-badge.is-unbound,
.binding-badge.is-unknown,
.binding-badge.is-loading {
  background: var(--background-secondary);
  color: var(--text-secondary);
}
.binding-detail {
  display: block;
  font-size: 12.5px;
  color: var(--text-secondary);
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.binding-error {
  margin: 10px 0 0;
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
.binding-error i {
  margin-top: 2px;
  flex-shrink: 0;
}
</style>
