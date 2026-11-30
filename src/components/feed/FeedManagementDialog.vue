<template>
  <AppDialog :is-open="mode !== null" :title="activeMode === 'visibility' ? '谁可以看' : activeMode === 'reply' ? '回复控制' : '管理动态'" :width="400" :close-on-backdrop="!saving" @close="close">
    <div v-if="!activeMode" class="management-actions">
      <AppButton variant="ghost" icon="far fa-eye" @click="selectedMode = 'visibility'">谁可以看</AppButton>
      <AppButton v-if="canSetReplyControl" variant="ghost" icon="far fa-comment-dots" @click="selectedMode = 'reply'">回复控制</AppButton>
    </div>
    <LoadingState v-else-if="loading" text="正在读取当前设置..." />
    <ErrorState v-else-if="loadError" title="无法读取当前设置" :message="loadError" @retry="load" />
    <fieldset v-else class="management-choices" :disabled="saving" :aria-label="activeMode === 'visibility' ? '可见范围' : '回复权限'">
      <label v-for="choice in choices" :key="choice.value">
        <input v-model="selected" type="radio" :value="choice.value" />
        {{ choice.label }}
      </label>
    </fieldset>
    <p v-if="activeMode === 'reply' && selected !== original && selected !== 0" class="management-note">限制回复会影响这条动态上头条。</p>
    <p v-if="saveError" class="management-error" role="alert">{{ saveError }}</p>
    <template v-if="activeMode" #footer>
      <AppButton variant="ghost" :disabled="saving" @click="close">取消</AppButton>
      <AppButton variant="primary" :disabled="loading || Boolean(loadError) || selected === original || saving" :loading="saving" @click="save">保存</AppButton>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useAuthStore } from '../../stores/auth';
import type { FeedItem } from '../../types/feed';
import { getErrorMessage } from '../../utils/errors';
import { showToast } from '../../utils/toast';
import { getUserUid } from '../../utils/userRoute';
import AppButton from '../common/AppButton.vue';
import AppDialog from '../common/AppDialog.vue';
import ErrorState from '../common/ErrorState.vue';
import LoadingState from '../common/LoadingState.vue';

type ManagementMode = 'visibility' | 'reply';
const props = defineProps<{ feed: FeedItem; mode: ManagementMode | 'menu' | null }>();
const emit = defineEmits<{ (event: 'close'): void }>();
const auth = useAuthStore();
const selectedMode = ref<ManagementMode | null>(null);
const activeMode = computed(() => props.mode === 'menu' ? selectedMode.value : props.mode);
const canSetReplyControl = computed(() => Number(props.feed.canDisallowReply ?? props.feed.can_disallow_reply ?? 1) === 1);
const choices = computed(() => activeMode.value === 'visibility'
  ? [{ value: 0, label: '所有人可见' }, { value: 1, label: '仅自己可见' }]
  : [{ value: 0, label: '所有人可回复' }, { value: 2, label: '仅我关注的人' }, { value: 3, label: '仅关注我的人' }, { value: 1, label: '关闭回复' }]);
const original = ref(0);
const selected = ref(0);
const loading = ref(false);
const loadError = ref('');
const saveError = ref('');
const saving = ref(false);
let version = 0;

function setting(feed: FeedItem): string | number | undefined {
  return activeMode.value === 'visibility' ? feed.publishStatus ?? feed.publish_status : feed.replyControl ?? feed.disallow_reply ?? feed.disallowReply;
}

async function load() {
  const request = ++version;
  loadError.value = '';
  saveError.value = '';
  original.value = 0;
  selected.value = 0;
  loading.value = false;
  if (!activeMode.value || !props.feed.id) return;
  try {
    let value = setting(props.feed);
    if (value === undefined || value === null || value === '') {
      // 首页摘要可能省略权限字段，先读取详情再选中当前值。
      loading.value = true;
      const response = await CoolapkTauriAPI.getFeedDetail(String(props.feed.id));
      if (request !== version) return;
      const detail = response?.data;
      if (!detail || String(detail.id) !== String(props.feed.id)) throw new Error('未取得当前动态的详情');
      const allowsReplyControl = detail.canDisallowReply ?? detail.can_disallow_reply;
      if (activeMode.value === 'reply' && allowsReplyControl != null && Number(allowsReplyControl) !== 1) throw new Error('此动态无法修改回复权限');
      value = setting(detail);
    }
    const parsed = Number(value ?? 0);
    original.value = choices.value.some(choice => choice.value === parsed) ? parsed : 0;
    selected.value = original.value;
  } catch (error) {
    if (request === version) loadError.value = getErrorMessage(error, '请稍后重试');
  } finally {
    if (request === version) loading.value = false;
  }
}

watch([activeMode, () => props.feed.id, () => auth.user?.uid], ([mode, feedId, uid], previous) => {
  if (mode && previous?.[0] && (previous[1] !== feedId || previous[2] !== uid)) {
    version++;
    emit('close');
    return;
  }
  void load();
}, { immediate: true });

function close() {
  if (!saving.value) emit('close');
}

async function save() {
  if (!activeMode.value || !auth.isLoggedIn || loading.value || loadError.value || saving.value || selected.value === original.value) return;
  const uid = String(auth.user?.uid || '');
  const feed = props.feed;
  if (!uid || getUserUid(feed) !== uid) return;
  const feedId = String(feed.id);
  const value = selected.value;
  const mode = activeMode.value;
  const request = version;
  saving.value = true;
  saveError.value = '';
  try {
    if (mode === 'visibility') await CoolapkTauriAPI.setFeedVisibility(feedId, value === 1);
    else await CoolapkTauriAPI.setFeedReplyControl(feedId, value);
    if (request !== version || String(auth.user?.uid || '') !== uid) return;
    if (mode === 'visibility') props.feed.publishStatus = value;
    else props.feed.replyControl = value;
    showToast(mode === 'visibility' ? '可见范围已更新' : '回复权限已更新');
    emit('close');
  } catch (error) {
    if (request === version) saveError.value = getErrorMessage(error, '保存失败，请稍后重试');
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.management-actions { display: grid; gap: 2px; }
.management-actions > button { justify-content: flex-start; min-height: 44px; }
.management-choices { display: grid; gap: 2px; margin: 0; border: 0; padding: 0; min-width: 0; }
.management-choices label { display: flex; min-height: 44px; align-items: center; gap: 10px; padding: 6px 8px; cursor: pointer; }
.management-choices label:hover { background: var(--background); }
.management-choices input { accent-color: var(--brand-primary); }
.management-note { color: var(--text-secondary); margin: 10px 8px 0; }
.management-error { color: var(--danger); margin: 10px 8px 0; }
</style>
