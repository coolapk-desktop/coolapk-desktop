export type ThemeMode = 'light' | 'dark' | 'system' | 'scheduled';
export type FeedDensity = 'comfortable' | 'standard' | 'compact';
export type FeedLayout = 'single' | 'double';
export type FavoriteCollectionViewMode = 'large' | 'single' | 'double' | 'no-image';
export type FavoriteCollectionSortMode = 'default' | 'name' | 'item-count' | 'favorite-count' | 'follower-count';
export type FavoriteCollectionSortDirection = 'asc' | 'desc';
export type CommentSortPreference = 'default' | 'likes' | 'latest';
export type TopicDiscussionSortPreference = 'default' | 'latest' | 'hot';
/** 空字符串表示使用应用原有的系统回退字体栈，否则保存 Windows 返回的字体族名称。 */
export type FontFamily = string;
export type ImageQuality = 'standard' | 'hd' | 'raw';
export type AccentColor = 'green' | 'blue' | 'violet' | 'orange' | 'custom';
export type HomeTabKey = string;
export type ExternalLinkMode = 'internal' | 'system';
export type TimeDisplayMode = 'relative' | 'absolute';
export type MessageEnterBehavior = 'send' | 'newline';
export type UpdateChannel = 'stable' | 'beta';
export type UpdateDownloadRoute = 'auto' | 'direct' | 'proxy';
export type UpdateDownloadProxy = 'gh-proxy.com' | 'gh-proxy.org' | 'wget.la' | 'ghproxy.net' | 'custom';
export type LiveTileSource = 'index_v8' | 'hot' | 'news' | 'digest';
export type PageTransitionStyle = 'fluid' | 'native';

/** 官方 ConfigPage 实体模型（对齐 com.coolapk.market.model.ConfigPage） */
export interface ConfigPageTab {
  id?: number | string;
  title: string;
  page_name?: string;
  url: string;
  logo?: string;
  subTitle?: string;
  /** APK ConfigPage.entities：空 URL 是分组标题，其余实体是可点击子栏目。 */
  entities?: ConfigPageSubChannel[];
  rawEntities?: ConfigPageSubChannel[];
  raw_entities?: ConfigPageSubChannel[];
  page_fixed?: number;
  page_visibility?: number;
  order?: number;
}

export interface ConfigPageSubChannel {
  id?: number | string;
  entityId?: number | string;
  entity_id?: number | string;
  title?: string;
  url?: string;
  logo?: string;
  icon?: string;
  subTitle?: string;
  page_name?: string;
  [key: string]: unknown;
}

export interface NavVisibilitySettings {
  home: boolean;
  feeds: boolean;
  discover: boolean;
  apps: boolean;
  games: boolean;
  digital: boolean;
  topics: boolean;
  reviews: boolean;
  secondhand: boolean;
  albums: boolean;
  pictures: boolean;
  my_products: boolean;
  notifications: boolean;
  favorites: boolean;
  history: boolean;
  messages: boolean;
  following: boolean;
  downloads: boolean;
  goods: boolean;
  events: boolean;
  nodes: boolean;
  anylist: boolean;
  mydyh: boolean;
  more: boolean;
  my: boolean;
  my_likes: boolean;
  my_comments: boolean;
  my_feeds: boolean;
  my_recent: boolean;
  followed_nodes: boolean;
  followed_topics: boolean;
  followed_apps: boolean;
  followed_collections: boolean;
  followed_questions: boolean;
  followed_products: boolean;
  recent_contacts: boolean;
  recycle_bin: boolean;
  hidden_replies: boolean;
  my_devices: boolean;
  my_albums: boolean;
  my_votes: boolean;
  my_gifts: boolean;
}

/** 设备信息（请求头指纹）：机型/Android 版本/Build 内嵌于 User-Agent，
 * App 版本/版本号/SDK Int/Locale/暗色模式为独立请求头。
 * 数盟设备 ID 用于 X-App-Device 首字段；ddid 单独填写，仅在服务端要求 DDI 的写请求中作为 Cookie 发送。 */
export interface DeviceFingerprintSettings {
  /** 是否启用自定义设备信息（关闭时使用客户端默认值） */
  customFingerprint: boolean;
  /** 手动填写的数盟设备 ID（设备ID / ShuzlmID），用于 X-App-Device 首字段 */
  deviceId: string;
  /** 手动填写的 DDI 会话值，仅作为对应写请求的 ddid Cookie 值 */
  ddid: string;
  /** 系统制造商与品牌，旧配置可由已核实的预设补齐 */
  manufacturer?: string;
  brand?: string;
  /** 机型型号，内嵌 UA，如 "23127PN0CC"（小米 14） */
  model: string;
  /** UA 内 Android 版本，如 "16" */
  androidVersion: string;
  /** UA 内 Build 号，如 "AQ3A.250226.002" */
  build: string;
  /** UA 的 ROM 信息，如 "HyperOS_3.0; 3.0.310.0"；留空使用 Android 版本 */
  rom?: string;
  /** X-App-Version，如 "16.6.5" */
  appVersion: string;
  /** X-App-Code，如 "2610162" */
  appCode: string;
  /** X-App-Supported，留空跟随 X-App-Code */
  appSupported: string;
  /** X-App-Channel，留空使用默认渠道 */
  appChannel: string;
  /** X-App-Mode，同步到 User-Agent */
  appMode: 'universal' | 'community' | 'market';
  /** X-Api-Version，如 "16" */
  apiVersion: string;
  /** X-Sdk-Int，如 "35" */
  sdkInt: string;
  /** X-Sdk-Locale，如 "zh-CN" */
  locale: string;
  /** X-Dark-Mode："0" 浅色 / "1" 深色 */
  darkMode: '0' | '1';
}

export interface AppSettings {
  theme: ThemeMode;
  nightModeStart: string;
  nightModeEnd: string;
  density: FeedDensity;
  feedLayout: FeedLayout;
  fontFamily: FontFamily;
  fontSize: number;
  zoom: number;
  zoomManuallySet: boolean;
  sidebarCollapsed: boolean;
  showPageTabBar: boolean;
  /** 窗口宽度缩小（< 720px）时不自动切换为移动端模式（保留桌面端顶栏、侧边栏和标签页） */
  disableAutoMobileMode: boolean;
  /** 移动端官方样式动态详情；关闭后沿用原详情和内联评论。 */
  officialMobileFeedDetail: boolean;
  /** 宽窗口下点击动态是否直接进入详情页；关闭时在当前页展开评论。 */
  desktopFeedDetailOnClick: boolean;
  /** 桌面端评论显示在右侧，与点击动态进入详情页独立控制。 */
  desktopCommentsOnRight: boolean;
  /** 已应用右侧评论默认关闭的一次性迁移；重启后保留用户的新选择。 */
  desktopCommentsDefaultOffMigrated: boolean;
  myRecentPinned: boolean;
  moreExpanded: boolean;
  reduceMotion: boolean;
  /** 移动端互动按钮（点赞、收藏、关注、投票等）的触感震动反馈开关。 */
  hapticFeedback: boolean;
  /** 页面切换与卡片展开收起动效风格：fluid 为流畅共享容器，native 为官方原生详情过渡。 */
  pageTransitionStyle: PageTransitionStyle;
  accentColor: AccentColor;
  customThemePrimary: string;
  customThemeAccent: string;
  /** 浅色界面的自定义底色；空字符串沿用默认主题。 */
  lightBackgroundColor: string;
  collapseLines: number;
  autoPlayGif: boolean;
  autoPlayLivePhotoSound: boolean;
  hdrImageDisplay: boolean;
  suppressUnsupportedLivePhotoCodecPrompt: boolean;
  autoLoadOriginalImage: boolean;
  noImageMode: boolean;
  /** 无图模式下仅在动态详情中显示图片。 */
  showImagesInDetail: boolean;
  /** 桌面端多图按可用宽度排列，空间不足时自动换行。 */
  adaptiveFeedImages: boolean;
  showDeviceInfo: boolean;
  /** 是否显示动态顶部的作者背景与装饰图，不影响正文配图。 */
  showFeedBackground: boolean;
  /** 居中对齐头条快捷入口与关注分组。 */
  centerHomeSections: boolean;
  /** 显示头条顶部的快捷入口。 */
  showHeadlineQuickLinks: boolean;
  /** 隐藏应用内页面的滚动条。 */
  hideScrollbars: boolean;
  showHomeMonthlyRank: boolean;
  /** 首页右栏热门资讯开关，以及热榜上次选择的时间范围。 */
  showHomeHotNews: boolean;
  homeSidebarRankPeriod: 'day' | 'week' | 'month';
  showHomeHotTopics: boolean;
  /** 移动阅读时自动收起首页搜索栏、Dock 或详情底栏，保留栏目导航。 */
  autoHideMobileNavigation: boolean;
  /** 首页和话题顶部导航的液态玻璃总开关，默认关闭。 */
  headerGlass: boolean;
  defaultHomeTab: HomeTabKey;
  liveTileEnabled: boolean;
  liveTileSource: LiveTileSource;
  homeTabOrder: HomeTabKey[];
  /** 搜索分类的自定义顺序，综合固定第一；空数组沿用服务端顺序。 */
  searchTabOrder: string[];
  favoriteCollectionViewMode: FavoriteCollectionViewMode;
  favoriteCollectionSortMode: FavoriteCollectionSortMode;
  favoriteCollectionSortDirection: FavoriteCollectionSortDirection;
  /** 普通评论与话题讨论分别使用的默认排序。 */
  commentDefaultSortMode: CommentSortPreference;
  topicDiscussionDefaultSortMode: TopicDiscussionSortPreference;
  downloadPath: string;
  maxConcurrentDownloads: number;
  autoCleanCache: boolean;
  cacheThresholdMB: number;
  cacheTtlDays: number;
  cachePath: string;
  imageQuality: ImageQuality;
  navVisibility?: NavVisibilitySettings;
  checkUpdateOnStartup: boolean;
  ignoredUpdateVersion: string;
  ignoreAllUpdates: boolean;
  closeToTray: boolean;
  autostart: boolean;
  startMinimized: boolean;
  alwaysOnTop: boolean;
  rememberWindowState: boolean;
  notifyReplies: boolean;
  notifyAt: boolean;
  notifyPm: boolean;
  likeNotificationMuteUntil: number;
  desktopNotifications: boolean;
  androidBackgroundNotifications: boolean;
  notificationSound: boolean;
  notificationPollInterval: number;
  externalLinkMode: ExternalLinkMode;
  timeDisplay: TimeDisplayMode;
  messageEnterBehavior: MessageEnterBehavior;
  blockedKeywords: string[];
  publishDeviceSignature: boolean;
  deviceSignature: string;
  imageOpenMode: ExternalLinkMode;
  updateSpeedLimitKBps: number;
  updateDownloadRoute: UpdateDownloadRoute;
  updateDownloadProxy: UpdateDownloadProxy;
  updateDownloadCustomProxy: string;
  networkProxyUrl: string;
  imageFallbackIp: string;
  notifyDownloadComplete: boolean;
  updateChannel: UpdateChannel;
  experimentalFeatures: boolean;
  deviceFingerprint: DeviceFingerprintSettings;
}
