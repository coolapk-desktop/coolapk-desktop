<template>
  <AppDialog :is-open="true" title="关注者" :width="460" @close="emit('close')">
    <LoadingState v-if="loading && !users.length" text="正在加载关注者…" />
    <ErrorState v-else-if="error && !users.length" title="关注者加载失败" :message="error" @retry="load" />
    <EmptyState v-else-if="!users.length" title="暂无关注者" />
    <ul v-else class="node-follower-list">
      <li v-for="user in users" :key="user.uid">
        <button type="button" class="node-follower" @click="openUser(user.uid)">
          <AppAvatar :src="user.avatar" size="sm" :alt="''" />
          <div class="node-follower-copy">
            <div class="node-follower-head">
              <span class="node-follower-name">{{ user.name }}</span>
              <span v-if="user.level > 0" class="node-follower-level">LV{{ user.level }}</span>
            </div>
            <span v-if="user.subtitle" class="node-follower-sub">{{ user.subtitle }}</span>
          </div>
          <i class="fas fa-chevron-right node-follower-arrow" aria-hidden="true"></i>
        </button>
      </li>
    </ul>
    <div v-if="users.length && (more || error)" class="node-followers-more">
      <span v-if="error" role="alert" class="node-followers-error">{{ error }}</span>
      <AppButton size="sm" variant="secondary" :loading="loading" @click="load">{{ error ? '重试' : '加载更多' }}</AppButton>
    </div>
  </AppDialog>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { getErrorMessage } from '../../utils/errors';
import { getUserUid } from '../../utils/userRoute';
import AppDialog from '../common/AppDialog.vue';
import AppAvatar from '../common/AppAvatar.vue';
import AppButton from '../common/AppButton.vue';
import LoadingState from '../common/LoadingState.vue';
import EmptyState from '../common/EmptyState.vue';
import ErrorState from '../common/ErrorState.vue';

interface Follower { uid: string; name: string; avatar: string; level: number; subtitle: string }
const props = defineProps<{ kind: 'apk' | 'topic' | 'question' | 'product'; target: string }>();
const emit = defineEmits<{ close: [] }>();
const router = useRouter();
const users = ref<Follower[]>([]);
const loading = ref(false);
const error = ref('');
const more = ref(true);
let page = 1, revision = 0;
let firstItem = '', lastItem = '';

async function load() {
  if (!props.target || loading.value || !more.value) return;
  const request = ++revision;
  loading.value = true;
  error.value = '';
  try {
    const result = await CoolapkTauriAPI.getNodeFollowers(props.kind, props.target, page, firstItem, lastItem);
    if (request !== revision) return;
    if (result?.code !== 200 || !Array.isArray(result.data)) throw new Error(result?.message || '读取关注者失败');
    const incoming: Follower[] = [];
    for (const item of result.data) {
      const person = item?.userInfo || item;
      const uid = getUserUid(person);
      if (uid && (!item?.entityType || item.entityType === 'user')) {
        const verifyTitle = String(person.verify_title || person.verifyTitle || '').trim();
        const bio = String(person.bio || person.sign || '').trim();
        incoming.push({
          uid,
          name: String(person.username || person.userName || '酷友'),
          avatar: String(person.userAvatar || person.avatar || ''),
          level: Math.max(0, Number(person.level || person.userLevel || 0) || 0),
          subtitle: verifyTitle || bio,
        });
      }
    }
    const merged = new Map(users.value.map(user => [user.uid, user]));
    const count = merged.size;
    for (const user of incoming) merged.set(user.uid, user);
    const next = incoming.at(-1)?.uid || '';
    more.value = Boolean(next && next !== lastItem && merged.size > count);
    firstItem ||= incoming[0]?.uid || '';
    lastItem = next;
    page += 1;
    users.value = [...merged.values()];
  } catch (failure) {
    if (request === revision) error.value = getErrorMessage(failure, '读取关注者失败');
  } finally { if (request === revision) loading.value = false; }
}

function openUser(uid: string) {
  emit('close');
  void router.push(`/user/${uid}`);
}

watch(() => [props.kind, props.target] as const, () => {
  ++revision;
  page = 1; firstItem = lastItem = '';
  users.value = []; loading.value = false; more.value = true;
  void load();
}, { immediate: true });
onBeforeUnmount(() => { ++revision; });
</script>

<style scoped>
.node-follower-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.node-follower {
  width: 100%;
  min-height: 52px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 10px;
  border: 0;
  border-radius: var(--radius-control);
  background: transparent;
  text-align: left;
  color: var(--text-primary);
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-default);
}

.node-follower:hover {
  background: var(--surface-hover);
}

.node-follower:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: -2px;
}

.node-follower-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.node-follower-head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.node-follower-name {
  min-width: 0;
  font-size: 14px;
  font-weight: 500;
  line-height: 1.35;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.node-follower-level {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-size: 10px;
  font-weight: 600;
  line-height: 1.4;
}

.node-follower-sub {
  font-size: 12px;
  line-height: 1.35;
  color: var(--text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.node-follower-arrow {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--text-tertiary);
  transition: transform var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}

.node-follower:hover .node-follower-arrow {
  color: var(--brand-primary);
  transform: translateX(2px);
}

.node-followers-more {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--border-light);
}

.node-followers-error {
  color: var(--danger);
  font-size: 12px;
}
</style>
