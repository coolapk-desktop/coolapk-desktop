<template>
  <AppDialog :is-open="true" title="创建话题" :width="480" @close="close">
    <div v-if="submitted" class="topic-submit-success" role="status">
      <div class="topic-success-icon" aria-hidden="true">
        <i class="fas fa-check"></i>
      </div>
      <strong class="topic-success-title">话题已提交</strong>
      <span class="topic-success-tag"># {{ title.trim() }}</span>
      <p class="topic-success-desc">酷安审核通过后即可在话题广场展示</p>
    </div>

    <form v-else id="create-topic-form" class="create-topic-form" @submit.prevent="submit">
      <div class="topic-logo-card">
        <button
          type="button"
          class="topic-logo-button"
          :class="{ 'has-logo': !!logo }"
          :aria-label="logo ? '更换话题头像' : '选择话题头像'"
          :disabled="submitting || preparing"
          @click="fileInput?.click()"
        >
          <img v-if="logo" :src="logo.preview" alt="话题头像预览" />
          <span v-else class="topic-logo-placeholder" aria-hidden="true">
            <i class="fas fa-camera"></i>
          </span>
          <span v-if="logo" class="topic-logo-overlay" aria-hidden="true">
            <i class="fas fa-camera"></i>
          </span>
        </button>

        <div class="topic-logo-copy">
          <div class="topic-logo-heading">
            <strong>{{ preparing ? '正在读取图片…' : logo ? '话题头像已就绪' : '添加话题头像' }}</strong>
            <span class="field-badge is-required">必填</span>
          </div>
          <small>建议使用清晰方形图片，支持常见图片与 HEIC 格式</small>
        </div>

        <AppButton
          type="button"
          variant="secondary"
          size="sm"
          :disabled="submitting || preparing"
          @click="fileInput?.click()"
        >
          {{ logo ? '更换' : '选择图片' }}
        </AppButton>

        <input ref="fileInput" class="topic-logo-input" type="file" accept="image/*,.heic,.heif" @change="chooseLogo" />
      </div>

      <label class="topic-field">
        <span class="topic-field-label">
          <span>话题名称</span>
          <span class="field-badge is-required">必填</span>
        </span>
        <input
          v-model="title"
          class="topic-input"
          type="text"
          placeholder="输入话题名称"
          :disabled="submitting"
        />
      </label>

      <label class="topic-field">
        <span class="topic-field-label">
          <span>话题简介</span>
          <span class="field-badge">选填</span>
        </span>
        <textarea
          v-model="description"
          class="topic-textarea"
          rows="3"
          placeholder="简单介绍这个话题的讨论内容"
          :disabled="submitting"
        ></textarea>
      </label>

      <p v-if="error" class="topic-submit-error" role="alert">
        <i class="fas fa-exclamation-circle" aria-hidden="true"></i>
        <span>{{ error }}</span>
      </p>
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
.create-topic-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.topic-logo-card {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 14px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-card);
  background: var(--background);
}

.topic-logo-button {
  position: relative;
  display: grid;
  place-items: center;
  flex: 0 0 60px;
  width: 60px;
  height: 60px;
  overflow: hidden;
  border: 1.5px dashed var(--border);
  border-radius: 12px;
  background: var(--surface);
  color: var(--brand-primary);
  transition: border-color var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default);
}

.topic-logo-button.has-logo {
  border-style: solid;
  border-color: var(--border-light);
}

.topic-logo-button:hover:not(:disabled) {
  border-color: var(--brand-primary);
  background: var(--brand-soft);
}

.topic-logo-button img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.topic-logo-placeholder {
  font-size: 20px;
}

.topic-logo-overlay {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  background: rgba(0, 0, 0, 0.42);
  color: #fff;
  font-size: 16px;
  opacity: 0;
  transition: opacity var(--duration-fast) var(--ease-default);
}

.topic-logo-button:hover:not(:disabled) .topic-logo-overlay {
  opacity: 1;
}

.topic-logo-copy {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
  min-width: 0;
}

.topic-logo-heading {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.topic-logo-heading strong {
  color: var(--text-primary);
  font-size: 14px;
  font-weight: 600;
}

.topic-logo-copy small {
  color: var(--text-tertiary);
  font-size: 12px;
  line-height: 1.45;
}

.topic-logo-input {
  display: none;
}

.topic-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.topic-field-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 500;
}

.field-badge {
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background: var(--background-secondary);
  color: var(--text-tertiary);
  font-size: 11px;
  font-weight: 500;
}

.field-badge.is-required {
  background: var(--brand-soft);
  color: var(--brand-primary);
}

.topic-input,
.topic-textarea {
  width: 100%;
  min-width: 0;
  padding: 9px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--background);
  color: var(--text-primary);
  caret-color: var(--brand-primary);
  font-size: var(--font-size-sub);
  line-height: 1.5;
  transition: border-color var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default);
}

.topic-input {
  min-height: 38px;
}

.topic-textarea {
  min-height: 88px;
  resize: vertical;
}

.topic-input::placeholder,
.topic-textarea::placeholder {
  color: var(--text-tertiary);
}

.topic-input:hover:not(:disabled),
.topic-textarea:hover:not(:disabled) {
  border-color: var(--text-tertiary);
}

.topic-input:focus,
.topic-textarea:focus {
  border-color: var(--brand-primary);
  background: var(--surface);
  outline: none;
}

.topic-input:disabled,
.topic-textarea:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.create-topic-form button:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: 2px;
}

.topic-submit-error {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 8px 12px;
  border: 1px solid rgba(240, 68, 68, 0.25);
  border-radius: var(--radius-control);
  background: rgba(240, 68, 68, 0.08);
  color: var(--danger);
  font-size: 13px;
}

.topic-submit-success {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 20px 12px;
  text-align: center;
  overflow-wrap: anywhere;
}

.topic-success-icon {
  display: grid;
  place-items: center;
  width: 52px;
  height: 52px;
  border-radius: 50%;
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-size: 22px;
}

.topic-success-title {
  color: var(--text-primary);
  font-size: 16px;
  font-weight: 600;
}

.topic-success-tag {
  padding: 4px 12px;
  border-radius: var(--radius-pill);
  background: var(--background);
  border: 1px solid var(--border-light);
  color: var(--brand-primary);
  font-size: 13.5px;
  font-weight: 600;
}

.topic-success-desc {
  margin: 0;
  color: var(--text-tertiary);
  font-size: 13px;
}

@media (max-width: 600px) {
  .topic-logo-card {
    flex-wrap: wrap;
  }

  .topic-input,
  .topic-textarea {
    min-height: 44px;
    font-size: 16px;
  }
}
</style>
