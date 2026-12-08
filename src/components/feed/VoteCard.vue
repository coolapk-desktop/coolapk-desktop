<template>
  <section class="vote-card" @click.stop>
    <div class="vote-heading">
      <div class="vote-title-group">
        <span class="vote-icon" aria-hidden="true"><i class="fas fa-square-poll-vertical"></i></span>
        <span class="vote-title">{{ voteTitle }}</span>
        <span class="vote-rule">{{ ruleText }}</span>
      </div>
      <span v-if="totalVotes > 0" class="vote-total">{{ totalVotes }} 人参与</span>
    </div>

    <div class="vote-options">
      <div
        v-for="option in options"
        :key="optionKey(option)"
        class="vote-option-row"
        :class="{
          'is-selected': selectedIds.includes(optionKey(option)),
          'is-result': submitted || ended,
        }"
      >
        <button
          type="button"
          class="vote-option"
          :class="{ 'is-selected': selectedIds.includes(optionKey(option)) }"
          :aria-pressed="selectedIds.includes(optionKey(option))"
          :disabled="submitted || ended || submitting"
          @click="toggleOption(option)"
        >
          <span
            v-if="(submitted || ended) && optionPercent(option) !== null"
            class="vote-option-bar"
            :style="{ width: `${optionPercent(option)}%` }"
            aria-hidden="true"
          ></span>
          <span
            class="vote-option-mark"
            :style="!selectedIds.includes(optionKey(option)) ? { borderColor: optionColor(option) } : undefined"
          >
            <i v-if="selectedIds.includes(optionKey(option))" class="fas fa-check" aria-hidden="true"></i>
          </span>
          <span class="vote-option-name">{{ optionTitle(option) }}</span>
          <span v-if="(submitted || ended) && optionCount(option) !== null" class="vote-option-stats">
            <span class="vote-option-count">{{ optionCount(option) }} 票</span>
            <span v-if="optionPercent(option) !== null" class="vote-option-percent">{{ optionPercent(option) }}%</span>
          </span>
        </button>
        <button
          v-if="(submitted || ended) && detailId && optionKey(option)"
          type="button"
          class="vote-option-details"
          :aria-label="`查看选项 ${optionTitle(option)} 的详情`"
          title="查看选项详情"
          @click="viewOption(option)"
        >
          <i class="fas fa-chevron-right" aria-hidden="true"></i>
        </button>
      </div>
    </div>

    <VoteOptionDialog
      v-if="activeOption"
      :vote-id="detailId"
      :option-id="activeOption.id"
      :title="activeOption.title"
      @close="activeOption = null"
    />

    <div class="vote-footer">
      <span v-if="ended" class="vote-hint">投票已结束</span>
      <span v-else-if="submitted" class="vote-submitted"><i class="fas fa-check-circle" aria-hidden="true"></i> 已参与投票</span>
      <button
        v-else-if="canVoteAnonymously"
        type="button"
        role="switch"
        class="vote-anonymous"
        :class="{ 'is-active': anonymous }"
        :aria-checked="anonymous"
        @click="anonymous = !anonymous"
      >
        <span class="vote-anonymous-track" aria-hidden="true"></span>
        <span>匿名投票</span>
      </button>
      <span v-else class="vote-hint">{{ maxSelect === 1 ? '请选择一个选项' : minSelect > 1 ? `至少选择 ${minSelect} 项` : '请选择投票选项' }}</span>
      <button
        v-if="!submitted && !ended"
        type="button"
        class="vote-submit"
        :disabled="submitting || !canSubmit"
        @click="submitVote"
      >
        {{ submitting ? '提交中…' : '投票' }}
      </button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onDeactivated, ref, watch } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useAuthStore } from '../../stores/auth';
import { showToast } from '../../utils/toast';
import { getErrorMessage } from '../../utils/errors';
import { triggerHapticFeedback } from '../../utils/haptics';
import VoteOptionDialog from './VoteOptionDialog.vue';

const props = defineProps<{
  feedId: string | number;
  vote: any;
}>();

const authStore = useAuthStore();
const voteState = ref<any>(props.vote || {});
const selectedIds = ref<string[]>(initialSelectedIds(props.vote));
const submitted = ref(hasExistingVote(props.vote));
const submitting = ref(false);
const anonymous = ref(false);
const activeOption = ref<{ id: string; title: string } | null>(null);

onDeactivated(() => {
  activeOption.value = null;
});

watch([() => props.vote, () => props.feedId], ([value, feedId], [_, previousId]) => {
  voteState.value = value || {};
  if (feedId !== previousId) {
    submitted.value = false;
    submitting.value = false;
    anonymous.value = false;
    activeOption.value = null;
  }
  if (!submitted.value) selectedIds.value = initialSelectedIds(value);
  submitted.value = submitted.value || hasExistingVote(value);
}, { deep: true });

const voteId = computed(() => String(voteState.value?.id || voteState.value?.voteId || props.feedId || ''));
// 官方的正反观点详情用外层动态 ID，普通投票详情用投票 ID。
const detailId = computed(() => Number(voteState.value?.type) === 0 ? String(props.feedId || '') : voteId.value);
const canVoteAnonymously = computed(() => Number(voteState.value?.anonymous_status ?? voteState.value?.anonymousStatus) === 1);
function votingEnded(): boolean {
  const end = Number(voteState.value?.end_time ?? voteState.value?.endTime);
  return end > 0 && Math.floor(Date.now() / 1000) >= end;
}
const ended = computed(votingEnded);

function viewOption(option: any) {
  activeOption.value = { id: optionKey(option), title: optionTitle(option) };
}

const options = computed<any[]>(() => {
  const raw = voteState.value?.options || voteState.value?.voteOptions || voteState.value?.vote_options;
  if (!Array.isArray(raw)) return [];
  return [...raw].sort((a, b) => Number(a?.order ?? a?.sort ?? 0) - Number(b?.order ?? b?.sort ?? 0));
});

const maxSelect = computed(() => {
  const value = Number(voteState.value?.max_select_num ?? voteState.value?.maxSelectNum ?? options.value.length);
  return value > 0 ? value : options.value.length;
});

const minSelect = computed(() => {
  const value = Number(voteState.value?.min_select_num ?? voteState.value?.minSelectNum ?? 1);
  return value > 0 ? Math.min(value, maxSelect.value) : 1;
});

const voteTitle = computed(() => String(voteState.value?.message_title || voteState.value?.title || '投票'));
const totalVotes = computed(() => Number(voteState.value?.total_vote_num ?? voteState.value?.totalVoteNum ?? 0));
const optionCountSum = computed(() => options.value.reduce((sum, item) => sum + Math.max(0, optionCount(item) ?? 0), 0));
const ruleText = computed(() => maxSelect.value > 1 ? `最多选 ${maxSelect.value} 项` : '单选');
const canSubmit = computed(() => selectedIds.value.length >= minSelect.value && selectedIds.value.length <= maxSelect.value);

function optionKey(option: any): string {
  if (typeof option === 'string' || typeof option === 'number') return String(option);
  return String(option?.id ?? option?.option_id ?? option?.optionId ?? option?.value ?? '');
}

function optionTitle(option: any): string {
  return String(option?.title ?? option?.name ?? option?.text ?? option?.label ?? '未命名选项');
}

function optionColor(option: any): string {
  return String(option?.color || 'var(--brand-primary)');
}

function optionCount(option: any): number | null {
  const value = option?.total_select_num ?? option?.totalSelectNum ?? option?.vote_num ?? option?.voteNum ?? option?.count ?? option?.num ?? option?.total_num;
  if (value === undefined || value === null || value === '') return null;
  const count = Number(value);
  return Number.isFinite(count) ? count : null;
}

function optionPercent(option: any): number | null {
  const count = optionCount(option);
  const denominator = optionCountSum.value > 0 ? optionCountSum.value : totalVotes.value;
  if (count === null || denominator <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((count / denominator) * 100)));
}

function hasExistingVote(vote: any): boolean {
  return initialSelectedIds(vote).length > 0
    || Number(vote?.is_vote ?? vote?.isVote ?? vote?.voted ?? vote?.user_vote ?? vote?.userVote) === 1;
}

function initialSelectedIds(vote: any): string[] {
  const raw = vote?.user_selected_option || vote?.userSelectedOption
    || vote?.selected_options || vote?.selectedOptions || vote?.user_vote || vote?.userVote;
  if (typeof raw === 'string') return raw.split(',').map(id => id.trim()).filter(Boolean);
  return Array.isArray(raw) ? raw.map(optionKey).filter(Boolean) : [];
}

function toggleOption(option: any) {
  const id = optionKey(option);
  if (!id || submitted.value || submitting.value || votingEnded()) return;
  if (selectedIds.value.includes(id)) {
    triggerHapticFeedback('selection');
    selectedIds.value = selectedIds.value.filter((value) => value !== id);
    return;
  }
  if (maxSelect.value === 1) {
    triggerHapticFeedback('selection');
    selectedIds.value = [id];
    return;
  }
  if (selectedIds.value.length >= maxSelect.value) {
    showToast(`最多选择 ${maxSelect.value} 项`, 'warning');
    return;
  }
  triggerHapticFeedback('selection');
  selectedIds.value = [...selectedIds.value, id];
}

async function submitVote() {
  if (!canSubmit.value || submitted.value || submitting.value || votingEnded()) return;
  if (!authStore.isLoggedIn) {
    authStore.openLoginModal();
    return;
  }

  triggerHapticFeedback('medium');
  const id = voteId.value;
  submitting.value = true;
  try {
    const response: any = await CoolapkTauriAPI.createUserVote(id, selectedIds.value, canVoteAnonymously.value && anonymous.value);
    if (id !== voteId.value) return;
    const returnedVote = response?.data?.vote || response?.data;
    if (returnedVote && typeof returnedVote === 'object' && !Array.isArray(returnedVote)) {
      voteState.value = { ...voteState.value, ...returnedVote };
    }
    submitted.value = true;
    showToast('投票成功', 'success');
  } catch (error) {
    if (id === voteId.value) showToast(getErrorMessage(error, '投票失败'), 'error');
  } finally {
    if (id === voteId.value) submitting.value = false;
  }
}
</script>

<style scoped>
.vote-card {
  margin: 12px 0 6px;
  padding: 14px 16px;
  width: min(520px, 100%);
  border: 1px solid var(--border-light);
  border-radius: 12px;
  background: var(--background);
}

.vote-heading,
.vote-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.vote-heading {
  margin-bottom: 12px;
  align-items: flex-start;
}

.vote-title-group {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
  min-width: 0;
  flex: 1;
}

.vote-icon {
  display: inline-grid;
  place-items: center;
  flex: 0 0 22px;
  width: 22px;
  height: 22px;
  border-radius: var(--radius-sm);
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-size: 12px;
}

.vote-title {
  color: var(--text-primary);
  font-size: 14.5px;
  font-weight: 600;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.vote-rule {
  padding: 1px 7px;
  border-radius: var(--radius-pill);
  background: var(--surface);
  border: 1px solid var(--border-light);
  color: var(--text-tertiary);
  font-size: 11px;
  white-space: nowrap;
}

.vote-total,
.vote-hint {
  color: var(--text-tertiary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.vote-options {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.vote-option-row {
  position: relative;
  display: flex;
  align-items: stretch;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
  transition: border-color var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default);
}

.vote-option-row:hover:not(.is-result) {
  border-color: var(--brand-primary);
}

.vote-option-row.is-selected {
  border-color: var(--brand-primary);
}

.vote-option-bar {
  position: absolute;
  inset: 0 auto 0 0;
  z-index: 0;
  background: var(--surface-active);
  pointer-events: none;
  transition: width 260ms var(--ease-default);
}

.vote-option-row.is-selected .vote-option-bar {
  background: var(--brand-soft);
}

.vote-option {
  position: relative;
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  min-height: 40px;
  padding: 8px 12px;
  border: 0;
  background: transparent;
  color: var(--text-primary);
  cursor: pointer;
  text-align: left;
  overflow: hidden;
}

.vote-option > :not(.vote-option-bar) {
  position: relative;
  z-index: 1;
}

.vote-option:disabled {
  cursor: default;
}

.vote-option-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 18px;
  width: 18px;
  height: 18px;
  margin-right: 10px;
  border: 2px solid var(--border);
  border-radius: 50%;
  color: var(--text-inverse);
  font-size: 10px;
  transition: border-color var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default);
}

.vote-option-row.is-selected .vote-option-mark {
  border-color: var(--brand-primary);
  background: var(--brand-primary);
}

.vote-option-name {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 14px;
  font-weight: 500;
}

.vote-option-stats {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: 10px;
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

.vote-option-count {
  color: var(--text-secondary);
  font-size: 12px;
}

.vote-option-percent {
  color: var(--text-tertiary);
  font-size: 12px;
  font-weight: 600;
}

.vote-option-row.is-selected .vote-option-percent {
  color: var(--brand-primary);
}

.vote-option-details {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 36px;
  border-left: 1px solid var(--border-light);
  color: var(--text-tertiary);
  font-size: 11px;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}

.vote-option-details:hover,
.vote-option-details:focus-visible {
  background: var(--surface-hover);
  color: var(--brand-primary);
}

.vote-footer {
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--border-light);
}

.vote-anonymous {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 28px;
  padding: 2px 4px 2px 0;
  border-radius: var(--radius-pill);
  color: var(--text-secondary);
  font-size: 12.5px;
  transition: color var(--duration-fast) var(--ease-default);
}

.vote-anonymous:hover,
.vote-anonymous.is-active {
  color: var(--text-primary);
}

.vote-anonymous-track {
  position: relative;
  width: 30px;
  height: 17px;
  border-radius: var(--radius-pill);
  background: var(--border);
  transition: background-color var(--duration-fast) var(--ease-default);
}

.vote-anonymous-track::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
  transition: transform var(--duration-fast) var(--ease-default);
}

.vote-anonymous.is-active .vote-anonymous-track {
  background: var(--brand-primary);
}

.vote-anonymous.is-active .vote-anonymous-track::after {
  transform: translateX(13px);
}

.vote-submit {
  min-width: 72px;
  height: 30px;
  padding: 0 16px;
  border-radius: var(--radius-pill);
  background: var(--brand-primary);
  color: var(--text-inverse);
  font-size: 13px;
  font-weight: 600;
  transition: background-color var(--duration-fast) var(--ease-default), opacity var(--duration-fast) var(--ease-default);
}

.vote-submit:hover:not(:disabled) {
  background: var(--brand-hover);
}

.vote-submit:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.vote-submitted {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--brand-primary);
  font-size: 12.5px;
  font-weight: 500;
}

.vote-card button:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: -2px;
}

@media (max-width: 600px) {
  .vote-card {
    width: 100%;
    padding: 12px;
  }

  .vote-option {
    min-height: 44px;
  }

  .vote-option-details {
    flex-basis: 42px;
    min-height: 44px;
  }
}
</style>
