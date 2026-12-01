<template>
  <AppDialog :is-open="true" :title="title" :width="500" @close="emit('close')">
    <div class="vote-detail-tabs" role="tablist" aria-label="选项详情">
      <button type="button" role="tab" :class="{ 'is-active': tab === 'users' }" :aria-selected="tab === 'users'" @click="tab = 'users'">投票者</button>
      <button type="button" role="tab" :class="{ 'is-active': tab === 'comments' }" :aria-selected="tab === 'comments'" @click="tab = 'comments'">观点</button>
    </div>

    <div class="vote-detail-list" role="tabpanel" :aria-busy="loading">
      <LoadingState v-if="loading && !entries.length" :text="tab === 'users' ? '正在读取投票者...' : '正在读取观点...'" />

      <ErrorState v-else-if="error && !entries.length" title="读取选项详情失败" :message="error" @retry="loadMore" />

      <EmptyState
        v-else-if="!entries.length"
        :icon="tab === 'users' ? 'far fa-user' : 'far fa-comment-dots'"
        :title="tab === 'users' ? '暂无公开投票者' : '暂无相关观点'"
        :description="tab === 'users' ? '当前选项还没有可展示的投票用户' : '该选项还没有人发布观点'"
      />

      <template v-else>
        <div v-for="entry in entries" :key="entry.id" class="vote-detail-row" :class="{ 'has-message': !!entry.message }">
          <AppAvatar :src="entry.avatar" :size="36" />
          <div class="vote-detail-content">
            <RouterLink v-if="entry.uid" class="vote-detail-user" :to="{ name: 'User', params: { uid: entry.uid } }" @click="emit('close')">{{ entry.name }}</RouterLink>
            <span v-else class="vote-detail-user is-static">{{ entry.name }}</span>
            <p v-if="entry.message" class="vote-detail-message">{{ entry.message }}</p>
          </div>
        </div>

        <p v-if="error" class="vote-detail-inline-error" role="alert">
          <i class="fas fa-exclamation-circle" aria-hidden="true"></i>
          <span>{{ error }}</span>
        </p>

        <AppButton
          v-if="error || hasMore"
          variant="soft"
          size="sm"
          class="vote-detail-more"
          :loading="loading"
          :disabled="loading"
          @click="loadMore"
        >
          {{ error ? '重试加载' : '加载更多' }}
        </AppButton>
      </template>
    </div>
  </AppDialog>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { getErrorMessage } from '../../utils/errors';
import { htmlToPlainText } from '../../utils/htmlText';
import AppAvatar from '../common/AppAvatar.vue';
import AppButton from '../common/AppButton.vue';
import AppDialog from '../common/AppDialog.vue';
import EmptyState from '../common/EmptyState.vue';
import ErrorState from '../common/ErrorState.vue';
import LoadingState from '../common/LoadingState.vue';

const props = defineProps<{ voteId: string; optionId: string; title: string }>();
const emit = defineEmits<{ close: [] }>();
const tab = ref<'users' | 'comments'>('comments');
const entries = ref<{ id: string; uid: string; name: string; avatar?: string; message?: string }[]>([]);
const loading = ref(false);
const hasMore = ref(true);
const error = ref('');
let page = 1;
let revision = 0;

watch([tab, () => props.voteId, () => props.optionId], () => {
  ++revision;
  loading.value = false;
  error.value = '';
  hasMore.value = true;
  entries.value = [];
  page = 1;
  void loadMore();
}, { immediate: true });

onBeforeUnmount(() => { ++revision; });

async function loadMore() {
  if (loading.value || !hasMore.value) return;
  const request = revision;
  const activeTab = tab.value;
  const firstItem = entries.value[0]?.id;
  const lastItem = entries.value.at(-1)?.id;
  error.value = '';
  loading.value = true;
  try {
    const response = activeTab === 'users'
      ? await CoolapkTauriAPI.getVoteOptionUsers(props.voteId, props.optionId, page, firstItem, lastItem)
      : await CoolapkTauriAPI.getVoteComments(props.voteId, page, props.optionId, firstItem, lastItem);
    if (request !== revision) return;
    const rows = Array.isArray(response?.data) ? response.data : [];
    const existing = new Set(entries.value.map(entry => entry.id));
    const next = [];
    for (const item of rows) {
      if (!item || Array.isArray(item) || typeof item !== 'object') continue;
      const user = item.userInfo || item.user || item;
      const uid = String(user.uid ?? item.uid ?? '');
      const id = activeTab === 'users' ? uid || String(item.id ?? '') : String(item.id ?? item.entityId ?? '');
      if (!id || existing.has(id)) continue;
      existing.add(id);
      next.push({
        id,
        uid: uid === '0' ? '' : uid,
        name: String(user.username || user.userName || item.username || '酷友'),
        avatar: user.userAvatar || user.avatar || item.userAvatar,
        message: activeTab === 'comments' ? htmlToPlainText(String(item.message || item.message_raw_output || ''), true) : undefined,
      });
    }
    entries.value.push(...next);
    hasMore.value = next.length > 0;
    page += 1;
  } catch (failure) {
    if (request === revision) error.value = getErrorMessage(failure, '读取选项详情失败');
  } finally {
    if (request === revision) loading.value = false;
  }
}
</script>

<style scoped>
.vote-detail-tabs {
  display: flex;
  gap: 4px;
  padding: 4px;
  margin-bottom: 14px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-card);
  background: var(--background);
}

.vote-detail-tabs button {
  flex: 1;
  min-height: 36px;
  padding: 6px 10px;
  border-radius: var(--radius-control);
  color: var(--text-secondary);
  font-size: 13.5px;
  font-weight: 500;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default), box-shadow var(--duration-fast) var(--ease-default);
}

.vote-detail-tabs button:hover {
  color: var(--text-primary);
}

.vote-detail-tabs button.is-active {
  background: var(--surface);
  color: var(--brand-primary);
  font-weight: 600;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
}

.vote-detail-tabs button:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: -2px;
}

.vote-detail-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.vote-detail-row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  padding: 10px 8px;
  border-radius: var(--radius-control);
  border-bottom: 1px solid var(--border-light);
  transition: background-color var(--duration-fast) var(--ease-default);
}

.vote-detail-row.has-message {
  align-items: flex-start;
}

.vote-detail-row:last-of-type {
  border-bottom: 0;
}

.vote-detail-row:hover {
  background: var(--surface-hover);
}

.vote-detail-content {
  flex: 1;
  min-width: 0;
}

.vote-detail-user {
  display: inline-block;
  color: var(--text-primary);
  font-size: 14px;
  font-weight: 600;
  text-decoration: none;
  transition: color var(--duration-fast) var(--ease-default);
}

.vote-detail-user:not(.is-static):hover {
  color: var(--brand-primary);
  text-decoration: none;
}

.vote-detail-message {
  margin: 4px 0 0;
  color: var(--text-secondary);
  font-size: 13.5px;
  line-height: 1.55;
  white-space: pre-line;
  overflow-wrap: anywhere;
}

.vote-detail-inline-error {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 8px 0 0;
  padding: 8px 12px;
  border: 1px solid rgba(240, 68, 68, 0.25);
  border-radius: var(--radius-control);
  background: rgba(240, 68, 68, 0.08);
  color: var(--danger);
  font-size: 12.5px;
}

.vote-detail-more {
  align-self: center;
  margin-top: 12px;
  min-width: 112px;
}
</style>
