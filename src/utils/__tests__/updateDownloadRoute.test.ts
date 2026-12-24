import { describe, expect, it } from 'vitest';
import {
  BUILTIN_UPDATE_DOWNLOAD_PROXIES,
  DEFAULT_UPDATE_DOWNLOAD_PROXY,
  DEFAULT_UPDATE_DOWNLOAD_ROUTE,
  isUpdateDownloadProxy,
  isUpdateDownloadRoute,
  normalizeUpdateCustomProxy,
  validateUpdateCustomProxy,
} from '../updateDownloadRoute';
import { normalizeSettings } from '../../stores/settings';

describe('更新下载线路与加速代理校验', () => {
  it('识别合法的下载线路与内置/自定义代理选项', () => {
    expect(BUILTIN_UPDATE_DOWNLOAD_PROXIES).toEqual(['gh-proxy.com', 'gh-proxy.org', 'wget.la', 'ghproxy.net']);
    for (const route of ['auto', 'direct', 'proxy']) expect(isUpdateDownloadRoute(route)).toBe(true);
    expect(isUpdateDownloadRoute('mirror')).toBe(false);
    for (const proxy of [...BUILTIN_UPDATE_DOWNLOAD_PROXIES, 'custom']) expect(isUpdateDownloadProxy(proxy)).toBe(true);
    expect(isUpdateDownloadProxy('unknown.example')).toBe(false);
  });

  it('规范化并拒绝不安全的自定义代理地址', () => {
    expect(normalizeUpdateCustomProxy(' https://mirror.example.com/gh ')).toBe('https://mirror.example.com/gh/');
    expect(normalizeUpdateCustomProxy('https://gh-proxy.com///')).toBe('https://gh-proxy.com/');
    for (const invalid of [
      '',
      'http://gh-proxy.com/',
      'https://user:pass@gh-proxy.com/',
      'https://gh-proxy.com/?k=v',
      'https://gh-proxy.com/#hash',
      'not a url',
    ]) {
      expect(normalizeUpdateCustomProxy(invalid)).toBe('');
      expect(validateUpdateCustomProxy(invalid)).not.toBe('');
    }
    expect(validateUpdateCustomProxy('https://mirror.example.com/prefix')).toBe('');
  });

  it('settings 归一化为更新线路提供默认值并清理非法取值', () => {
    const fallback = normalizeSettings({
      updateDownloadRoute: 'invalid',
      updateDownloadProxy: 'invalid',
      updateDownloadCustomProxy: 'http://insecure.example/',
    });
    expect(fallback.updateDownloadRoute).toBe(DEFAULT_UPDATE_DOWNLOAD_ROUTE);
    expect(fallback.updateDownloadProxy).toBe(DEFAULT_UPDATE_DOWNLOAD_PROXY);
    expect(fallback.updateDownloadCustomProxy).toBe('');

    const valid = normalizeSettings({
      updateDownloadRoute: 'proxy',
      updateDownloadProxy: 'custom',
      updateDownloadCustomProxy: 'https://proxy.example.com/gh',
    });
    expect(valid.updateDownloadRoute).toBe('proxy');
    expect(valid.updateDownloadProxy).toBe('custom');
    expect(valid.updateDownloadCustomProxy).toBe('https://proxy.example.com/gh/');
  });
});
