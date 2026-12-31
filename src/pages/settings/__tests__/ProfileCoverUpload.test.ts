import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProfileSettingsPage from '../ProfileSettingsPage.vue';
import { useAuthStore } from '../../../stores/auth';

const coolapkMocks = vi.hoisted(() => ({
  getUserProfile: vi.fn(async () => ({
    data: {
      userInfo: {
        uid: '42',
        username: 'tester',
        cover: 'http://avatar.coolapk.com/images/cover_9.jpg',
      },
    },
  })),
  getUserCoverLibrary: vi.fn(async () => ({
    code: 200,
    data: [
      { isCustom: 0, url: 'http://avatar.coolapk.com/images/cover_9.jpg' },
    ],
  })),
  uploadImage: vi.fn(),
  updateUserCover: vi.fn(async () => ({ code: 200, data: 'ok' })),
  persistCurrentAccount: vi.fn(async () => undefined),
  getDeviceInfo: vi.fn(async () => ({ data: {} })),
}));

const toastMocks = vi.hoisted(() => ({
  showToast: vi.fn(),
}));

vi.mock('../../../api/coolapk', () => ({ CoolapkTauriAPI: coolapkMocks }));
vi.mock('../../../utils/toast', () => toastMocks);
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => undefined), isTauri: vi.fn(() => false) }));

function mountPage() {
  const pinia = createPinia();
  setActivePinia(pinia);
  const auth = useAuthStore(pinia);
  auth.user = { uid: '42', username: 'tester', userAvatar: '' };
  auth.isLoggedIn = true;
  const wrapper = mount(ProfileSettingsPage, {
    global: {
      plugins: [pinia],
      stubs: {
        AppImage: { props: ['src'], template: '<img class="stub-app-image" :src="src" />' },
      },
    },
    attachTo: document.body,
  });
  return { wrapper, auth };
}

function createFakeFile(name = 'cover.png', type = 'image/png', bytes = new Uint8Array([137, 80, 78, 71])) {
  const file = new File([bytes], name, { type });
  Object.defineProperty(file, 'arrayBuffer', {
    value: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  });
  return file;
}

describe('个人信息页自定义背景图上传', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('自定义上传背景图成功后使用返回的 avatar 桶地址更新并关闭弹窗', async () => {
    const uploadedUrl = 'http://avatar.coolapk.com/cover/2026/1231/42_test.png';
    coolapkMocks.uploadImage.mockResolvedValueOnce({ code: 200, data: uploadedUrl });
    const { wrapper, auth } = mountPage();
    await flushPromises();

    // 打开背景图库弹窗
    const replaceButton = wrapper.get('.profile-cover-row button');
    await replaceButton.trigger('click');
    await flushPromises();
    expect(document.body.querySelector('.cover-library-sections')).not.toBeNull();

    // 触发文件选择上传自定义背景图
    const fileInput = wrapper.get('.profile-cover-row input[type="file"]').element as HTMLInputElement;
    Object.defineProperty(fileInput, 'files', { value: [createFakeFile()], configurable: true });
    fileInput.dispatchEvent(new Event('change'));
    await flushPromises();

    expect(coolapkMocks.uploadImage).toHaveBeenCalledWith(
      expect.any(Uint8Array),
      'cover.png',
      'image/png',
      'cover',
    );
    expect(coolapkMocks.updateUserCover).toHaveBeenCalledWith(uploadedUrl, '42');
    expect(wrapper.get('.profile-cover-row .stub-app-image').attributes('src')).toBe(uploadedUrl);
    expect(auth.user?.cover).toBe(uploadedUrl);
    expect(document.body.querySelector('.cover-library-sections')).toBeNull();
    expect(toastMocks.showToast).toHaveBeenCalledWith('个人主页背景图已更新');
    wrapper.unmount();
  });

  it('背景图更新失败时提示错误信息且不覆盖当前背景图', async () => {
    coolapkMocks.uploadImage.mockResolvedValueOnce({
      code: 200,
      data: 'http://avatar.coolapk.com/cover/2026/1231/42_bad.png',
    });
    coolapkMocks.updateUserCover.mockRejectedValueOnce(new Error('图片不存在'));
    const { wrapper } = mountPage();
    await flushPromises();

    const fileInput = wrapper.get('.profile-cover-row input[type="file"]').element as HTMLInputElement;
    Object.defineProperty(fileInput, 'files', { value: [createFakeFile()], configurable: true });
    fileInput.dispatchEvent(new Event('change'));
    await flushPromises();

    expect(toastMocks.showToast).toHaveBeenCalledWith('背景图更新失败：图片不存在', 'error');
    expect(wrapper.get('.profile-cover-row .stub-app-image').attributes('src')).toBe(
      'http://avatar.coolapk.com/images/cover_9.jpg',
    );
    wrapper.unmount();
  });
});
