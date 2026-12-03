<template>
  <article class="apk-comment-row">
    <header>
      <RouterLink v-if="item.appRoute" :to="{ path: item.appRoute, query: { tab: 'comments' } }">{{ item.appTitle }}</RouterLink>
      <span v-else>{{ item.appTitle }}</span>
      <time v-if="item.time">{{ item.time }}</time>
    </header>
    <p v-if="highlightKeyword" v-html="highlightedMessage"></p>
    <p v-else>{{ item.message }}</p>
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
.apk-comment-row { padding: 14px; border-bottom: 1px solid var(--border-light); background: var(--surface); overflow-wrap: anywhere; }
.apk-comment-row header { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px; font-weight: 600; }
.apk-comment-row a { color: var(--brand-primary); }
.apk-comment-row time { color: var(--text-secondary); font-size: 12px; font-weight: 400; }
.apk-comment-row p { margin: 8px 0 0; white-space: pre-wrap; }
</style>
