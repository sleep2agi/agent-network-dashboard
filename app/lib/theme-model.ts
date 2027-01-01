// Modes keep the existing Dashboard storage contract. A style supplies both
// palettes. Slack has its own light palette and temporarily masks the style.
export const MODES = ['cyber', 'light', 'slack', 'system'] as const;
export const STYLES = {
  'warm-glow': '暖光氛围',
  neutral: '极简中性',
  mist: '冷雾蓝',
  sage: '松烟绿',
  dusk: '石墨紫',
} as const;
export type Theme = typeof MODES[number];
export type ThemeStyle = keyof typeof STYLES;
export const DEFAULT_THEME: Theme = 'system';
export const DEFAULT_STYLE: ThemeStyle = 'warm-glow';

export function themeChoice(value?: string | null): Theme {
  return MODES.find(mode => mode === value) ?? DEFAULT_THEME;
}

export function styleChoice(value?: string | null): ThemeStyle {
  return value && Object.hasOwn(STYLES, value) ? value as ThemeStyle : DEFAULT_STYLE;
}
