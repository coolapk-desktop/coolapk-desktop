import { flushPromises, mount } from '@vue/test-utils';
import { invoke } from '@tauri-apps/api/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ImageFallbackStats from '../ImageFallbackStats.vue';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
const read = vi.mocked(invoke);
const empty = {
  primarySuccess: 0, backupStarted: 0, backupActive: 0, backupWon: 0,
  backupFailed: 0, backupCancelled: 0, winningTotalMs: 0, lastWinAtMs: null,
};

describe('CDN 实时统计', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    read.mockReset().mockResolvedValue(empty);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('区分触发、实际接管和取消，只对接管样本计算平均耗时', async () => {
    const wrapper = mount(ImageFallbackStats, { props: { enabled: true } });
    try {
      await flushPromises();
      expect(read).toHaveBeenCalledWith('get_image_fallback_stats');
      expect(wrapper.text()).toContain('备用待命');
      expect(wrapper.findAll('dd').map(item => item.text()).slice(-2)).toEqual(['—', '—']);
      read.mockResolvedValue({
        primarySuccess: 8, backupStarted: 7, backupActive: 1, backupWon: 2, backupFailed: 1,
        backupCancelled: 3, winningTotalMs: 301, lastWinAtMs: new Date(2026, 11, 30, 14, 23, 15).getTime(),
      });
      await vi.advanceTimersByTimeAsync(1000);
      const values = wrapper.findAll('dd').map(item => item.text());
      expect(values.slice(0, 7)).toEqual(['8', '7', '2', '1', '1', '3', '151 ms']);
      expect(values[7]).toContain('14:23:15');
      expect(wrapper.text()).toContain('正在尝试备用节点');
      await wrapper.setProps({ enabled: false });
      expect(wrapper.text()).toContain('备用未启用');
    } finally { wrapper.unmount(); }
    await vi.advanceTimersByTimeAsync(2000);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('隐藏后暂停，恢复可见时立即读取，失败后可以恢复', async () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    read.mockRejectedValueOnce(new Error('unavailable'));
    const wrapper = mount(ImageFallbackStats, { props: { enabled: true } });
    try {
      await vi.advanceTimersByTimeAsync(2000);
      expect(read).not.toHaveBeenCalled();
      hidden.mockReturnValue(false);
      document.dispatchEvent(new Event('visibilitychange'));
      await flushPromises();
      expect(wrapper.text()).toContain('暂时无法读取统计');
      await vi.advanceTimersByTimeAsync(1000);
      expect(wrapper.text()).toContain('备用待命');
      hidden.mockReturnValue(true);
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(2000);
      expect(read).toHaveBeenCalledTimes(2);
    } finally { wrapper.unmount(); }
  });

  it('上一次读取未完成时不重复请求', async () => {
    let resolve!: (snapshot: typeof empty) => void;
    read.mockReturnValueOnce(new Promise<typeof empty>(done => { resolve = done; }));
    const wrapper = mount(ImageFallbackStats, { props: { enabled: true } });
    try {
      await vi.advanceTimersByTimeAsync(3000);
      expect(read).toHaveBeenCalledTimes(1);
      resolve(empty);
      await flushPromises();
      await vi.advanceTimersByTimeAsync(1000);
      expect(read).toHaveBeenCalledTimes(2);
    } finally { wrapper.unmount(); }
  });
});
