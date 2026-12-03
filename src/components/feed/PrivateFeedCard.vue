<template>
  <RouterLink v-if="card" class="private-feed-card" :to="card.url" @click.stop>
    <AppImage v-if="card.pic" :src="card.pic" alt="" class="private-feed-cover" fit="cover" />
    <span class="private-feed-content">
      <strong class="private-feed-title">{{ card.title || card.extra_text || '酷安动态' }}</strong>
      <span v-if="card.sub_title" class="private-feed-summary">{{ card.sub_title }}</span>
      <span class="private-feed-meta">
        <span>动态分享</span>
        <i class="fas fa-chevron-right" aria-hidden="true"></i>
      </span>
    </span>
  </RouterLink>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import AppImage from '../common/AppImage.vue';
import { parsePrivateFeedCard } from '../../utils/privateFeedCard';
const props = defineProps<{ raw: unknown }>();
const card = computed(() => parsePrivateFeedCard(props.raw));
</script>

<style scoped>
.private-feed-card {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 0;
  width: 100%;
  max-width: 320px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 12px;
  color: var(--text-primary);
  background: var(--surface);
  text-decoration: none;
  box-sizing: border-box;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
  transition: background var(--duration-fast) var(--ease-default), border-color var(--duration-fast) var(--ease-default);
}
.private-feed-card:hover {
  background: var(--surface-hover);
  border-color: var(--brand-primary);
}
.private-feed-cover {
  width: 52px;
  height: 52px;
  flex: 0 0 52px;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid var(--border-light, var(--border));
}
.private-feed-content {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
  overflow-wrap: anywhere;
}
.private-feed-title {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.35;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.private-feed-summary {
  color: var(--text-secondary);
  font-size: 12.5px;
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.private-feed-meta {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-top: 2px;
  font-size: 11.5px;
  color: var(--text-tertiary);
}
.private-feed-meta i {
  font-size: 9px;
}
</style>
