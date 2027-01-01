'use client';

import { useEffect, useSyncExternalStore } from 'react';
import {
  DEFAULT_STYLE, DEFAULT_THEME, styleChoice, themeChoice, type Theme, type ThemeStyle,
} from '../lib/theme-model';

const changed = 'anet-appearance-change';
const mediaQuery = '(prefers-color-scheme: dark)';

function subscribe(listener: () => void) {
  window.addEventListener(changed, listener);
  return () => window.removeEventListener(changed, listener);
}

const root = () => document.documentElement;
const mode = () => themeChoice(root().dataset.themeMode);
const style = () => styleChoice(root().dataset.themeStyle);

export function useTheme() {
  return useSyncExternalStore(subscribe, mode, () => DEFAULT_THEME);
}

export function useThemeStyle() {
  return useSyncExternalStore(subscribe, style, () => DEFAULT_STYLE);
}

// Remember the preference separately from the resolved palette. This keeps
// the sidebar, settings and command palette in sync even with storage blocked.
function paint(preference: Theme, palette: ThemeStyle) {
  const el = root();
  el.dataset.themeMode = preference;
  el.dataset.themeStyle = palette;
  el.dataset.theme = preference === 'system'
    ? (window.matchMedia?.(mediaQuery).matches ?? true) ? 'cyber' : 'light'
    : preference === 'slack' ? 'light' : preference;
  el.dataset.skin = preference === 'slack' ? 'slack' : palette;
  window.dispatchEvent(new Event(changed));
}

export function applyTheme(preference: Theme) {
  try { localStorage.setItem('anet-theme', preference); } catch {}
  paint(preference, style());
}

export function applyThemeStyle(palette: ThemeStyle) {
  try { localStorage.setItem('anet-theme-style', palette); } catch {}
  paint(mode(), palette);
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const restore = () => {
      let preference = DEFAULT_THEME;
      let palette = DEFAULT_STYLE;
      try {
        preference = themeChoice(localStorage.getItem('anet-theme'));
        palette = styleChoice(localStorage.getItem('anet-theme-style'));
      } catch {}
      paint(preference, palette);
    };
    restore();
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === 'anet-theme' || e.key === 'anet-theme-style') restore();
    };
    const onChange = () => {
      if (mode() === 'system') paint('system', style());
    };
    const mq = window.matchMedia?.(mediaQuery);
    window.addEventListener('storage', onStorage);
    if (mq?.addEventListener) mq.addEventListener('change', onChange);
    else mq?.addListener(onChange);
    return () => {
      window.removeEventListener('storage', onStorage);
      if (mq?.removeEventListener) mq.removeEventListener('change', onChange);
      else mq?.removeListener(onChange);
    };
  }, []);
  return <>{children}</>;
}
