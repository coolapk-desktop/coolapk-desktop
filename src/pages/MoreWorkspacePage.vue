<template>
  <div class="more-page">
    <FeedTabs
      :active-key="activeSection"
      :tabs="moreTabs"
      manager-mode="picker"
      @update:active-key="selectSection"
    >
      <template v-if="activeSection === 'my_feeds' || activeSection === 'my_comments'" #trailing>
        <button
          type="button"
          class="tab-filter-btn"
          :class="{ 'is-open': sectionFilterOpen, 'is-active': sectionFiltersActive }"
          :aria-expanded="sectionFilterOpen"
          :aria-label="activeSection === 'my_comments' ? '筛选我的评论' : '筛选我的动态'"
          :title="activeSection === 'my_comments' ? '筛选我的评论' : '筛选我的动态'"
          @click="sectionFilterOpen = !sectionFilterOpen"
        >
          <i class="fas fa-search" aria-hidden="true"></i>
          <span v-if="sectionFiltersActive" class="tab-filter-dot" aria-hidden="true"></span>
        </button>
      </template>
    </FeedTabs>

    <div class="more-content custom-scrollbar">
      <component
        :is="currentComponent"
        :key="activeSection"
        v-bind="currentProps"
        @update:filter-open="sectionFilterOpen = $event"
        @update:filters-active="sectionFiltersActive = $event"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import FeedTabs from '../components/feed/FeedTabs.vue';
import MyAlbumsPage from './MyAlbumsPage.vue';
import MyCommentsPage from './MyCommentsPage.vue';
import MyFeedsPage from './MyFeedsPage.vue';
import MyGiftsPage from './MyGiftsPage.vue';
import MyLikesPage from './MyLikesPage.vue';
import MyRecentPage from './MyRecentPage.vue';
import MoreDataPage from './MoreDataPage.vue';
import { moreNavs } from '../config/navigation';
import { useSettingsStore } from '../stores/settings';
import type { ConfigPageTab } from '../types/settings';
import type { Component } from 'vue';

const route = useRoute();
const settingsStore = useSettingsStore();

const visibleMoreNavs = computed(() => {
  const visibility = settingsStore.settings.navVisibility;
  const items = moreNavs.filter((item) => visibility?.[item.key as keyof typeof visibility] !== false);
  if (!settingsStore.settings.myRecentPinned) return items;
  const pinned = items.find((item) => item.key === 'my_recent');
  return pinned ? [pinned, ...items.filter((item) => item.key !== 'my_recent')] : items;
});

const moreTabs = computed<ConfigPageTab[]>(() => visibleMoreNavs.value.map((item) => ({
  id: item.key,
  title: item.label,
  page_name: item.key,
  url: item.path,
})));

const activeSection = ref(visibleMoreNavs.value[0]?.key || 'my_likes');
const sectionFilterOpen = ref(false);
const sectionFiltersActive = ref(false);
const dataModeByKey: Record<string, string> = {
  followed_nodes: 'nodes',
  followed_topics: 'topics',
  followed_apps: 'apps',
  followed_collections: 'collections',
  followed_questions: 'questions',
  followed_products: 'products',
  recent_contacts: 'contacts',
  recycle_bin: 'recycle',
  hidden_replies: 'hidden',
  my_devices: 'devices',
  my_votes: 'votes',
};
const componentByKey: Record<string, Component> = {
  my_likes: MyLikesPage,
  my_recent: MyRecentPage,
  my_comments: MyCommentsPage,
  my_feeds: MyFeedsPage,
  my_albums: MyAlbumsPage,
  followed_nodes: MoreDataPage,
  followed_topics: MoreDataPage,
  followed_apps: MoreDataPage,
  followed_collections: MoreDataPage,
  followed_questions: MoreDataPage,
  followed_products: MoreDataPage,
  recent_contacts: MoreDataPage,
  recycle_bin: MoreDataPage,
  hidden_replies: MoreDataPage,
  my_devices: MoreDataPage,
  my_votes: MoreDataPage,
  my_gifts: MyGiftsPage,
};

const currentComponent = computed(() => componentByKey[activeSection.value] || MyLikesPage);
const currentProps = computed(() => ({
  embedded: true,
  ...(activeSection.value === 'my_feeds' || activeSection.value === 'my_comments' ? { filterOpen: sectionFilterOpen.value } : {}),
  ...(dataModeByKey[activeSection.value] ? { mode: dataModeByKey[activeSection.value] } : {}),
}));

function selectSection(key: string) {
  if (visibleMoreNavs.value.some((item) => item.key === key)) {
    if (key !== activeSection.value) {
      sectionFilterOpen.value = false;
      sectionFiltersActive.value = false;
    }
    activeSection.value = key;
  }
}

watch(() => route.query.section, (section) => {
  if (section) selectSection(String(section));
}, { immediate: true });

watch(visibleMoreNavs, (items) => {
  if (!items.some((item) => item.key === activeSection.value)) activeSection.value = items[0]?.key || 'my_likes';
});
</script>

<style scoped>
.more-page {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--background-secondary);
}

.tab-filter-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  flex-shrink: 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 14px;
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}

.tab-filter-btn:hover,
.tab-filter-btn.is-open,
.tab-filter-btn.is-active {
  background: var(--surface-hover);
  color: var(--brand-primary);
}

.tab-filter-dot {
  position: absolute;
  top: 7px;
  right: 7px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--brand-primary);
}

.more-content {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
}

.more-content :deep(.page-container) {
  width: 100%;
  height: auto;
  min-height: 100%;
  overflow: visible;
  padding: 0;
}

.more-content :deep(.follow-list-scroll) {
  height: 100%;
  overflow-y: auto;
}

.more-content :deep(.page-header) {
  margin: 0;
  padding: 12px 16px 8px;
  border-bottom: 1px solid var(--border-light, rgba(0, 0, 0, 0.06));
  background: var(--surface);
}

.more-content :deep(.feed-list) {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: none;
  gap: 10px;
  padding: 10px 12px 24px;
  box-sizing: border-box;
}

.more-content :deep(.feed-list > .feed-card) {
  margin-bottom: 0;
  border-right: 0;
  border-left: 0;
  border-radius: 0;
}

.more-content :deep(.entity-list) {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: none;
  gap: var(--space-2);
  padding: 12px 16px 24px;
  box-sizing: border-box;
}

.more-content :deep(.empty-wrapper) {
  min-height: 260px;
  padding: var(--space-8) 16px;
  box-sizing: border-box;
}
</style>
