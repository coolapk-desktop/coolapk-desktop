<template>
  <component v-if="card" :is="preview ? 'div' : RouterLink" class="private-feed-card" v-bind="preview ? {} : { to: privateCardRoute(card) }" @click.stop>
    <AppImage v-if="card.pic" :src="card.pic" alt="" class="private-feed-cover" fit="cover" />
    <span class="private-feed-content">
      <strong>{{ card.title || card.extra_text || '酷安动态' }}</strong>
      <span v-if="card.sub_title">{{ card.sub_title }}</span>
    </span>
  </component>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import AppImage from '../common/AppImage.vue';
import { parsePrivateFeedCard, privateCardRoute } from '../../utils/privateFeedCard';
const props = defineProps<{ raw: unknown; preview?: boolean }>();
const card = computed(() => parsePrivateFeedCard(props.raw));
</script>

<style scoped>
.private-feed-card { display: flex; align-items: center; gap: 10px; min-width: 0; width: min(320px, 100%); padding: 10px; border: 1px solid var(--border); border-radius: 10px; color: var(--text-primary); background: var(--surface); text-decoration: none; }
.private-feed-card:hover { background: var(--surface-hover); }
.private-feed-cover { width: 48px; height: 48px; flex: 0 0 48px; border-radius: 6px; overflow: hidden; }
.private-feed-content { min-width: 0; display: grid; gap: 3px; overflow-wrap: anywhere; }
.private-feed-content span { color: var(--text-secondary); font-size: 13px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
</style>
