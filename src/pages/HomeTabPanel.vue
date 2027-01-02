<template>
  <div class="home-page-layout" :class="{ 'has-follow-subchannels': isFollowingTab && followSubChannels.length > 0, 'center-home-sections': settingsStore.settings.centerHomeSections }">
    <div ref="mainFeedColumnRef" class="main-feed-column">
      <div v-if="!props.embedded" class="feed-toolbar-row">
        <FeedTabs
          v-model:active-key="activeTab"
          :tabs="orderedDynamicTabs"
          :manager-tabs="visibleServerTabs"
          @tab-order-updated="handleTabOrderUpdated"
          :active-sub-tab-key="activeFollowSubChannelKey"
          @select-sub-tab="handleHomeSubChannelSelected"
        />
        <FeedLayoutToggle v-model="feedLayout" />
      </div>

      <!-- APK ConfigPage 动态下发的关注子栏目。 -->
      <div v-if="isFollowingTab && followSubChannels.length" class="follow-subchannel-bar">
        <div
          ref="followSubChannelsContainer"
          class="follow-subchannel-list custom-scrollbar"
          data-discovery-horizontal-scroll
          aria-label="关注筛选"
          @wheel.passive="handleFollowSubChannelsWheel"
        >
          <button
            v-for="channel in followSubChannels"
            :key="channel.key"
            type="button"
            :class="['follow-subchannel-item', { active: isFollowSubChannelSelected(channel) }]"
            :title="channel.subTitle || channel.title"
            @click="selectFollowSubChannel(channel)"
          >
            <span>{{ channel.title }}</span>
          </button>
        </div>
        <button v-if="updatedFollowUsers?.available && updatedFollowUsers.collapsed" type="button" class="follow-updates-expand" aria-label="展开最近更新酷友" title="展开最近更新酷友" @click="updatedFollowUsers.expand()"><i class="fas fa-chevron-down" aria-hidden="true"></i></button>
      </div>

      <div v-pull-refresh="{ refresh: refreshMobilePage, disabled: loading || loadingMore || isPrefetching || !props.selected }"
        ref="feedScrollContainer"
        data-resource-scroll-root
        class="feed-scroll-container custom-scrollbar"
        @scroll.passive="handleScroll"
        @load.capture="scheduleFeedEndCheck"
        @wheel="handleFeedHorizontalWheel"
        @pointerdown="handleFeedPointerDown"
        @click.capture="handleFeedClickCapture"
      >
        <UpdatedFollowUsers ref="updatedFollowUsers" v-if="isFollowingTab && (!selectedFollowSubChannel || isDefaultFollowSubChannel(selectedFollowSubChannel))" :feeds="followingUpdateFeeds" />
        <!-- 1. 头条 Tab 专属：服务端要闻与动态子栏目 -->
        <div v-if="isHeadlineTab && settingsStore.settings.showHeadlineQuickLinks && headlineSubChannels.length" class="headline-header-section">
          <!-- APK ConfigPage.rawEntities 动态下发的头条子栏目 -->
          <div
            ref="subChannelsContainer"
            class="quick-icons-grid custom-scrollbar"
            data-discovery-horizontal-scroll
            :style="{ '--headline-columns': headlineGridColumns }"
            @scroll.passive="updateHeadlinePage"
            @wheel.passive="handleSubChannelsWheel"
          >
            <div v-for="(channels, pageIndex) in headlineGridPages" :key="pageIndex" class="headline-icon-page">
            <button
              v-for="channel in channels"
              :key="channel.key"
              type="button"
              :class="['icon-btn-item', { selected: isSubChannelSelected(channel) }]"
              :title="isSubChannelSelected(channel) ? `已选中 ${channel.title}（再次点击可取消）` : channel.title"
              @click="openHeadlineSubChannel(channel)"
            >
              <span class="icon-circle">
                <AppImage
                  v-if="channel.logo && !failedHeadlineSubChannelLogos.has(channel.key)"
                  :src="channel.logo"
                  fit="contain"
                  image-class="headline-sub-channel-logo"
                  @error="markHeadlineSubChannelLogoFailed(channel.key)"
                />
                <i v-else :class="channel.icon"></i>
              </span>
              <span class="channel-title">{{ channel.title }}</span>
            </button>
            </div>
          </div>
          <div v-if="headlineGridPages.length > 1" class="headline-page-indicator" aria-label="快捷入口分页">
            <button v-for="(_, pageIndex) in headlineGridPages" :key="pageIndex" type="button" :class="{ active: headlinePage === pageIndex }" :aria-label="`第 ${pageIndex + 1} 页`" :aria-current="headlinePage === pageIndex ? 'page' : undefined" @click="scrollHeadlinePage(pageIndex)"></button>
          </div>
          <div v-if="selectedHeadlineSubChannelUrl && headlineNestedSubChannels.length" data-discovery-horizontal-scroll class="headline-nested-tabs" role="tablist" aria-label="头条子栏目">
            <button
              v-for="channel in headlineNestedSubChannels"
              :key="channel.key"
              type="button"
              :class="['headline-nested-tab', { active: selectedHeadlineNestedSubChannelUrl === channel.url }]"
              @click="openHeadlineNestedSubChannel(channel)"
            >
              {{ channel.title }}
            </button>
          </div>
        </div>

        <!-- APK 热榜首页：榜单入口、热点话题与热搜均使用服务端实体。 -->
        <div v-if="isHotTab" class="hot-header-section">
          <!-- 5 大榜单金刚组 -->
          <div class="hot-ranks-row">
            <button
              v-for="(rank, index) in hotRanks"
              :key="getEntityKey(rank, index)"
              type="button"
              class="rank-action-item"
              @click="openPageEntity(rank)"
            >
              <AppImage v-if="rank.pic" :src="getSmallIcon(rank.pic)" class="rank-official-icon" fit="contain" />
              <span v-else class="rank-icon-bg bg-orange"><i class="fas fa-chart-line"></i></span>
              <span>{{ rank.title }}</span>
            </button>
          </div>

          <section v-for="(card, index) in hotTopicCards" :key="getEntityKey(card, index)" class="hot-topics">
            <header v-if="card.title" class="hot-topics-header"><span>{{ card.title }}</span><button v-if="card.url" type="button" aria-label="更多热点资讯" @click="openHotHeaderEntity(card)">更多 <i class="fas fa-chevron-right" aria-hidden="true"></i></button></header>
            <div class="hot-topics-grid">
              <button v-for="(topic, topicIndex) in card.entities" :key="getEntityKey(topic, topicIndex)" type="button" class="hot-topic" :title="topic.title" @click="openHotHeaderEntity(topic)">
                <AppImage v-if="getEntityImage(topic)" :src="getSmallIcon(getEntityImage(topic))" class="hot-topic-icon" fit="cover" />
                <span class="hot-topic-title">{{ topic.title }}</span>
              </button>
            </div>
          </section>
          <div v-if="hotSearches.length" data-discovery-horizontal-scroll class="hot-search-chips custom-scrollbar">
            <button
              v-for="(keyword, idx) in hotSearches"
              :key="idx"
              class="chip-btn"
              @click="openHotHeaderEntity(keyword)"
            >
              {{ keyword.title }}
            </button>
          </div>
        </div>

        <!-- SelectorLinkViewHolder：默认 selectedTab，点击替换当前列表，分类栏按 cardFixedToTop 吸顶。 -->
        <div v-if="isHotTab && hotChannels.length" ref="hotChannelTabsRef" class="hot-channel-tabs custom-scrollbar" role="tablist" aria-label="热榜分类" :class="{ 'is-fixed': hotChannelsFixed }">
          <button v-for="channel in hotChannels" :key="channel.url" type="button" role="tab" :aria-selected="selectedHotChannelUrl === channel.url" :class="['hot-channel-tab', { active: selectedHotChannelUrl === channel.url }]" @click="selectHotChannel(channel)">{{ channel.title }}</button>
        </div>

        <!-- 3. 快讯 Tab 专属：酷安快讯 Banner -->
        <div v-if="isNewsTab" class="express-banner">
          <div class="express-banner-content">
            <div class="banner-title"><i class="fas fa-bolt"></i> 酷安快讯</div>
            <div class="banner-sub">每日科技新鲜事 · 7x24小时不间断更新</div>
          </div>
        </div>

        <!-- 看看号 Tab 专属：看看号卡片网格 -->
        <div v-if="isDyhTab && loading && feeds.length === 0" class="skeleton-padding">
          <FeedSkeleton :count="4" />
        </div>

        <div v-else-if="isDyhTab && feeds.length === 0 && !loading" class="empty-padding">
          <EmptyState title="暂无看看号" />
        </div>

        <div v-if="isDyhTab && !loading" class="dyh-tab-grid">
          <div
            v-for="item in feeds"
            :key="item.id"
            class="dyh-tab-card"
            @click="openDyh(item.id)"
          >
            <AppImage v-if="item.logo" :src="item.logo" fit="cover" image-class="dyh-tab-logo" />
            <div v-else class="dyh-tab-logo-fallback"><i class="fas fa-building-columns"></i></div>
            <div class="dyh-tab-info">
              <strong class="dyh-tab-name">{{ item.title || item.dyhName }}</strong>
              <span class="dyh-tab-desc">{{ item.description }}</span>
              <span class="dyh-tab-follow"><i class="fas fa-user-plus"></i> {{ formatDyhCount(item.follownum) }} 关注</span>
            </div>
            <i class="fas fa-chevron-right dyh-tab-arrow"></i>
          </div>
          <div v-if="loadingMore" class="loading-more">
            <LoadingState text="加载更多看看号..." />
          </div>
          <div v-else-if="noMore && feeds.length > 0" class="dyh-tab-no-more">没有更多看看号了</div>
        </div>

        <!-- 选机中心子栏目专属：直接内嵌展示选机页面 -->
        <ProductSelectorPage v-if="isProductSelectorActive" />

        <!-- 服务端页面实体栏目：新机/直播返回的是卡片与实体，不能按动态流清洗和渲染 -->
        <div v-else-if="isPageEntityTab && loading && pageEntities.length === 0" class="skeleton-padding">
          <DiscoverySkeleton />
        </div>

        <div v-else-if="isPageEntityTab && error && pageEntities.length === 0" class="error-padding">
          <ErrorState :title="errorTitle || '加载页面内容失败'" :message="error" @retry="loadFeeds(true)" />
        </div>

        <div v-else-if="isPageEntityTab && pageEntities.length === 0" class="empty-padding">
          <EmptyState title="暂无内容" />
        </div>

        <div v-else-if="isPageEntityTab" class="home-page-entity-list">
          <DiscoveryEntityCard
            v-for="(entity, index) in pageEntities"
            :key="getEntityKey(entity, index)"
            :entity="entity"
            @open="openPageEntity"
          />
          <div v-if="loadingMore" class="loading-more">
            <LoadingState text="加载更多..." />
          </div>
          <div v-else-if="noMore" class="page-entity-no-more">没有更多内容了</div>
        </div>

        <!-- 动态列表与 Loading/Error/Empty 状态 -->
        <div v-else-if="!isDyhTab && loading && feeds.length === 0" class="skeleton-padding">
          <FeedSkeleton :count="4" />
        </div>

        <div v-else-if="!isDyhTab && error && feeds.length === 0" class="error-padding">
          <ErrorState :title="errorTitle || '加载动态失败'" :message="error" @retry="loadFeeds(true)" />
        </div>

        <div
          v-else-if="!isDyhTab && selectedHeadlineSubChannelUrl && headlineUserItems.length"
          class="headline-ranking-list"
          :style="{ '--headline-ranking-rows': headlineRankingRows }"
        >
          <article
            v-for="(item, index) in headlineUserItems"
            :key="item.uid || item.entityId || item.id || index"
            :class="['headline-ranking-card', { 'is-top-three': index < 3, [`rank-${index + 1}`]: index < 3 }]"
            role="button"
            tabindex="0"
            @click="openHeadlineUser(item)"
            @keydown.enter="openHeadlineUser(item)"
          >
            <div class="headline-rank-number">{{ index + 1 }}</div>
            <AppAvatar
              :src="item.userAvatar || item.userInfo?.userAvatar || item.avatar"
              size="lg"
              class="headline-ranking-avatar"
            />
            <div class="headline-ranking-info">
              <div class="headline-ranking-name-row">
                <strong>{{ getHeadlineUserName(item) }}</strong>
                <span v-if="getHeadlineUserVerify(item)" class="headline-ranking-verify">
                  <i class="fas fa-certificate"></i>{{ getHeadlineUserVerify(item) }}
                </span>
              </div>
              <div class="headline-ranking-tags">
                <span v-if="item.level" class="headline-ranking-level">Lv.{{ item.level }}</span>
                <span v-if="index < 3" class="headline-ranking-top-label">{{ index === 0 ? '榜首' : 'TOP ' + (index + 1) }}</span>
              </div>
              <div class="headline-ranking-stats">
                <span><i class="fas fa-users"></i> 粉丝 {{ formatDyhCount(item.fans || item.fansNum) }}</span>
                <span><i class="fas fa-user-plus"></i> 关注 {{ formatDyhCount(item.follow || item.followNum) }}</span>
              </div>
            </div>
            <i class="fas fa-chevron-right headline-ranking-arrow"></i>
          </article>
        </div>

        <div v-else-if="!isDyhTab && selectedHeadlineSubChannelUrl && headlineDiscoveryItems.length" class="headline-discovery-list">
          <DiscoveryEntityCard
            v-for="(item, index) in headlineDiscoveryItems"
            :key="item.entityId || item.id || item.url || index"
            :entity="item"
          />
        </div>

        <div v-else-if="!isDyhTab && visibleFeeds.length === 0" class="empty-padding">
          <EmptyState title="暂无动态内容" />
        </div>

        <div v-else-if="!isDyhTab" :class="['feed-list-padding', { 'is-double-column': isDoubleColumn }]">
          <template v-if="isDoubleColumn">
            <div v-for="(column, columnIndex) in feedColumns" :key="columnIndex" class="feed-waterfall-column">
            <template v-for="entry in column" :key="entry.item.id || entry.index">
              <QuestionAnswerCard
                v-if="isQuestionTab && isAnswerHomeItem(entry.item)"
                :answer="entry.item"
                :style="{ order: entry.index }"
                :class="{ 'feed-card-focused': entry.index === navIndex }"
                :ref="(el) => setCardRef(el, entry.index)"
              />
              <QuestionFeedCard
                v-else-if="isQuestionTab && isQuestionHomeItem(entry.item)"
                :question="entry.item"
                :style="{ order: entry.index }"
                :class="{ 'feed-card-focused': entry.index === navIndex }"
                :ref="(el) => setCardRef(el, entry.index)"
              />
              <RatingCard
                v-else-if="isRatingHomeItem(entry.item)"
                :feed="entry.item"
                :style="{ order: entry.index }"
                :class="{ 'feed-card-focused': entry.index === navIndex }"
                :ref="(el) => setCardRef(el, entry.index)"
              />
              <FeedCard
                v-else
                :feed="entry.item"
                :style="{ order: entry.index }"
                :class="{ 'feed-card-focused': entry.index === navIndex }"
                :ref="(el) => setCardRef(el, entry.index)"
                @deleted="handleFeedDeleted"
              />
            </template>
            </div>
          </template>
          <template v-else v-for="(item, idx) in visibleFeeds" :key="item.id || idx">
            <QuestionAnswerCard
              v-if="isQuestionTab && isAnswerHomeItem(item)"
              :answer="item"
              :class="{ 'feed-card-focused': idx === navIndex }"
              :ref="(el) => setCardRef(el, idx)"
            />
            <QuestionFeedCard
              v-else-if="isQuestionTab && isQuestionHomeItem(item)"
              :question="item"
              :class="{ 'feed-card-focused': idx === navIndex }"
              :ref="(el) => setCardRef(el, idx)"
            />
            <RatingCard
              v-else-if="isRatingHomeItem(item)"
              :feed="item"
              :class="{ 'feed-card-focused': idx === navIndex }"
              :ref="(el) => setCardRef(el, idx)"
            />
            <FeedCard
              v-else
              :feed="item"
              :class="{ 'feed-card-focused': idx === navIndex }"
              :ref="(el) => setCardRef(el, idx)"
              @deleted="handleFeedDeleted"
            />
          </template>

          <div v-if="loadingMore" class="loading-more">
            <LoadingState text="加载更多动态..." />
          </div>
          <div v-else-if="noMore && feeds.length > 0" class="feed-no-more">没有更多内容了</div>
        </div>
      </div>
    </div>

    <RightSidebar
      v-if="!props.embedded && (settingsStore.settings.showHomeHotNews || settingsStore.settings.showHomeMonthlyRank || settingsStore.settings.showHomeHotTopics)"
      v-show="!desktopCommentsOpen"
      :show-monthly-rank="settingsStore.settings.showHomeMonthlyRank"
      :show-hot-news="settingsStore.settings.showHomeHotNews"
      :show-hot-topics="settingsStore.settings.showHomeHotTopics"
    />
  </div>
</template>

<script setup lang="ts">
import { vPullRefresh } from '../directives/pullRefresh';
import { ref, computed, watch, onMounted, onUnmounted, onActivated, onDeactivated, inject, provide } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { routeNavigationIsHistory } from '../utils/routeScroll';
import FeedTabs from '../components/feed/FeedTabs.vue';
import FeedLayoutToggle from '../components/feed/FeedLayoutToggle.vue';
import FeedCard from '../components/feed/FeedCard.vue';
import UpdatedFollowUsers from '../components/feed/UpdatedFollowUsers.vue';
import RatingCard from '../components/feed/RatingCard.vue';
import QuestionAnswerCard from '../components/question/QuestionAnswerCard.vue';
import QuestionFeedCard from '../components/question/QuestionFeedCard.vue';
import DiscoveryEntityCard from '../components/discovery/DiscoveryEntityCard.vue';
import DiscoverySkeleton from '../components/discovery/DiscoverySkeleton.vue';
import FeedSkeleton from '../components/feed/FeedSkeleton.vue';
import RightSidebar from '../components/layout/RightSidebar.vue';
import LoadingState from '../components/common/LoadingState.vue';
import EmptyState from '../components/common/EmptyState.vue';
import ErrorState from '../components/common/ErrorState.vue';
import AppAvatar from '../components/common/AppAvatar.vue';
import AppImage from '../components/common/AppImage.vue';
import ProductSelectorPage from './ProductSelectorPage.vue';
import { useSettingsStore } from '../stores/settings';
import { useHomeBlockedNodesStore } from '../stores/homeBlockedNodes';
import { filterCloudBlockedFeeds } from '../utils/cloudBlockedKeywords';
import { getEntityImage, getEntityKey } from '../utils/discovery';
import { getCoolapkSmallIconUrl } from '../utils/image';

function getSmallIcon(url: string): string {
  return url ? getCoolapkSmallIconUrl(url) : '';
}
import type { FeedLayout, ConfigPageTab } from '../types/settings';
import type { DiscoveryEntity } from '../types/discovery';
import { isFollowingHomeTab, isHiddenHomeConfigTab, resolvePreferredHomeTab } from '../utils/homeTabs';
import { HOME_TAB_REFRESH_EVENT, HOME_TAB_SCROLL_TOP_EVENT } from '../utils/homeTab';
import { desktopFeedCommentsOpenKey } from '../utils/desktopFeedComments';
import { isQuestionHomeTab } from '../utils/question';
import { feedPageVisibleKey, feedPageRenderKey, homePagerMovingKey } from '../utils/feedPageVisibility';
import { mobileReadingNavigationKey } from '../composables/useMobileReadingNavigation';
import {
  formatDyhCount,
  getHeadlineUserName,
  getHeadlineUserVerify,
  getTabKey,
  isAnswerHomeItem,
  isQuestionHomeItem,
  isRatingHomeItem,
  openHomePageEntity,
} from './home/homeTabHelpers';
import { useHomeReadingMotion } from './home/useHomeReadingMotion';
import { useHomeTabSwipe } from './home/useHomeTabSwipe';
import { useHomeSubChannels } from './home/useHomeSubChannels';
import { useHomeFeedLoader } from './home/useHomeFeedLoader';

const emit = defineEmits<{ 'initial-load-settled': [] }>();
const props = withDefaults(defineProps<{ embedded?: boolean; tabKey?: string; tabs?: ConfigPageTab[]; selected?: boolean; preview?: boolean }>(), { embedded: false, selected: true, preview: false });

const pagerMoving = inject(homePagerMovingKey, ref(false));
const desktopCommentsOpen = inject(desktopFeedCommentsOpenKey, ref(false));
const readingNavigation = inject(mobileReadingNavigationKey, undefined);
const mainFeedColumnRef = ref<HTMLElement | null>(null);
const hotChannelTabsRef = ref<HTMLElement | null>(null);
const feedScrollContainer = ref<HTMLElement | null>(null);
const subChannelsContainer = ref<HTMLElement | null>(null);
const followSubChannelsContainer = ref<HTMLElement | null>(null);
const updatedFollowUsers = ref<InstanceType<typeof UpdatedFollowUsers> | null>(null);

provide(feedPageVisibleKey, computed(() => props.selected && !pagerMoving.value));
provide(feedPageRenderKey, computed(() => props.selected || props.preview));

const settingsStore = useSettingsStore();
const homeBlockedNodes = useHomeBlockedNodesStore();
const route = useRoute();
const router = useRouter();

const feedLayout = computed<FeedLayout>({
  get: () => settingsStore.settings.feedLayout,
  set: (value) => { settingsStore.settings.feedLayout = value; },
});

const activeTab = ref('');
let isInitializingHome = true;

// 动态服务端下发的 Tab 列表（完全对齐 APK ConfigPage 结构）
const serverTabs = ref<ConfigPageTab[]>([]);
const visibleServerTabs = computed<ConfigPageTab[]>(() => serverTabs.value.filter((tab) => !isHiddenHomeConfigTab(tab)));

const orderedDynamicTabs = computed<ConfigPageTab[]>(() => {
  const source = visibleServerTabs.value;
  if (!source.length) return [];
  const order = settingsStore.settings.homeTabOrder || [];
  if (!order.length) return source;

  const visibleSource = source.filter(tab => {
    const key = tab.page_name || tab.url || String(tab.id || tab.title);
    return !order.includes(`__hidden__${key}`);
  });
  const visibleTabs = visibleSource.length > 0 ? visibleSource : source.slice(0, 1);

  return [...visibleTabs].sort((a, b) => {
    const aKey = a.page_name || a.url || String(a.id || a.title);
    const bKey = b.page_name || b.url || String(b.id || b.title);
    const aIndex = order.indexOf(aKey);
    const bIndex = order.indexOf(bKey);
    return (aIndex < 0 ? order.length : aIndex) - (bIndex < 0 ? order.length : bIndex);
  });
});

const currentActiveTabObj = computed<ConfigPageTab | undefined>(() => {
  return orderedDynamicTabs.value.find(
    t => (t.page_name || t.url || String(t.id || t.title)) === activeTab.value
  );
});

// 动态判断当前 Tab 呈现形态（根据服务端 page_name 或 url 路由）
const isHeadlineTab = computed(() => {
  const t = currentActiveTabObj.value;
  if (!t) return activeTab.value === 'digest' || activeTab.value === 'V9_HOME_TAB_HEADLINE' || activeTab.value === '/main/headline';
  return t.page_name === 'V9_HOME_TAB_HEADLINE' || t.url === '/main/headline' || t.title === '头条';
});

const isHotTab = computed(() => {
  const t = currentActiveTabObj.value;
  if (!t) return activeTab.value === 'hot' || activeTab.value === 'V9_HOME_TAB_RANKING';
  return t.page_name === 'V9_HOME_TAB_RANKING' || t.url.includes('RANKING') || t.title === '热榜';
});

const isNewsTab = computed(() => {
  const t = currentActiveTabObj.value;
  if (!t) return activeTab.value === 'latest' || activeTab.value === 'V11_HOME_TAB_NEWS';
  return t.page_name === 'V11_HOME_TAB_NEWS' || t.url.includes('NEWS') || t.title === '快讯';
});

const isDyhTab = computed(() => {
  const t = currentActiveTabObj.value;
  if (!t) return activeTab.value === 'dyh';
  return t.page_name === 'dyh' || t.url === '/user/dyhSubscribe' || t.title === '看看号';
});

const isTopicPageTab = computed(() => {
  const t = currentActiveTabObj.value;
  if (!t) return activeTab.value === 'V9_HOME_TAB_TOPIC';
  return t.page_name === 'V9_HOME_TAB_TOPIC' || t.url.includes('V9_HOME_TAB_TOPIC') || t.title === '话题';
});

const isNewDevicePageTab = computed(() => {
  const t = currentActiveTabObj.value;
  if (!t) return activeTab.value === 'V11_HOME_NEW';
  return t.page_name === 'V11_HOME_NEW' || t.url.includes('V11_HOME_NEW') || t.title === '新机';
});

const isLiveTab = computed(() => {
  const t = currentActiveTabObj.value;
  if (!t) return activeTab.value === 'V9_HOME_TAB_LIVE' || activeTab.value === 'live';
  return t.page_name === 'V9_HOME_TAB_LIVE' || t.url.includes('V9_HOME_TAB_LIVE') || t.title === '直播';
});

const isSecondHandPageTab = computed(() => {
  const t = currentActiveTabObj.value;
  if (!t) return /(?:ershou|secondhand|good_goods_home)/i.test(activeTab.value);
  const target = `${t.page_name || ''} ${t.url || ''} ${t.title || ''}`;
  return /(?:ershou|secondhand|good_goods_home|闲置|二手)/i.test(target);
});

const isPageEntityTab = computed(() => isTopicPageTab.value || isNewDevicePageTab.value || isLiveTab.value || isSecondHandPageTab.value);

// APK 的 HomeFollowV15Fragment 使用关注动态专用列表接口，不能按普通栏目处理。
const isFollowingTab = computed(() => isFollowingHomeTab(currentActiveTabObj.value, activeTab.value));

// APK 的 DataListFragment 对 ConfigPage 使用 /page/dataList 分页，并携带 lastItem/pageContext。
// 视频栏目就是这类页面，但它仍然渲染成动态流，不能复用普通 getBoardFeeds 的页码分页。
const isCursorFeedTab = computed(() => {
  const tab = currentActiveTabObj.value;
  if (isHotTab.value) return true;
  if (isHeadlineTab.value || isPageEntityTab.value || isFollowingTab.value) return false;
  const pageName = String(tab?.page_name || activeTab.value).trim();
  const url = String(tab?.url || (tab ? '' : activeTab.value)).trim();
  return /^\/page\?url=/i.test(url) || /^V\d+_/i.test(pageName);
});

const isQuestionTab = computed(() => {
  return isQuestionHomeTab(currentActiveTabObj.value) || isQuestionHomeTab({ page_name: activeTab.value });
});

const isDoubleColumn = computed(() => feedLayout.value === 'double' && !isDyhTab.value);

function quickSearch(kw: string) {
  router.push({ path: '/search', query: { q: kw } });
}

function openPageEntity(entity: DiscoveryEntity) {
  openHomePageEntity(router, entity, settingsStore.settings.externalLinkMode);
}

function openDyh(dyhId: any) {
  if (dyhId) router.push(`/dyh/${String(dyhId)}`);
}

const subChannels = useHomeSubChannels({
  router,
  activeTab,
  currentActiveTabObj,
  isHeadlineTab,
  subChannelsContainer,
  externalLinkMode: () => settingsStore.settings.externalLinkMode,
  getFeedRequestSequence: () => feedLoader.getFeedRequestSequence(),
  bumpFeedRequestSequence: () => feedLoader.bumpFeedRequestSequence(),
  clearLoadingFlags: () => feedLoader.clearLoadingFlags(),
  resetFeedScroll: () => feedLoader.resetFeedScroll(),
  resetFeedsForNestedSwitch: () => feedLoader.resetFeedsForNestedSwitch(),
  loadFeeds: (isRefresh) => feedLoader.loadFeeds(isRefresh),
  openPageEntity,
  quickSearch,
});

const {
  headlineCursor,
  selectedHeadlineSubChannelUrl,
  failedHeadlineSubChannelLogos,
  headlinePage,
  headlineDiscoveryItems,
  headlineUserItems,
  headlineNestedSubChannels,
  selectedHeadlineNestedSubChannelUrl,
  headlineRankingRows,
  selectedFollowSubChannelKey,
  pendingFollowSubChannelKey,
  followSubChannels,
  selectedFollowSubChannel,
  activeFollowSubChannelKey,
  headlineSubChannels,
  headlineGridColumns,
  headlineGridPages,
  isProductSelectorActive,
  hotRanks,
  hotTopicCards,
  hotSearches,
  hotChannels,
  hotChannelsFixed,
  selectedHotChannelUrl,
  updateHeadlinePage,
  scrollHeadlinePage,
  isSubChannelSelected,
  updateHeadlineQuickLinks,
  markHeadlineSubChannelLogoFailed,
  updateHotNavigation,
  openHotHeaderEntity,
  resetHeadlineCursor,
  updateHeadlineCursor,
  getHeadlineSubChannelData,
  selectHotChannel,
  isDefaultFollowSubChannel,
  isFollowSubChannelSelected,
  selectFollowSubChannel,
  handleHomeSubChannelSelected,
  openHeadlineSubChannel,
  openHeadlineNestedSubChannel,
  openHeadlineUser,
} = subChannels;

const { setPanelActive, resetFollowColumnMotion } = useHomeReadingMotion({
  readingNavigation,
  selected: () => props.selected,
  isHotTab,
  hotChannelsFixed,
  isFollowingTab,
  followSubChannelsLength: () => followSubChannels.value.length,
  mainFeedColumnRef,
  hotChannelTabsRef,
});

const feedLoader = useHomeFeedLoader({
  selected: () => props.selected,
  embedded: () => props.embedded,
  routePath: () => route.path,
  pagerMoving,
  settings: () => settingsStore.settings,
  activeTab,
  serverTabs,
  orderedDynamicTabs,
  isHeadlineTab,
  isHotTab,
  isFollowingTab,
  isPageEntityTab,
  isCursorFeedTab,
  isDoubleColumn,
  feedScrollContainer,
  headlineSubChannels,
  isSubChannelSelected,
  selectedHeadlineSubChannelUrl,
  selectedHeadlineNestedSubChannelUrl,
  headlineCursor,
  headlineDiscoveryItems,
  headlineUserItems,
  resetHeadlineCursor,
  updateHeadlineCursor,
  updateHeadlineQuickLinks,
  getHeadlineSubChannelData,
  hotChannels,
  selectedHotChannelUrl,
  updateHotNavigation,
  selectedFollowSubChannel,
  isDefaultFollowSubChannel,
  getVisibleFeeds: () => visibleFeeds.value,
});

const {
  feeds,
  followingUpdateFeeds,
  pageEntities,
  loading,
  loadingMore,
  noMore,
  error,
  errorTitle,
  isPrefetching,
  navIndex,
  bumpFeedRequestSequence,
  clearLoadingFlags,
  fetchTabConfig,
  loadFeeds,
  scheduleFeedEndCheck,
  handleScroll,
  resetFeedScroll,
  setCardRef,
  onNavNext,
  onNavPrev,
  onNavComment,
  onRefreshFeeds,
  onHomeTabScrollTop,
  onHomeTabRefresh,
  handleFeedDeleted,
  refreshMobilePage,
} = feedLoader;

const visibleFeeds = computed(() => filterCloudBlockedFeeds(isHeadlineTab.value || isHotTab.value
  ? feeds.value.filter(item => !homeBlockedNodes.shouldHide(item))
  : feeds.value));
const feedEntries = computed(() => visibleFeeds.value.map((item, index) => ({ item, index })));
// 固定左右归属，追加动态或图片高度变化时只更新本列，不重新平衡已有卡片。
const feedColumns = computed(() => [feedEntries.value.filter(entry => entry.index % 2 === 0), feedEntries.value.filter(entry => entry.index % 2 === 1)]);

const {
  handleSubChannelsWheel,
  handleFollowSubChannelsWheel,
  handleFeedHorizontalWheel,
  handleFeedPointerDown,
  handleFeedPointerUp,
  handleFeedPointerCancel,
  handleFeedClickCapture,
  resetHomeTabSwipeState,
} = useHomeTabSwipe({
  embedded: () => props.embedded,
  feedScrollContainer,
  subChannelsContainer,
  followSubChannelsContainer,
  orderedDynamicTabs,
  activeTab,
});

function resolveInitialTab(): string {
  return resolvePreferredHomeTab(orderedDynamicTabs.value, settingsStore.settings.defaultHomeTab);
}

function syncTabFromRoute() {
  if (route.path === '/') {
    activeTab.value = resolveInitialTab();
  }
}

function handleTabOrderUpdated() {
  serverTabs.value = [...serverTabs.value];
  if (!orderedDynamicTabs.value.some((tab) => getTabKey(tab) === activeTab.value)) {
    activeTab.value = resolveInitialTab();
  }
}

watch([() => props.selected, feedLayout], scheduleFeedEndCheck);

watch(activeTab, (nextTab, previousTab) => {
  if (nextTab !== previousTab) {
    // 首次初始化已在请求列表；只有真正离开一个栏目时才取消旧请求。
    if (previousTab) { bumpFeedRequestSequence(); clearLoadingFlags(); }
    // 切换主栏目后重新初始化，避免携带上一栏目留下的头条刷新锚点。
    resetHeadlineCursor();
    selectedHeadlineSubChannelUrl.value = '';
    const nextTabObj = orderedDynamicTabs.value.find((tab) => (tab.page_name || tab.url || String(tab.id || tab.title)) === nextTab);
    if (isFollowingHomeTab(nextTabObj, nextTab)) {
      selectedFollowSubChannelKey.value = pendingFollowSubChannelKey.value;
    } else {
      selectedFollowSubChannelKey.value = '';
    }
    pendingFollowSubChannelKey.value = '';
  }
  if (isInitializingHome) return;
  resetFeedScroll();
  loadFeeds(true);
});

async function initializeHome() {
  if (props.embedded) {
    serverTabs.value = props.tabs || [];
    activeTab.value = props.tabKey || '';
  } else {
    await fetchTabConfig();
    syncTabFromRoute();
  }
  isInitializingHome = false;
  await loadFeeds(true);
  emit('initial-load-settled');
}

function bindGlobalListeners() {
  if (props.embedded && (!props.selected || route.path !== '/')) return;
  window.addEventListener('feed-nav-next', onNavNext);
  window.addEventListener('feed-nav-prev', onNavPrev);
  window.addEventListener('feed-nav-comment', onNavComment);
  window.addEventListener('refresh-feeds', onRefreshFeeds);
  window.addEventListener(HOME_TAB_SCROLL_TOP_EVENT, onHomeTabScrollTop);
  window.addEventListener(HOME_TAB_REFRESH_EVENT, onHomeTabRefresh);
  window.addEventListener('pointerup', handleFeedPointerUp);
  window.addEventListener('pointercancel', handleFeedPointerCancel);
}

function unbindGlobalListeners() {
  window.removeEventListener('feed-nav-next', onNavNext);
  window.removeEventListener('feed-nav-prev', onNavPrev);
  window.removeEventListener('feed-nav-comment', onNavComment);
  window.removeEventListener('refresh-feeds', onRefreshFeeds);
  window.removeEventListener(HOME_TAB_SCROLL_TOP_EVENT, onHomeTabScrollTop);
  window.removeEventListener(HOME_TAB_REFRESH_EVENT, onHomeTabRefresh);
  window.removeEventListener('pointerup', handleFeedPointerUp);
  window.removeEventListener('pointercancel', handleFeedPointerCancel);
  resetHomeTabSwipeState();
}

onMounted(() => {
  bindGlobalListeners();
  void initializeHome();
});

// 重新进入头条时回到推荐流，不把上次主动打开的快捷入口当作默认栏目。
function restoreHeadlineRecommendation() {
  if (isInitializingHome || !props.selected || !isHeadlineTab.value || !selectedHeadlineSubChannelUrl.value) return;
  selectedHeadlineSubChannelUrl.value = '';
  resetHeadlineCursor();
  // 退出快捷入口时立即刷新推荐流，旧请求的结果不能覆盖它。
  clearLoadingFlags();
  void loadFeeds(true);
}
watch(() => settingsStore.settings.showHeadlineQuickLinks, (visible) => {
  if (visible) return;
  headlinePage.value = 0;
  restoreHeadlineRecommendation();
});
onActivated(() => {
  bindGlobalListeners();
  // 从通知、详情等页面返回时保留当前子栏目，交给路由恢复原来的滚动位置。
  if (!routeNavigationIsHistory.value) restoreHeadlineRecommendation();
});
watch(() => props.selected, (selected) => {
  unbindGlobalListeners();
  if (selected) { bindGlobalListeners(); restoreHeadlineRecommendation(); }
  else { resetFollowColumnMotion(); }
});
watch(() => props.tabs, (tabs) => { if (props.embedded && tabs) serverTabs.value = tabs; });
onActivated(() => { setPanelActive(true); });
onDeactivated(() => {
  setPanelActive(false);
  resetFollowColumnMotion();
  unbindGlobalListeners();
});
onUnmounted(() => {
  setPanelActive(false);
  resetFollowColumnMotion();
  bumpFeedRequestSequence();
  unbindGlobalListeners();
});
defineExpose({ handleHomeSubChannelSelected, activeFollowSubChannelKey });
</script>

<style scoped>
.home-page-layout {
  container-type: inline-size;
  container-name: layout;
  display: flex;
  width: 100%;
  height: 100%;
  gap: 0;
  padding: 0;
  box-sizing: border-box;
  overflow: hidden;
}

.main-feed-column {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  height: 100%;
  background-color: var(--surface);
  border-right: 1px solid var(--border);
  overflow: hidden;
}

.feed-toolbar-row {
  display: flex;
  align-items: stretch;
  flex: 0 0 auto;
  min-width: 0;
  background: var(--surface);
  border-bottom: 1px solid var(--border-light, rgba(0, 0, 0, 0.06));
}

.feed-toolbar-row :deep(.feed-tabs) {
  flex: 1 1 auto;
  min-width: 0;
  border-bottom: 0;
}

.follow-subchannel-bar {
  display: flex;
  flex: 0 0 auto;
  min-width: 0;
  align-items: center;
  gap: 10px;
  min-height: 42px;
  padding: 0 16px;
  background: var(--surface, #fff);
  border-bottom: 1px solid var(--border-light, rgba(0, 0, 0, 0.06));
}

/* 展开按钮复用分类栏高度，收起头像列表后不再占用一行。 */
.follow-updates-expand { display: flex; align-items: center; justify-content: center; flex: 0 0 32px; align-self: stretch; border: 0; border-radius: 8px; background: transparent; color: var(--text-tertiary); font-size: 11px; cursor: pointer; }
.follow-updates-expand:hover { background: var(--surface-hover); color: var(--text-secondary); }
.follow-updates-expand:focus-visible { outline: 2px solid var(--primary); outline-offset: -2px; }

.follow-subchannel-list {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 4px;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}

.follow-subchannel-list::-webkit-scrollbar {
  display: none;
}

/* 有剩余空间时居中，溢出时让第一个栏目仍能从起点滚到。 */
.center-home-sections .follow-subchannel-item:first-child { margin-inline-start: auto; }
.center-home-sections .follow-subchannel-item:last-child { margin-inline-end: auto; }

.follow-subchannel-item {
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  border: 0;
  border-radius: 16px;
  padding: 6px 11px;
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
  transition: color .15s ease, background-color .15s ease;
}

.follow-subchannel-item:hover {
  color: var(--text-primary);
  background: var(--surface-hover);
}

.follow-subchannel-item.active {
  color: var(--brand-primary, #10b981);
  background: var(--brand-soft, rgba(16, 185, 129, .1));
  font-weight: 700;
}

.feed-scroll-container {
  flex: 1;
  overflow-y: auto;
  touch-action: pan-y;
  background-color: var(--background-secondary);
  /* 软键盘弹出时补出底部留白，否则评论框无法滚到键盘上方。 */
  padding-bottom: calc(var(--keyboard-inset, 0px) + var(--mobile-bottom-overlay-space, 0px));
}

.headline-icon-page { display: contents; }
.headline-page-indicator { display: none; }

/* 1. 头条 Tab 头部样式 */
.headline-header-section {
  padding: 14px 16px 4px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  background: var(--surface, #fff);
  border-bottom: 1px solid var(--border);
}

.quick-icons-grid {
  display: flex;
  flex-wrap: nowrap;
  gap: 12px;
  padding: 4px 0 6px 0;
  overflow-x: auto;
  user-select: none;
  scrollbar-width: thin;
  scrollbar-color: var(--border, rgba(0, 0, 0, 0.15)) transparent;
}

@media (min-width: 721px) {
  .center-home-sections .headline-icon-page:first-child > .icon-btn-item:first-child { margin-inline-start: auto; }
  .center-home-sections .headline-icon-page:last-child > .icon-btn-item:last-child { margin-inline-end: auto; }
}

.quick-icons-grid::-webkit-scrollbar {
  height: 5px;
}

.quick-icons-grid::-webkit-scrollbar-track {
  background: transparent;
}

.quick-icons-grid::-webkit-scrollbar-thumb {
  background-color: var(--border, rgba(0, 0, 0, 0.15));
  border-radius: 4px;
}

.quick-icons-grid::-webkit-scrollbar-thumb:hover {
  background-color: var(--border-hover, rgba(0, 0, 0, 0.3));
}

.headline-nested-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  overflow-x: auto;
  padding-top: 10px;
  border-top: 1px solid var(--border-light, rgba(0, 0, 0, .06));
  scrollbar-width: none;
}

.headline-nested-tabs::-webkit-scrollbar {
  display: none;
}

.headline-nested-tab {
  position: relative;
  flex: 0 0 auto;
  border: 0;
  border-radius: 8px;
  padding: 7px 14px 9px;
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
  transition: color .15s ease, background-color .15s ease;
}

.headline-nested-tab:hover {
  color: var(--brand-primary, #10b981);
  background: var(--brand-soft, rgba(16, 185, 129, .08));
}

.headline-nested-tab.active {
  color: var(--brand-primary, #10b981);
  background: var(--brand-soft, rgba(16, 185, 129, .1));
  font-weight: 700;
}

.icon-btn-item {
  border: 0;
  background: transparent;
  font: inherit;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  flex: 0 0 80px;
  cursor: pointer;
  font-size: 12px;
  color: var(--text-primary);
  transition: background-color 0.15s ease;
  padding: 8px 4px;
  border-radius: 12px;
}

.icon-btn-item:hover {
  background-color: var(--surface-hover);
}

.icon-btn-item.selected {
  background-color: var(--surface-hover);
  font-weight: 700;
}

.icon-circle {
  width: 48px;
  height: 48px;
  border-radius: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  color: var(--text-secondary);
  transition: transform 0.15s ease;
}

.headline-sub-channel-logo {
  width: 48px;
  height: 48px;
  border-radius: 14px;
}

.icon-btn-item:hover .icon-circle {
  transform: translateY(-2px);
}

.headline-discovery-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px 16px;
}

.home-page-entity-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 12px 16px;
}

.page-entity-no-more {
  padding: 12px 0;
  color: var(--text-tertiary);
  font-size: 12px;
  text-align: center;
}

.feed-no-more {
  padding: var(--space-4) 0;
  color: var(--text-tertiary);
  font-size: 12px;
  text-align: center;
}

.headline-ranking-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-template-rows: repeat(var(--headline-ranking-rows, 10), minmax(92px, auto));
  grid-auto-flow: column;
  gap: 14px;
  padding: 16px;
}

.headline-ranking-card {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  min-height: 92px;
  padding: 14px 16px 14px 12px;
  overflow: hidden;
  border: 1px solid var(--border-light, rgba(0, 0, 0, .08));
  border-radius: 14px;
  background: var(--surface);
  cursor: pointer;
  transition: transform .16s ease, border-color .16s ease, box-shadow .16s ease;
}

.headline-ranking-card:hover,
.headline-ranking-card:focus-visible {
  border-color: var(--brand-primary, #10b981);
  box-shadow: 0 7px 20px rgba(16, 185, 129, .12);
  outline: none;
  transform: translateY(-1px);
}

.headline-ranking-card.is-top-three {
  background: linear-gradient(135deg, var(--surface) 0%, rgba(255, 249, 232, .9) 100%);
}

.headline-ranking-card.rank-2 { background: linear-gradient(135deg, var(--surface) 0%, rgba(243, 247, 251, .95) 100%); }
.headline-ranking-card.rank-3 { background: linear-gradient(135deg, var(--surface) 0%, rgba(255, 244, 235, .9) 100%); }

.headline-rank-number {
  display: grid;
  place-items: center;
  width: 28px;
  flex: 0 0 28px;
  color: var(--text-tertiary);
  font-size: 18px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}

.rank-1 .headline-rank-number { color: #e5a400; font-size: 24px; }
.rank-2 .headline-rank-number { color: #8b98a5; font-size: 22px; }
.rank-3 .headline-rank-number { color: #c77b4b; font-size: 21px; }

.headline-ranking-avatar {
  flex: 0 0 auto;
}

.headline-ranking-info {
  min-width: 0;
  flex: 1;
}

.headline-ranking-name-row,
.headline-ranking-stats {
  display: flex;
  align-items: center;
  min-width: 0;
}

.headline-ranking-name-row {
  gap: 7px;
}

.headline-ranking-name-row strong {
  min-width: 0;
  overflow: hidden;
  color: var(--text-primary);
  font-size: 15px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.headline-ranking-verify {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
  max-width: 180px;
  overflow: hidden;
  color: #e69a16;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.headline-ranking-tags {
  display: flex;
  gap: 6px;
  margin-top: 6px;
}

.headline-ranking-level,
.headline-ranking-top-label {
  border-radius: 5px;
  padding: 2px 6px;
  font-size: 11px;
  line-height: 1.2;
}

.headline-ranking-level {
  background: var(--brand-soft, rgba(16, 185, 129, .1));
  color: var(--brand-primary, #10b981);
}

.headline-ranking-top-label {
  background: rgba(235, 174, 37, .14);
  color: #b07800;
}

.headline-ranking-stats {
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 8px;
  color: var(--text-tertiary);
  font-size: 11px;
}

.headline-ranking-stats span {
  white-space: nowrap;
}

.headline-ranking-stats i {
  margin-right: 3px;
  color: var(--text-secondary);
}

.headline-ranking-arrow {
  flex: 0 0 auto;
  color: var(--text-tertiary);
  font-size: 12px;
}

@container layout (max-width: 720px) {
  .headline-ranking-list {
    grid-template-columns: 1fr;
    grid-template-rows: none;
    grid-auto-flow: row;
  }
}

/* 2. 热榜 Tab 头部样式 */
.hot-header-section {
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  background: var(--background-secondary);
}

.hot-ranks-row {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 0;
  padding: 4px 12px;
  background: var(--surface);
}

.rank-official-icon { width: 36px; height: 36px; }

/* APK IconMiniGridCard：每行两条，20dp 图标、8dp 间距、单行标题，不额外生成标题栏。 */
.hot-topics { min-width: 0; background: var(--surface); }
.hot-topics-header { display: flex; align-items: center; justify-content: space-between; padding: 10px 16px 0; color: var(--text-secondary); font-size: 14px; }
.hot-topics-header button { display: inline-flex; align-items: center; gap: 4px; padding: 2px 0 2px 8px; border: 0; background: transparent; color: var(--brand-primary); font: inherit; cursor: pointer; }
.hot-topics-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 16px; padding: 6px 16px; }
.hot-topic { display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 36px; padding: 8px 0; border: 0; background: transparent; color: var(--text-primary); font: inherit; font-size: 14px; text-align: left; cursor: pointer; }
.hot-topic:hover { background: var(--brand-soft); }
.hot-topic:focus-visible { outline: 2px solid var(--brand-primary); outline-offset: -2px; }
.hot-topic-icon { width: 20px; height: 20px; flex: 0 0 20px; border-radius: 4px; }
.hot-topic-title { min-width: 0; line-height: 20px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* 官方 transButton 单选栏：小屏横向滚动，吸顶时仍使用主题底色。 */
.hot-channel-tabs { display: flex; flex-shrink: 0; align-items: center; gap: 8px; padding: 8px 16px; overflow-x: auto; background: var(--surface); border-bottom: 1px solid var(--border); }
.hot-channel-tabs.is-fixed { position: sticky; top: 0; z-index: 5; }
.hot-channel-tabs, .hot-search-chips { scrollbar-width: none; }
.hot-channel-tabs::-webkit-scrollbar, .hot-search-chips::-webkit-scrollbar { display: none; }
.hot-channel-tab { flex-shrink: 0; border: 1px solid transparent; border-radius: 8px; padding: 5px 10px; font-size: 12px; line-height: 20px; color: var(--text-primary); background: transparent; white-space: nowrap; cursor: pointer; }
.hot-channel-tab:hover { color: var(--brand-primary); background: var(--brand-soft); }
.hot-channel-tab.active { color: var(--brand-primary); border-color: var(--brand-primary); background: var(--brand-soft); font-weight: 600; }
.hot-channel-tab:focus-visible { outline: 2px solid var(--brand-primary); outline-offset: -2px; }

.rank-action-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 9px 4px 8px;
  border: 0;
  border-radius: 12px;
  background: transparent;
  cursor: pointer;
  font-size: 12px;
  color: var(--text-primary);
}

.rank-action-item.active {
  color: var(--brand-primary);
  font-weight: 700;
  background: var(--brand-soft);
}

.rank-action-item:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: 2px;
}

.rank-icon-bg {
  width: 36px;
  height: 36px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  color: #fff;
  transition: transform 0.2s ease;
}

.rank-action-item:hover .rank-icon-bg {
  transform: scale(1.05);
}

.bg-orange { background: linear-gradient(135deg, #f97316, #ea580c); }
.bg-cyan { background: linear-gradient(135deg, #06b6d4, #0284c7); }
.bg-yellow { background: linear-gradient(135deg, #eab308, #ca8a04); }
.bg-purple { background: linear-gradient(135deg, #a855f7, #7e22ce); }
.bg-red { background: linear-gradient(135deg, #f43f5e, #e11d48); }

.hot-search-chips {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding: 6px 12px;
  background: var(--surface);
}

.chip-btn {
  padding: 4px 12px;
  border-radius: 14px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text-secondary);
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.15s ease, background-color 0.15s ease, border-color 0.15s ease;
}

.chip-btn:hover {
  background: var(--brand-soft);
  color: var(--brand-primary);
  border-color: var(--brand-primary);
}

/* 3. 快讯 Banner 样式 */
.express-banner {
  margin: 14px 16px 4px 16px;
  background: linear-gradient(135deg, #0284c7 0%, #0369a1 100%);
  border-radius: 12px;
  padding: 16px 20px;
  color: #fff;
}

.express-banner-content {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.banner-title {
  font-size: 18px;
  font-weight: 800;
}

.banner-sub {
  font-size: 12px;
  opacity: 0.85;
}

.skeleton-padding, .error-padding, .empty-padding {
  display: flex;
  flex-direction: column;
  gap: var(--feed-card-gap, 12px);
  padding: 12px;
}

.feed-list-padding {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 0;
}

.feed-list-padding :deep(.feed-card) {
  margin-bottom: 0;
  border-right: 0;
  border-left: 0;
  border-radius: 0;
}

.feed-list-padding.is-double-column {
  /* 两列内部各自垂直排布，保持瀑布流，不按行对齐或自动平衡已有卡片。 */
  display: grid;
  width: 100%;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  align-items: start;
  padding: 12px;
}

.feed-waterfall-column {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.feed-list-padding.is-double-column :deep(.feed-card) {
  display: block;
  width: 100%;
  margin-bottom: 0;
  border: 1px solid var(--border-light, rgba(0, 0, 0, 0.08));
  border-radius: 14px;
  overflow: hidden;
  break-inside: avoid;
}

.feed-list-padding.is-double-column > .loading-more,
.feed-list-padding.is-double-column > .feed-no-more {
  grid-column: 1 / -1;
  order: 2147483647;
}

@container layout (max-width: 760px) {
  .feed-list-padding.is-double-column {
    grid-template-columns: minmax(0, 1fr);
  }
  /* 单列时拆开两列容器，按动态原始顺序排列，保留卡片实例和展开状态。 */
  .feed-waterfall-column { display: contents; }
}

@media (max-width: 720px) {
  .headline-header-section { padding-top: 8px; gap: 0; }
  .quick-icons-grid { gap: 0; padding: 0; scrollbar-width: none; scroll-snap-type: x mandatory; }
  .quick-icons-grid::-webkit-scrollbar { display: none; width: 0; height: 0; }
  .headline-icon-page { display: grid; grid-template-columns: repeat(var(--headline-columns, 5), minmax(0, 1fr)); flex: 0 0 100%; min-width: 0; align-content: start; scroll-snap-align: start; }
  .icon-btn-item { gap: 3px; min-width: 0; padding: 8px 4px; }
  /* 开启居中后，不满一行的快捷入口也按配置列宽对齐到中间。 */
  .center-home-sections .headline-icon-page { display: flex; flex-wrap: wrap; justify-content: center; }
  .center-home-sections .icon-btn-item { flex-basis: calc(100% / var(--headline-columns, 5)); }
  .icon-circle { flex: 0 0 36px; width: 36px; height: 36px; margin-top: 1px; border-radius: 10px; font-size: 18px; }
  .headline-sub-channel-logo { width: 36px; height: 36px; border-radius: 10px; }
  .channel-title { max-width: 100%; overflow: hidden; font-size: 12px; line-height: 18px; text-overflow: ellipsis; white-space: nowrap; }
  .headline-page-indicator { display: flex; justify-content: center; gap: 4px; margin: -2px 0 8px; }
  .headline-page-indicator button { border: 0; padding: 0; width: 8px; height: 4px; border-radius: 2px; background: #bdbdbd; transition: width .15s ease, background-color .15s ease; }
  .headline-page-indicator button.active { width: 20px; background: var(--brand-primary, #10b981); }

  .home-page-layout {
    height: 100%;
  }

  .main-feed-column {
    border-right: 0;
  }

  .hot-channel-tabs.is-fixed {
    background: color-mix(in srgb, var(--surface) 84%, transparent);
    border-bottom-color: transparent;
  }

  .feed-toolbar-row :deep(.feed-layout-toggle) {
    display: none !important;
  }

  .feed-scroll-container {
    overscroll-behavior-y: contain;
    touch-action: pan-y;
    -webkit-overflow-scrolling: touch;
  }

  .feed-list-padding,
  .feed-list-padding.is-double-column {
    display: flex;
    flex-direction: column;
    gap: var(--mobile-feed-gap);
    padding: var(--mobile-feed-gap) 0;
  }

  .feed-waterfall-column { display: contents; }

  .feed-list-padding.is-double-column :deep(.feed-card),
  .feed-list-padding :deep(.feed-card) {
    display: block;
    width: 100%;
    border-right: 0;
    border-left: 0;
    border-radius: 0;
  }

  .headline-header-section {
    padding-right: var(--mobile-page-padding);
    padding-left: var(--mobile-page-padding);
  }

  .home-page-entity-list,
  .headline-discovery-list,
  .dyh-tab-grid {
    grid-template-columns: 1fr;
    padding: var(--mobile-page-padding);
  }
}

.dyh-tab-grid {
  padding: var(--space-4);
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
}

.dyh-tab-card {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--border-light);
  border-radius: 14px;
  background: var(--background);
  cursor: pointer;
  transition: border-color var(--duration-fast) var(--ease-default), transform var(--duration-fast) var(--ease-default);
}

.dyh-tab-card:hover {
  border-color: var(--brand-primary);
  transform: translateY(-2px);
}

.dyh-tab-logo {
  width: 44px !important;
  height: 44px !important;
  max-width: none !important;
  max-height: none !important;
  border-radius: 12px !important;
  background: var(--brand-soft) !important;
}

.dyh-tab-logo-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: 44px;
  height: 44px;
  border-radius: 12px;
  color: var(--brand-primary);
  background: var(--brand-soft);
  font-size: 18px;
}

.dyh-tab-info {
  display: grid;
  min-width: 0;
  gap: 3px;
}

.dyh-tab-name {
  overflow: hidden;
  color: var(--text-primary);
  font-size: 13px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dyh-tab-desc {
  overflow: hidden;
  color: var(--text-tertiary);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dyh-tab-follow {
  color: var(--text-secondary);
  font-size: 10px;
}

.dyh-tab-follow i {
  margin-right: 3px;
  color: var(--brand-primary);
}

.dyh-tab-arrow {
  margin-left: auto;
  color: var(--text-tertiary);
  font-size: 11px;
}

.dyh-tab-no-more {
  grid-column: 1 / -1;
  padding: 12px 0;
  color: var(--text-tertiary);
  font-size: 12px;
  text-align: center;
}

.feed-card-focused {
  outline: 2px solid var(--brand-primary);
  outline-offset: 2px;
  border-radius: var(--radius-card);
}

.loading-more {
  padding: var(--space-4) 0;
}
</style>
