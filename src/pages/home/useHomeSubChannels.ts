import { computed, reactive, ref, type ComputedRef, type Ref } from 'vue';
import type { Router } from 'vue-router';
import { CoolapkTauriAPI } from '../../api/coolapk';
import type { ConfigPageTab } from '../../types/settings';
import type { DiscoveryEntity } from '../../types/discovery';
import { isCoolapkNativeAdClickUrl } from '../../utils/coolapkRoute';
import { getHomeSubChannels, type HomeSubChannel, type HomeSubChannelSelection } from '../../utils/homeTabs';
import {
  findDefaultHeadlineSubPage,
  getFeedEntityId,
  normalizeHeadlinePageUrl,
  normalizeSubChannelUrl,
  resolveHeadlineSubChannelIcon,
} from './homeTabHelpers';

export interface UseHomeSubChannelsOptions {
  router: Router;
  activeTab: Ref<string>;
  currentActiveTabObj: ComputedRef<ConfigPageTab | undefined>;
  isHeadlineTab: ComputedRef<boolean>;
  subChannelsContainer: Ref<HTMLElement | null>;
  externalLinkMode: () => any;
  getFeedRequestSequence: () => number;
  bumpFeedRequestSequence: () => number;
  clearLoadingFlags: () => void;
  resetFeedScroll: () => void;
  resetFeedsForNestedSwitch: () => void;
  loadFeeds: (isRefresh?: boolean) => Promise<void>;
  openPageEntity: (entity: DiscoveryEntity) => void;
  quickSearch: (kw: string) => void;
}

export function useHomeSubChannels(options: UseHomeSubChannelsOptions) {
  const headlineCursor = reactive({ firstItem: '', lastItem: '' });
  const headlinePageContext = ref('');
  const headlineResolvedUrl = ref('');
  const selectedHeadlineSubChannelUrl = ref('');
  const failedHeadlineSubChannelLogos = reactive(new Set<string>());
  const headlineQuickLinks = ref<any[]>([]);
  const headlineGridConfig = ref({ column: 0, row: 0, pagination: false });
  const headlinePage = ref(0);
  const headlineDiscoveryItems = ref<any[]>([]);
  const headlineUserItems = ref<any[]>([]);
  const headlineNestedSubChannels = ref<Array<{ key: string; title: string; url: string }>>([]);
  const selectedHeadlineNestedSubChannelUrl = ref('');
  const headlineRankingRows = computed(() => Math.max(1, Math.ceil(headlineUserItems.value.length / 2)));

  const selectedFollowSubChannelKey = ref('');
  const pendingFollowSubChannelKey = ref('');

  const followSubChannels = computed(() => getHomeSubChannels(options.currentActiveTabObj.value));
  const selectedFollowSubChannel = computed(() => followSubChannels.value.find((channel) => channel.key === selectedFollowSubChannelKey.value));
  const activeFollowSubChannelKey = computed(() => selectedFollowSubChannel.value?.key || followSubChannels.value[0]?.key || '');

  const headlineSubChannels = computed(() => {
    const tab = options.currentActiveTabObj.value;
    const configuredEntities = Array.isArray(tab?.entities)
      ? tab.entities
      : Array.isArray(tab?.rawEntities)
        ? tab.rawEntities
        : Array.isArray(tab?.raw_entities)
          ? tab.raw_entities
          : [];
    const entities = headlineQuickLinks.value.length > 0
      ? headlineQuickLinks.value
      : configuredEntities;
    return entities
      .map((entity, index) => {
        const title = String(entity.title || '').trim();
        const url = String(entity.url || '').trim();
        if (!title || !url || isCoolapkNativeAdClickUrl(url)) return null;
        return {
          key: String(entity.entityId ?? entity.entity_id ?? entity.id ?? url ?? index),
          title,
          url,
          subTitle: String(entity.subTitle || '').trim(),
          logo: String(entity.logo || entity.pic || '').trim(),
          icon: resolveHeadlineSubChannelIcon(entity),
        };
      })
      .filter((channel): channel is {
        key: string;
        title: string;
        url: string;
        subTitle: string;
        logo: string;
        icon: string;
      } => Boolean(channel));
  });

  // APK 非分页时根据入口数量使用 3/4/5 列；分页时遵循服务端 row、column。
  const headlineGridColumns = computed(() => {
    if (headlineGridConfig.value.column > 0) return headlineGridConfig.value.column;
    if (headlineGridConfig.value.pagination) return 5;
    const count = headlineSubChannels.value.length;
    return count > 0 && count % 3 === 0 ? 3 : count > 0 && count % 4 === 0 ? 4 : 5;
  });

  const headlineGridPages = computed(() => {
    const channels = headlineSubChannels.value;
    if (!headlineGridConfig.value.pagination) return [channels];
    const { column, row } = headlineGridConfig.value;
    const size = column > 0 && row > 0 ? column * row : 10;
    return Array.from({ length: Math.ceil(channels.length / size) }, (_, index) => channels.slice(index * size, (index + 1) * size));
  });

  function updateHeadlinePage() {
    const element = options.subChannelsContainer.value;
    if (element?.clientWidth) headlinePage.value = Math.max(0, Math.min(headlineGridPages.value.length - 1, Math.round(element.scrollLeft / element.clientWidth)));
  }

  function scrollHeadlinePage(index: number) {
    const element = options.subChannelsContainer.value;
    element?.scrollTo({ left: index * element.clientWidth, behavior: 'smooth' });
  }

  function isSubChannelSelected(channel: { url: string }): boolean {
    const current = selectedHeadlineSubChannelUrl.value;
    if (!current) return false;
    const channelUrl = normalizeSubChannelUrl(channel.url);
    return current === channelUrl || current === channel.url.trim();
  }

  const isProductSelectorActive = computed(() => {
    if (!options.isHeadlineTab.value) return false;
    const current = selectedHeadlineSubChannelUrl.value;
    if (!current) return false;
    const channel = headlineSubChannels.value.find(isSubChannelSelected);
    return Boolean(
      channel && (
        channel.title.includes('选机')
        || channel.url.includes('productSelector')
        || channel.url.includes('filter')
        || channel.url.includes('/product/filter')
      )
    );
  });

  function updateHeadlineQuickLinks(items: any[]) {
    const card = items.find((item) =>
      item?.entityTemplate === 'iconLinkGridCard'
      || item?.entity_template === 'iconLinkGridCard'
    );
    const entities = Array.isArray(card?.entities) ? card.entities : [];
    if (entities.length > 0) {
      // APK 从 Entity.extraData 中读取网格配置，接口可能返回 JSON 字符串或对象。
      let extra = card.extraData ?? card.extra_data;
      if (typeof extra === 'string') {
        try { extra = JSON.parse(extra); } catch { extra = null; }
      }
      const config = extra && typeof extra === 'object' && !Array.isArray(extra) ? { ...card, ...extra } : card;
      headlineGridConfig.value = {
        column: Math.max(0, Math.floor(Number(config.column) || 0)),
        row: Math.max(0, Math.floor(Number(config.row) || 0)),
        pagination: String(config.pagination) === 'true',
      };
      headlinePage.value = 0;
      if (options.subChannelsContainer.value) options.subChannelsContainer.value.scrollLeft = 0;
      headlineQuickLinks.value = entities;
      failedHeadlineSubChannelLogos.clear();
    }
  }

  function markHeadlineSubChannelLogoFailed(key: string) {
    failedHeadlineSubChannelLogos.add(key);
  }

  function updateHeadlineNestedSubChannels(items: any[]) {
    const card = items.find((item) => {
      const template = String(item?.entityTemplate || item?.entity_template || '').trim();
      return (template === 'iconTabLinkGridCard' || template === 'iconLinkGridCard')
        && Array.isArray(item?.entities)
        && item.entities.some((entity: any) => String(entity?.url || '').trim());
    });
    if (!card || !Array.isArray(card.entities)) return;

    const channels = card.entities
      .map((entity: any, index: number) => {
        const title = String(entity?.title || '').trim();
        const url = String(entity?.url || '').trim();
        if (!title || !url || isCoolapkNativeAdClickUrl(url)) return null;
        return {
          key: String(entity?.entityId ?? entity?.entity_id ?? entity?.id ?? url ?? index),
          title,
          url,
        };
      })
      .filter((channel: { key: string; title: string; url: string } | null): channel is { key: string; title: string; url: string } => Boolean(channel));

    if (channels.length > 0) {
      headlineNestedSubChannels.value = channels;
      if (!selectedHeadlineNestedSubChannelUrl.value) {
        selectedHeadlineNestedSubChannelUrl.value = channels[0].url;
      }
    }
  }

  const hotRanks = ref<DiscoveryEntity[]>([]);
  const hotTopicCards = ref<DiscoveryEntity[]>([]);
  const hotSearches = ref<DiscoveryEntity[]>([]);
  const hotChannels = ref<DiscoveryEntity[]>([]);
  const hotChannelsFixed = ref(false);
  const selectedHotChannelUrl = ref('');

  /** APK selectorLinkCard 的标题、顺序和请求地址由服务端决定，不拼接分类参数或持久化选择。 */
  function updateHotNavigation(items: DiscoveryEntity[]) {
    const ranks = items.find(item => item.entityTemplate === 'iconLinkGridCard');
    if (ranks?.entities) hotRanks.value = ranks.entities;
    const topics = items.filter(item => item.entityTemplate === 'iconMiniGridCard');
    if (topics.length) hotTopicCards.value = topics;
    const searches = items.find(item => item.entityTemplate === 'capsuleListCard');
    if (searches?.entities) hotSearches.value = searches.entities;
    const selector = items.find(item => item.entityTemplate === 'selectorLinkCard');
    if (!selector?.entities?.length) return;
    hotChannels.value = selector.entities.filter(item => item.url && item.title);
    let extra: Record<string, unknown> = {};
    try { extra = selector.extraDataArr as Record<string, unknown> || (typeof selector.extraData === 'string' ? JSON.parse(selector.extraData) : selector.extraData) || {}; } catch { /* 缺失样式参数时仍显示服务端分类。 */ }
    hotChannelsFixed.value = String(extra.cardFixedToTop) === '1';
    if (!hotChannels.value.some(item => item.url === selectedHotChannelUrl.value)) {
      const selected = hotChannels.value.find(item => item.title === extra.selectedTab) || hotChannels.value[0];
      selectedHotChannelUrl.value = String(selected?.url || '');
    }
  }

  function openHotHeaderEntity(entity: DiscoveryEntity) {
    const url = String(entity.url || '');
    if (url.startsWith('searchTab://')) {
      const keyword = new URL(url).searchParams.get('keyword') || String(entity.title || '');
      options.quickSearch(keyword);
    } else if (/^#?\/topic\/tagList(?:\?|$)/.test(url)) {
      void options.router.push({ path: '/page', query: { url, title: String(entity.title || '热点话题'), renderer: 'discovery' } });
    } else options.openPageEntity(entity);
  }

  function resetHeadlineCursor(opts: { preserveNested?: boolean } = {}) {
    const preserveNested = opts.preserveNested === true;
    headlineCursor.firstItem = '';
    headlineCursor.lastItem = '';
    headlinePageContext.value = '';
    if (!preserveNested) headlineResolvedUrl.value = '';
    headlineDiscoveryItems.value = [];
    headlineUserItems.value = [];
    if (!preserveNested) {
      headlineNestedSubChannels.value = [];
      selectedHeadlineNestedSubChannelUrl.value = '';
    }
  }

  function updateHeadlineCursor(items: any[], isFirstPage: boolean) {
    const ids = items.map(getFeedEntityId).filter(Boolean);
    if (!ids.length) return;
    // 第一页返回后更新刷新锚点；加载更多不能改变列表首条。
    if (isFirstPage || !headlineCursor.firstItem) headlineCursor.firstItem = ids[0];
    headlineCursor.lastItem = ids[ids.length - 1];
    const lastItem = items[items.length - 1];
    headlinePageContext.value = String(
      lastItem?.pageContext
        ?? lastItem?.page_context
        ?? lastItem?.extraData?.pageContext
        ?? lastItem?.extra_data?.pageContext
        ?? ''
    ).trim();
  }

  async function getHeadlineSubChannelData(
    url: string,
    title: string,
    subTitle: string,
    page: number,
  ) {
    const sequence = options.getFeedRequestSequence();
    const targetUrl = normalizeHeadlinePageUrl(headlineResolvedUrl.value || url);
    const isProductSelector = targetUrl.includes('filter') || targetUrl.includes('product') || title.includes('选机');

    // 1. 如果是选机中心入口，优先请求酷安官方数码分类/选机数据
    if (isProductSelector) {
      try {
        const productPageRes: any = await CoolapkTauriAPI.getDiscoveryPageData({
          url: targetUrl.startsWith('#') ? targetUrl : '#/product/categoryList',
          title: title || '选机中心',
          subTitle: subTitle || '数码库',
          page,
          firstItem: headlineCursor.firstItem,
          lastItem: headlineCursor.lastItem,
          pageContext: headlinePageContext.value,
        });
        if (sequence !== options.getFeedRequestSequence()) return;
        if (productPageRes && productPageRes.data && Array.isArray(productPageRes.data) && productPageRes.data.length > 0) {
          if (page === 1) updateHeadlineNestedSubChannels(productPageRes.data);
          return productPageRes;
        }
      } catch (e) {
        console.warn('选机中心 discovery 请求重定向:', e);
      }

      try {
        const catRes: any = await CoolapkTauriAPI.getProductCategoryList();
        if (catRes && catRes.data && Array.isArray(catRes.data) && catRes.data.length > 0) {
          return catRes;
        }
      } catch (e) {
        console.warn('getProductCategoryList 失败:', e);
      }
    }

    // 2. 通用发现页请求
    try {
      const res: any = await CoolapkTauriAPI.getDiscoveryPageData({
        url: targetUrl,
        title,
        subTitle,
        page,
        firstItem: headlineCursor.firstItem,
        lastItem: headlineCursor.lastItem,
        pageContext: headlinePageContext.value,
      });
      // 关闭快捷入口后，迟到的响应不能恢复子栏目或触发下一次请求。
      if (sequence !== options.getFeedRequestSequence()) return;
      if (res && res.data && Array.isArray(res.data) && res.data.length > 0) {
        const items = res.data;
        if (page === 1) updateHeadlineNestedSubChannels(items);
        const nextUrl = page === 1 ? findDefaultHeadlineSubPage(items) : '';
        if (nextUrl && targetUrl !== normalizeHeadlinePageUrl(nextUrl)) {
          headlineResolvedUrl.value = normalizeHeadlinePageUrl(nextUrl);
          // 自动拉取默认子 Tab（如优质酷友）的榜单/动态数据
          try {
            const subRes: any = await CoolapkTauriAPI.getDiscoveryPageData({
              url: headlineResolvedUrl.value,
              title,
              subTitle,
              page,
              firstItem: headlineCursor.firstItem,
              lastItem: headlineCursor.lastItem,
              pageContext: headlinePageContext.value,
            });
            if (subRes && subRes.data && Array.isArray(subRes.data) && subRes.data.length > 0) {
              return subRes;
            }
          } catch (e) {
            console.warn('子 Tab 自动拉取异常:', e);
          }
        } else {
          headlineResolvedUrl.value = targetUrl;
        }
        return res;
      }
    } catch (err) {
      console.warn('getDiscoveryPageData 请求异常，尝试降级:', err);
    }

    // 3. 降级 1: 若涉及产品库，调用 getProductList
    if (targetUrl.includes('product')) {
      try {
        const productRes: any = await CoolapkTauriAPI.getProductList(targetUrl, title, subTitle, page);
        if (productRes && productRes.data && Array.isArray(productRes.data) && productRes.data.length > 0) {
          return productRes;
        }
      } catch (e) {
        console.warn('getProductList 降级失败:', e);
      }
    }

    // 4. 降级 2: 通用板块数据流 getBoardFeeds
    return await CoolapkTauriAPI.getBoardFeeds(targetUrl, page);
  }

  function selectHotChannel(channel: DiscoveryEntity) {
    if (!channel.url || selectedHotChannelUrl.value === channel.url) return;
    selectedHotChannelUrl.value = channel.url;
    // 连续切换时允许立即发起新分类，迟到的旧结果不能覆盖当前选择。
    options.bumpFeedRequestSequence();
    options.clearLoadingFlags();
    options.resetFeedScroll();
    void options.loadFeeds(true);
  }

  function isDefaultFollowSubChannel(channel: HomeSubChannel): boolean {
    if (Object.keys(channel.requestArgs).length > 0) return false;
    const firstChannel = followSubChannels.value[0];
    if (firstChannel?.key === channel.key) return true;
    const channelUrl = normalizeSubChannelUrl(channel.url).replace(/^#/, '');
    const parentUrl = normalizeSubChannelUrl(options.currentActiveTabObj.value?.url || options.activeTab.value).replace(/^#/, '');
    return !channelUrl
      || channelUrl === parentUrl
      || /\/user\/followFeedList(?:\?|$)/i.test(channelUrl);
  }

  function isFollowSubChannelSelected(channel: HomeSubChannel): boolean {
    return activeFollowSubChannelKey.value === channel.key;
  }

  function selectFollowSubChannel(channel: HomeSubChannel) {
    if (selectedFollowSubChannelKey.value === channel.key) return;
    selectedFollowSubChannelKey.value = channel.key;
    options.resetFeedScroll();
    void options.loadFeeds(true);
  }

  function handleHomeSubChannelSelected(selection: HomeSubChannelSelection) {
    pendingFollowSubChannelKey.value = selection.subChannel.key;
    if (options.activeTab.value !== selection.parentKey) {
      options.activeTab.value = selection.parentKey;
      return;
    }
    selectedFollowSubChannelKey.value = selection.subChannel.key;
    pendingFollowSubChannelKey.value = '';
    options.resetFeedScroll();
    void options.loadFeeds(true);
  }

  function openHeadlineSubChannel(channel: { title: string; url: string; subTitle: string }) {
    const url = normalizeSubChannelUrl(channel.url);
    if (!url) return;

    // 如果非酷安内部地址的纯外链，才调用外部浏览器
    if (/^https?:\/\//i.test(url)) {
      void CoolapkTauriAPI.openUrl(url, options.externalLinkMode());
      return;
    }

    // 如果再次点击已选中的子栏目，则取消选中切回默认全部头条流
    if (isSubChannelSelected(channel)) {
      selectedHeadlineSubChannelUrl.value = '';
      headlineDiscoveryItems.value = [];
      headlineUserItems.value = [];
      headlineResolvedUrl.value = '';
      selectedHeadlineNestedSubChannelUrl.value = '';
      resetHeadlineCursor();
      void options.loadFeeds(true);
    } else {
      selectedHeadlineSubChannelUrl.value = url;
      headlineDiscoveryItems.value = [];
      headlineUserItems.value = [];
      headlineResolvedUrl.value = '';
      selectedHeadlineNestedSubChannelUrl.value = '';
      resetHeadlineCursor();
      if (!isProductSelectorActive.value) {
        void options.loadFeeds(true);
      }
    }
  }

  function openHeadlineNestedSubChannel(channel: { title: string; url: string }) {
    const url = channel.url.trim();
    if (!url) return;
    selectedHeadlineNestedSubChannelUrl.value = url;
    headlineResolvedUrl.value = normalizeHeadlinePageUrl(url);
    headlineCursor.firstItem = '';
    headlineCursor.lastItem = '';
    headlinePageContext.value = '';
    headlineDiscoveryItems.value = [];
    headlineUserItems.value = [];
    options.resetFeedsForNestedSwitch();
    void options.loadFeeds(true);
  }

  function openHeadlineUser(item: any) {
    const uid = String(item?.uid || item?.entityId || '').trim();
    if (uid) void options.router.push(`/user/${encodeURIComponent(uid)}`);
  }

  return {
    headlineCursor,
    headlinePageContext,
    headlineResolvedUrl,
    selectedHeadlineSubChannelUrl,
    failedHeadlineSubChannelLogos,
    headlineQuickLinks,
    headlineGridConfig,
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
    updateHeadlineNestedSubChannels,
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
  };
}
