import { downloadInBrowser, invoke, isWebBuild } from './runtime';
import type { PublishOptions } from '../types/publish';
import { router } from '../router';
import { getFeedDetailMessage, hasFeedMoreSuffix, parseWebFeedDetail } from '../utils/feedContent';
import { getCoolapkUserLinkName, isCoolapkWebUrl, normalizeCoolapkRoute } from '../utils/coolapkRoute';
import { normalizeUserUid } from '../utils/userRoute';
import { requestWithPolicy, type RequestPolicy } from '../utils/requestCenter';
import { logDiagnostic, logDiagnosticLimited, classifyDiagnosticRequestError, summarizeDiagnosticError } from '../utils/diagnosticLogger';
import { apiEnvelopeError } from '../utils/apiErrorMessage';
import { extractCaptchaParamsFromError, verifyWithCaptcha } from '../utils/neteaseCaptcha';
import type { UpdatePackageType } from '../utils/updateChecker';
import type { UpdateDownloadProxy, UpdateDownloadRoute } from '../types/settings';
import { showToast } from '../utils/toast';
import { getOriginalImageUrl } from '../utils/image';
import { getMemoryCachedResourceSync, retainResourceUrl } from '../utils/resourceCache';
import { invalidateFeedFullText } from '../utils/feedFullTextCache';
import { useSettingsStore } from '../stores/settings';
import { didNavigate } from '../utils/navigation';
import { invalidateFeedStatisticsReplies, reuseFeedReplyPage, reuseReplyStatisticsDetail } from '../utils/feedStatisticsCache';

function tauriInvokeAvailable(): boolean {
  return typeof window !== 'undefined' && Boolean((window as any).__TAURI_INTERNALS__);
}

async function safeFetchOnce(pythonEndpoint: string, tauriCmd: string, tauriArgs: any = {}) {
  let rustError: unknown;

  // 1. 优先使用 Tauri 2 原生 Rust Core (`client.rs`) 发起零延迟 API 请求
  try {
    const rustRes = await invoke(tauriCmd, tauriArgs);
    if (rustRes && (rustRes as any).code === 200) {
      return rustRes;
    }
    throw apiEnvelopeError(rustRes)
      || new Error(`Rust API returned an invalid response for ${tauriCmd}`);
  } catch (err) {
    rustError = err;
    console.warn(`[Tauri Invoke fallback to Python] cmd: ${tauriCmd}`, err);
  }

  // 2. 如果无 Tauri 环境，连通 Python 后端
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);

    const resp = await fetch(`http://127.0.0.1:8080/api${pythonEndpoint}`, {
      signal: controller.signal
    });
    clearTimeout(timer);

    const body = await resp.text();
    if (!resp.ok) {
      throw new Error(`Python API returned HTTP ${resp.status}: ${body.slice(0, 200)}`);
    }

    const json = JSON.parse(body);
    if (json && json.code === 200) {
      return json;
    }
    throw new Error(json?.message || 'Python API returned an invalid response');
  } catch (pythonError) {
    // 桌面端没有 Python 兜底服务，它的连接错误只是噪音：
    // 有 Tauri 环境时直接抛出原生错误，让界面按统一规则翻译成中文提示。
    console.warn('[Tauri Invoke fallback to Python]', pythonError);
    const rustMessage = rustError instanceof Error ? rustError.message : String(rustError);
    const pythonMessage = pythonError instanceof Error ? pythonError.message : String(pythonError);
    if (rustError && tauriInvokeAvailable()) {
      throw rustError instanceof Error ? rustError : new Error(rustMessage);
    }
    throw new Error(`接口请求失败。Rust: ${rustMessage}; Python: ${pythonMessage}`);
  }
}

async function safeFetch(pythonEndpoint: string, tauriCmd: string, tauriArgs: any = {}) {
  return requestWithPolicy(tauriCmd, () => safeFetchOnce(pythonEndpoint, tauriCmd, tauriArgs), { retry: true, kind: 'feed' });
}

type NativeRequestOptions = RequestPolicy;

/**
 * 只读命令前缀白名单。invokeNative 默认把命令当作「写操作」处理（不重试），
 * 只有命中这里的前缀才沿用原来的默认重试行为：
 * 新的读接口只要按 get_/list_/search_ 之类命名就自动安全，未知命令则不会被盲目重试。
 */
const READ_ONLY_COMMAND_PREFIXES = ['get_', 'list_', 'search_', 'fetch_', 'resolve_', 'check_', 'query_', 'load_'];
/** 少数不以只读前缀命名的只读命令（状态查询等）。 */
const READ_ONLY_COMMANDS = new Set(['agent_bridge_status', 'agent_bridge_usage_guide', 'prepare_goods_by_url']);

/**
 * 上传类命令：原生侧可能耗时数十秒到数分钟，且取消不了。
 * 统一关闭重试并解除 UI 超时（timeoutMs: 0），失败/进度由调用方 UI 自己呈现，
 * 避免外层 15s 假超时把仍在进行的上传判成失败后触发重复上传。
 */
const UPLOAD_COMMANDS = new Set(['upload_image', 'upload_publish_video', 'change_avatar']);

/**
 * 判断命令是否属于写操作（发动态/发评论/点赞/关注/上传/改资料/登录等）。
 * 写操作重试会在原生任务其实已成功时重复提交，因此默认不重试。
 */
export function isMutationCommand(command: string): boolean {
  if (READ_ONLY_COMMANDS.has(command)) return false;
  if (UPLOAD_COMMANDS.has(command)) return true;
  return !READ_ONLY_COMMAND_PREFIXES.some(prefix => command.startsWith(prefix));
}

const SAFE_DIAGNOSTIC_ARG_KEYS = new Set([
  'feedId', 'replyId', 'uid', 'page', 'firstItem', 'lastItem', 'listType', 'feedType',
  'productId', 'collectionId', 'albumId', 'eventId', 'dyhId', 'nodeId', 'nodeType',
  'searchType', 'sort', 'mode', 'type', 'entityId', 'entityType',
]);

function summarizeNativeRequestArgs(args: unknown): string {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return '';
  return Object.entries(args as Record<string, unknown>)
    .filter(([key, value]) => SAFE_DIAGNOSTIC_ARG_KEYS.has(key) && ['string', 'number', 'boolean'].includes(typeof value))
    .map(([key, value]) => `${key}=${String(value).slice(0, 80)}`)
    .join(' ')
    .slice(0, 500);
}

async function invokeNative(tauriCmd: string, tauriArgs: any = {}, options: NativeRequestOptions = {}) {
  const started = Date.now();
  const context = summarizeNativeRequestArgs(tauriArgs);
  // 写操作、上传命令的默认策略在这里统一注入，调用点只需在确有需要时显式覆盖（options 优先级最高）。
  const policy: NativeRequestOptions = {
    mutation: isMutationCommand(tauriCmd),
    ...(UPLOAD_COMMANDS.has(tauriCmd) ? { timeoutMs: 0 } : {}),
    ...options,
  };
  try {
    const result = await requestWithPolicy(tauriCmd, async () => {
      const response = await invoke(tauriCmd, tauriArgs);
      if (response && (response as any).code === 200) return response as any;
      throw apiEnvelopeError(response) || new Error((response as any)?.message || `${tauriCmd} 返回格式不正确`);
    }, policy);
    logDiagnostic('debug', 'api', 'request_ok', `${tauriCmd}${context ? ` ${context}` : ''} elapsed_ms=${Date.now() - started}`);
    return result;
  } catch (error) {
    const category = classifyDiagnosticRequestError(error);
    logDiagnosticLimited('warn', 'api', 'request_failed', `${tauriCmd}${context ? ` ${context}` : ''} elapsed_ms=${Date.now() - started} category=${category} reason=${summarizeDiagnosticError(error)}`,
      60_000, `api:failed:${tauriCmd}:${category}`);
    throw error;
  }
}

const commentCaptchaVerifications = new Map<string, Promise<string>>();

async function invokeCommentList(command: string, args: Record<string, unknown>) {
  const request = (postToken?: string, postTokenField?: string) => invokeNative(command,
    postToken ? { ...args, postToken, postTokenField } : args, { retry: false, kind: 'comment' });
  try {
    return await request();
  } catch (error) {
    const captcha = extractCaptchaParamsFromError(error);
    if (!captcha) throw error;
    // 仅在服务端明确要求验证时弹窗；并发请求共用验证，成功的 Cookie 由 Rust 保留复用。
    let verification = commentCaptchaVerifications.get(captcha.captchaId);
    if (!verification) {
      verification = verifyWithCaptcha(captcha.captchaId);
      commentCaptchaVerifications.set(captcha.captchaId, verification);
    }
    let postToken: string;
    try {
      postToken = await verification;
    } finally {
      if (commentCaptchaVerifications.get(captcha.captchaId) === verification) commentCaptchaVerifications.delete(captcha.captchaId);
    }
    try {
      return await request(postToken, captcha.captchaField);
    } catch (retryError) {
      if (extractCaptchaParamsFromError(retryError)) {
        throw new Error('验证后仍无法加载评论，请稍后重试');
      }
      throw retryError;
    }
  }
}

export class CoolapkTauriAPI {
  // 1. 首页推荐
  static async getIndexV8Feeds(page: number = 1) {
    return await invokeNative('get_index_v8_feeds', { page }, { retry: true, kind: 'feed' });
  }

  static async getIndexV8FeedsPaged(options: {
    page: number;
    firstItem?: string;
    lastItem?: string;
  }) {
    return await invokeNative('get_index_v8_feeds_paged', {
      page: options.page,
      firstItem: options.firstItem || '',
      lastItem: options.lastItem || '',
    }, { retry: true, kind: 'feed' });
  }

  static async getIndexV8EntitiesPaged(options: {
    page: number;
    firstItem?: string;
    lastItem?: string;
  }) {
    return await invokeNative('get_index_v8_entities_paged', {
      page: options.page,
      firstItem: options.firstItem || '',
      lastItem: options.lastItem || '',
    }, { retry: true, kind: 'feed' });
  }

  // 1.1 首页 Tab 配置（关注/热榜/快讯/话题频道 + 热门搜索）
  static async getTabConfig() {
    return await invokeNative('get_tab_config');
  }

  // 1.1.2 云端同步首页 Tab 配置（POST /v6/account/updateConfig）
  static async updateHomeTabConfig(configJson: string) {
    return await invokeNative('update_home_tab_config', { configJson });
  }

  static async getDiscoveryConfig() {
    return await invokeNative('get_discovery_config', {}, { retry: true, kind: 'feed' });
  }

  static async getDiscoveryPageData(options: {
    url: string;
    title?: string;
    subTitle?: string;
    page?: number;
    firstItem?: string;
    lastItem?: string;
    pageContext?: string;
    requestArgs?: Record<string, unknown>;
  }) {
    const args: Record<string, unknown> = {
      url: options.url,
      title: options.title || '',
      subTitle: options.subTitle || '',
      page: options.page || 1,
      firstItem: options.firstItem || '',
      lastItem: options.lastItem || '',
      pageContext: options.pageContext || '',
    };
    if (options.requestArgs && Object.keys(options.requestArgs).length > 0) args.requestArgsJson = JSON.stringify(options.requestArgs);
    return await invokeNative('get_discovery_page_data', args, { retry: true, kind: 'feed' });
  }

  static async getLiveDetail(liveId: string) {
    return await invokeNative('get_live_detail', { liveId }, { retry: true, kind: 'feed' });
  }

  // 1.2 搜索候选词（输入联想）
  // 联想是随输入实时触发的交互请求：调用方可传固定较短超时且不重试，避免慢响应拖住输入。
  static async getSearchSuggestions(query: string, options: NativeRequestOptions = {}) {
    return await invokeNative('get_search_suggestions', { query }, options);
  }

  // 搜索页热门词（与 APK 的 type=hotSearch 接口一致）
  static async getHotSearches(refresh: boolean = true) {
    return await invokeNative('get_hot_searches', { refresh }, { retry: true, kind: 'feed' });
  }

  // 1.3 话题详情（旧版 tagDetail，字段与新版互补）
  static async getTopicDetailV7(tag: string) {
    return await invokeNative('get_topic_detail_v7', { tag });
  }

  // 1.4 产品（数码）详情与所属动态
  static async getProductDetail(productId: string) {
    return await invokeNative('get_product_detail', { productId });
  }

  static async getProductVersions(productId: string) {
    return await invokeNative('get_product_versions', { productId });
  }

  static async getProductFeeds(productId: string, feedType: string = 'feed', page: number = 1, listType: string = '') {
    return await invokeNative('get_product_feeds', { productId, feedType, listType, page });
  }

  // 1.4.1 产品配置与对比
  static async getProductConfig(configId: string) {
    return await invokeNative('get_product_config', { configId });
  }

  static async addConfigCompare(configId: string) {
    return await invokeNative('add_config_compare', { configId });
  }

  static async removeConfigCompare(configId: string) {
    return await invokeNative('remove_config_compare', { configId });
  }

  // 1.4.2 数码品牌/分类/系列浏览
  static async getProductBrandList() {
    return await invokeNative('get_product_brand_list');
  }

  static async getProductCategoryList() {
    return await invokeNative('get_product_category_list');
  }

  static async getProductList(url: string, title: string = '', subTitle: string = '', page: number = 1, options: { firstItem?: string; lastItem?: string } = {}) {
    const args: Record<string, unknown> = { url, title, subTitle, page };
    if (options.firstItem) args.firstItem = options.firstItem;
    if (options.lastItem) args.lastItem = options.lastItem;
    return await invokeNative('get_product_list', args);
  }

  static async getProductBrandProducts(brandId: string, brandType: string = 'recommend', page: number = 1, options: { firstItem?: string; lastItem?: string } = {}) {
    const args: Record<string, unknown> = { brandId, brandType, page };
    if (options.firstItem) args.firstItem = options.firstItem;
    if (options.lastItem) args.lastItem = options.lastItem;
    return await invokeNative('get_product_brand_products', args);
  }

  static async getSecondHandCategories() {
    return await invokeNative('get_second_hand_categories');
  }

  static async getSecondHandConfigs(productId: string) {
    return await invokeNative('get_second_hand_configs', { productId });
  }

  static async getSecondHandRecoveryPrice(configId: string) {
    return await invokeNative('get_second_hand_recovery_price', { configId });
  }

  static async getSecondHandLocation(coordinates?: { latitude: number; longitude: number }) {
    return await invokeNative('get_second_hand_location', coordinates || {});
  }

  static async secondHandAgreement(action: 'check' | 'detail' | 'accept') {
    return await invokeNative('second_hand_agreement', { action }, { retry: action !== 'accept' });
  }

  static async changeSecondHandPrice(feedId: string, price: string, priceType: number, postToken?: string) {
    return await invokeNative('change_second_hand_price', postToken ? { feedId, price, priceType, postToken } : { feedId, price, priceType }, { retry: false });
  }

  static async closeSecondHandListing(feedId: string) {
    return await invokeNative('close_second_hand_listing', { feedId }, { retry: false });
  }

  // 1.4.3 APK 闲置品牌与型号列表，参数和 erShou/productList 保持一致。
  static async getSecondHandBrandList() {
    return await invokeNative('get_secondhand_brand_list');
  }

  static async getSecondHandProductList(brandId: string, listType: string = 'recommend', page: number = 1, options: { firstItem?: string; lastItem?: string } = {}) {
    const args: Record<string, unknown> = { brandId, listType, page };
    if (options.firstItem) args.firstItem = options.firstItem;
    if (options.lastItem) args.lastItem = options.lastItem;
    return await invokeNative('get_secondhand_product_list', args);
  }

  // 1.4.4 产品媒体库
  static async getProductMediaList(productId: string, mediaType: string = 'image', isRecommend: number = 0, page: number = 1) {
    return await invokeNative('get_product_media_list', { productId, mediaType, isRecommend, page });
  }

  // 1.4.5 产品心愿单/已购
  static async changeProductWishStatus(productId: string, status: number) {
    return await invokeNative('change_product_wish_status', { productId, status });
  }

  static async changeProductFollowStatus(productId: string, status: number) {
    return await invokeNative('change_product_follow_status', { productId, status }, { retry: false, kind: 'feed' });
  }

  static async getProductWishList(productId: string, page: number = 1) {
    return await invokeNative('get_product_wish_list', { productId, page });
  }

  static async getProductBuyList(productId: string, page: number = 1) {
    return await invokeNative('get_product_buy_list', { productId, page });
  }

  static async getMyProductList(uid: string, productType: string = 'wish', page: number = 1) {
    return await invokeNative('get_my_product_list', { uid, productType, page });
  }

  // 1.4.5 产品评分趋势与评分列表
  static async getProductRatingChart(productId: string) {
    return await invokeNative('get_product_rating_chart', { productId });
  }

  static async getProductSubtabFeeds(productId: string, subId: string, page: number = 1) {
    return await invokeNative('get_product_subtab_feeds', { productId, subId, page });
  }

  static async createProductRating(productId: string, score: number, message: string, buyStatus: boolean) {
    return await invokeNative('create_product_rating', { productId, score, message, buyStatus });
  }

  static async getProductRatingList(productId: string, star: number = 0, isOwner: number = 0, page: number = 1) {
    return await invokeNative('get_product_rating_list', { productId, star, isOwner, page });
  }

  static async getApkRatingUserList(apkId: string, page: number = 1, firstItem = '', lastItem = '') {
    return await invokeNative('get_apk_rating_user_list', { apkId, page, firstItem, lastItem });
  }

  // 应用星级评分，传 0 撤回。
  static async changeRatingStatus(productId: string, value: number, uid: string, buyStatus?: number, isOwner?: number) {
    const args: any = { productId, value, uid };
    if (buyStatus !== undefined) args.buyStatus = buyStatus;
    if (isOwner !== undefined) args.isOwner = isOwner;
    return await invokeNative('change_rating_status', args, { retry: false });
  }

  // 1.5 看看号（官方号）详情与动态
  static async getDyhDetail(dyhId: string) {
    return await invokeNative('get_dyh_detail', { dyhId });
  }

  static async getDyhList(page: number = 1) {
    return await invokeNative('get_dyh_list', { page });
  }

  static async getDyhFeeds(dyhId: string, feedType: string = 'all', page: number = 1) {
    return await invokeNative('get_dyh_feeds', { dyhId, feedType, page });
  }

  // === 动态号管理 ===
  static async getMyDyhFollowList(page: number = 1) {
    return await invokeNative('get_dyh_follow_list', { page });
  }

  static async getMyDyhSubscribeList(page: number = 1) {
    return await invokeNative('get_dyh_subscribe_list', { page });
  }

  static async getMyDyhEditorList(page: number = 1) {
    return await invokeNative('get_dyh_editor_list', { page });
  }

  static async getFeedShareDyhList(shareType: 1 | 2, page: number = 1) {
    return await invokeNative('get_feed_share_dyh_list', { shareType, page });
  }

  static async shareFeedToDyh(feedId: string, dyhIds: string[], shareType: 1 | 2) {
    return await invokeNative('share_feed_to_dyh', { feedId, dyhIds: dyhIds.join(','), shareType });
  }

  // === 酷友圈活动 ===
  static async getEventList(page: number = 1) {
    return await invokeNative('get_event_list', { page }, { retry: true, kind: 'feed' });
  }

  static async getEventDetail(eventId: string) {
    return await invokeNative('get_event_detail', { eventId });
  }

  // === 万物清单（productAlbum）===
  static async getUserProductAlbums(uid: string, page: number = 1) {
    return await invokeNative('get_user_product_albums', { uid, page });
  }

  static async getGoodsListItems(uid: string, goodsId: string, page: number = 1) {
    return await invokeNative('get_goods_list_items', { uid, goodsId, page });
  }

  static async createProductAlbum(options: {
    title: string;
    description?: string;
    albumType?: number;
    targetType?: string;
    targetId?: string;
    productItems?: any[];
  }) {
    return await invokeNative('create_product_album', {
      title: options.title,
      description: options.description || '',
      albumType: options.albumType ?? 0,
      targetType: options.targetType || '',
      targetId: options.targetId || '',
      productItems: JSON.stringify(options.productItems || []),
    }, { retry: false, kind: 'feed' });
  }

  // === 节点（版块）===
  static async getNodeFeeds(nodeType: string, nodeId: string, page: number = 1) {
    return await invokeNative('get_node_feeds', { nodeType, nodeId, page }, { retry: true, kind: 'feed' });
  }

  // 1.6 应用所属动态（点评/讨论）
  static async getApkFeeds(packageName: string, sortType: string = 'lastupdate_desc', page: number = 1) {
    return await invokeNative('get_apk_feeds', { packageName, sortType, page });
  }

  // 1.7 轻量登录态检查
  static async checkLoginInfo() {
    // 登录校验由外层 auth store 统一兜底：不重试，超时压在 6s 内，避免多层超时叠加。
    return await invokeNative('check_login_info', {}, { retry: false, timeoutMs: 6000 });
  }

  // 2. 24H 热榜
  static async getHotFeeds(page: number = 1) {
    return await invokeNative('get_hot_feeds', { page }, { retry: true, kind: 'feed' });
  }

  static async getRankFeeds(rankType: string, page: number = 1, background = false) {
    return await invokeNative('get_rank_feeds', { rankType, page, background });
  }

  // 3. 全站最新
  static async getLatestFeeds(page: number = 1) {
    return await invokeNative('get_latest_feeds', { page }, { retry: true, kind: 'feed' });
  }

  // 4. 精选热帖
  static async getDigestFeeds(page: number = 1) {
    return await invokeNative('get_digest_feeds', { page }, { retry: true, kind: 'feed' });
  }

  // 5. 酷图热榜
  static async getCoolPictureRank(page: number = 1) {
    return await invokeNative('get_cool_picture_rank', { page }, { retry: true, kind: 'feed' });
  }

  // 6. 酷品二手
  static async getSecondHandFeeds(page: number = 1) {
    return await invokeNative('get_secondhand_feeds', { page }, { retry: true, kind: 'feed' });
  }

  static async getBoardFeeds(boardTag: string, page: number = 1, background = false) {
    return await invokeNative('get_board_feeds', { boardTag, page, background });
  }

  // 游戏中心榜单与列表
  static async getGameList(gameType: string = 'hot', page: number = 1, lastItem?: string) {
    return await invokeNative('get_game_list', { gameType, page, lastItem }, { retry: true, kind: 'feed' });
  }

  // 应用中心榜单与分类列表
  static async getAppList(cat: string = 'recommend', page: number = 1, lastItem?: string) {
    return await invokeNative('get_app_list', { cat, page, lastItem }, { retry: true, kind: 'feed' });
  }

  static async getApkCategories(apkType: '1' | '2') {
    return await invokeNative('get_apk_categories', { apkType }, { retry: true, kind: 'feed' });
  }

  static async getApkCategoryItems(options: { apkType: '1' | '2'; categoryId: string; tag: string; sort: string; page: number; lastItem: string }) {
    return await invokeNative('get_apk_category_items', options, { retry: true, kind: 'feed' });
  }

  // 专项 APK / 软件 / 游戏搜索
  static async searchApks(query: string, page: number = 1) {
    return await invokeNative('search_apks', { query, page }, { retry: true, kind: 'feed' });
  }

  // 游戏专项搜索（type=game，仅返回游戏实体）
  static async searchGames(query: string, page: number = 1) {
    return await invokeNative('search_games', { query, page }, { retry: true, kind: 'feed' });
  }




  // 7. 全站搜索（原生 /v6/search?type=all，返回动态/用户/商品等混合实体，不同于按 searchType 请求的 searchByType）
  // 供「清单选帖/选商品」这类需要跨实体类型检索、再在本地按 entityType 过滤的场景使用；
  // 搜索页的多页签检索请用 searchByType(···, 'all')，两者的入参与返回结构不同，不要互相替换。
  static async searchAll(query: string, page: number = 1) {
    return await invokeNative('search_all', { query, page }, { retry: true, kind: 'feed' });
  }

  // 按 APK 的动态 searchType 搜索，返回原始 Entity/Card 字段；sponsor 实体已在 Rust 端过滤。
  static async searchByType(options: {
    searchType: string;
    query: string;
    page?: number;
    firstItem?: string;
    lastItem?: string;
    pageType?: string;
    pageParam?: string;
    feedType?: string;
    sort?: string;
    isStrict?: number;
    category?: string;
    pageContext?: string;
    secondHandCity?: string;
  }) {
    return await invokeNative('search_by_type', {
      searchType: options.searchType,
      query: options.query,
      page: options.page || 1,
      firstItem: options.firstItem || '',
      lastItem: options.lastItem || '',
      pageType: options.pageType || '',
      pageParam: options.pageParam || '',
      feedType: options.feedType || '',
      sort: options.sort || '',
      isStrict: options.isStrict ?? 0,
      category: options.category || '',
      pageContext: options.pageContext || '',
      ...(options.secondHandCity ? { secondHandCity: options.secondHandCity } : {}),
    }, { retry: true, kind: 'feed' });
  }

  static async searchFeeds(query: string, page: number = 1, sortType: string = 'default') {
    return await invokeNative('search_feeds', { query, page, sortType });
  }

  // 8. 手机楼层评论：对应 APK 的 GET /v6/feed/replyList。
  // listType / fromFeedAuthor 由 APK 的 ReplyListV13 筛选项决定；登录时主请求会附带
  // Cookie，未登录时使用游客设备身份；分页失败交给评论区显示重试。
  static async getFeedReplies(
    feedId: string,
    page: number = 1,
    options: {
      firstItem?: string;
      lastItem?: string;
      listType?: string;
      fromFeedAuthor?: number;
      preferLocal?: boolean;
    } = {},
  ) {
    const args = {
      feedId,
      page,
      firstItem: options.firstItem || '',
      lastItem: options.lastItem || '',
      listType: options.listType ?? 'lastupdate_desc',
      fromFeedAuthor: options.fromFeedAuthor ?? 0,
    };
    return await reuseFeedReplyPage(args, options.preferLocal === true, () => invokeCommentList('get_feed_replies', args));
  }

  // 评论列表不包含完整设备信息，详情接口用于后台补齐评论元数据。
  static async getReplyDetail(replyId: string, { preferLocal = false, retry = true } = {}) {
    return await reuseReplyStatisticsDetail<any>(replyId, preferLocal, () => invokeNative('get_reply_detail', { replyId }, { retry, kind: 'comment' }));
  }

  static async getSubReplies(
    feedId: string,
    replyId: string,
    page: number = 1,
    options: {
      lastItem?: string;
      preferLocal?: boolean;
    } = {},
  ) {
    // APK 的楼中楼详情使用同一个 feed/replyList；父评论 ID 作为 id，
    // 原生命令固定使用 feedType=feed_reply，并按 lastItem 游标翻页。
    // 不走旧的 Python /feed/replies 路径，也不在失败时切换其他接口。
    const args = {
      feedId,
      replyId,
      page,
      lastItem: options.lastItem || '',
    };
    return await reuseFeedReplyPage(args, options.preferLocal === true, () => invokeCommentList('get_sub_replies', args));
  }

  static async getFeedDetail(feedId: string) {
    let primaryResponse: any = null;
    let primaryError: unknown;
    const requestDetail = (postToken?: string, postTokenField?: string) => invokeNative('get_feed_detail', postToken ? { feedId, postToken, postTokenField } : { feedId }, { retry: true, kind: 'feed' });

    try {
      primaryResponse = await requestDetail();
      const primaryMessage = getFeedDetailMessage(primaryResponse?.data);
      if (primaryMessage && !hasFeedMoreSuffix(primaryMessage)) return primaryResponse;
    } catch (error) {
      primaryError = error;
      const captchaParams = extractCaptchaParamsFromError(error);
      if (captchaParams) {
        try {
          // 验证码加载失败或用户取消时仍进入网页兜底；验证成功后只重试一次。
          const postToken = await verifyWithCaptcha(captchaParams.captchaId);
          primaryResponse = await requestDetail(postToken, captchaParams.captchaField);
          const primaryMessage = getFeedDetailMessage(primaryResponse?.data);
          if (primaryMessage && !hasFeedMoreSuffix(primaryMessage)) return primaryResponse;
        } catch (retryError) {
          primaryError = retryError;
        }
      }
    }

    // 动态详情接口偶尔会被验证码拦截，改用网页版 XHR 返回的完整 JSON 兜底。
    try {
      const webResponse: any = await invokeNative('fetch_external_page', {
        url: `https://www.coolapk.com/feed/${encodeURIComponent(feedId)}`,
      }, { retry: true, kind: 'feed' });
      const detail = parseWebFeedDetail(webResponse?.data?.html);
      if (detail && getFeedDetailMessage(detail)) {
        return { code: 200, data: detail };
      }
    } catch (fallbackError) {
      console.warn('网页版动态详情兜底失败：', fallbackError);
    }

    if (primaryResponse) return primaryResponse;
    throw primaryError instanceof Error ? primaryError : new Error(String(primaryError || '动态详情加载失败'));
  }

  /** 后台索引和导出读取公开正文，不携带当前账号 Cookie。 */
  static async getPublicFeedDetail(feedId: string) {
    return await invokeNative('get_public_feed_detail', { feedId }, { retry: true, kind: 'feed' });
  }

  // APK fallback: POST /v6/player/getUrl with form field params=<provider payload>.
  static async resolveVideoUrl(requestParams: string) {
    return await invokeNative('resolve_video_url', { requestParams }, { retry: true, kind: 'feed' });
  }

  // APK Live Photo path: GET /v6/livePhoto/showVideo and read the final video redirect.
  static async resolveLivePhotoVideo(
    imageUrl: string,
    contentId: string | number,
    contentType: 'feed' | 'reply' | 'article' = 'feed',
  ) {
    return await invokeNative('resolve_live_photo_video', {
      imageUrl,
      contentId: String(contentId),
      contentType,
    }, { retry: true, kind: 'feed' });
  }

  static async getLivePhotoVideoHeader(videoUrl: string) {
    return await invoke<string>('get_live_photo_video_header', { videoUrl });
  }

  static async getHotReplies(feedId: string, page: number = 1) {
    return await invokeNative('get_hot_replies', { feedId, page }, { retry: false, kind: 'comment' });
  }

  // 9. 酷友空间
  static async getUserSpace(uid: string) {
    // 用户页首屏不能沿用普通列表的 3 次重试策略，否则 space/profile
    // 失败时会连续等待很久，用户看不到页面级重试状态。
    return await invokeNative('get_user_space', { uid });
  }

  static async getPublicUserSpace(uid: string) {
    return await invokeNative('get_public_user_space', { uid });
  }

  static async getUserProfile(uid: string) {
    return await invokeNative('get_user_profile', { uid });
  }

  static async getUserPlugins(store = false, page = 1, pluginType = 0) {
    return await invokeNative('get_user_plugins', { store, page, pluginType }, { timeoutMs: 25000 });
  }

  static async saveUserPlugins(avatarId: number, feedId: number) {
    return await invokeNative('save_user_plugins', { avatarId, feedId }, { retry: false, timeoutMs: 25000 });
  }

  static async claimUserPlugin(id: number) {
    return await invokeNative('claim_user_plugin', { id }, { retry: false, timeoutMs: 25000 });
  }

  static async getMyProfile(uid: string) {
    return await invokeNative('get_my_profile', { uid });
  }

  static async getPublicUserProfile(uid: string) {
    return await invokeNative('get_public_user_profile', { uid });
  }

  static async getUserRemarkList(uid: string) {
    return await invokeNative('get_user_remark_list', { uid });
  }

  static async updateUserProfile(key: string, value: string) {
    return await invokeNative('update_user_profile', { key, value });
  }

  static async getUserCoverLibrary(accountUid: string) {
    return await invokeNative('get_user_cover_library', { accountUid });
  }

  static async getUsernameChangeStatus(accountUid: string) {
    return await invokeNative('get_username_change_status', { accountUid });
  }

  static async changeUsername(username: string, accountUid: string) {
    return await invokeNative('change_username', { username, accountUid }, { retry: false });
  }

  static async updateUserCover(url: string, accountUid?: string) {
    return await invokeNative('update_user_cover', accountUid ? { url, accountUid } : { url }, { retry: false });
  }

  static async getUserQrImage(uid: string) {
    return await invokeNative('get_user_qr_image', { uid }, { retry: true, kind: 'default' });
  }

  static async getUserFeeds(uid: string, page: number = 1, feedType: string = 'feed') {
    return await invokeNative('get_user_feeds', { uid, page, feedType });
  }

  static async getUserTabData(
    uid: string,
    tab: string,
    page: number = 1,
    firstItem: string = '',
    lastItem: string = '',
    ratingTarget: string = 'all'
  ) {
    return await invokeNative('get_user_tab_data', {
      uid,
      tab,
      page,
      firstItem,
      lastItem,
      ratingTarget,
    });
  }

  static async createTopic(title: string, logo: string, description: string) {
    return await invokeNative('create_topic', { title, logo, description }, { retry: false });
  }

  static async searchRatingTargets(query: string, page = 1, firstItem = '', lastItem = '') {
    return await invokeNative('search_rating_targets', { query, page, firstItem, lastItem }, { retry: true, kind: 'feed' });
  }

  static async getTopicDetail(tag: string) {
    return await invokeNative('get_topic_detail', { tag });
  }

  static async getTopicFeeds(
    tag: string,
    page: number = 1,
    options: { listType?: string; firstItem?: string; lastItem?: string; blockStatus?: number } = {},
  ) {
    return await invokeNative('get_topic_feeds', {
      tag,
      page,
      listType: options.listType || '',
      firstItem: options.firstItem || '',
      lastItem: options.lastItem || '',
      blockStatus: options.blockStatus ?? 1,
    });
  }

  static async getTopicTabData(options: {
    url: string;
    title?: string;
    subTitle?: string;
    page?: number;
    firstItem?: string;
    lastItem?: string;
    pageContext?: string;
  }) {
    return await invokeNative('get_topic_tab_data', {
      url: options.url,
      title: options.title || '',
      subTitle: options.subTitle || '',
      page: options.page || 1,
      firstItem: options.firstItem || '',
      lastItem: options.lastItem || '',
      pageContext: options.pageContext || '',
    }, { retry: true, kind: 'feed' });
  }

  static async getTopicRatingList(options: {
    topicId: string; page?: number; star?: number; ratingType?: '' | '0' | '1';
    detailOnly?: boolean; firstItem?: string; lastItem?: string;
  }) {
    return await invokeNative('get_topic_rating_list', {
      topicId: options.topicId, page: options.page || 1, star: options.star || 0,
      ratingType: options.ratingType || '', detailOnly: options.detailOnly || false,
      firstItem: options.firstItem || '', lastItem: options.lastItem || '',
    }, { retry: true, kind: 'feed' });
  }

  static async getTopicRatingChart(topicId: string) {
    return await invokeNative('get_topic_rating_chart', { topicId }, { retry: true, kind: 'feed' });
  }

  static async getTopicHubData(subUrl: string = '', page: number = 1, firstItem: string = '', lastItem: string = '') {
    return await invokeNative('get_topic_hub_data', { subUrl, page, firstItem, lastItem }, { retry: true, kind: 'feed' });
  }

  static async getAppDetail(packageName: string) {
    return await invokeNative('get_app_detail', { packageName });
  }

  static async setApkFollow(apkId: string, follow: boolean) {
    return await invokeNative('set_apk_follow', { apkId, follow });
  }

  static async getNotificationCount() {
    return await invokeNative('get_notification_count', {}, { retry: true });
  }

  static async getEmojiPictures() {
    return await invokeNative('get_emoji_pictures', {}, { retry: true });
  }

  static async getEmojiPictureGroups() {
    return await invokeNative('get_emoji_picture_groups');
  }

  static async getEmojiPictureGroupItems(group: number) {
    return await invokeNative('get_emoji_picture_group_items', { group });
  }

  static async addEmojiPicture(url: string) {
    return await invokeNative('add_emoji_picture', { url }, { retry: false });
  }

  static async editEmojiPictures(action: 'delete' | 'sort', ids: string[]) {
    return await invokeNative('edit_emoji_pictures', { action, ids }, { retry: false });
  }

  static async clearNotificationCount(notificationType: string = 'all') {
    return await invokeNative('clear_notification_count', { notificationType });
  }

  static async deleteAllNotifications() {
    return await invokeNative('delete_all_notifications', {}, { retry: false });
  }

  static async deleteNotification(id: string, subitem: boolean, accountUid: string) {
    return await invokeNative('delete_notification', { id, subitem, accountUid }, { retry: false });
  }

  static async setNotificationMute(noteType: string, targetType: string, targetId: string, muted: boolean, accountUid: string) {
    return await invokeNative('set_notification_mute', { noteType, targetType, targetId, muted, accountUid }, { retry: false });
  }

  static async reportNotificationClick(taskId: string) {
    return await invokeNative('report_notification_click', { taskId }, { retry: false });
  }

  static async readNotification(id: string, notificationType: string) {
    return await invokeNative('read_notification', { id, notificationType }, { retry: false });
  }

  static async getNotifications(notificationType: string = 'list', page: number = 1, firstItem = '', lastItem = '', noteType = '') {
    return await invokeNative('get_notifications', { notificationType, page, firstItem, lastItem, noteType }, { retry: true });
  }

  static async listMessages(page: number = 1, firstItem: string = '', lastItem: string = '') {
    return await invokeNative('list_messages', { page, firstItem, lastItem });
  }

  static async getRecentChatUsers(page: number = 1) {
    return await invokeNative('get_recent_chat_users', { page });
  }

  static async listChatHistory(ukey: string, page: number = 1, firstItem: string = '', lastItem: string = '') {
    return await invokeNative('list_chat_history', { ukey, page, firstItem, lastItem });
  }

  static async getCloudBlockedKeywords(accountUid: string) {
    return await invokeNative('get_cloud_blocked_keywords', { accountUid });
  }

  static async setCloudBlockedKeyword(word: string, blocked: boolean, accountUid: string) {
    return await invokeNative('set_cloud_blocked_keyword', { word, blocked, accountUid }, { retry: false });
  }

  static async getHomeBlockedNodes() {
    return await invokeNative('get_home_blocked_nodes');
  }

  static async setHomeBlockedNode(fullId: string, title: string, blocked: boolean) {
    return await invokeNative('set_home_blocked_node', { fullId, title, blocked }, { retry: false });
  }

  static async getAccountPrivacy() {
    return await invokeNative('get_account_privacy');
  }

  static async updateAccountPrivacy(key: string, value: string) {
    return await invokeNative('update_account_privacy', { key, value }, { retry: false });
  }

  static async setMessageChatTop(ukey: string, pinned: boolean) {
    return await invokeNative('set_message_chat_top', { ukey, pinned }, { retry: false });
  }

  static async deleteMessageChat(ukey: string) {
    return await invokeNative('delete_message_chat', { ukey });
  }

  static async sendPrivateFeedCard(uid: string, message: string, card: import('../utils/privateFeedCard').PrivateFeedCard, accountUid: string) {
    return await invokeNative('send_private_feed_card', { uid, message, card, accountUid }, { retry: false });
  }

  static async sendPrivateMessage(uid: string, message: string, options?: { retry: boolean }) {
    return await invokeNative('send_private_message', { uid, message }, options);
  }

  static async likeFeed(feedId: string) {
    // A like is a write action. Retrying after an uncertain response can send
    // the same mutation several times and will not resolve a server rejection.
    return await invokeNative('like_feed', { feedId }, { retry: false });
  }

  static async unlikeFeed(feedId: string) {
    return await invokeNative('unlike_feed', { feedId }, { retry: false });
  }

  static async likeReply(replyId: string) {
    return await invokeNative('like_reply', { replyId });
  }

  static async unlikeReply(replyId: string) {
    return await invokeNative('unlike_reply', { replyId });
  }

  static async replyFeed(feedId: string, message: string, rid?: string, pic?: string, postToken?: string) {
    const args: any = { feedId, message };
    if (rid) args.rid = rid;
    if (pic) args.pic = pic;
    if (postToken) args.postToken = postToken;
    const response = await invokeNative('reply_feed', args);
    invalidateFeedStatisticsReplies(feedId);
    return response;
  }

  // 应用评价区评论；不要与动态评论 replyFeed 混用。
  static async getApkComments(appId: string, listType: string = 'dateline_desc', page: number = 1) {
    return await invokeNative('get_apk_comments', { appId, listType, page }, { retry: true, kind: 'comment' });
  }

  static async commentApk(appId: string, message: string) {
    return await invokeNative('comment_apk', { appId, message });
  }

  static async followUser(uid: string) {
    return await invokeNative('follow_user', { uid });
  }

  static async unfollowUser(uid: string) {
    return await invokeNative('unfollow_user', { uid });
  }

  static async specialFollowUser(uid: string, special: boolean) {
    return await invokeNative('special_follow_user', { uid, special });
  }

  static async cancelFollower(uid: string) {
    return await invokeNative('cancel_follower', { uid });
  }

  static async updateUserRemark(uid: string, name: string) {
    return await invokeNative('update_user_remark', { uid, name });
  }

  // 右侧栏：热门话题
  static async getHotTopics() {
    return await invokeNative('get_hot_topics');
  }

  static async getFavoriteList(
    favType: string = 'feed',
    page: number = 1,
    firstItem: string = '',
    lastItem: string = '',
  ) {
    return await invokeNative('get_favorite_list', { favType, page, firstItem, lastItem });
  }

  static async getFeedCollectionStatus(feedId: string) {
    return await invokeNative('get_feed_collection_status', { feedId });
  }

  static async getFeedCollectionOptions(feedId: string) {
    const status = await this.getFeedCollectionStatus(feedId);
    const collectionData = status?.data;
    return Array.isArray(collectionData)
      ? collectionData
      : [collectionData?.entities, collectionData?.list, collectionData?.rows, collectionData?.data]
        .find(Array.isArray) || [];
  }

  static async updateCollectionItem(
    targetId: string,
    collectionIds: string,
    cancelIds: string,
    feedType: string = 'feed',
    trace: string = '',
    accountUid?: string,
  ) {
    return await invokeNative('update_collection_item', {
      targetId,
      collectionIds,
      cancelIds,
      feedType,
      trace,
      accountUid,
    }, accountUid ? { retry: false } : undefined);
  }

  // 收藏单管理：字段和酷安 APK 的 collection/create、collection/update 保持一致。
  static async createCollection(options: { title: string; description?: string; cover?: string; isOpen?: number; sourceId?: string }) {
    return await invokeNative('create_collection', {
      title: options.title,
      description: options.description || '',
      cover: options.cover || '',
      isOpen: options.isOpen ?? 1,
      sourceId: options.sourceId || '',
    }, { retry: false, kind: 'feed' });
  }

  static async updateCollection(id: string, title: string, description: string = '', cover: string = '', isOpen: number = 1) {
    return await invokeNative('update_collection', { id, title, description, cover, isOpen }, { retry: false, kind: 'feed' });
  }

  static async deleteCollection(id: string) {
    return await invokeNative('delete_collection', { id }, { retry: false, kind: 'feed' });
  }

  static async removeCollectionItem(itemId: string) {
    return await invokeNative('remove_collection_item', { itemId }, { retry: false, kind: 'feed' });
  }

  static async setCollectionItemTop(itemId: string, top: boolean, accountUid: string) {
    return await invokeNative('set_collection_item_top', { itemId, top, accountUid }, { retry: false, kind: 'feed' });
  }

  static async clearCollectionInvalidItems(collectionId: string) {
    return await invokeNative('clear_collection_invalid_items', { collectionId }, { retry: false, kind: 'feed' });
  }

  static async updateFeedCloudCollections(
    feedId: string,
    collectionIds: string,
    cancelIds: string,
    feedType: string = 'feed',
    trace: string = '',
  ) {
    return await this.updateCollectionItem(feedId, collectionIds, cancelIds, feedType, trace);
  }

  /**
   * 使用酷安官方收藏单接口切换动态收藏状态。
   * 不落本地；只有 addItem 明确返回成功后，调用方才应更新界面状态。
   */
  static async setFeedCloudFavorite(
    feedId: string,
    favorited: boolean,
    feedType: string = 'feed',
    trace: string = '',
  ) {
    const collections = await this.getFeedCollectionOptions(feedId);
    const asId = (item: any) => item?.id ?? item?.collectionId ?? item?.entityId;
    const isOne = (value: any) => value === true || value === 1 || value === '1' || value === 'true';
    const hasId = (item: any) => {
      const id = asId(item);
      return id !== undefined && id !== null && String(id).length > 0;
    };
    const defaultCollection = collections.find((item: any) =>
      isOne(
        item?.defaultCollected ??
        item?.default_collected ??
        item?.isDefault ??
        item?.is_default ??
        item?.isDefaultCollection
      )
    ) || collections.find((item: any) => {
      const title = String(item?.title ?? item?.name ?? '');
      return hasId(item) && (title.includes('默认') || title.toLowerCase().includes('default'));
    }) || collections.find(hasId);
    const collectedIds = collections
      .filter((item: any) => isOne(item?.isBeCollected ?? item?.is_be_collected))
      .map(asId)
      .filter((id: any): id is string | number => id !== undefined && id !== null && String(id).length > 0)
      .map((id: string | number) => String(id));

    if (favorited) {
      const collectionId = asId(defaultCollection);
      if (collectionId === undefined || collectionId === null || String(collectionId).length === 0) {
        throw new Error('未找到酷安默认收藏单，收藏失败');
      }
      return await this.updateFeedCloudCollections(
        feedId,
        String(collectionId),
        '',
        feedType || 'feed',
        trace,
      );
    }

    const cancelIds = collectedIds.length > 0
      ? collectedIds.join(',')
      : (() => {
          const collectionId = asId(defaultCollection);
          return collectionId === undefined || collectionId === null ? '' : String(collectionId);
        })();
    if (!cancelIds) {
      throw new Error('未找到动态所在的收藏单，取消收藏失败');
    }
    return await this.updateFeedCloudCollections(feedId, '', cancelIds, feedType || 'feed', trace);
  }

  static async getCollectionList(uid: string, page: number = 1, firstItem: string = '', lastItem: string = '') {
    return await invokeNative('get_collection_list', { uid, page, firstItem, lastItem });
  }

  static async getCollectionItemList(collectionId: string, page: number = 1, firstItem: string = '', lastItem: string = '') {
    return await invokeNative('get_collection_item_list', { collectionId, page, firstItem, lastItem });
  }

  static async getCollectionDetail(collectionId: string) {
    return await invokeNative('get_collection_detail', { collectionId });
  }

  static async followCollection(collectionId: string) {
    return await invokeNative('follow_collection', { collectionId });
  }

  static async unfollowCollection(collectionId: string) {
    return await invokeNative('unfollow_collection', { collectionId });
  }

  static async likeCollection(collectionId: string) {
    return await invokeNative('like_collection', { collectionId });
  }

  static async unlikeCollection(collectionId: string) {
    return await invokeNative('unlike_collection', { collectionId });
  }

  static async followDyh(dyhId: string) {
    return await invokeNative('follow_dyh', { dyhId });
  }

  static async unfollowDyh(dyhId: string) {
    return await invokeNative('unfollow_dyh', { dyhId });
  }

  static async followLive(liveId: string) {
    return await invokeNative('follow_live', { liveId }, { retry: false, kind: 'feed' });
  }

  static async unfollowLive(liveId: string) {
    return await invokeNative('unfollow_live', { liveId }, { retry: false, kind: 'feed' });
  }

  static async getFeedForwardList(feedId: string, feedType: string = 'feed', page: number = 1) {
    return await invokeNative('get_feed_forward_list', { feedId, feedType, page });
  }

  static async getFeedLikeList(feedId: string, page: number = 1) {
    return await invokeNative('get_feed_like_list', { feedId, page });
  }

  static async getFeedRelatedRecommendations(feedId: string) {
    return await invokeNative('get_feed_related_recommendations', { feedId });
  }

  static async getFeedChangeHistory(feedId: string) {
    return await invokeNative('get_feed_change_history', { feedId });
  }

  static async getFeedHistoryVersion(historyId: string) {
    return await invokeNative('get_feed_history_version', { historyId });
  }

  static async searchTags(query: string, page: number = 1) {
    return await invokeNative('search_tags', { query, page });
  }

  static async followTag(tag: string) {
    return await invokeNative('follow_tag', { tag });
  }

  static async unfollowTag(tag: string) {
    return await invokeNative('unfollow_tag', { tag });
  }

  static async getDeviceFeedList(tag: string, page: number = 1, options: { firstItem?: string; lastItem?: string } = {}) {
    return await invokeNative('get_device_feed_list', {
      tag,
      page,
      firstItem: options.firstItem || '',
      lastItem: options.lastItem || '',
    });
  }

  static async getRelatedQuestions(title: string) {
    return await invokeNative('get_related_questions', { title }, { retry: true, kind: 'feed' });
  }

  static async getQuestionAnswers(
    feedId: string,
    sort: string = 'reply',
    page: number = 1,
    options: { firstItem?: string; lastItem?: string } = {},
  ) {
    const args: Record<string, unknown> = { feedId, sort, page };
    if (options.firstItem) args.firstItem = options.firstItem;
    if (options.lastItem) args.lastItem = options.lastItem;
    return await invokeNative('get_question_answers', args, { retry: true, kind: 'feed' });
  }

  static async followQuestion(questionId: string) {
    return await invokeNative('follow_question', { questionId }, { retry: false, kind: 'feed' });
  }

  static async unfollowQuestion(questionId: string) {
    return await invokeNative('unfollow_question', { questionId }, { retry: false, kind: 'feed' });
  }

  static async inviteQuestionAnswer(questionId: string, uid: string) {
    return await invokeNative('invite_question_answer', { questionId, uid }, { retry: false, kind: 'feed' });
  }

  static async createAnswer(questionId: string, message: string, pic?: string, postToken?: string) {
    const args: Record<string, string> = { questionId, message };
    if (pic) args.pic = pic;
    if (postToken) args.postToken = postToken;
    return await invokeNative('create_answer', args, { retry: false, kind: 'feed' });
  }

  static async getVoteComments(feedId: string, page: number = 1, optionId?: string, firstItem?: string, lastItem?: string) {
    return await invokeNative('get_vote_comments', { feedId, page, optionId, firstItem, lastItem });
  }

  static async getVoteOptionUsers(voteId: string, optionId: string, page: number, firstItem?: string, lastItem?: string) {
    return await invokeNative('get_vote_option_users', { voteId, optionId, page, firstItem, lastItem });
  }

  static async createUserVote(
    feedId: string,
    optionIds: string[],
    anonymousStatus: boolean = false,
  ) {
    return await invokeNative(
      'create_user_vote',
      { feedId, optionIds, anonymousStatus },
      { kind: 'feed', retry: false },
    );
  }

  static async getHitHistory(page: number = 1, type: string = '', firstItem?: string, lastItem?: string) {
    const args: Record<string, unknown> = { page, historyType: type };
    if (firstItem) args.firstItem = firstItem;
    if (lastItem) args.lastItem = lastItem;
    return await invokeNative('get_hit_history', args);
  }

  static async deleteViewHistory(historyId: string) {
    return await invokeNative('delete_view_history', { historyId });
  }

  static async clearViewHistory() {
    return await invokeNative('clear_view_history');
  }

  static async getRecentHistory(page: number = 1, firstItem?: string, lastItem?: string, accountUid?: string) {
    const args: Record<string, unknown> = { page };
    if (firstItem) args.firstItem = firstItem;
    if (lastItem) args.lastItem = lastItem;
    if (accountUid) args.accountUid = accountUid;
    return await invokeNative('get_recent_history', args);
  }

  static async manageRecentHistory(accountUid: string, operation: { action: 'pin'; targetId: string; targetType: string } | { action: 'unpin' | 'delete'; historyId: string } | { action: 'clear' }) {
    return await invokeNative('manage_recent_history', { accountUid, ...operation }, { retry: false });
  }

  static async getSpamFeedList(page: number = 1) {
    return await invokeNative('get_spam_feed_list', { page });
  }

  static async getHiddenReplies(feedId: string, page: number = 1) {
    return await invokeNative('get_hidden_replies', { feedId, page });
  }

  static async getFollowedTopics(page: number = 1) {
    return await invokeNative('get_followed_topics', { page });
  }

  // “我的关注”其余三个列表沿用 APK 的服务端页面路由，避免在桌面端猜测返回实体结构。
  static async getFollowedCollections(page: number = 1) {
    return await this.getDiscoveryPageData({ url: '#/collection/followList?&title=我关注的收藏单', title: '我关注的收藏单', page });
  }

  static async getFollowedQuestions(page: number = 1) {
    return await this.getDiscoveryPageData({ url: '#/feed/questionFollowList?&title=我关注的问题', title: '我关注的问题', page });
  }

  static async getFollowedProducts(page: number = 1) {
    return await this.getDiscoveryPageData({ url: '#/product/followProductList?&title=我关注的数码吧', title: '我关注的数码吧', page });
  }

  static async searchUsers(query: string, page: number = 1) {
    return await invokeNative('search_users', { query, page });
  }

  static async getSearchSuggestionsApp(query: string, options: NativeRequestOptions = {}) {
    return await invokeNative('get_search_suggestions_app', { query }, options);
  }

  static async searchFeedTopics(query: string, page: number = 1) {
    return await invokeNative('search_feed_topics', { query, page });
  }

  // 与官方发帖选择器一致，空关键词获取最近参与及热门话题。
  static async searchPublishTopics(query: string, page = 1, recentIds = '') {
    return await invokeNative('search_publish_topics', { query, page, recentIds });
  }

  static async getProductDetailByName(name: string) {
    return await invokeNative('get_product_detail_by_name', { name });
  }

  static async getLoadConfig(refresh = false) {
    return await invokeNative('get_load_config', { refresh });
  }

  static async getMyCardManager() {
    return await invokeNative('get_my_card_manager');
  }

  static async updateMyCardConfig(configJson: string) {
    return await invokeNative('update_my_card_config', { configJson }, { retry: false });
  }

  static async getHomeTabConfig(reset = false) {
    return await invokeNative('get_home_tab_config', { reset });
  }

  static async sendPrivateImage(uid: string, messagePic: string) {
    return await invokeNative('send_private_image', { uid, messagePic });
  }

  static async readMessage(ukey: string) {
    return await invokeNative('read_message', { ukey });
  }

  static async deleteMessageChats(ukeys: string[], accountUid: string) {
    return await invokeNative('delete_message_chats', { ukeys, accountUid }, { retry: false });
  }

  static async deleteChatMessage(ukey: string, id: string, accountUid: string) {
    return await invokeNative('delete_chat_message', { ukey, id, accountUid }, { retry: false });
  }

  static async readAllMessageChats(accountUid: string) {
    return await invokeNative('read_all_message_chats', { accountUid }, { retry: false });
  }

  static async favoriteFeed(feedId: string) {
    return await this.setFeedCloudFavorite(feedId, true);
  }

  static async unfavoriteFeed(feedId: string) {
    return await this.setFeedCloudFavorite(feedId, false);
  }

  static async favoriteApk(packageName: string) {
    return await invokeNative('favorite_apk', { packageName });
  }

  /** 应用收藏按数字 ID 查询实际收藏单归属，不依赖旧版 follow 字段。 */
  static async getApkCollectionStatus(apkId: string) {
    return await invokeNative('get_apk_collection_status', { apkId });
  }

  static async unfavoriteApk(packageName: string) {
    return await invokeNative('unfavorite_apk', { packageName });
  }

  static async setUserFeedTop(uid: string, feedId: string, top: boolean) {
    return await invokeNative('set_user_feed_top', { uid, feedId, top });
  }

  static async deleteFeed(feedId: string) {
    const result = await invokeNative('delete_feed', { feedId });
    // 动态已删除，旧的全文缓存不可再复用。
    invalidateFeedFullText(feedId);
    return result;
  }

  static async setFeedVisibility(feedId: string, privateOnly: boolean) {
    const response = await invokeNative('set_feed_visibility', { feedId, private: privateOnly });
    invalidateFeedFullText(feedId);
    return response;
  }

  static async setFeedReplyControl(feedId: string, value: number) {
    return await invokeNative('set_feed_reply_control', { feedId, value });
  }

  static async setFeedReplyTop(feedId: string, replyId: string, top: boolean) {
    const response = await invokeNative('set_feed_reply_top', { feedId, replyId, top });
    invalidateFeedStatisticsReplies(feedId);
    return response;
  }

  static async setFeedReplyHidden(feedId: string, replyId: string, hidden: boolean) {
    const response = await invokeNative('set_feed_reply_hidden', { replyId, hidden });
    invalidateFeedStatisticsReplies(feedId);
    return response;
  }

  static async deleteReply(replyId: string) {
    const response = await invokeNative('delete_reply', { replyId });
    invalidateFeedStatisticsReplies();
    return response;
  }

  static async createForward(feedId: string, message: string, pic?: string) {
    const args: any = { feedId, message };
    if (pic) args.pic = pic;
    return await invokeNative('create_forward', args);
  }

  // 普通视频独立走官方腾讯 UGC 流程。
  // 上传类命令统一由 invokeNative 的 UPLOAD_COMMANDS 注入 { retry: false, timeoutMs: 0 }。
  static async uploadPublishVideo(videoBytes: Uint8Array, fileName: string, coverBytes: Uint8Array, duration: number) {
    return await invokeNative('upload_publish_video', { videoBytes, fileName, coverBytes, duration },
      isWebBuild ? { retry: false, timeoutMs: 0 } : {});
  }

  static async uploadImage(imageBytes: Uint8Array, fileName: string, contentType: string, dir: string = 'feed', toUid?: string, liveVideoBytes?: Uint8Array, hdr = 0) {
    return await invokeNative('upload_image', { imageBytes, fileName, contentType, dir, toUid, liveVideoBytes, hdr });
  }

  static async changeAvatar(imageBytes: Uint8Array, fileName: string, contentType: string) {
    return await invokeNative('change_avatar', { imageBytes, fileName, contentType });
  }

  static async getBlackList(page: number = 1) {
    return await invokeNative('get_black_list', { page });
  }

  static async getBlockedUsers(accountUid: string): Promise<{ code: number; data: { uid: string; username?: string | null; userAvatar?: string | null }[] }> {
    return await invokeNative('get_blocked_users', { accountUid });
  }

  static async getLimitList(page: number = 1) {
    return await invokeNative('get_limit_list', { page });
  }

  static async addToBlackList(uid: string) {
    return await invokeNative('add_to_black_list', { uid });
  }

  static async removeFromBlackList(uid: string) {
    return await invokeNative('remove_from_black_list', { uid });
  }

  static async setUserBlocked(uid: string, blocked: boolean, accountUid: string) {
    return await invokeNative('set_user_blocked', { uid, blocked, accountUid });
  }

  static async getApkUrl(packageName: string) {
    return await invokeNative('get_apk_url', { packageName });
  }

  static async getApkQr(packageName: string) {
    return await invokeNative('get_apk_qr', { packageName });
  }

  static async startApkDownload(options: {
    taskId: string;
    packageName: string;
    apkName?: string;
    apkId?: string | number;
    versionCode?: string | number;
    fileName: string;
    dir?: string;
    targetPath?: string;
    extraAnalysisData?: string;
  }) {
    return await invoke<{
      status: string;
      downloaded?: number;
      total?: number;
      path?: string;
      partialPath?: string;
      publicPath?: string;
    }>('start_apk_download', {
      taskId: options.taskId,
      packageName: options.packageName,
      apkName: options.apkName || options.packageName,
      apkId: String(options.apkId ?? ''),
      versionCode: String(options.versionCode ?? ''),
      fileName: options.fileName,
      dir: options.dir || '',
      targetPath: options.targetPath || '',
      extraAnalysisData: options.extraAnalysisData || '',
    });
  }

  static async pauseApkDownload(taskId: string) {
    return await invoke<void>('pause_apk_download', { taskId });
  }

  static async cancelApkDownload(taskId: string) {
    return await invoke<void>('cancel_apk_download', { taskId });
  }

  static async deleteApkDownloadFile(targetPath?: string, partialPath?: string, dir?: string, publicPath?: string) {
    return await invoke<void>('delete_apk_download_file', {
      targetPath: targetPath || '',
      partialPath: partialPath || '',
      dir: dir || '',
      publicPath: publicPath || '',
    });
  }

  /// 探测断点(.part)文件是否还在。Rust 侧返回三态：exists / missing / unknown。
  /// unknown 表示路径不合法、越界或目录无法解析，调用方应保持现有保守提示而不是清进度。
  static async apkDownloadPartialExists(
    partialPath?: string,
    dir?: string,
    fileName?: string,
  ): Promise<'exists' | 'missing' | 'unknown'> {
    return await invoke<'exists' | 'missing' | 'unknown'>('apk_download_partial_exists', {
      dir: dir || '',
      partialPath: partialPath || '',
      fileName: fileName || '',
    });
  }

  static async openApkDownloadDirectory(dir?: string) {
    return await invoke<void>('open_apk_download_directory', { dir: dir || '' });
  }

  static async getDownloadDirectory(dir?: string) {
    return await invoke<string>('get_download_directory', { dir: dir || '' });
  }

  // 10. 离线/在线发布动态
  static async checkArticleToFeed(message: string, targetIsApk: boolean, accountUid: string) {
    return await invokeNative('check_article_to_feed', { message, targetIsApk, accountUid }, { retry: false });
  }

  static async createFeed(message: string, pic?: string, postToken?: string, options?: PublishOptions) {
    const args: any = { message, options };
    if (pic) args.pic = pic;
    if (postToken) args.postToken = postToken;
    return await invokeNative('create_feed', args, { retry: false });
  }

  static async getEditableFeed(feedId: string) {
    return await invokeNative('get_editable_feed', { feedId }, { retry: false, kind: 'feed' });
  }

  static async updateFeed(feedId: string, message: string, pic: string, postToken?: string, options?: PublishOptions) {
    const result = await invokeNative('update_feed', { feedId, message, pic, postToken, options });
    // 正文已编辑，展开缓存必须失效，否则详情页会继续显示旧全文。
    invalidateFeedFullText(feedId);
    return result;
  }

  static async importWebAccount(cookieStr: string) {
    return await invokeNative('import_web_account', { cookieStr }, { retry: false });
  }

  static async saveCookie(cookieStr: string) {
    return await invoke<string>('save_cookie_securely', { cookieStr });
  }

  static async checkLoginStatus() {
    // 与 checkLoginInfo 保持一致：不重试 + 6s 上限。
    return await invokeNative('check_login_status', {}, { retry: false, timeoutMs: 6000 });
  }

  static async getDeviceInfo() {
    return await invokeNative('get_device_info');
  }

  static async listAccounts() {
    return await invokeNative('list_accounts');
  }

  static async loginAs(uid: string) {
    return await invokeNative('login_as', { uid });
  }

  static async saveAccount(uid: string, username: string, userAvatar: string, cookie: string) {
    return await invokeNative('save_account', { uid, username, userAvatar, cookie });
  }

  static async persistCurrentAccount(uid: string, username: string, userAvatar: string) {
    return await invokeNative('persist_current_account', { uid, username, userAvatar });
  }

  static async removeAccount(uid: string) {
    return await invokeNative('remove_account', { uid });
  }

  static async loginByAccount(account: string, password: string) {
    return await invokeNative('login_by_account', { account, password });
  }

  static async sendSmsVcode(mobile: string) {
    return await invokeNative('send_sms_vcode', { mobile });
  }

  static async loginByMobile(mobile: string, vcode: string) {
    return await invokeNative('login_by_mobile', { mobile, vcode });
  }

  static async clearCookie() {
    return await invoke<string>('clear_user_cookie');
  }

  static async getUserCookie() {
    return isWebBuild ? null : await invoke<string | null>('get_user_cookie');
  }

  static async getImageDataUrl(
    url: string,
    options?: { cacheDir?: string; cacheTtlDays?: number; imageFallbackIp?: string }
  ) {
    return await invoke<string>('get_image_data_url', {
      url,
      cacheDir: options?.cacheDir || '',
      cacheTtlDays: options?.cacheTtlDays ?? 7,
      ...(!isWebBuild && options?.imageFallbackIp ? { imageFallbackIp: options.imageFallbackIp } : {}),
    });
  }

  static async saveImage(url: string, dir?: string, loadedDataUrl?: string) {
    // 所有下载入口统一取原图，静态动图封面不能作为下载内容。
    const originalUrl = getOriginalImageUrl(url);
    return await this.saveFile(originalUrl, dir, loadedDataUrl);
  }

  static async saveFile(url: string, dir?: string, loadedDataUrl?: string) {
    let cachedDataUrl = loadedDataUrl || getMemoryCachedResourceSync(url) || undefined;
    if (isWebBuild) {
      const target = new URL(url, window.location.href);
      if (!['http:', 'https:', 'blob:', 'data:'].includes(target.protocol)) throw new Error('不支持的下载地址');
      const fileName = target.protocol === 'http:' || target.protocol === 'https:'
        ? target.pathname.split('/').pop() || 'download'
        : 'download';
      if (!cachedDataUrl && /^https?:$/.test(target.protocol)) {
        cachedDataUrl = await this.getImageDataUrl(target.href).catch(() => undefined);
      }
      return downloadInBrowser(cachedDataUrl || target.href, fileName);
    }
    const cachedBlobUrl = url.startsWith('blob:') ? url : cachedDataUrl?.startsWith('blob:') ? cachedDataUrl : undefined;
    if (cachedBlobUrl) {
      // 保存时才将缓存 Blob 转回 IPC 所需数据，继续复用已显示的原图而不重新下载。
      const release = retainResourceUrl(cachedBlobUrl);
      try {
        const blob = await (await fetch(cachedBlobUrl)).blob();
        cachedDataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(blob);
        });
      } finally { release(); }
    }
    const args: Record<string, unknown> = { url, dir: dir || '' };
    if (cachedDataUrl?.startsWith('data:')) args.cachedDataUrl = cachedDataUrl;
    try {
      const settings = useSettingsStore().settings;
      args.cacheDir = settings.cachePath || '';
      args.cacheTtlDays = settings.cacheTtlDays;
    } catch {
      // 无 Store 的调用环境仍可使用原生默认缓存目录。
    }
    return await invoke<string>('save_file', args);
  }

  static async installApkDownload(path: string) {
    return await invoke<string>('install_apk_download', { path });
  }

  static async saveImageDataUrl(dataUrl: string, fileName: string, dir?: string) {
    if (isWebBuild) return downloadInBrowser(dataUrl, fileName);
    return await invoke<string>('save_image_data_url', { dataUrl, fileName, dir: dir || '' });
  }

  static async openImageInSystemViewer(url: string, cacheDir?: string) {
    if (isWebBuild) {
      await this.openUrl(url, 'system');
      return url;
    }
    return await invoke<string>('open_image_in_system_viewer', { url, cacheDir: cacheDir || '' });
  }

  static async setHdrImageViewer(requestId: number, enabled: boolean) {
    await invoke<void>('set_hdr_image_viewer', { requestId, enabled });
  }

  static async openUrl(url: string, mode: 'internal' | 'system' = 'internal'): Promise<boolean> {
    // 浏览器备用入口与原生打开入口统一限定合法协议。
    const scheme = url.trim().match(/^([a-z][a-z0-9+.-]*):/i)?.[1]?.toLowerCase();
    if (scheme && !['http', 'https', 'mailto', 'tel', 'coolmarket'].includes(scheme)) return false;
    url = url.trim();
    if (url.startsWith('//')) url = `https:${url}`;
    // 站外域名直接调起系统浏览器，不入路由、不抓取外部网页，也不受打开方式设置影响。
    if (mode === 'internal' && isCoolapkWebUrl(url)) {
      const username = getCoolapkUserLinkName(url);
      if (username) {
        try {
          const result = await this.searchUsers(username);
          const users = Array.isArray(result?.data) ? result.data : [];
          const user = users.find((item: any) => item.username === username && normalizeUserUid(item.uid));
          if (!user) {
            showToast(`未找到用户「${username}」，请在用户搜索中确认。`, 'warning');
            return false;
          }
          return didNavigate(await router.push(`/user/${normalizeUserUid(user.uid)}`));
        } catch {
          showToast('用户主页打开失败，请稍后重试。', 'error');
          return false;
        }
      }
      // 酷安站内深链优先交给桌面原生页面处理，避免把 feed、话题、用户、应用、产品
      // 等酷安内容降级成抓取后的纯文本网页。
      const nativeRoute = normalizeCoolapkRoute(url);
      if (nativeRoute && router.resolve(nativeRoute).matched.length > 0) {
        return didNavigate(await router.push(nativeRoute));
      }

      // 未适配的酷安网页仍可在应用内查看。
      if (!isWebBuild && /^https?:\/\//i.test(url)) {
        return didNavigate(await router.push({ path: '/external', query: { url } }));
      }
    }
    if (isWebBuild) {
      const target = new URL(url, window.location.href);
      if (!['http:', 'https:', 'mailto:', 'tel:', 'coolmarket:'].includes(target.protocol)) return false;
      window.open(target.href, '_blank', 'noopener,noreferrer');
      return true;
    }
    // 非 http(s)（如 mailto:）与 system 模式交给系统默认程序
    try {
      await invoke('open_url', { url, mode: 'system' });
      return true;
    } catch (error) {
      // 原生应用中 window.open 仍是 WebView，无法作为系统浏览器的备用入口。
      if (!('__TAURI_INTERNALS__' in window)) {
        const target = new URL(url, 'https://www.coolapk.com');
        if (!['http:', 'https:', 'mailto:', 'tel:', 'coolmarket:'].includes(target.protocol)) return false;
        window.open(target.href, '_blank', 'noopener,noreferrer');
        return true;
      }
      logDiagnostic('warn', 'external-link', 'open_failed', summarizeDiagnosticError(error));
      const webLink = /^https?:\/\//i.test(url);
      showToast(webLink
        ? '无法打开系统浏览器，请检查默认浏览器设置，或复制链接手动打开'
        : '无法打开链接，请检查是否安装了支持此链接的应用', 'error', 8000, {
        label: '复制链接',
        onClick: () => {
          void (async () => {
            try {
              await navigator.clipboard.writeText(url);
              showToast('链接已复制');
            } catch {
              showToast('复制失败，请使用链接菜单手动复制', 'error');
            }
          })();
        },
      });
      return false;
    }
  }

  static async fetchExternalPage(url: string) {
    return await invokeNative('fetch_external_page', { url });
  }

  /** 装备编辑和分享依赖完整网页脚本，使用应用内 WebView 而非阅读模式。 */
  static async openEquipmentWebview(raw: string): Promise<void> {
    const url = new URL(raw);
    if (url.origin !== 'https://m.coolapk.com' || url.username || url.password
      || url.pathname !== '/mp/do' || url.searchParams.get('c') !== 'product'
      || !['editProductOwner', 'productOwnerShare'].includes(url.searchParams.get('m') || '')) {
      throw new Error('无效的装备页面链接');
    }
    if (isWebBuild) {
      await this.openUrl(url.href, 'system');
      return;
    }
    await invoke('open_url', { url: url.href, mode: 'internal' });
  }

  static async selectEquipmentProduct(windowLabel: string, productId: string): Promise<void> {
    await invoke('select_equipment_product', { windowLabel, productId });
  }

  static async submitFeedReport(id: string, reportType: string, reason: string, customReason: string, requestHash: string, pictures: string[]) {
    return await invokeNative('submit_feed_report', { id, reportType, reason, customReason, requestHash, pictures }, { retry: false, timeoutMs: 0 });
  }

  static async downloadUpdate(
    url: string,
    options?: {
      speedLimitKbps?: number;
      route?: UpdateDownloadRoute;
      proxy?: UpdateDownloadProxy;
      customProxy?: string;
    }
  ) {
    return await invoke<string>('download_update', {
      url,
      speedLimitKbps: options?.speedLimitKbps ?? 0,
      route: options?.route,
      proxy: options?.proxy,
      customProxy: options?.customProxy,
    });
  }

  static async exportJsonFile(fileName: string, content: string, dir?: string) {
    if (isWebBuild) {
      const url = URL.createObjectURL(new Blob([content], { type: 'application/octet-stream' }));
      const result = downloadInBrowser(url, fileName);
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      return result;
    }
    return await invoke<string>('export_json_file', { fileName, content, dir: dir || '' });
  }

  static async createExportDirectory(directoryName: string, dir?: string) {
    return await invoke<string>('create_export_directory', { directoryName, dir: dir || '' });
  }

  static async getCacheInfo(cacheDir: string = '') {
    return await invoke<{
      bytes: number;
      imageBytes: number;
      webviewBytes: number;
      updateBytes: number;
      path: string;
    }>('get_cache_info', { cacheDir });
  }

  static async clearAppCache(cacheDir: string = '') {
    return await invoke<{ bytes: number }>('clear_app_cache', { cacheDir });
  }

  static async cleanExpiredCache(cacheDir: string = '', cacheTtlDays: number = 7) {
    return await invoke<{ bytes: number }>('clean_expired_cache', { cacheDir, cacheTtlDays });
  }

  static async openCacheDirectory(cacheDir: string = '') {
    return await invoke<string>('open_cache_directory', { cacheDir });
  }

  static async installUpdate(installerPath: string, portable = false) {
    return await invoke<'started' | 'permission_required'>('install_update', { installerPath, portable });
  }

  static async getUpdateDistribution() {
    return await invoke<UpdatePackageType>('get_update_distribution');
  }

  static async takeUpdateInstallError() {
    return await invoke<string | null>('take_update_install_error');
  }

  static async isUpdatePackageAvailable(installerPath: string) {
    return await invoke<boolean>('is_update_package_available', { installerPath });
  }

  static async cleanupUpdatePackages(keepPath?: string) {
    await invoke('cleanup_update_packages', { keepPath: keepPath || null });
  }

  static async quitApp() {
    await invoke('quit_app');
  }

  static async openLoginWebview() {
    try {
      return await invoke('open_login_webview');
    } catch (error) {
      console.error('[login-debug] open_login_webview failed', error);
      throw error;
    }
  }

  static async closeLoginWebview() {
    try {
      await invoke('close_login_window');
      return true;
    } catch (error) {
      console.warn('[login-debug] close_login_window failed', error);
      return false;
    }
  }

  static async syncLoginWebview() {
    return await invoke<boolean>('sync_login_webview');
  }

  static async saveCookieSecurely(cookieStr: string) {
    await invoke('save_cookie_securely', { cookieStr });
  }

  static async getFollowingFeeds(page: number = 1) {
    return await invokeNative('get_following_feeds', { page });
  }

  static async getFollowUserList(uid: string, page: number = 1, category: 'follow' | 'special' | 'friend' = 'follow') {
    return await invokeNative('get_follow_user_list', { uid, page, category });
  }

  static async getFansList(uid: string, page: number = 1) {
    return await invokeNative('get_fans_user_list', { uid, page });
  }

  static async getUserFollowNodes(uid: string) {
    return await invokeNative('get_user_follow_nodes', { uid });
  }

  static async getUserForumFollowList(uid: string, page: number = 1, firstItem = '', lastItem = '') {
    return await invokeNative('get_user_forum_follow_list', { uid, page, firstItem, lastItem });
  }

  static async getUserLikeList(uid: string, page: number = 1) {
    return await invokeNative('get_user_like_list', { uid, page });
  }

  static async getMyComments(uid: string, page: number = 1) {
    return await this.getUserFeeds(uid, page, 'reply');
  }

  static async getMyApkComments(accountUid: string, page = 1, firstItem = '', lastItem = '') {
    return await invokeNative('get_my_apk_comments', { accountUid, page, firstItem, lastItem });
  }

  static async getReceivedReplies(accountUid: string, page: number, firstItem = '', lastItem = '') {
    return await invokeNative('get_received_replies', { accountUid, page, firstItem, lastItem });
  }

  // === 专辑/应用集 ===
  static async getAlbumList(listType: string = 'hot', page: number = 1) {
    return await invokeNative('get_album_list', { listType, page })
  }

  static async searchAlbums(query: string, page: number = 1) {
    return await invokeNative('search_albums', { query, page })
  }

  static async getAlbumDetail(albumId: string) {
    return await invokeNative('get_album_detail', { albumId })
  }

  static async getAlbumAppsForOrder(albumId: string, accountUid: string) {
    return await invokeNative('get_album_apps_for_order', { albumId, accountUid });
  }

  static async setAlbumAppOrder(albumId: string, packages: string[], accountUid: string) {
    return await invokeNative('set_album_app_order', { albumId, packages, accountUid }, { retry: false });
  }

  static async getUserAlbumList(uid: string, page: number = 1) {
    return await invokeNative('get_user_album_list', { uid, page });
  }

  static async createAlbum(title: string, intro: string, cover: string = '') {
    return await invokeNative('create_album', { title, intro, cover });
  }

  static async editAlbum(albumId: string, title: string, intro: string, cover: string = '') {
    return await invokeNative('edit_album', { albumId, title, intro, cover });
  }

  static async getAlbumApp(albumId: string, packageName: string, accountUid: string) {
    return await invokeNative('get_album_app', { albumId, packageName, accountUid });
  }

  static async addAlbumApk(
    albumId: string,
    packageName: string,
    title: string,
    url: string = '',
    note: string = '',
    displayOrder: number = 0,
    logo: string = '',
    accountUid?: string,
  ) {
    return await invokeNative('add_album_apk', {
      albumId,
      packageName,
      title,
      url,
      note,
      displayOrder,
      logo,
      accountUid,
    });
  }

  static async deleteAlbumApk(albumId: string, packageName: string) {
    return await invokeNative('delete_album_apk', { albumId, packageName });
  }

  static async getAlbumReplies(albumId: string, page: number = 1) {
    return await invokeNative('get_album_replies', { albumId, page })
  }

  // === 头条/编辑精选 ===
  static async getHeadlineFeeds(page: number = 1) {
    return await invokeNative('get_headline_feeds', { page })
  }

  static async getUpdateList(page: number = 1) {
    return await invokeNative('get_update_list', { page })
  }

  static async getEditorChoiceFeeds(page: number = 1) {
    return await invokeNative('get_editor_choice_feeds', { page })
  }

  // === 应用补充 ===
  static async getNodeFollowers(kind: 'apk' | 'topic' | 'question' | 'product', target: string, page = 1, firstItem = '', lastItem = '') {
    return await invokeNative('get_node_followers', { kind, target, page, firstItem, lastItem });
  }

  static async getApkDiscoverers(packageName: string, page: number = 1) {
    return await invokeNative('get_apk_discoverers', { packageName, page })
  }

  static async getApkRecommendList(apkType: string = '1', title: string = '推荐', page: number = 1) {
    return await invokeNative('get_apk_recommend_list', { apkType, title, page })
  }

  static async getMyGiftList(accountUid: string, page = 1, firstItem = '', lastItem = '') {
    return await invokeNative('get_my_gift_list', { accountUid, page, firstItem, lastItem });
  }

  static async getApkGiftList(apkId: string | null = null, page = 1, firstItem = '', lastItem = '') {
    return await invokeNative('get_apk_gift_list', { apkId, page, firstItem, lastItem });
  }

  static async claimApkGift(docId: string, accountUid: string) {
    return await invokeNative('claim_apk_gift', { docId, accountUid }, { retry: false });
  }

  static async deleteMyGift(docId: string, gift: string | undefined, accountUid: string) {
    return await invokeNative('delete_my_gift', { docId, gift, accountUid }, { retry: false });
  }

  static async getApkRelatedApps(packageName: string, page: number = 1) {
    return await invokeNative('get_apk_related_apps', { packageName, page })
  }

  static async getDownloadVersionList(packageName: string) {
    return await invokeNative('get_download_version_list', { packageName })
  }

  // === 图片 ===
  static async getPictureList(tag: string, page: number = 1) {
    return await invokeNative('get_picture_list', { tag, page })
  }

  // === 搜索补充 ===
  static async searchApksByDeveloper(developer: string, page: number = 1, lastItem?: string) {
    return await invokeNative('search_apks_by_developer', { developer, page, lastItem });
  }

  static async searchApksByTag(tag: string, apkType: string = '1', page: number = 1) {
    return await invokeNative('search_apks_by_tag', { tag, apkType, page })
  }

  static async getUserRatingList(uid: string, page: number = 1) {
    return await invokeNative('get_user_rating_list', { uid, page })
  }

  // === 好物 / 购物生态 ===
  static async getGoodsSearchHotWords() {
    return await invokeNative('get_goods_search_hot_words', {}, { retry: true, kind: 'feed' });
  }

  static async searchGoods(options: {
    keyword: string;
    sortName?: string;
    sort?: string;
    isCoupon?: boolean;
    page?: number;
  }) {
    return await invokeNative('search_goods', {
      keyword: options.keyword,
      sortName: options.sortName || 'default',
      sort: options.sort || 'default',
      isCoupon: options.isCoupon ? 1 : 0,
      page: options.page || 1,
    }, { retry: true, kind: 'feed' });
  }

  static async getGoodsDetail(goodsId: string) {
    return await invokeNative('get_goods_detail', { goodsId });
  }

  // 商城搜索结果先转换为酷安好物，不能将商城 SKU 当作好物详情 ID。
  static async prepareGoodsByUrl(url: string) {
    return await invokeNative('prepare_goods_by_url', { url });
  }

  static async getGoodsListTypes() {
    return await invokeNative('get_goods_list_types', {}, { retry: true, kind: 'feed' });
  }

  static async getGoodsList(options: { uid?: string; goodsId?: string; page?: number }) {
    return await invokeNative('get_goods_list', {
      uid: options.uid || '',
      goodsId: options.goodsId || '',
      page: options.page || 1,
    }, { retry: true, kind: 'feed' });
  }

  static async editGoodsStore(storeName: string, cover: string, description: string, topIds: string[], accountUid: string) {
    return await invokeNative('edit_goods_store', { storeName, cover, description, topIds, accountUid }, { retry: false });
  }

  static async getGoodsStoreItems(uid: string, page: number = 1) {
    return await invokeNative('get_goods_store_items', { uid, page }, { retry: true, kind: 'feed' });
  }

  static async getProductAlbums(uid: string, page: number = 1) {
    return await invokeNative('get_product_albums', { uid, page }, { retry: true, kind: 'feed' });
  }

  static async getMyGoodsFeeds(uid: string, goodsType: string = 'all', page: number = 1) {
    return await invokeNative('get_my_goods_feeds', { uid, goodsType, page }, { retry: true, kind: 'feed' });
  }

  static async createGoodsList(options: {
    title: string;
    message?: string;
    cover?: string;
    topLimit?: number;
    isOpenVote?: boolean;
    listType?: string;
    targetId?: string;
    targetType?: string;
  }) {
    return await invokeNative('create_goods_list', {
      title: options.title,
      message: options.message || '',
      cover: options.cover || '',
      topLimit: options.topLimit || 0,
      isOpenVote: options.isOpenVote ? 1 : 0,
      listType: options.listType || 'feed',
      targetId: options.targetId || '',
      targetType: options.targetType || '',
    }, { retry: false });
  }

  static async editGoodsList(options: {
    id: string;
    title: string;
    message?: string;
    cover?: string;
    topLimit?: number;
    isOpenVote?: boolean;
    listType?: string;
  }) {
    return await invokeNative('edit_goods_list', {
      id: options.id,
      title: options.title,
      message: options.message || '',
      cover: options.cover || '',
      topLimit: options.topLimit || 0,
      isOpenVote: options.isOpenVote ? 1 : 0,
      listType: options.listType || 'feed',
    }, { retry: false });
  }

  static async addGoodsToGoodsList(options: {
    feedId: string;
    goodsId: string;
    note?: string;
    pic?: string;
  }) {
    return await invokeNative('add_goods_to_goods_list', {
      feedId: options.feedId,
      goodsId: options.goodsId,
      note: options.note || '',
      pic: options.pic || '',
    }, { retry: false });
  }

  static async deleteGoodsListItems(cancelFeedId: string, goodsId: string) {
    return await invokeNative('delete_goods_list_items', { cancelFeedId, goodsId }, { retry: false });
  }

  static async editGoodsListItem(options: {
    feedId: string;
    goodsId: string;
    note?: string;
    pic?: string;
  }) {
    return await invokeNative('edit_goods_list_item', {
      feedId: options.feedId,
      goodsId: options.goodsId,
      note: options.note || '',
      pic: options.pic || '',
    }, { retry: false });
  }

  static async voteGoodsListItem(id: string, itemId: string, value: number) {
    return await invokeNative('vote_goods_list_item', { id, itemId, value }, { retry: false });
  }

  static async inviteGoodsRankingUsers(feedId: string, recipientUids: string[], accountUid: string) {
    return await invokeNative('invite_goods_ranking_users', { feedId, recipientUids, accountUid }, { retry: false });
  }

  static async setGoodsListOrder(feedId: string, itemIds: string[], accountUid: string) {
    return await invokeNative('set_goods_list_order', { feedId, itemIds, accountUid }, { retry: false });
  }

  static async bindFeedToGoodsList(feedId: string, goodsListId: string) {
    return await invokeNative('bind_feed_to_goods_list', { feedId, goodsListId }, { retry: false });
  }

  static async agentBridgeStatus() {
    return await invokeNative('agent_bridge_status', {}, { retry: false });
  }

  static async agentBridgeStart(options: { scopes: string[]; transport?: string; writeMode?: string; allowedAccounts?: string[]; mcp?: boolean }) {
    return await invokeNative('agent_bridge_start', {
      scopes: options.scopes,
      transport: options.transport ?? null,
      writeMode: options.writeMode ?? null,
      allowedAccounts: options.allowedAccounts ?? null,
      mcp: options.mcp ?? null,
    }, { retry: false });
  }

  static async agentBridgeStop() {
    return await invokeNative('agent_bridge_stop', {}, { retry: false });
  }

  static async agentBridgeSavePreferences(options: { scopes: string[]; transport: string; writeMode: string; allowedAccounts?: string[] }) {
    return await invokeNative('agent_bridge_save_preferences', {
      scopes: options.scopes,
      transport: options.transport,
      writeMode: options.writeMode,
      allowedAccounts: options.allowedAccounts ?? [],
    }, { retry: false });
  }

  static async agentBridgeRotateToken() {
    return await invokeNative('agent_bridge_rotate_token', {}, { retry: false });
  }

  static async agentBridgeSetMcp(enabled: boolean) {
    return await invokeNative('agent_bridge_set_mcp', { enabled }, { retry: false });
  }

  static async agentBridgeUsageGuide() {
    return await invokeNative('agent_bridge_usage_guide', {}, { retry: false });
  }

  static async agentBridgeConfirmResult(id: string, approved: boolean) {
    return await invokeNative('agent_bridge_confirm_result', { id, approved }, { retry: false });
  }
}
