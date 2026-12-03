import { ref } from 'vue';
import { CoolapkTauriAPI } from '../api/coolapk';
import { getErrorMessage } from './errors';
import { matchesBlockedKeywords } from './feedFilter';

export const cloudBlockedKeywords = ref<string[]>([]);
export const cloudKeywordLoading = ref(false);
export const cloudKeywordError = ref('');
let currentAccount = '';
let readVersion = 0;

export async function refreshCloudBlockedKeywords() {
  const account = currentAccount;
  if (!account) return;
  const request = ++readVersion;
  cloudKeywordLoading.value = true;
  cloudKeywordError.value = '';
  try {
    const result = await CoolapkTauriAPI.getCloudBlockedKeywords(account);
    if (request !== readVersion) return;
    if (result?.code !== 200 || !Array.isArray(result.data)) throw new Error(result?.message || '读取云端关键词失败');
    cloudBlockedKeywords.value = [...new Set(result.data.filter((word: unknown): word is string => typeof word === 'string' && word.trim().length > 0))] as string[];
  } catch (error) {
    if (request === readVersion) cloudKeywordError.value = getErrorMessage(error, '读取云端关键词失败');
  } finally {
    if (request === readVersion) cloudKeywordLoading.value = false;
  }
}

export function useCloudKeywordAccount(account: string) {
  if (currentAccount === account) return;
  currentAccount = account;
  readVersion++;
  cloudBlockedKeywords.value = [];
  cloudKeywordLoading.value = false;
  cloudKeywordError.value = '';
  if (account) void refreshCloudBlockedKeywords();
}

export async function updateCloudBlockedKeyword(word: string, blocked: boolean, account: string) {
  if (!account || account !== currentAccount) throw new Error('账号已切换');
  const result = await CoolapkTauriAPI.setCloudBlockedKeyword(word, blocked, account);
  if (account !== currentAccount) return;
  if (result?.code !== 200) throw new Error(result?.message || '更新云端屏蔽词失败');
  // 刷新远端列表前先反映已成功的操作，切换账号时则清空这份内存状态。
  const words = new Set(cloudBlockedKeywords.value);
  if (blocked) words.add(word);
  else words.delete(word);
  cloudBlockedKeywords.value = [...words];
}

export function filterCloudBlockedFeeds<T>(items: T[]): T[] {
  return cloudBlockedKeywords.value.length ? items.filter(item => !matchesBlockedKeywords(item, cloudBlockedKeywords.value)) : items;
}
