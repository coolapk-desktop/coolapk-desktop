<template>
  <div class="settings-section">
    <h3 class="section-title">外观设置</h3>

    <div class="setting-group">
      <h4 class="group-title">主题模式</h4>
      <div class="theme-options">
        <button
          type="button"
          :aria-pressed="settingsStore.settings.theme === 'light'"
          :class="['theme-card', { 'is-active': settingsStore.settings.theme === 'light' }]"
          @click="settingsStore.setTheme('light')"
        >
          <div class="preview-box light-preview"></div>
          <span>浅色模式</span>
        </button>

        <button
          type="button"
          :aria-pressed="settingsStore.settings.theme === 'dark'"
          :class="['theme-card', { 'is-active': settingsStore.settings.theme === 'dark' }]"
          @click="settingsStore.setTheme('dark')"
        >
          <div class="preview-box dark-preview"></div>
          <span>深色模式</span>
        </button>

        <button
          type="button"
          :aria-pressed="settingsStore.settings.theme === 'system'"
          :class="['theme-card', { 'is-active': settingsStore.settings.theme === 'system' }]"
          @click="settingsStore.setTheme('system')"
        >
          <div class="preview-box system-preview"></div>
          <span>跟随系统</span>
        </button>
        <button type="button" :class="['theme-card', { 'is-active': settingsStore.settings.theme === 'scheduled' }]" :aria-pressed="settingsStore.settings.theme === 'scheduled'" @click="settingsStore.setTheme('scheduled')">
          <div class="preview-box scheduled-preview">
            <span class="scheduled-preview-badge"><i class="far fa-clock" aria-hidden="true"></i></span>
          </div>
          <span>定时夜间模式</span>
        </button>
      </div>
      <div v-if="settingsStore.settings.theme === 'scheduled'" class="night-mode-times">
        <div class="night-schedule-header">
          <span class="night-schedule-title">
            <i class="far fa-moon" aria-hidden="true"></i>
            夜间生效时段
          </span>
          <span :class="['night-schedule-status', settingsStore.resolvedTheme === 'dark' ? 'is-dark' : 'is-light']">
            <i :class="settingsStore.resolvedTheme === 'dark' ? 'fas fa-moon' : 'fas fa-sun'" aria-hidden="true"></i>
            {{ settingsStore.resolvedTheme === 'dark' ? '当前：深色时段' : '当前：浅色时段' }}
          </span>
        </div>
        <div class="night-schedule-fields">
          <label class="night-time-field">
            <span class="night-time-label">进入深色</span>
            <input :value="settingsStore.settings.nightModeStart" @change="changeNightTime('nightModeStart', $event)" type="time" required />
          </label>
          <span class="night-time-sep" aria-hidden="true">至</span>
          <label class="night-time-field">
            <span class="night-time-label">
              恢复浅色
              <span v-if="isOvernightNightSchedule" class="night-next-day">次日</span>
            </span>
            <input :value="settingsStore.settings.nightModeEnd" @change="changeNightTime('nightModeEnd', $event)" type="time" required />
          </label>
        </div>
        <p v-if="settingsStore.settings.nightModeStart === settingsStore.settings.nightModeEnd" class="night-schedule-tip">
          <i class="fas fa-info-circle" aria-hidden="true"></i>
          <span>开始和结束时间相同时保持浅色模式。</span>
        </p>
      </div>
    </div>

    <div class="setting-group light-background-settings">
      <h4 class="group-title">浅色界面底色</h4>
      <p class="group-sub">调整页面、卡片与导航底色，降低亮白感；自定义颜色会自动柔化，深色主题沿用原有配色。</p>
      <div class="light-background-options">
        <button v-for="option in lightBackgroundOptions" :key="option.label" type="button" :class="['light-background-option', { 'is-active': settingsStore.settings.lightBackgroundColor === option.color }]" :aria-pressed="settingsStore.settings.lightBackgroundColor === option.color" @click="settingsStore.settings.lightBackgroundColor = option.color"><span class="background-swatch" :style="{ backgroundColor: option.color || '#ffffff' }"></span>{{ option.label }}</button>
        <label class="light-background-custom">自定义底色<input type="color" aria-label="自定义浅色界面底色" :value="settingsStore.settings.lightBackgroundColor || '#e9ecef'" @input="settingsStore.settings.lightBackgroundColor = ($event.target as HTMLInputElement).value" /></label>
      </div>
      <div v-if="lightBackgroundPreview" class="light-background-preview" :style="{ backgroundColor: lightBackgroundPreview.page, borderColor: lightBackgroundPreview.border }"><span :style="{ backgroundColor: lightBackgroundPreview.surface }">正文与卡片预览</span></div>
    </div>

    <div class="setting-group">
      <h4 class="group-title">主题强调色</h4>
      <p class="group-sub">全局品牌主色调，侧边栏、按钮与链接等统一换色</p>
      <div class="accent-options">
        <button
          v-for="c in accentColors"
          :key="c.key"
          type="button"
          :class="['accent-swatch', { 'is-active': settingsStore.settings.accentColor === c.key }]"
          :aria-pressed="settingsStore.settings.accentColor === c.key"
          :style="{ '--swatch-color': c.color }"
          @click="settingsStore.setAccent(c.key)"
        >
          <span class="swatch-dot"></span>
          <span>{{ c.label }}</span>
        </button>
      </div>
      <div v-if="settingsStore.settings.accentColor === 'custom'" class="custom-theme-panel">
        <div class="custom-theme-pickers">
          <label class="custom-color-tile">
            <span class="custom-color-swatch" :style="{ backgroundColor: settingsStore.settings.customThemePrimary }" aria-hidden="true"></span>
            <span class="custom-color-copy">
              <span class="custom-color-label">主色</span>
              <span class="custom-color-sub">主要按钮底色</span>
            </span>
            <span class="custom-color-hex">{{ settingsStore.settings.customThemePrimary.toUpperCase() }}</span>
            <input v-model="settingsStore.settings.customThemePrimary" class="custom-color-input" type="color" aria-label="自定义主题主色" />
          </label>
          <label class="custom-color-tile">
            <span class="custom-color-swatch" :style="{ backgroundColor: settingsStore.settings.customThemeAccent }" aria-hidden="true"></span>
            <span class="custom-color-copy">
              <span class="custom-color-label">强调色</span>
              <span class="custom-color-sub">导航高亮、标签与链接</span>
            </span>
            <span class="custom-color-hex">{{ settingsStore.settings.customThemeAccent.toUpperCase() }}</span>
            <input v-model="settingsStore.settings.customThemeAccent" class="custom-color-input" type="color" aria-label="自定义主题强调色" />
          </label>
        </div>
        <div class="custom-theme-preview">
          <div class="custom-preview-samples" aria-label="自定义配色效果预览">
            <span class="preview-primary-btn">主按钮</span>
            <span class="preview-soft-tag">高亮标签</span>
            <span class="preview-accent-link">链接文字</span>
          </div>
          <button
            v-if="hasCustomThemeChanges"
            type="button"
            class="custom-theme-reset"
            @click="resetCustomThemeColors"
          >
            恢复默认
          </button>
        </div>
      </div>
    </div>

    <div class="setting-group">
      <h4 class="group-title">页面缩放与字号</h4>
      <div class="setting-row">
        <div class="row-info">
          <span class="row-label">界面缩放比例<span v-if="showShortcutHints"> ({{ formatShortcut('Ctrl + / -') }})</span></span>
          <span class="row-sub">
            {{ settingsStore.settings.zoomManuallySet ? `手动缩放 ${settingsStore.settings.zoom}%` : '默认 100%：系统显示缩放已自动适配，无需额外放大' }}
          </span>
        </div>
        <div class="zoom-controls">
          <button class="zoom-btn" @click="settingsStore.setZoom(settingsStore.settings.zoom - 10)">-</button>
          <span class="zoom-value">{{ settingsStore.settings.zoom }}%</span>
          <button class="zoom-btn" @click="settingsStore.setZoom(settingsStore.settings.zoom + 10)">+</button>
        </div>
      </div>

      <div class="setting-row">
        <div class="row-info">
          <span class="row-label">正文字号</span>
          <span class="row-sub">动态正文与标题的显示字号</span>
        </div>
        <div class="zoom-controls">
          <button class="zoom-btn" @click="adjustFontSize(-1)">-</button>
          <span class="zoom-value">{{ settingsStore.settings.fontSize }}px</span>
          <button class="zoom-btn" @click="adjustFontSize(1)">+</button>
        </div>
      </div>
    </div>

    <div class="setting-group">
      <h4 class="group-title">界面字体</h4>
      <div v-if="isAndroidTauri" class="setting-row">
        <div class="row-info">
          <span class="row-label">系统字体</span>
          <span class="row-sub">Android 版使用系统字体；如已保存自定义字体，可以恢复默认。</span>
        </div>
        <AppButton
          v-if="settingsStore.settings.fontFamily"
          variant="secondary"
          size="sm"
          icon="fas fa-rotate-left"
          class="font-reset-button"
          @click="resetFontFamily"
        >
          恢复默认
        </AppButton>
      </div>
      <div v-else class="setting-row">
        <div class="row-info">
          <span class="row-label">字体族</span>
          <span class="row-sub">打开 Windows 系统字体选择器，从本机已安装字体中选择</span>
        </div>
        <div class="font-picker-controls">
          <button
            type="button"
            class="font-picker-button"
            :disabled="fontPickerOpening"
            aria-label="打开系统字体选择器"
            @click="openFontPicker"
          >
            <span class="font-picker-value">{{ selectedFontLabel }}</span>
            <i class="fas fa-chevron-down" aria-hidden="true"></i>
          </button>
          <AppButton
            v-if="settingsStore.settings.fontFamily"
            variant="secondary"
            size="sm"
            icon="fas fa-rotate-left"
            class="font-reset-button"
            @click="resetFontFamily"
          >
            恢复默认
          </AppButton>
        </div>
      </div>
    </div>

    <div class="setting-group">
      <h4 class="group-title">列表密度</h4>
      <p class="group-sub">信息流卡片的留白与间距紧凑程度</p>
      <div class="density-options">
        <div
          v-for="d in densityOptions"
          :key="d.key"
          :class="['density-card', { 'is-active': settingsStore.settings.density === d.key }]"
          @click="settingsStore.settings.density = d.key"
        >
          <span class="density-icon">{{ d.icon }}</span>
          <span>{{ d.label }}</span>
        </div>
      </div>
    </div>

    <div class="setting-group">
      <h4 class="group-title">微动画与视觉效果</h4>
      <div class="setting-row">
        <div class="row-info">
          <span class="row-label">页面切换与展开动效</span>
          <span class="row-sub">流体容器支持桌面与移动端的卡片原位展开收起及平滑切页；官方原生沿用客户端详情侧滑效果</span>
        </div>
        <div class="transition-style-options" role="radiogroup" aria-label="页面切换与展开动效">
          <button
            v-for="option in transitionStyleOptions"
            :key="option.key"
            type="button"
            class="transition-style-btn"
            :class="{ 'is-active': settingsStore.settings.pageTransitionStyle === option.key }"
            :aria-pressed="settingsStore.settings.pageTransitionStyle === option.key"
            :disabled="settingsStore.settings.reduceMotion"
            @click="settingsStore.settings.pageTransitionStyle = option.key"
          >
            {{ option.label }}
          </button>
        </div>
      </div>
      <div class="setting-row">
        <div class="row-info">
          <span class="row-label">减少动态过渡效果</span>
          <span class="row-sub">禁用界面显隐动画与微交互</span>
        </div>
        <AppSwitch v-model="settingsStore.settings.reduceMotion" />
      </div>
      <div class="setting-row">
        <div class="row-info">
          <span class="row-label">按钮震动反馈</span>
          <span class="row-sub">移动端点击点赞、收藏、关注、投票等互动按钮时提供轻触震动反馈（默认关闭，需系统开启触感反馈）</span>
        </div>
        <AppSwitch
          :model-value="settingsStore.settings.hapticFeedback"
          :haptic="false"
          aria-label="按钮震动反馈"
          @update:model-value="toggleHapticFeedback"
        />
      </div>
    </div>

    <div class="setting-group">
      <h4 class="group-title">页面标签栏</h4>
      <div class="setting-row">
        <div class="row-info">
          <span class="row-label">显示顶部页面标签栏</span>
          <span class="row-sub">关闭后隐藏已打开页面的标签栏，仍可通过侧边栏和后退按钮导航</span>
        </div>
        <AppSwitch v-model="settingsStore.settings.showPageTabBar" />
      </div>
    </div>

    <div class="setting-group">
      <h4 class="group-title">动态详情</h4>
      <div class="setting-row"><div class="row-info"><span class="row-label">官方样式动态详情</span><span class="row-sub">手机和平板默认启用官方作者栏、评论列表和底部操作栏；关闭后恢复原有动态详情与内联评论。</span></div><AppSwitch v-model="settingsStore.settings.officialMobileFeedDetail" /></div>
      <!-- 触摸设备上 isMobileLayout 直接短路为移动布局，该开关永远不会生效，直接不展示。 -->
      <div v-if="showDesktopLayoutSwitch" class="setting-row"><div class="row-info"><span class="row-label">点击动态进入详情页</span><span class="row-sub">桌面端点击动态进入详情页；关闭后在当前页面查看评论。</span></div><AppSwitch v-model="settingsStore.settings.desktopFeedDetailOnClick" /></div>
      <div v-if="showDesktopLayoutSwitch" class="setting-row"><div class="row-info"><span class="row-label">评论显示在右侧</span><span class="row-sub">统一控制动态列表、话题页和动态详情页的右侧评论；宽窗口下生效，可拖动调节宽度，与点击进入详情页独立。</span></div><AppSwitch v-model="settingsStore.settings.desktopCommentsOnRight" /></div>
    </div>
    <div v-if="showDesktopLayoutSwitch" class="setting-group">
      <h4 class="group-title">窗口响应式布局</h4>
      <div class="setting-row">
        <div class="row-info">
          <span class="row-label">禁止窄窗口自动切换手机模式</span>
          <span class="row-sub">窗口宽度缩小（&lt; 720px）时保持桌面端顶栏与侧边栏，不自动切换为手机端导航栏</span>
        </div>
        <AppSwitch v-model="settingsStore.settings.disableAutoMobileMode" />
      </div>
    </div>

    <div class="setting-group">
      <h4 class="group-title">导航与阅读</h4>
      <div class="setting-row">
        <div class="row-info"><span class="row-label">液态玻璃</span><span class="row-sub">统一控制首页和话题顶部导航的透明模糊效果，关闭时使用实色背景</span></div>
        <AppSwitch v-model="settingsStore.settings.headerGlass" />
      </div>
      <div class="setting-row">
        <div class="row-info">
          <span class="row-label">滚动时自动隐藏导航</span>
          <span class="row-sub">移动布局向下阅读时收起首页、数码和发现的搜索栏与底部 Dock，或详情顶栏与底栏；保留栏目栏，反向滚动恢复显示</span>
        </div>
        <AppSwitch v-model="settingsStore.settings.autoHideMobileNavigation" />
      </div>
      <div class="setting-row">
        <div class="row-info"><span class="row-label">居中对齐头条快捷入口和关注分组</span></div>
        <AppSwitch v-model="settingsStore.settings.centerHomeSections" aria-label="居中对齐头条快捷入口和关注分组" />
      </div>
      <div class="setting-row">
        <div class="row-info"><span class="row-label">显示头条快捷入口</span></div>
        <AppSwitch v-model="settingsStore.settings.showHeadlineQuickLinks" aria-label="显示头条快捷入口" />
      </div>
      <div class="setting-row">
        <div class="row-info"><span class="row-label">隐藏页面滚动条</span><span class="row-sub">保留滚轮、触控和键盘滚动</span></div>
        <AppSwitch v-model="settingsStore.settings.hideScrollbars" aria-label="隐藏页面滚动条" />
      </div>
    </div>

    <div v-if="!isAndroidTauri" class="setting-group">
      <h4 class="group-title">首页右侧栏</h4>
      <p class="group-sub">分别控制首页右侧的热门资讯、热榜和热门话题卡片，关闭后不再请求对应数据</p>

      <div class="setting-row">
        <div class="row-info"><span class="row-label">热门资讯</span><span class="row-sub">在首页右侧栏第一块显示热门资讯</span></div>
        <AppSwitch v-model="settingsStore.settings.showHomeHotNews" />
      </div>

      <div class="setting-row">
        <div class="row-info">
          <span class="row-label">动态热榜</span>
          <span class="row-sub">支持今日、本周、本月切换，并记住上次选择</span>
        </div>
        <AppSwitch v-model="settingsStore.settings.showHomeMonthlyRank" />
      </div>

      <div class="setting-row">
        <div class="row-info">
          <span class="row-label">热门话题</span>
          <span class="row-sub">显示首页右侧的热门话题列表</span>
        </div>
        <AppSwitch v-model="settingsStore.settings.showHomeHotTopics" />
      </div>
    </div>

    <!-- 页面栏目显隐设置区域 -->
    <div class="setting-group">
      <h4 class="group-title">导航栏目显隐设置</h4>
      <p class="group-sub">
        控制侧边栏与手机快捷入口中显示的栏目；“数码”和“发现”开关同时控制手机底栏，底栏始终保留首页、发布和我的。
      </p>

      <details class="nav-disclosure nav-main-disclosure">
        <summary><span><i class="fas fa-bars" aria-hidden="true"></i>{{ isAndroidTauri ? '快捷入口栏目' : '主导航栏目' }}</span><i class="fas fa-chevron-down" aria-hidden="true"></i></summary>
        <div class="nav-disclosure-content">
          <div class="setting-row">
            <div class="row-info">
              <span class="row-label">在“我的”中置顶“我的常去”</span>
              <span class="row-sub">
                {{ isAndroidTauri ? '将“我的常去”移动到手机“我的”页面的最前面' : '将“我的常去”移动到“我的”栏目子页面的最前面' }}
              </span>
            </div>
            <AppSwitch v-model="settingsStore.settings.myRecentPinned" />
          </div>

          <div class="nav-grid nav-main-grid">
            <div v-for="nav in navItems" :key="nav.key" class="nav-toggle-card">
              <div class="nav-item-meta">
                <i :class="[nav.icon, 'nav-item-icon']"></i>
                <span class="nav-item-name">{{ nav.label }}</span>
              </div>
              <AppSwitch
                :model-value="getNavVisible(nav.key)"
                @update:model-value="toggleNav(nav.key)"
              />
            </div>
          </div>
        </div>
      </details>

      <details class="nav-disclosure nav-more-settings">
        <summary><span><i class="fas fa-user" aria-hidden="true"></i>个人中心「我的」</span><i class="fas fa-chevron-down" aria-hidden="true"></i></summary>
        <div class="nav-disclosure-content">
          <div class="setting-row nav-more-master-row">
            <div class="row-info">
              <span class="row-label"><i class="fas fa-user nav-item-icon"></i> 个人中心「我的」</span>
              <span class="row-sub">
                {{ isAndroidTauri ? '控制快捷入口中的「我的」入口及其工作台数据子项' : '控制侧栏「我的」入口及其工作台数据子项' }}
              </span>
            </div>
            <AppSwitch
              :model-value="getNavVisible('my')"
              @update:model-value="toggleNav('my')"
            />
          </div>
          <div v-if="getNavVisible('my')" class="nav-grid nav-more-grid">
            <div v-for="nav in moreNavItems" :key="nav.key" class="nav-toggle-card">
              <div class="nav-item-meta">
                <i :class="[nav.icon, 'nav-item-icon']"></i>
                <span class="nav-item-name">{{ nav.label }}</span>
              </div>
              <AppSwitch
                :model-value="getNavVisible(nav.key)"
                @update:model-value="toggleNav(nav.key)"
              />
            </div>
          </div>
        </div>
      </details>
    </div>

  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { useSettingsStore } from '../../stores/settings';
import { normalizeNightTime } from '../../utils/nightModeSchedule';
import type { AccentColor, FeedDensity, PageTransitionStyle } from '../../types/settings';
import AppSwitch from '../../components/common/AppSwitch.vue';
import AppButton from '../../components/common/AppButton.vue';
import { moreNavs } from '../../config/navigation';
import { usePlatformShortcuts } from '../../utils/shortcuts';
import { useShortcutHints } from '../../composables/useShortcutHints';
import { showToast } from '../../utils/toast';
import { isTouchMobilePlatform } from '../../utils/platform';
import { triggerHapticFeedback } from '../../utils/haptics';
import { buildLightBackground } from '../../utils/lightBackground';

const settingsStore = useSettingsStore();
const isOvernightNightSchedule = computed(() => settingsStore.settings.nightModeStart > settingsStore.settings.nightModeEnd);

function changeNightTime(key: 'nightModeStart' | 'nightModeEnd', event: Event) {
  const input = event.target as HTMLInputElement;
  const time = normalizeNightTime(input.value, settingsStore.settings[key]);
  settingsStore.settings[key] = time;
  input.value = time;
}
const lightBackgroundOptions = [{ label: '默认', color: '' }, { label: '柔和浅灰', color: '#e5e7eb' }, { label: '暖米色', color: '#eee8dc' }];
const lightBackgroundPreview = computed(() => buildLightBackground(settingsStore.settings.lightBackgroundColor));
const { formatShortcut } = usePlatformShortcuts();
const showShortcutHints = useShortcutHints();
const fontPickerOpening = ref(false);
const isAndroidTauri = isTauri() && typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
// 该开关是桌面端语义（窄窗口是否保留桌面外壳）；手机上窗口永远是窄的，开关会毁掉移动外壳，直接不展示。
const showDesktopLayoutSwitch = !isTouchMobilePlatform();

function toggleHapticFeedback(enabled: boolean) {
  settingsStore.settings.hapticFeedback = enabled;
  // 开启时立即给一次轻触确认，关闭时保持静音。
  if (enabled) triggerHapticFeedback('medium', { ignoreSetting: true });
}
const selectedFontLabel = computed(() => settingsStore.settings.fontFamily || '系统默认');

const accentColors = computed<{ key: AccentColor; label: string; color: string }[]>(() => [
  { key: 'green', label: '酷安绿', color: '#10b768' },
  { key: 'blue', label: '活力蓝', color: '#2f7bff' },
  { key: 'violet', label: '优雅紫', color: '#7c5cff' },
  { key: 'orange', label: '暖橙', color: '#f58220' },
  { key: 'custom', label: '自定义', color: settingsStore.settings.customThemeAccent },
]);

const hasCustomThemeChanges = computed(() =>
  settingsStore.settings.customThemePrimary.toLowerCase() !== '#10b768'
  || settingsStore.settings.customThemeAccent.toLowerCase() !== '#10b768',
);

function resetCustomThemeColors() {
  settingsStore.settings.customThemePrimary = '#10b768';
  settingsStore.settings.customThemeAccent = '#10b768';
}

const densityOptions: { key: FeedDensity; label: string; icon: string }[] = [
  { key: 'comfortable', label: '舒适', icon: '▨' },
  { key: 'standard', label: '标准', icon: '▦' },
  { key: 'compact', label: '紧凑', icon: '▤' },
];

const transitionStyleOptions: { key: PageTransitionStyle; label: string }[] = [
  { key: 'fluid', label: '流体容器' },
  { key: 'native', label: '官方原生' },
];

function adjustFontSize(delta: number) {
  const next = Math.min(Math.max(settingsStore.settings.fontSize + delta, 12), 20);
  settingsStore.settings.fontSize = next;
}

async function openFontPicker() {
  if (fontPickerOpening.value) return;
  fontPickerOpening.value = true;
  try {
    const selected = await invoke<string | null>('pick_font_family', {
      currentFont: settingsStore.settings.fontFamily || null,
    });
    const fontFamily = selected?.trim();
    if (fontFamily) settingsStore.settings.fontFamily = fontFamily;
  } catch (error) {
    showToast(`打开系统字体选择器失败：${error instanceof Error ? error.message : String(error)}`, 'error');
  } finally {
    fontPickerOpening.value = false;
  }
}

function resetFontFamily() {
  settingsStore.settings.fontFamily = '';
}

const navItems = [
  { key: 'home', label: '首页', icon: 'fas fa-home' },
  { key: 'discover', label: '发现', icon: 'fas fa-compass' },
  { key: 'topics', label: '话题', icon: 'fas fa-hashtag' },
  { key: 'digital', label: '数码', icon: 'fas fa-microchip' },
  { key: 'pictures', label: '酷图', icon: 'far fa-images' },
  { key: 'more', label: '更多服务', icon: 'fas fa-shapes' },
  { key: 'notifications', label: '通知', icon: 'far fa-bell' },
  { key: 'favorites', label: '收藏', icon: 'far fa-bookmark' },
  { key: 'history', label: '历史', icon: 'far fa-clock' },
  { key: 'messages', label: '消息', icon: 'far fa-comment-alt' },
  { key: 'following', label: '关注', icon: 'fas fa-user-group' },
];

const moreNavItems = moreNavs.map(({ key, label, icon }) => ({ key, label, icon }));

function getNavVisible(key: string): boolean {
  const vis = settingsStore.settings.navVisibility;
  if (!vis) return true;
  return vis[key as keyof typeof vis] !== false;
}

function toggleNav(key: string) {
  settingsStore.toggleNavVisibility(key as any);
}
</script>


<style scoped>
.light-background-options { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.light-background-option, .light-background-custom { display: inline-flex; align-items: center; gap: 8px; min-height: 42px; max-width: 100%; padding: 8px 12px; border: 1px solid var(--border); border-radius: var(--radius-control); background: var(--background); color: var(--text-primary); font: inherit; font-size: var(--font-size-sub); cursor: pointer; transition: border-color var(--duration-fast) var(--ease-default); }
.light-background-option:hover, .light-background-custom:hover { border-color: var(--brand-primary); }
.light-background-option.is-active { border-color: var(--brand-primary); background: var(--brand-soft); }
.background-swatch { width: 20px; height: 20px; border: 1px solid var(--border); border-radius: 50%; flex-shrink: 0; }
.light-background-custom input { width: 34px; height: 28px; padding: 0; border: 0; background: transparent; cursor: pointer; }
.light-background-preview { margin-top: 12px; padding: 14px; border: 1px solid; border-radius: var(--radius-card); color: #17191c; }
.light-background-preview span { display: block; padding: 14px; border-radius: var(--radius-control); }
.nav-disclosure { min-width: 0; }
.nav-disclosure > summary { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 44px; padding: 10px 12px; border: 1px dashed var(--border); border-radius: var(--radius-control); background: var(--background); color: var(--text-primary); font-size: var(--font-size-sub); font-weight: var(--font-weight-semibold); list-style: none; cursor: pointer; }
.nav-disclosure > summary::-webkit-details-marker { display: none; }
.nav-disclosure > summary > span { display: flex; align-items: center; gap: 10px; min-width: 0; overflow-wrap: anywhere; }
.nav-disclosure > summary > span > i { flex-shrink: 0; color: var(--brand-primary); }
.nav-disclosure > summary > .fa-chevron-down { flex-shrink: 0; font-size: 12px; transition: transform var(--duration-fast); }
.nav-disclosure[open] > summary > .fa-chevron-down { transform: rotate(180deg); }
.nav-disclosure > summary:focus-visible { outline: 2px solid var(--brand-primary); outline-offset: 2px; }
.nav-disclosure-content { display: flex; flex-direction: column; gap: var(--space-3); padding-top: 12px; }

.settings-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  width: 100%;
  max-width: 760px;
  min-width: 0;
  box-sizing: border-box;
  container-type: inline-size;
  container-name: appearance-settings;
}

.section-title {
  font-size: var(--font-size-title-md);
  font-weight: var(--font-weight-bold);
  color: var(--text-primary);
  border-bottom: 1px solid var(--border);
  padding-bottom: var(--space-3);
}

.setting-group {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
}

.group-title {
  margin: 0;
  font-size: var(--font-size-title-sm);
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
}

.group-sub {
  font-size: var(--font-size-sub);
  color: var(--text-tertiary);
  line-height: 1.5;
  margin: -4px 0 0;
  overflow-wrap: anywhere;
}

.nav-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: var(--space-3);
  margin-top: var(--space-2);
}

.nav-toggle-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-3) var(--space-4);
  background-color: var(--background);
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
}

.nav-item-meta {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-width: 0;
}

.nav-item-icon {
  color: var(--brand-primary);
  font-size: 14px;
  width: 16px;
  text-align: center;
  flex-shrink: 0;
}

.nav-item-name {
  font-size: var(--font-size-sub);
  color: var(--text-primary);
  font-weight: var(--font-weight-medium);
  overflow-wrap: anywhere;
}

.theme-options {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 180px));
  gap: var(--space-4);
}

.theme-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-3);
  background-color: var(--background);
  border: 2px solid var(--border);
  border-radius: var(--radius-card);
  cursor: pointer;
  transition: all var(--duration-fast) var(--ease-default);
}

.theme-card > span {
  font-size: var(--font-size-sub);
  font-weight: var(--font-weight-medium);
  color: var(--text-primary);
}

.theme-card:focus-visible { outline: 2px solid var(--brand-primary); outline-offset: 2px; }

.scheduled-preview {
  display: grid;
  place-items: center;
  background: linear-gradient(135deg, #f3f6f8 0%, #e4e9ee 49.5%, #1c2026 50.5%, #0f1113 100%);
}

.scheduled-preview-badge {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--surface);
  border: 1px solid var(--border);
  color: var(--brand-primary);
  font-size: 13px;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.14);
}

.night-mode-times {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 16px;
  background: var(--background);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
}

.night-schedule-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.night-schedule-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--font-size-sub);
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
}

.night-schedule-title i {
  color: var(--brand-primary);
  font-size: 13px;
}

.night-schedule-status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 10px;
  border-radius: var(--radius-pill);
  font-size: 12px;
  font-weight: var(--font-weight-medium);
}

.night-schedule-status.is-dark {
  background: var(--brand-soft);
  color: var(--brand-primary);
}

.night-schedule-status.is-light {
  background: var(--surface);
  border: 1px solid var(--border);
  color: var(--text-secondary);
}

.night-schedule-fields {
  display: flex;
  align-items: center;
  gap: 10px 14px;
  flex-wrap: wrap;
}

.night-time-field {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.night-time-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--text-secondary);
  font-size: var(--font-size-caption);
  white-space: nowrap;
}

.night-next-day {
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 5px;
  border-radius: var(--radius-xs);
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-size: 10.5px;
  font-weight: var(--font-weight-semibold);
}

.night-time-field input {
  height: 36px;
  padding: 0 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--surface);
  color: var(--text-primary);
  font-size: var(--font-size-sub);
  font-variant-numeric: tabular-nums;
  outline: none;
  transition: border-color var(--duration-fast) var(--ease-default), box-shadow var(--duration-fast) var(--ease-default);
}

.night-time-field input:hover {
  border-color: var(--text-tertiary);
}

.night-time-field input:focus {
  border-color: var(--brand-primary);
  box-shadow: 0 0 0 3px var(--brand-soft);
}

.night-time-sep {
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
}

.night-schedule-tip {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  line-height: 1.45;
}

@media (max-width: 600px) {
  .night-schedule-fields {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }

  .night-time-sep {
    display: none;
  }

  .night-time-field {
    justify-content: space-between;
    width: 100%;
  }

  .night-time-field input {
    height: 40px;
  }
}

@container appearance-settings (max-width: 520px) {
  .night-schedule-fields {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }

  .night-time-sep {
    display: none;
  }

  .night-time-field {
    justify-content: space-between;
    width: 100%;
  }
}

.theme-card.is-active {
  border-color: var(--brand-primary);
  background-color: var(--brand-soft);
}

.preview-box {
  width: 100%;
  height: 64px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
}

.transition-style-options {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px;
  border-radius: var(--radius-control, 8px);
  background: var(--background-secondary);
  border: 1px solid var(--border-light);
}

.transition-style-btn {
  border: 0;
  background: transparent;
  color: var(--text-secondary);
  padding: 5px 12px;
  border-radius: 6px;
  font: inherit;
  font-size: var(--font-size-caption);
  font-weight: var(--font-weight-medium);
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}

.transition-style-btn.is-active {
  background: var(--surface);
  color: var(--brand-primary);
  box-shadow: var(--shadow-sm);
}

.transition-style-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.light-preview { background-color: #ffffff; }
.dark-preview { background-color: #0f1113; }
.system-preview { background: linear-gradient(135deg, #ffffff 50%, #0f1113 50%); }

.setting-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3) var(--space-4);
  padding: var(--space-3) 0;
  border-bottom: 1px solid var(--border-light);
}

.row-info {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1 1 200px;
  min-width: 0;
  max-width: 100%;
  overflow-wrap: anywhere;
}

.row-label {
  font-size: var(--font-size-sub);
  font-weight: var(--font-weight-medium);
  color: var(--text-primary);
}

.row-sub {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.zoom-controls {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.accent-options {
  display: flex;
  gap: var(--space-3);
  flex-wrap: wrap;
  margin-top: var(--space-2);
}

.custom-theme-panel {
  margin-top: 12px;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background-color: var(--background);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.custom-theme-pickers {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 10px;
}

.custom-color-tile {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--border-light, var(--border));
  border-radius: 10px;
  background-color: var(--surface);
  cursor: pointer;
  transition: border-color var(--duration-fast) var(--ease-default);
}

.custom-color-tile:hover,
.custom-color-tile:focus-within {
  border-color: var(--brand-primary);
}

.custom-color-swatch {
  flex: 0 0 28px;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: 1px solid rgba(0, 0, 0, 0.12);
}

.custom-color-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.custom-color-label {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-primary);
}

.custom-color-sub {
  font-size: 11.5px;
  color: var(--text-tertiary);
}

.custom-color-hex {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--text-secondary);
}

.custom-color-input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}

.custom-theme-preview {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--border-light, var(--border));
}

.custom-preview-samples {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.preview-primary-btn {
  display: inline-flex;
  align-items: center;
  height: 28px;
  padding: 0 12px;
  border-radius: var(--radius-control);
  background-color: var(--brand-action-fill, var(--brand-primary));
  color: var(--brand-action-text, var(--text-inverse));
  font-size: 12.5px;
  font-weight: 600;
}

.preview-soft-tag {
  display: inline-flex;
  align-items: center;
  height: 26px;
  padding: 0 10px;
  border-radius: var(--radius-pill);
  background-color: var(--brand-soft);
  color: var(--brand-primary);
  font-size: 12px;
  font-weight: 600;
}

.preview-accent-link {
  color: var(--brand-primary);
  font-size: 12.5px;
  font-weight: 500;
}

.custom-theme-reset {
  border: 0;
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
  padding: 4px 8px;
  border-radius: var(--radius-control);
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}

.custom-theme-reset:hover {
  background-color: var(--surface-hover);
  color: var(--text-primary);
}

.accent-swatch {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  background-color: var(--background);
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  cursor: pointer;
  font: inherit;
  font-size: var(--font-size-sub);
  color: var(--text-secondary);
  transition: all var(--duration-fast) var(--ease-default);
  user-select: none;
}

.accent-swatch:hover {
  border-color: var(--swatch-color);
  color: var(--text-primary);
}

.accent-swatch.is-active {
  border-color: var(--swatch-color);
  background-color: var(--brand-soft);
  color: var(--text-primary);
  font-weight: var(--font-weight-semibold);
}

.swatch-dot {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background-color: var(--swatch-color);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.2);
}

.density-options {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin-top: var(--space-2);
}

.density-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-5);
  background-color: var(--background);
  border: 2px solid var(--border);
  border-radius: var(--radius-card);
  cursor: pointer;
  font-size: var(--font-size-sub);
  color: var(--text-secondary);
  transition: all var(--duration-fast) var(--ease-default);
  user-select: none;
}

.density-card:hover {
  border-color: var(--brand-primary);
  color: var(--text-primary);
}

.density-card.is-active {
  border-color: var(--brand-primary);
  background-color: var(--brand-soft);
  color: var(--brand-primary);
  font-weight: var(--font-weight-semibold);
}

.density-icon {
  font-size: 18px;
  letter-spacing: -1px;
}

.zoom-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: var(--radius-control);
  background-color: var(--background);
  border: 1px solid var(--border);
  color: var(--text-primary);
  font-size: 16px;
  font-weight: bold;
  cursor: pointer;
  transition: border-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}

.zoom-btn:hover {
  border-color: var(--brand-primary);
  color: var(--brand-primary);
}

.zoom-value {
  font-size: var(--font-size-sub);
  min-width: 44px;
  text-align: center;
}

.font-picker-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  flex-shrink: 0;
  max-width: 100%;
}

.font-picker-button {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  width: 220px;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
  padding: 6px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background-color: var(--background);
  color: var(--text-primary);
  cursor: pointer;
  font: inherit;
  font-size: var(--font-size-sub);
  text-align: left;
  transition: border-color var(--duration-fast) var(--ease-default);
}

.font-picker-button:hover:not(:disabled),
.font-picker-button:focus-visible {
  border-color: var(--brand-primary);
  outline: none;
}

.font-picker-button:disabled {
  cursor: wait;
  opacity: 0.7;
}

.font-picker-value {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 720px) {
  .theme-options {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-3);
  }

  .theme-card {
    min-width: 0;
    padding: var(--space-2);
  }

  .preview-box {
    height: 48px;
  }

  .setting-row {
    align-items: flex-start;
    gap: 12px;
  }

  .font-picker-controls {
    flex: 1 1 100%;
    min-width: 0;
  }

  .font-picker-button {
    flex: 1 1 auto;
    width: auto;
    min-width: 0;
    max-width: none;
  }

  .density-options {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }

  .density-card {
    min-width: 0;
    padding: var(--space-3) 6px;
  }

  .nav-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .nav-toggle-card {
    min-width: 0;
  }
}

@container appearance-settings (max-width: 600px) {
  .theme-options {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-3);
  }

  .theme-card {
    min-width: 0;
    padding: var(--space-2);
  }

  .preview-box {
    height: 48px;
  }

  .setting-row {
    align-items: flex-start;
    gap: 12px;
  }

  .font-picker-controls {
    flex: 1 1 100%;
    min-width: 0;
  }

  .font-picker-button {
    flex: 1 1 auto;
    width: auto;
    min-width: 0;
    max-width: none;
  }

  .density-options {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }

  .density-card {
    min-width: 0;
    padding: var(--space-3) 6px;
  }

  .nav-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .nav-toggle-card {
    min-width: 0;
  }
}
</style>
