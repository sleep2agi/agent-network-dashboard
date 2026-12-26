import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepZoom } from './step-zoom';

test('one zoom-in tap advances 10%, zoom-out restores the unrounded scale', () => {
  assert.equal(stepZoom(1, 1), 1.1);
  for (const start of [0.66, 0.97, 1.12, 3.142]) {
    assert.ok(Math.abs(stepZoom(stepZoom(start, 1), -1) - start) < 1e-12);
  }
});

test('successive taps stop at both camera limits', () => {
  assert.equal(stepZoom(stepZoom(7.99, 1), 1), 8);
  assert.equal(stepZoom(stepZoom(0.26, -1), -1), 0.25);
});
