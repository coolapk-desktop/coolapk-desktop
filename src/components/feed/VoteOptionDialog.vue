<template>
  <AppDialog :is-open="true" :title="title" :width="520" @close="emit('close')">
    <div class="vote-detail-tabs" role="tablist" aria-label="选项详情">
      <button type="button" role="tab" :aria-selected="tab === 'users'" @click="tab = 'users'">投票者</button>
      <button type="button" role="tab" :aria-selected="tab === 'comments'" @click="tab = 'comments'">观点</button>
    </div>
    <div class="vote-detail-list" role="tabpanel" :aria-busy="loading">
      <div v-for="entry in entries" :key="entry.id" class="vote-detail-row">
        <AppAvatar :src="entry.avatar" :size="32" />
        <div>
          <RouterLink v-if="entry.uid" :to="{ name: 'User', params: { uid: entry.uid } }" @click="emit('close')">{{ entry.name }}</RouterLink>
          <span v-else>{{ entry.name }}</span>
          <p v-if="entry.message">{{ entry.message }}</p>
        </div>
      </div>
      <p v-if="error" class="vote-detail-status" role="alert">{{ error }}</p>
      <p v-else-if="loading" class="vote-detail-status" role="status">加载中…</p>
      <p v-else-if="!entries.length" class="vote-detail-status">{{ tab === 'users' ? '暂无公开投票者' : '该选项还没有人发布观点' }}</p>
      <AppButton v-if="error || (entries.length && hasMore)" variant="ghost" class="vote-detail-more" :disabled="loading" @click="loadMore">{{ error ? '重试' : '加载更多' }}</AppButton>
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
.vote-detail-tabs { display: flex; border-bottom: 1px solid var(--border-light); }
.vote-detail-tabs button { flex: 1; min-height: 44px; border-bottom: 2px solid transparent; color: var(--text-secondary); }
.vote-detail-tabs button[aria-selected="true"] { border-color: var(--brand-primary); color: var(--brand-primary); font-weight: 600; }
.vote-detail-row { display: flex; gap: 10px; min-width: 0; padding: 12px 0; border-bottom: 1px solid var(--border-light); }
.vote-detail-row div { min-width: 0; }
.vote-detail-row a { color: var(--brand-primary); font-weight: 600; }
.vote-detail-row p { margin: 6px 0 0; white-space: pre-line; overflow-wrap: anywhere; }
.vote-detail-status { padding: 20px 0; text-align: center; color: var(--text-secondary); }
.vote-detail-more { display: flex; margin: 8px auto 0; min-height: 40px; }
</style>
