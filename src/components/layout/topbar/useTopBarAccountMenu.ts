import { onUnmounted, ref } from 'vue';
import type { Router } from 'vue-router';
import { CoolapkTauriAPI } from '../../../api/coolapk';
import { useAuthStore } from '../../../stores/auth';
import type { SidebarPreview } from '../sidebarPreview';

export function formatNum(n?: number): string {
  if (!n) return '0';
  if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + '万';
  return String(n);
}

export function getExpCurrent(u: any): number {
  if (!u) return 0;
  return Number(u.exp ?? u.experience ?? u.userExperience ?? 0);
}

export function getExpMax(u: any): number {
  if (!u) return 100;
  const level = Number(u.level || 1);
  const max = Number(u.maxExp ?? u.nextLevelExperience ?? u.next_level_experience ?? 0);
  if (max > 0) return max;
  const levelMap = [0, 50, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];
  return levelMap[level] || (level * 100);
}

export function getExpPercent(u: any): number {
  const current = getExpCurrent(u);
  const max = getExpMax(u);
  if (max <= 0) return 0;
  const pct = Math.round((current / max) * 100);
  return Math.min(100, Math.max(0, pct));
}

export interface UseTopBarAccountMenuOptions {
  router: Router;
  sidebarMode: () => boolean;
  getSidebarPanel: (key: SidebarPreview) => HTMLElement | undefined;
}

export function useTopBarAccountMenu(options: UseTopBarAccountMenuOptions) {
  const authStore = useAuthStore();
  const isPopoverVisible = ref(false);
  const profileTrigger = ref<HTMLButtonElement | null>(null);
  let popoverHideTimer: ReturnType<typeof setTimeout> | undefined;

  async function fetchUserDetailStats() {
    if (!authStore.isLoggedIn || !authStore.user?.uid) return;
    try {
      const requestUid = authStore.user.uid;
      const res: any = await CoolapkTauriAPI.getPublicUserSpace(String(requestUid));
      if (!authStore.isLoggedIn || authStore.user?.uid !== requestUid) return;
      const data = res?.data || res || {};
      authStore.updateProfileStats({
        ...data,
        ...(data.userInfo || {}),
      });
    } catch (e) {
      console.warn('获取用户详细统计数据失败:', e);
    }
  }

  function handleMouseEnter() {
    if (popoverHideTimer) clearTimeout(popoverHideTimer);
    isPopoverVisible.value = true;
    void fetchUserDetailStats();
  }

  function handleMouseLeave() {
    if (popoverHideTimer) clearTimeout(popoverHideTimer);
    popoverHideTimer = setTimeout(() => {
      if (options.sidebarMode() && options.getSidebarPanel('account')?.contains(document.activeElement)) return;
      if (profileTrigger.value?.parentElement?.contains(document.activeElement)) return;
      isPopoverVisible.value = false;
    }, 220);
  }

  function handleUserClick() {
    if (authStore.isLoggedIn) {
      options.router.push('/user/me');
    } else {
      authStore.openLoginModal();
    }
  }

  function handleProfileTrigger(event: MouseEvent) {
    // 键盘和辅助技术激活按钮时可以展开账号浮层，再用 Tab 访问其中的操作。
    if (event.detail === 0 || authStore.isWebDemo) {
      if (isPopoverVisible.value) isPopoverVisible.value = false;
      else handleMouseEnter();
      return;
    }
    isPopoverVisible.value = false;
    handleUserClick();
  }

  function handleProfileFocusOut(event: FocusEvent) {
    const wrapper = event.currentTarget as HTMLElement;
    if (!(event.relatedTarget instanceof Node) || !wrapper.contains(event.relatedTarget)) {
      isPopoverVisible.value = false;
    }
  }

  function closeProfileFromKeyboard(event: KeyboardEvent) {
    if (!isPopoverVisible.value) return;
    event.preventDefault();
    event.stopPropagation();
    isPopoverVisible.value = false;
    profileTrigger.value?.focus();
  }

  function handleMenuClick(path: string) {
    isPopoverVisible.value = false;
    options.router.push(path);
  }

  function handleGuestLogin() {
    isPopoverVisible.value = false;
    authStore.openLoginModal();
  }

  function handleLogout() {
    isPopoverVisible.value = false;
    authStore.logout();
  }

  onUnmounted(() => {
    if (popoverHideTimer) clearTimeout(popoverHideTimer);
  });

  return {
    isPopoverVisible,
    profileTrigger,
    formatNum,
    getExpCurrent,
    getExpMax,
    getExpPercent,
    handleMouseEnter,
    handleMouseLeave,
    handleProfileTrigger,
    handleProfileFocusOut,
    closeProfileFromKeyboard,
    handleMenuClick,
    handleGuestLogin,
    handleLogout,
  };
}
