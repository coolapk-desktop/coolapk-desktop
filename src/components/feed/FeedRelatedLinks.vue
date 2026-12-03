<template>
  <section v-if="links.length" class="feed-related-links" aria-label="相关阅读" @click.stop>
    <header class="related-links-header">
      <h3 class="related-links-title">相关阅读</h3>
    </header>
    <ul class="related-links-list">
      <li v-for="link in links" :key="link.to" class="related-link-row">
        <RouterLink class="related-link-item" :to="link.to">
          <div class="related-link-body">
            <p class="related-link-text">
              <span v-if="link.isQuestion" class="related-link-badge">问答</span>{{ link.title }}
            </p>
            <div v-if="link.author || link.stats" class="related-link-meta">
              <span v-if="link.author" class="related-link-author">{{ link.author }}</span>
              <span v-if="link.author && link.stats" class="related-link-dot" aria-hidden="true">·</span>
              <span v-if="link.stats" class="related-link-stats">{{ link.stats }}</span>
            </div>
          </div>
          <AppImage
            v-if="link.thumbnail"
            :src="link.thumbnail"
            :alt="link.title"
            fit="cover"
            hide-spinner
            image-class="related-link-thumb"
          />
          <i v-else class="fas fa-chevron-right related-link-arrow" aria-hidden="true"></i>
        </RouterLink>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import AppImage from '../common/AppImage.vue';
import type { FeedRelatedLink } from '../../utils/relatedLinks';

defineProps<{ links: FeedRelatedLink[] }>();
</script>

<style scoped>
.feed-related-links {
  margin: 12px 0 0;
  padding: 12px 0 2px;
  border-top: 1px solid var(--border-light);
}

.related-links-header {
  display: flex;
  align-items: center;
  margin-bottom: 4px;
}

.related-links-title {
  margin: 0;
  color: var(--text-tertiary);
  font-size: 12.5px;
  font-weight: var(--font-weight-semibold, 600);
  letter-spacing: 0.02em;
  line-height: 1.4;
}

.related-links-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
}

.related-link-row + .related-link-row {
  border-top: 1px solid var(--border-light);
}

.related-link-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 0 -8px;
  padding: 9px 8px;
  border-radius: var(--radius-control, 8px);
  color: var(--text-primary);
  text-decoration: none;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}

.related-link-item:hover,
.related-link-item:focus-visible {
  background-color: var(--surface-hover);
}

.related-link-item:hover .related-link-text,
.related-link-item:focus-visible .related-link-text {
  color: var(--brand-primary);
}

.related-link-item:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: -2px;
}

.related-link-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.related-link-text {
  margin: 0;
  color: var(--text-primary);
  font-size: 14px;
  font-weight: var(--font-weight-medium, 500);
  line-height: 1.45;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  transition: color var(--duration-fast) var(--ease-default);
}

.related-link-badge {
  display: inline-block;
  vertical-align: 1px;
  margin-right: 6px;
  padding: 1px 5px;
  border-radius: 4px;
  background-color: var(--brand-soft);
  color: var(--brand-primary);
  font-size: 11px;
  font-weight: var(--font-weight-semibold, 600);
  line-height: 1.35;
}

.related-link-meta {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  color: var(--text-tertiary);
  font-size: 12px;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
}

.related-link-author {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.related-link-dot {
  flex-shrink: 0;
  opacity: 0.65;
}

.related-link-stats {
  flex-shrink: 0;
  white-space: nowrap;
}

:deep(.app-image-container.related-link-thumb) {
  flex: 0 0 60px;
  width: 60px;
  height: 44px;
  border-radius: var(--radius-sm, 6px);
  overflow: hidden;
  background-color: var(--background-secondary);
}

:deep(.app-image-container.related-link-thumb .image-error) {
  font-size: 13px;
}

.related-link-arrow {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--text-tertiary);
  opacity: 0.7;
  transition: transform var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default), opacity var(--duration-fast) var(--ease-default);
}

.related-link-item:hover .related-link-arrow,
.related-link-item:focus-visible .related-link-arrow {
  color: var(--brand-primary);
  opacity: 1;
  transform: translateX(2px);
}

@media (pointer: coarse) {
  .related-link-item {
    min-height: 44px;
    padding: 10px 8px;
  }
}
</style>
