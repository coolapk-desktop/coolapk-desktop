<template>
  <section v-if="links.length" class="feed-related-links" aria-label="相关阅读" @click.stop>
    <h3>相关阅读</h3>
    <ul>
      <li v-for="link in links" :key="link.to"><RouterLink :to="link.to">{{ link.title }}</RouterLink></li>
    </ul>
  </section>
</template>

<script setup lang="ts">
defineProps<{ links: { to: string; title: string }[] }>();
</script>

<style scoped>
.feed-related-links { margin: 12px 16px; padding: 12px 14px; border-radius: var(--radius-card); background: var(--background); }
.feed-related-links h3 { margin: 0 0 4px; color: var(--text-primary); font-size: var(--font-size-body); }
.feed-related-links ul { margin: 0; padding: 0; list-style: none; }
.feed-related-links a { display: block; padding: 6px 0; color: var(--brand-primary); text-decoration: none; overflow-wrap: anywhere; }
.feed-related-links a:hover, .feed-related-links a:focus-visible { text-decoration: underline; }
@media (pointer: coarse) { .feed-related-links a { min-height: 32px; } }
</style>
