import { computed, nextTick, ref, watch, type ComputedRef, type Ref } from 'vue';
import type { RouteLocationNormalizedLoaded, Router } from 'vue-router';
import { CoolapkTauriAPI } from '../../api/coolapk';
import type { useSettingsStore } from '../../stores/settings';
import type { CategoryItem, useTopicHubStore } from '../../stores/topicHub';
import { navigateBack } from '../../utils/navigation';
import {
  TOPIC_ENTRY_URL,
  findHotCategory,
  getTopicName,
  isTopicEntity,
  itemCursor,
  normalizeCategoryList,
  normalizeCategoryText,
  normalizeCursor,
  topicKey,
} from './topicHubHelpers';

// 动画 Ghost 数据
export interface GhostAnimationData {
  title: string;
  logo: string;
  top: number;
  left: number;
  width: number;
  height: number;
  targetTop: number;
  targetLeft: number;
  targetWidth: number;
  targetHeight: number;
  isAnimating: boolean;
}

export interface UseTopicHubDataOptions {
  route: RouteLocationNormalizedLoaded;
  router: Router;
  settingsStore: ReturnType<typeof useSettingsStore>;
  topicHubStore: ReturnType<typeof useTopicHubStore>;
  viewMode: ComputedRef<'grid' | 'split'>;
  activeTopicTag: ComputedRef<string>;
  showLeftSidebarActual: ComputedRef<boolean>;
  isThreeColumnMode: ComputedRef<boolean>;
  isRightAsideUserClosed: Ref<boolean>;
  isCategoryPickerOpen: Ref<boolean>;
  isMobileSubtopicPickerOpen: Ref<boolean>;
}

export function useTopicHubData(options: UseTopicHubDataOptions) {
  const {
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
  } = options;

  const categories = ref<CategoryItem[]>([]);
  const activeCategoryUrl = ref('');
  const rawTopicItems = ref<any[]>([]);
  const loading = ref(false);
  const page = ref(1);
  const noMore = ref(false);
  const firstItemCursor = ref('');
  const lastItemCursor = ref('');
  // 切换栏目时递增版本号，丢弃旧栏目请求，防止预取结果混入当前列表。
  let topicRequestGeneration = 0;

  const sidebarSubtopicsListRef = ref<HTMLElement | null>(null);
  const subtopicItemRefs = new Map<string, HTMLElement>();

  const ghostData = ref<GhostAnimationData | null>(null);
  const subtopicScrollTimers = new Set<ReturnType<typeof setTimeout>>();
  let isUnmounted = false;

  const ghostStyle = computed(() => {
    if (!ghostData.value) return {};
    const g = ghostData.value;
    const dx = g.isAnimating ? g.targetLeft - g.left : 0;
    const dy = g.isAnimating ? g.targetTop - g.top : 0;
    const sx = g.isAnimating && g.width > 0 ? g.targetWidth / g.width : 1;
    const sy = g.isAnimating && g.height > 0 ? g.targetHeight / g.height : 1;
    return {
      top: `${g.top}px`,
      left: `${g.left}px`,
      width: `${g.width}px`,
      height: `${g.height}px`,
      transformOrigin: 'top left',
      transform: `translate3d(${dx}px, ${dy}px, 0) scale3d(${sx}, ${sy}, 1)`,
      opacity: g.isAnimating ? 0 : 1,
      transition: g.isAnimating ? 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease' : 'none',
    };
  });

  const currentCategoryTitle = computed(() => {
    const current = categories.value.find((c) => c.url === activeCategoryUrl.value);
    return current?.title || '推荐';
  });

  function setSubtopicItemRef(el: any, topic: any) {
    if (el) {
      const key = getTopicName(topic);
      subtopicItemRefs.set(key, el);
    }
  }

  function isCurrentActiveTopic(topic: any): boolean {
    return getTopicName(topic) === activeTopicTag.value;
  }

  function scrollSubtopicIntoView(tagName: string, smooth = true) {
    if (!tagName) return;
    const normalizedTarget = getTopicName(tagName).toLowerCase();

    const doScroll = () => {
      const container = sidebarSubtopicsListRef.value
        || (typeof document !== 'undefined' ? document.querySelector('.sidebar-subtopics-list') as HTMLElement : null);
      if (!container) return;

      // 1. 优先通过 key 查找对应项
      let targetEl: HTMLElement | null = null;
      for (const [key, el] of subtopicItemRefs.entries()) {
        if (getTopicName(key).toLowerCase() === normalizedTarget && el) {
          targetEl = el;
          break;
        }
      }

      // 2. 如果没找到，按 .is-active 元素查找
      if (!targetEl) {
        targetEl = (container.querySelector('.subtopic-item-wrap:has(.is-active)') as HTMLElement)
          || (container.querySelector('.is-active') as HTMLElement);
      }

      // 安全检查：只有真正找到了有效 DOM 元素且不是无效 0 高度时才滚动，绝不无故弹回 0
      if (targetEl && targetEl.offsetTop !== undefined) {
        const itemTop = targetEl.offsetTop;
        const itemH = targetEl.offsetHeight || targetEl.clientHeight || 56;
        const containerH = container.clientHeight || 500;
        const targetScrollTop = Math.max(0, itemTop - (containerH / 2) + (itemH / 2));

        if (smooth && typeof container.scrollTo === 'function') {
          container.scrollTo({
            top: targetScrollTop,
            behavior: 'smooth',
          });
        } else {
          container.scrollTop = targetScrollTop;
        }
      }
    };

    nextTick(() => {
      if (isUnmounted) return;
      requestAnimationFrame(() => {
        if (!isUnmounted) doScroll();
      });
      const timer = setTimeout(() => {
        subtopicScrollTimers.delete(timer);
        if (!isUnmounted) doScroll();
      }, 320);
      subtopicScrollTimers.add(timer);
    });
  }

  // 打开话题并触发 FLIP 动画与左侧栏视口自动居中滚动（仅从大网格进入时定位）
  function handleOpenTopic(topic: any, event: MouseEvent) {
    const cardEl = event.currentTarget as HTMLElement;
    const name = getTopicName(topic);
    const logo = topic.logo || topic.pic || topic.cover || topic.icon || '';

    // 确保当前选中的话题一定包含在左侧子话题列表中
    if (topic && !rawTopicItems.value.some((item) => getTopicName(item) === name)) {
      rawTopicItems.value.push(topic);
    }

    if (cardEl) {
      const rect = cardEl.getBoundingClientRect();
      ghostData.value = {
        title: name,
        logo,
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
        targetTop: rect.top,
        targetLeft: rect.left,
        targetWidth: rect.width,
        targetHeight: rect.height,
        isAnimating: false,
      };
    }

    topicHubStore.openTopicSplit(topic);

    // 同步推入路由历史，使顶栏全局后退按钮可回退到大网格
    if (route.query.tag !== name) {
      router.push({ path: '/topics', query: { ...route.query, tag: name } });
    }

    // 自动将左侧栏直接定位到当前点击的话题位置（居中呈现，避免滑入时先闪顶部再慢滚或被动画打断）
    scrollSubtopicIntoView(name, false);

    // 在 nextTick 获取左侧栏对应项位置并执行纯合成层 FLIP 位移动画
    nextTick(() => {
      if (isUnmounted) return;
      const targetItem = subtopicItemRefs.get(name);
      if (targetItem && ghostData.value && showLeftSidebarActual.value) {
        const targetRect = targetItem.getBoundingClientRect();
        requestAnimationFrame(() => {
          if (isUnmounted) return;
          if (ghostData.value) {
            ghostData.value.isAnimating = true;
            ghostData.value.targetTop = targetRect.top;
            ghostData.value.targetLeft = targetRect.left;
            ghostData.value.targetWidth = targetRect.width;
            ghostData.value.targetHeight = targetRect.height;
          }

          const clearTimer = setTimeout(() => {
            subtopicScrollTimers.delete(clearTimer);
            ghostData.value = null;
          }, 280);
          subtopicScrollTimers.add(clearTimer);
        });
      } else {
        ghostData.value = null;
      }
    });
  }

  // 切换子话题：保持左侧栏当前滚动位置静止不动，仅切换右侧内容
  function handleSwitchSubTopic(topic: any) {
    const name = getTopicName(topic);
    topicHubStore.openTopicSplit(topic);
    if (route.query.tag !== name) {
      router.replace({ path: '/topics', query: { ...route.query, tag: name } });
    }
  }

  function handleSelectSubtopicMobile(topic: any) {
    isMobileSubtopicPickerOpen.value = false;
    handleSwitchSubTopic(topic);
  }

  // 返回大网格
  function handleBackToGrid() {
    topicHubStore.closeTopicSplit();
    if (route.query.tag) {
      // 深链直接打开带 tag 的话题时没有上一页，退回不带 tag 的话题中心。
      const nextQuery = { ...route.query };
      delete nextQuery.tag;
      navigateBack(router, router.resolve({ path: '/topics', query: nextQuery }).fullPath);
    }
  }

  // 监听路由 query.tag 变化（响应顶栏全局后退/前进、鼠标侧键后退）
  watch(
    () => [route.path, route.query.tag] as const,
    ([path, newTag]) => {
      // 缓存中的话题页也会收到其他标签页的路由变化，不能因此关闭分屏并销毁话题列表。
      if (path !== '/topics') return;
      if (newTag && typeof newTag === 'string') {
        if (activeTopicTag.value !== newTag) {
          const targetTopic = rawTopicItems.value.find((item) => getTopicName(item) === newTag) || { title: newTag, tag: newTag };
          topicHubStore.openTopicSplit(targetTopic);
        }
      } else if (!newTag && viewMode.value === 'split') {
        topicHubStore.closeTopicSplit();
      }
    },
    { immediate: true },
  );

  // 中间动态选中事件
  function handleFeedSelected(feed: any) {
    topicHubStore.selectFeed(feed);
    if (settingsStore.settings.desktopCommentsOnRight && isThreeColumnMode.value) {
      isRightAsideUserClosed.value = false;
    }
  }

  function updateCategories(value: any, selectedUrl = ''): void {
    const nextCategories = normalizeCategoryList(value);
    categories.value = nextCategories;
    if (selectedUrl && nextCategories.some((item) => item.url === selectedUrl)) {
      activeCategoryUrl.value = selectedUrl;
    } else if (!activeCategoryUrl.value && nextCategories.length > 0) {
      activeCategoryUrl.value = nextCategories[0].url;
    }
    topicHubStore.setCategories(nextCategories, activeCategoryUrl.value);
  }

  async function fetchTopicData(url: string = TOPIC_ENTRY_URL, isLoadMore = false, allowNestedLoad = false, requestGeneration?: number) {
    if (loading.value && !allowNestedLoad && requestGeneration === undefined) return;
    const currentGeneration = requestGeneration ?? (allowNestedLoad ? topicRequestGeneration : ++topicRequestGeneration);
    if (currentGeneration !== topicRequestGeneration) return;
    loading.value = true;

    try {
      const currentPage = isLoadMore ? page.value : 1;
      const res = await CoolapkTauriAPI.getTopicHubData(url, currentPage, isLoadMore ? firstItemCursor.value : '', isLoadMore ? lastItemCursor.value : '');
      if (currentGeneration !== topicRequestGeneration) return;
      if (!isLoadMore && Array.isArray(res?.tabs) && res.tabs.length > 0) {
        const nextCategories = normalizeCategoryList(res.tabs);
        const serverSelectedUrl = normalizeCategoryText(res?.selectedUrl);
        updateCategories(nextCategories, serverSelectedUrl);
        if (url === TOPIC_ENTRY_URL) {
          const defaultCategory = findHotCategory(nextCategories);
          const defaultUrl = defaultCategory?.url || serverSelectedUrl || nextCategories[0]?.url || '';
          if (defaultUrl) {
            activeCategoryUrl.value = defaultUrl;
            if (defaultUrl !== serverSelectedUrl && defaultUrl !== TOPIC_ENTRY_URL) {
              return await fetchTopicData(defaultUrl, false, true, currentGeneration);
            }
          }
        }
      }
      const dataList = (res && res.data && Array.isArray(res.data)) ? res.data : [];
      const extractedTopics: any[] = [];

      dataList.forEach((item: any) => {
        if (item.entityType === 'card' && Array.isArray(item.entities)) {
          item.entities.forEach((sub: any) => {
            if (isTopicEntity(sub)) {
              extractedTopics.push(sub);
            }
          });
        } else if (isTopicEntity(item)) {
          extractedTopics.push(item);
        }
      });

      const responseFirstItem = normalizeCursor(res?.firstItem);
      const responseLastItem = normalizeCursor(res?.lastItem);
      if (!isLoadMore) {
        firstItemCursor.value = responseFirstItem || itemCursor(extractedTopics[0]);
      }
      if (responseLastItem) {
        lastItemCursor.value = responseLastItem;
      } else if (extractedTopics.length > 0) {
        lastItemCursor.value = itemCursor(extractedTopics[extractedTopics.length - 1]);
      }

      if (dataList.length === 0) {
        noMore.value = true;
      } else {
        const itemsToAdd = isLoadMore ? extractedTopics.filter((item) => {
          const key = topicKey(item);
          return !key || !rawTopicItems.value.some((existing) => topicKey(existing) === key);
        }) : extractedTopics;

        if (isLoadMore) {
          rawTopicItems.value.push(...itemsToAdd);
        } else {
          rawTopicItems.value = itemsToAdd;
        }
        topicHubStore.setTopicItems(rawTopicItems.value);
        page.value = currentPage + 1;

        // 仅当服务端实际返回条目极少且无游标时才判定为结束
        if (dataList.length < 4 && !responseLastItem) {
          noMore.value = true;
        }

        // 🚀 流水线极速预取（Pipeline Pre-load）：
        // 若初次加载后卡片较少（宽屏下少于 60 个且还有更多），0 延迟立即流水线拉取下一页，极速填满视口
        if (page.value <= 4 && !noMore.value && rawTopicItems.value.length > 0 && rawTopicItems.value.length < 80) {
          return await fetchTopicData(url, true, true, currentGeneration);
        }
      }
    } catch (err) {
      if (currentGeneration === topicRequestGeneration) console.warn('获取话题数据失败:', err);
    } finally {
      if (currentGeneration === topicRequestGeneration) loading.value = false;
    }
  }

  // 栏目切换
  function switchCategory(cat: CategoryItem) {
    const requestGeneration = ++topicRequestGeneration;
    activeCategoryUrl.value = cat.url;
    topicHubStore.setCategories(categories.value, cat.url);
    page.value = 1;
    noMore.value = false;
    firstItemCursor.value = '';
    lastItemCursor.value = '';
    rawTopicItems.value = [];
    topicHubStore.setTopicItems([]);
    void fetchTopicData(cat.url, false, false, requestGeneration);
  }

  function handleSelectCategoryInSidebar(cat: CategoryItem) {
    isCategoryPickerOpen.value = false;
    switchCategory(cat);
  }

  function handleSidebarScroll(e: Event) {
    const target = e.target as HTMLElement;
    if (!target) return;
    if (target.scrollHeight - target.scrollTop - target.clientHeight < 500) {
      if (!loading.value && !noMore.value) {
        fetchTopicData(activeCategoryUrl.value, true);
      }
    }
  }

  function handleScroll(e: Event) {
    const target = e.target as HTMLElement;
    const { scrollTop, clientHeight, scrollHeight } = target;
    if (scrollTop + clientHeight >= scrollHeight - 800) {
      if (!loading.value && !noMore.value) {
        fetchTopicData(activeCategoryUrl.value || TOPIC_ENTRY_URL, true);
      }
    }
  }

  function disposeTopicHubData() {
    isUnmounted = true;
    for (const timer of subtopicScrollTimers) clearTimeout(timer);
    subtopicScrollTimers.clear();
  }

  // 下拉仅刷新当前栏目，不切换筛选、路由或页面实例。
  async function refreshMobilePage() {
    await fetchTopicData(activeCategoryUrl.value || TOPIC_ENTRY_URL, false);
  }

  return {
    categories,
    activeCategoryUrl,
    rawTopicItems,
    loading,
    page,
    noMore,
    firstItemCursor,
    lastItemCursor,
    sidebarSubtopicsListRef,
    ghostData,
    ghostStyle,
    currentCategoryTitle,
    setSubtopicItemRef,
    isCurrentActiveTopic,
    scrollSubtopicIntoView,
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
  };
}
