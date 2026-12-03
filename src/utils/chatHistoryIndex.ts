export function extractChatLinks(content: string): string[] {
  const doc = new DOMParser().parseFromString(content, 'text/html');
  const text = doc.body.textContent || '';
  const urls = [...Array.from(doc.querySelectorAll('a[href]'), el => el.getAttribute('href') || ''), ...(text.match(/https?:\/\/[^\s<>"，。！？、]+/gi) || [])];
  const safe = urls.flatMap(raw => {
    try {
      const cleaned = raw.replace(/[.,!?:;\])]+$/, '');
      const url = new URL(cleaned, cleaned.startsWith('/') ? 'https://www.coolapk.com' : undefined);
      return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? [url.href] : [];
    } catch { return []; }
  });
  return [...new Set(safe)];
}
