<template>
  <div class="manual-order-wrap">
    <p class="manual-order-hint">
      <i class="fas fa-grip-lines" aria-hidden="true"></i>
      <span>拖动右侧手柄或点击上下箭头调整顺序</span>
    </p>
    <ol class="manual-order-list">
      <li
        v-for="(item, index) in items"
        :key="item.id"
        :data-order-index="index"
        :class="{ 'is-dragging': dragging === index, 'is-drop-target': target === index && dragging !== index }"
      >
        <span class="manual-order-rank" aria-hidden="true">{{ index + 1 }}</span>
        <img v-if="item.icon" :src="item.icon" alt="" class="manual-order-icon" />
        <div class="manual-order-copy">
          <span class="manual-order-title">{{ item.title }}</span>
          <small v-if="item.subtitle" class="manual-order-subtitle">{{ item.subtitle }}</small>
        </div>
        <div class="manual-order-actions">
          <button type="button" :aria-label="`上移${item.title}`" title="上移" :disabled="disabled || index === 0" @click="move(index, index - 1)">
            <i class="fas fa-chevron-up" aria-hidden="true"></i>
          </button>
          <button type="button" :aria-label="`下移${item.title}`" title="下移" :disabled="disabled || index === items.length - 1" @click="move(index, index + 1)">
            <i class="fas fa-chevron-down" aria-hidden="true"></i>
          </button>
          <button
            type="button"
            class="manual-order-grip"
            :aria-label="`拖动${item.title}`"
            title="拖动排序"
            :disabled="disabled"
            @pointerdown="start($event, index)"
            @pointermove="track"
            @pointerup="finish"
            @pointercancel="cancel"
            @lostpointercapture="cancel"
          >
            <i class="fas fa-grip-lines" aria-hidden="true"></i>
          </button>
        </div>
      </li>
    </ol>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';

export interface ManualOrderItem {
  id: string;
  title: string;
  subtitle?: string;
  icon?: string;
}

const props = defineProps<{ items: ManualOrderItem[]; disabled?: boolean }>();
const emit = defineEmits<{ move: [from: number, to: number] }>();
const target = ref(-1);
const dragging = ref(-1);
let drag: { from: number; pointer: number; list: HTMLElement } | null = null;

function move(from: number, to: number) {
  if (!props.disabled && from !== to && to >= 0 && to < props.items.length) emit('move', from, to);
}
function start(event: PointerEvent, from: number) {
  if (props.disabled || drag || event.button !== 0 || !event.isPrimary) return;
  const grip = event.currentTarget as HTMLElement;
  const list = grip.closest<HTMLElement>('.manual-order-list');
  if (!list) return;
  grip.setPointerCapture(event.pointerId);
  drag = { from, pointer: event.pointerId, list };
  dragging.value = from;
}
function track(event: PointerEvent) {
  if (!drag || drag.pointer !== event.pointerId) return;
  const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-order-index]');
  target.value = row && drag.list.contains(row) ? Number(row.dataset.orderIndex) : -1;
}
function finish(event: PointerEvent) {
  if (!drag || drag.pointer !== event.pointerId) return;
  move(drag.from, target.value);
  cancel();
}
function cancel() {
  drag = null;
  dragging.value = -1;
  target.value = -1;
}
</script>

<style scoped>
.manual-order-wrap {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.manual-order-hint {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--text-tertiary);
  font-size: 12px;
}

.manual-order-hint i {
  font-size: 11px;
}

.manual-order-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.manual-order-list li {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 48px;
  padding: 6px 8px 6px 10px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-control);
  background: var(--background);
  transition: background-color var(--duration-fast) var(--ease-default), border-color var(--duration-fast) var(--ease-default), opacity var(--duration-fast) var(--ease-default);
}

.manual-order-list li.is-dragging {
  opacity: 0.6;
  border-color: var(--brand-primary);
}

.manual-order-list li.is-drop-target {
  background: var(--brand-soft);
  border-color: var(--brand-primary);
}

.manual-order-rank {
  flex-shrink: 0;
  width: 22px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-pill);
  background: var(--surface-hover);
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.manual-order-icon {
  flex-shrink: 0;
  width: 30px;
  height: 30px;
  border-radius: 7px;
  object-fit: cover;
  background: var(--surface);
  border: 1px solid var(--border-light);
}

.manual-order-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.manual-order-title {
  color: var(--text-primary);
  font-size: 14px;
  font-weight: 500;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.manual-order-subtitle {
  color: var(--text-tertiary);
  font-size: 12px;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.manual-order-actions {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 2px;
}

.manual-order-actions button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: var(--radius-control);
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}

.manual-order-actions button:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.manual-order-actions button:hover:not(:disabled) {
  background: var(--surface-hover);
  color: var(--brand-primary);
}

.manual-order-actions button:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: -2px;
}

.manual-order-grip {
  touch-action: none;
  cursor: grab;
  color: var(--text-tertiary);
}

.manual-order-grip:active {
  cursor: grabbing;
}

@media (hover: none) {
  .manual-order-actions button {
    width: 40px;
    height: 40px;
  }
}
</style>
