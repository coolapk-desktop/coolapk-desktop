<template>
  <section v-if="account" class="cloud-keywords">
    <div class="cloud-heading">
      <div class="cloud-title-wrap">
        <div class="cloud-title-line">
          <i class="fas fa-cloud cloud-title-icon" aria-hidden="true"></i>
          <strong>账号屏蔽词</strong>
          <span v-if="cloudBlockedKeywords.length" class="cloud-count-badge">{{ cloudBlockedKeywords.length }}</span>
        </div>
        <span class="cloud-desc">与酷安账号云端同步，在时间线和推荐流中自动过滤</span>
      </div>
      <AppButton size="sm" variant="ghost" :loading="cloudKeywordLoading" :disabled="busy" @click="refreshCloudBlockedKeywords">
        <i class="fas fa-rotate-right cloud-btn-icon" aria-hidden="true"></i>刷新
      </AppButton>
    </div>

    <form class="cloud-form" @submit.prevent="save()">
      <input
        v-model.trim="input"
        type="text"
        class="cloud-input"
        maxlength="50"
        placeholder="添加随账号同步的关键词，回车或点击添加"
        aria-label="云端屏蔽关键词"
        :disabled="busy"
      />
      <AppButton size="sm" type="submit" :disabled="busy || cloudKeywordLoading || !input">添加</AppButton>
    </form>

    <div v-if="unmergedWords.length" class="cloud-merge-bar">
      <span class="cloud-merge-hint"><i class="fas fa-code-merge" aria-hidden="true"></i> 检测到 {{ unmergedWords.length }} 个未同步到云端的本地关键词</span>
      <AppButton size="sm" variant="ghost" :disabled="busy || cloudKeywordLoading" @click="mergeLocal">合并 {{ unmergedWords.length }} 个本地关键词</AppButton>
    </div>

    <p v-if="error || cloudKeywordError" class="cloud-error" role="alert">
      <i class="fas fa-circle-exclamation" aria-hidden="true"></i>
      <span>{{ error || cloudKeywordError }}</span>
    </p>
    <p v-else-if="!cloudKeywordLoading && !cloudBlockedKeywords.length" class="cloud-empty">
      <i class="fas fa-circle-info" aria-hidden="true"></i>
      <span>暂无账号屏蔽词</span>
    </p>
    <ul v-else-if="cloudBlockedKeywords.length" class="cloud-words">
      <li v-for="word in cloudBlockedKeywords" :key="word" class="cloud-word-chip">
        <span class="cloud-word-text">{{ word }}</span>
        <button
          type="button"
          class="cloud-word-remove"
          :disabled="busy || cloudKeywordLoading"
          :aria-label="'移除云端关键词 ' + word"
          @click="save(word)"
        >×</button>
      </li>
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
.cloud-keywords {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 16px;
  padding: 14px 16px;
  border: 1px solid var(--border-light, var(--border));
  border-radius: 12px;
  background: var(--background-secondary);
}
.cloud-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.cloud-title-wrap {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.cloud-title-line {
  display: flex;
  align-items: center;
  gap: 7px;
}
.cloud-title-icon {
  color: var(--brand-primary);
  font-size: 13.5px;
}
.cloud-btn-icon {
  margin-right: 4px;
}
.cloud-title-line strong {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  line-height: 1.4;
}
.cloud-count-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--brand-soft, rgba(15, 157, 88, 0.12));
  color: var(--brand-primary);
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.4;
}
.cloud-desc {
  font-size: 12.5px;
  color: var(--text-secondary);
  line-height: 1.45;
}
.cloud-form {
  display: flex;
  align-items: center;
  gap: 8px;
}
.cloud-input {
  flex: 1;
  min-width: 0;
  height: 36px;
  box-sizing: border-box;
  padding: 0 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  color: var(--text-primary);
  font-size: 13.5px;
  outline: none;
  transition: border-color var(--duration-fast) var(--ease-default), box-shadow var(--duration-fast) var(--ease-default);
}
.cloud-input::placeholder {
  color: var(--text-tertiary);
}
.cloud-input:focus {
  border-color: var(--brand-primary);
  box-shadow: 0 0 0 3px var(--brand-soft, rgba(15, 157, 88, 0.12));
}
.cloud-merge-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 8px;
  background: var(--surface);
  border: 1px dashed var(--border);
}
.cloud-merge-hint {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  color: var(--text-secondary);
}
.cloud-merge-hint i {
  color: var(--brand-primary);
}
.cloud-error {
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
.cloud-error i {
  margin-top: 2px;
  flex-shrink: 0;
}
.cloud-empty {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--text-tertiary);
  font-size: 12.5px;
  line-height: 1.5;
}
.cloud-words {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  list-style: none;
  margin: 2px 0 0;
  padding: 0;
}
.cloud-word-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  padding: 4px 6px 4px 11px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text-primary);
  font-size: 13px;
  line-height: 1.35;
}
.cloud-word-text {
  overflow-wrap: anywhere;
}
.cloud-word-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  flex-shrink: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--text-tertiary);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}
.cloud-word-remove:hover:not(:disabled) {
  background: rgba(239, 68, 68, 0.12);
  color: var(--danger);
}
.cloud-word-remove:disabled {
  opacity: 0.45;
  cursor: default;
}
</style>
