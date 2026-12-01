<template>
  <div class="vote-composer">
    <div class="vote-title-row">
      <input
        ref="titleInput"
        v-model="model.title"
        class="vote-editor-title"
        type="text"
        maxlength="50"
        placeholder="填写投票标题..."
        aria-label="投票标题"
      />
      <span class="vote-title-count">{{ model.title.length }} / 50</span>
    </div>

    <div class="vote-type-bar">
      <div class="vote-format" role="group" aria-label="投票类型">
        <button type="button" :class="{ 'is-selected': model.type === 1 }" :aria-pressed="model.type === 1" @click="selectType(1)">普通投票</button>
        <button type="button" :class="{ 'is-selected': model.type === 0 }" :aria-pressed="model.type === 0" @click="selectType(0)">正反观点</button>
      </div>
      <span class="vote-type-hint">{{ model.type === 0 ? '正反观点各限 10 字' : `${model.options.length} / 10 个选项` }}</span>
    </div>

    <div class="vote-editor-options">
      <div v-for="(_, index) in visibleOptions" :key="index" class="vote-editor-option">
        <span
          class="vote-option-badge"
          :class="model.type === 0 ? (index === 0 ? 'is-pro' : 'is-con') : ''"
          aria-hidden="true"
        >{{ model.type === 0 ? (index === 0 ? '正' : '反') : index + 1 }}</span>
        <input
          v-model="model.options[index]"
          type="text"
          :placeholder="optionLabel(index)"
          :aria-label="optionLabel(index)"
          :maxlength="model.type === 0 ? 10 : 20"
        />
        <button
          v-if="model.type === 1 && model.options.length > 2"
          type="button"
          class="vote-option-remove"
          :aria-label="`删除选项 ${index + 1}`"
          title="删除选项"
          @click="removeOption(index)"
        >
          <i class="fas fa-times" aria-hidden="true"></i>
        </button>
      </div>
    </div>

    <button
      v-if="model.type === 1 && model.options.length < 10"
      type="button"
      class="vote-editor-add"
      @click="model.options.push('')"
    >
      <i class="fas fa-plus" aria-hidden="true"></i>
      <span>添加选项</span>
    </button>

    <p v-if="duplicates" class="vote-editor-error" role="status">
      <i class="fas fa-exclamation-circle" aria-hidden="true"></i>
      <span>投票选项不能重复</span>
    </p>

    <div class="vote-editor-settings">
      <label v-if="model.type === 1" class="vote-setting-item">
        <span class="vote-setting-label">最多可选</span>
        <span class="vote-select-wrap">
          <select v-model.number="model.maxChoices" class="vote-select" aria-label="最多可选">
            <option v-for="count in model.options.length" :key="count" :value="count">{{ count }} 项</option>
          </select>
          <i class="fas fa-chevron-down vote-select-arrow" aria-hidden="true"></i>
        </span>
      </label>

      <div class="vote-setting-item">
        <span class="vote-setting-label">截止时间</span>
        <div class="vote-duration-pills" role="group" aria-label="截止时间">
          <button
            v-for="item in durationOptions"
            :key="item.value"
            type="button"
            :class="{ 'is-selected': model.duration === item.value }"
            :aria-pressed="model.duration === item.value"
            @click="model.duration = item.value"
          >{{ item.label }}</button>
        </div>
      </div>

      <div class="vote-setting-item vote-editor-author">
        <span class="vote-setting-label">显示发起人</span>
        <AppSwitch v-model="model.showAuthor" aria-label="显示发起人" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { PublishVote } from '../../types/publish';
import AppSwitch from '../common/AppSwitch.vue';

const durationOptions = [
  { value: 86400, label: '1 天' },
  { value: 604800, label: '1 周' },
  { value: 2592000, label: '1 个月' },
] as const;

const model = defineModel<PublishVote>({ required: true });
const titleInput = ref<HTMLInputElement | null>(null);
const visibleOptions = computed(() => model.value.type === 0 ? model.value.options.slice(0, 2) : model.value.options);
const duplicates = computed(() => {
  const options = visibleOptions.value.map(option => option.trim()).filter(Boolean);
  return new Set(options).size !== options.length;
});

function selectType(type: PublishVote['type']) {
  model.value.type = type;
  if (type === 0) model.value.maxChoices = 1;
}

function removeOption(index: number) {
  model.value.options.splice(index, 1);
  model.value.maxChoices = Math.min(model.value.maxChoices, model.value.options.length);
}

function optionLabel(index: number) {
  return model.value.type === 0 ? (index === 0 ? '正方观点' : '反方观点') : `选项 ${index + 1}`;
}

defineExpose({ focusTitle: () => titleInput.value?.focus() });
</script>

<style scoped>
.vote-composer {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 2px 0 14px;
  margin-bottom: 6px;
  border-bottom: 1px solid var(--border-light);
}

.vote-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 4px 2px;
  border-bottom: 1.5px solid var(--border-light);
  transition: border-color var(--duration-normal) var(--ease-default);
}

.vote-title-row:focus-within {
  border-bottom-color: var(--brand-primary);
}

.vote-editor-title {
  flex: 1;
  min-width: 0;
  padding: 6px 0;
  border: 0;
  background: transparent;
  color: var(--text-primary);
  caret-color: var(--brand-primary);
  font-size: 20px;
  font-weight: 600;
  line-height: 1.4;
}

.vote-editor-title:focus {
  outline: none;
}

.vote-editor-title::placeholder {
  color: var(--text-tertiary);
  font-weight: 400;
}

.vote-title-count {
  flex-shrink: 0;
  color: var(--text-tertiary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.vote-type-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
}

.vote-format {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-pill);
  background: var(--background);
}

.vote-format button {
  min-height: 30px;
  padding: 0 14px;
  border-radius: var(--radius-pill);
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 500;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default), box-shadow var(--duration-fast) var(--ease-default);
}

.vote-format button:hover {
  color: var(--text-primary);
}

.vote-format button.is-selected {
  background: var(--surface);
  color: var(--brand-primary);
  font-weight: 600;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
}

.vote-type-hint {
  color: var(--text-tertiary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.vote-editor-options {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.vote-editor-option {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 40px;
  padding: 0 8px 0 10px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-card);
  background: var(--background);
  transition: border-color var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default);
}

.vote-editor-option:hover {
  border-color: var(--border);
}

.vote-editor-option:focus-within {
  border-color: var(--brand-primary);
  background: var(--surface);
}

.vote-option-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 22px;
  width: 22px;
  height: 22px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-light);
  background: var(--surface);
  color: var(--text-tertiary);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.vote-option-badge.is-pro {
  border-color: transparent;
  background: var(--brand-soft);
  color: var(--brand-primary);
}

.vote-option-badge.is-con {
  border-color: transparent;
  background: rgba(47, 128, 237, 0.12);
  color: var(--info);
}

.vote-editor-option input {
  flex: 1;
  min-width: 0;
  height: 38px;
  border: 0;
  background: transparent;
  color: var(--text-primary);
  caret-color: var(--brand-primary);
  font-size: 14px;
}

.vote-editor-option input:focus {
  outline: none;
}

.vote-editor-option input::placeholder {
  color: var(--text-tertiary);
}

.vote-option-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 28px;
  width: 28px;
  height: 28px;
  border-radius: var(--radius-sm);
  color: var(--text-tertiary);
  font-size: 12px;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}

.vote-option-remove:hover {
  background: rgba(240, 68, 68, 0.1);
  color: var(--danger);
}

.vote-editor-add {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  min-height: 38px;
  padding: 0 12px;
  border: 1px dashed var(--border);
  border-radius: var(--radius-card);
  background: transparent;
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 500;
  transition: border-color var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}

.vote-editor-add:hover {
  border-color: var(--brand-primary);
  background: var(--brand-soft);
  color: var(--brand-primary);
}

.vote-editor-error {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  border: 1px solid rgba(240, 68, 68, 0.25);
  border-radius: var(--radius-control);
  background: rgba(240, 68, 68, 0.08);
  color: var(--danger);
  font-size: 12.5px;
}

.vote-editor-settings {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px 18px;
  padding: 10px 12px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-card);
  background: var(--background);
}

.vote-setting-item {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
}

.vote-setting-label {
  color: var(--text-secondary);
  font-size: 13px;
  white-space: nowrap;
}

.vote-select-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.vote-select {
  appearance: none;
  -webkit-appearance: none;
  min-width: 72px;
  height: 30px;
  padding: 0 26px 0 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--surface);
  color: var(--text-primary);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: border-color var(--duration-fast) var(--ease-default);
}

.vote-select:hover,
.vote-select:focus {
  border-color: var(--brand-primary);
}

.vote-select option {
  background: var(--surface);
  color: var(--text-primary);
}

.vote-select-arrow {
  position: absolute;
  right: 9px;
  color: var(--text-tertiary);
  font-size: 10px;
  pointer-events: none;
}

.vote-duration-pills {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-control);
  background: var(--surface-hover);
}

.vote-duration-pills button {
  min-height: 26px;
  padding: 0 10px;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  font-size: 12.5px;
  font-weight: 500;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default), box-shadow var(--duration-fast) var(--ease-default);
}

.vote-duration-pills button:hover {
  color: var(--text-primary);
}

.vote-duration-pills button.is-selected {
  background: var(--surface);
  color: var(--brand-primary);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
}

.vote-editor-author {
  margin-left: auto;
}

.vote-composer :is(button, select):focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: 2px;
}

@media (max-width: 600px) {
  .vote-composer {
    margin: 0 16px 6px;
    padding-top: 8px;
  }

  .vote-editor-title {
    font-size: 18px;
  }

  .vote-editor-option {
    min-height: 44px;
  }

  .vote-editor-option input {
    height: 42px;
    font-size: 15px;
  }

  .vote-option-remove {
    width: 36px;
    height: 36px;
    flex-basis: 36px;
  }

  .vote-editor-add {
    min-height: 42px;
  }

  .vote-format button {
    min-height: 34px;
  }

  .vote-select {
    height: 36px;
    font-size: 14px;
  }

  .vote-duration-pills button {
    min-height: 32px;
    padding: 0 10px;
    font-size: 13px;
  }

  .vote-editor-settings {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }

  .vote-setting-item {
    justify-content: space-between;
    width: 100%;
  }

  .vote-editor-author {
    margin-left: 0;
  }
}
</style>
