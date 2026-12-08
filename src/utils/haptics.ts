import { invoke, isTauri } from '@tauri-apps/api/core';
import { getActivePinia } from 'pinia';
import { useSettingsStore } from '../stores/settings';
import { isTouchMobilePlatform } from './platform';

export type HapticFeedbackStyle = 'medium' | 'light' | 'selection';

const WEB_VIBRATION_MS: Record<HapticFeedbackStyle, number> = {
  medium: 15,
  light: 10,
  selection: 8,
};

/**
 * 当前设备是否支持并应触发触感震动反馈：
 * 仅在移动端触摸平台（Android / iOS / iPadOS）生效，桌面端始终静默跳过。
 */
export function supportsHapticFeedback(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (!isTouchMobilePlatform()) return false;
  if (isTauri()) return true;
  return typeof navigator.vibrate === 'function';
}

function isHapticFeedbackEnabled(): boolean {
  const pinia = getActivePinia();
  if (!pinia) return false;
  try {
    return useSettingsStore(pinia).settings.hapticFeedback === true;
  } catch {
    return false;
  }
}

/**
 * 触发一次轻量触感震动反馈（异步非阻塞，绝不抛出异常影响按钮主逻辑）。
 * - Android / iOS 原生壳：调用系统触感反馈（Android View.performHapticFeedback / iOS UIFeedbackGenerator）。
 * - 移动端浏览器 / Web 访问：降级调用 navigator.vibrate。
 * - 桌面端或用户在设置中关闭“按钮震动反馈”时直接跳过。
 */
export function triggerHapticFeedback(
  style: HapticFeedbackStyle = 'medium',
  options?: { ignoreSetting?: boolean },
): void {
  if (!options?.ignoreSetting && !isHapticFeedbackEnabled()) return;
  if (!supportsHapticFeedback()) return;

  if (isTauri()) {
    void invoke('trigger_haptic_feedback', { style }).catch(() => {});
    return;
  }

  try {
    navigator.vibrate?.(WEB_VIBRATION_MS[style]);
  } catch {
    // 浏览器在缺少用户手势上下文时可能拒绝震动，静默忽略。
  }
}
