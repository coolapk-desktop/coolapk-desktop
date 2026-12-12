import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import AppContextMenu from '../AppContextMenu.vue';

const mocks = vi.hoisted(() => ({ mobile: true, writeText: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../../api/coolapk', () => ({ CoolapkTauriAPI: {} }));
vi.mock('../../../utils/platform', async original => ({ ...await original<typeof import('../../../utils/platform')>(), isTouchMobilePlatform: () => mocks.mobile }));
vi.mock('vue-router', () => ({ useRoute: () => ({ fullPath: '/' }), useRouter: () => ({ push: vi.fn() }) }));
let text = '第一段文字';
let rect = { left: 24, top: 300, bottom: 380 };
const originalRangeRect = Object.getOwnPropertyDescriptor(Range.prototype, 'getBoundingClientRect');

beforeEach(() => {
  vi.useFakeTimers();
  mocks.mobile = true;
  mocks.writeText.mockClear();
  text = '第一段文字';
  rect = { left: 24, top: 300, bottom: 380 };
  vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
  vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(800);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: mocks.writeText } });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => rect });
  vi.spyOn(window, 'getSelection').mockImplementation(() => ({ toString: () => text, rangeCount: 1, getRangeAt: () => ({ getBoundingClientRect: () => rect }) }) as unknown as Selection);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  if (originalRangeRect) Object.defineProperty(Range.prototype, 'getBoundingClientRect', originalRangeRect);
  else delete (Range.prototype as Partial<Range>).getBoundingClientRect;
});

async function renderMenu() {
  const wrapper = mount(AppContextMenu, { attachTo: document.body });
  const body = document.createElement('p');
  body.textContent = '第一段文字，第二段文字';
  document.body.appendChild(body);
  body.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 330 }));
  await wrapper.vm.$nextTick();
  return { wrapper, body, dispose: () => { wrapper.unmount(); body.remove(); } };
}

it('手机版操作栏优先放在选区上方，上方不足时放在选区下方', async () => {
  const view = await renderMenu();
  try {
    const menu = document.querySelector<HTMLElement>('.app-context-menu')!;
    expect(menu.classList.contains('is-mobile-selection')).toBe(true);
    expect(Number.parseFloat(menu.style.top) + 50).toBeLessThan(rect.top);
    rect = { left: 24, top: 20, bottom: 100 };
    document.dispatchEvent(new Event('selectionchange'));
    await vi.advanceTimersByTimeAsync(150);
    expect(Number.parseFloat(menu.style.top)).toBeGreaterThan(rect.bottom);
    expect(Number.parseFloat(menu.style.left) + Number.parseFloat(menu.style.width)).toBeLessThanOrEqual(382);
  } finally { view.dispose(); }
});

it('拖动手柄时隐藏菜单，松手后跟随新选区且复制最新文本', async () => {
  const view = await renderMenu();
  try {
    const menu = document.querySelector<HTMLElement>('.app-context-menu')!;
    const start = new Event('touchstart', { bubbles: true, cancelable: true });
    Object.defineProperty(start, 'touches', { value: [{ clientX: 24, clientY: 380 }] });
    view.body.dispatchEvent(start);
    await view.wrapper.vm.$nextTick();
    expect(menu.style.display).toBe('none');
    expect(start.defaultPrevented).toBe(false);
    text = '第二段文字';
    rect = { left: 24, top: 500, bottom: 550 };
    document.dispatchEvent(new Event('selectionchange'));
    view.body.dispatchEvent(new Event('scroll', { bubbles: false }));
    await vi.advanceTimersByTimeAsync(500);
    expect(menu.style.display).toBe('none');
    view.body.dispatchEvent(new Event('touchend', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(150);
    expect(menu.style.display).not.toBe('none');
    expect(Number.parseFloat(menu.style.top) + 50).toBeLessThan(500);
    menu.dispatchEvent(new Event('scroll'));
    await view.wrapper.vm.$nextTick();
    expect(document.querySelector('.app-context-menu')).not.toBeNull();
    menu.querySelector<HTMLButtonElement>('button')!.click();
    await flushPromises();
    expect(mocks.writeText).toHaveBeenCalledWith('第二段文字');
  } finally { view.dispose(); }
});

it('取消选区后关闭菜单，桌面右键仍按鼠标位置显示', async () => {
  const view = await renderMenu();
  try {
    text = '';
    document.dispatchEvent(new Event('selectionchange'));
    await vi.advanceTimersByTimeAsync(150);
    expect(document.querySelector('.app-context-menu')).toBeNull();
  } finally { view.dispose(); }
  mocks.mobile = false;
  text = '桌面选区';
  const desktop = await renderMenu();
  try {
    const menu = document.querySelector<HTMLElement>('.app-context-menu')!;
    expect(menu.classList.contains('is-mobile-selection')).toBe(false);
    expect(menu.style.top).toBe('330px');
  } finally { desktop.dispose(); }
});

it('手机选区菜单文案精简为「复制/酷安内搜索/浏览器搜索/复制为 Markdown」', async () => {
  const view = await renderMenu();
  try {
    const labels = Array.from(document.querySelectorAll<HTMLElement>('.app-context-menu .context-menu-item'))
      .map(el => el.textContent?.trim());
    expect(labels).toEqual(['复制', '酷安内搜索', '浏览器搜索', '复制为 Markdown']);
  } finally { view.dispose(); }
});

it.each(['菜单打开前已有选区', '菜单打开后调整选区', '点复制时选区刚更新'])('移动端评论只复制最终选区（%s）', async (timing) => {
  vi.mocked(window.getSelection).mockRestore();
  const selection = window.getSelection()!;
  const wrapper = mount(AppContextMenu, { attachTo: document.body });
  const comment = document.createElement('div');
  comment.dataset.contextKind = 'comment';
  comment.dataset.contextCommentId = '93';
  comment.dataset.commentText = 'v2.4.3 (<a href="https://example.com">查看链接</a> 密码quick)';
  comment.innerHTML = `<div class="comment-text">${comment.dataset.commentText}</div>`;
  document.body.appendChild(comment);
  const body = comment.querySelector('.comment-text')!;
  const textNode = body.lastChild!;
  const start = textNode.textContent!.indexOf('quick');
  try {
    if (timing === '菜单打开前已有选区') selection.setBaseAndExtent(textNode, start, textNode, start + 5);
    if (timing === '菜单打开后调整选区') selection.setBaseAndExtent(textNode, 0, textNode, start + 5);
    body.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await wrapper.vm.$nextTick();
    const menu = document.querySelector('.app-context-menu')!;
    const copyItem = Array.from(menu.querySelectorAll('button')).find(button => button.textContent?.trim() === '复制')!;

    if (timing !== '菜单打开前已有选区') selection.setBaseAndExtent(textNode, start, textNode, start + 5);
    if (timing === '菜单打开后调整选区') document.dispatchEvent(new Event('selectionchange'));
    if (timing === '点复制时选区刚更新') copyItem.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    // 模拟系统在按钮 click 前清除选区。
    selection.removeAllRanges();
    document.dispatchEvent(new Event('selectionchange'));
    copyItem.click();
    expect(mocks.writeText).toHaveBeenCalledExactlyOnceWith('quick');
  } finally {
    selection.removeAllRanges();
    wrapper.unmount();
    comment.remove();
  }
});

it('其他回复有选区时，复制当前评论的纯文本和换行', async () => {
  vi.mocked(window.getSelection).mockRestore();
  const selection = window.getSelection()!;
  const wrapper = mount(AppContextMenu, { attachTo: document.body });
  const comment = document.createElement('div');
  comment.dataset.contextKind = 'comment';
  comment.dataset.contextCommentId = '93';
  comment.dataset.commentText = '第一行<br><a href="https://example.com">查看链接</a> &amp; 密码quick';
  comment.innerHTML = `<div class="comment-text">${comment.dataset.commentText}</div><div data-context-kind="comment">另一条回复</div>`;
  document.body.appendChild(comment);
  try {
    selection.selectAllChildren(comment.lastChild!);
    comment.querySelector('.comment-text')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await wrapper.vm.$nextTick();
    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('.app-context-menu.is-comment-sheet button'));
    buttons.find(button => button.textContent?.trim() === '复制')!.click();
    expect(mocks.writeText).toHaveBeenCalledExactlyOnceWith('第一行\n查看链接 & 密码quick');
  } finally {
    selection.removeAllRanges();
    wrapper.unmount();
    comment.remove();
  }
});

it.each(['菜单打开前', '菜单打开后'])('移动端评论在%s产生选区时，操作栏避开选中文字', async timing => {
  vi.mocked(window.getSelection).mockRestore();
  const selection = window.getSelection()!;
  const wrapper = mount(AppContextMenu, { attachTo: document.body });
  const comment = document.createElement('div');
  comment.dataset.contextKind = 'comment';
  comment.dataset.contextCommentId = '93';
  comment.innerHTML = '<div>这是需要保留可见的选中文字</div>';
  document.body.appendChild(comment);
  const textNode = comment.firstElementChild!.firstChild!;
  try {
    rect = { left: 24, top: 640, bottom: 670 };
    if (timing === '菜单打开前') selection.setBaseAndExtent(textNode, 5, textNode, 10);
    comment.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 650 }));
    await wrapper.vm.$nextTick();
    if (timing === '菜单打开后') {
      expect(document.querySelector('.app-context-menu.is-comment-sheet')).not.toBeNull();
      selection.setBaseAndExtent(textNode, 5, textNode, 10);
      document.dispatchEvent(new Event('selectionchange'));
      await vi.advanceTimersByTimeAsync(150);
    }

    expect(document.querySelector('.comment-menu-backdrop')).toBeNull();
    expect(document.querySelector('.app-context-menu.is-comment-sheet')).toBeNull();
    const menu = document.querySelector<HTMLElement>('.app-context-menu.is-mobile-selection');
    expect(menu).not.toBeNull();
    expect(menu?.textContent).toContain('复制');
    expect(Number.parseFloat(menu!.style.top) + 50).toBeLessThan(rect.top);
  } finally {
    selection.removeAllRanges();
    wrapper.unmount();
    comment.remove();
  }
});
