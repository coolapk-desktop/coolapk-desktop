<template>
  <section class="vote-card" @click.stop>
    <div class="vote-heading">
      <div>
        <span class="vote-title"><i class="fas fa-square-poll-vertical"></i> {{ voteTitle }}</span>
        <span class="vote-rule">{{ ruleText }}</span>
      </div>
      <span v-if="totalVotes > 0" class="vote-total">{{ totalVotes }}人参与</span>
    </div>

    <div class="vote-options">
      <div v-for="option in options" :key="optionKey(option)" class="vote-option-row">
        <button
          type="button"
          class="vote-option"
          :class="{ 'is-selected': selectedIds.includes(optionKey(option)) }"
          :aria-pressed="selectedIds.includes(optionKey(option))"
          :disabled="submitted || ended || submitting"
          @click="toggleOption(option)"
        >
          <span class="vote-option-mark" :style="{ borderColor: optionColor(option) }">
            <i v-if="selectedIds.includes(optionKey(option))" class="fas fa-check"></i>
          </span>
          <span class="vote-option-name">{{ optionTitle(option) }}</span>
          <span v-if="(submitted || ended) && optionCount(option) !== null" class="vote-option-count">{{ optionCount(option) }}票</span>
        </button>
        <button v-if="(submitted || ended) && detailId && optionKey(option)" type="button" class="vote-option-details" :aria-label="`查看选项 ${optionTitle(option)} 的详情`" @click="viewOption(option)">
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
      <label v-else-if="canVoteAnonymously" class="vote-hint vote-anonymous"><input v-model="anonymous" type="checkbox" /> 匿名投票</label>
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
import { computed, ref, watch } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useAuthStore } from '../../stores/auth';
import { showToast } from '../../utils/toast';
import { getErrorMessage } from '../../utils/errors';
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
const ruleText = computed(() => maxSelect.value > 1 ? `最多选择 ${maxSelect.value} 项` : '单选');
const canSubmit = computed(() => selectedIds.value.length >= minSelect.value && selectedIds.value.length <= maxSelect.value);

function optionKey(option: any): string {
  if (typeof option === 'string' || typeof option === 'number') return String(option);
  return String(option?.id ?? option?.option_id ?? option?.optionId ?? option?.value ?? '');
}

function optionTitle(option: any): string {
  return String(option?.title ?? option?.name ?? option?.text ?? option?.label ?? '未命名选项');
}

function optionColor(option: any): string {
  return String(option?.color || '#00b578');
}

function optionCount(option: any): number | null {
  const value = option?.total_select_num ?? option?.totalSelectNum ?? option?.vote_num ?? option?.voteNum ?? option?.count ?? option?.num ?? option?.total_num;
  if (value === undefined || value === null || value === '') return null;
  const count = Number(value);
  return Number.isFinite(count) ? count : null;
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
    selectedIds.value = selectedIds.value.filter((value) => value !== id);
    return;
  }
  if (maxSelect.value === 1) {
    selectedIds.value = [id];
    return;
  }
  if (selectedIds.value.length >= maxSelect.value) {
    showToast(`最多选择 ${maxSelect.value} 项`, 'warning');
    return;
  }
  selectedIds.value = [...selectedIds.value, id];
}

async function submitVote() {
  if (!canSubmit.value || submitted.value || submitting.value || votingEnded()) return;
  if (!authStore.isLoggedIn) {
    authStore.openLoginModal();
    return;
  }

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
  margin: 14px 0 6px;
  padding: 16px 18px 14px;
  width: fit-content;
  max-width: 100%;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
}

.vote-heading,
.vote-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.vote-heading { margin-bottom: 12px; }
.vote-title { color: var(--text-primary); font-size: 15px; font-weight: 700; }
.vote-title i { margin-right: 6px; color: #00b578; }
.vote-rule, .vote-total, .vote-hint { color: var(--text-secondary); font-size: 12px; }
.vote-rule { margin-left: 10px; }
.vote-options {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.vote-option-row { display: flex; gap: 4px; width: min(480px, 100%); }
.vote-option-details { flex: 0 0 40px; border-radius: 8px; color: var(--text-secondary); }
.vote-option-details:hover, .vote-option-details:focus-visible { background: var(--surface-hover); color: var(--brand-primary); }
.vote-anonymous { display: inline-flex; align-items: center; gap: 6px; }
.vote-anonymous input { accent-color: var(--brand-primary); }
@media (max-width: 600px) {
  .vote-card { width: 100%; padding: 12px; }
  .vote-option-details { flex-basis: 44px; min-height: 44px; }
}

.vote-option {
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  min-height: 42px;
  padding: 8px 11px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--background);
  color: var(--text-primary);
  cursor: pointer;
  text-align: left;
  transition: border-color .15s ease, background .15s ease;
}

.vote-option:hover:not(:disabled), .vote-option.is-selected { border-color: var(--brand-primary); background: var(--surface-hover); }
.vote-option:disabled { cursor: default; }
.vote-option-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 18px;
  width: 18px;
  height: 18px;
  margin-right: 9px;
  border: 2px solid #b9c3ca;
  border-radius: 50%;
  color: #fff;
  font-size: 10px;
}

.is-selected .vote-option-mark { border-color: #00b578 !important; background: #00b578; }
.vote-option-name { flex: 1; overflow-wrap: anywhere; font-size: 14px; }
.vote-option-count { margin-left: 10px; color: var(--text-secondary); font-size: 12px; }
.vote-footer { margin-top: 13px; }

.vote-submit {
  min-width: 68px;
  padding: 6px 16px;
  border: 0;
  border-radius: 16px;
  background: #00b578;
  color: #fff;
  cursor: pointer;
  font-size: 13px;
}

.vote-submit:disabled { background: #c7d8d1; cursor: not-allowed; }
.vote-submitted { color: #00a86f; font-size: 13px; }
.vote-submitted i { margin-right: 5px; }
</style>
