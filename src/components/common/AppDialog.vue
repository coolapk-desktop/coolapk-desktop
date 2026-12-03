<template>
  <Teleport to="body">
    <Transition name="fade" appear>
      <div v-if="isOpen" class="dialog-backdrop" :style="{ zIndex: layer }" @click="handleBackdropClick"></div>
    </Transition>
    <Transition
      appear
      :name="useFluidOverlayMorph ? '' : 'scale-dialog'"
      :css="!useFluidOverlayMorph"
      :on-enter="useFluidOverlayMorph ? onDialogEnter : undefined"
      :on-leave="useFluidOverlayMorph ? onDialogLeave : undefined"
      :on-enter-cancelled="cancelOverlayMorph"
      :on-leave-cancelled="cancelOverlayMorph"
    >
      <!-- keepContent 时用 v-show 隐藏而非卸载，保留插槽内的 DOM 与组件实例；其他弹窗仍是 v-if 销毁。 -->
      <div v-if="isOpen || keepContent" v-show="!keepContent || isOpen" class="dialog-wrapper" :style="{ zIndex: layer + 1 }">
        <div class="dialog-container" role="dialog" aria-modal="true" :aria-label="title || undefined" :class="dialogClass" :style="{ width: `${width}px` }">
          <div v-if="title" class="dialog-header">
            <slot name="header">
            <h3 class="dialog-title">{{ title }}</h3>
            <button class="dialog-close" aria-label="关闭" @click="close">
              <i class="fas fa-times"></i>
            </button>
            </slot>
          </div>
          <div class="dialog-body custom-scrollbar">
            <slot></slot>
          </div>
          <div v-if="$slots.footer" class="dialog-footer">
            <slot name="footer"></slot>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script lang="ts">
// 所有实例共享打开顺序，避免 Teleport 的挂载顺序将确认窗口压在来源窗口下方。
const openDialogs = new Map<symbol, number>();
let nextDialogLayer = 2000;
</script>

<script setup lang="ts">
import { computed, onActivated, onDeactivated, onUnmounted, ref, watch } from 'vue';
import { useAndroidBackButton } from '../../utils/androidBackButton';
import { useSettingsStore } from '../../stores/settings';
import { cancelOverlayMorph, runOverlayEnterMorph, runOverlayLeaveMorph } from '../../utils/overlayTransform';

const props = withDefaults(
  defineProps<{
    isOpen: boolean;
    title?: string;
    dialogClass?: string;
    width?: number;
    closeOnBackdrop?: boolean;
    /** 关闭时保留插槽内容（仅隐藏），默认为 false 以维持原有的销毁行为。 */
    keepContent?: boolean;
    /** 关联触发按钮锚点键（如 publish），存在时从源触发控件原位容器展开/收起。 */
    triggerKey?: string;
  }>(),
  {
    title: '',
    width: 600,
    closeOnBackdrop: true,
    keepContent: false,
    triggerKey: '',
  }
);

const settingsStore = useSettingsStore();
const useFluidOverlayMorph = computed(
  () => Boolean(props.triggerKey) && !settingsStore.settings.reduceMotion && settingsStore.settings.pageTransitionStyle !== 'native',
);

function onDialogEnter(el: Element, done: () => void) {
  if (!(el instanceof HTMLElement)) { done(); return; }
  runOverlayEnterMorph(el, '.dialog-container', props.triggerKey, done);
}

function onDialogLeave(el: Element, done: () => void) {
  if (!(el instanceof HTMLElement)) { done(); return; }
  runOverlayLeaveMorph(el, '.dialog-container', props.triggerKey, done);
}

const emit = defineEmits<{
  (e: 'close'): void;
}>();

function close() {
  emit('close');
}

function handleBackdropClick() {
  if (props.closeOnBackdrop) {
    close();
  }
}

function handleKeydown(e: KeyboardEvent) {
  // 只处理最上层弹窗，取消确认时保留下方的用户操作窗口。
  const stack = Array.from(openDialogs.keys());
  if (props.isOpen && e.key === 'Escape' && stack[stack.length - 1] === dialogId) {
    e.stopImmediatePropagation();
    close();
  }
}

useAndroidBackButton(() => props.isOpen, close);

const dialogId = Symbol('dialog');
const layer = ref(2000);

function bindGlobalListeners() {
  if (!openDialogs.has(dialogId)) {
    layer.value = nextDialogLayer;
    nextDialogLayer += 2;
    openDialogs.set(dialogId, layer.value);
  }
  window.addEventListener('keydown', handleKeydown);
}

function unbindGlobalListeners() {
  openDialogs.delete(dialogId);
  if (!openDialogs.size) nextDialogLayer = 2000;
  window.removeEventListener('keydown', handleKeydown);
}

let active = true;
watch(() => props.isOpen, open => {
  if (active && open) bindGlobalListeners();
  else unbindGlobalListeners();
}, { immediate: true });
onActivated(() => { active = true; if (props.isOpen) bindGlobalListeners(); });
onDeactivated(() => { active = false; unbindGlobalListeners(); });
onUnmounted(unbindGlobalListeners);
</script>

<style scoped>
.dialog-backdrop {
  position: fixed;
  inset: 0;
  background-color: rgba(0, 0, 0, 0.45);
  z-index: 2000;
  backdrop-filter: blur(4px);
}

@media (max-width: 720px) {
  .dialog-backdrop {
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
}

.dialog-wrapper {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 2001;
  pointer-events: none;
}

.dialog-container {
  pointer-events: auto;
  background-color: var(--surface);
  border-radius: var(--radius-dialog);
  box-shadow: var(--shadow-dialog);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  max-width: calc(100vw - 32px);
  /* 软键盘弹出时 85vh 仍然按布局视口算，这里再按可视高度夹一次。 */
  max-height: min(85vh, calc(var(--app-viewport-height, 100vh) - 32px));
  overflow: hidden;
}

.dialog-header {
  height: 56px;
  padding: 0 var(--space-5);
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--border-light);
}

.dialog-title {
  font-size: var(--font-size-title-sm);
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
}

.dialog-close {
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-control);
  color: var(--text-secondary);
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}

.dialog-close:hover {
  background-color: var(--surface-hover);
  color: var(--text-primary);
}

/* 触摸端关闭按钮是唯一的可见出口，抬到 44x44 命中区。 */
@media (pointer: coarse) {
  .dialog-close {
    width: 44px;
    height: 44px;
    margin-right: -6px;
  }
}

.dialog-body {
  padding: var(--space-5);
  overflow-y: auto;
  flex: 1;
}

.dialog-footer {
  padding: var(--space-4) var(--space-5);
  border-top: 1px solid var(--border-light);
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-3);
  background-color: var(--background-secondary);
}
</style>
