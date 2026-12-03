<template>
  <article class="apk-comment-row">
    <header class="apk-comment-header">
      <RouterLink v-if="item.appRoute" class="apk-comment-app-link" :to="{ path: item.appRoute, query: { tab: 'comments' } }">
        <i class="fas fa-cube" aria-hidden="true"></i>
        <span>{{ item.appTitle }}</span>
        <i class="fas fa-chevron-right apk-comment-chevron" aria-hidden="true"></i>
      </RouterLink>
      <span v-else class="apk-comment-app-name">
        <i class="fas fa-cube" aria-hidden="true"></i>
        <span>{{ item.appTitle }}</span>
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
  border-radius: var(--radius-card);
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
  gap: 6px 10px;
}
.apk-comment-app-link,
.apk-comment-app-name {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13.5px;
  font-weight: 600;
  text-decoration: none;
}
.apk-comment-app-link {
  color: var(--brand-primary);
}
.apk-comment-app-link:hover {
  text-decoration: underline;
}
.apk-comment-app-name {
  color: var(--text-primary);
}
.apk-comment-chevron {
  font-size: 10px;
  opacity: 0.72;
}
.apk-comment-time {
  color: var(--text-tertiary);
  font-size: 12px;
  font-weight: 400;
}
.apk-comment-body {
  margin: 8px 0 0;
  color: var(--text-primary);
  font-size: 14px;
  line-height: 1.55;
  white-space: pre-wrap;
}
.apk-comment-body :deep(mark) {
  background: var(--brand-soft, rgba(15, 157, 88, 0.18));
  color: inherit;
  border-radius: 3px;
  padding: 0 2px;
}
</style>
