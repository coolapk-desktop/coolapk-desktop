<template>
  <div class="settings-section">
    <h3 class="section-title">隐私设置</h3>

    <div class="setting-group">
      <h4 class="group-title">发帖设备信息</h4>
      <div class="setting-row">
        <div class="row-info">
          <span class="row-label">发帖显示设备信息</span>
          <span class="row-sub">发布动态时在正文末尾自动附加设备签名</span>
        </div>
        <AppSwitch v-model="settingsStore.settings.publishDeviceSignature" />
      </div>

      <div v-if="settingsStore.settings.publishDeviceSignature" class="setting-row">
        <div class="row-info">
          <span class="row-label">设备签名</span>
          <span class="row-sub">自定义附加在动态末尾的设备信息文本</span>
        </div>
        <input
          v-model="settingsStore.settings.deviceSignature"
          type="text"
          class="text-input"
          placeholder="如：酷安桌面版"
          maxlength="40"
        />
      </div>
      <p class="tray-tip">
        <i class="fas fa-info-circle"></i>
        <span>示例效果：{{ settingsStore.settings.publishDeviceSignature && settingsStore.settings.deviceSignature ? `... 来自 ${settingsStore.settings.deviceSignature}` : '未开启' }}</span>
      </p>
    </div>

    <div class="setting-group" :aria-busy="loading || !!saving">
      <h4 class="group-title">账号隐私</h4>
      <div v-if="!authStore.isLoggedIn" class="privacy-notice-card">
        <div class="row-info">
          <span class="row-label">登录后管理账号隐私</span>
          <span class="row-sub">可同步管理酷安账号的一键防护、私信与动态互动权限</span>
        </div>
        <AppButton v-if="!authStore.isWebDemo" size="sm" @click="authStore.openLoginModal()">登录</AppButton>
      </div>

      <div v-else-if="loading" class="privacy-loading">
        <LoadingState text="正在读取账号隐私..." />
      </div>

      <div v-else-if="loadError" class="privacy-alert is-error" role="alert">
        <i class="fas fa-exclamation-circle" aria-hidden="true"></i>
        <span class="privacy-alert-text">{{ loadError }}</span>
        <AppButton variant="secondary" size="sm" @click="loadAccountPrivacy">重试</AppButton>
      </div>

      <template v-else-if="privacy">
        <div class="setting-row">
          <div class="row-info">
            <span class="row-label-line">
              <span class="row-label">一键防护</span>
              <span v-if="guardEnabled" class="guard-active-badge"><i class="fas fa-shield-alt" aria-hidden="true"></i> 防护中</span>
            </span>
            <span class="row-sub">开启后，7 天内限制未关注用户的互动，并暂停自己的发布功能。{{ guardExpiry }}</span>
          </div>
          <AppSwitch
            :key="switchRevision"
            :model-value="guardEnabled"
            :disabled="!!saving"
            aria-label="一键防护"
            @update:model-value="savePrivacy('net_abuse_guard', $event ? '1' : '0')"
          />
        </div>

        <div v-for="field in fields" :key="field.key" class="setting-row">
          <div class="row-info">
            <span class="row-label">{{ field.label }}</span>
            <span class="row-sub">
              {{ field.key === 'feed_disallow_reply' && replyLocked
                ? (privacy.feed_disallow_reply_err_message || '酷安暂时限制修改此设置')
                : field.description }}
            </span>
          </div>
          <div class="privacy-control-wrap">
            <i v-if="saving === field.key" class="fas fa-circle-notch fa-spin privacy-saving-icon" aria-hidden="true"></i>
            <span
              class="select-wrap"
              :class="{ 'is-disabled': !!saving || (guardEnabled && field.interaction) || (field.key === 'feed_disallow_reply' && replyLocked) }"
            >
              <select
                class="select-control"
                :aria-label="field.label"
                :value="privacy[field.key]"
                :disabled="!!saving || (guardEnabled && field.interaction) || (field.key === 'feed_disallow_reply' && replyLocked)"
                @change="changePrivacy(field.key, $event)"
              >
                <option v-if="!field.options.some(option => option[0] === privacy?.[field.key])" :value="privacy[field.key]" disabled>当前设置受限</option>
                <option v-for="[key, label] in field.options" :key="key" :value="key">{{ label }}</option>
              </select>
              <i class="fas fa-chevron-down select-arrow" aria-hidden="true"></i>
            </span>
          </div>
        </div>

        <div v-if="saveError" class="privacy-alert is-error" role="alert">
          <i class="fas fa-exclamation-circle" aria-hidden="true"></i>
          <span class="privacy-alert-text">{{ saveError }}</span>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useAuthStore } from '../../stores/auth';
import { useSettingsStore } from '../../stores/settings';
import { requestConfirmation } from '../../utils/confirm';
import { getErrorMessage } from '../../utils/errors';
import { showToast } from '../../utils/toast';
import AppButton from '../../components/common/AppButton.vue';
import AppSwitch from '../../components/common/AppSwitch.vue';
import LoadingState from '../../components/common/LoadingState.vue';

type PrivacyKey = 'net_abuse_guard' | 'receive_at_message' | 'receive_message' | 'feed_disallow_reply' | 'hidden_history_feed' | 'my_device_visibility';
type PrivacyConfig = Record<PrivacyKey, string> & { net_abuse_guard_timestamp: string; feed_disallow_reply_err_message: string };

const fields: { key: PrivacyKey; label: string; description: string; options: [string, string][]; interaction?: boolean }[] = [
  { key: 'receive_at_message', label: '接收 @ 消息', description: '控制谁可以在动态或评论中 @ 提醒你', interaction: true, options: [['0', '接受所有人 @'], ['1', '仅接收我关注的人'], ['-1', '不接收任何人 @']] },
  { key: 'receive_message', label: '接收私信的范围', description: '控制哪些用户可以直接向你发送私信', interaction: true, options: [['0', '接收所有人私信'], ['1', '仅接收我关注的人私信'], ['-1', '不接收任何人私信']] },
  { key: 'feed_disallow_reply', label: '动态回复控制', description: '默认限制他人回复你发布动态的权限', interaction: true, options: [['0', '所有人可回复'], ['2', '仅我关注的人'], ['3', '仅关注我的人'], ['1', '关闭回复']] },
  { key: 'hidden_history_feed', label: '动态公开时间范围', description: '设置他人访问主页时可查看的历史动态范围', options: [['0', '全部可见'], ['1', '最近半年内可见']] },
  { key: 'my_device_visibility', label: '我的装备可见范围', description: '控制他人能否在个人主页查看你的装备列表', options: [['1', '他人可见'], ['0', '仅自己可见']] },
];

const settingsStore = useSettingsStore();
const authStore = useAuthStore();
const privacy = ref<PrivacyConfig | null>(null);
const loading = ref(false);
const saving = ref<PrivacyKey | ''>('');
const loadError = ref('');
const saveError = ref('');
const switchRevision = ref(0);
let revision = 0;
const guardEnabled = computed(() => privacy.value?.net_abuse_guard === '1');
const replyLocked = computed(() => privacy.value?.feed_disallow_reply === '-1');
const guardExpiry = computed(() => {
  const timestamp = Number(privacy.value?.net_abuse_guard_timestamp);
  if (!guardEnabled.value || !Number.isFinite(timestamp) || timestamp <= 0) return '';
  return `预计 ${new Date(timestamp * 1000).toLocaleDateString('zh-CN')} 关闭。`;
});

watch([() => authStore.user?.uid, () => authStore.isLoggedIn], () => { void loadAccountPrivacy(); }, { immediate: true });
onBeforeUnmount(() => { ++revision; });

async function loadAccountPrivacy() {
  const current = ++revision;
  privacy.value = null;
  loadError.value = '';
  saveError.value = '';
  saving.value = '';
  loading.value = authStore.isLoggedIn;
  if (!loading.value) return;
  try {
    const result = await CoolapkTauriAPI.getAccountPrivacy();
    if (current !== revision) return;
    if (result?.code !== 200 || !result.data) throw new Error(result?.message || '读取账号隐私失败');
    privacy.value = result.data;
  } catch (error) {
    if (current === revision) loadError.value = getErrorMessage(error, '读取账号隐私失败');
  } finally {
    if (current === revision) loading.value = false;
  }
}

function changePrivacy(key: PrivacyKey, event: Event) {
  const select = event.target as HTMLSelectElement;
  const value = select.value;
  if (!privacy.value) return;
  // 等服务端确认后再更新控件，失败或取消时保持原值。
  select.value = privacy.value[key];
  void savePrivacy(key, value);
}

async function savePrivacy(key: PrivacyKey, value: string) {
  if (!privacy.value || saving.value || privacy.value[key] === value) return;
  const current = revision;
  saving.value = key;
  if (key === 'net_abuse_guard') switchRevision.value += 1;
  saveError.value = '';
  try {
    if (key === 'net_abuse_guard') {
      const enabling = value === '1';
      const title = enabling ? '开启一键防护' : '关闭一键防护';
      const message = enabling
        ? '开启后，7 天内不接收未关注用户的私信、评论、转发和 @，无法被关注，同时暂停发布动态和发送私信。手动关闭后需等待 2 小时才能再次开启。'
        : '关闭后需等待 2 小时才能再次开启。';
      if (!(await requestConfirmation({ title, message, confirmText: enabling ? '确定开启' : '确定关闭' }))) return;
    } else if (key === 'feed_disallow_reply' && value !== '0') {
      const confirmed = await requestConfirmation({ title: '动态回复控制', message: '此设置将影响他人回复你动态的权限。', confirmText: '保存设置' });
      if (!confirmed) return;
    }
    if (current !== revision || !authStore.isLoggedIn) return;
    const result = await CoolapkTauriAPI.updateAccountPrivacy(key, value);
    if (current !== revision || !privacy.value) return;
    if (result?.code !== 200) throw new Error(result?.message || '保存账号隐私失败');
    privacy.value[key] = value;
    if (key === 'net_abuse_guard') {
      privacy.value.net_abuse_guard_timestamp = value === '1' ? String(Math.floor(Date.now() / 1000) + 604800) : '';
    }
    showToast('账号隐私已同步', 'success');
  } catch (error) {
    if (current === revision) saveError.value = getErrorMessage(error, '保存账号隐私失败');
  } finally {
    if (current === revision) saving.value = '';
  }
}
</script>

<style scoped>
.settings-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  width: 100%;
  max-width: 760px;
  min-width: 0;
  box-sizing: border-box;
  container-type: inline-size;
  container-name: privacy-settings;
}

.section-title {
  font-size: var(--font-size-title-md);
  font-weight: var(--font-weight-bold);
  color: var(--text-primary);
  border-bottom: 1px solid var(--border);
  padding-bottom: var(--space-3);
}

.setting-group {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
}

.group-title {
  margin: 0;
  font-size: var(--font-size-title-sm);
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
}

.setting-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3) var(--space-4);
  padding: var(--space-3) 0;
  border-bottom: 1px solid var(--border-light);
}

.row-info {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1 1 200px;
  min-width: 0;
  max-width: 100%;
  overflow-wrap: anywhere;
}

.row-label-line {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.row-label {
  font-size: var(--font-size-sub);
  font-weight: var(--font-weight-medium);
  color: var(--text-primary);
}

.row-sub {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.guard-active-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 8px;
  border-radius: var(--radius-pill);
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-size: 11px;
  font-weight: 600;
}

.text-input {
  background-color: var(--background);
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  padding: 6px 12px;
  min-height: 36px;
  font-size: var(--font-size-sub);
  color: var(--text-primary);
  caret-color: var(--brand-primary);
  outline: none;
  width: 220px;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
  transition: border-color var(--duration-fast) var(--ease-default);
}

.text-input:hover,
.text-input:focus {
  border-color: var(--brand-primary);
}

.privacy-control-wrap {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
}

.privacy-saving-icon {
  color: var(--brand-primary);
  font-size: 13px;
  flex-shrink: 0;
}

.select-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: 220px;
  max-width: 100%;
  min-width: 0;
}

.select-wrap.is-disabled {
  opacity: 0.55;
}

.select-control {
  appearance: none;
  -webkit-appearance: none;
  width: 100%;
  min-width: 0;
  min-height: 36px;
  padding: 6px 32px 6px 12px;
  background-color: var(--background);
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  font-size: var(--font-size-sub);
  color: var(--text-primary);
  cursor: pointer;
  outline: none;
  box-sizing: border-box;
  transition: border-color var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default);
}

.select-control:hover:not(:disabled),
.select-control:focus:not(:disabled) {
  border-color: var(--brand-primary);
}

.select-control:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: 2px;
}

.select-control:disabled {
  cursor: not-allowed;
}

.select-control option {
  background-color: var(--surface);
  color: var(--text-primary);
}

.select-arrow {
  position: absolute;
  right: 11px;
  color: var(--text-tertiary);
  font-size: 11px;
  pointer-events: none;
}

.privacy-notice-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-card);
  background: var(--background);
}

.privacy-loading {
  padding: var(--space-2) 0;
}

.privacy-alert {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
  padding: var(--space-3);
  border-radius: var(--radius-control);
  font-size: var(--font-size-caption);
  line-height: 1.5;
}

.privacy-alert.is-error {
  border: 1px solid rgba(240, 68, 68, 0.28);
  background: rgba(240, 68, 68, 0.08);
  color: var(--danger);
}

.privacy-alert-text {
  flex: 1 1 200px;
  min-width: 0;
  overflow-wrap: anywhere;
}

.tray-tip {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  line-height: 1.5;
  margin: 0;
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  min-width: 0;
  overflow-wrap: anywhere;
}

.tray-tip i {
  margin-top: 2px;
  flex-shrink: 0;
}

.tray-tip span {
  min-width: 0;
}

@media (max-width: 600px) {
  .text-input,
  .privacy-control-wrap,
  .select-wrap {
    width: 100%;
  }

  .select-control {
    min-height: 42px;
    font-size: 15px;
  }
}

@container privacy-settings (max-width: 560px) {
  .text-input,
  .privacy-control-wrap,
  .select-wrap {
    width: 100%;
  }
}
</style>
