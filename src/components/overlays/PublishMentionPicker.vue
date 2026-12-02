<template>
  <PublishOptionSheet :is-open="true" :title="inviting ? '邀请推荐' : '选择提醒的酷友'" :back-label="inviting ? '返回榜单' : undefined" @close="!submitting && emit('close')">
    <section class="mention-picker">
      <div class="publish-search">
        <i class="fas fa-search" aria-hidden="true"></i>
        <input v-model="query" placeholder="搜索酷友昵称" aria-label="搜索酷友昵称" :disabled="submitting" />
        <button v-if="query" type="button" class="picker-clear-btn" aria-label="清空搜索" :disabled="submitting" @click="query = ''">
          <i class="fas fa-times-circle" aria-hidden="true"></i>
        </button>
      </div>
      <div v-if="!query.trim()" class="tabs publish-picker-tabs"><button v-for="tab in tabs" :key="tab.key" type="button" :class="{ active: source === tab.key }" @click="source = tab.key">{{ tab.title }}</button></div>
      <div v-if="selected.size" class="selection">
        <span v-for="user in selected.values()" :key="user.uid" class="selection-chip">
          <span class="selection-chip-name">@{{ user.username }}</span>
          <button type="button" class="selection-chip-remove" :disabled="submitting" :aria-label="`移除${user.username}`" @click="toggle(user)">×</button>
        </span>
      </div>
      <p v-if="error" class="publish-picker-state" role="alert">{{ error }} <button type="button" @click="load(true)">重试</button></p>
      <div v-if="source === 'recent' && !query.trim() && users.length" class="publish-picker-heading"><span>最近提醒</span><button type="button" @click="clearRecent">清空</button></div>
      <div v-if="visibleUsers.length" class="mention-list">
        <label
          v-for="user in visibleUsers"
          :key="user.uid"
          class="user-choice publish-picker-item"
          :class="{ 'is-selected': selected.has(user.uid), 'is-disabled': submitting || (atLimit && !selected.has(user.uid)) }"
        >
          <AppImage v-if="user.avatar" :src="user.avatar" alt="头像" class="avatar" /><span v-else class="avatar avatar-placeholder"><i class="fas fa-user"></i></span>
          <span class="publish-picker-name">{{ user.username }}</span>
          <input type="checkbox" :checked="selected.has(user.uid)" :disabled="submitting || (atLimit && !selected.has(user.uid))" @change="toggle(user)" />
        </label>
      </div>
      <p v-if="loading" class="publish-picker-state">正在获取酷友…</p><p v-else-if="!visibleUsers.length && !error" class="publish-picker-state">暂无酷友</p>
      <button v-if="hasMore && !loading" type="button" class="publish-picker-more" @click="load(false)">加载更多</button>
    </section>
    <template #footer>
      <div v-if="inviting" class="invite-status" aria-live="polite">
        <span v-if="submitError" class="invite-error"><i class="fas fa-exclamation-circle" aria-hidden="true"></i> {{ submitError }}</span>
        <span v-else :class="['invite-count', { 'is-limit': atLimit }]">已选 {{ selected.size }} / {{ inviteLimit }}</span>
      </div>
      <button type="button" class="publish-confirm" :disabled="!selected.size || submitting" @click="confirm">{{ inviting ? (submitting ? '发送中…' : '发送邀请') : `确定${selected.size ? `（${selected.size}）` : ''}` }}</button>
    </template>
  </PublishOptionSheet>
</template>
<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from 'vue';
import PublishOptionSheet from './PublishOptionSheet.vue';
import '../../styles/publish.css';
import AppImage from '../common/AppImage.vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { readTauriStoreValue, writeTauriStoreValue } from '../../utils/tauriStore';
export interface MentionUser { uid: string; username: string; avatar?: string }
const props = defineProps<{ uid: string; initialQuery?: string; inviting?: boolean; submitting?: boolean; submitError?: string }>();
const emit = defineEmits<{ select: [users: MentionUser[]]; close: [] }>();
const inviteLimit = 10;
const followingTabs = [{ key: 'following', title: '我关注的' }, { key: 'fans', title: '关注我的' }];
const tabs = computed(() => props.inviting ? followingTabs : [{ key: 'recent', title: '最近提醒' }, ...followingTabs]);
const source = ref(props.inviting ? 'following' : 'recent');
const query = ref(props.initialQuery || '');
const users = ref<MentionUser[]>([]);
const selected = ref(new Map<string, MentionUser>());
const visibleUsers = computed(() => props.inviting ? users.value.filter(user => /^[1-9]\d*$/.test(user.uid) && user.uid !== props.uid) : users.value);
const atLimit = computed(() => props.inviting && selected.value.size >= inviteLimit);
const loading = ref(false);
const error = ref('');
const hasMore = ref(false);
let page = 0;
let revision = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
function normalize(value: any): MentionUser[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const user = item.userInfo || item;
    const uid = String(user.uid || item.fuid || '');
    const username = String(user.username || user.userName || item.fusername || '');
    return uid && username ? [{ uid, username, avatar: user.userAvatar || user.avatar || item.fUserAvatar }] : [];
  });
}
async function load(reset: boolean) {
  clearTimeout(timer);
  const request = ++revision;
  const nextPage = reset ? 1 : page + 1;
  if (reset) { users.value = []; hasMore.value = false; }
  loading.value = true;
  error.value = '';
  try {
    let items: MentionUser[];
    if (!query.value.trim() && source.value === 'recent') items = normalize(await readTauriStoreValue('publish_mentions.json', props.uid));
    else {
      const response = query.value.trim() ? await CoolapkTauriAPI.searchUsers(query.value.trim(), nextPage) : source.value === 'following' ? await CoolapkTauriAPI.getFollowUserList(props.uid, nextPage) : await CoolapkTauriAPI.getFansList(props.uid, nextPage);
      if (response?.code !== 200) throw new Error(response?.message || '获取酷友失败');
      items = normalize(response.data);
    }
    if (request !== revision) return;
    const previous = reset ? [] : users.value;
    users.value = [...new Map([...previous, ...items].map((item) => [item.uid, item])).values()];
    page = nextPage;
    hasMore.value = (query.value.trim() !== '' || source.value !== 'recent') && items.length > 0 && (reset || users.value.length > previous.length);
  } catch (failure) { if (request === revision) error.value = String(failure instanceof Error ? failure.message : failure); }
  finally { if (request === revision) loading.value = false; }
}
function toggle(user: MentionUser) {
  if (props.submitting) return;
  if (selected.value.has(user.uid)) selected.value.delete(user.uid);
  else if (!atLimit.value) selected.value.set(user.uid, user);
}
async function confirm() {
  if (!selected.value.size || props.submitting) return;
  const picked = [...selected.value.values()];
  emit('select', picked);
  if (props.inviting) return;
  // 最近提醒按账号保存，切换账号不会混用联系人。
  try {
    const recent = normalize(await readTauriStoreValue('publish_mentions.json', props.uid));
    await writeTauriStoreValue('publish_mentions.json', props.uid, [...new Map([...picked, ...recent].map((item) => [item.uid, item])).values()].slice(0, 50));
  } catch (failure) { console.warn('保存最近联系人失败', failure); }
}
async function clearRecent() { await writeTauriStoreValue('publish_mentions.json', props.uid, []); await load(true); }
watch(query, () => { ++revision; users.value = []; hasMore.value = false; loading.value = false; clearTimeout(timer); timer = setTimeout(() => void load(true), 500); });
watch(() => props.initialQuery, (value) => { if (value !== undefined) query.value = value; });
watch(source, () => { void load(true); });
watch(() => props.uid, () => { selected.value.clear(); void load(true); }, { immediate: true });
onBeforeUnmount(() => { ++revision; clearTimeout(timer); });
</script>
<style scoped>
.mention-picker { min-height: 280px; }
.picker-clear-btn { display: grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; color: var(--text-tertiary); font-size: 14px; cursor: pointer; }
.picker-clear-btn:hover { color: var(--text-secondary); }
.mention-list { display: flex; flex-direction: column; gap: 2px; }
.user-choice {
  padding: 9px 10px;
  border-bottom: 0;
  border-radius: var(--radius-control);
  transition: background-color var(--duration-fast) var(--ease-default), opacity var(--duration-fast) var(--ease-default);
}
.user-choice.is-selected { background: var(--brand-soft); }
.user-choice.is-selected .publish-picker-name { color: var(--brand-primary); font-weight: 600; }
.user-choice.is-disabled { opacity: 0.45; cursor: not-allowed; }
.avatar { width: 38px; height: 38px; border-radius: 50%; flex-shrink: 0; }
.avatar-placeholder { display: grid; place-items: center; background: var(--background); color: var(--text-tertiary); }
.user-choice input { width: 18px; height: 18px; accent-color: var(--brand-primary); cursor: pointer; }
.user-choice.is-disabled input { cursor: not-allowed; }
.selection {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0 0 10px;
  padding: 8px 10px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-control);
  background: var(--background);
}
.selection-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  padding: 4px 6px 4px 10px;
  border-radius: var(--radius-pill);
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-size: 12.5px;
  font-weight: 500;
}
.selection-chip-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.selection-chip-remove {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  color: var(--brand-primary);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-default);
}
.selection-chip-remove:hover:not(:disabled) { background: rgba(16, 183, 104, 0.18); }
.invite-status { align-self: center; flex: 1; min-width: 0; color: var(--text-secondary); font-size: 13px; overflow-wrap: anywhere; }
.invite-count { font-variant-numeric: tabular-nums; }
.invite-count.is-limit { color: var(--brand-primary); font-weight: 600; }
.invite-error { display: inline-flex; align-items: center; gap: 5px; color: var(--danger); font-size: 12.5px; }
.publish-confirm { flex-shrink: 0; font-weight: 500; }
@media (max-width: 600px) {
  .mention-picker { padding-top: 10px; }
  .user-choice { min-height: 52px; padding: 9px 8px; }
}
</style>
