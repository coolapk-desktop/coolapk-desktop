<template>
  <div class="mobile-home-pager" :class="{ 'desktop-home-pager': !mobile, 'is-pager-moving': moving, 'has-joined-toolbar': joinedToolbar || keepHomeHeaderSpace }">
    <div class="home-main-column">
    <Teleport :to="homeToolbarTarget || undefined" :disabled="!joinedToolbar">
    <div class="home-toolbar" :class="{ 'is-mobile-toolbar': mobile, 'is-detached-mobile-toolbar': keepHomeHeaderSpace && !joinedToolbar }">
    <FeedTabs ref="tabBar" :class="{ 'mobile-section-tabs': mobile }" :active-key="activeKey" :tabs="tabs" :manager-tabs="serverTabs" :swipe-progress="mobile ? activeIndex : undefined" :active-sub-tab-key="activePanel?.activeFollowSubChannelKey || ''" @update:active-key="select" @select-sub-tab="selectSubTab" />
    <FeedLayoutToggle v-if="!mobile" v-model="settings.settings.feedLayout" />
    </div>
    </Teleport>
    <div v-if="error" class="pager-warning" role="status"><span>{{ error }}</span><button type="button" @click="loadTabs">重试</button></div>
    <div v-if="!tabs.length" class="pager-state">正在加载栏目…</div>
    <div v-else ref="viewport" class="pager-viewport" @pointerdown="startDrag" @click.capture="blockSwipeClick" @wheel="wheel">
      <div ref="track" class="pager-track">
        <section v-for="(tab, index) in tabs" :key="getHomeTabKey(tab)" class="pager-page" :class="{ 'is-nearby': Math.abs(index - activeIndex) <= 1, 'is-preview-visible': index === activeIndex || (moving && index >= previewRange[0] && index <= previewRange[1]) }" :style="{ left: `${index * 100}%` }" :inert="index !== activeIndex || undefined" :aria-hidden="index !== activeIndex" :data-tab-key="getHomeTabKey(tab)">
          <HomeTabPanel v-if="visited.has(getHomeTabKey(tab)) || index === activeIndex || (mobile && Math.abs(index - activeIndex) <= 1)" :ref="el => setPanel(getHomeTabKey(tab), el)" embedded :tab-key="getHomeTabKey(tab)" :tabs="serverTabs" :selected="index === activeIndex" @initial-load-settled="mountDesktopSidebar" :preview="mobile && (Math.abs(index - activeIndex) <= 1 || (moving && index >= previewRange[0] && index <= previewRange[1]))" />
        </section>
      </div>
    </div>
    </div>
    <RightSidebar v-if="sidebarMounted && (settings.settings.showHomeHotNews || settings.settings.showHomeMonthlyRank || settings.settings.showHomeHotTopics)" v-show="!mobile && !desktopCommentsOpen" :show-hot-news="settings.settings.showHomeHotNews" :show-monthly-rank="settings.settings.showHomeMonthlyRank" :show-hot-topics="settings.settings.showHomeHotTopics" />
  </div>
</template>
<script setup lang="ts">
import { computed, inject, nextTick, onMounted, onUnmounted, onActivated, onDeactivated, provide, reactive, ref, watch } from 'vue';
import FeedTabs from './FeedTabs.vue';
import FeedLayoutToggle from './FeedLayoutToggle.vue';
import RightSidebar from '../layout/RightSidebar.vue';
import HomeTabPanel from '../../pages/HomeTabPanel.vue';
import { isWebBuild } from '../../api/runtime';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useSettingsStore } from '../../stores/settings';
import { getHomeTabKey, isHiddenHomeConfigTab, resolvePreferredHomeTab, type HomeSubChannelSelection } from '../../utils/homeTabs';
import { HOME_TAB_CYCLE_EVENT } from '../../utils/homeTab';
import type { ConfigPageTab } from '../../types/settings';
import { homePagerMovingKey } from '../../utils/feedPageVisibility';
import { observeResizeOnFrame } from '../../utils/observeResizeOnFrame';
import { logDiagnostic, summarizeDiagnosticError } from '../../utils/diagnosticLogger';
import { desktopFeedCommentsOpenKey } from '../../utils/desktopFeedComments';
import { mobileHomeToolbarTargetKey, mobileReadingNavigationKey } from '../../composables/useMobileReadingNavigation';

const props = withDefaults(defineProps<{ mobile?: boolean }>(), { mobile: true });
const desktopCommentsOpen = inject(desktopFeedCommentsOpenKey, ref(false));
const readingNavigation = inject(mobileReadingNavigationKey, undefined);
const homeToolbarTarget = inject(mobileHomeToolbarTargetKey, undefined);
const toolbarActive = ref(true);
const hasExternalToolbarHost = homeToolbarTarget !== undefined;
const joinedToolbar = computed(() => props.mobile && toolbarActive.value && Boolean(homeToolbarTarget?.value));
const keepHomeHeaderSpace = computed(() => props.mobile && hasExternalToolbarHost);
onActivated(() => { toolbarActive.value = true; });
onDeactivated(() => { toolbarActive.value = false; });
const sidebarMounted = ref(!props.mobile && !isWebBuild);
function mountDesktopSidebar() {
  if (!props.mobile) sidebarMounted.value = true;
}
const settings = useSettingsStore();
const serverTabs = ref<ConfigPageTab[]>([]), activeKey = ref(''), error = ref('');
const viewport = ref<HTMLElement | null>(null), track = ref<HTMLElement | null>(null);
const tabBar = ref<{ setSwipeProgress?: (position: number) => void } | null>(null);
const previewRange = ref<[number, number]>([0, 0]);
let position = 0, width = 1, moveFrame = 0, pendingPosition = 0;
function setPosition(value: number) {
  position = value;
  // 与栏目 left 使用同一百分比基准，轨道随宽度变化同步对齐，不等待 JS 测量。
  if (track.value) track.value.style.transform = `translate3d(${-value * 100}%,0,0)`;
  if (props.mobile) tabBar.value?.setSwipeProgress?.(value);
}
function flushMove() {
  if (moveFrame) { cancelAnimationFrame(moveFrame); moveFrame = 0; setPosition(pendingPosition); }
}
function preparePreview(target: number) {
  previewRange.value = [Math.min(activeIndex.value, target) - 1, Math.max(activeIndex.value, target) + 1];
}
const moving = ref(false);
watch(activeKey, () => readingNavigation?.reset());
provide(homePagerMovingKey, moving);
const visited = reactive(new Set<string>());
type Panel = { activeFollowSubChannelKey: string; handleHomeSubChannelSelected: (selection: HomeSubChannelSelection) => void };
const panels = reactive(new Map<string, Panel>());
const activePanel = computed(() => panels.get(activeKey.value));
function setPanel(key: string, el: unknown) {
  if (el) { panels.set(key, el as Panel); visited.add(key); }
  else panels.delete(key);
}
const tabs = computed(() => {
  const source = serverTabs.value, order = settings.settings.homeTabOrder || [];
  if (!order.length) return source;
  const visible = source.filter(tab => !order.includes(`__hidden__${getHomeTabKey(tab)}`));
  return (visible.length ? visible : source.slice(0, 1)).slice().sort((a, b) => {
    const ai = order.indexOf(getHomeTabKey(a)), bi = order.indexOf(getHomeTabKey(b));
    return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi);
  });
});
const activeIndex = computed(() => Math.max(0, tabs.value.findIndex(tab => getHomeTabKey(tab) === activeKey.value)));
// 服务端异常时先提供可用频道，重试成功后恢复完整的动态栏目。
const fallbackHomeTabs: ConfigPageTab[] = [
  { title: '头条', page_name: 'V9_HOME_TAB_HEADLINE', url: '/main/headline' },
  { title: '热榜', page_name: 'V9_HOME_TAB_RANKING', url: 'V9_HOME_TAB_RANKING' },
  { title: '快讯', page_name: 'V11_HOME_TAB_NEWS', url: 'V11_HOME_TAB_NEWS' },
];
async function loadTabs() {
  error.value = '';
  try {
    const response = await CoolapkTauriAPI.getTabConfig();
    const data = response?.data;
    if (!Array.isArray(data)) throw new Error('首页栏目配置数据不是数组');
    const card = data.find((item: any) =>
      (String(item?.entityId) === '6390' ||
        (item?.entityTemplate === 'configCard' &&
          (item?.title === '首页' || String(item?.title || '').includes('TAB配置')))) &&
      Array.isArray(item?.entities) && item.entities.length > 0);
    if (!card) throw new Error(`未获取到首页栏目（配置卡片数：${data.length}）`);
    serverTabs.value = card.entities.filter((tab: ConfigPageTab) => !isHiddenHomeConfigTab(tab));
    if (!serverTabs.value.length) throw new Error('首页栏目全部不可用');
  } catch (err) {
    const hadTabs = serverTabs.value.length > 0;
    if (!hadTabs) serverTabs.value = fallbackHomeTabs.map(tab => ({ ...tab }));
    error.value = hadTabs ? '栏目暂时无法更新，已保留当前栏目' : '栏目暂时无法加载，已启用基础栏目';
    logDiagnostic('warn', 'home', 'tab_config_fallback', summarizeDiagnosticError(err));
  }
  // 更新栏目配置时保留当前选择，仅在栏目已移除或首次加载时采用默认项。
  if (!tabs.value.some(tab => getHomeTabKey(tab) === activeKey.value)) activeKey.value = resolvePreferredHomeTab(tabs.value, settings.settings.defaultHomeTab);
  preparePreview(activeIndex.value);
  setPosition(activeIndex.value);
  visited.add(activeKey.value);
  await nextTick(); measure();
}
let frame = 0, clickUntil = 0;
let stopObservingResize: (() => void) | undefined;
type Drag = { target: EventTarget | null; id: number; x: number; y: number; origin: number; time: number; axis: 'pending' | 'horizontal' };
let drag: Drag | null = null;
let dragListenersBound = false;
let touchMoveBlockBound = false;
function unbindTouchMoveBlock() {
  if (!touchMoveBlockBound) return;
  touchMoveBlockBound = false;
  viewport.value?.removeEventListener('touchmove', preventSwipeScroll);
}
function bindTouchMoveBlock() {
  if (touchMoveBlockBound || !viewport.value) return;
  touchMoveBlockBound = true;
  viewport.value.addEventListener('touchmove', preventSwipeScroll, { passive: false });
}
function bindDragListeners() {
  if (dragListenersBound) return;
  dragListenersBound = true;
  window.addEventListener('pointermove', moveDrag, { passive: false });
  window.addEventListener('pointerup', pointerUp);
  window.addEventListener('pointercancel', cancelDrag);
}
function unbindDragListeners() {
  unbindTouchMoveBlock();
  if (!dragListenersBound) return;
  dragListenersBound = false;
  window.removeEventListener('pointermove', moveDrag);
  window.removeEventListener('pointerup', pointerUp);
  window.removeEventListener('pointercancel', cancelDrag);
}
function stopAnimation() { cancelAnimationFrame(frame); frame = 0; }
function settle(target: number) {
  flushMove();
  stopAnimation();
  target = Math.max(0, Math.min(tabs.value.length - 1, target));
  const from = position, start = performance.now();
  const finish = () => { setPosition(target); activeKey.value = getHomeTabKey(tabs.value[target]!); visited.add(activeKey.value); frame = 0; moving.value = false; };
  if (!props.mobile || window.matchMedia('(prefers-reduced-motion: reduce)').matches || Math.abs(target - from) < .001) { finish(); return; }
  moving.value = true;
  preparePreview(target);
  const animate = (now: number) => {
    const progress = Math.min(1, (now - start) / 280);
    setPosition(from + (target - from) * (1 - Math.pow(1 - progress, 3)));
    if (progress < 1) frame = requestAnimationFrame(animate); else finish();
  };
  frame = requestAnimationFrame(animate);
}
function select(key: string) {
  const index = tabs.value.findIndex(tab => getHomeTabKey(tab) === key);
  if (index < 0) return;
  drag = null;
  if (props.mobile) {
    for (let i = Math.min(Math.floor(position), index); i <= Math.max(Math.ceil(position), index); i++) {
      const tab = tabs.value[i]; if (tab) visited.add(getHomeTabKey(tab));
    }
  } else {
    visited.add(key);
  }
  settle(index);
}
function cycleHomeTab(event: Event) {
  const direction = (event as CustomEvent<number>).detail;
  const visibleTabs = tabs.value;
  if (visibleTabs.length < 2 || drag || frame || (direction !== -1 && direction !== 1)) return;
  // 使用栏目栏的可见顺序，并复用点击栏目的选择和滚动保留逻辑。
  const target = (activeIndex.value + direction + visibleTabs.length) % visibleTabs.length;
  resetWheelGesture();
  select(getHomeTabKey(visibleTabs[target]!));
  event.preventDefault();
}
async function selectSubTab(selection: HomeSubChannelSelection) {
  select(selection.parentKey);
  await nextTick();
  panels.get(selection.parentKey)?.handleHomeSubChannelSelected(selection);
}
function nestedScroller(target: EventTarget | null) {
  let el = target instanceof HTMLElement ? target : null;
  while (el && el !== viewport.value) {
    if (el.hasAttribute('data-discovery-horizontal-scroll')
      || ((el.classList.contains('hot-channel-tabs') || el.classList.contains('hot-search-chips'))
        && el.scrollWidth > el.clientWidth + 1)) {
      return true;
    }
    if (el.scrollWidth > el.clientWidth + 1) {
      const overflow = getComputedStyle(el).overflowX;
      if (overflow === 'auto' || overflow === 'scroll') return true;
    }
    el = el.parentElement;
  }
  return false;
}
function startDrag(event: PointerEvent) {
  if (!props.mobile || event.isPrimary === false || event.pointerType !== 'touch') return;
  if (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable="true"],[data-discovery-horizontal-scroll]')) return;
  flushMove();
  stopAnimation();
  drag = { target: event.target, id: event.pointerId, x: event.clientX, y: event.clientY, origin: position, time: performance.now(), axis: 'pending' };
  bindDragListeners();
}
function moveDrag(event: PointerEvent) {
  if (!drag || drag.id !== event.pointerId) return;
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
  if (drag.axis === 'pending') {
    if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) { drag = null; unbindDragListeners(); settle(activeIndex.value); return; }
    if (Math.abs(dx) <= 8) return;
    if (nestedScroller(drag.target)) { drag = null; unbindDragListeners(); return; }
    drag.axis = 'horizontal'; viewport.value?.setPointerCapture(event.pointerId);
    bindTouchMoveBlock();
    moving.value = true;
  }
  pendingPosition = Math.max(0, Math.min(tabs.value.length - 1, drag.origin - dx / width));
  // 与数码栏目一样，每帧只更新轨道和指示条，不让整棵首页随触摸事件重新渲染。
  if (!moveFrame) moveFrame = requestAnimationFrame(() => { moveFrame = 0; setPosition(pendingPosition); });
  clickUntil = performance.now() + 350;
  event.preventDefault();
}
function endDrag(event: PointerEvent, cancelled = false) {
  if (!drag || drag.id !== event.pointerId) return;
  const gesture = drag; drag = null;
  unbindDragListeners();
  if (gesture.axis !== 'horizontal') { settle(activeIndex.value); return; }
  if (viewport.value?.hasPointerCapture(event.pointerId)) viewport.value.releasePointerCapture(event.pointerId);
  const dx = event.clientX - gesture.x;
  const fast = Math.abs(dx) > 24 && Math.abs(dx) / Math.max(1, performance.now() - gesture.time) > .35;
  const change = !cancelled && (Math.abs(dx) > width * .2 || fast);
  settle(change ? activeIndex.value + (dx < 0 ? 1 : -1) : activeIndex.value);
  clickUntil = performance.now() + 350;
}
function preventSwipeScroll(event: TouchEvent) { if (drag?.axis === 'horizontal' && event.cancelable) event.preventDefault(); }
function cancelDrag(event: PointerEvent) { endDrag(event, true); }
function pointerUp(event: PointerEvent) { endDrag(event); }
function blockSwipeClick(event: MouseEvent) {
  if (performance.now() < clickUntil) { event.preventDefault(); event.stopPropagation(); }
}
let wheelDelta = 0, wheelTimer: ReturnType<typeof setTimeout> | undefined;
// 只有明确的横向滚轮才算切栏目手势：触控板纵向滚动会混入横向分量，
// 旧判据只要有 |deltaX| 略大于 |deltaY| 就吞掉滚动刻度并累计切页，
// 表现为列表滚动"抽搐/回弹"（切到相邻栏目再切回来）。
const HORIZONTAL_WHEEL_RATIO = 1.5;
function resetWheelGesture() { wheelDelta = 0; clearTimeout(wheelTimer); wheelTimer = undefined; }
function wheel(event: WheelEvent) {
  const deltaX = Math.abs(event.deltaX), deltaY = Math.abs(event.deltaY);
  if (deltaX === 0 || deltaX < deltaY * HORIZONTAL_WHEEL_RATIO || nestedScroller(event.target) || frame) {
    resetWheelGesture();
    return;
  }
  // 反向滚动重新累计，避免两次相反的手势互相抵消后突然成页。
  if (Math.sign(event.deltaX) !== Math.sign(wheelDelta)) wheelDelta = 0;
  wheelDelta += event.deltaX;
  clearTimeout(wheelTimer);
  wheelTimer = setTimeout(() => { wheelDelta = 0; }, 260);
  if (Math.abs(wheelDelta) < 56) return;
  wheelDelta = 0;
  const target = activeIndex.value + (event.deltaX > 0 ? 1 : -1);
  // 首尾没有相邻栏目时不拦截滚动，列表继续按用户意图滚动。
  if (target < 0 || target >= tabs.value.length) return;
  // 只在真正切页的这一下阻止默认滚动，纵向浏览不会再丢掉滚动刻度。
  if (event.cancelable) event.preventDefault();
  settle(target);
}
function measure() {
  const nextWidth = Math.max(1, viewport.value?.clientWidth || 1);
  if (nextWidth !== width) { width = nextWidth; resetGesture(); }
  else setPosition(position);
}
watch(() => props.mobile, () => {
  // 改变布局时结束未完成的手势，保留已选栏目及其页面实例。
  resetGesture();
  clickUntil = 0;
  if (!props.mobile && (!isWebBuild || activePanel.value)) sidebarMounted.value = true;
});
function bind() {
  window.addEventListener(HOME_TAB_CYCLE_EVENT, cycleHomeTab);
}
function unbind() {
  window.removeEventListener(HOME_TAB_CYCLE_EVENT, cycleHomeTab);
  unbindDragListeners();
  resetGesture();
}
function resetGesture() {
  drag = null; unbindDragListeners(); stopAnimation(); cancelAnimationFrame(moveFrame); moveFrame = 0; setPosition(activeIndex.value); moving.value = false; clearTimeout(wheelTimer); wheelDelta = 0;
}
watch(activeIndex, (index) => { if (!moving.value && !frame) preparePreview(index); });
watch(tabs, () => { if (tabs.value.length && !tabs.value.some(tab => getHomeTabKey(tab) === activeKey.value)) activeKey.value = getHomeTabKey(tabs.value[0]!); if (!drag && !frame) { preparePreview(activeIndex.value); setPosition(activeIndex.value); } });
function observeViewport() {
  stopObservingResize?.();
  // 只有触摸拖动需要像素宽度，桌面缩放交给 CSS 处理。
  stopObservingResize = props.mobile && viewport.value ? observeResizeOnFrame(viewport.value, measure) : undefined;
  measure();
}
onMounted(() => { bind(); void loadTabs(); observeViewport(); });
watch([viewport, () => props.mobile], observeViewport, { flush: 'post' });
onActivated(bind); onDeactivated(unbind);
onUnmounted(() => { unbind(); stopObservingResize?.(); });
</script>
<style scoped>
.mobile-home-pager { container-type: inline-size; display: flex; width: 100%; height: 100%; min-height: 0; overflow: hidden; background: var(--surface); }
.home-main-column { position: relative; display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; }
.home-toolbar { display: flex; flex: 0 0 auto; min-width: 0; }
.home-toolbar :deep(.feed-tabs-wrapper) { flex: 1; min-width: 0; }
.desktop-home-pager .home-main-column { border-right: 1px solid var(--border); }
.pager-viewport { position: relative; flex: 1; min-height: 0; overflow: hidden; touch-action: pan-y; }
.pager-track { position: relative; height: 100%; width: 100%; }
.mobile-home-pager.is-pager-moving .pager-track { will-change: transform; }
.pager-page { position: absolute; top: 0; width: 100%; height: 100%; overflow: hidden; contain: layout style paint; }
/* 仅隐藏非相邻且不在预览范围内的远端首页栏目；保留相邻 1 页布局就绪，消除起滑首帧样式/重排尖峰。 */
.pager-page:not(.is-nearby):not(.is-preview-visible) { content-visibility: hidden; }
/* 旧 WebView 不支持 inert，隐藏栏目也不能接收点击。 */
.pager-page[aria-hidden='true'] { pointer-events: none; }
.pager-warning { display: flex; align-items: center; justify-content: center; gap: 12px; padding: 8px 12px; font-size: 12px; color: var(--text-secondary); }
.pager-warning button { min-height: 32px; padding: 0 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface); color: inherit; cursor: pointer; }
.pager-state { padding: 24px; text-align: center; color: var(--text-secondary); }
.pager-state button { min-height: 44px; }
/* 移动首页栏目浮在动态上方，滚动内容进入玻璃背后；顶部留白保证首屏内容可见。 */
@media (max-width: 720px) {
  .home-toolbar.is-mobile-toolbar { height: var(--mobile-section-tabs-height); }
  /* 离开首页触发路由退场过渡时保留原头部位置而不回落撑开列表。 */
  .home-toolbar.is-detached-mobile-toolbar { position: absolute; top: var(--mobile-glass-topbar-space, 0px); left: 0; right: 0; visibility: hidden; pointer-events: none; }
  .home-toolbar.is-mobile-toolbar :deep(.feed-tabs-wrapper) { background: transparent; }
  .home-toolbar.is-mobile-toolbar :deep(.tab-manage-btn) { background: transparent; border-radius: 0; }
  .mobile-home-pager.has-joined-toolbar { --mobile-home-header-space: var(--mobile-home-header-fixed-space, 0px); }
  .mobile-home-pager.has-joined-toolbar :deep(.feed-scroll-container) { padding-top: 0; scroll-padding-top: var(--mobile-home-header-space, 0px); }
  /* 以流内占位代替滚动容器 padding-top，避免 position:sticky（如热榜分类栏）被锁在顶部留白下方。 */
  .mobile-home-pager.has-joined-toolbar :deep(.feed-scroll-container::before) { content: ''; display: flow-root; height: var(--mobile-home-header-fixed-space, 0px); pointer-events: none; }
  .mobile-home-pager.has-joined-toolbar :deep(.hot-channel-tabs.is-fixed) { top: var(--mobile-home-header-space, 0px); }
  /* 关注子栏目位于滚动容器外，先为悬浮主栏目让位，动态区不再重复留白。 */
  .mobile-home-pager.has-joined-toolbar :deep(.has-follow-subchannels .main-feed-column) { box-sizing: border-box; padding-top: var(--mobile-home-header-space, 0px); }
  .mobile-home-pager.has-joined-toolbar :deep(.has-follow-subchannels .feed-scroll-container) { scroll-padding-top: 0; }
  .mobile-home-pager.has-joined-toolbar :deep(.has-follow-subchannels .feed-scroll-container::before) { display: none; }
}
@supports not (content-visibility: hidden) {
  .pager-page[aria-hidden="true"] :deep(*),
  .pager-page[aria-hidden="true"] :deep(*::before),
  .pager-page[aria-hidden="true"] :deep(*::after) { animation-play-state: paused !important; }
}
</style>
