import test from 'node:test';
import assert from 'node:assert/strict';
import { createQualityWatch } from '../src/quality.js';

/** Runs seconds of moving pictures. cost(level, time) is the frame time in ms. Returns the levels used, in order. */
function run(cost, { level = 3, seconds = 60, watch = createQualityWatch() } = {}) {
  const used = [level];
  for (let t = 0; t < seconds * 1000;) { const ms = cost(level, t); t += ms; const next = watch.frame(ms, level); if (next !== level) used.push(level = next); }
  return used;
}
const at60 = (ms) => Math.ceil(ms / 16.7) * 16.7;

test('a smooth picture keeps its level', () => assert.deepEqual(run(() => 16.7), [3]));
test('a fixed 30 fps limit gets its level back, once', () => {
  assert.deepEqual(run(() => 33.3, { seconds: 600 }), [3, 2, 0, 3]);
  assert.deepEqual(run(() => 33.3, { level: 1, seconds: 600 }), [1, 0, 1]);
});
test('slow drawing goes down only as far as needed', () => {
  assert.deepEqual(run((l) => [6, 12, 18, 60][l]), [3, 2]);
  assert.deepEqual(run((l) => [15, 30, 60, 120][l]), [3, 2, 1, 0]);
  assert.deepEqual(run((l) => [150, 300, 500, 900][l]), [3, 0]);
});
test('a step hidden by the refresh rate does not end the trial', () => assert.deepEqual(run((l) => at60([10, 20, 25, 30][l])), [3, 2, 0]));
test('slow drawing under a 30 fps limit stops at the first level that reaches the limit', () => assert.deepEqual(run((l) => Math.max(33.3, [10, 20, 30, 70][l]), { seconds: 600 }), [3, 2, 1, 0, 2]));
test('a device that becomes much slower later is tried again', () => assert.deepEqual(run((l, t) => (t < 30000 ? 33.3 : Math.max(33.3, [30, 50, 80, 120][l])), { seconds: 120 }), [3, 2, 0, 3, 2, 1, 0]));
test('single long frames do not count', () => { let n = 0; assert.deepEqual(run(() => (n++ % 15 ? 16.7 : 90)), [3]); });
