export interface FeedSharedLink {
  title: string;
  url: string;
  image: string;
  description: string;
}

export interface FeedArticleImage {
  url: string;
  description: string;
}

export type FeedArticleSegment =
  | { type: 'text'; message: string }
  | { type: 'images'; images: FeedArticleImage[]; startIndex: number }
  | { type: 'shareUrl'; link: FeedSharedLink };

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function trimmedText(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

export function isArticleFeed(feed: unknown): boolean {
  const record = asRecord(feed);
  if (!record) return false;
  return record.feedType === 'feedArticle'
    || record.feed_type === 'feedArticle'
    || Number(record.isHtmlArticle ?? record.is_html_article ?? 0) === 1;
}

export function parseArticleRawModels(feed: unknown): Record<string, unknown>[] {
  const record = asRecord(feed);
  if (!record || !isArticleFeed(record)) return [];
  let rawModels: unknown = record.message_raw_output ?? record.messageRawOutput;
  if (typeof rawModels === 'string') {
    const trimmed = rawModels.trim();
    if (!trimmed.startsWith('[')) return [];
    try {
      rawModels = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(rawModels)) return [];
  return rawModels.filter((item): item is Record<string, unknown> => Boolean(asRecord(item)));
}

export function normalizeSharedLink(
  raw: { title?: unknown; url?: unknown; image?: unknown; description?: unknown },
  options: { requireTitle?: boolean } = {},
): FeedSharedLink | null {
  const href = trimmedText(raw.url);
  if (!/^(https?:\/\/|\/)/i.test(href)) return null;

  let parsed: URL;
  try {
    parsed = new URL(href, 'https://www.coolapk.com');
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;

  const rawTitle = trimmedText(raw.title);
  if (options.requireTitle && !rawTitle) return null;

  const fallbackTitle = parsed.hostname.replace(/^www\./i, '') || parsed.href;
  const title = rawTitle || fallbackTitle;
  const rawDescription = trimmedText(raw.description);
  const description = rawDescription || parsed.href;
  const image = trimmedText(raw.image);

  return {
    title,
    url: parsed.href,
    image,
    description,
  };
}

function buildExtraEntityMap(feed: Record<string, unknown>): Map<string, Record<string, unknown>> {
  const map = new Map<string, Record<string, unknown>>();
  const entities = feed.extra_entities ?? feed.extraEntities;
  if (!Array.isArray(entities)) return map;
  for (const item of entities) {
    const entity = asRecord(item);
    const url = trimmedText(entity?.url);
    if (entity && url) map.set(url, entity);
  }
  return map;
}

function resolveArticleCardLink(
  model: Record<string, unknown>,
  entityMap: Map<string, Record<string, unknown>>,
): FeedSharedLink | null {
  const key = trimmedText(model.url);
  if (!key) return null;
  const entity = entityMap.get(key);
  if (!entity) return null;
  const price = trimmedText(entity.price);
  const subtitle = trimmedText(entity.subTitle ?? entity.sub_title ?? entity.description);
  return normalizeSharedLink({
    title: entity.title ?? entity.name,
    url: entity.sell_url ?? entity.sellUrl ?? entity.buy_url ?? entity.buyUrl ?? entity.url,
    image: entity.cover ?? entity.pic ?? entity.logo,
    description: price ? `¥${price}` : subtitle,
  });
}

export function extractArticleImages(feed: unknown): string[] {
  return parseArticleRawModels(feed).flatMap((model): string[] => {
    if (model.type !== 'image') return [];
    const url = trimmedText(model.url);
    return url ? [url] : [];
  });
}

export function extractArticleSegments(feed: unknown): FeedArticleSegment[] {
  const record = asRecord(feed);
  if (!record) return [];
  const models = parseArticleRawModels(record);
  if (!models.length) return [];

  const entityMap = buildExtraEntityMap(record);
  const segments: FeedArticleSegment[] = [];
  let imageIndex = 0;

  for (const model of models) {
    const type = trimmedText(model.type);
    if (type === 'text') {
      const message = typeof model.message === 'string' ? model.message : '';
      if (message.trim()) segments.push({ type: 'text', message });
      continue;
    }

    if (type === 'image') {
      const url = trimmedText(model.url);
      if (!url) continue;
      const description = trimmedText(model.description);
      const previous = segments[segments.length - 1];
      // 带独立图注的图片单独成段，保留官方图文的图片说明位置；相邻无图注图片合并为宫格。
      if (
        !description
        && previous?.type === 'images'
        && previous.images.every((item) => !item.description)
      ) {
        previous.images.push({ url, description });
      } else {
        segments.push({
          type: 'images',
          images: [{ url, description }],
          startIndex: imageIndex,
        });
      }
      imageIndex += 1;
      continue;
    }

    if (type === 'shareUrl') {
      const link = normalizeSharedLink({
        title: model.title,
        url: model.url,
        image: model.logo,
        description: model.subTitle ?? model.sub_title,
      });
      if (link) segments.push({ type: 'shareUrl', link });
      continue;
    }

    if (type === 'card') {
      const link = resolveArticleCardLink(model, entityMap);
      if (link) segments.push({ type: 'shareUrl', link });
    }
  }

  return segments;
}

export function extractFeedSharedLinks(feed: unknown): FeedSharedLink[] {
  const record = asRecord(feed);
  if (!record) return [];

  const links: FeedSharedLink[] = [];
  if (record.feedType === 'url' || record.feed_type === 'url') {
    const urlLink = normalizeSharedLink(
      {
        title: record.extra_title ?? record.extraTitle,
        url: record.extra_url ?? record.extraUrl,
        image: record.extra_pic ?? record.extraPic,
        description: record.extra_info ?? record.extraInfo,
      },
      { requireTitle: true },
    );
    if (urlLink) links.push(urlLink);
  }

  if (isArticleFeed(record)) {
    for (const segment of extractArticleSegments(record)) {
      if (segment.type === 'shareUrl') links.push(segment.link);
    }
  }

  return links;
}
