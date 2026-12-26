import { test } from 'node:test';
import assert from 'node:assert/strict';
import { departmentLabels } from './department-labels';

function labels(names: string[], radius = 10) {
  const nodes = names.map((label, i) => ({ id: String(i), label, parentId: 'root', radius }));
  const result = departmentLabels(nodes);
  return nodes.map(node => result.get(node.id));
}

for (const prefix of ['产品研发与全球客户体验平台', 'ProductDevelopmentAndCustomerExperience']) {
  test(`five siblings keep their final digits: ${prefix}`, () => {
    const names = Array.from({ length: 5 }, (_, i) => prefix + i);
    for (const radius of [9, 12, 24]) {
      const tags = labels(names, radius);
      assert.equal(new Set(tags).size, 5);
      tags.forEach((tag, i) => assert.ok(tag?.endsWith(String(i)) && tag.length <= 4));
    }
  });
}

test('skip common endings, including a repeated final digit', () => {
  assert.deepEqual(labels(['产品研发东组', '产品研发西组']), ['产东', '产西']);
  assert.deepEqual(labels(['Platform A1 Team', 'Platform B1 Team']), ['PA', 'PB']);
});

test('keep short names, unrelated prefixes and other branches intact', () => {
  assert.deepEqual(labels(['产品', '产品研发2', '运营中心']), ['产品', '产2', '运营']);
  const result = departmentLabels(['a', 'b'].map(id => ({ id, parentId: id, label: `产品研发${id}`, radius: 12 })));
  assert.deepEqual([...result.values()], ['产品研', '产品研']);
});

test('reserve unrelated labels and use code points rather than splitting a surrogate pair', () => {
  assert.deepEqual(labels(['产1', '产品A1', '产品B2']), ['产1', 'A1', '产2']);
  assert.deepEqual(labels(['🌐平台甲', '🌐平台乙']), ['🌐甲', '🌐乙']);
});
