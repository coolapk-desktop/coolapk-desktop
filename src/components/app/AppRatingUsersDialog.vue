<template>
  <AppDialog :is-open="true" title="应用评分明细" :width="460" @close="!ratingPending && emit('close')">
    <div v-if="score !== '—' || count !== null" class="app-rating-summary">
      <strong v-if="score !== '—'">{{ score }} 分</strong>
      <span v-if="count !== null">{{ count }} 人评分</span>
    </div>
    <section class="my-app-rating" aria-label="我的评分">
      <template v-if="authStore.isLoggedIn">
        <strong>我的评分</strong>
        <div class="rating-stars" role="group" aria-label="给应用打星">
          <button v-for="star in 5" :key="star" type="button" :aria-label="`${star} 星`" :aria-pressed="draftRating === star" :disabled="ratingPending" @click="draftRating = star">
            <i :class="star <= draftRating ? 'fas fa-star' : 'far fa-star'" aria-hidden="true"></i>
          </button>
        </div>
        <div class="rating-actions">
          <AppButton v-if="myRating" size="sm" variant="secondary" :disabled="ratingPending" @click="saveRating(0)">撤回评分</AppButton>
          <AppButton size="sm" variant="primary" :disabled="!draftRating || draftRating === myRating || ratingPending" @click="saveRating(draftRating)">提交评分</AppButton>
        </div>
        <p v-if="ratingError" class="rating-load-error" role="alert">{{ ratingError }}</p>
      </template>
      <AppButton v-else size="sm" variant="secondary" @click="loginToRate">登录后评分</AppButton>
    </section>
    <LoadingState v-if="loading && !rows.length" text="正在加载评分用户…" />
    <ErrorState v-else-if="error && !rows.length" title="无法加载评分用户" :message="error" @retry="load" />
    <EmptyState v-else-if="!rows.length" title="暂无评分用户" />
    <ul v-else class="app-rating-users">
      <li v-for="user in rows" :key="user.uid">
        <RouterLink :to="'/user/' + user.uid" @click="emit('close')">
          <AppAvatar :src="user.avatar" size="sm" alt="" />
          <span>{{ user.name }}</span>
          <i class="fas fa-chevron-right" aria-hidden="true"></i>
        </RouterLink>
      </li>
    </ul>
    <p v-if="error && rows.length" class="rating-load-error" role="alert">{{ error }}</p>
    <template v-if="rows.length && hasMore" #footer>
      <AppButton variant="secondary" size="sm" :loading="loading" @click="load">{{ error ? '重试' : '加载更多' }}</AppButton>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useAuthStore } from '../../stores/auth';
import { getErrorMessage } from '../../utils/errors';
import { showToast } from '../../utils/toast';
import { getUserUid } from '../../utils/userRoute';
import AppAvatar from '../common/AppAvatar.vue';
import AppButton from '../common/AppButton.vue';
import AppDialog from '../common/AppDialog.vue';
import EmptyState from '../common/EmptyState.vue';
import ErrorState from '../common/ErrorState.vue';
import LoadingState from '../common/LoadingState.vue';

const props = defineProps<{ apkId: string; score: string; count: number | null; myRating: number }>();
type RatingSummary = { score?: string; votenum?: string };
const emit = defineEmits<{ close: []; rated: [value: number, summary?: RatingSummary] }>();
const authStore = useAuthStore();
const draftRating = ref(props.myRating);
const ratingPending = ref(false);
const ratingError = ref('');
let disposed = false;
const rows = ref<{ uid: string; name: string; avatar: string }[]>([]);
const loading = ref(false);
const error = ref('');
const hasMore = ref(true);
let firstItem = '', lastItem = '', page = 1, revision = 0;

function loginToRate() {
  emit('close');
  authStore.openLoginModal();
}

async function saveRating(value: number) {
  const account = String(authStore.user?.uid ?? '');
  if (!account || ratingPending.value || value === props.myRating) return;
  const apkId = props.apkId;
  ratingPending.value = true;
  ratingError.value = '';
  try {
    const result = await CoolapkTauriAPI.changeRatingStatus(apkId, value, account);
    if (account !== String(authStore.user?.uid ?? '') || props.apkId !== apkId) return;
    if (result?.code !== 200) throw new Error(result?.message || '评分操作失败');
    if (disposed) return;
    emit('rated', value, result.data);
    showToast(value ? '评分已提交' : '评分已撤回', 'success');
    resetUsers();
  } catch (failure) {
    if (!disposed) ratingError.value = getErrorMessage(failure, '评分操作失败');
  } finally {
    ratingPending.value = false;
  }
}

async function load() {
  if (!props.apkId || loading.value || !hasMore.value) return;
  const current = revision;
  loading.value = true;
  error.value = '';
  try {
    const result = await CoolapkTauriAPI.getApkRatingUserList(props.apkId, page, firstItem, lastItem);
    if (current !== revision) return;
    if (result?.code !== 200 || !Array.isArray(result.data)) throw new Error(result?.message || '评分用户返回格式不正确');
    const users = new Set(rows.value.map(row => row.uid));
    const entries: typeof rows.value = [];
    const cursorIds: string[] = [];
    for (const item of result.data) {
      const uid = getUserUid(item);
      if (!uid) continue;
      const cursor = String(item.id ?? '');
      if (cursor) cursorIds.push(cursor);
      if (users.has(uid)) continue;
      users.add(uid);
      const profile = item.userInfo || item.user || item;
      entries.push({ uid, name: String(profile.username || profile.userName || '酷友'), avatar: String(profile.userAvatar || profile.avatar || '') });
    }
    const nextLast = cursorIds.at(-1);
    hasMore.value = Boolean(nextLast && nextLast !== lastItem);
    // 官方用评分记录 ID 翻页，点击用户时才使用 UID。
    firstItem ||= cursorIds[0] || '';
    lastItem = nextLast || '';
    rows.value.push(...entries);
    page++;
  } catch (failure) {
    if (current === revision) error.value = getErrorMessage(failure, '加载评分用户失败');
  } finally {
    if (current === revision) loading.value = false;
  }
}

function resetUsers() {
  revision++;
  rows.value = [];
  loading.value = false;
  hasMore.value = true;
  firstItem = lastItem = '';
  page = 1;
  void load();
}
watch(() => props.apkId, resetUsers, { immediate: true });
watch(() => props.myRating, value => { draftRating.value = value; });
onBeforeUnmount(() => { disposed = true; revision++; });
</script>

<style scoped>
.app-rating-summary { display: flex; align-items: baseline; gap: 10px; margin-bottom: 8px; color: var(--text-secondary); }
.app-rating-summary strong { color: var(--text-primary); font-size: 20px; }
.app-rating-users { padding: 0; margin: 0; list-style: none; }
.app-rating-users a { display: flex; align-items: center; gap: 10px; min-height: 46px; padding: 6px 8px; border-radius: 8px; color: var(--text-primary); text-decoration: none; }
.app-rating-users a:hover { background: var(--surface-hover); }
.app-rating-users a span { min-width: 0; flex: 1; overflow-wrap: anywhere; }
.app-rating-users i { color: var(--text-secondary); font-size: 12px; }
.rating-load-error { color: var(--danger); }
.my-app-rating { margin: 12px 0; padding: 12px 0; border-block: 1px solid var(--border); }
.rating-stars, .rating-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.rating-stars button { width: 40px; height: 42px; padding: 0; color: var(--brand-primary); border: 0; border-radius: 8px; background: transparent; font-size: 21px; }
.rating-stars button:hover { background: var(--surface-hover); }
.rating-stars button:disabled { opacity: .6; }
</style>
