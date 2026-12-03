type Rgb = [number, number, number];

function rgb(color: string): Rgb {
  return [1, 3, 5].map(index => Number.parseInt(color.slice(index, index + 2), 16)) as Rgb;
}

function toHex(color: Rgb): string {
  return '#' + color.map(channel => Math.min(255, Math.max(0, channel)).toString(16).padStart(2, '0')).join('');
}

function blend(color: Rgb, target: Rgb, weight: number): Rgb {
  return color.map((channel, index) => Math.round(channel + (target[index] - channel) * weight)) as Rgb;
}

function luminance(color: Rgb): number {
  const [red, green, blue] = color.map(channel => {
    const value = channel / 255;
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  });
  return red * .2126 + green * .7152 + blue * .0722;
}

function perceptualBrightness(color: Rgb): number {
  return color[0] * 0.299 + color[1] * 0.587 + color[2] * 0.114;
}

function contrast(first: Rgb, second: Rgb): number {
  const a = luminance(first), b = luminance(second);
  return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
}

const white: Rgb = [255, 255, 255];
const black: Rgb = [0, 0, 0];

export function buildCustomThemeColors(primary: string, accent: string, dark: boolean) {
  const surface = rgb(dark ? '#1c1e22' : '#ffffff');
  const tint = rgb(accent);
  const textTarget = dark ? white : black;
  // 保留常见高饱和品牌色（如酷安绿、活力蓝、暖橙）本身观感，仅在极浅或极深难以辨认时自动补足对比度。
  const minContrast = dark ? 3.5 : 2.3;
  let readableTint = tint;
  for (let step = 1; contrast(readableTint, surface) < minContrast && step <= 24; step++) {
    readableTint = blend(tint, textTarget, step / 24);
  }
  const fill = rgb(primary);
  // 仅浅黄、浅粉、纯白等高亮度底色切换深色文字，品牌主色按钮保持白色文字。
  const useWhite = perceptualBrightness(fill) <= 186;
  const isNearBlack = luminance(fill) < 0.05;
  const fillTarget = isNearBlack ? white : black;
  const hoverWeight = isNearBlack ? 0.16 : 0.10;
  const activeWeight = isNearBlack ? 0.26 : 0.18;
  return {
    palette: {
      primary: toHex(readableTint),
      hover: toHex(blend(readableTint, dark ? white : black, .10)),
      active: toHex(blend(readableTint, dark ? white : black, .18)),
      soft: toHex(blend(dark ? rgb('#181b1e') : white, readableTint, dark ? .18 : .10)),
      softHover: toHex(blend(dark ? rgb('#181b1e') : white, readableTint, dark ? .26 : .16)),
    },
    action: {
      fill: primary,
      hover: toHex(blend(fill, fillTarget, hoverWeight)),
      active: toHex(blend(fill, fillTarget, activeWeight)),
      text: useWhite ? '#ffffff' : '#111827',
    },
  };
}
