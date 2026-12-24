import type { UpdateDownloadProxy, UpdateDownloadRoute } from '../types/settings';

export const BUILTIN_UPDATE_DOWNLOAD_PROXIES = [
  'gh-proxy.com',
  'gh-proxy.org',
  'wget.la',
  'ghproxy.net',
] as const;

export type BuiltinUpdateDownloadProxy = (typeof BUILTIN_UPDATE_DOWNLOAD_PROXIES)[number];

export const DEFAULT_UPDATE_DOWNLOAD_ROUTE: UpdateDownloadRoute = 'auto';
export const DEFAULT_UPDATE_DOWNLOAD_PROXY: UpdateDownloadProxy = 'gh-proxy.com';

const MAX_CUSTOM_PROXY_LENGTH = 256;

export function isUpdateDownloadRoute(value: unknown): value is UpdateDownloadRoute {
  return value === 'auto' || value === 'direct' || value === 'proxy';
}

export function isUpdateDownloadProxy(value: unknown): value is UpdateDownloadProxy {
  return (
    value === 'custom'
    || (typeof value === 'string' && (BUILTIN_UPDATE_DOWNLOAD_PROXIES as readonly string[]).includes(value))
  );
}

/**
 * 校验并规范化自定义 GitHub 加速代理前缀（仅允许 HTTPS，不允许凭据、查询参数和锚点）。
 * 返回规范化后的前缀（以 `/` 结尾）；输入为空或非法时返回空字符串。
 */
export function normalizeUpdateCustomProxy(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_CUSTOM_PROXY_LENGTH) return '';
  if (/[\u0000-\u0020\u007f]/.test(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || !parsed.hostname) return '';
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return '';
    const pathname = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${pathname}/`;
  } catch {
    return '';
  }
}

export function validateUpdateCustomProxy(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '请填写 HTTPS 加速代理地址，例如 https://gh-proxy.com/';
  if (trimmed.length > MAX_CUSTOM_PROXY_LENGTH) return '自定义代理地址过长（最多 256 个字符）';
  if (/[\u0000-\u0020\u007f]/.test(trimmed)) return '自定义代理地址不能包含空白或控制字符';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '自定义加速代理必须使用 https:// 协议';
    if (!parsed.hostname) return '请输入有效的加速代理域名';
    if (parsed.username || parsed.password) return '自定义加速代理不支持包含账号或密码';
    if (parsed.search || parsed.hash) return '自定义加速代理不支持包含查询参数或锚点';
    return '';
  } catch {
    return '请输入有效的 HTTPS 地址，例如 https://gh-proxy.com/';
  }
}
