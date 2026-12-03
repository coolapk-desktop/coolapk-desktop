<template>
  <AppDialog :is-open="true" title="应用评分明细" :width="480" @close="!ratingPending && emit('close')">
    <div v-if="score !== '—' || count !== null" class="app-rating-summary">
      <div class="rating-summary-score">
        <strong v-if="score !== '—'" class="summary-score-num">{{ score }}</strong>
        <div class="summary-score-meta">
          <span v-if="score !== '—'" class="summary-stars" aria-hidden="true">
            <i
              v-for="(star, idx) in summaryStars"
              :key="idx"
              :class="[
                star === 'full' ? 'fas fa-star' : star === 'half' ? 'fas fa-star-half-stroke' : 'far fa-star',
                { 'is-empty': star === 'empty' },
              ]"
            ></i>
          </span>
          <span v-if="count !== null" class="summary-count">{{ formattedCount }} 人评分</span>
        </div>
      </div>
    </div>

    <section class="my-app-rating" aria-label="我的评分">
      <template v-if="authStore.isLoggedIn">
        <div class="my-rating-head">
          <strong class="my-rating-title">我的评分</strong>
          <span class="my-rating-hint" :class="{ 'is-rated': activePreviewRating > 0 }">
            {{ ratingHintText }}
          </span>
        </div>
        <div class="my-rating-row">
          <div
            class="rating-stars"
            role="group"
            aria-label="给应用打星"
            @mouseleave="hoverRating = 0"
          >
            <button
              v-for="star in 5"
              :key="star"
              type="button"
              :class="['star-btn', { 'is-active': star <= activePreviewRating }]"
              :aria-label="`${star} 星`"
              :aria-pressed="draftRating === star"
              :disabled="ratingPending"
              @mouseenter="hoverRating = star"
              @focus="hoverRating = star"
              @blur="hoverRating = 0"
              @click="draftRating = star"
            >
              <i :class="star <= activePreviewRating ? 'fas fa-star' : 'far fa-star'" aria-hidden="true"></i>
            </button>
          </div>
          <div class="rating-actions">
            <AppButton v-if="myRating" size="sm" variant="ghost" :disabled="ratingPending" @click="saveRating(0)">撤回评分</AppButton>
            <AppButton size="sm" variant="primary" :loading="ratingPending" :disabled="!draftRating || draftRating === myRating || ratingPending" @click="saveRating(draftRating)">
              {{ myRating ? '更新评分' : '提交评分' }}
            </AppButton>
          </div>
        </div>
        <p v-if="ratingError" class="rating-load-error" role="alert">{{ ratingError }}</p>
      </template>
      <div v-else class="my-rating-guest">
        <span>登录后可为该应用打星评分</span>
        <AppButton size="sm" variant="secondary" @click="loginToRate">登录后评分</AppButton>
      </div>
    </section>

    <section class="rating-users-section" aria-label="评分用户列表">
      <div v-if="rows.length" class="rating-users-heading">最近评分</div>
      <LoadingState v-if="loading && !rows.length" text="正在加载评分用户…" />
      <ErrorState v-else-if="error && !rows.length" title="无法加载评分用户" :message="error" @retry="load" />
      <EmptyState v-else-if="!rows.length" title="暂无评分用户" />
      <ul v-else class="app-rating-users custom-scrollbar">
        <li v-for="user in rows" :key="user.uid">
          <RouterLink :to="'/user/' + user.uid" class="rating-user-link" @click="emit('close')">
            <AppAvatar :src="user.avatar" size="sm" alt="" />
            <span class="rating-user-name">{{ user.name }}</span>
            <span v-if="user.rating > 0" class="rating-user-stars" :aria-label="`评了 ${user.rating} 星`" :title="`${user.rating} 星`">
              <i v-for="star in 5" :key="star" :class="[star <= user.rating ? 'fas fa-star' : 'far fa-star', { 'is-empty': star > user.rating }]" aria-hidden="true"></i>
            </span>
            <i class="fas fa-chevron-right rating-user-chevron" aria-hidden="true"></i>
          </RouterLink>
        </li>
      </ul>
      <p v-if="error && rows.length" class="rating-load-error" role="alert">{{ error }}</p>
    </section>

    <template v-if="rows.length && hasMore" #footer>
      <AppButton variant="secondary" size="sm" :loading="loading" @click="load">{{ error ? '重试' : '加载更多' }}</AppButton>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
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

const RATING_LABELS = ['', '很差', '较差', '一般', '推荐', '力荐'];
const PAGE_SIZE = 20;

const props = defineProps<{ apkId: string; score: string; count: number | null; myRating: number }>();
type RatingSummary = { score?: string; votenum?: string };
type RatingUserRow = { uid: string; name: string; avatar: string; rating: number };

const emit = defineEmits<{ close: []; rated: [value: number, summary?: RatingSummary] }>();
const authStore = useAuthStore();
const draftRating = ref(props.myRating);
const hoverRating = ref(0);
const ratingPending = ref(false);
const ratingError = ref('');
let disposed = false;
const rows = ref<RatingUserRow[]>([]);
const loading = ref(false);
const error = ref('');
const hasMore = ref(true);
let firstItem = '', lastItem = '', page = 1, revision = 0;

const activePreviewRating = computed(() => hoverRating.value || draftRating.value);
const formattedCount = computed(() => props.count === null ? '' : props.count.toLocaleString('zh-CN'));

const summaryStars = computed<('full' | 'half' | 'empty')[]>(() => {
  const raw = Number.parseFloat(props.score);
  if (!Number.isFinite(raw)) return Array(5).fill('empty');
  const fiveScale = raw > 5 ? raw / 2 : raw;
  return Array.from({ length: 5 }, (_, index) => {
    const pos = index + 1;
    if (fiveScale >= pos) return 'full';
    if (fiveScale >= pos - 0.7) return 'half';
    return 'empty';
  });
});

const ratingHintText = computed(() => {
  if (hoverRating.value > 0) return `${hoverRating.value} 星 · ${RATING_LABELS[hoverRating.value]}`;
  if (draftRating.value > 0 && draftRating.value !== props.myRating) return `待提交 ${draftRating.value} 星 · ${RATING_LABELS[draftRating.value]}`;
  if (props.myRating > 0) return `已评 ${props.myRating} 星 · ${RATING_LABELS[props.myRating]}`;
  return '点击星级打分';
});

function avatarFallbackByUid(uid: string): string {
  if (!/^\d+$/.test(uid)) return '';
  const padded = uid.padStart(9, '0');
  return `https://avatar.coolapk.com/data/${padded.slice(0, 3)}/${padded.slice(3, 5)}/${padded.slice(5, 7)}/${uid.slice(-2)}_avatar_middle.jpg`;
}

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
    const entries: RatingUserRow[] = [];
    const cursorIds: string[] = [];
    for (const item of result.data) {
      const uid = getUserUid(item);
      if (!uid) continue;
      const cursor = String(item.id ?? item.entityId ?? '').trim();
      if (cursor) cursorIds.push(cursor);
      if (users.has(uid)) continue;
      users.add(uid);
      const profile = item.userInfo || item.user || item;
      const rawValue = Number(item.value ?? item.rating ?? item.score ?? 0);
      const rating = Number.isInteger(rawValue) && rawValue >= 1 && rawValue <= 5 ? rawValue : 0;
      entries.push({
        uid,
        name: String(profile.username || profile.userName || '酷友'),
        avatar: String(profile.userAvatar || profile.avatar || '') || avatarFallbackByUid(uid),
        rating,
      });
    }
    const nextLast = cursorIds.at(-1) || '';
    // /v6/apk/ratingUserList 线上仅返回 uid/username/value 时依赖 page 翻页；返回记录 id 时同时传递游标。
    const cursorProgressed = !nextLast || nextLast !== lastItem;
    hasMore.value = entries.length > 0 && result.data.length >= PAGE_SIZE && cursorProgressed;
    if (cursorIds[0]) firstItem ||= cursorIds[0];
    if (nextLast) lastItem = nextLast;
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
.app-rating-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--border-light, var(--border));
}

.rating-summary-score {
  display: flex;
  align-items: center;
  gap: 14px;
}

.summary-score-num {
  font-size: 32px;
  font-weight: 800;
  line-height: 1;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
  color: #f59e0b;
}

.summary-score-meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.summary-stars {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 13px;
  color: #f59e0b;
}

.summary-stars .is-empty {
  color: var(--border);
}

.summary-count {
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
  color: var(--text-secondary);
}

.my-app-rating {
  padding: 14px 0;
  border-bottom: 1px solid var(--border-light, var(--border));
}

.my-rating-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.my-rating-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}

.my-rating-hint {
  font-size: 12.5px;
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
}

.my-rating-hint.is-rated {
  color: #d97706;
  font-weight: 500;
}

:global([data-theme='dark']) .my-rating-hint.is-rated {
  color: #fbbf24;
}

.my-rating-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
}

.rating-stars {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.star-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  padding: 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text-tertiary);
  font-size: 20px;
  cursor: pointer;
  transition: transform var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}

.star-btn.is-active {
  color: #f59e0b;
}

.star-btn:hover:not(:disabled) {
  background: var(--surface-hover);
  transform: scale(1.08);
}

.star-btn:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: 1px;
}

.star-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.rating-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}

.my-rating-guest {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 13.5px;
  color: var(--text-secondary);
}

.rating-users-section {
  padding-top: 12px;
}

.rating-users-heading {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-tertiary);
  margin-bottom: 8px;
}

.app-rating-users {
  padding: 0;
  margin: 0;
  list-style: none;
  max-height: 320px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.rating-user-link {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 6px 8px;
  border-radius: 10px;
  color: var(--text-primary);
  text-decoration: none;
  transition: background-color var(--duration-fast) var(--ease-default);
}

.rating-user-link:hover {
  background: var(--surface-hover);
}

.rating-user-name {
  min-width: 0;
  flex: 1;
  font-size: 14px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rating-user-stars {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 11px;
  color: #f59e0b;
  flex-shrink: 0;
}

.rating-user-stars .is-empty {
  color: var(--border);
}

.rating-user-chevron {
  color: var(--text-tertiary);
  font-size: 11px;
  flex-shrink: 0;
}

.rating-load-error {
  margin: 8px 0 0;
  font-size: 13px;
  color: var(--danger);
}
</style>
