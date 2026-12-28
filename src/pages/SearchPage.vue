<template>
  <div v-pull-refresh="{ refresh: refreshMobilePage, disabled: activeState.loading || activeState.loadingMore }" class="search-page-layout" :class="{ 'is-mobile-search': mobileLayout }">
    <div class="search-main-column">
      <div class="search-toolbar-frame" :class="{ 'is-collapsed': toolbarHidden }" :inert="toolbarHidden || undefined" :aria-hidden="toolbarHidden || undefined">
      <div class="search-toolbar-clip">
      <div ref="searchToolbarRef" class="search-toolbar">
        <div class="search-toolbar-content">
          <div ref="searchAreaRef" class="search-input-area">
            <form class="search-input-wrapper" role="search" @submit.prevent="doSearch(searchQuery)">
              <button v-if="mobileLayout" type="button" class="search-header-button" aria-label="返回" @click="navigateBack(router)"><img :src="backIcon" alt="" /></button>
              <i v-else class="fas fa-search search-input-icon" aria-hidden="true"></i>
              <input ref="searchInputRef" v-model="searchQuery" type="text" class="search-field" enterkeyhint="search" aria-label="搜索关键词" :placeholder="searchPlaceholder" @input="onSearchInput" @keydown.enter="handleSearchEnter" @focus="onInputFocus" @blur="closeSearchDropdowns" />
              <button v-if="searchQuery" type="button" class="clear-btn" :class="{ 'search-header-button': mobileLayout }" aria-label="清空搜索" @mousedown.prevent @click="clearSearch">
                <img v-if="mobileLayout" :src="clearIcon" alt="" /><i v-else class="fas fa-times" aria-hidden="true"></i>
              </button>
              <button v-if="mobileLayout" type="submit" class="search-header-button" aria-label="搜索" :disabled="!searchQuery.trim()"><img :src="searchIcon" alt="" /></button>
            </form>
            <div v-if="showHistory && !searchQuery.trim() && searchHistory.length" class="search-history-dropdown">
              <div class="search-history-header"><span>最近搜索</span><button type="button" @mousedown.prevent="clearHistory">清空</button></div>
              <button v-for="item in searchHistory" :key="item" type="button" class="search-history-item" @mousedown.prevent="selectHistory(item)">
                <i class="far fa-clock"></i><span>{{ item }}</span><i class="fas fa-times remove-history" @mousedown.stop.prevent="removeHistory(item)"></i>
              </button>
            </div>
            <div v-if="searchSuggestions.length && showSuggestions" class="suggestions-dropdown custom-scrollbar">
              <button v-for="(item, index) in searchSuggestions" :key="`${getSearchEntityTitle(item)}-${index}`" type="button" class="suggestion-item" @mousedown.prevent="selectSuggestion(item)">
                <i class="fas fa-search suggestion-icon"></i><span class="suggestion-text">{{ getSearchEntityTitle(item) }}</span>
              </button>
            </div>
          </div>
        </div>

        <div v-if="queryStr && !isScopedSearch" class="search-tabs custom-scrollbar" @wheel="handleSearchTabsWheel">
          <button v-for="tab in searchTabs" :key="tab.key" type="button" :class="['search-tab-item', { active: activeTab === tab.key }]" @click="switchTab(tab.key)">
            <i v-if="tab.icon" :class="tab.icon"></i><span>{{ tab.label }}</span>
          </button>
        </div>

        <!-- 综合与动态共用官方动态排序，综合选择排序后查询动态结果。 -->
        <EntityFilterBar v-if="queryStr && (activeTab === 'all' || activeTab === 'feed')" class="search-feed-sort" v-model:sort="feedSearchSort" :sort-options="FEED_SEARCH_SORT_OPTIONS" :show-search="false" @change="switchFeedSearchSort" />

        <div v-if="queryStr && isSecondHandTab" class="search-second-hand-filter" aria-label="二手筛选">
          <div class="second-hand-sort-pills" role="tablist" aria-label="二手排序">
            <button
              v-for="option in SECOND_HAND_SORT_OPTIONS"
              :key="option.key"
              type="button"
              role="tab"
              :class="['second-hand-pill', { active: secondHandSort === option.key }]"
              :aria-selected="secondHandSort === option.key"
              @click="selectSecondHandSort(option.key)"
            >
              {{ option.label }}
            </button>
          </div>
          <span class="second-hand-filter-divider" aria-hidden="true"></span>
          <button
            type="button"
            class="second-hand-city-pill"
            :aria-pressed="Boolean(secondHandCity)"
            :disabled="locatingSecondHandCity"
            :title="secondHandCity ? `当前筛选：${secondHandCity}，点击取消同城筛选` : '开启同城筛选'"
            @click="toggleSecondHandCity"
          >
            <i :class="locatingSecondHandCity ? 'fas fa-circle-notch fa-spin' : 'fas fa-location-dot'" aria-hidden="true"></i>
            <span>{{ locatingSecondHandCity ? '正在定位…' : secondHandCity || '只看同城' }}</span>
            <i v-if="secondHandCity && !locatingSecondHandCity" class="fas fa-xmark second-hand-city-clear" aria-hidden="true"></i>
          </button>
        </div>

        <div v-if="queryStr && !isScopedSearch && isAskTab" class="search-ask-filter" role="tablist" aria-label="问答类型">
          <button
            v-for="option in askFeedTypeOptions"
            :key="option.key"
            type="button"
            role="tab"
            :class="['search-ask-filter-item', { active: askFeedType === option.key }]"
            :aria-selected="askFeedType === option.key"
            @click="switchAskFeedType(option.key)"
          >
            <i :class="option.icon" aria-hidden="true"></i>
            <span>{{ option.label }}</span>
          </button>
        </div>
      </div>
      </div>
      </div>

      <div ref="searchScrollRef" data-resource-scroll-root class="search-scroll-container custom-scrollbar" :style="mobileLayout && searchToolbarSpace > 0 ? { '--search-toolbar-space': `${searchToolbarSpace}px` } : undefined" :data-reading-scroll="queryStr ? '' : undefined" @scroll.passive="handleScroll">
        <template v-if="queryStr">
          <section class="search-results-section">
            <div v-if="activeState.loading && !activeState.items.length" class="loading-wrapper"><LoadingState text="正在搜索..." /></div>
            <div v-else-if="activeState.error && !activeState.items.length" class="empty-wrapper"><EmptyState title="搜索失败" :description="activeState.error" /><button type="button" class="retry-button" @click="fetchTab(activeTab)">重试</button></div>
            <div v-else-if="!activeState.items.length" class="empty-wrapper"><EmptyState title="未搜索到相关结果" description="请尝试输入其他关键字重新搜索" /></div>
            <div v-else class="search-result-list">
              <!-- 综合页的用户名命中结果单独成组，可一键收起，避免干扰后面的相关帖子。 -->
              <section v-if="resultGroups.showUsers" class="search-user-group">
                <button type="button" class="search-user-group-toggle" :aria-expanded="!usersCollapsed" :title="usersCollapsed ? '展开相关用户' : '收起相关用户'" @click="toggleUserGroup">
                  <i class="fas fa-user-group search-user-group-icon" aria-hidden="true"></i>
                  <span class="search-user-group-label">相关用户</span>
                  <span class="search-user-group-count">{{ resultGroups.users.length }}</span>
                  <span class="search-user-group-action"><i :class="usersCollapsed ? 'fas fa-chevron-down' : 'fas fa-chevron-up'" aria-hidden="true"></i>{{ usersCollapsed ? '展开' : '收起' }}</span>
                </button>
                <div v-if="!usersCollapsed" class="search-user-group-list">
                  <SearchResultItem v-for="row in resultGroups.users" :key="entityKey(row.entity, row.index)" :entity="row.entity" :highlight-keyword="queryStr" :show-follow="false" :followed="isUserFollowed(row.entity)" @deleted="removeEntity" @search="doSearch" @toggle-follow="toggleFollow" />
                </div>
              </section>
              <SearchResultItem v-for="row in resultGroups.others" :key="entityKey(row.entity, row.index)" :entity="row.entity" :highlight-keyword="queryStr" :show-follow="activeTab === 'user' || activeTab === 'users'" :followed="isUserFollowed(row.entity)" @deleted="removeEntity" @search="doSearch" @toggle-follow="toggleFollow" />
              <div class="pagination-footer">
                <LoadingState v-if="activeState.loadingMore" text="加载更多中..." />
                <div v-else-if="activeState.cursor.noMore" class="no-more">没有更多结果了</div>
              </div>
            </div>
          </section>
        </template>

        <section v-else class="search-welcome">
          <p class="search-welcome-hint">{{ searchWelcomeHint }}</p>
          <template v-if="!isScopedSearch">
            <SearchHotListCard v-for="(item, index) in hotItems" :key="entityKey(item, index)" :entity="item" @search="doSearch" />
            <EmptyState v-if="!hotItems.length" title="开始搜索" description="热门搜索由酷安接口动态提供" />
          </template>
          <EmptyState v-else :title="scopedUserUid ? '搜索TA的动态' : '搜索话题帖子'" :description="searchWelcomeHint" />
        </section>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { vPullRefresh } from '../directives/pullRefresh';
import { computed, getCurrentInstance, inject, nextTick, onMounted, onUnmounted, onActivated, onDeactivated, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { CoolapkTauriAPI } from '../api/coolapk';
import EmptyState from '../components/common/EmptyState.vue';
import EntityFilterBar from '../components/common/EntityFilterBar.vue';
import LoadingState from '../components/common/LoadingState.vue';
import SearchHotListCard from '../components/search/SearchHotListCard.vue';
import SearchResultItem from '../components/search/SearchResultItem.vue';
import { useAuthStore } from '../stores/auth';
import { useSettingsStore } from '../stores/settings';
import { useUserRelationsStore } from '../stores/userRelations';
import { orderSearchTabs } from '../utils/searchTabOrder';
import type { SearchEntity, SearchTabDefinition, SearchTabState } from '../types/search';
import { DEFAULT_SEARCH_TABS } from '../types/search';
import { addSearchHistory, clearSearchHistory, loadSearchHistory, removeSearchHistory, searchHistory } from '../utils/searchHistory';
import { extractSearchEntities, extractSearchTabs, getSearchEntityId, getSearchEntityIdentity, getSearchEntityKind, getSearchEntityRoute, getSearchEntitySearchTarget, getSearchEntityTitle, isSponsorSearchEntity, normalizeSearchEntityForTab } from '../utils/searchEntities';
import { fetchSearchSuggestions } from '../utils/searchSuggestions';
import { readSearchUsersCollapsed, writeSearchUsersCollapsed } from '../utils/searchUserGroup';
import { FEED_SEARCH_SORT_OPTIONS, resolveFeedSearchSort } from '../utils/coolapkFeedSearch';
import { useMobileLayout } from '../composables/useOfficialMobileFeedDetail';
import { mobileReadingNavigationKey } from '../composables/useMobileReadingNavigation';
import { observeResizeOnFrame } from '../utils/observeResizeOnFrame';
import { navigateBack } from '../utils/navigation';
import { getSearchPageScopeKey, getSearchScopeFromComponentKey } from '../utils/pageTabs';
import { showToast } from '../utils/toast';
import { getSecondHandCoordinates } from '../utils/secondHandPublish';
import { getErrorMessage } from '../utils/errors';
import backIcon from '../assets/icons/search/ic_back_gray_24dp.png';
import clearIcon from '../assets/icons/search/ic_clear_gray_24dp.png';
import searchIcon from '../assets/icons/search/ic_magnify_white_24dp.png';

const route = useRoute();
// App 按「搜索词 + 搜索范围」缓存搜索页实例；范围不同的常驻实例不能响应别的搜索条件。
// 页签、排序、问答筛选属于同一实例内部状态，由下面的路由 watch 就地更新，不重建整页。
const instanceScopeKey = getSearchScopeFromComponentKey(getCurrentInstance()?.vnode.key);
const router = useRouter();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();
const mobileLayout = useMobileLayout();
const readingNavigation = inject(mobileReadingNavigationKey, undefined);
// 关注关系以 store 为单一真源，搜索结果与个人页/动态卡片共享同一份状态。
const userRelations = useUserRelationsStore();

function readQueryString(value: unknown): string {
  return Array.isArray(value) ? String(value[0] ?? '').trim() : String(value ?? '').trim();
}

const initialPageType = readQueryString(route.query.pageType);
const initialPageParam = readQueryString(route.query.pageParam);
const initialScopedSearch = ['tag', 'user'].includes(initialPageType) && initialPageParam;
const queryStr = ref(readQueryString(route.query.q));
const toolbarHidden = computed(() => Boolean(mobileLayout.value && queryStr.value && readingNavigation?.hidden.value));
const searchToolbarRef = ref<HTMLElement | null>(null);
const searchScrollRef = ref<HTMLElement | null>(null);
const searchToolbarSpace = ref(0);
let stopObservingToolbarResize: (() => void) | undefined;

function measureSearchToolbarSpace() {
  if (!mobileLayout.value) return;
  const el = searchToolbarRef.value;
  if (!el) return;
  const h = Math.round(el.getBoundingClientRect().height || el.offsetHeight || 0);
  if (h > 0 && h !== searchToolbarSpace.value) searchToolbarSpace.value = h;
}

function observeToolbarSpace() {
  stopObservingToolbarResize?.();
  stopObservingToolbarResize = searchToolbarRef.value ? observeResizeOnFrame(searchToolbarRef.value, measureSearchToolbarSpace) : undefined;
  measureSearchToolbarSpace();
}

watch([() => mobileLayout.value, queryStr, () => settingsStore.settings.searchTabOrder], () => {
  void nextTick(measureSearchToolbarSpace);
}, { flush: 'post' });
watch(searchToolbarRef, observeToolbarSpace);
const searchQuery = ref(queryStr.value);
const configuredSearchTabs = ref<SearchTabDefinition[]>(DEFAULT_SEARCH_TABS);
// 配置只改变展示顺序；当前分类、结果缓存和范围搜索继续使用原来的键。
const searchTabs = computed(() => isScopedSearch.value ? configuredSearchTabs.value : orderSearchTabs(configuredSearchTabs.value, settingsStore.settings.searchTabOrder));
const activeTab = ref(initialScopedSearch ? 'feed' : readQueryString(route.query.tab) || 'all');
const askFeedTypeOptions = [
  { key: 'all', label: '全部', icon: 'fas fa-layer-group' },
  { key: 'question', label: '提问', icon: 'fas fa-circle-question' },
  { key: 'answer', label: '回答', icon: 'fas fa-comment-dots' },
];
const askFeedType = ref(normalizeAskFeedType(readQueryString(route.query.feedType)));
const feedSearchSort = ref(normalizeFeedSearchSort(readQueryString(route.query.sort)));
const SECOND_HAND_SORT_OPTIONS = [
  { key: 'default', label: '综合排序' },
  { key: 'time', label: '按发布时间' },
  { key: 'priceDown', label: '价格从低到高' },
  { key: 'priceUp', label: '价格从高到低' },
  { key: 'face_deal', label: '只看面议' },
];
const secondHandSort = computed(() => {
  const value = readQueryString(route.query.secondHandSort);
  return SECOND_HAND_SORT_OPTIONS.some(option => option.key === value) ? value : 'default';
});
const secondHandCity = computed(() => readQueryString(route.query.secondHandCity));
const locatingSecondHandCity = ref(false);
const hotItems = ref<SearchEntity[]>([]);
// 搜索栏目名称来自外部配置，Map 可避免 __proto__ 等特殊键改变对象原型。
const tabStates = reactive(new Map<string, SearchTabState>());
const showSuggestions = ref(false);
const showHistory = ref(false);
const searchSuggestions = ref<SearchEntity[]>([]);
const searchAreaRef = ref<HTMLElement | null>(null);
const searchInputRef = ref<HTMLInputElement | null>(null);
let suggestTimer: ReturnType<typeof setTimeout> | null = null;
let suggestionSequence = 0;
let searchSequence = 0;
let configLoaded = false;

const scopedTopicTag = computed(() => {
  return readQueryString(route.query.pageType) === 'tag' ? readQueryString(route.query.pageParam) : '';
});

const scopedUserUid = computed(() => readQueryString(route.query.pageType) === 'user' ? readQueryString(route.query.pageParam) : '');
const isScopedSearch = computed(() => Boolean(scopedTopicTag.value || scopedUserUid.value));
const scopedPageType = computed(() => scopedUserUid.value ? 'user' : 'tag');
const scopedPageParam = computed(() => scopedUserUid.value || scopedTopicTag.value);

const searchPlaceholder = computed(() => {
  if (scopedUserUid.value) return '搜索TA的动态';
  return isScopedSearch.value
    ? (scopedTopicTag.value ? `搜索“${scopedTopicTag.value}”话题的内容` : '搜索此话题的内容')
    : '搜索应用、动态、用户、话题...';
});

const searchWelcomeHint = computed(() => {
  if (scopedUserUid.value) return '输入关键词，搜索TA发布的动态';
  return isScopedSearch.value
    ? `输入关键词，搜索“${scopedTopicTag.value}”吧里的帖子`
    : '输入关键词，搜索酷安的应用、游戏、动态、用户和话题';
});

function newTabState(): SearchTabState {
  return { items: [], loading: false, loadingMore: false, error: '', cursor: { page: 1, firstItem: '', lastItem: '', noMore: false }, requestVersion: 0 };
}

function ensureTabState(key: string): SearchTabState {
  if (!tabStates.has(key)) tabStates.set(key, newTabState());
  return tabStates.get(key)!;
}

const activeState = computed(() => ensureTabState(activeTab.value));

const isAskTab = computed(() => {
  const tab = searchTabs.value.find((item) => item.key === activeTab.value);
  return tab?.searchType === 'ask' || activeTab.value === 'ask';
});
const isSecondHandTab = computed(() => !isScopedSearch.value && (activeTab.value === 'ershou' || searchTabs.value.find(tab => tab.key === activeTab.value)?.searchType === 'ershou'));

function setSecondHandFilters(sort: string, city: string) {
  const keyword = pendingSearchValue();
  if (keyword && keyword !== queryStr.value) addSearchHistory(keyword);
  void router.push({ path: '/search', query: { ...route.query, q: keyword, tab: activeTab.value, secondHandSort: sort === 'default' ? undefined : sort, secondHandCity: city || undefined } });
}

function selectSecondHandSort(sort: string) {
  if (sort !== secondHandSort.value) setSecondHandFilters(sort, secondHandCity.value);
}

async function toggleSecondHandCity() {
  if (secondHandCity.value) { setSecondHandFilters(secondHandSort.value, ''); return; }
  if (locatingSecondHandCity.value) return;
  locatingSecondHandCity.value = true;
  const initialRoute = route.fullPath;
  try {
    // 手机请求大致位置，桌面使用已有的网络位置查询。
    const coordinates = /android|iphone|ipad|ipod/i.test(navigator.userAgent) ? await getSecondHandCoordinates() : undefined;
    const result = await CoolapkTauriAPI.getSecondHandLocation(coordinates);
    const city = String(result?.data?.city ?? '').trim();
    if (result?.code !== 200 || !city) throw new Error(result?.message || '未识别到当前城市');
    if (route.fullPath === initialRoute) setSecondHandFilters(secondHandSort.value, city);
  } catch (error) {
    if (route.fullPath === initialRoute) showToast(getErrorMessage(error, '无法开启同城筛选'), 'error');
  } finally {
    locatingSecondHandCity.value = false;
  }
}

function normalizeFeedSearchSort(value: string): string {
  return FEED_SEARCH_SORT_OPTIONS.some((option) => option.key === value) ? value : 'default';
}

function switchFeedSearchSort() {
  // 排序只更新筛选条件，保留用户当前选择的搜索页签，并带上输入框里尚未提交的关键词。
  const nextQuery = pendingSearchValue();
  const query: Record<string, string> = { ...(route.query as Record<string, string>), q: nextQuery, tab: activeTab.value };
  if (activeTab.value === 'all' && feedSearchSort.value === 'default') delete query.sort;
  else query.sort = feedSearchSort.value;
  if (nextQuery && nextQuery !== queryStr.value) addSearchHistory(nextQuery);
  void router.push({ path: '/search', query });
}

function normalizeAskFeedType(value: string): string {
  return ['all', 'question', 'answer'].includes(value.toLowerCase()) ? value.toLowerCase() : 'all';
}

function switchAskFeedType(value: string) {
  if (!isAskTab.value) return;
  const nextFeedType = normalizeAskFeedType(value);
  if (askFeedType.value === nextFeedType && readQueryString(route.query.feedType) === nextFeedType) return;
  askFeedType.value = nextFeedType;
  // 与切页签/切排序一致：保留输入框里已输入但尚未提交的关键词。
  const nextQuery = pendingSearchValue();
  if (nextQuery && nextQuery !== queryStr.value) addSearchHistory(nextQuery);
  void router.push({
    path: '/search',
    query: { q: nextQuery, tab: activeTab.value, feedType: nextFeedType },
  });
}

function entityKey(entity: SearchEntity, index: number): string {
  return `${getSearchEntityId(entity) || getSearchEntityTitle(entity) || 'entity'}-${index}`;
}

const usersCollapsed = ref(readSearchUsersCollapsed());

// 综合页才把用户名命中的用户单独成组；其他页签和范围搜索保持服务端顺序。
const resultGroups = computed(() => {
  const rows = activeState.value.items.map((entity, index) => ({ entity, index }));
  const tab = searchTabs.value.find((item) => item.key === activeTab.value);
  if (isScopedSearch.value || tab?.searchType !== 'all') return { users: [], others: rows, showUsers: false };
  const users = rows.filter((row) => getSearchEntityKind(row.entity) === 'user');
  if (!users.length) return { users: [], others: rows, showUsers: false };
  return { users, others: rows.filter((row) => getSearchEntityKind(row.entity) !== 'user'), showUsers: true };
});

function toggleUserGroup() {
  usersCollapsed.value = !usersCollapsed.value;
  writeSearchUsersCollapsed(usersCollapsed.value);
  // 收起后若首屏只有用户，滚动区域会失去滚动空间，需主动补一页后续结果。
  if (usersCollapsed.value && !resultGroups.value.others.length) void fetchTab(activeTab.value, true);
}

function resetTabStates() {
  tabStates.clear();
  searchTabs.value.forEach((tab) => ensureTabState(tab.key));
}

// 排序与问答类型只影响使用它们的页签，其它页签（用户/应用/数码等）已翻页的结果继续复用。
const filterDependentTabKeys = new Set(['all', 'feed', 'ask']);

function resetFilterDependentTabStates() {
  searchTabs.value.forEach((tab) => {
    if (filterDependentTabKeys.has(tab.key) || filterDependentTabKeys.has(tab.searchType)) tabStates.set(tab.key, newTabState());
  });
}

function syncActiveTab(requested: string) {
  if (isScopedSearch.value) {
    activeTab.value = 'feed';
    return;
  }
  activeTab.value = searchTabs.value.some((tab) => tab.key === requested) ? requested : (searchTabs.value[0]?.key || 'all');
}

async function loadSearchConfig() {
  if (isScopedSearch.value) {
    configuredSearchTabs.value = DEFAULT_SEARCH_TABS.filter((tab) => tab.searchType === 'feed');
    configLoaded = true;
    activeTab.value = 'feed';
    resetTabStates();
    if (queryStr.value) void fetchTab('feed');
    return;
  }
  try {
    const response = await CoolapkTauriAPI.getTabConfig();
    configuredSearchTabs.value = extractSearchTabs(response);
  } catch (error) {
    console.warn('加载搜索页签配置失败，使用协议默认页签', error);
    configuredSearchTabs.value = DEFAULT_SEARCH_TABS;
  } finally {
    configLoaded = true;
    syncActiveTab(String(route.query.tab || activeTab.value || 'all'));
    resetTabStates();
    if (queryStr.value) void fetchTab(activeTab.value);
  }
}

async function loadHotItems() {
  if (isScopedSearch.value) return;
  try {
    const response = await CoolapkTauriAPI.getHotSearches(false);
    hotItems.value = extractSearchEntities(response).filter((item) => !isSponsorSearchEntity(item)).filter((item) => item.entities?.length || getSearchEntityTitle(item));
  } catch (error) {
    console.warn('加载热门搜索失败', error);
  }
}

function responseFlag(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true';
}

async function fetchTab(tabKey: string, loadMore = false) {
  if (!queryStr.value) return;
  const scoped = isScopedSearch.value;
  const tab = scoped
    ? DEFAULT_SEARCH_TABS.find((item) => item.searchType === 'feed')
    : searchTabs.value.find((item) => item.key === tabKey) || DEFAULT_SEARCH_TABS.find((item) => item.key === tabKey);
  if (!tab) return;
  const state = ensureTabState(tab.key);
  if (loadMore && (state.loading || state.loadingMore || state.cursor.noMore)) return;
  if (!loadMore && state.loading) return;
  const requestVersion = ++state.requestVersion;
  const sequence = ++searchSequence;
  if (loadMore) state.loadingMore = true;
  else { state.loading = true; state.error = ''; }
  try {
    let requestedPage = loadMore ? state.cursor.page : 1;
    // 综合页的动态排序使用 feed 接口，结果仍保存在综合页，不改变页签。
    // “综合”排序等价于服务端实体搜索；只有选择实时/热度/评论/精确时才改用动态接口。
    const routeSort = readQueryString(route.query.sort);
    const searchType = tab.searchType === 'all' && routeSort && routeSort !== 'default' ? 'feed' : tab.searchType;
    const requestPage = () => CoolapkTauriAPI.searchByType({
      searchType,
      query: queryStr.value,
      page: requestedPage,
      firstItem: loadMore ? state.cursor.firstItem : '',
      lastItem: loadMore ? state.cursor.lastItem : '',
      pageType: scoped ? scopedPageType.value : searchType === 'feed' ? 'search' : '',
      pageParam: scoped ? scopedPageParam.value : '',
      feedType: searchType === 'ask' ? askFeedType.value : searchType === 'feed' ? 'all' : '',
      sort: searchType === 'ershou' ? secondHandSort.value : searchType === 'feed' ? resolveFeedSearchSort(feedSearchSort.value).sort : '',
      secondHandCity: searchType === 'ershou' ? secondHandCity.value : undefined,
      isStrict: searchType === 'feed' ? resolveFeedSearchSort(feedSearchSort.value).isStrict : 0,
    });
    let response: any = await requestPage();
    if (requestVersion !== state.requestVersion || sequence !== searchSequence) return;
    const extractRows = (result: unknown) => extractSearchEntities(result)
      .map((item) => normalizeSearchEntityForTab(item, tab.searchType))
      .filter((item) => !isSponsorSearchEntity(item));
    let rows = extractRows(response);
    // 官方 APK 首屏没有结果时仍会请求第二页，避免服务端空首页截断搜索结果。
    if (requestedPage === 1 && rows.length === 0) {
      requestedPage = 2;
      response = await requestPage();
      if (requestVersion !== state.requestVersion || sequence !== searchSequence) return;
      rows = extractRows(response);
    }
    // 翻页追加时才与旧列表去重，刷新首页时应以新结果替换旧列表。
    const existing = new Set(loadMore ? state.items.map(getSearchEntityIdentity) : []);
    const uniqueRows = rows.filter((item) => {
      const key = getSearchEntityIdentity(item);
      if (key && existing.has(key)) return false;
      if (key) existing.add(key);
      return true;
    });
    if (loadMore) state.items.push(...uniqueRows);
    else state.items = uniqueRows;
    const first = uniqueRows[0] ? getSearchEntityId(uniqueRows[0]) : '';
    const last = uniqueRows[uniqueRows.length - 1] ? getSearchEntityId(uniqueRows[uniqueRows.length - 1]) : '';
    const responseFirst = String(response?.firstItem ?? response?.first_item ?? response?.data?.firstItem ?? response?.data?.first_item ?? '').trim();
    const responseLast = String(response?.lastItem ?? response?.last_item ?? response?.data?.lastItem ?? response?.data?.last_item ?? '').trim();
    state.cursor = {
      page: requestedPage + 1,
      firstItem: responseFirst || first || state.cursor.firstItem,
      lastItem: responseLast || last || state.cursor.lastItem,
      noMore: responseFlag(response?.noMore ?? response?.data?.noMore) || rows.length === 0,
    };
    // 用户组收起且当前只有用户结果时继续翻页，避免整屏空白且无法触发滚动加载。
    if (tab.searchType === 'all' && !isScopedSearch.value && usersCollapsed.value && !state.cursor.noMore && state.items.every((item) => getSearchEntityKind(item) === 'user')) {
      const nextTabKey = tab.key;
      queueMicrotask(() => void fetchTab(nextTabKey, true));
    }
  } catch (error) {
    if (requestVersion === state.requestVersion) state.error = error instanceof Error ? error.message : String(error);
  } finally {
    if (requestVersion === state.requestVersion) { state.loading = false; state.loadingMore = false; }
  }
}

function onInputFocus() {
  showHistory.value = !searchQuery.value.trim();
  showSuggestions.value = !isScopedSearch.value && searchSuggestions.value.length > 0;
  // 输入框已有内容但联想被清空（清空后又聚焦等）时补一次联想，避免下拉永远不再出现。
  if (!isScopedSearch.value && searchQuery.value.trim() && !searchSuggestions.value.length) {
    if (suggestTimer) clearTimeout(suggestTimer);
    suggestTimer = null;
    void fetchSuggestions(searchQuery.value, suggestionSequence);
  }
}

function handleClickOutside(event: MouseEvent) {
  if (searchAreaRef.value && !searchAreaRef.value.contains(event.target as Node)) closeSearchDropdowns();
}

// 关闭时同时作废防抖任务和在途请求，避免旧响应再次打开弹层。
function closeSearchDropdowns() {
  if (suggestTimer) clearTimeout(suggestTimer);
  suggestTimer = null;
  suggestionSequence += 1;
  searchSuggestions.value = [];
  showSuggestions.value = false;
  showHistory.value = false;
}

function clearSearch() {
  searchQuery.value = '';
  closeSearchDropdowns();
  if (mobileLayout.value) {
    searchInputRef.value?.focus();
    showHistory.value = true;
    return;
  }
  // 清空后重新展开最近搜索，与聚焦空输入框时的下拉保持一致。
  showHistory.value = searchHistory.value.length > 0;
}

function handleSearchEnter(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  doSearch(searchQuery.value);
}

function selectHistory(value: string) {
  searchQuery.value = value;
  showHistory.value = false;
  doSearch(value);
}

function removeHistory(value: string) { removeSearchHistory(value); }
function clearHistory() { clearSearchHistory(); showHistory.value = false; }

// 与 Ctrl+K 面板一致：联想词有实体路由就直达详情，否则按关键词搜索；searchTab 联想按关键词+页签搜索。
function selectSuggestion(item: SearchEntity) {
  const searchTarget = getSearchEntitySearchTarget(item);
  if (searchTarget) {
    doSearch(searchTarget.keyword, searchTarget.searchType);
    return;
  }
  const entityRoute = getSearchEntityRoute(item);
  if (entityRoute && !entityRoute.startsWith('/search?')) {
    closeSearchDropdowns();
    void router.push(entityRoute);
    return;
  }
  const title = getSearchEntityTitle(item);
  if (title) doSearch(title);
}

// 同条件再按回车不会改变路由，watch 不触发；这里主动重置页签数据并重新搜索。
const SEARCH_ROUTE_QUERY_KEYS = ['q', 'tab', 'pageType', 'pageParam', 'feedType', 'sort', 'secondHandSort', 'secondHandCity'] as const;

function retainSecondHandFilters(query: Record<string, string>) {
  if (secondHandSort.value !== 'default') query.secondHandSort = secondHandSort.value;
  if (secondHandCity.value) query.secondHandCity = secondHandCity.value;
}

function searchRouteSignature(query: Record<string, string>): string {
  return JSON.stringify(SEARCH_ROUTE_QUERY_KEYS.map((key) => String(query[key] ?? '')));
}

function currentSearchRouteSignature(): string {
  const query: Record<string, string> = {};
  SEARCH_ROUTE_QUERY_KEYS.forEach((key) => { query[key] = readQueryString(route.query[key]); });
  return searchRouteSignature(query);
}

function doSearch(value: string, requestedSearchType = '') {
  const trimmed = value.trim();
  if (!trimmed) return;
  if (mobileLayout.value) searchInputRef.value?.blur();
  closeSearchDropdowns();
  addSearchHistory(trimmed);
  const query: Record<string, string> = { q: trimmed };
  if (isScopedSearch.value) {
    query.tab = 'feed';
    query.pageType = scopedPageType.value;
    query.pageParam = scopedPageParam.value;
  } else {
    const requestedTab = searchTabs.value.find((tab) => tab.key === requestedSearchType || tab.searchType === requestedSearchType);
    const targetTab = requestedTab?.key || (requestedSearchType && DEFAULT_SEARCH_TABS.some((tab) => tab.key === requestedSearchType) ? requestedSearchType : activeTab.value);
    query.tab = targetTab;
    const targetDefinition = searchTabs.value.find((tab) => tab.key === targetTab);
    if (targetDefinition?.searchType === 'ask' || targetTab === 'ask') query.feedType = askFeedType.value;
  }
  if (query.tab === 'feed' || (query.tab === 'all' && feedSearchSort.value !== 'default')) query.sort = feedSearchSort.value;
  if (!isScopedSearch.value) retainSecondHandFilters(query);
  if (searchRouteSignature(query) === currentSearchRouteSignature()) {
    resetTabStates();
    void fetchTab(activeTab.value);
    showToast('已按当前条件重新搜索', 'info');
    return;
  }
  void router.push({ path: '/search', query });
}

// 分类超出可见范围时，用鼠标滚轮横向浏览；保留触控板原生横滑。
function handleSearchTabsWheel(event: WheelEvent) {
  const tabs = event.currentTarget as HTMLElement;
  const maxScrollLeft = tabs.scrollWidth - tabs.clientWidth;
  if (event.ctrlKey || maxScrollLeft <= 0 || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
  const next = Math.max(0, Math.min(maxScrollLeft, tabs.scrollLeft + event.deltaY));
  if (next === tabs.scrollLeft) return;
  event.preventDefault();
  tabs.scrollLeft = next;
}

function switchTab(key: string) {
  if (isScopedSearch.value) return;
  if (activeTab.value === key) return;
  const nextQuery = pendingSearchValue();
  activeTab.value = key;
  const targetTab = searchTabs.value.find((tab) => tab.key === key);
  const query: Record<string, string> = { q: nextQuery, tab: key };
  if (targetTab?.searchType === 'ask' || key === 'ask') query.feedType = askFeedType.value;
  if (key === 'feed' || (key === 'all' && feedSearchSort.value !== 'default')) query.sort = feedSearchSort.value;
  retainSecondHandFilters(query);
  if (nextQuery && nextQuery !== queryStr.value) addSearchHistory(nextQuery);
  void router.push({ path: '/search', query });
}

// 页签、排序等切换动作应保留输入框里已经输入但尚未回车提交的关键词。
function pendingSearchValue(): string {
  return searchQuery.value.trim() || queryStr.value;
}

function removeEntity(id: string | number) {
  const state = ensureTabState(activeTab.value);
  state.items = state.items.filter((item) => String(getSearchEntityId(item)) !== String(id));
}

function getUserRelationUid(user: SearchEntity): string {
  return String(user.uid ?? user.userId ?? user.user_id ?? '');
}

function isUserFollowed(user: SearchEntity): boolean {
  const uid = getUserRelationUid(user);
  const cached = uid ? userRelations.getRelation(uid) : undefined;
  if (cached) return cached.isFollow;
  const value = user.follow ?? user.following;
  return value === true || value === 1 || value === '1' || value === 'true';
}

async function toggleFollow(user: SearchEntity) {
  const uid = getUserRelationUid(user);
  if (!uid) return;
  if (!authStore.isLoggedIn) { authStore.openLoginModal(); return; }
  const followed = isUserFollowed(user);
  // store 内部做乐观更新、并发去重与失败回滚 + toast，这里只同步列表实体字段兜底。
  const ok = await userRelations.toggle(uid, followed);
  if (ok) {
    user.follow = !followed;
    user.following = !followed;
  }
}

function handleScroll(event: Event) {
  const target = event.target as HTMLElement;
  if (target.scrollTop + target.clientHeight >= target.scrollHeight - 120) void fetchTab(activeTab.value, true);
}

async function fetchSuggestions(value: string, sequence: number) {
  if (isScopedSearch.value) return;
  const trimmed = value.trim();
  if (!trimmed) { searchSuggestions.value = []; return; }
  const rows = await fetchSearchSuggestions(trimmed);
  if (sequence !== suggestionSequence) return;
  searchSuggestions.value = rows;
  showSuggestions.value = rows.length > 0;
}

// 仅用户编辑触发联想，路由返回时恢复关键词不应遮挡已有结果。
function onSearchInput() {
  closeSearchDropdowns();
  const value = searchQuery.value;
  showHistory.value = !value.trim();
  if (isScopedSearch.value || !value.trim()) { searchSuggestions.value = []; showSuggestions.value = false; return; }
  const sequence = suggestionSequence;
  suggestTimer = setTimeout(() => void fetchSuggestions(value, sequence), 300);
}

let appliedSearchKey = '';
let appliedQueryKey = '';
let appliedFilterKey = '';
let appliedSecondHandFilterKey = '';
let searchPageActive = true;
watch(() => [
  route.path,
  readQueryString(route.query.q),
  readQueryString(route.query.tab),
  readQueryString(route.query.pageType),
  readQueryString(route.query.pageParam),
  readQueryString(route.query.feedType),
  readQueryString(route.query.sort),
  secondHandSort.value,
  secondHandCity.value,
], ([path, nextQuery, nextTab, , , nextFeedType, nextSort, nextSecondHandSort, nextSecondHandCity]) => {
  // 缓存页仍能收到全局路由变化；离开搜索、属于其它搜索范围及返回相同条件时不能清空结果和分页。
  if (path !== '/search' || !searchPageActive || (instanceScopeKey && instanceScopeKey !== getSearchPageScopeKey(route))) return;
  // 搜索词+范围、筛选（排序/问答类型）和页签分开记录：
  // 只切页签时保留各页签已加载的结果和分页；只改筛选时只重置受影响的页签。
  const queryKey = JSON.stringify([nextQuery, readQueryString(route.query.pageType), readQueryString(route.query.pageParam)]);
  const filterKey = JSON.stringify([nextFeedType, nextSort]);
  const secondHandFilterKey = JSON.stringify([nextSecondHandSort, nextSecondHandCity]);
  const routeKey = JSON.stringify([queryKey, filterKey, secondHandFilterKey, nextTab]);
  if (routeKey === appliedSearchKey) return;
  const queryChanged = queryKey !== appliedQueryKey;
  const filterChanged = filterKey !== appliedFilterKey;
  const secondHandFilterChanged = secondHandFilterKey !== appliedSecondHandFilterKey;
  appliedSearchKey = routeKey;
  appliedQueryKey = queryKey;
  appliedFilterKey = filterKey;
  appliedSecondHandFilterKey = secondHandFilterKey;
  const normalizedQuery = nextQuery;
  queryStr.value = normalizedQuery;
  searchQuery.value = normalizedQuery;
  askFeedType.value = normalizeAskFeedType(nextFeedType);
  feedSearchSort.value = normalizeFeedSearchSort(nextSort);
  if (isScopedSearch.value) {
    activeTab.value = 'feed';
  } else if (configLoaded) {
    syncActiveTab(nextTab || activeTab.value || 'all');
  }
  if (queryChanged) searchSequence += 1;
  closeSearchDropdowns();
  if (queryChanged) resetTabStates();
  else {
    if (filterChanged) resetFilterDependentTabStates();
    if (secondHandFilterChanged) searchTabs.value.filter(tab => tab.searchType === 'ershou').forEach(tab => tabStates.set(tab.key, newTabState()));
  }
  // 等页签配置就绪再发起首次搜索，避免初始化重置使空首页补查失效；
  // 仅切换页签时只在目标页签还没有数据（或被筛选重置）时补拉，已有数据的页签直接复用缓存。
  if (normalizedQuery && configLoaded && (queryChanged || !ensureTabState(activeTab.value).items.length)) void fetchTab(activeTab.value);
}, { immediate: true });

function bindGlobalListeners() {
  document.addEventListener('click', handleClickOutside);
}

function unbindGlobalListeners() {
  document.removeEventListener('click', handleClickOutside);
}

onMounted(() => {
  observeToolbarSpace();
  void loadSearchHistory();
  void loadHotItems();
  void loadSearchConfig();
});

onActivated(() => { searchPageActive = true; bindGlobalListeners(); observeToolbarSpace(); });
onDeactivated(() => {
  searchPageActive = false;
  closeSearchDropdowns();
  unbindGlobalListeners();
});
onUnmounted(() => {
  searchPageActive = false;
  stopObservingToolbarResize?.();
  stopObservingToolbarResize = undefined;
  closeSearchDropdowns();
  unbindGlobalListeners();
});

// 下拉仅刷新当前栏目，不切换筛选、路由或页面实例。
async function refreshMobilePage() { if (queryStr.value) await fetchTab(activeTab.value, false); else await loadHotItems(); }
</script>

<style scoped>
.search-page-layout { container-type: inline-size; container-name: search-layout; display: flex; width: 100%; height: 100%; overflow: hidden; }
.search-main-column { display: flex; flex: 1; flex-direction: column; min-width: 0; height: 100%; overflow: hidden; background: var(--surface); }
.search-toolbar-frame { position: relative; z-index: 2; display: grid; grid-template-rows: 1fr; flex: 0 0 auto; }
/* 让分类栏在工具栏内横向滚动，避免 Grid 按标签总宽度撑开。 */
.search-toolbar-clip { min-width: 0; min-height: 0; }
.search-toolbar { position: relative; z-index: 2; flex: 0 0 auto; background: var(--surface); border-bottom: 1px solid var(--border-light, rgba(0, 0, 0, .06)); }
.search-toolbar-content { display: flex; align-items: center; gap: 10px; padding: 14px 20px 12px; }
.search-input-area { position: relative; flex: 1; min-width: 0; margin: 0; }
.search-input-wrapper { display: flex; align-items: center; gap: 12px; height: 46px; box-sizing: border-box; padding: 0 16px; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; transition: border-color var(--duration-fast) var(--ease-default), box-shadow var(--duration-fast) var(--ease-default); }
.search-input-wrapper:focus-within { border-color: var(--brand-primary); box-shadow: 0 0 0 3px var(--brand-soft); }
.search-input-icon { color: var(--text-secondary); font-size: 15px; }
.search-field { flex: 1; min-width: 0; color: var(--text-primary); font-size: var(--font-size-sub); outline: none; }
.search-field::placeholder { color: var(--text-tertiary); }
.clear-btn { display: grid; place-items: center; width: 26px; height: 26px; color: var(--text-tertiary); background: transparent; border: 0; border-radius: 50%; cursor: pointer; }
.clear-btn:hover { color: var(--text-primary); background: var(--surface-hover); }
.search-header-button { display: grid; place-items: center; flex: 0 0 36px; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 8px; background: transparent; cursor: pointer; }
.search-header-button img { width: 20px; height: 20px; object-fit: contain; filter: brightness(0) invert(.35); }
:global([data-theme="dark"] .search-header-button img) { filter: brightness(0) invert(.75); }
.search-header-button:hover:not(:disabled) { background: var(--surface-hover); }
.search-header-button:disabled { opacity: .55; cursor: default; }
.suggestions-dropdown, .search-history-dropdown { position: absolute; top: calc(100% + 4px); right: 0; left: 0; z-index: 20; max-height: 260px; padding: 6px; overflow-y: auto; background: var(--surface-elevated); border: 1px solid var(--border); border-radius: var(--radius-control); box-shadow: var(--shadow-dialog); }
.suggestion-item, .search-history-item { display: flex; align-items: center; gap: 9px; width: 100%; padding: 9px; color: var(--text-secondary); text-align: left; background: transparent; border: 0; border-radius: var(--radius-xs); cursor: pointer; }
.suggestion-item:hover, .search-history-item:hover { color: var(--text-primary); background: var(--surface-hover); }
.suggestion-text, .search-history-item span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.suggestion-icon, .search-history-item > .far { color: var(--text-tertiary); }
.search-history-header { display: flex; justify-content: space-between; padding: 5px 9px 8px; color: var(--text-tertiary); font-size: var(--font-size-caption); }
.search-history-header button { color: var(--brand-primary); background: transparent; border: 0; cursor: pointer; }
.remove-history { padding: 3px; color: var(--text-tertiary); }
.remove-history:hover { color: var(--danger); }
.search-tabs { display: flex; gap: clamp(8px, 2vw, 24px); min-width: 0; padding: 0 20px; overflow-x: auto; scrollbar-width: none; }
.search-tabs::-webkit-scrollbar { display: none; }
.search-feed-sort { margin: 0; padding: 8px 20px; }
.search-tab-item { display: inline-flex; align-items: center; gap: 7px; position: relative; flex: 0 0 auto; min-height: 44px; padding: 0 8px; color: var(--text-secondary); font-size: var(--font-size-sub); font-weight: var(--font-weight-medium); white-space: nowrap; background: transparent; border: 0; cursor: pointer; }
.search-tab-item.active { color: var(--brand-primary); font-weight: var(--font-weight-bold); }
.search-tab-item.active::after { position: absolute; right: 8px; bottom: 0; left: 8px; height: 3px; content: ''; background: var(--brand-primary); border-radius: 3px 3px 0 0; }
.search-ask-filter { display: flex; gap: 8px; padding: 8px 20px 10px; overflow-x: auto; background: var(--surface); border-top: 1px solid var(--border-light, rgba(0, 0, 0, .06)); scrollbar-width: none; }
.search-ask-filter::-webkit-scrollbar { display: none; }
.search-ask-filter-item { display: inline-flex; align-items: center; gap: 6px; min-height: 30px; padding: 0 12px; color: var(--text-secondary); font-size: var(--font-size-caption); white-space: nowrap; background: transparent; border: 0; border-radius: 999px; cursor: pointer; }
.search-ask-filter-item.active { color: var(--brand-primary); font-weight: var(--font-weight-bold); background: var(--brand-soft); }
.search-second-hand-filter { display: flex; align-items: center; gap: 8px; padding: 8px 20px 10px; overflow-x: auto; background: var(--surface); border-top: 1px solid var(--border-light, rgba(0, 0, 0, .06)); scrollbar-width: none; }
.search-second-hand-filter::-webkit-scrollbar { display: none; }
.second-hand-sort-pills { display: inline-flex; align-items: center; gap: 4px; flex: 0 0 auto; }
.second-hand-pill { display: inline-flex; align-items: center; min-height: 30px; padding: 0 12px; color: var(--text-secondary); font: inherit; font-size: var(--font-size-caption); white-space: nowrap; background: transparent; border: 0; border-radius: 999px; cursor: pointer; transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default); }
.second-hand-pill:hover { color: var(--text-primary); background: var(--surface-hover); }
.second-hand-pill.active { color: var(--brand-primary); font-weight: var(--font-weight-bold); background: var(--brand-soft); }
.second-hand-filter-divider { width: 1px; height: 16px; flex: 0 0 1px; background: var(--border-light, var(--border)); }
.second-hand-city-pill { display: inline-flex; align-items: center; gap: 6px; flex: 0 0 auto; min-height: 30px; padding: 0 12px; border: 1px solid var(--border-light, var(--border)); border-radius: 999px; background: var(--surface); color: var(--text-secondary); font: inherit; font-size: var(--font-size-caption); font-weight: 500; white-space: nowrap; cursor: pointer; transition: border-color var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default); }
.second-hand-city-pill:hover:not(:disabled) { border-color: var(--border); color: var(--text-primary); background: var(--surface-hover); }
.second-hand-city-pill[aria-pressed='true'] { border-color: var(--brand-primary); color: var(--brand-primary); background: var(--brand-soft); font-weight: 600; }
.second-hand-city-pill:disabled { opacity: 0.65; cursor: progress; }
.second-hand-city-clear { font-size: 11px; opacity: 0.78; }
.search-scroll-container { flex: 1; min-height: 0; overflow-y: auto; background: var(--background-secondary); }
.search-results-section, .search-welcome { width: 100%; box-sizing: border-box; padding: 16px 20px 28px; }
.search-result-list { display: flex; flex-direction: column; gap: 12px; width: 100%; }
.loading-wrapper, .empty-wrapper { padding: var(--space-6) 0; text-align: center; }
.retry-button { margin-top: 10px; padding: 6px 14px; color: var(--brand-primary); background: var(--brand-soft); border: 0; border-radius: var(--radius-control); cursor: pointer; }
.search-user-group { display: flex; flex-direction: column; gap: 12px; }
.search-user-group-toggle { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 38px; box-sizing: border-box; padding: 0 14px; color: var(--text-secondary); font-size: var(--font-size-sub); font-weight: var(--font-weight-semibold); text-align: left; background: var(--surface); border: 1px solid var(--border-light, var(--border)); border-radius: var(--radius-control); cursor: pointer; transition: background var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default); }
.search-user-group-toggle:hover { color: var(--text-primary); background: var(--surface-hover); }
.search-user-group-icon { color: var(--brand-primary); }
.search-user-group-count { padding: 1px 7px; color: var(--brand-primary); font-size: var(--font-size-caption); background: var(--brand-soft); border-radius: 999px; }
.search-user-group-action { display: inline-flex; align-items: center; gap: 5px; margin-left: auto; color: var(--brand-primary); font-size: var(--font-size-caption); font-weight: var(--font-weight-medium); }
.search-user-group-list { display: flex; flex-direction: column; gap: 12px; }
.pagination-footer { padding: var(--space-4) 0; text-align: center; }
.no-more { color: var(--text-tertiary); font-size: var(--font-size-caption); }
.search-welcome { display: flex; flex-direction: column; gap: 12px; }
.search-welcome-hint { margin: 0 0 4px; padding: 0 2px; color: var(--text-secondary); font-size: var(--font-size-sub); }
@container search-layout (max-width: 640px) {
  .search-toolbar-content { padding: 14px 12px 10px; }
  .search-tabs { gap: 4px; padding: 0 12px; }
  .search-tab-item { min-height: 42px; padding: 0 7px; }
  .search-tab-item.active::after { right: 7px; left: 7px; }
  .search-ask-filter { padding: 8px 12px 10px; }
  .search-second-hand-filter { padding-inline: 12px; }
  .search-feed-sort { padding: 8px 12px; }
  .search-results-section, .search-welcome { padding: 12px 12px 24px; }
}
.is-mobile-search .search-main-column { position: relative; }
.is-mobile-search .search-toolbar-frame { position: absolute; top: 0; left: 0; right: 0; z-index: 20; display: block; }
.is-mobile-search .search-toolbar { padding-top: var(--mobile-window-controls-inset, 0px); will-change: transform; transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1); }
.is-mobile-search .search-toolbar-content { gap: 8px; padding: 6px 16px; }
.is-mobile-search .search-input-wrapper { height: 36px; gap: 0; padding: 0 2px; border: 0; border-radius: 8px; background: var(--surface-hover); }
.is-mobile-search .search-field { height: 100%; font-size: 14px; }
.is-mobile-search .clear-btn { display: none; }
.is-mobile-search .search-input-wrapper:focus-within .clear-btn { display: grid; }
/* 移动端搜索滚动容器始终预留顶部工具栏占位，收起/展开仅对绝对定位工具栏做纯 GPU transform 位移，彻底消除布局偏移。 */
.is-mobile-search .search-scroll-container { padding-top: var(--search-toolbar-space, calc(48px + var(--mobile-window-controls-inset, 0px))); scroll-padding-top: var(--search-toolbar-space, calc(48px + var(--mobile-window-controls-inset, 0px))); }
.search-toolbar-frame.is-collapsed { grid-template-rows: 0fr; pointer-events: none; }
.search-toolbar-frame.is-collapsed .search-toolbar-clip { overflow: hidden; }
.search-toolbar-frame.is-collapsed .search-toolbar { transform: translate3d(0, -100%, 0); }
@media (prefers-reduced-motion: reduce) {
  .is-mobile-search .search-toolbar { transition: none; }
}
</style>
