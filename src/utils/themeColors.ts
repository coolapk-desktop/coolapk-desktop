type Rgb = [number, number, number];

function rgb(color: string): Rgb {
  return [1, 3, 5].map(index => Number.parseInt(color.slice(index, index + 2), 16)) as Rgb;
}

function toHex(color: Rgb): string {
  return '#' + color.map(channel => channel.toString(16).padStart(2, '0')).join('');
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

function contrast(first: Rgb, second: Rgb): number {
  const a = luminance(first), b = luminance(second);
  return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
}

const white: Rgb = [255, 255, 255];
const black: Rgb = [0, 0, 0];

export function buildCustomThemeColors(primary: string, accent: string, dark: boolean) {
  const surface = rgb(dark ? '#212429' : '#dcdcdc');
  const tint = rgb(accent);
  const textTarget = dark ? white : black;
  let readableTint = tint;
  // 链接和次要按钮共用强调色，极浅或极深的输入自动补足文字对比度。
  for (let step = 1; contrast(readableTint, surface) < 4.5 && step <= 20; step++) {
    readableTint = blend(tint, textTarget, step / 20);
  }
  const fill = rgb(primary);
  const useWhite = contrast(fill, white) >= contrast(fill, black);
  const fillTarget = useWhite ? black : white;
  return {
    palette: {
      primary: toHex(readableTint),
      hover: toHex(blend(readableTint, textTarget, .10)),
      active: toHex(blend(readableTint, textTarget, .18)),
      soft: toHex(blend(dark ? rgb('#181b1e') : white, readableTint, .08)),
      softHover: toHex(blend(dark ? rgb('#181b1e') : white, readableTint, .14)),
    },
    action: {
      fill: primary,
      hover: toHex(blend(fill, fillTarget, .10)),
      active: toHex(blend(fill, fillTarget, .18)),
      text: useWhite ? '#ffffff' : '#000000',
    },
  };
}
