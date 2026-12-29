import { computed, ref, watch, type Ref } from 'vue';
import type { Router } from 'vue-router';
import { isWebBuild, renewSession } from '../../api/runtime';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { triggerHapticFeedback } from '../../utils/haptics';
import { useAppStore } from '../../stores/app';
import { useAuthStore } from '../../stores/auth';
import { useDownloadStore, type EnqueueResult } from '../../stores/downloads';
import { parsePrivateFeedCard } from '../../utils/privateFeedCard';
import { renderCoolapkRichText } from '../../utils/richText';
import { getErrorMessage } from '../../utils/errors';
import { showToast } from '../../utils/toast';
import { captureImageViewerAnchor } from '../../utils/imageViewerTransform';
import {
  albumIdOf,
  extractUrl,
  versionApkIdOf,
  versionCodeOf,
  versionName,
} from './appDetailFormatters';

export interface UseAppDetailMetadataOptions {
  router: Router;
  packageName: Ref<string>;
  loading: Ref<boolean>;
  appInfo: Ref<any>;
  onShouldLoadRecommendations: () => void;
  onFollowAccountChanged: () => void;
}

export function useAppDetailMetadata(options: UseAppDetailMetadataOptions) {
  const appStore = useAppStore();
  const authStore = useAuthStore();
  const downloadStore = useDownloadStore();

  const followersOpen = ref(false);
  const ratingUsersOpen = ref(false);
  const albumPickerOpen = ref(false);
  const privateShareOpen = ref(false);

  const followersApkId = computed(() =>
    String(options.appInfo.value?.apkId || options.appInfo.value?.apkid || options.appInfo.value?.aid || options.appInfo.value?.id || '').match(/^[1-9]\d*$/)?.[0] || '',
  );

  watch(options.packageName, () => {
    followersOpen.value = false;
    ratingUsersOpen.value = false;
    albumPickerOpen.value = false;
    privateShareOpen.value = false;
  });

  const isFollowed = ref(false);
  const followLoading = ref(false);
  const followAccount = computed(() => authStore.isLoggedIn ? String(authStore.user?.uid ?? '') : null);
  let detailRequest = 0;
  const isFavorited = ref(false);
  const favoriteLoading = ref(false);

  const downloadLoading = ref(false);
  const qrLoading = ref(false);
  const qrImageUrl = ref('');
  const isCopied = ref(false);

  const logoUrl = computed(() => options.appInfo.value?.apkRomIcon || options.appInfo.value?.logo || options.appInfo.value?.icon || '');
  const appTitle = computed(() => options.appInfo.value?.title || options.appInfo.value?.shorttitle || options.packageName.value);
  const privateAppCard = computed(() => parsePrivateFeedCard({ type: 'apk', url: '/apk/' + options.packageName.value, pic: logoUrl.value, title: appTitle.value, sub_title: '酷安应用' }));
  const appVersion = computed(() => options.appInfo.value?.apkversionname || options.appInfo.value?.versionName || options.appInfo.value?.version || '');
  const developerName = computed(() => String(options.appInfo.value?.developername || options.appInfo.value?.developerName || '').trim());
  const apkSize = computed(() => options.appInfo.value?.apksize || options.appInfo.value?.apkSizeFormatted || options.appInfo.value?.size || '未知大小');
  const updateTime = computed(() => {
    const raw = options.appInfo.value?.lastupdate || options.appInfo.value?.lastUpdateFormatted || options.appInfo.value?.update_time;
    if (typeof raw === 'number') {
      const d = new Date(raw * 1000);
      if (!isNaN(d.getTime())) {
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      }
    }
    return raw || '近期更新';
  });

  const ratingScore = computed(() => {
    const score = String(options.appInfo.value?.score ?? options.appInfo.value?.rating ?? '').trim();
    return score && Number.isFinite(Number(score)) ? score : '—';
  });
  const ratingCount = computed(() => {
    const count = options.appInfo.value?.votenum ?? options.appInfo.value?.score_count ?? options.appInfo.value?.rating_count;
    return count !== undefined && count !== null && count !== '' && Number.isFinite(Number(count)) ? Number(count) : null;
  });
  const myRating = computed(() => {
    const value = Number(options.appInfo.value?.userAction?.rating);
    return Number.isInteger(value) && value >= 1 && value <= 5 ? value : 0;
  });

  const downloadCount = computed(() => options.appInfo.value?.downCount || options.appInfo.value?.downCountFormatted || options.appInfo.value?.down_count || '10万+');

  // 归一化为 5 星制评分 (0.0 ~ 5.0)
  const starScore = computed(() => {
    const raw = parseFloat(String(ratingScore.value)) || 0;
    if (raw > 5) return Number((raw / 2).toFixed(1));
    return Number(raw.toFixed(1));
  });

  // 计算 5 颗星每颗星的类型：full / half / empty
  const starList = computed(() => {
    const score = starScore.value;
    const stars: ('full' | 'half' | 'empty')[] = [];
    for (let i = 1; i <= 5; i++) {
      if (score >= i) {
        stars.push('full');
      } else if (score >= i - 0.7) {
        stars.push('half');
      } else {
        stars.push('empty');
      }
    }
    return stars;
  });

  const appCategory = computed(() => (
    options.appInfo.value?.category_title
    || options.appInfo.value?.category
    || options.appInfo.value?.tag
    || options.appInfo.value?.apk_type_title
    || '精选应用'
  ));

  const screenshots = computed<string[]>(() => {
    const raw = options.appInfo.value?.screenList || options.appInfo.value?.screenshots || options.appInfo.value?.screenArr || options.appInfo.value?.screenshot || options.appInfo.value?.screen || [];
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string') return raw.split(',').filter(Boolean);
    return [];
  });

  const formattedDescription = computed(() => {
    const text = options.appInfo.value?.description || options.appInfo.value?.intro || '暂无应用简介描述。';
    // 应用简介/更新日志是开发者可控内容，必须走安全化渲染（去标签防注入）
    return renderCoolapkRichText(text);
  });

  const formattedChangeLog = computed(() => {
    const text = options.appInfo.value?.changeLog || options.appInfo.value?.changelog || '';
    return renderCoolapkRichText(text);
  });

  // === 权限（来自应用详情接口返回的 permissions 字段，官方客户端由系统 PackageManager 本地解析，桌面端直接展示原始列表） ===
  const permissionEntries = computed<any[]>(() => {
    const raw = options.appInfo.value?.permissions || options.appInfo.value?.permissionList || [];
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string') return raw.split(',').map((s: string) => s.trim()).filter(Boolean);
    return [];
  });

  function openPrivateShare() {
    if (!authStore.isLoggedIn) { authStore.openLoginModal(); return; }
    privateShareOpen.value = true;
  }

  function openAlbumPicker() {
    if (!authStore.isLoggedIn) { authStore.openLoginModal(); return; }
    albumPickerOpen.value = true;
  }

  function applyAppRating(value: number, data?: { score?: string; votenum?: string }) {
    if (!options.appInfo.value) return;
    const info = options.appInfo.value;
    info.userAction = { ...info.userAction, rating: value };
    if (data?.score != null) info.score = data.score;
    if (data?.votenum != null) info.votenum = data.votenum;
  }

  let copyTimer: ReturnType<typeof setTimeout> | null = null;

  function cleanupMetadataTimers() {
    if (copyTimer) {
      clearTimeout(copyTimer);
      copyTimer = null;
    }
  }

  async function copyPackageName() {
    if (!options.packageName.value) return;
    try {
      await navigator.clipboard.writeText(options.packageName.value);
      isCopied.value = true;
      showToast('包名已复制到剪贴板');
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        copyTimer = null;
        isCopied.value = false;
      }, 2000);
    } catch {
      showToast(`包名: ${options.packageName.value}`);
    }
  }

  async function fetchAppDetail() {
    if (!options.packageName.value) return;
    const account = followAccount.value;
    const request = ++detailRequest;
    options.loading.value = true;
    try {
      const res = await CoolapkTauriAPI.getAppDetail(options.packageName.value);
      if (request !== detailRequest || account !== followAccount.value) return;
      const data = res?.data || res;
      if (data) {
        options.appInfo.value = data;
        isFollowed.value = account !== null && Number(data.userAction?.follow ?? 0) > 0;
        // 实测旧 follow 字段不会随收藏单同步，重新进入页面必须查询真实归属。
        isFavorited.value = false;
        if (authStore.isLoggedIn && data.id) {
          try {
            const status = await CoolapkTauriAPI.getApkCollectionStatus(String(data.id));
            if (request !== detailRequest || account !== followAccount.value) return;
            isFavorited.value = Array.isArray(status?.data) && status.data.some((collection: any) => [true, 1, '1'].includes(collection.isBeCollected ?? collection.is_be_collected));
          } catch (statusErr) {
            if (request !== detailRequest || account !== followAccount.value) return;
            console.warn('App collection status fetch error', statusErr);
          }
        }
        options.onShouldLoadRecommendations();
      }
    } catch (err) {
      console.warn('App detail fetch error', err);
    } finally {
      if (request === detailRequest) options.loading.value = false;
    }
  }

  function openViewer(idx: number, event?: MouseEvent) {
    if (screenshots.value.length > 0) {
      const sourceEl = event?.currentTarget instanceof HTMLElement ? event.currentTarget : null;
      captureImageViewerAnchor(sourceEl, screenshots.value[idx] || '');
      appStore.openImageViewer(screenshots.value, idx);
    }
  }

  /** 按任务真实状态给出准确文案，避免复用旧任务时谎报「已加入队列」。 */
  function showEnqueueToast(result: EnqueueResult) {
    const { task, reused, resumed } = result;
    let message: string;
    if (resumed) {
      message = `已重新排队下载：${task.title}`;
    } else if (reused && task.status === 'completed') {
      message = '该版本已下载完成';
    } else if (reused && (task.status === 'downloading' || task.status === 'queued')) {
      message = `该版本已在下载队列中：${task.title}`;
    } else {
      message = `已加入下载队列：${task.title}`;
    }
    showToast(message, 'success', 2800, {
      label: '打开下载中心',
      onClick: () => { void options.router.push('/downloads'); },
    });
  }

  async function handleDownload() {
    if (!options.packageName.value || downloadLoading.value) return;
    downloadLoading.value = true;
    try {
      const download = {
        title: appTitle.value,
        packageName: options.packageName.value,
        versionName: String(appVersion.value || ''),
        versionCode: options.appInfo.value?.versioncode || options.appInfo.value?.versionCode || options.appInfo.value?.version_code || options.appInfo.value?.apkversioncode || options.appInfo.value?.apkVersionCode || options.appInfo.value?.apk_version_code || '',
        apkId: options.appInfo.value?.aid || options.appInfo.value?.id || options.appInfo.value?.apkid || options.appInfo.value?.apkId || options.appInfo.value?.entityId || '',
        logoUrl: logoUrl.value,
        extraAnalysisData: options.appInfo.value?.extraAnalysisData || options.appInfo.value?.extra_analysis_data || '',
        total: Number(options.appInfo.value?.apksize || options.appInfo.value?.size || 0) || 0,
      };
      if (isWebBuild) {
        // 浏览器直连下载不会走请求层的 401 重试，打开下载链接前重新确认游客会话。
        await renewSession();
        const fileName = `${download.packageName}-${download.versionName || 'latest'}.apk`;
        const query = new URLSearchParams({
          packageName: download.packageName, apkId: String(download.apkId),
          versionCode: String(download.versionCode), fileName,
        });
        const link = document.createElement('a');
        link.href = `/api/download/apk?${query}`;
        link.target = '_blank';
        link.rel = 'noopener';
        document.body.append(link);
        link.click();
        link.remove();
        return;
      }
      const result = downloadStore.enqueue(download);
      showEnqueueToast(result);
    } catch (err: any) {
      alert(`加入下载队列失败：${err?.message || '请检查网络或登录状态'}`);
    } finally {
      downloadLoading.value = false;
    }
  }

  /** 下载版本历史中的某一条：必须用该版本的 apkId/versionCode 入队。 */
  function handleVersionDownload(ver: any) {
    if (!options.packageName.value) return;
    const versionNameText = String(versionName(ver));
    try {
      const result = downloadStore.enqueue({
        title: appTitle.value,
        packageName: options.packageName.value,
        versionName: versionNameText,
        versionCode: versionCodeOf(ver),
        apkId: versionApkIdOf(ver),
        logoUrl: logoUrl.value,
        total: Number(ver?.apksize || ver?.size || 0) || 0,
      });
      showEnqueueToast(result);
    } catch (err: any) {
      showToast(`加入下载队列失败：${err?.message || '请检查网络或登录状态'}`, 'error');
    }
  }

  async function handleShowQr() {
    if (!options.packageName.value || qrLoading.value) return;
    qrLoading.value = true;
    try {
      const res = await CoolapkTauriAPI.getApkQr(options.packageName.value);
      const data = res?.data ?? res;
      const imgUrl = extractUrl(data, ['url', 'qrUrl', 'qr_url', 'imageUrl', 'image_url', 'img', 'image']);
      if (!imgUrl) {
        alert('获取二维码失败：接口未返回图片链接');
        return;
      }
      qrImageUrl.value = imgUrl;
    } catch (err: any) {
      alert(`获取二维码失败：${err?.message || '请检查网络或登录状态'}`);
    } finally {
      qrLoading.value = false;
    }
  }

  function closeQrModal() {
    qrImageUrl.value = '';
  }

  async function toggleFavorite() {
    if (!authStore.isLoggedIn) {
      authStore.openLoginModal();
      return;
    }
    if (favoriteLoading.value || !options.packageName.value) return;

    const prev = isFavorited.value;
    triggerHapticFeedback(!prev ? 'medium' : 'light');
    favoriteLoading.value = true;

    try {
      if (prev) {
        await CoolapkTauriAPI.unfavoriteApk(options.packageName.value);
      } else {
        await CoolapkTauriAPI.favoriteApk(options.packageName.value);
      }
      // 接口明确成功后再更新，失败时不展示虚假的已收藏状态。
      isFavorited.value = !prev;
    } catch (err: any) {
      isFavorited.value = prev;
      console.error('Toggle favorite failed', err);
      alert(`收藏操作失败：${err?.message || (typeof err === 'string' ? err : '请检查网络或登录状态')}`);
    } finally {
      favoriteLoading.value = false;
    }
  }

  async function toggleFollow() {
    if (options.loading.value || followLoading.value) return;
    const account = followAccount.value;
    if (account === null) {
      authStore.openLoginModal();
      return;
    }
    const apkId = String(options.appInfo.value?.id ?? '').trim();
    if (!apkId) {
      showToast('未获取到应用 ID，请刷新后重试', 'error');
      return;
    }
    const follow = !isFollowed.value;
    triggerHapticFeedback(follow ? 'medium' : 'light');
    followLoading.value = true;
    try {
      await CoolapkTauriAPI.setApkFollow(apkId, follow);
      if (account === followAccount.value) {
        isFollowed.value = follow;
        showToast(follow ? '已关注应用' : '已取消关注', 'success');
      }
    } catch (err) {
      if (account === followAccount.value) {
        showToast(getErrorMessage(err, follow ? '关注应用失败' : '取消关注失败'), 'error');
      }
    } finally {
      followLoading.value = false;
    }
  }

  watch(followAccount, () => {
    isFollowed.value = false;
    options.onFollowAccountChanged();
    void fetchAppDetail();
  });

  function goApp(app: any) {
    const pkg = app?.packageName || app?.id || app?.appId;
    if (pkg) {
      options.router.push(`/app/${pkg}`);
    }
  }

  function goUser(user: any) {
    const uid = user?.uid || user?.uidStr;
    if (uid) {
      options.router.push(`/user/${uid}`);
    }
  }

  function goAlbum(item: any) {
    const id = albumIdOf(item);
    if (id) options.router.push(`/album/${id}`);
  }

  function resetDialogsOnDeactivated() {
    followersOpen.value = false;
    ratingUsersOpen.value = false;
    albumPickerOpen.value = false;
    privateShareOpen.value = false;
    qrImageUrl.value = '';
  }

  return {
    followersOpen,
    ratingUsersOpen,
    albumPickerOpen,
    privateShareOpen,
    followersApkId,
    isFollowed,
    followLoading,
    followAccount,
    isFavorited,
    favoriteLoading,
    downloadLoading,
    qrLoading,
    qrImageUrl,
    isCopied,
    logoUrl,
    appTitle,
    privateAppCard,
    appVersion,
    developerName,
    apkSize,
    updateTime,
    ratingScore,
    ratingCount,
    myRating,
    downloadCount,
    starList,
    appCategory,
    screenshots,
    formattedDescription,
    formattedChangeLog,
    permissionEntries,
    openPrivateShare,
    openAlbumPicker,
    applyAppRating,
    copyPackageName,
    fetchAppDetail,
    openViewer,
    handleDownload,
    handleVersionDownload,
    handleShowQr,
    closeQrModal,
    toggleFavorite,
    toggleFollow,
    goApp,
    goUser,
    goAlbum,
    resetDialogsOnDeactivated,
    cleanupMetadataTimers,
  };
}
