<template>
  <svg
    class="sidebar-nav-icon"
    :class="{ 'is-active': active }"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    :stroke-width="active ? 2.1 : 1.95"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <template v-if="iconKey === 'home'">
      <path
        v-if="active"
        class="icon-duotone"
        d="M5.75 9.75L12 4.5l6.25 5.25v8.75a1.5 1.5 0 0 1-1.5 1.5h-9.5a1.5 1.5 0 0 1-1.5-1.5v-8.75Z"
      />
      <path d="M3.75 10.75L12 4l8.25 6.75" />
      <path d="M5.75 9.5v9a1.75 1.75 0 0 0 1.75 1.75h9a1.75 1.75 0 0 0 1.75-1.75v-9" />
      <path d="M9.75 20.25v-4.75a1.25 1.25 0 0 1 1.25-1.25h2a1.25 1.25 0 0 1 1.25 1.25v4.75" />
    </template>

    <template v-else-if="iconKey === 'digital'">
      <rect v-if="active" class="icon-duotone" x="6.5" y="3.25" width="11" height="17.5" rx="2.5" />
      <rect x="6.5" y="3.25" width="11" height="17.5" rx="2.5" />
      <path d="M10.75 6.25h2.5" />
      <path d="M10.25 17.5h3.5" />
    </template>

    <template v-else-if="iconKey === 'discover'">
      <circle v-if="active" class="icon-duotone" cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="8.5" />
      <polygon points="15.75 8.25 13.55 13.55 8.25 15.75 10.45 10.45" />
    </template>

    <template v-else-if="iconKey === 'topics'">
      <rect v-if="active" class="icon-duotone" x="4" y="4" width="16" height="16" rx="4.5" />
      <path d="M9.75 5.5L7.75 18.5" />
      <path d="M16.25 5.5l-2 13" />
      <path d="M5.25 9.5h13.5" />
      <path d="M4.75 14.5h13.5" />
    </template>

    <template v-else-if="iconKey === 'pictures'">
      <rect v-if="active" class="icon-duotone" x="3.75" y="4.75" width="16.5" height="14.5" rx="2.75" />
      <rect x="3.75" y="4.75" width="16.5" height="14.5" rx="2.75" />
      <circle cx="9" cy="9.75" r="1.35" />
      <path d="M4.25 16.5l4.4-4.25a1.4 1.4 0 0 1 1.95 0l2.35 2.25 1.9-1.75a1.4 1.4 0 0 1 1.95 0l3.2 3.1" />
    </template>

    <template v-else-if="iconKey === 'more'">
      <g v-if="active" class="icon-duotone">
        <rect x="4.25" y="4.25" width="6.25" height="6.25" rx="1.6" />
        <rect x="13.5" y="4.25" width="6.25" height="6.25" rx="1.6" />
        <rect x="4.25" y="13.5" width="6.25" height="6.25" rx="1.6" />
        <rect x="13.5" y="13.5" width="6.25" height="6.25" rx="1.6" />
      </g>
      <rect x="4.25" y="4.25" width="6.25" height="6.25" rx="1.6" />
      <rect x="13.5" y="4.25" width="6.25" height="6.25" rx="1.6" />
      <rect x="4.25" y="13.5" width="6.25" height="6.25" rx="1.6" />
      <rect x="13.5" y="13.5" width="6.25" height="6.25" rx="1.6" />
    </template>

    <template v-else-if="iconKey === 'notifications'">
      <path
        v-if="active"
        class="icon-duotone"
        d="M6.25 10.25a5.75 5.75 0 0 1 11.5 0c0 3.75 1.35 5.25 2 6H4.25c.65-.75 2-2.25 2-6Z"
      />
      <path d="M6.25 10.25a5.75 5.75 0 0 1 11.5 0c0 3.75 1.35 5.25 2 6H4.25c.65-.75 2-2.25 2-6Z" />
      <path d="M9.75 19.25a2.4 2.4 0 0 0 4.5 0" />
    </template>

    <template v-else-if="iconKey === 'messages'">
      <rect v-if="active" class="icon-duotone" x="3.5" y="5.5" width="17" height="13" rx="2.5" />
      <rect x="3.5" y="5.5" width="17" height="13" rx="2.5" />
      <path d="M4.5 7l6.65 4.85a1.5 1.5 0 0 0 1.7 0L19.5 7" />
    </template>

    <template v-else-if="iconKey === 'history'">
      <circle v-if="active" class="icon-duotone" cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.75V12l3 2" />
    </template>

    <template v-else-if="iconKey === 'favorites'">
      <path
        v-if="active"
        class="icon-duotone"
        d="M12 4.1l2.38 4.82 5.32.78-3.85 3.75.91 5.3L12 16.25l-4.76 2.5.91-5.3L4.3 9.7l5.32-.78L12 4.1Z"
      />
      <path d="M12 4.1l2.38 4.82 5.32.78-3.85 3.75.91 5.3L12 16.25l-4.76 2.5.91-5.3L4.3 9.7l5.32-.78L12 4.1Z" />
    </template>

    <template v-else-if="iconKey === 'my'">
      <circle v-if="active" class="icon-duotone" cx="12" cy="8.25" r="3.5" />
      <path v-if="active" class="icon-duotone" d="M5 19.25a7 7 0 0 1 14 0H5Z" />
      <circle cx="12" cy="8.25" r="3.5" />
      <path d="M5 19.25a7 7 0 0 1 14 0" />
    </template>

    <template v-else-if="iconKey === 'settings'">
      <circle v-if="active" class="icon-duotone" cx="12" cy="12" r="3.1" />
      <path d="M12 3.75l1.35.2.58 1.98a6.2 6.2 0 0 1 1.67.96l1.95-.67.95 1.65-1.45 1.46c.14.54.22 1.1.22 1.67s-.08 1.13-.22 1.67l1.45 1.46-.95 1.65-1.95-.67a6.2 6.2 0 0 1-1.67.96l-.58 1.98-1.35.2-1.35-.2-.58-1.98a6.2 6.2 0 0 1-1.67-.96l-1.95.67-.95-1.65 1.45-1.46a6.4 6.4 0 0 1 0-3.34L5.5 7.87l.95-1.65 1.95.67a6.2 6.2 0 0 1 1.67-.96l.58-1.98L12 3.75Z" />
      <circle cx="12" cy="12" r="2.85" />
    </template>

    <template v-else-if="iconKey === 'search'">
      <circle cx="10.75" cy="10.75" r="7" />
      <path d="M16 16l4.5 4.5" />
    </template>

    <template v-else-if="iconKey === 'publish'">
      <path d="M12 20.25h7.5" />
      <path d="M16.25 4a2.25 2.25 0 0 1 3.18 3.18L8.45 18.16 4.25 19.5l1.34-4.2L16.25 4Z" />
    </template>

    <template v-else-if="iconKey === 'sun'">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2.25M12 18.75V21M4.75 4.75l1.6 1.6M17.65 17.65l1.6 1.6M3 12h2.25M18.75 12H21M4.75 19.25l1.6-1.6M17.65 6.35l1.6-1.6" />
    </template>

    <template v-else-if="iconKey === 'moon'">
      <path d="M20.25 14.5A8.25 8.25 0 0 1 9.5 3.75a8.25 8.25 0 1 0 10.75 10.75Z" />
    </template>

    <template v-else-if="iconKey === 'sidebar-collapse'">
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <path d="M9.25 4.5v15" />
      <path d="M15.25 9.75L13 12l2.25 2.25" />
    </template>

    <template v-else-if="iconKey === 'sidebar-expand'">
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <path d="M9.25 4.5v15" />
      <path d="M13.25 9.75L15.5 12l-2.25 2.25" />
    </template>

    <template v-else-if="iconKey === 'arrow-left'">
      <path d="M19.25 12H4.75" />
      <path d="M10.75 6L4.75 12l6 6" />
    </template>

    <template v-else-if="iconKey === 'arrow-right'">
      <path d="M4.75 12h14.5" />
      <path d="M13.25 6l6 6-6 6" />
    </template>

    <template v-else-if="iconKey === 'refresh'">
      <path d="M19.75 12a7.75 7.75 0 1 1-2.27-5.48L19.75 8.8" />
      <path d="M19.75 4.25V8.8H15.2" />
    </template>

    <template v-else-if="iconKey === 'arrow-up'">
      <path d="M12 19.25V4.75" />
      <path d="M6 10.75L12 4.75l6 6" />
    </template>

    <template v-else>
      <circle cx="12" cy="12" r="7.5" />
    </template>
  </svg>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{
  route?: string;
  name?: string;
  active?: boolean;
}>();

const routeMap = new Map<string, string>([
  ['/', 'home'],
  ['/digital', 'digital'],
  ['/discover', 'discover'],
  ['/topics', 'topics'],
  ['/topic', 'topics'],
  ['/pictures', 'pictures'],
  ['/more', 'more'],
  ['/notifications', 'notifications'],
  ['/messages', 'messages'],
  ['/history', 'history'],
  ['/favorites', 'favorites'],
  ['/my', 'my'],
  ['/me', 'my'],
  ['/settings', 'settings'],
]);

const iconKey = computed(() => {
  if (props.name) return props.name;
  const raw = (props.route || '/').split(/[?#]/, 1)[0] || '/';
  return routeMap.get(raw) || routeMap.get(`/${raw.split('/')[1] || ''}`) || 'home';
});
</script>

<style scoped>
.sidebar-nav-icon {
  display: block;
  flex-shrink: 0;
  width: var(--sidebar-nav-icon-size, 20px);
  height: var(--sidebar-nav-icon-size, 20px);
  color: inherit;
}

.icon-duotone {
  fill: currentColor;
  fill-opacity: 0.14;
  stroke: none;
}
</style>
