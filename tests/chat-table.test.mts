import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { tableCsv, tableSize, tableSource } from '../app/lib/chat-table.ts';

// Exercise the actual GFM parser and its source offsets, not a line splitter.
test('copy only the selected table, preserving GFM, quotes, Unicode and CRLF', () => {
  const first = '| 订单 | 金额 |\r\n| :- | -: |\r\n| **A\\|B** | 3,000 |';
  const second = '产品 | 规格 | 进度\r\n--- | --- | ---\r\n车架 | A | 98%\r\n车轮 | B | 100%';
  const text = ['工单 📦', first, '参考', second.split('\r\n').map(line => '> ' + line).join('\r\n'), '结束'].join('\r\n\r\n');
  const tables: { source: string; rows: number; cols: number }[] = [];
  const components: Components = {
    table({ node }) {
      tables.push({ source: tableSource(text, node?.position?.start.offset, node?.position?.end.offset), ...tableSize(node) });
      return null;
    },
  };
  renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm], components }, text));
  assert.deepEqual(tables, [
    { source: first, rows: 1, cols: 2 },
    { source: second, rows: 2, cols: 3 },
  ]);
  assert.equal(tableSource(text, undefined, 12), '');
});

test('CSV preserves commas, double quotes, embedded line breaks and all folded rows', () => {
  const rows = Array.from({ length: 19 }, (_, i) => [String(i + 1), '已核对', '13,600']);
  const csv = tableCsv([['批次', '状态', '产量'], ...rows]);
  assert.equal(csv.split('\r\n').length, 20);
  assert.ok(csv.endsWith('19,已核对,"13,600"'));
  assert.equal(tableCsv([['a"b', 'a\nb', 'A|B', '']]), '"a""b","a\nb",A|B,');
});

test('CSV treats formula-like text as data without changing signed metrics', () => {
  assert.equal(tableCsv([['=1+2', '+SUM(A1)', '-cmd', '\t@SUM(B2)', ' =1']]), "'=1+2,'+SUM(A1),'-cmd,'\t@SUM(B2),' =1");
  assert.equal(tableCsv([['-12.3%', '+0.6', '-1e-6', '-1,234']]), '-12.3%,+0.6,-1e-6,"-1,234"');
});
