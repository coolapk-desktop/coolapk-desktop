<template>
  <div class="vote-composer">
    <input ref="titleInput" v-model="model.title" class="vote-editor-title" type="text" maxlength="50" placeholder="投票标题" aria-label="投票标题" />
    <div class="vote-format" role="group" aria-label="投票类型">
      <button type="button" :aria-pressed="model.type === 1" @click="selectType(1)">普通投票</button>
      <button type="button" :aria-pressed="model.type === 0" @click="selectType(0)">正反观点</button>
    </div>
    <div class="vote-editor-options">
      <div v-for="(_, index) in visibleOptions" :key="index" class="vote-editor-option">
        <input v-model="model.options[index]" type="text" :placeholder="optionLabel(index)" :aria-label="optionLabel(index)" :maxlength="model.type === 0 ? 10 : 20" />
        <button v-if="model.type === 1 && model.options.length > 2" type="button" :aria-label="`删除选项 ${index + 1}`" @click="removeOption(index)"><i class="fas fa-times" aria-hidden="true"></i></button>
      </div>
    </div>
    <button v-if="model.type === 1 && model.options.length < 10" type="button" class="vote-editor-add" @click="model.options.push('')"><i class="fas fa-plus" aria-hidden="true"></i> 添加选项</button>
    <p v-if="duplicates" class="vote-editor-error" role="status">投票选项不能重复</p>
    <div class="vote-editor-settings">
      <label v-if="model.type === 1">最多可选
        <select v-model.number="model.maxChoices">
          <option v-for="count in model.options.length" :key="count" :value="count">{{ count }} 项</option>
        </select>
      </label>
      <label>截止时间
        <select v-model.number="model.duration">
          <option :value="86400">发布后 1 天</option>
          <option :value="604800">发布后 1 周</option>
          <option :value="2592000">发布后 1 个月</option>
        </select>
      </label>
      <label class="vote-editor-author"><input v-model="model.showAuthor" type="checkbox" /> 显示发起人</label>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { PublishVote } from '../../types/publish';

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
  display: grid;
  gap: 12px;
  padding: 0 0 12px;
  border-bottom: 1px solid var(--border-light);
}
.vote-composer input:not([type="checkbox"]), .vote-composer select {
  min-width: 0;
  min-height: 40px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--surface);
  color: var(--text-primary);
  padding: 8px 10px;
}
.vote-composer input::placeholder { color: var(--text-secondary); }
.vote-composer :is(input, select, button):focus-visible { outline: 2px solid var(--brand-primary); outline-offset: 2px; }
.vote-composer .vote-editor-title { font-size: 18px; font-weight: 600; }
.vote-format, .vote-editor-settings { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 14px; }
.vote-format button, .vote-editor-add { min-height: 40px; padding: 0 10px; border-radius: var(--radius-control); }
.vote-format button[aria-pressed="true"] { background: var(--surface-hover); color: var(--brand-primary); font-weight: 600; }
.vote-editor-options { display: grid; gap: 8px; }
.vote-editor-option { display: flex; align-items: center; gap: 6px; }
.vote-editor-option input { flex: 1; }
.vote-editor-option button { width: 40px; height: 40px; border-radius: var(--radius-control); color: var(--text-secondary); }
.vote-editor-option button:hover, .vote-editor-add:hover { background: var(--surface-hover); }
.vote-editor-add { justify-self: start; color: var(--brand-primary); }
.vote-editor-error { color: var(--danger, #c13030); font-size: 13px; }
.vote-editor-settings label { display: inline-flex; align-items: center; gap: 8px; min-height: 40px; font-size: 13px; }
.vote-editor-author input { width: 16px; height: 16px; accent-color: var(--brand-primary); }
@media (max-width: 600px) {
  .vote-composer { margin: 0 16px; padding-top: 10px; }
  .vote-composer input:not([type="checkbox"]), .vote-composer select { min-height: 44px; font-size: 16px; }
  .vote-editor-option button, .vote-format button, .vote-editor-add { min-height: 44px; }
}
</style>
