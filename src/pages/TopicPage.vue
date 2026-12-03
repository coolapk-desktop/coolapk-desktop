<template>
  <div v-pull-refresh="{ refresh: refreshMobilePage, disabled: headerLoading || feedsLoading }"
    ref="pageContainerRef"
    data-resource-scroll-root
    :data-reading-scroll="embedded ? '' : undefined"
    :class="['page-container', 'custom-scrollbar', { 'is-embedded': embedded, 'has-topic-publish': showTopicPublish && mobileLayout }]"
    @scroll.passive="handleScroll"
  >
    <!-- 1. 话题头部卡片 -->
    <div v-if="topicDetail && !isRatingView" class="topic-official-hero" :class="{ 'has-rating': ratingAvailable }" :style="{ '--topic-color': /^#[\da-f]{6}$/i.test(topicDetail.bgColor || '') ? topicDetail.bgColor : '#4a6263' }">
    <AppImage v-if="topicDetail.cover" :src="topicDetail.cover" fit="cover" image-class="topic-cover" />
    <div class="topic-header-card">
      <div class="header-content">
        <div class="topic-icon-wrapper">
          <AppImage
            v-if="topicLogo"
            :src="topicLogo"
            image-class="topic-icon"
            fit="cover"
            :alt="tag"
          />
          <div v-else class="topic-icon-fallback">
            <span class="hashtag">#</span>
          </div>
        </div>

        <div class="topic-info">
          <h2 class="topic-title">{{ tag }}</h2>
          <div class="topic-stats-text">
            <span>{{ formatNumber(viewCount) }}热度</span>
            <span class="dot">·</span>
            <span>{{ formatNumber(commentCount) }}讨论</span>
            <span class="dot">·</span>
            <button type="button" class="topic-followers-button" aria-label="查看话题关注者" @click="followersOpen = true"><span>{{ formatNumber(followerCount) }}关注</span><i class="fas fa-chevron-right topic-followers-chevron" aria-hidden="true"></i></button>
          </div>
        </div>

        <div class="topic-actions">
          <button v-if="privateTopicCard" type="button" class="topic-share-btn" aria-label="分享话题到私信" title="分享话题到私信" @click="openPrivateShare"><i class="far fa-envelope" aria-hidden="true"></i></button>
          <button v-if="showTopicPublish && !mobileLayout" class="topic-publish-inline" type="button" :aria-haspopup="publishRestricted ? undefined : 'dialog'" @click="openTopicPublish">
            {{ publishRestricted ? '申请发布权限' : '发布' }}
          </button>
          <button
            :class="['btn-follow', { followed: isFollowed }]"
            :disabled="followPending"
            :aria-pressed="isFollowed"
            @click="toggleFollow"
          >
            {{ isFollowed ? '已关注' : '关注' }}
          </button>
        </div>
      </div>

      <!-- 简介文案 -->
      <div v-if="cleanedDescription" class="topic-description">
        {{ cleanedDescription }}
      </div>
    </div>
    <TopicRatingSummary v-if="ratingAvailable" :detail="topicDetail" @detail="openRatings" />
    <NodeFollowersDialog v-if="followersOpen" kind="topic" :target="tag" @close="followersOpen = false" />
    <PrivateShareDialog v-if="privateShareOpen && privateTopicCard" :open="true" title="分享话题到私信" :link="'https://www.coolapk.com' + privateTopicCard.url" :card="privateTopicCard" @close="privateShareOpen = false" />
    </div>

    <!-- 保留「正在加载话题概况...」大白框转圈 -->
    <div v-else-if="headerLoading" class="topic-header-card skeleton-header">
      <LoadingState text="正在加载话题概况..." />
    </div>

    <div v-if="!isRatingView && (topicTabs.length > 1 || isDiscussionTab(activeTopicTab))" class="topic-sticky-controls" :inert="readingNavigationHidden || undefined" :aria-hidden="readingNavigationHidden || undefined">
      <!-- APK 话题页由 tabList 下发栏目，展示方式与设备页 Tab 保持一致。 -->
      <div v-if="topicTabs.length > 1" class="topic-sub-tabs custom-scrollbar">
        <button
          v-for="tab in topicTabs"
          :key="tab.key"
          :class="['topic-tab-item', { active: activeTopicTabKey === tab.key }]"
          type="button"
          @click="changeTopicTab(tab.key)"
        >
          <span>{{ tab.label }}</span>
          <span v-if="activeTopicTabKey === tab.key" class="tab-line"></span>
        </button>
      </div>

      <!-- 4. 排序筛选与搜索工具条 -->
      <EntityFilterBar
        glass
        v-if="isDiscussionTab(activeTopicTab)"
        v-model:sort="currentSort"
        v-model:search-keyword="searchKeyword"
        :sort-options="sortOptions"
        :search-sort-options="FEED_SEARCH_SORT_OPTIONS"
        :feed-type="searchFeedType"
        :feed-type-options="TOPIC_FEED_TYPE_OPTIONS"
        show-feed-type
        :show-search="!searchInToolbar || Boolean(searchKeyword.trim())"
        :target-title="tag"
        scope-type="tag"
        :scope-param="tag"
        :auto-navigate-search="false"
        @change="changeSort"
        @search="handleTopicSearch"
        @clear="handleTopicClear"
        @change-feed-type="handleTopicFeedTypeChange"
      />
    </div>

    <button v-if="!isRatingView && activeTopicTab?.kind === 'rating' && Number(topicDetail?.allow_rate) === 0" class="topic-single-rating" type="button" @click="showToast('暂未开放点评', 'info')"><span><i class="fas fa-chart-column"></i> 点击星星评分</span><span class="single-rating-stars"><i v-for="n in 5" :key="n" class="fas fa-star"></i><i class="fas fa-chevron-right"></i></span></button>
    <div v-if="!isRatingView && activeTopicTab?.kind === 'rating'" class="topic-rating-toolbar"><span>排序规则</span><div><button v-for="option in sortOptions" :key="option.key" type="button" :aria-pressed="currentSort === option.key" @click="changeSort(option.key)">{{ option.label }}</button></div></div>
    <!-- 5. Feed 动态列表加载中转圈 -->
    <TopicRatingPanel ref="mobileRatingPanel" v-if="isRatingView" :key="String(topicDetail.id)" :detail="topicDetail" />
    <div v-else-if="feedsLoading && page === 1" class="loading-wrapper">
      <LoadingState :text="loadingText" />
    </div>

    <!-- 仅在请求彻底完成且确实无数据时才展示空状态，绝不提前闪现 -->
    <div v-else-if="!feedsLoading && topicFeeds.length === 0" class="empty-wrapper">
      <EmptyState :title="emptyStateTitle" />
    </div>

    <div v-else class="feed-list">
      <template v-for="(item, index) in topicFeeds" :key="topicItemKey(item, index)">
        <FeedCard
          v-if="isTopicFeedItem(item)"
          :feed="item"
          :class="{ 'is-active-feed': String(item.id) === String(currentActiveFeedId) }"
          :highlight-keyword="searchKeyword"
          :disable-inline-comments="disableInlineComments"
          @open-comment="handleFeedCardClick(item)"
          @deleted="handleFeedDeleted"
        />
        <TopicMyRatingCard v-else-if="isMyRatingItem(item)" :entity="item" :detail="topicDetail || {}" />
        <DiscoveryEntityCard v-else :entity="item" @open="openTopicEntity" />
      </template>

      <div class="pagination-footer">
        <LoadingState v-if="feedsLoading && page > 1" text="加载更多中..." />
        <div v-else-if="noMore" class="no-more">没有更多动态了</div>
      </div>
    </div>

    <button v-if="showTopicPublish && mobileLayout" class="topic-publish-fab" type="button" :inert="readingNavigationHidden || undefined" :aria-hidden="readingNavigationHidden || undefined" :aria-label="publishRestricted ? '申请发布权限' : '发布'" :aria-haspopup="publishRestricted ? undefined : 'dialog'" @click="openTopicPublish">
      <i :class="publishRestricted ? 'fas fa-file-circle-check' : 'fas fa-plus'" aria-hidden="true"></i>
    </button>

    <PublishOptionSheet :is-open="topicPublishOpen && showTopicPublish" title="话题发布" :presentation="mobileLayout ? 'bottom' : 'page'" hide-header @close="topicPublishOpen = false">
      <div class="topic-publish-options">
        <button type="button" @click="composeTopicPost('feed')"><span class="topic-publish-icon feed-icon"><i class="fas fa-pen" aria-hidden="true"></i></span>动态</button>
        <button type="button" @click="composeTopicPost('article')"><span class="topic-publish-icon article-icon"><i class="far fa-newspaper" aria-hidden="true"></i></span>图文</button>
      </div>
    </PublishOptionSheet>
  </div>
</template>

<script setup lang="ts">
import PrivateShareDialog from '../components/feed/PrivateShareDialog.vue';
import { parsePrivateFeedCard } from '../utils/privateFeedCard';
import { vPullRefresh } from '../directives/pullRefresh';
import { ref, computed, onMounted, onActivated, onDeactivated, nextTick, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { CoolapkTauriAPI } from '../api/coolapk';
import { useAppStore } from '../stores/app';
import { useAuthStore } from '../stores/auth';
import { useSettingsStore } from '../stores/settings';
import { useMobileLayout } from '../composables/useOfficialMobileFeedDetail';
import type { TopicPublishContext } from '../types/publish';
import FeedCard from '../components/feed/FeedCard.vue';
import DiscoveryEntityCard from '../components/discovery/DiscoveryEntityCard.vue';
import AppImage from '../components/common/AppImage.vue';
import NodeFollowersDialog from '../components/user/NodeFollowersDialog.vue';
import LoadingState from '../components/common/LoadingState.vue';
import EmptyState from '../components/common/EmptyState.vue';
import EntityFilterBar from '../components/common/EntityFilterBar.vue';
import PublishOptionSheet from '../components/overlays/PublishOptionSheet.vue';
import TopicRatingPanel from '../components/topic/TopicRatingPanel.vue';
const mobileRatingPanel = ref<InstanceType<typeof TopicRatingPanel> | null>(null);
import TopicRatingSummary from '../components/topic/TopicRatingSummary.vue';
import TopicMyRatingCard from '../components/topic/TopicMyRatingCard.vue';
import { hasTopicRating } from '../utils/topicRating';
import { showToast } from '../utils/toast';
import { normalizeCoolapkPageRoute, normalizeCoolapkRoute } from '../utils/coolapkRoute';
import { resolveDiscoveryRoute } from '../utils/discovery';
import {
  FEED_SEARCH_SORT_OPTIONS,
  TOPIC_FEED_TYPE_OPTIONS,
  resolveFeedSearchSort,
} from '../utils/coolapkFeedSearch';

const props = withDefaults(
  defineProps<{
    tagParam?: string;
    embedded?: boolean;
    activeFeedId?: string | number;
    disableInlineComments?: boolean;
    searchInToolbar?: boolean;
    readingNavigationHidden?: boolean;
  }>(),
  {
    tagParam: '',
    embedded: false,
    activeFeedId: '',
    disableInlineComments: false,
  }
);

const emit = defineEmits<{
  (e: 'select-feed', feed: any): void;
}>();

interface TopicSortOption {
  key: string;
  label: string;
  listType: string;
  url: string;
}

interface TopicTab {
  key: string;
  label: string;
  pageName: string;
  url: string;
  subTitle: string;
  kind: 'discussion' | 'device' | 'feature' | 'rating' | 'generic';
}

const route = useRoute();
const router = useRouter();
const appStore = useAppStore();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();
const mobileLayout = useMobileLayout();
function decodeTopicTag(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

// 固定当前缓存页面的话题参数，返回时恢复原页面实例。
const tag = ref(props.tagParam || decodeTopicTag((route?.params?.tag as string) || ''));
const followersOpen = ref(false);
const privateShareOpen = ref(false);
const privateTopicCard = computed(() => parsePrivateFeedCard({ type: 'topic', url: '/t/' + encodeURIComponent(tag.value), pic: topicLogo.value, title: tag.value, sub_title: '酷安话题' }));
watch(tag, () => { followersOpen.value = false; privateShareOpen.value = false; });

function openPrivateShare() {
  if (!authStore.isLoggedIn) { authStore.openLoginModal(); return; }
  privateShareOpen.value = true;
}

const currentActiveFeedId = computed(() => props.activeFeedId);

function handleFeedCardClick(item: any) {
  emit('select-feed', item);
}

watch(
  () => props.tagParam,
  (newTag) => {
    if (newTag && newTag !== tag.value) {
      tag.value = newTag;
      page.value = 1;
      topicFeeds.value = [];
      noMore.value = false;
      void initializeTopic();
    }
  }
);

const topicDetail = ref<any>(null);
const ratingAvailable = computed(() => hasTopicRating(topicDetail.value)
  || (Boolean(topicDetail.value?.id) && topicTabs.value.some(tab => tab.kind === 'rating')));
const isRatingView = computed(() => Boolean(topicDetail.value?.id) && route.query.ratingDetail === '1');
const headerLoading = ref(true);
const topicPublishOpen = ref(false);
const showTopicPublish = computed(() => !headerLoading.value && !isRatingView.value && Boolean(topicDetail.value?.id));
const publishRestricted = computed(() => Number(topicDetail.value?.publishLimit ?? topicDetail.value?.publish_limit) === 1);
watch(showTopicPublish, (visible) => { if (!visible) topicPublishOpen.value = false; });
onDeactivated(() => { topicPublishOpen.value = false; followersOpen.value = false; privateShareOpen.value = false; });

function openTopicPublish() {
  if (publishRestricted.value) {
    const url = new URL('https://m.coolapk.com/mp/tag/PublishApplyTips');
    url.searchParams.set('title', topicDetail.value.title || tag.value);
    void router.push({ path: '/external', query: { url: url.href } });
    return;
  }
  topicPublishOpen.value = true;
}

function composeTopicPost(mode: TopicPublishContext['mode']) {
  topicPublishOpen.value = false;
  if (!showTopicPublish.value || publishRestricted.value) return;
  if (!authStore.isLoggedIn) { authStore.openLoginModal(); return; }
  const detail = topicDetail.value;
  // APK 的机型话题使用 phone，普通话题使用 tag，发布请求均携带话题 ID。
  appStore.openPublish('', { mode, target: {
    id: String(detail.id), title: detail.title || tag.value, logo: topicLogo.value,
    type: Number(detail.tagType ?? detail.tag_type) === 1 ? 'phone' : 'tag',
  } });
}
const topicTabs = ref<TopicTab[]>([]);
const activeTopicTabKey = ref('feed');
const searchKeyword = ref('');
const searchFeedType = ref('all');

const topicFeeds = ref<any[]>([]);

function handleFeedDeleted(id: string | number) {
  topicFeeds.value = topicFeeds.value.filter((f: any) => String(f.id) !== String(id));
}
const feedsLoading = ref(true);
const page = ref(1);
const noMore = ref(false);
const isFollowed = ref(false);
const followPending = ref(false);

const currentSort = ref<string>(settingsStore.settings.topicDiscussionDefaultSortMode);
const FALLBACK_SORT_OPTIONS: TopicSortOption[] = [
  { key: 'default', label: '默认', listType: '', url: '' },
  { key: 'latest', label: '最新', listType: 'dateline_desc', url: '' },
  { key: 'hot', label: '热度', listType: 'popular', url: '' },
];
const sortOptions = ref<TopicSortOption[]>([...FALLBACK_SORT_OPTIONS]);
let feedRequestId = 0;
let headerRequestId = 0;

function findTopicSortOption(sortKey: string, options = sortOptions.value): TopicSortOption | undefined {
  const exact = options.find((option) => option.key === sortKey);
  if (exact) return exact;
  if (sortKey === 'latest' || sortKey === 'latest-reply') return options.find((option) => option.listType === 'dateline_desc');
  if (sortKey === 'hot') return options.find((option) => option.listType === 'popular');
  if (sortKey === 'default') return options.find((option) => !option.listType);
  return undefined;
}

const activeTopicTab = computed(() => {
  return topicTabs.value.find((tab) => tab.key === activeTopicTabKey.value) || topicTabs.value[0] || null;
});

const loadingText = computed(() => {
  const tab = activeTopicTab.value;
  if (!tab || tab.kind === 'discussion') return '正在获取话题动态...';
  return `正在获取${tab.label}...`;
});

const emptyStateTitle = computed(() => {
  const tab = activeTopicTab.value;
  if (!tab || tab.kind === 'discussion') return '暂无相关话题动态';
  if (tab.kind === 'rating') return '暂无评分';
  return `暂无${tab.label || '相关内容'}`;
});

const topicLogo = computed(() => {
  if (!topicDetail.value) return '';
  return topicDetail.value.logo || topicDetail.value.pic || topicDetail.value.cover || topicDetail.value.icon || '';
});

const followerCount = computed(() => {
  if (!topicDetail.value) return 0;
  return topicDetail.value.follower_num || topicDetail.value.follownum || topicDetail.value.follow_num || 0;
});

const commentCount = computed(() => {
  if (!topicDetail.value) return 0;
  return topicDetail.value.commentnum || topicDetail.value.discuss_num || topicDetail.value.replynum || 0;
});

const viewCount = computed(() => {
  if (!topicDetail.value) return 0;
  return topicDetail.value.view_num || topicDetail.value.hot_num || topicDetail.value.click || 0;
});

const cleanedDescription = computed(() => {
  const desc = String(topicDetail.value?.description || topicDetail.value?.intro || '').trim();
  if (desc.includes('禁发红包') || desc.includes('必封') || desc.includes('人头车')) return '';
  return desc;
});

function formatNumber(num: number | string) {
  const n = Number(num);
  if (isNaN(n) || n <= 0) return '0';
  if (n >= 10000) return (n / 10000).toFixed(1) + '万';
  if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
  return n.toString();
}

function readFollowedState(detail: any) {
  const userAction = detail?.userAction || detail?.user_action;
  const value = userAction?.follow ?? detail?.followed ?? detail?.isFollowed ?? detail?.is_follow ?? detail?.follow;
  return value === true || Number(value) === 1;
}

function readQueryParameter(rawUrl: unknown, name: string): string {
  const raw = String(rawUrl || '').trim();
  if (!raw) return '';
  const candidates = [raw];
  const hashIndex = raw.indexOf('#');
  if (hashIndex >= 0) candidates.push(raw.slice(hashIndex + 1));
  for (const candidate of candidates) {
    const queryIndex = candidate.indexOf('?');
    if (queryIndex < 0) continue;
    const value = new URLSearchParams(candidate.slice(queryIndex + 1)).get(name);
    if (value) return value;
  }
  return '';
}

function normalizeSortKey(label: string, listType: string, index: number): string {
  if (listType === 'hot' || listType === 'popular' || /热度|热门/.test(label)) return 'hot';
  if (listType === 'dateline_desc' || /最新回复/.test(label)) return 'latest-reply';
  if (listType === 'lastupdate_desc' || /最新/.test(label)) return 'latest';
  if (!listType && /默认|综合/.test(label)) return 'default';
  return `sort-${index}`;
}

function normalizeSortOptions(rawOptions: unknown): TopicSortOption[] {
  if (!Array.isArray(rawOptions)) return [];
  return rawOptions
    .map((rawOption: any, index): TopicSortOption => {
      const label = String(rawOption?.title || rawOption?.name || '').trim();
      const url = String(rawOption?.url || rawOption?.link || rawOption?.requestArg || rawOption?.request_arg || '').trim();
      const listType = readQueryParameter(url, 'listType') || (
        /最新回复|最新/.test(label) ? 'dateline_desc' : /热度|热门/.test(label) ? 'popular' : ''
      );
      return { key: normalizeSortKey(label, listType, index), label, listType, url };
    })
    .filter((option) => option.label.length > 0);
}

function applyServerSortOptions(response: any) {
  const serverOptions = normalizeSortOptions(response?.sortOptions);
  if (serverOptions.length === 0) return;
  sortOptions.value = serverOptions;
  currentSort.value = findTopicSortOption(currentSort.value, serverOptions)?.key
    || findTopicSortOption(settingsStore.settings.topicDiscussionDefaultSortMode, serverOptions)?.key
    || serverOptions[0].key;
}

function topicTabKind(pageName: string, label: string, url: string): TopicTab['kind'] {
  const text = `${pageName} ${label} ${url}`.toLowerCase();
  if (/评分|点评|beta|rating|score/.test(text)) return 'rating';
  if (/新特性|特性|feature|changelog|更新日志/.test(text)) return 'feature';
  if (/机型|设备|device|model/.test(text)) return 'device';
  if (/讨论|discussion|tagfeed|feed/.test(text)) return 'discussion';
  return 'generic';
}

function defaultTopicTab(): TopicTab {
  return { key: 'feed', label: '讨论', pageName: 'feed', url: '', subTitle: '', kind: 'discussion' };
}

function normalizeTopicTabs(detail: any): TopicTab[] {
  const tabSource = detail?.tabList || detail?.tabApiList || detail?.tab_list || detail?.tab_api_list || detail?.tabs || detail?.pages;
  const rawTabs = Array.isArray(tabSource)
    ? tabSource
    : Array.isArray(tabSource?.data)
      ? tabSource.data
      : Array.isArray(tabSource?.entities)
        ? tabSource.entities
        : [];
  if (!Array.isArray(rawTabs)) {
    return [defaultTopicTab()];
  }
  const seen = new Set<string>();
  const tabs = rawTabs.map((rawTab: any, index: number): TopicTab | null => {
    const item = typeof rawTab === 'string' ? { title: rawTab } : rawTab || {};
    const pageName = String(item.pageName || item.page_name || item.page || item.type || item.kind || '').trim();
    const label = String(item.title || item.name || item.label || item.tabTitle || item.tab_title || pageName || '').trim();
    const url = String(item.url || item.link || item.pageUrl || item.page_url || item.apiUrl || item.api_url || item.requestArg || item.request_arg || item.requestUrl || item.request_url || item.targetUrl || item.target_url || item.api || '').trim();
    const visible = item.page_visibility !== 0 && item.page_visibility !== '0' && item.page_visibility !== false
      && item.pageVisibility !== 0 && item.pageVisibility !== '0' && item.pageVisibility !== false
      && item.visibility !== 0 && item.visibility !== '0' && item.visibility !== false
      && item.status !== 0 && item.status !== '0' && item.status !== false
      && item.hidden !== true && item.hide !== true && item.isShow !== false && item.is_show !== false
      && item.visible !== false && item.enabled !== false;
    if (!visible || !label) return null;
    const baseKey = pageName || url || `tab-${index}`;
    const key = seen.has(baseKey) ? `${baseKey}-${index}` : baseKey;
    seen.add(key);
    const kind = topicTabKind(pageName, label, url);
    return {
      key,
      label,
      pageName,
      url,
      subTitle: String(item.subTitle || item.sub_title || item.subtitle || '').trim(),
      kind,
    };
  }).filter((tab): tab is TopicTab => tab !== null);
  return tabs.length > 0 ? tabs : [defaultTopicTab()];
}

function applyTopicTabs(detail: any) {
  const tabs = normalizeTopicTabs(detail);
  if (hasTopicRating(detail) && !tabs.some(tab => tab.kind === 'rating')) {
    tabs.push({ key: 'rating', label: '点评', pageName: 'rating', url: '', subTitle: '', kind: 'rating' });
  }
  const selected = String(detail?.selectedTab || detail?.selected_tab || '').trim();
  const selectedTab = tabs.find((tab) => tab.key === selected || tab.pageName === selected || tab.url === selected || tab.label === selected);
  topicTabs.value = tabs;
  activeTopicTabKey.value = selectedTab?.key || tabs[0]?.key || 'feed';
}

function openRatings() {
  void router.push({ path: route.path, query: { ...route.query, ratingDetail: '1' } });
}

function sortedTopicTabUrl(tab: TopicTab, listType: string): string {
  const url = getTopicTabUrl(tab);
  if (tab.kind !== 'rating') return url;
  const value = encodeURIComponent(listType);
  return /([?&])listType=[^&]*/.test(url)
    ? url.replace(/([?&])listType=[^&]*/, `$1listType=${value}`)
    : `${url}${url.includes('?') ? '&' : '?'}listType=${value}`;
}

function isDiscussionTab(tab: TopicTab | null): boolean {
  if (!tab) return true;
  return tab.kind === 'discussion';
}

function getTopicTabUrl(tab: TopicTab): string {
  const rawUrl = tab.url.trim();
  if (rawUrl) {
    if (rawUrl.startsWith('/v6/')) return rawUrl;
    if (rawUrl.startsWith('#')) return rawUrl;
    if (rawUrl.startsWith('/')) return `#${rawUrl}`;
    if (rawUrl.startsWith('topic/') || rawUrl.startsWith('feed/')) return `#/${rawUrl}`;
    return rawUrl;
  }
  const type = tab.pageName || 'feed';
  return `#/topic/tagFeedList?tag=${encodeURIComponent(tag.value)}&type=${encodeURIComponent(type)}`;
}

// APK 的机型列表是页面数据接口，不是 topic/deviceFeedList 动态接口。
function usesDeviceFeedList(tab: TopicTab): boolean {
  return tab.kind === 'device' && !/\/product\/tagProductList(?:[?#]|$)/i.test(getTopicTabUrl(tab));
}

function readFeedCursor(feed: any): string {
  const value = feed?.id ?? feed?.feedId ?? feed?.feed_id ?? feed?.entityId ?? '';
  return value === null || value === undefined ? '' : String(value);
}

function isTopicFeedItem(item: any): boolean {
  if (!item || typeof item !== 'object') return false;
  const type = String(item.entityType || item.entity_type || item.entityTemplate || item.entity_template || '').toLowerCase();
  return ['feed', 'feed_reply', 'feedreply', 'article', 'news'].includes(type) || type.startsWith('feed_') || Boolean(item.message || item.message_raw_output || item.username || item.userInfo || item.user_info);
}

function isMyRatingItem(item: any): boolean {
  return activeTopicTab.value?.kind === 'rating' && [item?.entityType, item?.entity_type, item?.entityTemplate, item?.entity_template]
    .some(type => String(type || '').toLowerCase() === 'singleratingcard');
}

function isTopicDisplayItem(item: any): boolean {
  if (!item || typeof item !== 'object') return false;
  return Boolean(item.title || item.description || item.subTitle || item.sub_title || item.message || item.pic || item.logo || item.cover || item.url);
}

function appendTopicRows(value: any, output: any[]): void {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  // 讨论与点评的排序卡片已由顶部排序栏呈现，不能再展开成列表入口。
  const hasSortToolbar = isDiscussionTab(activeTopicTab.value) || activeTopicTab.value?.kind === 'rating';
  if (hasSortToolbar && [value.entityTemplate, value.entity_template, value.entityType, value.entity_type].some(type => String(type || '').toLowerCase() === 'sortselectcard')) return;
  const isFeed = isTopicFeedItem(value);
  if (!isFeed) {
    const nested = value.feed || value.ratingFeed || value.rating_feed;
    if (nested && typeof nested === 'object') {
      appendTopicRows(nested, output);
      return;
    }
    if (Array.isArray(value.entities)) {
      value.entities.forEach((child: any) => appendTopicRows(child, output));
      if (value.entities.length > 0) return;
    }
  }
  if (isFeed || isTopicDisplayItem(value)) output.push(value);
}

function extractTopicRows(response: any): any[] {
  const data = response?.data;
  const rows = Array.isArray(data)
    ? data
    : Array.isArray(data?.rows)
      ? data.rows
      : Array.isArray(data?.entities)
        ? data.entities
        : Array.isArray(response?.rows)
          ? response.rows
          : [];
  const output: any[] = [];
  rows.forEach((row: any) => appendTopicRows(row, output));
  // 原生端会提前展开排序卡片；按服务端排序项的标题和地址识别这些条目，避免依赖已丢失的卡片类型。
  const hasSortToolbar = isDiscussionTab(activeTopicTab.value) || activeTopicTab.value?.kind === 'rating';
  const serverSortOptions = hasSortToolbar ? normalizeSortOptions(response?.sortOptions) : [];
  return output.filter(item => isTopicFeedItem(item) || !serverSortOptions.some(option => option.url
    && String(item.url || '').trim() === option.url && String(item.title || '').trim() === option.label));
}

function topicItemKey(item: any, index: number): string {
  const value = item?.id ?? item?.entityId ?? item?.feedId ?? item?.feed_id ?? item?.url;
  return value === undefined || value === null || String(value).trim() === ''
    ? `${item?.entityType || item?.entityTemplate || 'topic'}-${index}`
    : String(value);
}

function openTopicEntity(entity: any) {
  const routeInfo = resolveDiscoveryRoute(entity);
  if (!routeInfo) return;
  if (routeInfo.kind === 'web') {
    void CoolapkTauriAPI.openUrl(routeInfo.target, 'internal');
    return;
  }
  const pageRoute = normalizeCoolapkPageRoute(routeInfo.target);
  if (pageRoute) {
    const pageUrl = new URL(pageRoute, 'https://www.coolapk.com');
    void router.push({ path: '/page', query: { url: pageUrl.searchParams.get('url') || '', title: routeInfo.title || '' } });
    return;
  }
  const nativeRoute = normalizeCoolapkRoute(routeInfo.target);
  if (nativeRoute) {
    void router.push(nativeRoute);
  } else if (routeInfo.target.startsWith('/')) {
    void router.push(routeInfo.target);
  }
}

async function fetchTopicHeader() {
  const requestedTag = tag.value;
  if (!requestedTag) return;
  const requestId = ++headerRequestId;
  headerLoading.value = true;
  try {
    const res = await CoolapkTauriAPI.getTopicDetail(requestedTag);
    if (requestId !== headerRequestId) return;
    if (res && res.data) {
      let detail = res.data;
      if (normalizeTopicTabs(detail).length <= 1) {
        const legacyRes = await CoolapkTauriAPI.getTopicDetailV7(requestedTag).catch(() => null);
        if (requestId !== headerRequestId) return;
        const legacyDetail = legacyRes?.data;
        if (legacyDetail && normalizeTopicTabs(legacyDetail).length > normalizeTopicTabs(detail).length) {
          detail = { ...legacyDetail, ...detail, tabList: legacyDetail.tabList || legacyDetail.tabApiList };
        }
      }
      topicDetail.value = detail;
      isFollowed.value = readFollowedState(detail);
      applyTopicTabs(detail);
    } else {
      topicDetail.value = {
        title: tag.value,
        description: '',
        follownum: 0,
        commentnum: 0,
        view_num: 0,
      };
      isFollowed.value = false;
      applyTopicTabs(null);
    }
  } catch (err) {
    if (requestId !== headerRequestId) return;
    topicDetail.value = {
      title: tag.value,
      description: '',
      follownum: 0,
      commentnum: 0,
      view_num: 0,
    };
    isFollowed.value = false;
    applyTopicTabs(null);
  } finally {
    if (requestId === headerRequestId) headerLoading.value = false;
  }
}

async function fetchFeeds(isLoadMore = false) {
  if (isRatingView.value) { feedRequestId++; feedsLoading.value = false; return; }
  if (!tag.value || (isLoadMore && (feedsLoading.value || noMore.value))) return;

  const requestId = ++feedRequestId;
  feedsLoading.value = true;
  try {
    const sortOption = findTopicSortOption(currentSort.value) || FALLBACK_SORT_OPTIONS[0];
    const firstItem = isLoadMore && topicFeeds.value.length > 0 ? readFeedCursor(topicFeeds.value[0]) : '';
    const lastItem = isLoadMore && topicFeeds.value.length > 0 ? readFeedCursor(topicFeeds.value[topicFeeds.value.length - 1]) : '';
    const tab = activeTopicTab.value;
    const kw = searchKeyword.value.trim();

    let res: any;
    if (kw) {
      const searchSort = resolveFeedSearchSort(currentSort.value);
      res = await CoolapkTauriAPI.searchByType({
        searchType: 'feed',
        query: kw,
        page: page.value,
        firstItem,
        lastItem,
        pageType: 'tag',
        pageParam: tag.value,
        feedType: searchFeedType.value,
        sort: searchSort.sort,
        isStrict: searchSort.isStrict,
      });
    } else {
      res = !tab || isDiscussionTab(tab)
        ? await CoolapkTauriAPI.getTopicFeeds(tag.value, page.value, {
          listType: sortOption.listType,
          firstItem,
          lastItem,
          blockStatus: 1,
        })
        : usesDeviceFeedList(tab)
          ? await CoolapkTauriAPI.getDeviceFeedList(tag.value, page.value, { firstItem, lastItem })
        : await CoolapkTauriAPI.getTopicTabData({
          url: sortedTopicTabUrl(tab, sortOption.listType),
          title: tab.label,
          subTitle: tab.subTitle,
          page: page.value,
          firstItem,
          lastItem,
          pageContext: JSON.stringify({ source: 'desktop-topic', tag: tag.value, tab: tab.pageName || tab.key }),
        });
    }

    if (requestId !== feedRequestId) return;
    if (!kw) applyServerSortOptions(res);
    const newFeeds = extractTopicRows(res);
    
    if (newFeeds.length === 0) {
      noMore.value = true;
    } else {
      const existingKeys = new Set(topicFeeds.value.map((item, index) => topicItemKey(item, index)));
      const itemsToAdd = isLoadMore
        ? newFeeds.filter((item, index) => {
          const key = topicItemKey(item, index);
          if (existingKeys.has(key)) return false;
          existingKeys.add(key);
          return true;
        })
        : newFeeds;
      if (isLoadMore) {
        topicFeeds.value.push(...itemsToAdd);
      } else {
        topicFeeds.value = itemsToAdd;
        const firstFeed = itemsToAdd.find((item) => isTopicFeedItem(item));
        if (firstFeed) {
          emit('select-feed', firstFeed);
        }
      }
      page.value++;
      if (itemsToAdd.length === 0) noMore.value = true;
    }
  } catch (err) {
    if (requestId === feedRequestId) console.warn('获取话题动态失败', err);
  } finally {
    if (requestId === feedRequestId) feedsLoading.value = false;
  }
}

function handleTopicSearch(payload: { keyword: string }) {
  const keyword = payload.keyword.trim();
  if (!FEED_SEARCH_SORT_OPTIONS.some((option) => option.key === currentSort.value)) {
    currentSort.value = 'default';
  }
  searchKeyword.value = keyword;
  if (!keyword) searchFeedType.value = 'all';
  page.value = 1;
  noMore.value = false;
  topicFeeds.value = [];
  void fetchFeeds(false);
}

function handleTopicClear() {
  searchKeyword.value = '';
  currentSort.value = findTopicSortOption(settingsStore.settings.topicDiscussionDefaultSortMode)?.key
    || settingsStore.settings.topicDiscussionDefaultSortMode;
  searchFeedType.value = 'all';
  page.value = 1;
  noMore.value = false;
  topicFeeds.value = [];
  void fetchFeeds(false);
}

function handleTopicFeedTypeChange(feedType: string) {
  searchFeedType.value = feedType;
  if (!searchKeyword.value.trim()) return;
  page.value = 1;
  noMore.value = false;
  topicFeeds.value = [];
  void fetchFeeds(false);
}


function changeSort(sortKey: string) {
  currentSort.value = sortKey;
  page.value = 1;
  noMore.value = false;
  topicFeeds.value = [];
  void fetchFeeds(false);
}

function changeTopicTab(tabKey: string) {
  if (activeTopicTabKey.value === tabKey) return;
  activeTopicTabKey.value = tabKey;
  searchFeedType.value = 'all';
  sortOptions.value = [...FALLBACK_SORT_OPTIONS];
  currentSort.value = isDiscussionTab(activeTopicTab.value) ? settingsStore.settings.topicDiscussionDefaultSortMode : 'default';
  page.value = 1;
  noMore.value = false;
  topicFeeds.value = [];
  void fetchFeeds(false);
}

watch(isRatingView, async () => { await nextTick(); if (pageContainerRef.value) pageContainerRef.value.scrollTop = 0; });
watch(() => settingsStore.settings.topicDiscussionDefaultSortMode, (sortMode) => {
  if (!isDiscussionTab(activeTopicTab.value)) return;
  const nextSort = findTopicSortOption(sortMode)?.key || sortMode;
  if (currentSort.value === nextSort) return;
  currentSort.value = nextSort;
  if (!topicDetail.value) return;
  page.value = 1;
  noMore.value = false;
  topicFeeds.value = [];
  void fetchFeeds(false);
});

const pageContainerRef = ref<HTMLElement | null>(null);
let savedScrollTop = 0;

function handleScroll(e: Event) {
  const target = e.target as HTMLElement;
  savedScrollTop = target.scrollTop;
  if (isRatingView.value || feedsLoading.value || noMore.value) return;
  const { scrollTop, clientHeight, scrollHeight } = target;
  if (scrollTop + clientHeight >= scrollHeight - 300) {
    fetchFeeds(true);
  }
}

onActivated(() => {
  if (pageContainerRef.value && savedScrollTop > 0) {
    nextTick(() => {
      if (pageContainerRef.value) {
        pageContainerRef.value.scrollTop = savedScrollTop;
      }
    });
  }
});

async function toggleFollow() {
  if (followPending.value) return;
  if (!authStore.isLoggedIn) {
    authStore.openLoginModal();
    return;
  }
  const target = !isFollowed.value;
  const previous = isFollowed.value;
  isFollowed.value = target;
  followPending.value = true;
  try {
    if (target) {
      await CoolapkTauriAPI.followTag(tag.value);
    } else {
      await CoolapkTauriAPI.unfollowTag(tag.value);
    }
    if (topicDetail.value) {
      const userAction = topicDetail.value.userAction || topicDetail.value.user_action || {};
      topicDetail.value = { ...topicDetail.value, userAction: { ...userAction, follow: target ? 1 : 0 } };
    }
  } catch (err) {
    isFollowed.value = previous;
    console.warn(target ? '关注话题失败' : '取消关注失败', err);
    showToast(target ? '关注话题失败' : '取消关注失败', 'error');
  } finally {
    followPending.value = false;
  }
}

function focusSearch() {
  const kw = searchKeyword.value.trim();
  if (!tag.value) return;
  const query: Record<string, string> = {
    tab: 'feed',
    pageType: 'tag',
    pageParam: tag.value,
  };
  if (kw) query.q = kw;
  void router.push({ path: '/search', query });
}

defineExpose({ focusSearch });

async function initializeTopic() {
  await fetchTopicHeader();
  await fetchFeeds(false);
}

onMounted(() => {
  void initializeTopic();
});

// 下拉更新当前详情与当前栏目，保留筛选和排序。
async function refreshMobilePage() { page.value = 1; noMore.value = false; await fetchTopicHeader(); if (isRatingView.value) await mobileRatingPanel.value?.refresh?.(); else await fetchFeeds(false); }
</script>

<style scoped>
.topic-official-hero { flex: 0 0 auto; }
/* 封面按横幅铺满并居中裁切，限制首屏占用，避免完整缩图在两侧留下大块空白。 */
.topic-official-hero :deep(.topic-cover) { height: 240px; max-height: 30vh; min-height: 0; width: 100%; overflow: hidden; border-radius: 12px; margin-bottom: -28px; background: var(--topic-color); }
.topic-official-hero :deep(.topic-cover img) { width: 100%; height: 100%; object-fit: cover; object-position: center; }
@media(min-width:721px){
  .topic-official-hero.has-rating { background: var(--topic-color); border-radius: 12px; overflow: hidden; padding: 0 16px 4px; }
  .topic-official-hero.has-rating :deep(.topic-cover) { width: calc(100% + 32px); margin: 0 -16px -24px; border-radius: 0; }
  .topic-official-hero.has-rating .topic-header-card { position: relative; margin-bottom: 12px; background: color-mix(in srgb, var(--topic-color) 88%, black); border: 0; color: white; }
  /* 简介有独立的主题底色，不跟随头部标题使用白字。 */
  .topic-official-hero.has-rating .topic-title,.topic-official-hero.has-rating .topic-stats-text { color: #fffc; }
  .topic-official-hero.has-rating .topic-share-btn { border-color: rgba(255, 255, 255, 0.28); background: rgba(255, 255, 255, 0.14); color: #fff; }
  .topic-official-hero.has-rating .topic-share-btn:hover { background: rgba(255, 255, 255, 0.24); border-color: rgba(255, 255, 255, 0.45); color: #fff; }
  .topic-official-hero.has-rating :deep(.topic-official-summary) { background: #0002; color: white; }
  .topic-official-hero.has-rating :deep(.topic-official-summary header button),.topic-official-hero.has-rating :deep(.topic-official-summary .score small),.topic-official-hero.has-rating :deep(.topic-official-summary .dimensions > div),.topic-official-hero.has-rating :deep(.topic-official-summary footer) { color: #fffc; }
  .topic-official-hero.has-rating :deep(.topic-official-summary .dimensions b) { background: #ffffff15; }
  .topic-official-hero.has-rating :deep(.topic-official-summary footer) { border-color: #ffffff15; }
}
.topic-single-rating { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 16px; border: 0; border-radius: 12px; background: var(--surface); color: var(--text-primary); font: inherit; cursor: pointer; }.topic-single-rating > span:first-child { display: flex; align-items: center; gap: 12px; }.single-rating-stars { display: flex; gap: 4px; color: var(--text-disabled); }
.topic-rating-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 14px; }.topic-rating-toolbar > div { display: flex; padding: 2px; background: var(--background-secondary); border-radius: 20px; }.topic-rating-toolbar button { border: 0; background: transparent; color: var(--text-secondary); font: inherit; padding: 6px 12px; border-radius: 20px; cursor: pointer; }.topic-rating-toolbar button[aria-pressed="true"] { color: var(--text-primary); background: var(--surface); }
@media(max-width:720px){
  .topic-official-hero { margin: -14px -16px 0; padding: 0 12px 12px; background: var(--topic-color); }
  .topic-official-hero :deep(.topic-cover) { height: 160px; max-height: 24vh; margin: 0 -12px -40px; width: calc(100% + 24px); border-radius: 0; }
  .topic-official-hero .topic-header-card { position: relative; background: color-mix(in srgb, var(--topic-color) 88%, black); color: white; border: 0; margin-bottom: 12px; }
  .topic-official-hero .topic-title,.topic-official-hero .topic-stats-text { color: #fffc; }
  .topic-official-hero .topic-share-btn { border-color: rgba(255, 255, 255, 0.28); background: rgba(255, 255, 255, 0.14); color: #fff; }
  .topic-official-hero .topic-share-btn:hover { background: rgba(255, 255, 255, 0.24); border-color: rgba(255, 255, 255, 0.45); color: #fff; }
  .topic-official-hero .topic-icon-wrapper { width: 56px; height: 56px; }
  .topic-official-hero .header-content { gap: 10px; }
  .topic-official-hero .btn-follow { padding: 6px 14px; }
  .topic-sticky-controls { border-radius: 0 0 16px 16px; margin: 0 -16px; }
  /* 页面从状态栏后方开始滚动，首屏话题背景延伸到顶端，吸顶栏目停在操作栏下方。 */
  .page-container:not(.is-embedded) { padding-top: calc(var(--topic-page-top-space) + var(--mobile-glass-topbar-space, 0px)); scroll-padding-top: calc(var(--mobile-glass-topbar-space, 0px) + 104px); }
  .page-container:not(.is-embedded) .topic-official-hero { margin-top: calc(-1 * (var(--topic-page-top-space) + var(--mobile-glass-topbar-space, 0px))); padding-top: var(--mobile-glass-topbar-space, 0px); }
  .topic-sub-tabs { border-radius: 12px 12px 0 0; box-shadow: none; justify-content: space-around; gap: 0; border: 0; }
}
.topic-rating-entry { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; width: 100%; margin-top: 16px; padding: 12px 0 0; border: 0; border-top: 1px solid var(--border-light); background: transparent; color: var(--text-secondary); font: inherit; font-size: 13px; text-align: left; cursor: pointer; }
.topic-rating-entry > i, .topic-rating-entry strong { color: #ef8b13; }
.topic-rating-entry > span:last-child { margin-left: auto; color: var(--brand-primary); }
.page-container {
  --topic-page-top-space: 14px;
  --topic-page-side-space: 16px;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  flex: 1 1 0;
  height: 100%;
  overflow-y: auto;
  padding: var(--topic-page-top-space) var(--topic-page-side-space);
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  box-sizing: border-box;
}

.page-container.is-embedded {
  --topic-page-top-space: 8px;
  --topic-page-side-space: 12px;
  /* 聚合页标题条浮在上方，正文首屏避让，吸顶后与标题条共用玻璃背景。 */
  padding-top: calc(var(--topic-page-top-space) + var(--topic-hub-topbar-space, 0px));
  scroll-padding-top: calc(var(--topic-hub-topbar-space, 0px) + 104px);
}

/* 1. 话题 Header */
.topic-header-card {
  background-color: var(--surface);
  border-radius: 12px;
  border: 1px solid var(--border);
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.header-content {
  display: flex;
  align-items: center;
  gap: 14px;
}

.topic-icon-wrapper {
  width: 60px;
  height: 60px;
  border-radius: 12px;
  overflow: hidden;
  flex-shrink: 0;
  border: 1px solid var(--border);
  background-color: var(--background);
}

.topic-icon-fallback {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(135deg, rgba(16, 185, 129, 0.1), rgba(16, 185, 129, 0.25));
  font-size: 26px;
  font-weight: bold;
  color: var(--brand-primary);
}

.topic-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.topic-title {
  font-size: 18px;
  font-weight: 800;
  color: var(--text-primary);
  margin: 0;
  overflow-wrap: anywhere;
}

.topic-stats-text {
  font-size: 12px;
  color: var(--text-tertiary);
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px 6px;
}
.topic-stats-text > span {
  white-space: nowrap;
}
.topic-followers-button { display: inline-flex; align-items: center; gap: 4px; border: 0; border-radius: var(--radius-pill); background: transparent; color: inherit; font: inherit; white-space: nowrap; padding: 2px 7px; margin-left: -4px; cursor: pointer; transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default); }
.topic-followers-button:hover { background: var(--surface-hover); color: var(--brand-primary); }
.topic-followers-button:focus-visible { outline: 2px solid var(--brand-primary); outline-offset: 1px; }
.topic-followers-chevron { font-size: 9px; opacity: 0.72; }

.dot {
  opacity: 0.5;
}

.topic-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.topic-share-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  padding: 0;
  flex-shrink: 0;
  border: 1px solid var(--border);
  border-radius: 50%;
  background: var(--surface);
  color: var(--text-secondary);
  font-size: 14px;
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-default), border-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}
.topic-share-btn:hover {
  border-color: var(--brand-primary);
  background: var(--brand-soft, rgba(15, 157, 88, 0.1));
  color: var(--brand-primary);
}
.topic-share-btn:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: 2px;
}
.topic-publish-inline {
  border: 1px solid currentColor;
  border-radius: 18px;
  padding: 6px 14px;
  background: transparent;
  color: inherit;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
}
.topic-publish-inline:hover { background: color-mix(in srgb, currentColor 9%, transparent); }
.topic-publish-fab {
  position: fixed;
  right: calc(16px + env(safe-area-inset-right, 0px));
  bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  z-index: 21;
  display: grid;
  place-items: center;
  width: 52px;
  height: 52px;
  border-radius: 50%;
  background: var(--brand-primary);
  color: #fff;
  font-size: 21px;
  box-shadow: 0 3px 12px rgb(0 0 0 / 22%);
}
.page-container.has-topic-publish { padding-bottom: calc(76px + env(safe-area-inset-bottom, 0px)); }
.topic-publish-options { display: grid; grid-template-columns: repeat(2, minmax(0, 88px)); justify-content: center; gap: 8px; padding: 12px 0 16px; }
.topic-publish-options button { display: grid; justify-items: center; gap: 6px; min-height: 48px; color: var(--text-primary); font: inherit; font-size: 14px; }
.topic-publish-icon { display: grid; place-items: center; width: 54px; height: 54px; border-radius: 50%; color: #fff; font-size: 22px; }
.topic-publish-icon.feed-icon { background: #4caf50; }
.topic-publish-icon.article-icon { background: #00bcd4; }

.btn-follow {
  padding: 6px 18px;
  border-radius: 18px;
  background: var(--brand-primary, #10b981);
  color: #ffffff;
  border: none;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.2s ease, color 0.2s ease, opacity 0.2s ease;
}

.btn-follow.followed {
  background: var(--background-secondary);
  color: var(--text-secondary);
}

.btn-follow:disabled {
  opacity: 0.65;
  cursor: wait;
}

.topic-description {
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.5;
  background-color: var(--background);
  padding: 10px 12px;
  border-radius: 8px;
}

.topic-sub-link-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: var(--background-secondary, #f8fafc);
  padding: 10px 12px;
  border-radius: 8px;
  cursor: pointer;
  font-size: 13px;
}

.sub-link-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.sub-badge {
  color: var(--brand-primary);
  font-size: 12px;
  font-weight: 600;
}

.sub-title {
  font-weight: 600;
  color: var(--text-primary);
}

.arrow-icon {
  font-size: 12px;
  color: var(--text-tertiary);
}

/* 2. Sub-Tabs 分类栏 */
.topic-sticky-controls {
  /* 整块工具栏共用一个玻璃表面，内部间隙也经过模糊，不让正文从缝隙直接透出。 */
  --topic-glass-tint: color-mix(in srgb, var(--surface) 45%, transparent);
  --topic-glass-edge: rgba(255, 255, 255, .65);
  position: sticky;
  /* 吸顶位置抵消滚动容器的顶部内边距，避免与上方标题栏之间露出正文。 */
  top: calc(-1 * var(--topic-page-top-space, 14px));
  z-index: 20;
  display: flex;
  flex-direction: column;
  gap: 0;
  padding: 0 12px 8px;
  background: var(--topic-glass-tint);
  border-radius: 0 0 16px 16px;
  box-shadow: 0 6px 18px #0000000a, inset 0 -1px 0 var(--topic-glass-edge);
  -webkit-backdrop-filter: blur(24px) saturate(165%);
  backdrop-filter: blur(24px) saturate(165%);
}

.topic-sticky-controls .topic-sub-tabs {
  display: flex;
  align-items: center;
  gap: 20px;
  background: transparent;
  border: 0;
  border-radius: 0;
  padding: 0 16px;
  height: 48px;
  min-height: 48px;
  flex: 0 0 48px;
  overflow-x: auto;
  user-select: none;
  scrollbar-width: none;
  box-shadow: none;
  box-sizing: border-box;
}

.topic-sub-tabs::-webkit-scrollbar {
  display: none;
}

.topic-tab-item {
  isolation: isolate;
  position: relative;
  border: none;
  background: transparent;
  font-size: 15px;
  font-weight: 500;
  color: var(--text-secondary);
  cursor: pointer;
  padding: 0 4px;
  height: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
  flex-shrink: 0;
  transition: color 0.15s ease;
}

.topic-tab-item:hover {
  color: var(--text-primary);
}

.topic-tab-item.active {
  color: var(--text-primary);
  font-weight: 700;
  font-size: 16px;
}
/* 与首页栏目一致，选中项只使用加粗文字和下方指示线，不添加彩色胶囊。 */
:global([data-theme="dark"] .topic-sticky-controls) { --topic-glass-tint: color-mix(in srgb, var(--surface) 65%, transparent); --topic-glass-edge: rgba(255, 255, 255, .18); }
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) { .topic-sticky-controls { background: var(--surface); } }
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) { .topic-sticky-controls { background: var(--surface); -webkit-backdrop-filter: none; backdrop-filter: none; } }

.tab-line {
  position: absolute;
  bottom: 4px;
  left: 50%;
  transform: translateX(-50%);
  width: 22px;
  height: 3.5px;
  background: linear-gradient(90deg, #10b981 0%, #059669 100%);
  border-radius: 4px;
  box-shadow: 0 2px 6px rgba(16, 185, 129, 0.4);
}

/* 3. 优惠券 Banner */
.coupon-live-banner {
  background: #fdf2f8;
  border: 1px solid #fbcfe8;
  border-radius: 10px;
  padding: 10px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  cursor: pointer;
  color: #be185d;
  font-size: 13px;
}

.highlight {
  color: #db2777;
  font-weight: 700;
}

.feed-list {
  display: flex;
  flex-direction: column;
  gap: 0;
}

.feed-list :deep(.feed-card) {
  margin-bottom: 8px;
  cursor: pointer;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.feed-list :deep(.feed-card.is-active-feed) {
  border-color: var(--brand-primary, #10b981) !important;
  box-shadow: 0 0 0 1.5px var(--brand-primary, #10b981), 0 4px 14px rgba(16, 185, 129, 0.12) !important;
}

.pagination-footer {
  padding: 16px 0;
  text-align: center;
}

.no-more {
  color: var(--text-tertiary);
  font-size: 12px;
}
@media(max-width:720px){
  .topic-sticky-controls { border-radius: 0 0 16px 16px; margin: 0 -16px; }
  .topic-sub-tabs { border-radius: 12px 12px 0 0; box-shadow: none; justify-content: space-around; gap: 0; border: 0; }
  .feed-list :deep(.rating-dimensions-row) { background: transparent; padding: 0; gap: 6px 10px; }
  .feed-list :deep(.sub-stars),.feed-list :deep(.sub-description) { display: none; }
  .feed-list :deep(.sub-score)::after { content: '☆'; font-size: 14px; }
  .feed-list :deep(.star-rating-stars i) { display: grid; place-items: center; width: 16px; height: 16px; border-radius: 3px; background: var(--border); color: white; font-size: 10px; }
  .feed-list :deep(.star-rating-stars i.active) { background: #ffb900; }
}

/* 聚合页的标题栏已提供上下文，栏目、排序和搜索只保留一层吸顶表面。 */
.is-embedded .topic-sticky-controls {
  margin-inline: calc(-1 * var(--topic-page-side-space));
  padding: 0 var(--topic-page-side-space);
  border-radius: 0;
  box-shadow: inset 0 -1px 0 var(--border-light);
}
.is-embedded .topic-sticky-controls .topic-sub-tabs {
  height: 38px;
  min-height: 38px;
  flex: 0 0 38px;
  justify-content: flex-start;
  gap: 12px;
  padding: 0;
}
.is-embedded .topic-tab-item { min-width: 44px; font-size: 14px; }
.is-embedded .topic-tab-item.active { font-size: 14px; }
.is-embedded .topic-sticky-controls :deep(.entity-filter-bar) { padding: 2px 0; }
.is-embedded .topic-sticky-controls :deep(.filter-options) { padding-inline: 0; }
@media (min-width: 768px) {
  .is-embedded .topic-sticky-controls { flex-flow: row wrap; align-items: center; column-gap: 16px; }
  .is-embedded .topic-sticky-controls .topic-sub-tabs { flex-basis: auto; min-width: 0; max-width: 100%; }
  .is-embedded .topic-sticky-controls :deep(.entity-filter-container) { flex: 1 1 320px; width: auto; }
}
</style>
