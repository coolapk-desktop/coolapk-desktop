import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { useSettingsStore } from '../../stores/settings';
import { supportsHapticFeedback, triggerHapticFeedback } from '../haptics';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn().mockResolvedValue(undefined),
  isTauri: vi.fn(() => false),
}));

function mockPlatform(userAgent: string, platform: string, maxTouchPoints: number) {
  const uaSpy = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
  const platformSpy = vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
  const touchDescriptor = Object.getOwnPropertyDescriptor(navigator, 'maxTouchPoints');
  Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: maxTouchPoints });
  return () => {
    uaSpy.mockRestore();
    platformSpy.mockRestore();
    if (touchDescriptor) Object.defineProperty(navigator, 'maxTouchPoints', touchDescriptor);
    else delete (navigator as any).maxTouchPoints;
  };
}

describe('haptics', () => {
  let restorePlatform: (() => void) | null = null;
  const originalVibrate = navigator.vibrate;

  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    vi.clearAllMocks();
    vi.mocked(isTauri).mockReturnValue(false);
    vi.mocked(invoke).mockResolvedValue(undefined);
  });

  afterEach(() => {
    restorePlatform?.();
    restorePlatform = null;
    if (originalVibrate === undefined) delete (navigator as any).vibrate;
    else Object.defineProperty(navigator, 'vibrate', { configurable: true, value: originalVibrate });
  });

  it('桌面端不支持震动反馈，即使开启设置也直接跳过 IPC 与 navigator.vibrate', () => {
    restorePlatform = mockPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Win32', 0);
    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
    vi.mocked(isTauri).mockReturnValue(true);
    useSettingsStore().settings.hapticFeedback = true;

    expect(supportsHapticFeedback()).toBe(false);
    triggerHapticFeedback('medium');
    expect(invoke).not.toHaveBeenCalled();
    expect(vibrate).not.toHaveBeenCalled();
  });

  it('默认关闭时不触发震动，开启后 Android/iOS 原生壳通过 trigger_haptic_feedback 触发对应强度', () => {
    restorePlatform = mockPlatform('Mozilla/5.0 (Linux; Android 16)', 'Linux armv8l', 5);
    vi.mocked(isTauri).mockReturnValue(true);
    const settings = useSettingsStore();

    expect(supportsHapticFeedback()).toBe(true);
    expect(settings.settings.hapticFeedback).toBe(false);
    triggerHapticFeedback('medium');
    expect(invoke).not.toHaveBeenCalled();

    settings.settings.hapticFeedback = true;
    triggerHapticFeedback('medium');
    triggerHapticFeedback('light');
    triggerHapticFeedback('selection');

    expect(invoke).toHaveBeenNthCalledWith(1, 'trigger_haptic_feedback', { style: 'medium' });
    expect(invoke).toHaveBeenNthCalledWith(2, 'trigger_haptic_feedback', { style: 'light' });
    expect(invoke).toHaveBeenNthCalledWith(3, 'trigger_haptic_feedback', { style: 'selection' });
  });

  it('移动端浏览器开启设置后降级调用 navigator.vibrate，缺少 vibrate 接口时判定不支持', () => {
    restorePlatform = mockPlatform('Mozilla/5.0 (Linux; Android 16)', 'Linux armv8l', 5);
    useSettingsStore().settings.hapticFeedback = true;
    delete (navigator as any).vibrate;
    expect(supportsHapticFeedback()).toBe(false);

    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
    expect(supportsHapticFeedback()).toBe(true);

    triggerHapticFeedback('medium');
    triggerHapticFeedback('light');
    triggerHapticFeedback('selection');
    expect(vibrate.mock.calls).toEqual([[15], [10], [8]]);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('设置关闭按钮震动反馈时静默跳过，允许 ignoreSetting 预览一次', () => {
    restorePlatform = mockPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 'iPhone', 5);
    vi.mocked(isTauri).mockReturnValue(true);
    const settings = useSettingsStore();
    expect(settings.settings.hapticFeedback).toBe(false);

    triggerHapticFeedback('medium');
    expect(invoke).not.toHaveBeenCalled();

    triggerHapticFeedback('medium', { ignoreSetting: true });
    expect(invoke).toHaveBeenCalledWith('trigger_haptic_feedback', { style: 'medium' });
  });

  it('底层调用失败或抛出异常时静默兜底，不中断交互', async () => {
    restorePlatform = mockPlatform('Mozilla/5.0 (Linux; Android 16)', 'Linux armv8l', 5);
    useSettingsStore().settings.hapticFeedback = true;
    vi.mocked(isTauri).mockReturnValue(true);
    vi.mocked(invoke).mockRejectedValueOnce(new Error('unavailable'));
    expect(() => triggerHapticFeedback('medium')).not.toThrow();
    await Promise.resolve();

    vi.mocked(isTauri).mockReturnValue(false);
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: vi.fn(() => { throw new Error('blocked'); }),
    });
    expect(() => triggerHapticFeedback('light')).not.toThrow();
  });
});
