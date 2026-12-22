import type { Element } from 'hast';

function elements(node?: Element) {
  return node?.children.filter((child): child is Element => child.type === 'element') ?? [];
}

export function tableSize(table?: Element) {
  const sections = elements(table);
  const head = sections.find(child => child.tagName === 'thead');
  const body = sections.find(child => child.tagName === 'tbody');
  return { rows: elements(body).length, cols: elements(elements(head)[0]).length };
}

/** GFM source positions cover this table, even if the message has other tables. */
export function tableSource(text: string, start?: number, end?: number): string {
  if (start == null || end == null || end <= start) return '';
  // A blockquote's first prefix precedes the node. Strip subsequent quote
  // prefixes as well so a pasted table stands alone.
  return text.slice(start, end).replace(/(\r?\n)(?:[ \t]*> ?)+/g, '$1');
}

function csvField(value: string) {
  // Keep signed quantities intact, but don't evaluate a pasted formula.
  const trimmed = value.trimStart();
  if (/^[=+@-]/.test(trimmed) && !/^[+-](?:\d[\d,]*\.?\d*|\.\d+)(?:e[+-]?\d+)?%?$/i.test(trimmed)) {
    value = "'" + value;
  }
  return /[",\r\n]|^\s|\s$/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
}

export function tableCsv(rows: string[][]): string {
  return rows.map(row => row.map(csvField).join(',')).join('\r\n');
}
