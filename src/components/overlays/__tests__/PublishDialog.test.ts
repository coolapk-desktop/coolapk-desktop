import { mount, flushPromises } from '@vue/test-utils';
import { nextTick, reactive } from 'vue';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { preparePublishVideo } from '../../../utils/publishVideo';
import PublishDialog from '../PublishDialog.vue';
import { CoolapkTauriAPI } from '../../../api/coolapk';
import { listFullPublishDrafts, saveFullPublishDraft } from '../../../utils/publishDrafts';
import { hasActiveShuzilmDeviceId, shuzilmGuideState } from '../../../utils/shuzilmDeviceGuide';
import { confirmationState, settleConfirmation } from '../../../utils/confirm';

vi.mock('../../../utils/publishVideo', () => ({ preparePublishVideo: vi.fn() }));
const stores = vi.hoisted(() => ({ app: null as any, settings: null as any, auth: null as any }));
vi.mock('../../../stores/app', () => ({ useAppStore: () => stores.app }));
vi.mock('../../../stores/settings', () => ({ useSettingsStore: () => stores.settings }));
vi.mock('../../../stores/auth', () => ({ useAuthStore: () => stores.auth }));
vi.mock('../../../api/coolapk', () => ({ CoolapkTauriAPI: { getDeviceInfo: vi.fn(), createFeed: vi.fn(), checkArticleToFeed: vi.fn(), getEditableFeed: vi.fn(), updateFeed: vi.fn(), uploadPublishVideo: vi.fn(), uploadImage: vi.fn(), searchPublishTopics: vi.fn(async () => ({ code: 200, data: [] })) } }));
// 话题联想在选中后才写「最近参与」，这里用内存实现避免依赖 Tauri store。
vi.mock('../../../utils/tauriStore', () => ({ readTauriStoreValue: vi.fn(async () => []), writeTauriStoreValue: vi.fn(async () => {}) }));
vi.mock('../../../utils/publishDrafts', async (original) => ({ ...await original<any>(), listFullPublishDrafts: vi.fn(async () => []), saveFullPublishDraft: vi.fn(), deleteFullPublishDraft: vi.fn() }));
// 保留真实的 reactive 指引状态，便于断言指引开关对发布页的影响。
vi.mock('../../../utils/shuzilmDeviceGuide', async (original) => ({ ...await original<any>(), openShuzilmGuide: vi.fn(), hasActiveShuzilmDeviceId: vi.fn(async () => false) }));

function mountDialog() {
  return mount(PublishDialog, { global: { stubs: {
    AppDialog: { props: ['isOpen', 'keepContent'], template: '<div v-if="isOpen || keepContent" v-show="isOpen"><slot name="header"/><slot/><slot name="footer"/></div>' },
    AppButton: { props: ['disabled'], template: '<button :disabled="disabled" @click="$emit(\'click\')"><slot/></button>' },
    teleport: true, AppImage: true, PublishTargetPicker: true, PublishTopicPicker: true, PublishTopicRecommendations: { name: 'PublishTopicRecommendations', props: ['nodeType', 'nodeName', 'uid', 'text', 'cursor', 'refresh'], template: '<div/>' }, PublishMentionPicker: true, PublishProductOptions: true, PublishExtras: true,
  } } });
}
async function openDialog() { const wrapper = mountDialog(); stores.app.isPublishOpen = true; await flushPromises(); return wrapper; }
function typeText(wrapper: ReturnType<typeof mountDialog>, text: string) {
  const editor = wrapper.get('[role=textbox]').element;
  editor.textContent = text;
  const range = document.createRange(); range.selectNodeContents(editor); range.collapse(false);
  const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
  return wrapper.get('[role=textbox]').trigger('input', { inputType: 'insertText' });
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(hasActiveShuzilmDeviceId).mockResolvedValue(false);
  stores.app = reactive({ isPublishOpen: false, editFeedTarget: null, closePublish() { this.isPublishOpen = false; } });
  stores.settings = { settings: { publishDeviceSignature: false, deviceFingerprint: { deviceId: 'device' } } };
  stores.auth = reactive({ user: { uid: '123' } });
  vi.mocked(listFullPublishDrafts).mockResolvedValue([]);
  vi.mocked(CoolapkTauriAPI.getDeviceInfo).mockResolvedValue({ code: 200, data: { defaultProfile: { includeDeviceModel: false } } });
});
describe('完整发帖流程', () => {
  it('话题动态跳过其他草稿，发布时携带话题 ID 和类型', async () => {
    const target = { type: 'phone', id: '67', title: '摄影' };
    stores.app.publishTopicContext = { mode: 'feed', target };
    vi.mocked(listFullPublishDrafts).mockResolvedValue([{ id: 'other-draft' }] as any);
    vi.mocked(CoolapkTauriAPI.createFeed).mockResolvedValue({ code: 400, message: '测试停止发送' });
    const wrapper = await openDialog();
    try {
      expect(wrapper.get('[role=textbox]').text()).toBe('#摄影#');
      const submit = wrapper.findAll('button').find(button => button.text() === '立即发布')!;
      expect(submit.attributes('disabled')).toBeDefined();
      await typeText(wrapper, '#摄影# 分享照片');
      await submit.trigger('click');
      await flushPromises();
      expect(CoolapkTauriAPI.createFeed).toHaveBeenCalledWith('#摄影# 分享照片', undefined, undefined, expect.objectContaining({ targetId: '67', targetType: 'phone', largeCover: true }));
    } finally { wrapper.unmount(); }
  });

  it('从话题直接打开图文并预填话题，直接关闭时不保存空草稿', async () => {
    const target = { type: 'tag', id: '67', title: '摄影' };
    stores.app.publishTopicContext = { mode: 'article', target };
    const wrapper = await openDialog();
    try {
      expect(wrapper.findComponent({ name: 'PublishArticleComposer' }).props('modelValue').blocks[0].text).toBe('#摄影# ');
      expect(wrapper.findComponent({ name: 'PublishTargetPicker' }).props('modelValue')).toEqual(target);
      await wrapper.findAll('button').find(button => button.text() === '取消')!.trigger('click');
      await flushPromises();
      expect(stores.app.isPublishOpen).toBe(false);
      expect(saveFullPublishDraft).not.toHaveBeenCalled();
    } finally { wrapper.unmount(); }
  });

  it('服务端判定图文会转为动态时，返回修改保留内容，确认后才发布', async () => {
    stores.auth.isLoggedIn = true;
    vi.mocked(CoolapkTauriAPI.checkArticleToFeed).mockResolvedValue({ code: 200, data: { isArticleToFeed: true } });
    vi.mocked(CoolapkTauriAPI.createFeed).mockResolvedValue({ code: 400, message: '测试停止发送' });
    const wrapper = await openDialog();
    const submit = () => wrapper.findAll('button').find(button => button.text() === '立即发布')!.trigger('click');
    try {
      await wrapper.findAll('button').find(button => button.text() === '图文')!.trigger('click');
      await wrapper.get<HTMLInputElement>('#publish-article-title').setValue('测试图文');
      await wrapper.get<HTMLTextAreaElement>('.article-text-block').setValue('简短正文');
      await submit();
      await flushPromises();
      expect(confirmationState).toMatchObject({ isOpen: true, confirmText: '发布动态', cancelText: '返回修改' });
      expect(CoolapkTauriAPI.createFeed).not.toHaveBeenCalled();
      settleConfirmation(false);
      await flushPromises();
      expect(wrapper.get<HTMLInputElement>('#publish-article-title').element.value).toBe('测试图文');
      expect(wrapper.get<HTMLTextAreaElement>('.article-text-block').element.value).toBe('简短正文');
      await submit();
      await flushPromises();
      settleConfirmation(true);
      await flushPromises();
      expect(CoolapkTauriAPI.checkArticleToFeed).toHaveBeenLastCalledWith(JSON.stringify([{ type: 'top', description: '测试图文', url: '' }, { type: 'text', message: '简短正文' }]), false, '123');
      expect(CoolapkTauriAPI.createFeed).toHaveBeenCalledExactlyOnceWith(JSON.stringify([{ type: 'text', message: '简短正文' }]), undefined, undefined, expect.objectContaining({ htmlArticle: true, messageTitle: '测试图文' }));
    } finally {
      if (confirmationState.isOpen) settleConfirmation(false);
      wrapper.unmount();
    }
  });

  it('等待设备 ID 时连续点击只发布一次，失败后允许重试', async () => {
    const wrapper = await openDialog();
    stores.settings.settings.deviceFingerprint.deviceId = '';
    let resolveDevice!: (value: boolean) => void;
    vi.mocked(hasActiveShuzilmDeviceId).mockReturnValue(new Promise(resolve => { resolveDevice = resolve; }));
    vi.mocked(CoolapkTauriAPI.createFeed).mockResolvedValue({ code: 400, message: '测试停止发送' });
    try {
      await typeText(wrapper, '仅发布一次');
      const submit = wrapper.findAll('button').find(button => button.text() === '立即发布')!;
      await submit.trigger('click');
      await submit.trigger('click');
      expect(hasActiveShuzilmDeviceId).toHaveBeenCalledTimes(1);
      expect(CoolapkTauriAPI.createFeed).not.toHaveBeenCalled();
      resolveDevice(true);
      await flushPromises();
      expect(CoolapkTauriAPI.createFeed).toHaveBeenCalledTimes(1);
      vi.mocked(hasActiveShuzilmDeviceId).mockResolvedValue(true);
      await submit.trigger('click');
      await flushPromises();
      expect(CoolapkTauriAPI.createFeed).toHaveBeenCalledTimes(2);
    } finally { resolveDevice(false); await flushPromises(); wrapper.unmount(); }
  });

  it('iOS WebView 无 randomUUID 时仍可挂载全局发帖组件', () => {
    vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => bytes.fill(0xaa) });
    try {
      const wrapper = mountDialog();
      expect(wrapper.exists()).toBe(true);
      wrapper.unmount();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('收藏表情复用原地址并阻止重复添加，发布时不上传', async () => {
    vi.mocked(CoolapkTauriAPI.createFeed).mockResolvedValue({ code: 400, message: '测试停止发送' });
    const wrapper = await openDialog();
    try {
      await wrapper.get('button[title="插入表情"]').trigger('click');
      const panel = wrapper.findComponent({ name: 'EmojiPanel' });
      const picture = { id: '1', url: 'https://image.coolapk.com/favorite.gif' };
      panel.vm.$emit('picture', picture); await flushPromises();
      panel.vm.$emit('picture', picture); await flushPromises();
      expect(wrapper.findAll('.media-item')).toHaveLength(1);
      expect(panel.props('selectedUrls')).toEqual([picture.url]);
      await typeText(wrapper, '收藏表情');
      await wrapper.findAll('button').find(button => button.text() === '立即发布')!.trigger('click'); await flushPromises();
      expect(CoolapkTauriAPI.uploadImage).not.toHaveBeenCalled();
      expect(CoolapkTauriAPI.createFeed).toHaveBeenCalledWith('收藏表情', picture.url, undefined, expect.any(Object));
    } finally { wrapper.unmount(); }
  });
  it('分类面板的系统 Emoji 作为普通文本加入发布正文', async () => {
    const wrapper = await openDialog();
    try {
      await wrapper.get('button[title="插入表情"]').trigger('click');
      await wrapper.get('[role="tab"][aria-label="系统 Emoji"]').trigger('click');
      await wrapper.get('.emoji-item-btn').trigger('click');
      expect(wrapper.get('[role=textbox]').text()).toBe('😀');
    } finally { wrapper.unmount(); }
  });
  it.each([false, true])('原生设备默认值为 %s 时仍默认附带型号，并允许关闭和保存草稿', async (defaultValue) => {
    vi.mocked(CoolapkTauriAPI.getDeviceInfo).mockResolvedValue({ code: 200, data: { defaultProfile: { includeDeviceModel: defaultValue } } });
    vi.mocked(CoolapkTauriAPI.createFeed).mockResolvedValue({ code: 400, message: '测试停止发送' });
    const wrapper = await openDialog();
    const toggle = wrapper.get('.publish-device-option');
    expect(toggle.attributes('aria-checked')).toBe('true');
    await typeText(wrapper, '型号开关');
    await wrapper.findAll('button').find(button => button.text() === '立即发布')!.trigger('click');
    await flushPromises();
    expect(CoolapkTauriAPI.createFeed).toHaveBeenLastCalledWith('型号开关', undefined, undefined, expect.objectContaining({ includeDeviceModel: true }));
    await toggle.trigger('click');
    await wrapper.findAll('button').find(button => button.text() === '立即发布')!.trigger('click');
    await flushPromises();
    expect(CoolapkTauriAPI.createFeed).toHaveBeenLastCalledWith('型号开关', undefined, undefined, expect.objectContaining({ includeDeviceModel: false }));
    await wrapper.findAll('button').find(button => button.text() === '取消')!.trigger('click');
    await flushPromises();
    expect(saveFullPublishDraft).toHaveBeenLastCalledWith('123', expect.any(String), expect.objectContaining({ extraOptions: expect.objectContaining({ includeDeviceModel: false }) }));
    wrapper.unmount();
  });
  it('输入井号就地展开话题联想，选中即替换正在输入的片段', async () => {
    const wrapper = await openDialog();
    await typeText(wrapper, '内容 #摄');
    // 联想面板挂在正文底部，不再跳转独立话题搜索页。
    const suggestions = wrapper.findComponent({ name: 'PublishTopicSuggestions' });
    expect(suggestions.exists()).toBe(true);
    expect(wrapper.findComponent({ name: 'PublishTopicPicker' }).exists()).toBe(false);
    expect(suggestions.props('query')).toBe('摄');
    suggestions.vm.$emit('select', { id: '1', title: '摄影' });
    await flushPromises();
    expect(wrapper.get('[role=textbox]').text()).toBe('内容 #摄影#');
    expect(wrapper.findComponent({ name: 'PublishTopicSuggestions' }).exists()).toBe(false);
    wrapper.unmount();
  });

  it('查看更多话题后按原来的范围替换片段并保留后文', async () => {
    const wrapper = await openDialog();
    document.body.appendChild(wrapper.element);
    const textbox = wrapper.get('[role=textbox]');
    const editor = textbox.element;
    await typeText(wrapper, '开头 #摄后文');
    const selection = window.getSelection()!;
    selection.collapse(editor.firstChild!, '开头 #摄'.length);
    await textbox.trigger('input', { inputType: 'insertText' });
    wrapper.findComponent({ name: 'PublishTopicSuggestions' }).vm.$emit('more', '摄');
    await nextTick();
    const picker = wrapper.findComponent({ name: 'PublishTopicPicker' });
    expect(picker.props('initialQuery')).toBe('摄');
    selection.collapse(editor.firstChild!, editor.textContent!.length);
    await textbox.trigger('keyup');
    picker.vm.$emit('select', { id: '1', title: '摄影' });
    await nextTick();
    expect(editor.textContent).toBe('开头 #摄影# 后文');
    wrapper.unmount();
  });

  it.each(['提问', '投票'])('%s正文支持就地联想及选择话题', async (mode) => {
    const wrapper = await openDialog();
    await wrapper.findAll('[role=tab]').find(tab => tab.text() === mode)!.trigger('click');
    await typeText(wrapper, '#手机');
    const suggestions = wrapper.findComponent({ name: 'PublishTopicSuggestions' });
    expect(suggestions.props('query')).toBe('手机');
    suggestions.vm.$emit('select', { id: '1', title: '手机摄影' });
    await nextTick();
    expect(wrapper.get('[role=textbox]').text()).toBe('#手机摄影#');
    wrapper.unmount();
  });

  it('话题联想候选项数量跟随可用高度变化', async () => {
    const wrapper = await openDialog();
    await typeText(wrapper, '#手机');
    const suggestions = wrapper.findComponent({ name: 'PublishTopicSuggestions' });
    expect(suggestions.props('maxItems')).toBeGreaterThanOrEqual(3);
    expect(suggestions.props('maxItems')).toBeLessThanOrEqual(8);
    expect(suggestions.props('maxHeight')).toBeGreaterThan(0);
    // 删除井号片段后联想面板收起，不残留候选。
    wrapper.get('[role=textbox]').element.textContent = '#';
    await wrapper.get('[role=textbox]').trigger('input', { inputType: 'deleteContentBackward' });
    expect(wrapper.findComponent({ name: 'PublishTopicSuggestions' }).exists()).toBe(true);
    wrapper.get('[role=textbox]').element.textContent = '没有井号';
    await wrapper.get('[role=textbox]').trigger('input', { inputType: 'deleteContentBackward' });
    expect(wrapper.findComponent({ name: 'PublishTopicSuggestions' }).exists()).toBe(false);
    wrapper.unmount();
  });

  it('联想候选支持键盘上下选择与回车确认', async () => {
    vi.mocked(CoolapkTauriAPI.searchPublishTopics).mockResolvedValue({ code: 200, data: [{ id: '1', title: '摄影', entityType: 'topic' }, { id: '2', title: '摄影器材', entityType: 'topic' }] } as any);
    const wrapper = await openDialog();
    document.body.appendChild(wrapper.element);
    await typeText(wrapper, '#摄');
    await new Promise((resolve) => setTimeout(resolve, 300));
    await flushPromises();
    expect(wrapper.findAll('.topic-suggest-item').map((item) => item.text())).toEqual(['#摄影', '#摄影器材', '#摄新建话题']);
    await wrapper.get('[role=textbox]').trigger('keydown', { key: 'ArrowDown' });
    await wrapper.get('[role=textbox]').trigger('keydown', { key: 'Enter' });
    await flushPromises();
    expect(wrapper.get('[role=textbox]').text()).toBe('#摄影器材#');
    expect(wrapper.findComponent({ name: 'PublishTopicSuggestions' }).exists()).toBe(false);
    wrapper.unmount();
  });

  it('话题是不可分割的整体：结尾井号只在文本里，退格整块移除', async () => {
    const wrapper = await openDialog();
    // 光标定位依赖真实 DOM 选区，jsdom 只对挂载到 document 的节点生效。
    document.body.appendChild(wrapper.element);
    await typeText(wrapper, '#摄影# 后续');
    const chip = wrapper.get('.publish-topic');
    expect(chip.attributes('contenteditable')).toBe('false');
    expect(chip.find('.publish-topic-tail').text()).toBe('#');
    expect(wrapper.get('[role=textbox]').text()).toBe('#摄影# 后续');
    const editor = wrapper.get('[role=textbox]').element;
    const selection = window.getSelection()!;
    const caret = document.createRange();
    caret.setStart(editor.childNodes[1], 0);
    caret.collapse(true);
    selection.removeAllRanges(); selection.addRange(caret);
    await wrapper.get('[role=textbox]').trigger('keydown', { key: 'Backspace' });
    expect(wrapper.find('.publish-topic').exists()).toBe(false);
    expect(editor.textContent).toBe(' 后续');
    wrapper.unmount();
  });

  it('选区只盖住话题一部分时也整块删除，不留纯文本残片', async () => {
    const wrapper = await openDialog();
    document.body.appendChild(wrapper.element);
    await typeText(wrapper, '#摄影# 后续');
    const editor = wrapper.get('[role=textbox]').element;
    const chip = wrapper.get('.publish-topic').element;
    const selection = window.getSelection()!;
    const range = document.createRange();
    range.setStartBefore(chip);
    range.setEnd(editor.childNodes[1], 1);
    selection.removeAllRanges(); selection.addRange(range);
    await wrapper.get('[role=textbox]').trigger('keydown', { key: 'Delete' });
    expect(wrapper.find('.publish-topic').exists()).toBe(false);
    expect(editor.textContent).toBe('后续');
    wrapper.unmount();
  });
  it('发布请求包含板块、子板块、可见范围和附加内容', async () => {
    vi.mocked(CoolapkTauriAPI.createFeed).mockResolvedValue({ code: 400, message: '测试停止发送' });
    const wrapper = await openDialog();
    await typeText(wrapper, '正文');
    wrapper.findComponent({ name: 'PublishTargetPicker' }).vm.$emit('update:modelValue', { id: '7', title: '产品', type: 'product_phone', subTabs: [{ pageName: '1', title: '续航' }] });
    await flushPromises();
    wrapper.findComponent({ name: 'PublishProductOptions' }).vm.$emit('update:modelValue', { subTypeId: '1', subData: '8.5' });
    wrapper.findComponent({ name: 'PublishExtras' }).vm.$emit('update:modelValue', { originalType: 2, dyhId: '9', extraUrl: '/goods/detail?id=8' });
    await wrapper.get('button.publish-visibility').trigger('click');
    await wrapper.findAll('.publish-choice').find(button => button.text().includes('仅自己'))!.trigger('click');
    await wrapper.findAll('button').find((button) => button.text() === '立即发布')!.trigger('click');
    await flushPromises();
    expect(CoolapkTauriAPI.createFeed).toHaveBeenCalledWith('正文', undefined, undefined, expect.objectContaining({ targetType: 'product_phone', targetId: '7', subTypeId: '1', subData: '8.5', visibleStatus: -1, originalType: 2, dyhId: '9', extraUrl: '/goods/detail?id=8' }));
    expect(wrapper.text()).toContain('测试停止发送');
    wrapper.unmount();
  });
  it('设备指引开关后正文与编辑器内容保持一致，并阻止指引期间发布', async () => {
    vi.mocked(CoolapkTauriAPI.createFeed).mockResolvedValue({ code: 400, message: '测试停止发送' });
    const wrapper = await openDialog();
    try {
      const text = '长期草稿正文 #摄影#';
      await typeText(wrapper, text);
      const editor = wrapper.get('[role=textbox]').element;
      // 指引弹窗打开：发布页只是被隐藏，编辑器 DOM 与内容都不能被销毁。
      shuzilmGuideState.visible = true;
      await flushPromises();
      expect(wrapper.get('[role=textbox]').isVisible()).toBe(false);
      expect(wrapper.get('[role=textbox]').element).toBe(editor);
      await wrapper.findAll('button').find(button => button.text() === '立即发布')!.trigger('click');
      await flushPromises();
      expect(CoolapkTauriAPI.createFeed).not.toHaveBeenCalled();
      // 指引关闭后重新可见，编辑器仍是同一个实例且正文完整。
      shuzilmGuideState.visible = false;
      await flushPromises();
      await nextTick();
      expect(wrapper.get('[role=textbox]').element).toBe(editor);
      expect(wrapper.get('[role=textbox]').text()).toBe(text);
      expect(wrapper.get('.publish-topic').text()).toBe('#摄影#');
      // 继续输入后发布的必须是「原文 + 新输入」，而不是旧正文。
      wrapper.get('[role=textbox]').element.textContent = `${text}继续输入`;
      await wrapper.get('[role=textbox]').trigger('input', { inputType: 'insertText' });
      await wrapper.findAll('button').find(button => button.text() === '立即发布')!.trigger('click');
      await flushPromises();
      expect(CoolapkTauriAPI.createFeed).toHaveBeenCalledWith(`${text}继续输入`, undefined, undefined, expect.any(Object));
    } finally { shuzilmGuideState.visible = false; wrapper.unmount(); }
  });
  it('关闭前保存完整状态而非仅保存文字', async () => {
    const wrapper = await openDialog();
    await typeText(wrapper, '草稿正文');
    await wrapper.get('button.publish-visibility').trigger('click');
    await wrapper.findAll('.publish-choice').find(button => button.text().includes('仅自己'))!.trigger('click');
    await wrapper.findAll('button').find((button) => button.text() === '取消')!.trigger('click');
    await flushPromises();
    expect(saveFullPublishDraft).toHaveBeenCalledWith('123', expect.any(String), expect.objectContaining({ text: '草稿正文', visibleStatus: -1, productOptions: {}, images: [] }));
    expect(stores.app.isPublishOpen).toBe(false);
    wrapper.unmount();
  });
  it('切换账号先保存原账号草稿并退出发帖', async () => {
    const wrapper = await openDialog();
    await typeText(wrapper, '原账号草稿');
    stores.auth.user.uid = '456';
    await flushPromises();
    expect(saveFullPublishDraft).toHaveBeenCalledWith('123', expect.any(String), expect.objectContaining({ text: '原账号草稿' }));
    expect(stores.app.isPublishOpen).toBe(false);
    wrapper.unmount();
  });
  it('只设置可见范围的草稿也保留完整选项', async () => {
    const wrapper = await openDialog();
    await wrapper.get('button.publish-visibility').trigger('click');
    await wrapper.findAll('.publish-choice').find(button => button.text().includes('仅自己'))!.trigger('click');
    await wrapper.findAll('button').find(button => button.text() === '取消')!.trigger('click');
    await flushPromises();
    expect(saveFullPublishDraft).toHaveBeenCalledWith('123', expect.any(String), expect.objectContaining({ text: '', visibleStatus: -1 }));
    wrapper.unmount();
  });

  it('正文多个完整话题高亮，草稿仍保存原始井号文本', async () => {
    const wrapper = await openDialog();
    const text = '#手机摄影# 123123#酷安夜话#';
    await typeText(wrapper, text);
    expect(wrapper.findAll('.publish-topic').map(span => span.text())).toEqual(['#手机摄影#', '#酷安夜话#']);
    expect(wrapper.get('[role=textbox]').text()).toBe(text);
    await wrapper.findAll('button').find(button => button.text() === '取消')!.trigger('click');
    await flushPromises();
    expect(saveFullPublishDraft).toHaveBeenCalledWith('123', expect.any(String), expect.objectContaining({ text }));
    wrapper.unmount();
  });
  it('推荐话题插入后立即高亮，发送仍为纯文本', async () => {
    vi.mocked(CoolapkTauriAPI.createFeed).mockResolvedValue({ code: 400, message: '测试停止发送' });
    const wrapper = await openDialog();
    wrapper.findComponent({ name: 'PublishTopicRecommendations' }).vm.$emit('select', '手机摄影');
    await flushPromises();
    expect(wrapper.get('.publish-topic').text()).toBe('#手机摄影#');
    await wrapper.findAll('button').find(button => button.text() === '立即发布')!.trigger('click');
    await flushPromises();
    expect(CoolapkTauriAPI.createFeed).toHaveBeenCalledWith('#手机摄影#', undefined, undefined, expect.any(Object));
    wrapper.unmount();
  });
  it('输入话题后的普通文字不继承高亮，删除闭合井号取消高亮', async () => {
    const wrapper = await openDialog();
    await typeText(wrapper, '#摄影#');
    wrapper.get('.publish-topic').element.textContent = '#摄影#继续输入';
    await wrapper.get('[role=textbox]').trigger('input', { inputType: 'insertText' });
    expect(wrapper.get('.publish-topic').text()).toBe('#摄影#');
    expect(wrapper.get('[role=textbox]').text()).toBe('#摄影#继续输入');
    wrapper.get('.publish-topic').element.textContent = '#摄影';
    await wrapper.get('[role=textbox]').trigger('input', { inputType: 'deleteContentBackward' });
    expect(wrapper.find('.publish-topic').exists()).toBe(false);
    expect(wrapper.get('[role=textbox]').text()).toBe('#摄影继续输入');
    wrapper.unmount();
  });
  it('话题中的 HTML 按文字显示，不创建可执行节点', async () => {
    const wrapper = await openDialog();
    await typeText(wrapper, '#<img src=x onerror=alert(1)>#');
    expect(wrapper.get('.publish-topic').text()).toBe('#<img src=x onerror=alert(1)>#');
    expect(wrapper.find('[onerror]').exists()).toBe(false);
    expect(wrapper.get('[role=textbox]').find('img').exists()).toBe(false);
    wrapper.unmount();
  });

  it('删除话题井号后的重绘保持光标位置', async () => {
    const wrapper = await openDialog();
    if (!document.body) document.documentElement.appendChild(document.createElement('body'));
    document.body.appendChild(wrapper.element);
    await typeText(wrapper, '正文 #摄影# 后续');
    const editor = wrapper.get('[role=textbox]').element;
    const topic = wrapper.get('.publish-topic').element;
    topic.textContent = '#摄影';
    const selection = window.getSelection()!;
    const caret = document.createRange(); caret.setStart(topic.firstChild!, 3); caret.collapse(true);
    selection.removeAllRanges(); selection.addRange(caret);
    await wrapper.get('[role=textbox]').trigger('input', { inputType: 'deleteContentBackward' });
    expect(wrapper.find('.publish-topic').exists()).toBe(false);
    const before = document.createRange(); before.selectNodeContents(editor); before.setEnd(selection.anchorNode!, selection.anchorOffset);
    expect(before.toString()).toBe('正文 #摄影');
    expect(editor.textContent).toBe('正文 #摄影 后续');
    wrapper.unmount();
  });

  it('更多网格提供普通视频入口，视频上传后携带官方媒体信息发布', async () => {
    const file = new File(['video'], 'clip.mp4', { type: 'video/mp4' }), cover = new File(['cover'], 'cover.jpg', { type: 'image/jpeg' });
    vi.mocked(preparePublishVideo).mockResolvedValue({ file, cover, duration: 1000, preview: 'blob:preview', coverPreview: '封面' });
    vi.mocked(CoolapkTauriAPI.uploadPublishVideo).mockResolvedValue({ code: 200, data: { mediaUrl: 'https://video.example/clip.mp4', mediaInfo: '{"mediaType":"video"}' } });
    vi.mocked(CoolapkTauriAPI.createFeed).mockResolvedValue({ code: 400, message: '测试停止发送' });
    const wrapper = await openDialog();
    await wrapper.get('button[title="更多"]').trigger('click');
    expect(wrapper.get('#publish-more-panel').text()).toContain('视频');
    const input = wrapper.get('input[accept*="video/quicktime"]');
    Object.defineProperty(input.element, 'files', { value: [file], configurable: true });
    await input.trigger('change'); await flushPromises();
    expect(wrapper.find('.publish-video-preview').exists()).toBe(true);
    expect(wrapper.get('button[title="添加图片或视频"]').attributes('disabled')).toBeDefined();
    await wrapper.findAll('button').find(button => button.text() === '立即发布')!.trigger('click'); await flushPromises();
    expect(CoolapkTauriAPI.uploadPublishVideo).toHaveBeenCalledWith(expect.any(Uint8Array), 'clip.mp4', expect.any(Uint8Array), 1000);
    expect(CoolapkTauriAPI.createFeed).toHaveBeenCalledWith('', undefined, undefined, expect.objectContaining({ mediaUrl: 'https://video.example/clip.mp4', mediaInfo: '{"mediaType":"video"}' }));
    wrapper.unmount();
  });

  it('图片入口选到视频时按视频动态处理，不再拒绝', async () => {
    const file = new File(['video'], 'clip.mp4', { type: 'video/mp4' }), cover = new File(['cover'], 'cover.jpg', { type: 'image/jpeg' });
    vi.mocked(preparePublishVideo).mockResolvedValue({ file, cover, duration: 1000, preview: 'blob:preview', coverPreview: '封面' });
    const wrapper = await openDialog();
    const input = wrapper.get('input[accept*="image/*"]');
    expect(input.attributes('accept')).toContain('.mp4');
    Object.defineProperty(input.element, 'files', { value: [file], configurable: true });
    await input.trigger('change'); await flushPromises();
    expect(preparePublishVideo).toHaveBeenCalledWith(file);
    expect(wrapper.find('.publish-video-preview').exists()).toBe(true);
    expect(wrapper.text()).not.toContain('只能发动态图片');
    wrapper.unmount();
  });

  it('图片入口选中多个普通视频时提示重新选择且不准备任何视频', async () => {
    const wrapper = await openDialog();
    const input = wrapper.get('input[accept*="image/*"]');
    const files = ['first.mp4', 'second.mov'].map(name => new File(['video'], name, { type: 'video/mp4' }));
    Object.defineProperty(input.element, 'files', { value: files });
    await input.trigger('change');
    await flushPromises();
    expect(wrapper.get('.publish-error-text').text()).toContain('一次只能添加一个视频');
    expect(preparePublishVideo).not.toHaveBeenCalled();
    expect(wrapper.find('.publish-video-preview').exists()).toBe(false);
    wrapper.unmount();
  });

  it('编辑已有动态时拒绝添加普通视频并允许保存正文', async () => {
    const feed = { id: '99', uid: '123', feedType: 'feed', message: '原文' };
    stores.app.editFeedTarget = feed;
    vi.mocked(CoolapkTauriAPI.getEditableFeed).mockResolvedValue({ code: 200, data: feed });
    vi.mocked(CoolapkTauriAPI.updateFeed).mockResolvedValue({ code: 400, message: '测试停止发送' });
    const wrapper = await openDialog();
    expect(wrapper.find('button[title="添加图片"]').exists()).toBe(true);
    const input = wrapper.get('input[accept*="image/*"]');
    Object.defineProperty(input.element, 'files', { value: [new File(['video'], 'clip.mp4', { type: 'video/mp4' })] });
    await input.trigger('change');
    await flushPromises();
    expect(wrapper.get('.publish-error-text').text()).toContain('编辑已有动态时无法添加视频');
    expect(wrapper.find('.publish-video-preview').exists()).toBe(false);
    await typeText(wrapper, '新正文');
    await wrapper.findAll('button').find(button => button.text() === '保存修改')!.trigger('click');
    await flushPromises();
    expect(CoolapkTauriAPI.updateFeed).toHaveBeenCalledWith('99', '新正文', '', undefined, undefined);
    expect(CoolapkTauriAPI.uploadPublishVideo).not.toHaveBeenCalled();
    expect(preparePublishVideo).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('图片只有拖动排序，普通照片不显示实况入口，缺少原始动态文件不能按实况发布', async () => {
    vi.mocked(listFullPublishDrafts).mockResolvedValue([{ id: 'media', title: '图片', updatedAt: 1, state: { text: '正文', images: [{ preview: '第一张', url: 'first', liveIdentifier: 'original-id', liveEnabled: true }, { preview: '第二张', url: 'second' }], target: null, productOptions: {}, visibleStatus: 1, largeCover: false, extraOptions: {}, attachmentTitle: '' } }]);
    const wrapper = await openDialog();
    expect(wrapper.find('button[aria-label="图片前移"]').exists()).toBe(false);
    expect(wrapper.find('button[aria-label="图片后移"]').exists()).toBe(false);
    expect(wrapper.findAll('select[aria-label="实况上传方式"]')).toHaveLength(1);
    const slots = [{ left: 0, right: 100, top: 0, bottom: 100 }, { left: 120, right: 220, top: 0, bottom: 100 }];
    wrapper.findAll('.media-item').forEach((item, index) => Object.defineProperty(item.element, 'getBoundingClientRect', { configurable: true, value: () => slots[index] }));
    const dispatchPointer = (target: HTMLElement | Document, type: string, values: Record<string, number>) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.entries(values).forEach(([key, value]) => Object.defineProperty(event, key, { value }));
      target.dispatchEvent(event);
    };
    dispatchPointer(wrapper.findAll('.media-thumb')[0].element as HTMLElement, 'pointerdown', { pointerId: 1, button: 0, clientX: 50, clientY: 50 });
    dispatchPointer(document, 'pointermove', { pointerId: 1, clientX: 170, clientY: 50 });
    await flushPromises();
    expect(wrapper.findAllComponents({ name: 'AppImage' })[0].attributes('src')).toBe('第二张');
    dispatchPointer(document, 'pointerup', { pointerId: 1 });
    await wrapper.findAll('button').find(button => button.text() === '立即发布')!.trigger('click'); await flushPromises();
    expect(wrapper.text()).toContain('实况照片缺少原始动态文件'); expect(CoolapkTauriAPI.createFeed).not.toHaveBeenCalled();
    await wrapper.get('select[aria-label="实况上传方式"]').setValue('still');
    await wrapper.findAll('button').find(button => button.text() === '取消')!.trigger('click'); await flushPromises();
    expect(saveFullPublishDraft).toHaveBeenCalledWith('123', 'media', expect.objectContaining({ images: [expect.objectContaining({ preview: '第二张' }), expect.objectContaining({ liveEnabled: false })] }));
    wrapper.unmount();
  });

});
