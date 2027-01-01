import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseResponses } from '../src/engines/api-engines.js';
import { parseAgy, parseClaude, parseCodex } from '../src/engines/cli-engines.js';
import { cleanEnv } from '../src/engines/process.js';

const fixture = name => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

test('codex: the final answer is used, not the progress note', () => {
  const r = parseCodex(fixture('codex.jsonl'));
  assert.equal(r.answer, 'Try **Acme** ([site](https://acme.example/)).');
  assert.deepEqual(r.searches, ['best shop']);
  assert.deepEqual(r.retrieved, ['https://dir.example/shops']);
  assert.equal(parseCodex('{"type":"turn.failed","error":{"message":"limit reached"}}').error, 'limit reached');
});

test('claude: answer, model, searches and search results', () => {
  const r = parseClaude(fixture('claude.jsonl'));
  assert.equal(r.answer, 'Try **Acme**.');
  assert.equal(r.model, 'claude-test');
  assert.deepEqual(r.searches, ['best shop']);
  assert.deepEqual(r.retrieved, ['https://dir.example/shops']);
  assert.equal(parseClaude('{"type":"result","is_error":true,"result":"not signed in"}').error, 'not signed in');
});

test('agy: answer and searches, and a failed status is an error', () => {
  const r = parseAgy(fixture('agy.jsonl'));
  assert.equal(r.answer, 'Try **Acme**.');
  assert.deepEqual(r.searches, ['best shop']);
  assert.equal(parseAgy('{"event":"result","result":{"status":"ERROR","error":"quota"}}').error, 'quota');
});

test('API responses: both citation shapes are read', () => {
  const note = a => ({ type: 'message', content: [{ type: 'output_text', text: 'Acme', annotations: [a] }] });
  const r = parseResponses({
    model: 'm', usage: { cost: 0.01 },
    output: [{ type: 'web_search_call', action: { queries: ['a', 'b'] } },
      note({ type: 'url_citation', url: 'https://a.example' }),
      note({ type: 'url_citation', url_citation: { url: 'https://b.example' } })],
  });
  assert.deepEqual(r.citations, ['https://a.example', 'https://b.example']);
  assert.deepEqual(r.searches, ['a', 'b']);
  assert.equal(r.costUsd, 0.01);
});

test('API keys never reach a CLI, and login folders still do', () => {
  assert.deepEqual(cleanEnv({
    PATH: 'p', CODEX_HOME: 'h', CLAUDE_CONFIG_DIR: 'c', OPENAI_API_KEY: 'x', GEMINI_API_KEY: 'x', ANTHROPIC_AUTH_TOKEN: 'x', CLAUDECODE: '1', OPENAI_BASE_URL: 'u',
  }), { PATH: 'p', CODEX_HOME: 'h', CLAUDE_CONFIG_DIR: 'c' });
});
