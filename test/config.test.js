import assert from 'node:assert/strict';
import test from 'node:test';
import { parseConfig } from '../src/config.js';

const good = { brand: { name: 'Acme', domains: ['https://www.Acme.com/home'] }, questions: ['q'], engines: ['codex'] };

test('domains are reduced to a host and limits get defaults', () => {
  const c = parseConfig(good);
  assert.deepEqual(c.brand.domains, ['acme.com']);
  assert.deepEqual([c.repeats, c.maxCalls, c.maxCostUsd], [1, 100, 1]);
});

test('mistakes are named', () => {
  const bad = (patch, message) => assert.throws(() => parseConfig({ ...good, ...patch }), message);
  bad({ brand: {} }, /"name"/);
  bad({ questions: [] }, /question/);
  bad({ engines: ['chatgtp'] }, /unknown engine "chatgtp"/);
  bad({ engines: [{ type: 'codex', model: 'x" & calc' }] }, /not allowed/);
  bad({ engines: ['openai'] }, /needs a "model"/);
  bad({ competitors: [{ name: 'B', exactCase: 'yes' }] }, /exactCase/);
  bad({ repeats: 0 }, /repeats/);
  bad({ competitors: [{ name: 'acme' }] }, /listed twice/);
});
