import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MODES, STYLES, styleChoice, themeChoice } from '../app/lib/theme-model.ts';

const css = readFileSync(new URL('../app/themes.css', import.meta.url), 'utf8');

function luminance(hex: string) {
  assert.match(hex, /^#[\da-f]{6}$/i);
  const [r, g, b] = [1, 3, 5].map(i => {
    const value = parseInt(hex.slice(i, i + 2), 16) / 255;
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  });
  return .2126 * r + .7152 * g + .0722 * b;
}

test('preferences preserve supported modes and reject malformed browser storage', () => {
  for (const value of MODES) assert.equal(themeChoice(value), value);
  for (const style of Object.keys(STYLES)) assert.equal(styleChoice(style), style);
  for (const raw of [null, undefined, '', 'invalid', 'toString', '__proto__']) {
    assert.equal(themeChoice(raw), 'system');
    assert.equal(styleChoice(raw), 'warm-glow');
  }
});

// Cover the actual chat, selected row, toolbar and navigation surfaces in
// addition to the repository-wide check of the original base palettes.
for (const style of Object.keys(STYLES)) {
  for (const mode of ['light', 'cyber']) {
    test(`${style} / ${mode} keeps controls and small text at 4.5:1`, () => {
      const selector = `:root[data-theme="${mode}"][data-skin="${style}"]`;
      const start = css.indexOf(selector);
      assert.ok(start >= 0);
      const declarations = css.slice(start, css.indexOf('}', start));
      assert.ok(declarations.includes(`[data-swatch="${style}"]`));
      const palette = Object.fromEntries(
        Array.from(declarations.matchAll(/--([\w-]+):\s*(#[\da-f]{6});/gi), match => [match[1], luminance(match[2])]),
      );
      function check(fg: string, bg: string) {
        const l1 = palette[fg], l2 = palette[bg];
        const ratio = (Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05);
        assert.ok(ratio >= 4.5, `${fg} over ${bg} = ${ratio.toFixed(2)}`);
      }
      check('accent-fg', 'accent');
      for (const bg of ['bg', 'bg-secondary', 'bg-elevated', 'col-nav', 'col-list', 'col-inset',
        'row-hover', 'rail-active', 'tonal-bg', 'bubble-out', 'menu-bg']) {
        for (const fg of ['fg', 'fg-muted', 'fg-dim', 'accent-text']) check(fg, bg);
      }
    });
  }
}
