import { sanitizeCoolapkHtml } from './sanitizeHtml';
import { renderCoolapkEmoji } from './coolapkEmoji';

const coolapkReplyLink = /https:\/\/www\.coolapk\.com\/feed\/[1-9]\d*\?rid=[1-9]\d*(?![\w%&=/?#.-])/gi;

// 私信和动态可能直接返回纯文本的回复链接，已有的服务端链接原样保留。
function linkCoolapkReplies(html: string): string {
  if (!html.includes('?rid=')) return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (!node.parentElement?.closest('a') && node.data.includes('?rid=')) nodes.push(node);
  }
  for (const node of nodes) {
    const matches = [...node.data.matchAll(coolapkReplyLink)];
    if (!matches.length) continue;
    const fragment = doc.createDocumentFragment();
    let offset = 0;
    for (const match of matches) {
      fragment.append(node.data.slice(offset, match.index));
      const anchor = doc.createElement('a');
      anchor.href = match[0];
      anchor.textContent = '查看原回复';
      fragment.append(anchor);
      offset = match.index + match[0].length;
    }
    fragment.append(node.data.slice(offset));
    node.replaceWith(fragment);
  }
  return doc.body.innerHTML;
}

/**
 * 统一渲染酷安富文本：先安全化（去标签/防注入），再渲染 [表情] 代码。
 * 所有动态/评论/通知正文渲染都应走此函数。
 */
export function renderCoolapkRichText(text: string, keyword?: string): string {
  if (!text) return '';
  return renderCoolapkEmoji(linkCoolapkReplies(sanitizeCoolapkHtml(text, keyword)));
}

/** 通知中的纯文本网址也显示为独立链接，只处理文本节点，保留已有链接和安全化结果。 */
export function renderNotificationRichText(text: string, getFeedSummary?: (feedId: string) => string | undefined): string {
  if (!text) return '';
  // 官方 LinkTextParser 先还原实体再解析标题链接；还原后仍须经过安全过滤。
  const decoded = text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#039;/g, "'");
  // 菜单路径等正文里的小于号可能被 HTML 解析器当成未闭合的标签，导致后续文字丢失。
  const markup = decoded.replace(/<!--[\s\S]*?-->|<\/?[a-z][\w:-]*(?=[\s/>])(?:[^<>"']|"[^"]*"|'[^']*')*>|</gi,
    match => match === '<' ? '&lt;' : match);
  const doc = new DOMParser().parseFromString(renderCoolapkRichText(markup), 'text/html');
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (!node.parentElement?.closest('a')) nodes.push(node);
  }
  for (const node of nodes) {
    const fragment = doc.createDocumentFragment();
    let offset = 0;
    for (const match of (node.textContent || '').matchAll(/https?:\/\/[^\s<>"，。！？、）]+/gi)) {
      fragment.append(doc.createTextNode(node.textContent!.slice(offset, match.index)));
      const anchor = doc.createElement('a');
      anchor.setAttribute('href', match[0]);
      anchor.setAttribute('rel', 'noopener noreferrer');
      anchor.textContent = match[0];
      fragment.append(anchor);
      offset = match.index! + match[0].length;
    }
    fragment.append(doc.createTextNode(node.textContent!.slice(offset)));
    node.replaceWith(fragment);
  }
  if (getFeedSummary) {
    for (const anchor of Array.from(doc.querySelectorAll('a[href]'))) {
      const href = anchor.getAttribute('href') || '';
      const label = anchor.textContent?.trim() || '';
      // 保留服务端给出的标题，只替换正文中的裸动态地址。
      if (label !== href && !/^https?:\/\//i.test(label)) continue;
      const feedId = href.match(/^(?:(?:https?:)?\/\/(?:www\.|m\.)?coolapk\.com)?\/feed\/(\d+)\/?(?:[?#].*)?$/i)?.[1];
      if (!feedId) continue;
      const summary = getFeedSummary(feedId);
      anchor.textContent = summary ? `【动态】${summary}` : '【动态】';
    }
  }
  return doc.body.innerHTML;
}
