import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import type { PluggableList } from 'unified';

/**
 * Shared remark/rehype pipeline for Dashboard Markdown renderers
 * (TaskChatPanel & CommentMarkdown).
 *
 * Security & resilience choices:
 * - `singleDollarTextMath: false`: remark-math itself only parses `$$...$$`,
 *   while `normalizeMathDelimiters` explicitly promotes safe LaTeX delimiters
 *   (`\[...\]`, `\(...\)`, and guarded inline `$...$`) outside code spans/blocks.
 *   This guarantees currency amounts like `$100 to $200` are never misparsed.
 * - `trust: false`: blocks `\href{javascript:...}`, `\htmlStyle`, etc.
 * - `throwOnError: false` & `strict: 'ignore'`: malformed LaTeX degrades
 *   gracefully to readable text without crashing the message bubble.
 * - `maxExpand` / `maxSize`: bounds macro expansion and layout size against DoS.
 */
export const MARKDOWN_MATH_REMARK_PLUGINS: PluggableList = [
  [remarkMath, { singleDollarTextMath: false }],
];

export const MARKDOWN_REMARK_PLUGINS: PluggableList = [
  remarkGfm,
  ...MARKDOWN_MATH_REMARK_PLUGINS,
];

export const MARKDOWN_REHYPE_PLUGINS: PluggableList = [
  [
    rehypeKatex,
    {
      throwOnError: false,
      strict: 'ignore',
      trust: false,
      maxExpand: 1000,
      maxSize: 10,
    },
  ],
];

const CJK_RE = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/;
const CURRENCY_PROSE_RE = /\b(?:to|and|or|per|for|of|in|at|from|by|month|mo|year|yr|usd|each|total|about|around)\b/i;
const MATH_SIGNAL_RE = /[\\_^=<>+*{}()[\]|]/;
const SINGLE_VAR_RE = /^[A-Za-z]$/;

function isEscaped(src: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && src[i] === '\\'; i--) {
    backslashes++;
  }
  return backslashes % 2 === 1;
}

function isLikelyInlineMath(inner: string): boolean {
  if (!inner || inner.length > 500) return false;
  if (inner.includes('\n')) return false;
  if (CJK_RE.test(inner)) return false;

  const trimmed = inner.trim();
  if (!trimmed) return false;

  // Guard against currency ranges like "$100 to $200" or "$12.50 / $20.00".
  if (/^\d/.test(trimmed)) {
    if (CURRENCY_PROSE_RE.test(trimmed)) return false;
    if (!/[\\_^=<>+*{}]/.test(trimmed)) return false;
  }

  // Guard against shell env vars or prose phrases between two dollar signs,
  // e.g. "echo $HOME and $PATH" -> "HOME and ".
  if (CURRENCY_PROSE_RE.test(trimmed) && !trimmed.includes('\\')) {
    return false;
  }

  if (SINGLE_VAR_RE.test(trimmed)) return true;
  if (MATH_SIGNAL_RE.test(trimmed)) return true;
  // Allow simple hyphenated math expressions like "a - b" without prose words.
  if (/^[A-Za-z0-9\s.,'/-]+$/.test(trimmed) && /\s-\s|[A-Za-z]-[A-Za-z]/.test(trimmed)) {
    return true;
  }

  return false;
}

function isBlockquotePrefix(prefix: string): string | null {
  const m = prefix.match(/^(\s*(?:>\s*)+)$/);
  return m ? m[1] : null;
}

function formatDisplayMath(inner: string, linePrefix: string, atLineStart: boolean, followedByNewline: boolean): string {
  const bq = isBlockquotePrefix(linePrefix) ?? '';
  const body = inner.trim();
  const bodyLines = body.split('\n').map(line => (bq ? `${bq}${line.replace(/^\s*(?:>\s*)+/, '')}` : line));
  const leading = atLineStart ? '' : '\n';
  const trailing = followedByNewline ? '' : '\n';
  // The scanner already emitted the first line’s quote prefix.
  return `${leading}$$\n${bodyLines.join('\n')}\n${bq}$$${trailing}`;
}

function transformPlainSegment(segment: string): string {
  let out = '';
  let i = 0;
  const len = segment.length;

  while (i < len) {
    // 1. Display math: \[ ... \]
    if (segment[i] === '\\' && segment[i + 1] === '[' && !isEscaped(segment, i)) {
      let end = -1;
      for (let j = i + 2; j < len - 1; j++) {
        if (segment[j] === '\\' && segment[j + 1] === ']' && !isEscaped(segment, j)) {
          end = j;
          break;
        }
      }
      if (end !== -1) {
        const inner = segment.slice(i + 2, end);
        if (inner.trim().length > 0) {
          const lastNl = out.lastIndexOf('\n');
          const linePrefix = out.slice(lastNl + 1);
          const atLineStart = linePrefix.trim().length === 0 || isBlockquotePrefix(linePrefix) !== null;
          const afterIndex = end + 2;
          const followedByNewline = afterIndex >= len || segment[afterIndex] === '\n' || (segment[afterIndex] === '\r' && segment[afterIndex + 1] === '\n');
          out += formatDisplayMath(inner, atLineStart ? linePrefix : '', atLineStart, followedByNewline);
          i = afterIndex;
          continue;
        }
      }
    }

    // 2. Inline math: \( ... \)
    if (segment[i] === '\\' && segment[i + 1] === '(' && !isEscaped(segment, i)) {
      let end = -1;
      for (let j = i + 2; j < len - 1; j++) {
        if (segment[j] === '\n' && segment[j + 1] === '\n') break;
        if (segment[j] === '\\' && segment[j + 1] === ')' && !isEscaped(segment, j)) {
          end = j;
          break;
        }
      }
      if (end !== -1) {
        const inner = segment.slice(i + 2, end).trim();
        if (inner.length > 0) {
          out += `$$${inner}$$`;
          i = end + 2;
          continue;
        }
      }
    }

    // 3. Existing $$ ... $$ (preserve verbatim; normalize standalone single-line $$ ... $$ to block form)
    if (segment[i] === '$' && segment[i + 1] === '$' && !isEscaped(segment, i)) {
      let end = -1;
      for (let j = i + 2; j < len - 1; j++) {
        if (segment[j] === '$' && segment[j + 1] === '$' && !isEscaped(segment, j)) {
          end = j;
          break;
        }
      }
      if (end !== -1) {
        const inner = segment.slice(i + 2, end);
        const lastNl = out.lastIndexOf('\n');
        const linePrefix = out.slice(lastNl + 1);
        const atLineStart = linePrefix.trim().length === 0 || isBlockquotePrefix(linePrefix) !== null;
        const afterIndex = end + 2;
        let restToEol = afterIndex;
        while (restToEol < len && (segment[restToEol] === ' ' || segment[restToEol] === '\t' || segment[restToEol] === '\r')) {
          restToEol++;
        }
        const atLineEnd = restToEol >= len || segment[restToEol] === '\n';

        if (atLineStart && atLineEnd && !inner.includes('\n') && inner.trim().length > 0) {
          out += formatDisplayMath(inner, linePrefix, true, restToEol >= len || segment[restToEol] === '\n');
          i = restToEol;
        } else {
          out += segment.slice(i, afterIndex);
          i = afterIndex;
        }
        continue;
      }
    }

    // 4. Guarded single-dollar inline math: $ ... $
    if (
      segment[i] === '$' &&
      segment[i + 1] !== '$' &&
      !isEscaped(segment, i)
    ) {
      const prev = i > 0 ? segment[i - 1] : '';
      const next = i + 1 < len ? segment[i + 1] : '';
      const validOpen =
        next !== '' &&
        !/[\s$]/.test(next) &&
        !(prev && /[0-9$]/.test(prev));

      if (validOpen) {
        let end = -1;
        for (let j = i + 1; j < len; j++) {
          if (segment[j] === '\n') break;
          if (segment[j] === '$' && !isEscaped(segment, j)) {
            const beforeClose = segment[j - 1];
            const afterClose = j + 1 < len ? segment[j + 1] : '';
            if (
              beforeClose &&
              !/\s/.test(beforeClose) &&
              afterClose !== '$' &&
              !/[0-9A-Za-z]/.test(afterClose)
            ) {
              end = j;
            }
            break;
          }
        }
        if (end !== -1) {
          const inner = segment.slice(i + 1, end);
          if (isLikelyInlineMath(inner)) {
            out += `$$${inner}$$`;
            i = end + 1;
            continue;
          }
        }
      }
    }

    out += segment[i];
    i++;
  }

  return out;
}

function transformNonFencedBlock(block: string): string {
  // Split out inline code spans (`...`, ``...``, etc.) so math inside code is untouched.
  let out = '';
  let plainStart = 0;
  let i = 0;
  const len = block.length;

  while (i < len) {
    if (block[i] === '`') {
      let tickCount = 0;
      while (i + tickCount < len && block[i + tickCount] === '`') {
        tickCount++;
      }
      const closer = '`'.repeat(tickCount);
      let searchFrom = i + tickCount;
      let closeIdx = -1;
      while (searchFrom < len) {
        const idx = block.indexOf(closer, searchFrom);
        if (idx === -1) break;
        const beforeOk = idx === 0 || block[idx - 1] !== '`';
        const afterOk = idx + tickCount >= len || block[idx + tickCount] !== '`';
        if (beforeOk && afterOk) {
          closeIdx = idx;
          break;
        }
        searchFrom = idx + 1;
      }
      if (closeIdx !== -1) {
        if (i > plainStart) {
          out += transformPlainSegment(block.slice(plainStart, i));
        }
        out += block.slice(i, closeIdx + tickCount);
        i = closeIdx + tickCount;
        plainStart = i;
        continue;
      }
      i += tickCount;
      continue;
    }
    i++;
  }

  if (plainStart < len) {
    out += transformPlainSegment(block.slice(plainStart));
  }
  return out;
}

/**
 * Normalizes common LaTeX math delimiters (`\[...\]`, `\(...\)`, standalone
 * `$$...$$`, and guarded inline `$...$`) into `$$...$$` for `remark-math`
 * (`singleDollarTextMath: false`), while preserving fenced code blocks,
 * inline code spans, and ordinary currency amounts.
 */
export function normalizeMathDelimiters(markdown: string): string {
  if (!markdown) return markdown;
  // Fast path: skip scanning when there are no potential math delimiters.
  if (!markdown.includes('$') && !markdown.includes('\\[') && !markdown.includes('\\(')) {
    return markdown;
  }

  const lines = markdown.split('\n');
  const resultParts: string[] = [];
  let plainLines: string[] = [];
  let activeFence: { char: string; length: number } | null = null;

  const flushPlain = () => {
    if (plainLines.length > 0) {
      resultParts.push(transformNonFencedBlock(plainLines.join('\n')));
      plainLines = [];
    }
  };

  for (const line of lines) {
    const stripped = line.replace(/^\s*(?:>\s*)*/, '');
    if (!activeFence) {
      const openMatch = stripped.match(/^(`{3,}|~{3,})/);
      if (openMatch) {
        flushPlain();
        activeFence = { char: openMatch[1][0], length: openMatch[1].length };
        resultParts.push(line);
        continue;
      }
      plainLines.push(line);
    } else {
      resultParts.push(line);
      const closeRe = activeFence.char === '`'
        ? new RegExp(`^\`{${activeFence.length},}\\s*$`)
        : new RegExp(`^~{${activeFence.length},}\\s*$`);
      if (closeRe.test(stripped)) {
        activeFence = null;
      }
    }
  }

  flushPlain();
  return resultParts.join('\n');
}
