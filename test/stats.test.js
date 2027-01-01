import assert from 'node:assert/strict';
import test from 'node:test';
import { parseConfig } from '../src/config.js';
import { renderHtml } from '../src/report.js';
import { summarize, wilson } from '../src/stats.js';

const config = parseConfig({
  brand: { name: 'Acme', domains: ['acme.com'] }, competitors: [{ name: 'Bolt', domains: ['bolt.com'] }],
  questions: ['best shop?', 'is Acme good?'], engines: ['codex'],
});
const row = (run, answer, extra) => ({ run, engine: 'codex', question: 'best shop?', answer, ...extra });
const many = (n, run, answer) => Array.from({ length: n }, () => row(run, answer));

test('Wilson interval matches published values', () => {
  const { low, high } = wilson(8, 10);
  assert.ok(Math.abs(low - 0.4902) < 0.001 && Math.abs(high - 0.9433) < 0.001);
  assert.equal(wilson(0, 5).low, 0);
});

test('a change is called only when the ranges separate', () => {
  const at = (before, now) => summarize([...before, ...now], config).engines[0].previous.change;
  assert.equal(at(many(20, '1', 'none'), many(20, '2', 'Acme')), 'up');
  assert.equal(at(many(20, '1', 'Acme'), many(20, '2', 'none')), 'down');
  assert.equal(at(many(1, '1', 'none'), many(1, '2', 'Acme')), 'no clear change');
});

test('only the latest run counts, and failures and questions naming you are left out', () => {
  const s = summarize([
    row('1', 'Acme'), row('2', 'Bolt [b](https://bolt.com) [d](https://dir.com)'),
    row('2', undefined, { error: 'timeout' }), row('2', 'Acme', { question: 'is Acme good?' }),
    row('2', 'Acme', { question: 'removed from config' }),
  ], config);
  assert.equal(s.engines[0].named.hits, 0);
  assert.equal(s.engines[0].named.total, 1);
  assert.equal(s.leaderboard[0].name, 'Bolt');
  assert.deepEqual(s.gaps, [{ host: 'dir.com', answers: 1 }]);
});

test('an answer cannot inject markup or script links into the report', () => {
  const page = renderHtml(summarize([row('1', '<script>alert(1)</script> [x](javascript:alert(1)) https://e.com/"onclick=x')], config));
  assert.ok(!page.includes('<script') && !/href="javascript/i.test(page) && !page.includes('"onclick'));
  assert.ok(page.includes('&#60;script&#62;'));
});
