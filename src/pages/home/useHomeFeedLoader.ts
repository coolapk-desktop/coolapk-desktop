import { nextTick, reactive, ref, type ComputedRef, type Ref } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import type { ConfigPageTab } from '../../types/settings';
import type { DiscoveryEntity } from '../../types/discovery';
import { isFollowUpdateCard } from '../../utils/followUpdates';
import { hasFeedRenderableContent, shouldHideFeed } from '../../utils/feedFilter';
import { describeApiError } from '../../utils/apiErrorMessage';
import { parseDiscoveryPage } from '../../utils/discovery';
import type { HomeSubChannel } from '../../utils/homeTabs';
import {
  extractHeadlineUserItems,
  isHeadlineConfigTab,
  isHeadlineFeedSubChannel,
  isHotConfigTab,
  normalizeSubChannelUrl,
} from './homeTabHelpers';

export interface UseHomeFeedLoaderOptions {
  selected: () => boolean;
  embedded: () => boolean;
  routePath: () => string;
  pagerMoving: Ref<boolean>;
  settings: () => any;
  activeTab: Ref<string>;
  serverTabs: Ref<ConfigPageTab[]>;
  orderedDynamicTabs: ComputedRef<ConfigPageTab[]>;
  isHeadlineTab: ComputedRef<boolean>;
  isHotTab: ComputedRef<boolean>;
  isFollowingTab: ComputedRef<boolean>;
  isPageEntityTab: ComputedRef<boolean>;
  isCursorFeedTab: ComputedRef<boolean>;
  isDoubleColumn: ComputedRef<boolean>;
  feedScrollContainer: Ref<HTMLElement | null>;
  headlineSubChannels: ComputedRef<Array<{
    key: string;
    title: string;
    url: string;
    subTitle: string;
    logo: string;
    icon: string;
  }>>;
  isSubChannelSelected: (channel: { url: string }) => boolean;
  selectedHeadlineSubChannelUrl: Ref<string>;
  selectedHeadlineNestedSubChannelUrl: Ref<string>;
  headlineCursor: { firstItem: string; lastItem: string };
  headlineDiscoveryItems: Ref<any[]>;
  headlineUserItems: Ref<any[]>;
  resetHeadlineCursor: (opts?: { preserveNested?: boolean }) => void;
  updateHeadlineCursor: (items: any[], isFirstPage: boolean) => void;
  updateHeadlineQuickLinks: (items: any[]) => void;
  getHeadlineSubChannelData: (url: string, title: string, subTitle: string, page: number) => Promise<any>;
  hotChannels: Ref<DiscoveryEntity[]>;
  selectedHotChannelUrl: Ref<string>;
  updateHotNavigation: (items: DiscoveryEntity[]) => void;
  selectedFollowSubChannel: ComputedRef<HomeSubChannel | undefined>;
  isDefaultFollowSubChannel: (channel: HomeSubChannel) => boolean;
  getVisibleFeeds: () => any[];
}

export function useHomeFeedLoader(options: UseHomeFeedLoaderOptions) {
  const page = ref(1);
  const feeds = ref<any[]>([]);
  // 单独保存官方横向卡片，避免被动态过滤丢弃或重复渲染。
  const followingUpdateFeeds = ref<any[]>([]);
  const pageEntities = ref<DiscoveryEntity[]>([]);
  const pageEntityCursor = reactive({ firstItem: '', lastItem: '', pageContext: '' });
  const feedCursor = reactive({ firstItem: '', lastItem: '', pageContext: '' });
  const loading = ref(false);
  const loadingMore = ref(false);
  const noMore = ref(false);
  const error = ref('');
  const errorTitle = ref('');
  const prefetchBuffer = ref<any[]>([]);
  const prefetchPage = ref(2);
  const isPrefetching = ref(false);
  let feedRequestSequence = 0;

  function getFeedRequestSequence() {
    return feedRequestSequence;
  }

  function bumpFeedRequestSequence() {
    feedRequestSequence += 1;
    return feedRequestSequence;
  }

  function clearLoadingFlags() {
    loading.value = false;
    loadingMore.value = false;
  }

  function resetFeedsForNestedSwitch() {
    feeds.value = [];
    page.value = 1;
    noMore.value = false;
  }

  /** 动态从 GET /v6/main/init 获取全量 Tab 配置（完全对齐 APK dt8.m45234 / Card 2） */
  async function fetchTabConfig() {
    try {
      const res: any = await CoolapkTauriAPI.getTabConfig();
      const data = res?.data || [];
      // 官方 Card 2 首页配置实体（entityId: 6390 / entityTemplate: configCard / title: 首页）
      const configCard = data.find(
        (item: any) => item.entityId === '6390' || (item.entityTemplate === 'configCard' && (item.title === '首页' || (item.title || '').includes('TAB配置')))
      );

      if (configCard && configCard.entities && Array.isArray(configCard.entities)) {
        options.serverTabs.value = configCard.entities;
      }
    } catch (err) {
      console.warn('获取 Tab 配置失败', err);
    }
  }

  /** 动态依据 Tab 的 url / page_name 请求数据流 */
  async function fetchTabApi(tabKey: string, p: number, background = false) {
    const matchedTab = options.orderedDynamicTabs.value.find(
      t => (t.page_name || t.url || String(t.id || t.title)) === tabKey
    );

    if (matchedTab ? isHeadlineConfigTab(matchedTab) : tabKey === 'digest' || tabKey === 'V9_HOME_TAB_HEADLINE' || tabKey === '/main/headline') {
      const selectedSubChannel = options.headlineSubChannels.value.find(
        channel => options.isSubChannelSelected(channel)
      );
      if (selectedSubChannel) {
        const selectedUrl = normalizeSubChannelUrl(selectedSubChannel.url);
        if (selectedUrl.startsWith('/t/')) {
          const tag = decodeURIComponent(selectedUrl.slice(3).split('?')[0]).trim();
          if (tag) {
            return await CoolapkTauriAPI.getTopicFeeds(tag, p);
          }
        }
        // 投票入口直接指向 feed/digestList；APK 返回的是带 vote.options 的动态列表，
        // 不经过 discovery page 的卡片解析，否则会被误识别成普通排行榜实体。
        if (isHeadlineFeedSubChannel(selectedUrl)) {
          return await CoolapkTauriAPI.getBoardFeeds(selectedUrl, p);
        }
        return await options.getHeadlineSubChannelData(
          selectedUrl,
          selectedSubChannel.title,
          selectedSubChannel.subTitle,
          p,
        );
      }
      return await CoolapkTauriAPI.getIndexV8EntitiesPaged({
        page: p,
        // 对齐 APK：刷新传首条，加载更多传末条，避免刷新退回无游标的旧推荐。
        firstItem: p === 1 ? options.headlineCursor.firstItem : '',
        lastItem: p > 1 ? options.headlineCursor.lastItem : '',
      });
    }

    if (matchedTab ? isHotConfigTab(matchedTab) : options.isHotTab.value) {
      // 首次读取官方热榜首页及默认今日热门，后续沿用选中实体的完整 URL 与分页游标。
      return await CoolapkTauriAPI.getDiscoveryPageData({
        url: options.selectedHotChannelUrl.value || matchedTab?.page_name || matchedTab?.url || 'V9_HOME_TAB_RANKING',
        title: options.hotChannels.value.find(item => item.url === options.selectedHotChannelUrl.value)?.title || matchedTab?.title || '热榜',
        page: p,
        firstItem: '',
        lastItem: p > 1 ? feedCursor.lastItem : '',
        pageContext: p > 1 ? feedCursor.pageContext : '',
      });
    }

    const targetUrl = matchedTab ? (matchedTab.url || matchedTab.page_name || '') : tabKey;

    if (options.isFollowingTab.value) {
      const subChannel = options.selectedFollowSubChannel.value;
      if (!subChannel || options.isDefaultFollowSubChannel(subChannel)) {
        return await CoolapkTauriAPI.getFollowingFeeds(p);
      }
      return await CoolapkTauriAPI.getDiscoveryPageData({
        url: normalizeSubChannelUrl(subChannel.url) || targetUrl,
        title: subChannel.title || matchedTab?.title || '',
        subTitle: subChannel.subTitle || matchedTab?.subTitle || '',
        page: p,
        requestArgs: subChannel.requestArgs,
      });
    }

    if (options.isPageEntityTab.value) {
      return await CoolapkTauriAPI.getDiscoveryPageData({
        url: targetUrl,
        title: matchedTab?.title || '',
        subTitle: matchedTab?.subTitle || '',
        page: p,
        firstItem: p <= 1 ? pageEntityCursor.firstItem : '',
        lastItem: p <= 1 ? '' : pageEntityCursor.lastItem,
        pageContext: p <= 1 ? '' : pageEntityCursor.pageContext,
      });
    }

    if (options.isCursorFeedTab.value) {
      return await CoolapkTauriAPI.getDiscoveryPageData({
        url: targetUrl,
        title: matchedTab?.title || '',
        subTitle: matchedTab?.subTitle || '',
        page: p,
        // 官方 DataListFragment 的加载更多分支只传 lastItem/pageContext，firstItem 保持为空。
        firstItem: '',
        lastItem: p <= 1 ? '' : feedCursor.lastItem,
        pageContext: p <= 1 ? '' : feedCursor.pageContext,
      });
    }

    // 1. 如果匹配到具体 URL，调用通用板块/页面数据流
    if (targetUrl) {
      return await CoolapkTauriAPI.getBoardFeeds(targetUrl, p, background);
    }

    // 2. 默认保底请求
    return await CoolapkTauriAPI.getHeadlineFeeds(p);
  }

  async function prefetchNextPage() {
    if (options.isHeadlineTab.value || options.isPageEntityTab.value || options.isCursorFeedTab.value || isPrefetching.value || noMore.value) return;
    isPrefetching.value = true;
    const sequence = feedRequestSequence;
    try {
      const nextP = page.value;
      const res: any = await fetchTabApi(options.activeTab.value, nextP, true);
      if (sequence !== feedRequestSequence) return;
      if (res && res.data && Array.isArray(res.data)) {
        const validItems = res.data.filter((item: any) => !isFollowUpdateCard(item) && hasFeedRenderableContent(item) && !shouldHideFeed(item, options.settings()));
        if (validItems.length > 0) {
          prefetchBuffer.value = validItems;
          prefetchPage.value = nextP + 1;
        }
      }
    } catch (e) {
      console.warn('首页静默预取下一页异常:', e);
    } finally {
      isPrefetching.value = false;
    }
  }

  async function loadFeeds(isRefresh: boolean = false) {
    if (loading.value || (loadingMore.value && !isRefresh)) return;
    if (!isRefresh && noMore.value) return;
    const sequence = ++feedRequestSequence;

    if (isRefresh) {
      // 清空列表前保留默认头条的刷新锚点，子栏目继续使用各自的重置逻辑。
      const headlineRefreshAnchor = options.isHeadlineTab.value && !options.selectedHeadlineSubChannelUrl.value ? options.headlineCursor.firstItem : '';
      page.value = 1;
      noMore.value = false;
      feeds.value = [];
      followingUpdateFeeds.value = [];
      pageEntities.value = [];
      pageEntityCursor.firstItem = '';
      pageEntityCursor.lastItem = '';
      pageEntityCursor.pageContext = '';
      feedCursor.firstItem = '';
      feedCursor.lastItem = '';
      feedCursor.pageContext = '';
      prefetchBuffer.value = [];
      if (options.isHeadlineTab.value) {
        options.resetHeadlineCursor({ preserveNested: Boolean(options.selectedHeadlineNestedSubChannelUrl.value) });
        options.headlineCursor.firstItem = headlineRefreshAnchor;
      }
      loading.value = true;
    } else {
      if (noMore.value) return;
      loadingMore.value = true;
    }
    error.value = '';
    errorTitle.value = '';

    try {
      let validItems: any[] = [];
      let rawItems: any[] = [];

      if (options.isPageEntityTab.value) {
        const res: any = await fetchTabApi(options.activeTab.value, page.value);
        if (sequence !== feedRequestSequence) return;
        const parsed = parseDiscoveryPage(res, page.value);
        const incoming = parsed.items;
        if (isRefresh) {
          pageEntities.value = incoming;
        } else {
          // 去重只对有稳定键（entityId/id/url）的实体生效：getEntityKey 无稳定键时
          // 回退 entityTemplate-index，而两侧索引基数不同（0..n-1 vs n..）永远不相等，
          // 混入索引键既挡不住重复也可能误伤，因此无稳定键的实体直接放行不去重。
          const entityStableKey = (item: any): string => {
            const key = (item?.entityId ?? item?.id ?? item?.url);
            return key === undefined || key === null ? '' : String(key);
          };
          const existingKeys = new Set(pageEntities.value.map(entityStableKey).filter(Boolean));
          pageEntities.value = [
            ...pageEntities.value,
            ...incoming.filter((item: any) => {
              const key = entityStableKey(item);
              if (!key) return true;
              if (existingKeys.has(key)) return false;
              existingKeys.add(key);
              return true;
            }),
          ];
        }
        pageEntityCursor.firstItem = parsed.firstItem;
        pageEntityCursor.lastItem = parsed.lastItem;
        pageEntityCursor.pageContext = parsed.pageContext || '';
        page.value += 1;
        noMore.value = incoming.length === 0 || !parsed.hasMore;
        return;
      }

      // 预取缓冲区里存的是过滤后的条目，服务端原始条数已不可知；
      // 该路径不能参与 noMore 判定，终止与否交给下一次真实请求收敛。
      let fromPrefetchBuffer = false;
      let skipFeedListWrite = false;
      if (!isRefresh && !options.isHeadlineTab.value && prefetchBuffer.value.length > 0) {
        validItems = prefetchBuffer.value;
        prefetchBuffer.value = [];
        page.value = prefetchPage.value;
        fromPrefetchBuffer = true;
      } else {
        const res: any = await fetchTabApi(options.activeTab.value, page.value);
        if (sequence !== feedRequestSequence) return;
        if (options.isCursorFeedTab.value) {
          const parsed = parseDiscoveryPage(res, page.value);
          feedCursor.firstItem = parsed.firstItem;
          feedCursor.lastItem = parsed.lastItem;
          feedCursor.pageContext = parsed.pageContext || '';
        }
        if (res && res.data && Array.isArray(res.data)) {
          rawItems = res.data;
          if (options.isHotTab.value) options.updateHotNavigation(rawItems);
          if (options.isFollowingTab.value && rawItems.some(isFollowUpdateCard)) followingUpdateFeeds.value = rawItems.filter(isFollowUpdateCard);
          if (options.isHeadlineTab.value && !options.selectedHeadlineSubChannelUrl.value && page.value === 1) options.updateHeadlineQuickLinks(rawItems);
          validItems = rawItems.filter((item: any) => !isFollowUpdateCard(item) && hasFeedRenderableContent(item) && !shouldHideFeed(item, options.settings()));
          if (
            options.isHeadlineTab.value
            && options.selectedHeadlineSubChannelUrl.value
            && !isHeadlineFeedSubChannel(options.selectedHeadlineSubChannelUrl.value)
          ) {
            const incomingUsers = extractHeadlineUserItems(rawItems);
            const incomingDiscoveryItems = rawItems.filter((item: any) => {
              if (!item || typeof item !== 'object') return false;
              const template = String(item?.entityTemplate || item?.entity_template || '').trim();
              const entityType = String(item?.entityType || item?.entity_type || '').toLowerCase();
              const isNavCard = template === 'iconTabLinkGridCard'
                || template === 'iconLinkGridCard'
                || template === 'selectorLinkGridCard'
                || (Array.isArray(item?.entities) && item.entities.length > 0 && template.toLowerCase().includes('linkgrid'));
              return template !== 'configCard' && !isNavCard && !entityType.includes('user');
            });
            if (isRefresh) {
              options.headlineUserItems.value = incomingUsers;
              options.headlineDiscoveryItems.value = incomingDiscoveryItems;
            } else {
              const existingUsers = new Set(options.headlineUserItems.value.map((item) => String(item.uid || item.entityId || item.id)));
              options.headlineUserItems.value.push(...incomingUsers.filter((item) => !existingUsers.has(String(item.uid || item.entityId || item.id))));
              const existingDiscovery = new Set(options.headlineDiscoveryItems.value.map((item) => String(item.entityId || item.id || item.url)));
              options.headlineDiscoveryItems.value.push(...incomingDiscoveryItems.filter((item) => !existingDiscovery.has(String(item.entityId || item.id || item.url))));
            }
            if (options.headlineDiscoveryItems.value.length > 0 || options.headlineUserItems.value.length > 0 || validItems.length === 0) {
              skipFeedListWrite = true;
            }
          }
        }
        page.value++;
      }

      if (options.isHeadlineTab.value) {
        if (rawItems.length === 0) noMore.value = true;
        // 游标必须取服务端原始条目（rawItems）：validItems 是过滤后的展示集，
        // 页末恰好是被隐藏动态时用它会把游标停在错误位置，加载更多会跳过或重复。
        else options.updateHeadlineCursor(rawItems, page.value === 2);
      } else if (options.isHotTab.value) {
        noMore.value = !rawItems.some(hasFeedRenderableContent);
      } else if (!fromPrefetchBuffer && rawItems.length === 0) {
        // 终止条件只依据服务端原始条数：展示侧过滤后剩 1-2 条不代表服务端没有下一页，
        // 用 validItems 计数会把「过滤掉了几条」误判成「没有更多内容了」。
        noMore.value = true;
      }

      if (!skipFeedListWrite) {
        if (isRefresh) {
          const seenIds = new Set<string>();
          feeds.value = validItems.filter((item) => {
            const key = item?.id === undefined || item?.id === null ? '' : String(item.id);
            if (!key) return true;
            if (seenIds.has(key)) return false;
            seenIds.add(key);
            return true;
          });
        } else {
          const existingIds = new Set(feeds.value.map((item) => (item?.id === undefined || item?.id === null ? '' : String(item.id))).filter(Boolean));
          const uniqueNew = validItems.filter((item) => {
            const key = item?.id === undefined || item?.id === null ? '' : String(item.id);
            if (!key) return true;
            if (existingIds.has(key)) return false;
            existingIds.add(key);
            return true;
          });
          feeds.value.push(...uniqueNew);
        }
      }

      if (!options.isHeadlineTab.value && !options.isCursorFeedTab.value) {
        setTimeout(() => {
          prefetchNextPage();
        }, 200);
      }
    } catch (err: any) {
      if (sequence === feedRequestSequence) {
        // 403 风控、限流、验证码等失败形态都翻译成用户能看懂并照做的提示。
        const described = describeApiError(err, '加载动态失败');
        errorTitle.value = described.title;
        error.value = described.message;
      }
    } finally {
      if (sequence === feedRequestSequence) { loading.value = false; loadingMore.value = false; }
    }
    // 追加数据后重新检查短列，首屏不足或两列高度差较大时不必再滚动一次。
    if (sequence === feedRequestSequence && !error.value) scheduleFeedEndCheck();
  }

  function loadNearFeedEnd(el: HTMLElement) {
    if (!options.selected() || options.pagerMoving.value || loading.value || loadingMore.value || noMore.value) return;
    let remaining = 0;
    let threshold = 250;
    const columns = options.isDoubleColumn.value ? Array.from(el.querySelectorAll<HTMLElement>('.feed-waterfall-column')) : [];
    // 单列布局中的容器使用 display: contents，只有实际双列才按较短一列提前一个可视屏加载。
    if (columns.length === 2 && columns.every(column => getComputedStyle(column).display === 'flex')) {
      const clientHeight = el.clientHeight;
      const viewportBottom = el.getBoundingClientRect().top + el.clientTop + clientHeight;
      remaining = Math.min(...columns.map(column => column.getBoundingClientRect().bottom)) - viewportBottom;
      threshold = Math.max(480, clientHeight);
    } else {
      remaining = el.scrollHeight - el.scrollTop - el.clientHeight;
    }
    if (remaining < threshold) void loadFeeds(false);
  }

  let pendingFeedEndCheck = false;

  function scheduleFeedEndCheck() {
    if (pendingFeedEndCheck || !options.selected() || options.pagerMoving.value || loading.value || loadingMore.value || noMore.value || error.value) return;
    pendingFeedEndCheck = true;
    void nextTick(() => {
      pendingFeedEndCheck = false;
      const el = options.feedScrollContainer.value;
      if (!error.value && el && el.clientHeight > 0) loadNearFeedEnd(el);
    });
  }

  function handleScroll(e: Event) {
    loadNearFeedEnd(e.currentTarget as HTMLElement);
  }

  function resetFeedScroll() {
    if (!options.feedScrollContainer.value) return;
    options.feedScrollContainer.value.scrollTop = 0;
    options.feedScrollContainer.value.scrollLeft = 0;
  }

  const navIndex = ref(-1);
  const cardEls: (HTMLElement | null)[] = [];
  const cardInstances: any[] = [];

  function setCardRef(el: unknown, idx: number) {
    cardInstances[idx] = el;
    const candidate = el as any;
    const element = candidate?.$el instanceof HTMLElement ? candidate.$el : candidate;
    cardEls[idx] = element instanceof HTMLElement ? element : null;
  }

  function handleFeedNav(delta: number) {
    const visibleFeeds = options.getVisibleFeeds();
    if (visibleFeeds.length === 0) return;
    let next = navIndex.value + delta;
    if (next < 0) next = 0;
    if (next >= visibleFeeds.length) next = visibleFeeds.length - 1;
    if (next === navIndex.value && delta > 0) return;
    navIndex.value = next;
    const el = cardEls[next];
    if (el) {
      el.scrollIntoView({ behavior: options.settings().reduceMotion ? 'auto' : 'smooth', block: 'center' });
    }
  }

  const onNavNext = () => handleFeedNav(1);
  const onNavPrev = () => handleFeedNav(-1);
  const onNavComment = () => {
    const visibleFeeds = options.getVisibleFeeds();
    if (visibleFeeds.length === 0) return;
    if (navIndex.value < 0 || navIndex.value >= visibleFeeds.length) {
      navIndex.value = 0;
    }
    const inst = cardInstances[navIndex.value];
    if (inst && typeof inst.toggleComments === 'function') {
      void inst.toggleComments();
      return;
    }
    const el = cardEls[navIndex.value];
    if (el) {
      const commentBtn = el.querySelector('button[title="评论"], .action-btn[aria-label*="评论"], .btn-action-comment');
      if (commentBtn instanceof HTMLElement) commentBtn.click();
    }
  };
  const onRefreshFeeds = () => {
    if (!loading.value && !loadingMore.value) loadFeeds(true);
  };

  /** 单击「首页」：回到列表顶部。 */
  const onHomeTabScrollTop = () => resetFeedScroll();

  /**
   * 双击「首页」：回到顶部后按当前栏目重新拉取第一页。
   *
   * 直接复用栏目切换那条链路（resetFeedScroll + loadFeeds(true)），所以刷新拿到的是
   * 当前选中栏目（关注 / 热榜 / 快讯 / 服务端下发的任意频道）的最新内容，不会串到别的栏目。
   */
  const onHomeTabRefresh = () => {
    if (options.embedded() && (!options.selected() || options.routePath() !== '/')) return;
    if (loading.value || loadingMore.value) return;
    resetFeedScroll();
    onRefreshFeeds();
  };

  function handleFeedDeleted(id: string | number) {
    feeds.value = feeds.value.filter((f: any) => String(f.id) !== String(id));
  }

  // 下拉仅刷新当前栏目，不切换筛选、路由或页面实例。
  async function refreshMobilePage() {
    await loadFeeds(true);
  }

  return {
    page,
    feeds,
    followingUpdateFeeds,
    pageEntities,
    pageEntityCursor,
    feedCursor,
    loading,
    loadingMore,
    noMore,
    error,
    errorTitle,
    prefetchBuffer,
    prefetchPage,
    isPrefetching,
    navIndex,
    getFeedRequestSequence,
    bumpFeedRequestSequence,
    clearLoadingFlags,
    resetFeedsForNestedSwitch,
    fetchTabConfig,
    fetchTabApi,
    prefetchNextPage,
    loadFeeds,
    loadNearFeedEnd,
    scheduleFeedEndCheck,
    handleScroll,
    resetFeedScroll,
    setCardRef,
    handleFeedNav,
    onNavNext,
    onNavPrev,
    onNavComment,
    onRefreshFeeds,
    onHomeTabScrollTop,
    onHomeTabRefresh,
    handleFeedDeleted,
    refreshMobilePage,
  };
}
