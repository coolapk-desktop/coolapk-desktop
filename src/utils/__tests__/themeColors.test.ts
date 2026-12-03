import { describe, expect, it } from 'vitest';
import { buildCustomThemeColors } from '../themeColors';

describe('buildCustomThemeColors', () => {
  it('保留酷安绿、活力蓝、暖橙等品牌主色，并为按钮使用白色文字', () => {
    for (const hex of ['#10b768', '#2f7bff', '#7c5cff', '#f58220']) {
      const light = buildCustomThemeColors(hex, hex, false);
      expect(light.palette.primary).toBe(hex);
      expect(light.action.fill).toBe(hex);
      expect(light.action.text).toBe('#ffffff');
      expect(light.action.hover).not.toBe(hex);
    }
  });

  it('高亮度底色自动切换深色按钮文字，且纯白/纯黑按钮仍有悬停变化', () => {
    const yellow = buildCustomThemeColors('#ffee00', '#ffee00', false);
    expect(yellow.action.text).toBe('#111827');
    expect(yellow.palette.primary).not.toBe('#ffee00');

    const white = buildCustomThemeColors('#ffffff', '#ffffff', false);
    expect(white.action.text).toBe('#111827');
    expect(white.action.hover).not.toBe('#ffffff');
    expect(white.palette.primary).not.toBe('#ffffff');

    const blackDark = buildCustomThemeColors('#000000', '#000000', true);
    expect(blackDark.action.text).toBe('#ffffff');
    expect(blackDark.action.hover).not.toBe('#000000');
    expect(blackDark.palette.primary).not.toBe('#000000');
  });
});
