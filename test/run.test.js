import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runAll } from '../src/run.js';

const config = {
  brand: { name: 'Acme', aliases: [], domains: [] }, competitors: [],
  questions: ['a?', 'b?', 'c?'], repeats: 1, maxCalls: 10, maxCostUsd: 1,
  engines: [{ type: 'plan', label: 'plan' }, { type: 'api', label: 'api' }],
};

test('the dollar limit stops a paid engine and ignores a plan engine\'s cost', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'wob-'));
  process.env.WOB_TEST_KEY = 'x';
  t.after(() => { delete process.env.WOB_TEST_KEY; rmSync(dir, { recursive: true, force: true }); });
  const engine = (cost, extra) => ({ instructions: () => [], ask: async () => ({ answer: 'Acme', ...cost }), ...extra });
  const engines = { plan: engine({ planCostUsd: 50 }), api: engine({ costUsd: 0.5 }, { keyName: 'WOB_TEST_KEY' }) };
  const totals = await runAll(config, { dir, log() {}, engines, allowPaid: true });
  assert.equal(totals.answered, 5);
  assert.equal(totals.costUsd, 1);
  assert.deepEqual(totals.stopped, ['api: reached the $1 limit']);
});
