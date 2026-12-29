<template>
  <div v-pull-refresh="{ refresh: refreshMobilePage, disabled: loading }" class="topics-page" ref="pageRootRef">
    <CreateTopicDialog v-if="createTopicOpen" @close="createTopicOpen = false" />
    <!-- FLIP 跨平台平滑过渡 Ghost 元素 -->
    <div
      v-if="ghostData"
      class="topic-transition-ghost"
      :style="ghostStyle"
    >
      <div class="ghost-inner">
        <img v-if="ghostData.logo" :src="ghostData.logo" class="ghost-icon" alt="" />
        <div v-else class="ghost-fallback-icon">
          <i class="fas fa-hashtag"></i>
        </div>
        <span class="ghost-title">{{ ghostData.title }}</span>
      </div>
    </div>

    <!-- 视图 1：大网格总览视图 -->
    <div v-if="viewMode === 'grid'" class="topics-main-column grid-mode-layout">
      <!-- 顶栏工具条：动态栏目 -->
      <div class="topics-toolbar-bar">
        <div class="topics-tabs-wrapper" @wheel.passive="handleTabsWheel">
          <button
            v-for="cat in categories"
            :key="cat.key"
            type="button"
            :class="['cat-tab', { active: activeCategoryUrl === cat.url }]"
            @click="switchCategory(cat)"
          >
            {{ cat.title }}
          </button>
          <button
            v-if="!authStore.isWebDemo"
            type="button"
            class="create-topic-mobile-item"
            title="创建话题"
            aria-label="创建话题"
            @click="openCreateTopic"
          >
            创建话题
          </button>
        </div>
        <div v-if="!authStore.isWebDemo" class="topics-toolbar-trailing">
          <button
            type="button"
            class="create-topic-action"
            title="创建话题"
            aria-label="创建话题"
            @click="openCreateTopic"
          >
            <i class="fas fa-plus create-topic-icon" aria-hidden="true"></i>
            <span>创建话题</span>
          </button>
        </div>
      </div>

      <div class="topics-scroll-container custom-scrollbar" data-resource-scroll-root @scroll.passive="handleScroll">
        <!-- 加载中状态 -->
        <div v-if="loading && page === 1" class="loading-wrapper">
          <LoadingState text="正在加载话题列表..." />
        </div>

        <!-- 空数据状态 -->
        <div v-else-if="rawTopicItems.length === 0" class="empty-wrapper">
          <EmptyState
            title="暂无相关话题"
            description="未能找到相关话题，可尝试切换上方分类标签或刷新"
          />
        </div>

        <!-- 多列话题卡片：网格排列 -->
        <div v-else class="topics-grid">
          <TopicCard
            v-for="(topic, idx) in rawTopicItems"
            :key="topic.id || topic.tag || topic.title || idx"
            :topic="topic"
            :layout-mode="isOneColumnMode ? 'mobile' : 'card'"
            @select="(item, event) => handleOpenTopic(item, event)"
          />
        </div>

        <!-- 底部加载状态 -->
        <div class="pagination-footer" v-if="rawTopicItems.length > 0">
          <div v-if="loading && page > 1" class="loading-more-footer">
            <i class="fas fa-circle-notch fa-spin"></i> 加载更多话题...
          </div>
          <div v-else-if="noMore" class="no-more-footer">已加载完毕所有话题</div>
        </div>
      </div>
    </div>

    <!-- 视图 2：分屏自适应视图（响应式：三栏 / 双栏 / 单栏） -->
    <div v-else class="topics-split-layout" :class="[`columns-${activeColumnCount}`]">
      <!-- 1. 左侧栏：当前栏目下的所有子话题列表（支持调节宽度与一键收起） -->
      <aside
        v-if="showLeftSidebarActual"
        class="split-left-sidebar"
        ref="leftSidebarRef"
        :style="{ width: `${leftSidebarWidth}px`, flex: `0 0 ${leftSidebarWidth}px` }"
        @mouseenter="isSidebarHovered = true"
        @mouseleave="isSidebarHovered = false"
      >
        <!-- 顶部工具栏 -->
        <div class="sidebar-header">
          <button
            type="button"
            class="btn-back-grid"
            title="返回全部话题网格 (ESC)"
            @click="handleBackToGrid"
          >
            <i class="fas fa-arrow-left"></i>
            <span>话题</span>
          </button>

          <!-- 栏目快速切换菜单 -->
          <div class="category-selector-wrapper" ref="categoryPickerRef">
            <button
              type="button"
              class="category-dropdown-btn"
              title="切换当前栏目"
              @click="toggleCategoryPicker"
            >
              <span class="category-name">{{ currentCategoryTitle }}</span>
              <i class="fas fa-chevron-down dropdown-arrow" :class="{ 'is-open': isCategoryPickerOpen }"></i>
            </button>
          </div>

          <!-- 一键收起左侧栏按钮 -->
          <button
            type="button"
            class="btn-collapse-sidebar"
            title="收起左侧话题栏"
            @click="toggleLeftSidebar"
          >
            <i class="fas fa-angles-left"></i>
          </button>

          <!-- 栏目切换浮层（精准贴合左侧栏内部，左右留 8px 安全边距） -->
          <div v-if="isCategoryPickerOpen" class="category-picker-popover" @click.stop>
            <div class="picker-title">切换栏目</div>
            <div class="picker-grid">
              <button
                v-for="cat in categories"
                :key="cat.key"
                type="button"
                :class="['picker-item', { active: activeCategoryUrl === cat.url }]"
                @click="handleSelectCategoryInSidebar(cat)"
              >
                {{ cat.title }}
              </button>
            </div>
          </div>
        </div>

        <!-- 子话题列表 -->
        <div
          ref="sidebarSubtopicsListRef"
          class="sidebar-subtopics-list"
          data-resource-scroll-root
          :class="{ 'show-scrollbar': isSidebarHovered }"
          @scroll.passive="handleSidebarScroll"
        >
          <div v-if="loading && page === 1" class="sidebar-loading">
            <i class="fas fa-circle-notch fa-spin"></i>
            <span>加载中...</span>
          </div>
          <template v-else>
            <div
              v-for="(topic, idx) in rawTopicItems"
              :key="topic.id || topic.tag || topic.title || idx"
              :ref="(el) => setSubtopicItemRef(el, topic)"
              class="subtopic-item-wrap"
            >
              <TopicCard
                :topic="topic"
                layout-mode="list"
                :active="isCurrentActiveTopic(topic)"
                @select="() => handleSwitchSubTopic(topic)"
              />
            </div>
          </template>
        </div>

        <!-- 左侧栏宽度调节手柄 -->
        <div
          class="resizer-handle resizer-handle-left"
          title="按住左右拖拽调整宽度，双击恢复默认"
          @mousedown="startResizeLeft"
          @dblclick="resetLeftWidth"
        >
          <div class="resizer-line"></div>
        </div>
      </aside>

      <!-- 2. 中间栏：话题动态信息流（核心栏目，自动 100% 撑满） -->
      <main class="split-center-main" :class="{ 'has-topic-top-nav': !showLeftSidebarActual, 'topic-glass-joined': topicGlassJoined, 'topic-reading-hidden': topicReadingHidden }" @scroll.capture="updateTopicGlass">
        <!-- 单栏模式或左栏收起时的顶部展开快捷条 -->
        <nav v-if="!showLeftSidebarActual" class="single-column-top-nav" aria-label="话题导航" :inert="topicReadingHidden || undefined" :aria-hidden="topicReadingHidden || undefined">
          <div class="top-nav-left-actions">
            <button
              v-if="isOneColumnMode"
              type="button"
              class="btn-back-grid-mobile"
              aria-label="返回全部话题"
              @click="handleBackToGrid"
            >
              <i class="fas fa-arrow-left" aria-hidden="true"></i>
            </button>
            <button
              v-else
              type="button"
              class="btn-expand-left-sidebar"
              title="展开话题栏"
              aria-label="展开话题栏"
              @click="toggleLeftSidebar"
            >
              <i class="fas fa-angles-right" aria-hidden="true"></i>
            </button>
          </div>

          <!-- 快速切换子话题下拉 -->
          <div ref="subtopicPickerRef" class="mobile-subtopic-selector">
            <button
              type="button"
              class="mobile-subtopic-btn"
              :aria-expanded="isMobileSubtopicPickerOpen"
              @click="isMobileSubtopicPickerOpen = !isMobileSubtopicPickerOpen"
            >
              <span class="mobile-subtopic-title">{{ activeTopicTag }}</span>
              <i class="fas fa-chevron-down dropdown-arrow" :class="{ 'is-open': isMobileSubtopicPickerOpen }" aria-hidden="true"></i>
            </button>

            <div v-if="isMobileSubtopicPickerOpen" class="mobile-picker-popover" @click.stop>
              <div class="mobile-subtopic-list">
                <button
                  v-for="(topic, idx) in rawTopicItems"
                  :key="topic.id || topic.tag || topic.title || idx"
                  type="button"
                  :class="['mobile-subtopic-item', { active: isCurrentActiveTopic(topic) }]"
                  @click="handleSelectSubtopicMobile(topic)"
                >
                  {{ getTopicName(topic) }}
                </button>
              </div>
            </div>
          </div>
          <button v-if="isOneColumnMode" type="button" class="btn-topic-search" aria-label="搜索话题动态" @click="topicPageRef?.focusSearch()">
            <i class="fas fa-magnifying-glass" aria-hidden="true"></i>
          </button>
        </nav>

        <keep-alive :max="20">
          <TopicPage
            v-if="activeTopicTag"
            ref="topicPageRef"
            :key="activeTopicTag"
            :tag-param="activeTopicTag"
            :embedded="true"
            :search-in-toolbar="isOneColumnMode"
            :reading-navigation-hidden="topicReadingHidden"
            :disable-inline-comments="showRightAsidePanel"
            :active-feed-id="activeFeed?.id"
            @select-feed="handleFeedSelected"
          />
        </keep-alive>
      </main>

      <!-- 3. 右侧栏：当前选中动态的评论互动区（支持宽度调节与一键收起） -->
      <div
        v-if="showRightAsidePanel"
        class="split-right-wrapper"
        :style="{ width: `${visibleRightAsideWidth}px`, flex: `0 0 ${visibleRightAsideWidth}px` }"
      >
        <!-- 右侧栏宽度调节手柄 -->
        <div
          class="resizer-handle resizer-handle-right"
          title="按住左右拖拽调整宽度，双击恢复默认"
          @pointerdown="startResizeRight"
          role="separator" tabindex="0" aria-label="调节话题评论栏宽度" aria-orientation="vertical" :aria-valuemin="MIN_RIGHT_WIDTH" :aria-valuemax="MAX_RIGHT_WIDTH" :aria-valuenow="Math.round(visibleRightAsideWidth)"
          @keydown="resizeRightWithKeyboard"
          @dblclick="resetRightWidth"
        >
          <div class="resizer-line"></div>
        </div>

        <TopicFeedCommentAside
          :feed="activeFeed"
          :style="{ width: '100%', flex: '1 1 100%' }"
          @close="isRightAsideUserClosed = true"
        />
      </div>

      <!-- 浮动展开评论栏按钮（当右侧栏被收起时展示） -->
      <button
        v-if="canShowFloatingExpandBtn"
        type="button"
        class="floating-expand-aside-btn"
        title="展开评论区"
        @click="isRightAsideUserClosed = false"
      >
        <i class="fas fa-comments"></i>
        <span>展开评论</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, inject, onActivated, onDeactivated, onMounted, onUnmounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import EmptyState from '../components/common/EmptyState.vue';
import LoadingState from '../components/common/LoadingState.vue';
import CreateTopicDialog from '../components/topic/CreateTopicDialog.vue';
import TopicCard from '../components/topic/TopicCard.vue';
import TopicFeedCommentAside from '../components/topic/TopicFeedCommentAside.vue';
import { mobileReadingNavigationKey } from '../composables/useMobileReadingNavigation';
import { vPullRefresh } from '../directives/pullRefresh';
import { useAppStore } from '../stores/app';
import { useAuthStore } from '../stores/auth';
import { useSettingsStore } from '../stores/settings';
import { useTopicHubStore } from '../stores/topicHub';
import TopicPage from './TopicPage.vue';
import {
  MAX_RIGHT_WIDTH,
  MIN_RIGHT_WIDTH,
  TOPIC_ENTRY_URL,
  getTopicName,
  handleTabsWheel,
} from './topics/topicHubHelpers';
import { useTopicHubData } from './topics/useTopicHubData';
import { useTopicHubLayout } from './topics/useTopicHubLayout';

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();
const appStore = useAppStore();
const topicHubStore = useTopicHubStore();

const createTopicOpen = ref(false);
onDeactivated(() => {
  createTopicOpen.value = false;
  stopResizeLeft();
});

function openCreateTopic() {
  if (!authStore.isLoggedIn) { authStore.openLoginModal(); return; }
  createTopicOpen.value = true;
}

const viewMode = computed(() => topicHubStore.viewMode);
const activeTopicTag = computed(() => topicHubStore.activeTopicTag);
const activeFeed = computed(() => topicHubStore.activeFeed);
const topicPageRef = ref<InstanceType<typeof TopicPage> | null>(null);
const readingNavigation = inject(mobileReadingNavigationKey, undefined);

const {
  topicGlassJoined,
  updateTopicGlass,
  isCategoryPickerOpen,
  isMobileSubtopicPickerOpen,
  isRightAsideUserClosed,
  isSidebarHovered,
  leftSidebarWidth,
  startResizeRight,
  resetRightWidth,
  resizeRightWithKeyboard,
  pageRootRef,
  categoryPickerRef,
  subtopicPickerRef,
  updatePageContentWidth,
  handleResize,
  startObservingPageResize,
  stopPageResizeObserver,
  isThreeColumnMode,
  isOneColumnMode,
  topicReadingHidden,
  activeColumnCount,
  showLeftSidebarActual,
  showRightAsidePanel,
  visibleRightAsideWidth,
  canShowFloatingExpandBtn,
  toggleLeftSidebar,
  startResizeLeft,
  stopResizeLeft,
  resetLeftWidth,
  loadPersistedSettings,
  toggleCategoryPicker,
  handleGlobalKeydown,
  handleClickOutside,
} = useTopicHubLayout({
  route,
  settingsStore,
  appStore,
  viewMode,
  activeTopicTag,
  readingNavigation,
  onBackToGrid: () => topicData.handleBackToGrid(),
});

const topicData = useTopicHubData({
  route,
  router,
  settingsStore,
  topicHubStore,
  viewMode,
  activeTopicTag,
  showLeftSidebarActual,
  isThreeColumnMode,
  isRightAsideUserClosed,
  isCategoryPickerOpen,
  isMobileSubtopicPickerOpen,
});

const {
  categories,
  activeCategoryUrl,
  rawTopicItems,
  loading,
  page,
  noMore,
  sidebarSubtopicsListRef,
  ghostData,
  ghostStyle,
  currentCategoryTitle,
  setSubtopicItemRef,
  isCurrentActiveTopic,
  handleOpenTopic,
  handleSwitchSubTopic,
  handleSelectSubtopicMobile,
  handleBackToGrid,
  handleFeedSelected,
  switchCategory,
  handleSelectCategoryInSidebar,
  handleSidebarScroll,
  fetchTopicData,
  handleScroll,
  disposeTopicHubData,
  refreshMobilePage,
} = topicData;

onMounted(() => {
  loadPersistedSettings();
  updatePageContentWidth();
  startObservingPageResize();
  fetchTopicData(TOPIC_ENTRY_URL, false);
  window.addEventListener('resize', handleResize);
  window.addEventListener('keydown', handleGlobalKeydown);
  document.addEventListener('click', handleClickOutside);
});

onActivated(() => { isRightAsideUserClosed.value = !settingsStore.settings.desktopCommentsOnRight; });

onUnmounted(() => {
  stopResizeLeft();
  disposeTopicHubData();
  stopPageResizeObserver();
  window.removeEventListener('resize', handleResize);
  window.removeEventListener('keydown', handleGlobalKeydown);
  document.removeEventListener('click', handleClickOutside);
});
</script>

<style scoped>
.topics-page {
  position: relative;
  display: flex;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--background);
}

/* FLIP 共享过渡 Ghost 元素 */
.topic-transition-ghost {
  position: fixed;
  z-index: 9999;
  pointer-events: none;
  background-color: var(--surface);
  border: 1px solid var(--brand-primary, #10b981);
  border-radius: 12px;
  box-shadow: 0 12px 32px rgba(16, 185, 129, 0.2);
  display: flex;
  align-items: center;
  overflow: hidden;
  box-sizing: border-box;
  will-change: transform, opacity;
}

.ghost-inner {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  width: 100%;
}

.ghost-icon {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  object-fit: cover;
}

.ghost-fallback-icon {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: rgba(16, 185, 129, 0.15);
  color: var(--brand-primary, #10b981);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
}

.ghost-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--brand-primary, #10b981);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 视图 1：大网格布局 */
.topics-main-column {
  display: flex;
  flex: 1;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--surface);
  animation: fadeIn 0.25s ease;
}

.topics-scroll-container {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 16px 0 48px;
  background: var(--background-secondary);
}

.topics-toolbar-bar {
  position: relative;
  display: flex;
  flex-direction: row;
  align-items: center;
  height: 48px;
  min-height: 48px;
  flex: 0 0 auto;
  border-bottom: 1px solid var(--border-light, rgba(0, 0, 0, 0.06));
  background-color: var(--surface);
}

.topics-toolbar-trailing {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  height: 100%;
  padding: 0 12px 0 10px;
  background-color: var(--surface);
}

.topics-toolbar-trailing::before {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: -24px;
  width: 24px;
  background: linear-gradient(to right, transparent, var(--surface));
  pointer-events: none;
}

.topics-toolbar-trailing::after {
  content: '';
  position: absolute;
  top: 50%;
  left: 0;
  width: 1px;
  height: 16px;
  transform: translateY(-50%);
  background-color: var(--border-light, rgba(0, 0, 0, 0.08));
  pointer-events: none;
}

.create-topic-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  flex: 0 0 auto;
  height: 32px;
  padding: 0 10px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: color 0.15s ease, background-color 0.15s ease;
}

.create-topic-action:hover {
  color: var(--brand-primary);
  background-color: var(--brand-soft);
}

.create-topic-action:active {
  background-color: var(--brand-soft-hover, var(--brand-soft));
}

.create-topic-action:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: 2px;
}

.create-topic-icon {
  font-size: 11px;
  opacity: 0.85;
}

.create-topic-mobile-item {
  display: none;
}

.topics-tabs-wrapper {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  min-height: 48px;
  overflow-x: auto;
  padding: 0 20px 0 16px;
  user-select: none;
  scrollbar-width: none;
}

.topics-tabs-wrapper::-webkit-scrollbar {
  display: none;
}

.cat-tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 48px;
  padding: 8px 14px;
  background: transparent;
  border: none;
  font-size: 15px;
  font-weight: 500;
  color: var(--text-secondary);
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.15s ease;
}

.cat-tab:hover {
  color: var(--text-primary);
}

.cat-tab.active {
  color: var(--text-primary);
  font-weight: 700;
  font-size: 16px;
}

.cat-tab.active::after {
  content: '';
  position: absolute;
  bottom: 2px;
  left: 50%;
  width: 22px;
  height: 3.5px;
  transform: translateX(-50%);
  background: linear-gradient(90deg, #10b981 0%, #059669 100%);
  border-radius: 4px;
  box-shadow: 0 2px 6px rgba(16, 185, 129, 0.4);
}

.topics-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: var(--space-4, 16px);
  padding: 0 16px;
}

/* 视图 2：自适应分屏布局 */
.topics-split-layout {
  display: flex;
  flex: 1;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--background);
  position: relative;
}

/* 1. 左侧子话题栏 */
.split-left-sidebar {
  height: 100%;
  max-width: 50%;
  display: flex;
  flex-direction: column;
  background: var(--surface);
  border-right: 1px solid var(--border-light, rgba(0, 0, 0, 0.06));
  position: relative;
  z-index: 60;
  animation: slideInLeft 0.3s cubic-bezier(0.2, 0, 0, 1);
  box-sizing: border-box;
}

.sidebar-header {
  height: 52px;
  min-height: 52px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 10px;
  border-bottom: 1px solid var(--border-light, rgba(0, 0, 0, 0.06));
  background: var(--surface);
  gap: 6px;
  position: relative;
  z-index: 70;
}

.btn-back-grid {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: 8px;
  border: 1px solid rgba(16, 185, 129, 0.18);
  background: rgba(16, 185, 129, 0.08);
  color: var(--brand-primary, #10b981);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.2s cubic-bezier(0.2, 0, 0, 1), color 0.2s cubic-bezier(0.2, 0, 0, 1), border-color 0.2s cubic-bezier(0.2, 0, 0, 1), transform 0.2s cubic-bezier(0.2, 0, 0, 1);
}

.btn-back-grid:hover {
  background: var(--brand-primary, #10b981);
  color: #ffffff;
  border-color: var(--brand-primary, #10b981);
  box-shadow: 0 2px 8px rgba(16, 185, 129, 0.3);
  transform: translateX(-2px);
}

.category-selector-wrapper {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  justify-content: center;
}

.category-dropdown-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px 8px;
  border-radius: 8px;
  border: none;
  background: transparent;
  color: var(--text-primary);
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  max-width: 100%;
  transition: background 0.15s ease;
}

.category-name {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.category-dropdown-btn:hover {
  background: var(--background-secondary);
}

.dropdown-arrow {
  font-size: 10px;
  color: var(--text-tertiary);
  transition: transform 0.2s ease;
  flex-shrink: 0;
}

.dropdown-arrow.is-open {
  transform: rotate(180deg);
}

.btn-collapse-sidebar {
  width: 28px;
  height: 28px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: var(--text-tertiary);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  flex-shrink: 0;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.btn-collapse-sidebar:hover {
  background: var(--background-secondary);
  color: var(--brand-primary, #10b981);
}

.category-picker-popover {
  position: absolute;
  top: calc(100% + 4px);
  left: 8px;
  right: 8px;
  width: auto;
  max-height: 300px;
  overflow-y: auto;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.14), 0 2px 6px rgba(0, 0, 0, 0.04);
  padding: 10px;
  z-index: 999;
  scrollbar-width: none !important;
  -ms-overflow-style: none !important;
  box-sizing: border-box;
}

.category-picker-popover::-webkit-scrollbar {
  width: 4px !important;
  background: transparent !important;
}

.category-picker-popover::-webkit-scrollbar-button,
.category-picker-popover::-webkit-scrollbar-track {
  display: none !important;
  background: transparent !important;
}

.category-picker-popover::-webkit-scrollbar-thumb {
  background: rgba(0, 0, 0, 0.16) !important;
  border-radius: 999px !important;
}

.picker-title {
  font-size: 11px;
  font-weight: 700;
  color: var(--text-tertiary);
  margin-bottom: 8px;
  padding-left: 2px;
  letter-spacing: 0.5px;
}

.picker-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
}

.picker-item {
  height: 32px;
  padding: 0 6px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.picker-item:hover {
  color: var(--text-primary);
  background: var(--surface-hover, rgba(0, 0, 0, 0.05));
}

.picker-item.active {
  background: var(--brand-primary, #10b981);
  color: #ffffff;
  font-weight: 600;
  box-shadow: 0 2px 8px rgba(16, 185, 129, 0.35);
}

.sidebar-subtopics-list {
  flex: 1;
  overflow-y: auto;
  padding: 8px 6px;
  box-sizing: border-box;
  scrollbar-color: transparent transparent !important;
}

.sidebar-subtopics-list::-webkit-scrollbar {
  width: 4px !important;
  background: transparent !important;
}

.sidebar-subtopics-list::-webkit-scrollbar-button,
.sidebar-subtopics-list::-webkit-scrollbar-track {
  display: none !important;
  background: transparent !important;
}

.sidebar-subtopics-list::-webkit-scrollbar-thumb {
  background: transparent !important;
  border-radius: 999px !important;
  transition: background-color 0.2s ease;
}

/* 鼠标悬停左侧栏时，滑块清晰呈现 */
.sidebar-subtopics-list.show-scrollbar {
  scrollbar-color: rgba(0, 0, 0, 0.28) transparent !important;
}

.sidebar-subtopics-list.show-scrollbar::-webkit-scrollbar-thumb {
  background: var(--text-tertiary, rgba(0, 0, 0, 0.28)) !important;
}

.sidebar-subtopics-list.show-scrollbar::-webkit-scrollbar-thumb:hover {
  background: var(--brand-primary, #10b981) !important;
}

.subtopic-item-wrap {
  margin-bottom: 3px;
}

.sidebar-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px 0;
  color: var(--text-tertiary);
  font-size: 13px;
}

/* 左右分割拖拽手柄：平时透明无痕，悬停时提示 */
.resizer-handle {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 8px;
  cursor: col-resize;
  touch-action: none;
  z-index: 40;
  display: flex;
  align-items: center;
  justify-content: center;
}

.resizer-handle-left {
  right: -4px;
}

.resizer-handle-right {
  left: -4px;
}

.resizer-line {
  width: 1.5px;
  height: 100%;
  background-color: transparent;
  transition: background-color 0.2s ease;
}

.resizer-handle:focus-visible .resizer-line,
.resizer-handle:hover .resizer-line,
.resizer-handle:active .resizer-line {
  background-color: var(--brand-primary, #10b981);
}

/* 2. 中间动态流主栏：核心主内容自适应占满 */
.split-center-main {
  position: relative;
  --topic-hub-topbar-space: 0px;
  flex: 1;
  height: 100%;
  min-width: 0;
  overflow: hidden;
  background: var(--background);
  animation: slideInUp 0.32s cubic-bezier(0.2, 0, 0, 1);
  display: flex;
  flex-direction: column;
}

@media (max-width: 767px) {
  /* 官方话题目录：左侧分类独立滚动，右侧固定三列，不能沿用桌面卡片的最小宽度。 */
  .grid-mode-layout { display: grid; grid-template-columns: clamp(72px, 22.5%, 96px) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
  .topics-toolbar-bar { flex-direction: column; align-items: stretch; height: auto; min-height: 0; overflow: hidden; border: 0; }
  .topics-toolbar-trailing { display: none; }
  .create-topic-mobile-item {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 auto;
    height: 34px;
    min-height: 34px;
    margin: 8px 6px 4px;
    padding: 0 4px;
    border: 1px dashed var(--brand-primary);
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--brand-primary);
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color 0.15s ease;
  }
  .create-topic-mobile-item:hover,
  .create-topic-mobile-item:active {
    background-color: var(--brand-soft);
  }
  .create-topic-mobile-item:focus-visible {
    outline: 2px solid var(--brand-primary);
    outline-offset: 2px;
  }
  .topics-scroll-container { padding: 8px 8px calc(16px + env(safe-area-inset-bottom, 0px)); background: var(--background-secondary); border-radius: 16px 0 0 0; }
  .topics-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 24px 8px; padding: 12px 8px; border-radius: 12px; background: var(--surface); }
  .topics-tabs-wrapper { flex-direction: column; align-items: stretch; min-height: 0; overflow-x: hidden; overflow-y: auto; padding: 0 0 calc(12px + env(safe-area-inset-bottom, 0px)); scrollbar-width: none; }
  .topics-tabs-wrapper::-webkit-scrollbar { display: none; }
  .cat-tab { flex: 0 0 auto; width: 100%; min-height: 48px; height: auto; padding: 14px 4px; font-size: 14px; white-space: normal; }
  .cat-tab.active { color: var(--brand-primary); background: var(--brand-soft); font-size: 14px; font-weight: 500; }
  .cat-tab.active::after { top: 0; bottom: 0; left: 0; width: 3px; height: auto; border-radius: 0; transform: none; background: var(--brand-primary); box-shadow: none; }
}

/* 单栏模式或左栏收起时的顶部导航条 */
.single-column-top-nav {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 30;
  width: 100%;
  height: calc(48px + var(--mobile-window-controls-inset, 0px));
  min-height: calc(48px + var(--mobile-window-controls-inset, 0px));
  display: flex;
  align-items: center;
  gap: 4px;
  padding: var(--mobile-window-controls-inset, 0px) 8px 0;
  background: var(--topic-glass-tint);
  -webkit-backdrop-filter: blur(24px) saturate(165%);
  backdrop-filter: blur(24px) saturate(165%);
  border-bottom: 0;
  box-sizing: border-box;
}

/* 标题条出现时仅给首屏正文预留位置，滚动内容可以进入玻璃后方。 */
.split-center-main.has-topic-top-nav { --topic-hub-topbar-space: calc(48px + var(--mobile-window-controls-inset, 0px)); --topic-glass-tint: color-mix(in srgb, var(--surface) 45%, transparent); --topic-glass-edge: rgba(255, 255, 255, .65); }
:global([data-theme="dark"] .split-center-main.has-topic-top-nav) { --topic-glass-tint: color-mix(in srgb, var(--surface) 65%, transparent); --topic-glass-edge: rgba(255, 255, 255, .18); }
.split-center-main.topic-glass-joined .single-column-top-nav { background: transparent; -webkit-backdrop-filter: none; backdrop-filter: none; }
.split-center-main.topic-glass-joined :deep(.topic-sticky-controls) { isolation: isolate; background: transparent; box-shadow: none; -webkit-backdrop-filter: none; backdrop-filter: none; }
.split-center-main.topic-glass-joined :deep(.topic-sticky-controls::before) { content: ''; position: absolute; inset: calc(-1 * var(--topic-hub-topbar-space)) 0 0; z-index: -1; pointer-events: none; border-radius: inherit; background: var(--topic-glass-tint); box-shadow: 0 6px 18px #0000000a, inset 0 -1px 0 var(--topic-glass-edge); -webkit-backdrop-filter: blur(24px) saturate(165%); backdrop-filter: blur(24px) saturate(165%); }
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) { .single-column-top-nav, .split-center-main.topic-glass-joined :deep(.topic-sticky-controls::before) { background: var(--surface); } }
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) { .single-column-top-nav, .split-center-main.topic-glass-joined :deep(.topic-sticky-controls::before) { background: var(--surface); -webkit-backdrop-filter: none; backdrop-filter: none; } .split-center-main.topic-glass-joined .single-column-top-nav { background: transparent; } }

/* 顶栏保留吸顶位置，收起时正文不跳动，合并玻璃也能继续按原位置判定。 */
.split-center-main.has-topic-top-nav .single-column-top-nav,
.split-center-main.has-topic-top-nav :deep(.topic-sticky-controls),
.split-center-main.has-topic-top-nav :deep(.topic-publish-fab) {
  will-change: transform, opacity;
  transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease, visibility 0s;
}
.split-center-main.topic-reading-hidden .single-column-top-nav,
.split-center-main.topic-reading-hidden :deep(.topic-sticky-controls),
.split-center-main.topic-reading-hidden :deep(.topic-publish-fab) { opacity: 0; visibility: hidden; pointer-events: none; transition-delay: 0s, 0s, 220ms; }
.split-center-main.topic-reading-hidden :deep(.topic-publish-fab) { transform: translate3d(0, calc(100% + 16px + var(--app-safe-area-bottom, 0px)), 0); }
@media (prefers-reduced-motion: reduce) {
  .split-center-main.has-topic-top-nav .single-column-top-nav,
  .split-center-main.has-topic-top-nav :deep(.topic-sticky-controls),
  .split-center-main.has-topic-top-nav :deep(.topic-publish-fab) { transition: none; }
}

.top-nav-left-actions { display: flex; flex-shrink: 0; }

.btn-back-grid-mobile,
.btn-expand-left-sidebar,
.btn-topic-search {
  display: grid;
  place-items: center;
  flex: 0 0 44px;
  width: 44px;
  height: 44px;
  border: none;
  background: transparent;
  color: var(--text-primary);
  font-size: 17px;
  cursor: pointer;
  border-radius: 8px;
}

.btn-expand-left-sidebar:hover,
.btn-back-grid-mobile:hover,
.btn-topic-search:hover { background: var(--surface-hover); }

.mobile-subtopic-selector {
  position: relative;
  flex: 1;
  min-width: 0;
}

.mobile-subtopic-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  min-height: 44px;
  padding: 0 4px;
  font-size: 16px;
  font-weight: 650;
  color: var(--text-primary);
  cursor: pointer;
}

.mobile-subtopic-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mobile-subtopic-btn .dropdown-arrow { flex-shrink: 0; color: var(--text-secondary); }

.mobile-picker-popover {
  position: absolute;
  top: 100%;
  left: 0;
  width: min(240px, calc(100vw - 80px));
  max-height: 260px;
  overflow-y: auto;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  box-shadow: 0 10px 25px rgba(0, 0, 0, 0.15);
  padding: 6px;
  z-index: 100;
  scrollbar-width: thin !important;
  scrollbar-color: rgba(0, 0, 0, 0.16) transparent !important;
}

.mobile-picker-popover::-webkit-scrollbar {
  width: 4px !important;
  background: transparent !important;
}

.mobile-picker-popover::-webkit-scrollbar-button,
.mobile-picker-popover::-webkit-scrollbar-track {
  display: none !important;
  background: transparent !important;
}

.mobile-picker-popover::-webkit-scrollbar-thumb {
  background: rgba(0, 0, 0, 0.16) !important;
  border-radius: 999px !important;
}

.mobile-subtopic-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.mobile-subtopic-item {
  padding: 8px 10px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: var(--text-primary);
  font-size: 13px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mobile-subtopic-item:hover {
  background: var(--surface-hover);
}

.mobile-subtopic-item.active {
  background: rgba(16, 185, 129, 0.15);
  color: var(--brand-primary, #10b981);
  font-weight: 700;
}

/* 3. 右侧评论外层包裹容器 */
.split-right-wrapper {
  position: relative;
  height: 100%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-sizing: border-box;
}

/* 浮动展开按钮 */
.floating-expand-aside-btn {
  position: absolute;
  right: 20px;
  bottom: 24px;
  z-index: 100;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 10px 16px;
  border-radius: 24px;
  border: none;
  background: var(--brand-primary, #10b981);
  color: #ffffff;
  font-size: 13px;
  font-weight: 600;
  box-shadow: 0 4px 16px rgba(16, 185, 129, 0.45);
  cursor: pointer;
  transition: transform 0.2s cubic-bezier(0.2, 0, 0, 1), background-color 0.2s cubic-bezier(0.2, 0, 0, 1), box-shadow 0.2s cubic-bezier(0.2, 0, 0, 1);
}

.floating-expand-aside-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 6px 18px rgba(16, 185, 129, 0.5);
}

/* 动画帧定义 */
@keyframes fadeIn {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes slideInLeft {
  from {
    opacity: 0;
    transform: translateX(-20px);
  }
  to {
    opacity: 1;
    transform: translateX(0);
  }
}

@keyframes slideInUp {
  from {
    opacity: 0;
    transform: translateY(16px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.loading-wrapper,
.empty-wrapper {
  padding: var(--space-10) 0;
  display: flex;
  justify-content: center;
  align-items: center;
}

.pagination-footer {
  padding: var(--space-6, 24px) 0;
  text-align: center;
}

.loading-more-footer {
  font-size: 13px;
  color: var(--text-secondary);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.no-more-footer {
  font-size: 12px;
  color: var(--text-tertiary);
}
</style>
