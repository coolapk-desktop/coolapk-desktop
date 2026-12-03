<template>
  <section v-if="links.length" class="feed-related-links" aria-label="相关阅读" @click.stop>
    <h3 class="related-links-title">
      <i class="fas fa-book-open" aria-hidden="true"></i>
      <span>相关阅读</span>
    </h3>
    <ul class="related-links-list">
      <li v-for="link in links" :key="link.to">
        <RouterLink class="related-link-item" :to="link.to">
          <span class="related-link-text">{{ link.title }}</span>
          <i class="fas fa-chevron-right related-link-arrow" aria-hidden="true"></i>
        </RouterLink>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
defineProps<{ links: { to: string; title: string }[] }>();
</script>

<style scoped>
.feed-related-links {
  margin: 12px 16px;
  padding: 12px 14px;
  border: 1px solid var(--border-light, var(--border));
  border-radius: var(--radius-card);
  background: var(--background-secondary);
}
.related-links-title {
  margin: 0 0 8px;
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
}
.related-links-title i {
  color: var(--brand-primary);
  font-size: 12px;
}
.related-links-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.related-link-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 8px;
  color: var(--text-primary);
  background: var(--surface);
  font-size: 13.5px;
  line-height: 1.45;
  text-decoration: none;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}
.related-link-item:hover,
.related-link-item:focus-visible {
  background: var(--surface-hover);
  color: var(--brand-primary);
}
.related-link-item:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: -2px;
}
.related-link-text {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.related-link-arrow {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--text-tertiary);
  transition: transform var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}
.related-link-item:hover .related-link-arrow {
  color: var(--brand-primary);
  transform: translateX(2px);
}
@media (pointer: coarse) {
  .related-link-item {
    min-height: 40px;
    padding: 9px 10px;
  }
}
</style>
