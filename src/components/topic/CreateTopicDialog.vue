<template>
  <AppDialog :is-open="true" title="创建话题" :width="500" @close="close">
    <div v-if="submitted" class="topic-submit-success" role="status">
      <i class="fas fa-check-circle" aria-hidden="true"></i>
      <strong>话题已提交</strong>
      <span>{{ title.trim() }}</span>
    </div>
    <form v-else id="create-topic-form" class="create-topic-form" @submit.prevent="submit">
      <div class="topic-logo-row">
        <button type="button" class="topic-logo-button" :aria-label="logo ? '更换话题头像' : '选择话题头像'" :disabled="submitting || preparing" @click="fileInput?.click()">
          <img v-if="logo" :src="logo.preview" alt="话题头像预览" />
          <i v-else class="fas fa-camera" aria-hidden="true"></i>
        </button>
        <span>{{ preparing ? '正在读取图片…' : logo ? '更换头像' : '添加话题头像' }}</span>
        <input ref="fileInput" class="topic-logo-input" type="file" accept="image/*,.heic,.heif" @change="chooseLogo" />
      </div>
      <label>话题名称
        <input v-model="title" type="text" placeholder="输入话题名称" :disabled="submitting" />
      </label>
      <label>话题简介（选填）
        <textarea v-model="description" rows="3" placeholder="介绍这个话题" :disabled="submitting"></textarea>
      </label>
      <p v-if="error" class="topic-submit-error" role="alert">{{ error }}</p>
    </form>
    <template #footer>
      <AppButton v-if="submitted" @click="close">完成</AppButton>
      <template v-else>
        <AppButton variant="ghost" :disabled="submitting" @click="close">取消</AppButton>
        <AppButton type="submit" form="create-topic-form" :loading="submitting" :disabled="preparing || !title.trim() || !logo">提交话题</AppButton>
      </template>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useAuthStore } from '../../stores/auth';
import { getErrorMessage } from '../../utils/errors';
import { preparePublishImage, resolveUploadedUrl, type PublishImage } from '../../utils/publishMedia';
import AppButton from '../common/AppButton.vue';
import AppDialog from '../common/AppDialog.vue';

const emit = defineEmits<{ close: [] }>();
const authStore = useAuthStore();
const title = ref('');
const description = ref('');
const fileInput = ref<HTMLInputElement | null>(null);
const logo = ref<PublishImage | null>(null);
const preparing = ref(false);
const submitting = ref(false);
const submitted = ref(false);
const error = ref('');
let active = true;
onBeforeUnmount(() => { active = false; });
watch(() => authStore.user?.uid, () => emit('close'));

function close() {
  if (!submitting.value) emit('close');
}

async function chooseLogo(event: Event) {
  const input = event.target as HTMLInputElement;
  const selected = input.files?.[0];
  input.value = '';
  if (!selected || preparing.value || submitting.value) return;
  preparing.value = true;
  error.value = '';
  try {
    logo.value = await preparePublishImage(selected);
  } catch (failure) {
    error.value = getErrorMessage(failure, '无法读取头像图片');
  } finally {
    preparing.value = false;
  }
}

async function submit() {
  const image = logo.value;
  const name = title.value.trim();
  if (!image || !name || preparing.value || submitting.value || submitted.value || !authStore.isLoggedIn) return;
  const owner = String(authStore.user?.uid || '');
  submitting.value = true;
  error.value = '';
  try {
    // 上传成功后复用原地址，用户重试提交时不用再传一遍图片。
    if (!image.url) {
      if (!image.file) throw new Error('请重新选择话题头像');
      const bytes = new Uint8Array(await image.file.arrayBuffer());
      if (!active || owner !== String(authStore.user?.uid)) return;
      const upload = await CoolapkTauriAPI.uploadImage(bytes, image.file.name, image.file.type || 'image/jpeg', 'feed_tag');
      image.url = resolveUploadedUrl(upload?.data);
    }
    if (!active || owner !== String(authStore.user?.uid)) return;
    const result = await CoolapkTauriAPI.createTopic(name, image.url, description.value.trim());
    if (result?.code !== 200 || typeof result.data !== 'string' || !result.data.trim()) throw new Error(result?.message || '酷安未确认话题提交结果');
    submitted.value = true;
  } catch (failure) {
    error.value = getErrorMessage(failure, '提交话题失败');
  } finally {
    submitting.value = false;
  }
}
</script>

<style scoped>
.create-topic-form { display: grid; gap: 16px; }
.create-topic-form label { display: grid; gap: 6px; font-size: 14px; color: var(--text-secondary); }
.create-topic-form :is(input:not([type="file"]), textarea) {
  min-width: 0;
  min-height: 44px;
  padding: 9px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--surface);
  color: var(--text-primary);
  font-size: 16px;
}
.create-topic-form textarea { resize: vertical; }
.create-topic-form :is(input, textarea, button):focus-visible { outline: 2px solid var(--brand-primary); outline-offset: 2px; }
.topic-logo-row { display: flex; align-items: center; gap: 14px; color: var(--text-secondary); font-size: 14px; }
.topic-logo-button { width: 64px; height: 64px; overflow: hidden; border-radius: 12px; background: var(--surface-hover); color: var(--brand-primary); }
.topic-logo-button img { width: 100%; height: 100%; object-fit: cover; }
.topic-logo-input { display: none; }
.topic-submit-error { margin: 0; color: var(--danger, #c13030); font-size: 14px; }
.topic-submit-success { display: grid; justify-items: center; gap: 10px; padding: 18px 0; overflow-wrap: anywhere; }
.topic-submit-success i { color: var(--brand-primary); font-size: 28px; }
</style>
