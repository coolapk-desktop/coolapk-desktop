<template>
  <ol class="manual-order-list">
    <li v-for="(item, index) in items" :key="item.id" :data-order-index="index" :class="{ 'is-drop-target': target === index }">
      <span>{{ item.title }}</span>
      <button type="button" :aria-label="`上移${item.title}`" :disabled="disabled || index === 0" @click="move(index, index - 1)"><i class="fas fa-chevron-up" aria-hidden="true"></i></button>
      <button type="button" :aria-label="`下移${item.title}`" :disabled="disabled || index === items.length - 1" @click="move(index, index + 1)"><i class="fas fa-chevron-down" aria-hidden="true"></i></button>
      <button type="button" class="manual-order-grip" :aria-label="`拖动${item.title}`" :disabled="disabled" @pointerdown="start($event, index)" @pointermove="track" @pointerup="finish" @pointercancel="cancel" @lostpointercapture="cancel"><i class="fas fa-grip-lines" aria-hidden="true"></i></button>
    </li>
  </ol>
</template>

<script setup lang="ts">
import { ref } from 'vue';

const props = defineProps<{ items: { id: string; title: string }[]; disabled?: boolean }>();
const emit = defineEmits<{ move: [from: number, to: number] }>();
const target = ref(-1);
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
function cancel() { drag = null; target.value = -1; }
</script>

<style scoped>
.manual-order-list { list-style: none; margin: 0; padding: 0; }
.manual-order-list li { display: flex; align-items: center; gap: 4px; min-height: 48px; padding: 3px 0 3px 8px; border-bottom: 1px solid var(--border-light); }
.manual-order-list li.is-drop-target { background: var(--brand-soft); }
.manual-order-list li span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.manual-order-list button { min-width: 38px; min-height: 42px; border-radius: var(--radius-control); color: var(--text-secondary); }
.manual-order-list button:disabled { opacity: .35; }
.manual-order-list button:hover:not(:disabled) { background: var(--surface-hover); }
.manual-order-grip { touch-action: none; cursor: grab; }
@media (hover: none) { .manual-order-list button { min-width: 44px; min-height: 44px; } }
</style>
