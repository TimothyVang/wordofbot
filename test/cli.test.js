import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/wordofbot.js', import.meta.url));
const FIXTURE = fileURLToPath(new URL('./fixtures/codex.jsonl', import.meta.url));

/** A stand-in "codex" that fails unless it gets the question on stdin, in an empty folder, without API keys. */
const FAKE = `
const fs = require('node:fs');
const q = fs.readFileSync(0, 'utf8');
if (fs.readdirSync('.').length || process.env.OPENAI_API_KEY || q.includes('broken')) { console.error('bad setup'); process.exit(1); }
if (q !== 'best shop & "bar"?') { console.error('question was changed: ' + q); process.exit(1); }
process.stdout.write(fs.readFileSync(${JSON.stringify(FIXTURE)}, 'utf8'));
`;

function sandbox(t, config) {
  const dir = mkdtempSync(join(tmpdir(), 'wob test '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, 'bin');
  mkdirSync(join(dir, 'home'));
  mkdirSync(bin);
  writeFileSync(join(bin, 'fake.cjs'), FAKE);
  writeFileSync(join(bin, 'codex.cmd'), `@"${process.execPath}" "%~dp0fake.cjs"\r\n`);
  writeFileSync(join(bin, 'codex'), `#!/bin/sh\nexec "${process.execPath}" "${join(bin, 'fake.cjs')}"\n`);
  chmodSync(join(bin, 'codex'), 0o755);
  writeFileSync(join(dir, 'wordofbot.json'), JSON.stringify(config));
  const { PATH, Path, ...rest } = process.env;
  const env = { ...rest, PATH: bin + delimiter + (PATH ?? Path), CODEX_HOME: join(dir, 'home'), OPENAI_API_KEY: 'secret' };
  return { dir, cli: (args, input) => spawnSync(process.execPath, [BIN, ...args], { cwd: dir, env, input, encoding: 'utf8' }) };
}

const config = {
  brand: { name: 'Acme', domains: ['acme.example'] }, competitors: [{ name: 'Bolt' }],
  questions: ['best shop & "bar"?'], engines: ['codex'],
};

test('run, paste in an app answer, then report', t => {
  const { dir, cli } = sandbox(t, config);
  const run = cli(['run']);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /named: Acme/);
  const added = cli(['add', '--engine', 'ChatGPT', '--question', '1'], 'I like Bolt.');
  assert.equal(added.status, 0, added.stderr);
  const { engines } = JSON.parse(cli(['report', '--json']).stdout);
  assert.deepEqual(engines.map(e => [e.engine, e.named.hits, e.linked.hits]), [['app:chatgpt', 0, 0], ['codex', 1, 1]]);
  assert.equal(cli(['report']).status, 0);
  assert.match(readFileSync(join(dir, 'report.html'), 'utf8'), /named Acme in 1 of 2 answers/);
});

test('an engine stops after three failures in a row and the run exits 1', t => {
  const { cli } = sandbox(t, { ...config, questions: ['broken 1', 'broken 2', 'broken 3', 'broken 4'] });
  const run = cli(['run']);
  assert.equal(run.status, 1);
  assert.match(run.stdout, /0 answered, 3 failed/);
  assert.match(run.stdout, /bad setup/);
});

test('paid engines and oversized runs are refused before anything is asked', t => {
  const paid = sandbox(t, { ...config, engines: [{ type: 'openai', model: 'm' }] }).cli(['run']);
  assert.equal(paid.status, 2);
  assert.match(paid.stderr, /--allow-paid/);
  const big = sandbox(t, { ...config, repeats: 5, maxCalls: 4 }).cli(['run']);
  assert.equal(big.status, 2);
  assert.match(big.stderr, /5 calls/);
});

test('a personal instruction file that names a tracked business is flagged', t => {
  const { dir, cli } = sandbox(t, config);
  writeFileSync(join(dir, 'home', 'AGENTS.md'), 'I own Acme.');
  writeFileSync(join(dir, 'home', 'AGENTS.override.md'), '');
  const plan = cli(['run', '--dry-run']);
  assert.equal(plan.status, 0);
  assert.match(plan.stdout, /names Acme\. Its answers will be skewed/);
  assert.doesNotMatch(plan.stdout, /override/);
});

test('mistakes give a message and exit 2, and init never overwrites', t => {
  const { cli } = sandbox(t, config);
  for (const args of [['nope'], ['run', '--bogus'], ['report'], ['init'], ['add', '--engine', 'x', '--question', '9'], ['run', '--config', 'missing.json']]) {
    const r = cli(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.ok(r.stderr && !r.stderr.includes('    at '), args.join(' '));
  }
});
