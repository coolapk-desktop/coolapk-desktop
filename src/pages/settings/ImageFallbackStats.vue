<template>
  <section class="cdn-stats" aria-label="CDN 实时统计">
    <header>
      <h4>CDN 实时统计</h4>
      <span class="status" :class="{ live: enabled && !failed }">{{ status }}</span>
    </header>
    <p v-if="failed" role="status">暂时无法读取统计，正在重试。</p>
    <dl v-else-if="stats">
      <div><dt>主节点成功</dt><dd>{{ stats.primarySuccess }}</dd></div>
      <div><dt>触发备用</dt><dd>{{ stats.backupStarted }}</dd></div>
      <div class="wins"><dt>备用接管</dt><dd>{{ stats.backupWon }}</dd></div>
      <div><dt>备用请求中</dt><dd>{{ stats.backupActive }}</dd></div>
      <div><dt>备用失败</dt><dd>{{ stats.backupFailed }}</dd></div>
      <div><dt>备用取消</dt><dd>{{ stats.backupCancelled }}</dd></div>
      <div>
        <dt>接管平均耗时</dt>
        <dd>{{ stats.backupWon ? Math.round(stats.winningTotalMs / stats.backupWon) + ' ms' : '—' }}</dd>
      </div>
      <div><dt>最近接管</dt><dd>{{ lastWin }}</dd></div>
    </dl>
    <p v-else>正在读取统计…</p>
    <p>仅统计本次启动后启用备用节点时的公开配图请求，不含本地缓存。接管耗时从发起备用请求算起，不含前面的 1.5 秒等待。主请求先完成时取消备用请求，不计为失败。</p>
  </section>
</template>

<script setup lang="ts">
import { computed, onActivated, onDeactivated, onMounted, onUnmounted, ref } from 'vue';
import { invoke } from '@tauri-apps/api/core';

interface Snapshot {
  primarySuccess: number;
  backupStarted: number;
  backupActive: number;
  backupWon: number;
  backupFailed: number;
  backupCancelled: number;
  winningTotalMs: number;
  lastWinAtMs: number | null;
}

const props = defineProps<{ enabled: boolean }>();
const stats = ref<Snapshot>();
const failed = ref(false);
const status = computed(() => {
  if (!props.enabled) return '备用未启用';
  if (failed.value || !stats.value) return '等待数据';
  return stats.value.backupActive ? '正在尝试备用节点' : '备用待命';
});
const lastWin = computed(() => {
  const time = stats.value?.lastWinAtMs;
  if (!time) return '—';
  return new Date(time).toLocaleString('zh-CN', {
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  });
});

let active = false;
let pending = false;
let timer: number | undefined;
async function refresh() {
  if (!active || document.hidden || pending) return;
  pending = true;
  try {
    stats.value = await invoke<Snapshot>('get_image_fallback_stats');
    failed.value = false;
  } catch {
    failed.value = true;
  } finally {
    pending = false;
  }
}

function syncTimer() {
  window.clearInterval(timer);
  if (!active || document.hidden) return;
  void refresh();
  timer = window.setInterval(refresh, 1000);
}

function start() {
  if (active) return;
  active = true;
  document.addEventListener('visibilitychange', syncTimer);
  syncTimer();
}

function stop() {
  active = false;
  document.removeEventListener('visibilitychange', syncTimer);
  window.clearInterval(timer);
}

onMounted(start);
onActivated(start);
onDeactivated(stop);
onUnmounted(stop);
</script>

<style scoped>
.cdn-stats {
  padding: var(--space-4);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-card);
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
}
header { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); flex-wrap: wrap; }
h4 { margin: 0; font-size: var(--font-size-sub); color: var(--text-primary); }
.status { display: inline-flex; align-items: center; gap: 6px; }
.status::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
.live, .wins dd { color: var(--brand-primary); }
dl { margin: var(--space-4) 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--space-4) var(--space-2); }
dd { margin: 4px 0 0; color: var(--text-primary); font-weight: var(--font-weight-semibold); font-size: var(--font-size-title-sm); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
dl div:last-child dd { font-size: var(--font-size-caption); line-height: 1.6; }
p { line-height: 1.6; margin: var(--space-2) 0 0; }
@container network-settings (max-width: 610px) {
  dl { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
