<template>
  <section v-if="account" class="cloud-keywords">
    <div class="cloud-heading"><strong>账号屏蔽词</strong><AppButton size="sm" variant="ghost" :loading="cloudKeywordLoading" :disabled="busy" @click="refreshCloudBlockedKeywords">刷新</AppButton></div>
    <form class="cloud-form" @submit.prevent="save()">
      <input v-model.trim="input" type="text" maxlength="50" placeholder="添加随账号同步的关键词" aria-label="云端屏蔽关键词" :disabled="busy" />
      <AppButton size="sm" type="submit" :disabled="busy || cloudKeywordLoading || !input">添加</AppButton>
    </form>
    <AppButton v-if="unmergedWords.length" size="sm" variant="ghost" :disabled="busy || cloudKeywordLoading" @click="mergeLocal">合并 {{ unmergedWords.length }} 个本地关键词</AppButton>
    <p v-if="error || cloudKeywordError" role="alert">{{ error || cloudKeywordError }}</p>
    <p v-else-if="!cloudKeywordLoading && !cloudBlockedKeywords.length">暂无账号屏蔽词</p>
    <ul v-else class="cloud-words">
      <li v-for="word in cloudBlockedKeywords" :key="word">{{ word }} <button type="button" :disabled="busy || cloudKeywordLoading" :aria-label="'移除云端关键词 ' + word" @click="save(word)">×</button></li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import AppButton from '../common/AppButton.vue';
import { useSettingsStore } from '../../stores/settings';
import { requestConfirmation } from '../../utils/confirm';
import { useAuthStore } from '../../stores/auth';
import { getErrorMessage } from '../../utils/errors';
import { cloudBlockedKeywords, cloudKeywordError, cloudKeywordLoading, refreshCloudBlockedKeywords, updateCloudBlockedKeyword, useCloudKeywordAccount } from '../../utils/cloudBlockedKeywords';

const auth = useAuthStore();
const account = computed(() => auth.isLoggedIn ? String(auth.user?.uid || '') : '');
const settings = useSettingsStore();
const unmergedWords = computed(() => settings.settings.blockedKeywords.filter(word => !cloudBlockedKeywords.value.includes(word)));
const input = ref('');
const busy = ref(false);
const error = ref('');
watch(account, uid => { useCloudKeywordAccount(uid); input.value = ''; error.value = ''; }, { immediate: true });

async function save(remove?: string) {
  const word = remove || input.value;
  const uid = account.value;
  if (busy.value || cloudKeywordLoading.value || !word || !uid) return;
  if (!remove && cloudBlockedKeywords.value.includes(word)) { error.value = '这个关键词已在云端屏蔽'; return; }
  busy.value = true;
  error.value = '';
  try {
    await updateCloudBlockedKeyword(word, !remove, uid);
    if (account.value !== uid) return;
    if (!remove) input.value = '';
    await refreshCloudBlockedKeywords();
  } catch (failure) {
    if (account.value === uid) error.value = getErrorMessage(failure, '更新屏蔽词失败');
  } finally { busy.value = false; }
}

async function mergeLocal() {
  const uid = account.value;
  const words = [...unmergedWords.value];
  if (!uid || !words.length || busy.value || cloudKeywordLoading.value) return;
  busy.value = true;
  error.value = '';
  let completed = 0;
  try {
    const agreed = await requestConfirmation({ title: '合并屏蔽关键词', message: '把 ' + words.length + ' 个本地关键词添加到当前酷安账号？', confirmText: '合并' });
    if (!agreed) return;
    for (const word of words) {
      if (account.value !== uid) return;
      if (cloudBlockedKeywords.value.includes(word)) continue;
      await updateCloudBlockedKeyword(word, true, uid);
      completed++;
    }
  } catch (failure) {
    if (account.value === uid) error.value = '已合并 ' + completed + ' 项。' + getErrorMessage(failure, '其余关键词未添加');
  } finally {
    if (account.value === uid && completed) await refreshCloudBlockedKeywords();
    busy.value = false;
  }
}
</script>

<style scoped>
.cloud-keywords { margin-bottom: 14px; padding: 0 0 12px; border-bottom: 1px solid var(--border-light); }
.cloud-heading, .cloud-form { display: flex; align-items: center; gap: 8px; }
.cloud-heading { justify-content: space-between; }
.cloud-form input { flex: 1; min-width: 0; padding: 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface); color: var(--text-primary); }
.cloud-words { display: flex; flex-wrap: wrap; gap: 6px; list-style: none; padding: 0; }
.cloud-words li { background: var(--surface-hover); padding: 3px 6px; border-radius: 6px; overflow-wrap: anywhere; }
.cloud-words button { border: 0; background: transparent; color: inherit; cursor: pointer; }
.cloud-keywords p { color: var(--text-secondary); font-size: 13px; }
</style>
