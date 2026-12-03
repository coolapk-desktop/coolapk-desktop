<template>
  <article class="apk-comment-row">
    <header class="apk-comment-header">
      <RouterLink v-if="item.appRoute" class="apk-comment-app-link" :to="{ path: item.appRoute, query: { tab: 'comments' } }">
        <AppImage v-if="item.appLogo" :src="item.appLogo" class="apk-comment-app-logo" alt="" fit="cover" />
        <span v-else class="apk-comment-app-badge" aria-hidden="true"><i class="fas fa-cube"></i></span>
        <span class="apk-comment-app-title">{{ item.appTitle }}</span>
        <i class="fas fa-chevron-right apk-comment-chevron" aria-hidden="true"></i>
      </RouterLink>
      <span v-else class="apk-comment-app-name">
        <AppImage v-if="item.appLogo" :src="item.appLogo" class="apk-comment-app-logo" alt="" fit="cover" />
        <span v-else class="apk-comment-app-badge" aria-hidden="true"><i class="fas fa-cube"></i></span>
        <span class="apk-comment-app-title">{{ item.appTitle }}</span>
      </span>
      <time v-if="item.time" class="apk-comment-time">{{ item.time }}</time>
    </header>
    <p v-if="highlightKeyword" class="apk-comment-body" v-html="highlightedMessage"></p>
    <p v-else class="apk-comment-body">{{ item.message }}</p>
  </article>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { ApkCommentHistoryItem } from '../../utils/apkCommentHistory';
import { highlightRenderedHtml } from '../../utils/sanitizeHtml';
import AppImage from '../common/AppImage.vue';

const props = defineProps<{ item: ApkCommentHistoryItem; highlightKeyword?: string }>();
const highlightedMessage = computed(() => {
  const node = document.createElement('span');
  node.textContent = props.item.message;
  return highlightRenderedHtml(node.innerHTML, props.highlightKeyword ? [props.highlightKeyword] : []);
});
</script>

<style scoped>
.apk-comment-row {
  padding: 14px 16px;
  border: 1px solid var(--border-light, var(--border));
  border-radius: 12px;
  background: var(--surface);
  overflow-wrap: anywhere;
  transition: border-color var(--duration-fast) var(--ease-default);
}

.apk-comment-row:hover {
  border-color: var(--border);
}

.apk-comment-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
}

.apk-comment-app-link,
.apk-comment-app-name {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
  font-size: 13.5px;
  font-weight: 600;
  text-decoration: none;
}

.apk-comment-app-link {
  padding: 3px 9px 3px 4px;
  margin-left: -4px;
  border-radius: 8px;
  color: var(--brand-primary);
  transition: background-color var(--duration-fast) var(--ease-default);
}

.apk-comment-app-link:hover {
  background: var(--brand-soft);
}

.apk-comment-app-name {
  color: var(--text-primary);
}

.apk-comment-app-logo {
  flex: 0 0 22px;
  width: 22px;
  height: 22px;
  border-radius: 6px;
  overflow: hidden;
  border: 1px solid var(--border-light, var(--border));
}

.apk-comment-app-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 22px;
  width: 22px;
  height: 22px;
  border-radius: 6px;
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-size: 11px;
}

.apk-comment-app-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.apk-comment-chevron {
  font-size: 10px;
  opacity: 0.72;
  flex-shrink: 0;
}

.apk-comment-time {
  color: var(--text-tertiary);
  font-size: 12px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}

.apk-comment-body {
  margin: 10px 0 0;
  color: var(--text-primary);
  font-size: 14px;
  line-height: 1.6;
  white-space: pre-wrap;
}

.apk-comment-body :deep(mark) {
  background: var(--brand-soft, rgba(15, 157, 88, 0.18));
  color: inherit;
  border-radius: 3px;
  padding: 0 2px;
}
</style>
