import { computed, type Ref } from 'vue';
import type { Router } from 'vue-router';
import type { FeedItem } from '../../../types/feed';
import { CoolapkTauriAPI } from '../../../api/coolapk';
import { extractFeedSharedLinks, type FeedSharedLink } from '../../../utils/articleContent';
import { extractFeedImageInputs, type FeedImageInput } from '../../../utils/livePhoto';
import { normalizeCoolapkNativeRoute, normalizeCoolapkPageRoute, normalizeCoolapkRoute } from '../../../utils/coolapkRoute';
import { renderCoolapkRichText } from '../../../utils/richText';
import {
  getFeedRelationImage,
  getFeedRelationKey,
  getFeedRelationRows,
  getFeedRelationSubtitle,
  getFeedRelationTitle,
  getFeedRelationType,
} from '../../../utils/feedRelations';
import { useSettingsStore } from '../../../stores/settings';

export function isProductTarget(target: any): boolean {
  return /product|device/.test(String(target.targetType || target.target_type || target.entityType))
    || /^\/product\//.test(String(target.url || ''));
}

export function isTargetFeedRow(target: any): boolean {
  if (!target) return false;
  const type = String(target.entityType || target.entity_type || target.type || '').toLowerCase();
  if (type === 'feed' || type === 'feed_reply' || type === 'feedreply' || type === 'article') return true;
  return Boolean(
    (target.username || target.userName || target.userInfo?.username)
    && (target.message || target.message_raw_output || target.content || target.text)
  );
}

export function targetIconClass(target: any): string {
  if (!target) return 'fas fa-tag';
  const type = getFeedRelationType(target);
  const title = getFeedRelationTitle(target).toLowerCase();
  if (type.includes('product') || type.includes('device') || title.includes('pro') || title.includes('ultra') || title.includes('phone') || title.includes('mate') || title.includes('pura')) return 'fas fa-mobile-screen';
  if (type.includes('apk') || type.includes('app')) return 'fas fa-cubes';
  if (type.includes('topic') || type.includes('node') || type.includes('tag') || title.includes('os') || title.includes('ui')) return 'fas fa-hashtag';
  if (type.includes('goods') || type.includes('mall')) return 'fas fa-bag-shopping';
  return 'fas fa-tag';
}

export function getTargetTitle(target: any): string {
  return getFeedRelationTitle(target);
}

export function getTargetSubtitle(target: any): string {
  return getFeedRelationSubtitle(target);
}

export function getTargetImage(target: any): string {
  return getFeedRelationImage(target);
}

export function getTargetKey(target: any, index: number): string {
  return getFeedRelationKey(target, index);
}

export interface UseFeedCardRelationsOptions {
  feed: () => FeedItem;
  effectiveFeed: Ref<FeedItem & Record<string, unknown>>;
  noImageMode: Ref<boolean>;
  useArticleBody: Ref<boolean>;
  hasInlineArticleLinks: Ref<boolean>;
  router: Router;
}

export function useFeedCardRelations(options: UseFeedCardRelationsOptions) {
  const settingsStore = useSettingsStore();

  const sharedLinks = computed<FeedSharedLink[]>(() => {
    if (options.useArticleBody.value && options.hasInlineArticleLinks.value) return [];
    return extractFeedSharedLinks(options.effectiveFeed.value);
  });

  function openSharedLink(link: FeedSharedLink) {
    const { url } = link;
    const route = normalizeCoolapkRoute(url);
    if (route) void options.router.push(route);
    else void CoolapkTauriAPI.openUrl(url, settingsStore.settings.externalLinkMode);
  }

  const baseTargetRow = computed<any>(() => {
    const feed = options.feed();
    return (feed as any).forwardSourceFeed
      || (feed as any).forward_source_feed
      || feed.targetRow
      || (feed as any).target_row
      || (feed as any).targetFeed
      || (feed as any).replyFeed
      || (feed as any).feedInfo
      || (feed as any).feed
      || null;
  });

  const targetRows = computed<any[]>(() => {
    const candidates = [baseTargetRow.value, ...getFeedRelationRows(options.feed())].filter(
      (row) => row && typeof row === 'object' && !Array.isArray(row)
    );
    const seen = new Set<string>();
    return candidates.filter((row, index) => {
      const key = getFeedRelationKey(row, index);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  });

  const targetRow = computed<any>(() => targetRows.value[0] || null);
  const isTargetFeed = computed(() => isTargetFeedRow(targetRow.value));

  const targetObjectRows = computed<any[]>(() => targetRows.value.filter((target) => {
    if (isTargetFeedRow(target)) return false;
    const type = getFeedRelationType(target);
    return Boolean(getFeedRelationTitle(target) || getFeedRelationImage(target) || target.id || target.entityId || target.url || type);
  }));

  const quotedAuthor = computed(() => {
    const t = targetRow.value;
    if (!t) return '';
    return t.username || t.userName || t.displayUserName || t.userInfo?.username || '';
  });

  const quotedImages = computed<FeedImageInput[]>(() => {
    const t = targetRow.value;
    if (!t) return [];
    return extractFeedImageInputs(t);
  });

  const formattedQuotedMessage = computed(() => {
    const t = targetRow.value;
    if (!t) return '原动态内容';
    const raw = String(t.message || t.content || t.text || t.title || '');
    if (raw && !options.noImageMode.value && quotedImages.value.length > 0) {
      const cleaned = raw.replace(/\[\s*图片\s*\]/gi, '').trim();
      return cleaned ? renderCoolapkRichText(cleaned) : '';
    }
    const text = raw || (quotedImages.value.length > 0 && !options.noImageMode.value ? '' : '原动态内容');
    return text ? renderCoolapkRichText(text) : '';
  });

  function openTarget(target: any) {
    if (!target) return;
    const targetUrl = target.url || target.targetUrl || target.target_url || target.webUrl || target.web_url;
    if (typeof targetUrl === 'string' && targetUrl) {
      const normalizedRoute = normalizeCoolapkRoute(targetUrl);
      if (normalizedRoute && !/^\/page(?:\?|$)/i.test(normalizedRoute)) {
        void options.router.push(normalizedRoute);
        return;
      }
      const pageRoute = normalizeCoolapkPageRoute(targetUrl);
      if (pageRoute) {
        const pageUrl = new URL(pageRoute, 'https://www.coolapk.com');
        void options.router.push({
          path: '/page',
          query: {
            url: pageUrl.searchParams.get('url') || '',
            title: getTargetTitle(target),
          },
        });
        return;
      }
      if (normalizedRoute) void options.router.push(normalizedRoute);
      else if (targetUrl.startsWith('/')) void options.router.push(normalizeCoolapkNativeRoute(targetUrl) || targetUrl);
      else void CoolapkTauriAPI.openUrl(targetUrl);
      return;
    }
    const type = getFeedRelationType(target);
    const id = target.id || target.entityId || target.entity_id || target.targetId || target.target_id;
    const packageName = target.packageName || target.package_name || target.apkName || target.apkname;
    const topicTag = target.tag || target.topicTag || target.topic_tag || target.title || target.name || id;
    if (packageName && (type.includes('apk') || type.includes('app') || type.includes('game'))) {
      const appRoute = normalizeCoolapkNativeRoute(`/apk/${String(packageName)}`);
      if (appRoute) void options.router.push(appRoute);
      return;
    }
    if (type.includes('topic') || type.includes('node') || type.includes('tag')) {
      const normalizedTopicTag = String(topicTag || '').trim();
      if (normalizedTopicTag) void options.router.push(`/topic/${encodeURIComponent(normalizedTopicTag)}`);
      return;
    }
    if (id) {
      if (type.includes('apk') || type.includes('app')) {
        const appRoute = normalizeCoolapkNativeRoute(`/apk/${String(id)}`);
        if (appRoute) void options.router.push(appRoute);
      } else if (type.includes('product') || type.includes('device')) {
        void options.router.push(`/product/${id}`);
      }
    }
  }

  function openQuotedFeed() {
    const target = targetRow.value;
    const feedId = target?.id || target?.feed_id || target?.entityId || options.feed().replyRows?.[0]?.id;
    if (feedId) {
      void options.router.push(`/feed/${feedId}`);
    }
  }

  return {
    sharedLinks,
    openSharedLink,
    targetRows,
    targetRow,
    isTargetFeed,
    targetObjectRows,
    quotedAuthor,
    formattedQuotedMessage,
    quotedImages,
    isProductTarget,
    targetIconClass,
    getTargetTitle,
    getTargetSubtitle,
    getTargetImage,
    getTargetKey,
    openTarget,
    openQuotedFeed,
  };
}
