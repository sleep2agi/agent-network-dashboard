import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import {
  MARKDOWN_REHYPE_PLUGINS,
  MARKDOWN_REMARK_PLUGINS,
  normalizeMathDelimiters,
} from '../app/lib/markdown-math.ts';

function renderMathMarkdown(raw: string): string {
  const normalized = normalizeMathDelimiters(raw);
  return renderToStaticMarkup(
    createElement(
      ReactMarkdown,
      {
        remarkPlugins: MARKDOWN_REMARK_PLUGINS,
        rehypePlugins: MARKDOWN_REHYPE_PLUGINS,
      },
      normalized,
    ),
  );
}

test('renders \\[...\\] display math as KaTeX display block without wrapping in <pre>', () => {
  const input = 'CAPM model:\n\\[ R_p-R_f=\\alpha+\\beta(R_m-R_f)+\\epsilon \\]\nDone.';
  const html = renderMathMarkdown(input);
  assert.match(html, /class="katex-display"/);
  assert.match(html, /class="katex"/);
  assert.doesNotMatch(html, /<pre>/);
  assert.doesNotMatch(html, /\\\[/);
});

test('renders multiline \\[...\\] and $$...$$ display math', () => {
  const bracketMultiline = '\\[\n\\sum_{i=1}^{n} x_i = S\n\\]';
  const html1 = renderMathMarkdown(bracketMultiline);
  assert.match(html1, /class="katex-display"/);

  const singleLineDollarBlock = '$$ E = mc^2 $$';
  const html2 = renderMathMarkdown(singleLineDollarBlock);
  assert.match(html2, /class="katex-display"/);

  const multiLineDollarBlock = '$$\n\\int_0^1 x^2 \\, dx = \\frac{1}{3}\n$$';
  const html3 = renderMathMarkdown(multiLineDollarBlock);
  assert.match(html3, /class="katex-display"/);
});

test('renders \\(...\\) and guarded inline $...$ as inline KaTeX (not display)', () => {
  const html1 = renderMathMarkdown('Inline \\( \\alpha + \\beta = 1 \\) end.');
  assert.match(html1, /class="katex"/);
  assert.doesNotMatch(html1, /class="katex-display"/);

  const html2 = renderMathMarkdown('Formula $E=mc^2$ and $\\sigma^2$ in text.');
  assert.match(html2, /class="katex"/);
  assert.doesNotMatch(html2, /class="katex-display"/);
});

test('does not break ordinary currency amounts or shell variables', () => {
  const cases = [
    '价格从 $100 涨到 $200，预算 $500。',
    'Plan costs $20/month or $200/year for each seat.',
    'Subtotal is $12.50 and tax is $1.25.',
    'Run echo $HOME and $PATH in shell.',
    'Escaped \\$x+1\\$ stays literal.',
  ];
  for (const text of cases) {
    const html = renderMathMarkdown(text);
    assert.doesNotMatch(html, /class="katex"/, `unexpected katex for: ${text}`);
  }
});

test('preserves LaTeX syntax verbatim inside inline code and fenced code blocks', () => {
  const input = [
    'Inline `\\[ R_p - R_f = \\alpha \\]` and `\\(x^2\\)` and `$$a+b$$`.',
    '',
    '```tex',
    '\\[ R_p - R_f = \\alpha + \\beta (R_m - R_f) \\]',
    '\\( \\sigma^2 \\)',
    '$$ a^2 + b^2 = c^2 $$',
    '```',
    '',
    '~~~markdown',
    '\\[ y = mx + b \\]',
    '~~~',
  ].join('\n');

  const html = renderMathMarkdown(input);
  assert.doesNotMatch(html, /class="katex"/);
  assert.match(html, /<code>\\\[ R_p - R_f = \\alpha \\\]<\/code>/);
  assert.match(html, /<pre><code class="language-tex">/);
});

test('falls back safely on malformed LaTeX and blocks unsafe KaTeX/HTML injection', () => {
  const malformed = renderMathMarkdown('\\[ \\nonexistentcmd{1} + \\frac{1}{2 \\]');
  assert.ok(malformed.length > 0);
  assert.match(malformed, /katex-error|nonexistentcmd/);

  const xssAttempt = renderMathMarkdown('\\[ \\href{javascript:alert(1)}{click} \\]\n<script>alert(1)</script>');
  assert.doesNotMatch(xssAttempt, /<a\b|href=/i);
  assert.doesNotMatch(xssAttempt, /<script>/i);
});

test('keeps GFM table source offsets accurate when math appears before a table', () => {
  const tableMd = '| Metric | Value |\n| --- | --- |\n| Alpha | 1.2% |';
  const raw = `Model:\n\\[ R_p-R_f=\\alpha+\\beta(R_m-R_f)+\\epsilon \\]\n\n${tableMd}`;
  const normalized = normalizeMathDelimiters(raw);
  const start = normalized.indexOf('| Metric |');
  assert.ok(start > 0);
  assert.equal(normalized.slice(start), tableMd);
});

test('TaskChatPanel, CommentMarkdown, layout.tsx, and globals.css wire math rendering and overflow rules', () => {
  const root = process.cwd();
  const panel = readFileSync(join(root, 'app/components/TaskChatPanel.tsx'), 'utf8');
  const comment = readFileSync(join(root, 'app/components/CommentMarkdown.tsx'), 'utf8');
  const layout = readFileSync(join(root, 'app/layout.tsx'), 'utf8');
  const css = readFileSync(join(root, 'app/globals.css'), 'utf8');

  assert.match(panel, /normalizeMathDelimiters/);
  assert.match(panel, /MARKDOWN_REHYPE_PLUGINS/);
  assert.match(comment, /normalizeMathDelimiters/);
  assert.match(comment, /MARKDOWN_REHYPE_PLUGINS/);
  assert.match(layout, /katex\/dist\/katex\.min\.css/);
  assert.match(css, /\.katex-display\s*\{[^}]*overflow-x:\s*auto/);
});

test('quoted display math renders once without adding a blockquote level', () => {
  for (const input of ['> \\[x+1\\]', '> $$x+1$$', '> \\[\n> x+1\n> \\]']) {
    const html = renderMathMarkdown(input);
    assert.equal(html.match(/<blockquote>/g)?.length, 1, input);
    assert.equal(html.match(/class="katex-display"/g)?.length, 1, input);
    assert.equal(html.match(/<math\b/g)?.length, 1, input);
  }
});
