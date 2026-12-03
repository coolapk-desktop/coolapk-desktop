<template>
  <section class="binding-panel" aria-label="手机和邮箱绑定">
    <div v-for="item in channels" :key="item.field" class="binding-row">
      <div><strong>{{ item.label }}</strong><small>{{ status(item.field) }}</small></div>
      <AppButton size="sm" variant="secondary" @click="openBinding(item.field)">管理{{ item.label }}</AppButton>
    </div>
    <div class="binding-footer"><span>在酷安账号中心完成验证和换绑。</span><AppButton size="sm" variant="ghost" :loading="loading" @click="load">刷新状态</AppButton></div>
    <p v-if="error" role="alert">{{ error }}</p>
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
const channels = [{ field: 'mobile', label: '手机号' }, { field: 'email', label: '邮箱' }] as const;
type Channel = typeof channels[number]['field'];
const profile = ref<Record<string, unknown>>({});
const loading = ref(false);
const error = ref('');
let revision = 0;

function status(field: Channel) {
  if (loading.value) return '正在读取绑定状态…';
  const raw = profile.value[field + 'status'] ?? profile.value[field + 'Status'];
  if (raw === 1 || raw === '1' || raw === true) return '已绑定';
  if (raw === 0 || raw === '0' || raw === false) return '未绑定';
  return '可在账号中心查看';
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
.binding-panel { border: 1px solid var(--border-light); border-radius: 10px; margin: 12px 0; padding: 0 12px; }
.binding-row, .binding-footer { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 0; }
.binding-row + .binding-row, .binding-footer { border-top: 1px solid var(--border-light); }
.binding-row small { display: block; margin-top: 2px; color: var(--text-secondary); }
.binding-footer, .binding-panel p { color: var(--text-secondary); font-size: 13px; }
</style>
