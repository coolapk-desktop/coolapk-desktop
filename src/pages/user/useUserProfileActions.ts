import { computed, ref, watch, type ComputedRef, type Ref } from 'vue';
import type { Router } from 'vue-router';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useAuthStore } from '../../stores/auth';
import { useUserRelationsStore } from '../../stores/userRelations';
import { showToast } from '../../utils/toast';
import { getErrorMessage } from '../../utils/errors';
import { requestConfirmation } from '../../utils/confirm';
import { cacheUserRemark, getAvatarBigUrl, isFlag } from './userProfileFormatters';

export interface UseUserProfileActionsOptions {
  router: Router;
  effectiveUid: ComputedRef<string>;
  profile: Ref<any>;
  isBlacklisted: Ref<boolean>;
  tabs: ComputedRef<Array<{ key: string; label: string }>>;
  activeTab: Ref<string>;
}

export function useUserProfileActions(options: UseUserProfileActionsOptions) {
  const authStore = useAuthStore();
  const userRelations = useUserRelationsStore();

  const qrImageUrl = ref('');
  const qrLoading = ref(false);
  const profileActionOpen = ref(false);
  const profileDetailsOpen = ref(false);
  const avatarPreviewOpen = ref(false);
  const remarkDialogOpen = ref(false);
  const remarkName = ref('');
  const remarkSaving = ref(false);
  const relationshipActionLoading = ref(false);

  // 关注关系以 store 为单一真源：缓存命中优先，未命中时回落到个人主页接口字段。
  const isFollowedUser = computed(() => {
    const relation = userRelations.getRelation(options.effectiveUid.value);
    return relation ? relation.isFollow : isFlag(options.profile.value?.isFollow);
  });
  const isSpecialFollowedUser = computed(() => {
    const relation = userRelations.getRelation(options.effectiveUid.value);
    if (relation && relation.isSpecialFollow !== undefined) return relation.isSpecialFollow;
    return isFlag(options.profile.value?.isSpecialFollow);
  });
  const followLoading = computed(() => Boolean(options.effectiveUid.value) && userRelations.isPending(options.effectiveUid.value));

  const isIgnored = ref<boolean | null>(null);
  const blacklistLoading = ref(false);
  const ignoreLoading = ref(false);
  const ignoreChecking = ref(false);
  let ignoreRequest = 0;

  const ignoreLabel = computed(() => {
    if (ignoreChecking.value) return '正在读取屏蔽状态…';
    if (isIgnored.value === null && authStore.isLoggedIn) return '重试读取屏蔽状态';
    return isIgnored.value ? '取消屏蔽' : '屏蔽该用户';
  });

  function searchUserFeeds() {
    const uid = String(options.profile.value?.uid || options.effectiveUid.value || '').trim();
    if (!uid) return;
    void options.router.push({ path: '/search', query: { tab: 'feed', pageType: 'user', pageParam: uid } });
  }

  async function toggleFollow() {
    if (!options.profile.value) return;
    if (!authStore.isLoggedIn) {
      authStore.openLoginModal();
      return;
    }
    const uid = options.effectiveUid.value;
    if (!uid || followLoading.value) return;
    // 失败由 store 统一回滚并提示，页面展示跟随 store 自动还原。
    await userRelations.toggle(uid, isFollowedUser.value);
  }

  async function refreshIgnoreStatus() {
    const request = ++ignoreRequest;
    const uid = options.effectiveUid.value;
    const accountUid = String(authStore.user?.uid || '');
    isIgnored.value = null;
    ignoreChecking.value = false;
    if (!profileActionOpen.value || !authStore.isLoggedIn || !accountUid || !uid || uid === accountUid) return;
    ignoreChecking.value = true;
    try {
      const { data } = await CoolapkTauriAPI.getBlockedUsers(accountUid);
      if (request === ignoreRequest) isIgnored.value = data.some(user => user.uid === uid);
    } catch (error) {
      if (request === ignoreRequest) showToast(getErrorMessage(error, '读取屏蔽状态失败'), 'error');
    } finally {
      if (request === ignoreRequest) ignoreChecking.value = false;
    }
  }

  watch([profileActionOpen, options.effectiveUid, () => authStore.isLoggedIn, () => authStore.user?.uid], refreshIgnoreStatus);

  async function toggleBlacklist() {
    const uid = options.effectiveUid.value;
    if (!uid || blacklistLoading.value) return;
    if (!authStore.isLoggedIn) {
      authStore.openLoginModal();
      return;
    }
    if (!options.isBlacklisted.value) {
      const confirmed = await requestConfirmation({
        title: '拉黑用户',
        message: '确定要拉黑该用户吗？',
        confirmText: '拉黑',
        danger: true,
      });
      if (!confirmed) return;
    }
    blacklistLoading.value = true;
    try {
      if (options.isBlacklisted.value) {
        await CoolapkTauriAPI.removeFromBlackList(uid);
        options.isBlacklisted.value = false;
        alert('已取消拉黑该用户');
      } else {
        await CoolapkTauriAPI.addToBlackList(uid);
        options.isBlacklisted.value = true;
        alert('已成功拉黑该用户');
      }
    } catch (err: any) {
      alert(err?.message || '拉黑操作失败，请稍后重试');
    } finally {
      blacklistLoading.value = false;
    }
  }

  async function toggleIgnore() {
    const uid = options.effectiveUid.value;
    if (!uid || ignoreLoading.value || ignoreChecking.value) return;
    const accountUid = String(authStore.user?.uid || '');
    if (!authStore.isLoggedIn || !accountUid) {
      authStore.openLoginModal();
      return;
    }
    if (isIgnored.value === null) {
      await refreshIgnoreStatus();
      return;
    }
    const blocked = !isIgnored.value;
    const isCurrent = () => options.effectiveUid.value === uid && String(authStore.user?.uid || '') === accountUid && authStore.isLoggedIn;
    ignoreLoading.value = true;
    try {
      if (blocked && !await requestConfirmation({
        title: '屏蔽用户',
        message: '确定要屏蔽该用户吗？',
        confirmText: '屏蔽',
        danger: true,
      })) return;
      if (!isCurrent() || !profileActionOpen.value) return;
      await CoolapkTauriAPI.setUserBlocked(uid, blocked, accountUid);
      if (isCurrent()) {
        ignoreRequest++;
        ignoreChecking.value = false;
        isIgnored.value = blocked;
        showToast(blocked ? '已成功屏蔽该用户' : '已取消屏蔽该用户');
      }
    } catch (error) {
      if (isCurrent()) {
        showToast(getErrorMessage(error, '屏蔽操作失败，请稍后重试'), 'error');
        void refreshIgnoreStatus();
      }
    } finally {
      ignoreLoading.value = false;
    }
  }

  function sendMessage() {
    const uid = String(options.profile.value?.uid || options.effectiveUid.value || '').trim();
    if (!uid) {
      showToast('暂时无法获取该用户 UID', 'error');
      return;
    }
    void options.router.push({ path: '/messages', query: { uid, open: String(Date.now()) } });
  }

  async function showUserQr() {
    const uid = options.effectiveUid.value;
    if (!uid || qrLoading.value) return;
    qrLoading.value = true;
    try {
      const res: any = await CoolapkTauriAPI.getUserQrImage(uid);
      const data = res?.data ?? res;
      const image = typeof data === 'string'
        ? data
        : data?.image || data?.imageUrl || data?.image_url || data?.url || '';
      if (!image) throw new Error('接口未返回二维码图片');
      qrImageUrl.value = image;
    } catch (err: any) {
      alert(`获取二维码失败：${err?.message || '请检查网络或登录状态'}`);
    } finally {
      qrLoading.value = false;
    }
  }

  function openProfileMenu() {
    profileActionOpen.value = true;
  }

  function showAvatarPreview() {
    if (options.profile.value) avatarPreviewOpen.value = true;
  }

  function openRelations(relation: 'follow' | 'fans') {
    const uid = options.effectiveUid.value;
    if (uid) void options.router.push(`/user/${uid}/relations/${relation}`);
  }

  async function toggleSpecialFollow() {
    const uid = options.effectiveUid.value;
    if (!uid || relationshipActionLoading.value || !isFollowedUser.value) return;
    if (!authStore.isLoggedIn) {
      authStore.openLoginModal();
      return;
    }
    const next = !isSpecialFollowedUser.value;
    relationshipActionLoading.value = true;
    try {
      // 失败由 store 统一提示并回滚。
      const ok = await userRelations.specialFollow(uid, next);
      if (!ok) return;
      showToast(next ? '已特别关注' : '已取消特别关注');
      profileActionOpen.value = false;
    } finally {
      relationshipActionLoading.value = false;
    }
  }

  async function removeFollower() {
    const uid = options.effectiveUid.value;
    if (!uid || relationshipActionLoading.value) return;
    const confirmed = await requestConfirmation({ title: '移除粉丝', message: '确定移除该用户的粉丝关系吗？', confirmText: '移除', danger: true });
    if (!confirmed) return;
    relationshipActionLoading.value = true;
    try {
      await CoolapkTauriAPI.cancelFollower(uid);
      options.profile.value.isFans = 0;
      profileActionOpen.value = false;
      showToast('已移除粉丝');
    } catch (err: any) {
      alert(err?.message || '移除粉丝失败');
    } finally {
      relationshipActionLoading.value = false;
    }
  }

  function openRemarkDialog() {
    const remarks = Array.isArray(options.profile.value?.userRemarkList) ? options.profile.value.userRemarkList : [];
    const remark = remarks.find((item: any) => String(item?.remarkUid ?? item?.remark_uid ?? '') === String(options.effectiveUid.value));
    remarkName.value = String(options.profile.value?.remarkName || remark?.remarkName || remark?.remark_name || remark?.name || remark?.remark || '').trim();
    profileActionOpen.value = false;
    remarkDialogOpen.value = true;
  }

  async function saveRemark() {
    const uid = options.effectiveUid.value;
    if (!uid || remarkSaving.value) return;
    const accountUid = String(authStore.user?.uid || '').trim();
    remarkSaving.value = true;
    try {
      const nextRemarkName = remarkName.value.trim();
      await CoolapkTauriAPI.updateUserRemark(uid, nextRemarkName);
      options.profile.value.remarkName = nextRemarkName;
      if (accountUid) cacheUserRemark(accountUid, uid, nextRemarkName);
      remarkDialogOpen.value = false;
      showToast('备注已保存');
    } catch (err: unknown) {
      showToast(`备注保存失败：${getErrorMessage(err, '未知错误')}`, 'error');
    } finally {
      remarkSaving.value = false;
    }
  }

  async function copyUserInfo() {
    const uid = options.effectiveUid.value;
    if (!uid) return;
    const text = `${options.profile.value?.username || '酷友'} ${uid}\nhttps://www.coolapk.com/u/${uid}`;
    try {
      await navigator.clipboard.writeText(text);
      showToast('用户信息已复制');
    } catch {
      alert(text);
    }
    profileActionOpen.value = false;
  }

  async function shareUserPage() {
    const uid = options.effectiveUid.value;
    if (!uid) return;
    const link = `https://www.coolapk.com/u/${uid}`;
    if (navigator.share) {
      await navigator.share({ title: options.profile.value?.username || '酷安用户', text: `${options.profile.value?.username || '酷安用户'} 的酷安主页`, url: link }).catch(() => undefined);
    } else {
      await copyUserInfo();
    }
    profileActionOpen.value = false;
  }

  function reportUser() {
    const uid = options.effectiveUid.value;
    if (!uid) return;
    profileActionOpen.value = false;
    void CoolapkTauriAPI.openUrl(`https://m.coolapk.com/mp/do?c=user&m=report&id=${encodeURIComponent(uid)}`);
  }

  function openEquipment() {
    const uid = options.effectiveUid.value;
    if (uid) {
      void CoolapkTauriAPI.openUrl(`https://m.coolapk.com/myDevice/${encodeURIComponent(uid)}`);
    }
  }

  function openGoodsStore() {
    if (options.tabs.value.some((tab) => tab.key === 'goods_store')) options.activeTab.value = 'goods_store';
  }

  async function copyUid() {
    const uid = options.profile.value?.uid;
    if (!uid) return;
    try {
      await navigator.clipboard.writeText(String(uid));
      showToast(`UID ${uid} 已复制`);
    } catch {
      alert(String(uid));
    }
  }

  async function copyAvatarUrl() {
    const url = getAvatarBigUrl(options.profile.value);
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      showToast('头像链接已复制');
    } catch {
      alert(url);
    }
  }

  function openAvatarInBrowser() {
    const url = getAvatarBigUrl(options.profile.value);
    if (url) void CoolapkTauriAPI.openUrl(url);
  }

  async function copyShareLink() {
    const uid = options.effectiveUid.value;
    if (!uid) return;
    const link = `https://www.coolapk.com/u/${uid}`;
    try {
      await navigator.clipboard.writeText(link);
      showToast('主页链接已复制');
    } catch {
      alert(link);
    }
  }

  return {
    qrImageUrl,
    qrLoading,
    profileActionOpen,
    profileDetailsOpen,
    avatarPreviewOpen,
    remarkDialogOpen,
    remarkName,
    remarkSaving,
    relationshipActionLoading,
    isFollowedUser,
    isSpecialFollowedUser,
    followLoading,
    isIgnored,
    blacklistLoading,
    ignoreLoading,
    ignoreChecking,
    ignoreLabel,
    searchUserFeeds,
    toggleFollow,
    refreshIgnoreStatus,
    toggleBlacklist,
    toggleIgnore,
    sendMessage,
    showUserQr,
    openProfileMenu,
    showAvatarPreview,
    openRelations,
    toggleSpecialFollow,
    removeFollower,
    openRemarkDialog,
    saveRemark,
    copyUserInfo,
    shareUserPage,
    reportUser,
    openEquipment,
    openGoodsStore,
    copyUid,
    copyAvatarUrl,
    openAvatarInBrowser,
    copyShareLink,
  };
}
