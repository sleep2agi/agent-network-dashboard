import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const css = readFileSync(new URL('../globals.css', import.meta.url), 'utf8');

function luminance(hex: string) {
  const [r, g, b] = hex.slice(1).match(/../g)!.map(pair => {
    const v = parseInt(pair, 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

for (const [theme, success] of [['light', '#047857'], ['cyber', '#22c55e']]) {
  test(`${theme}: usage ring graphics and text contrast on the card`, () => {
    const selector = `[data-theme="${theme}"]`;
    const blocks = css.split(`${selector} {`).slice(1).map(s => s.split('}')[0]);
    const colors = new Map([...blocks.join('\n').matchAll(/(--[\w-]+):\s*(#[\da-f]{6});/gi)]
      .map(m => [m[1], m[2]] as const));
    const ring = theme === 'light' ? `${selector} .tok-usage-ring` : '.tok-usage-ring';
    const mark = css.split(`${ring} {`)[1]?.match(/^\s*--tok-cache-mark:\s*var\((--[\w-]+)\)/)?.[1];
    assert.ok(mark, `Missing cache color for ${theme}`);
    assert.equal(colors.get('--success'), success);
    const bg = luminance(colors.get('--bg-secondary')!);
    for (const token of [mark, '--info', '--warning', '--fg', '--fg-muted']) {
      const fg = luminance(colors.get(token)!);
      const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
      assert.ok(ratio >= (token.startsWith('--fg') ? 4.5 : 3), `${token}: ${ratio}:1`);
    }
  });
}
