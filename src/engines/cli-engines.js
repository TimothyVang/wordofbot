import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseJsonLines, runCli } from './process.js';

const TIMEOUT_MS = 300_000;
const CLAUDE_PROMPT = 'You are a helpful assistant. Search the web when current or local information would help, and link your sources.';
const unique = list => [...new Set(list.filter(Boolean))];

export function parseCodex(stdout) {
  const events = parseJsonLines(stdout);
  const items = events.filter(e => e.type === 'item.completed').map(e => e.item);
  const searches = items.filter(i => i.type === 'web_search');
  const failure = events.find(e => e.type === 'turn.failed' || e.type === 'error');
  return {
    answer: items.filter(i => i.type === 'agent_message' && i.phase !== 'commentary').at(-1)?.text ?? '',
    searches: unique(searches.map(s => s.query)),
    retrieved: unique(searches.flatMap(s => s.results ?? []).map(r => r.url)),
    usage: events.find(e => e.type === 'turn.completed')?.usage,
    error: failure && (failure.error?.message ?? failure.message),
  };
}

const textOf = content => typeof content === 'string' ? content : (content ?? []).map(c => c.text ?? '').join('\n');

export function parseClaude(stdout) {
  const events = parseJsonLines(stdout);
  const result = events.findLast(e => e.type === 'result');
  const blocks = type => events.filter(e => e.type === type)
    .flatMap(e => Array.isArray(e.message?.content) ? e.message.content : []);
  const retrieved = blocks('user').filter(b => b.type === 'tool_result')
    .flatMap(b => [...textOf(b.content).matchAll(/"url":"(https?:[^"]+)"/g)].map(m => m[1]));
  return {
    answer: result?.is_error ? '' : result?.result ?? '',
    model: events.find(e => e.type === 'system' && e.subtype === 'init')?.model,
    searches: unique(blocks('assistant').filter(b => b.type === 'tool_use' && b.name === 'WebSearch').map(b => b.input?.query)),
    retrieved: unique(retrieved),
    usage: result?.usage,
    planCostUsd: result?.total_cost_usd,
    error: result?.is_error ? String(result.result ?? result.subtype) : undefined,
  };
}

export function parseAgy(stdout) {
  const events = parseJsonLines(stdout);
  const result = events.findLast(e => e.event === 'result')?.result;
  const tools = events.map(e => e.step_update).filter(s => s?.step_type === 'tool' && s.state === 'DONE');
  const ok = result?.status === 'SUCCESS';
  return {
    answer: ok ? result.response ?? '' : '',
    searches: unique(tools.filter(t => t.tool_name === 'search_web').map(t => t.tool_info?.parameters?.query)),
    retrieved: [],
    usage: result?.usage,
    error: result && !ok ? String(result.error ?? result.status) : undefined,
  };
}

async function ask(command, args, input, parse) {
  const { code, stdout, stderr } = await runCli(command, args, { input, timeoutMs: TIMEOUT_MS });
  const { error, ...parsed } = parse(stdout);
  if (error || !parsed.answer.trim()) {
    throw new Error(error || stderr.split('\n').at(-1) || `${command} gave no answer (exit code ${code}).`);
  }
  return parsed;
}

const home = (variable, folder) => process.env[variable] || join(homedir(), folder);

/** Personal instruction files the CLI always loads. They can tilt answers, so a run warns when one names a tracked business. */
const instructionFiles = paths => paths.filter(existsSync).map(path => ({ path, text: readFileSync(path, 'utf8') }))
  .filter(({ text }) => text.trim());

export const codex = {
  command: 'codex',
  instructions: () => instructionFiles(['AGENTS.override.md', 'AGENTS.md'].map(f => join(home('CODEX_HOME', '.codex'), f))),
  ask: (question, { model }) => ask('codex', [
    'exec', '--ignore-user-config', '--ignore-rules', '--ephemeral', '--skip-git-repo-check',
    '-s', 'read-only', '--web-search', 'live', '--json', '--color', 'never',
    '-c', 'approval_policy=never', '-c', 'project_doc_max_bytes=0', '-c', 'skills.include_instructions=false',
    '-c', 'include_environment_context=false', '-c', 'include_apps_instructions=false', '-c', 'include_permissions_instructions=false',
    '--disable', 'memories', '--disable', 'plugins', '--disable', 'apps', '--disable', 'shell_tool',
    ...(model ? ['--model', model] : []), '-',
  ], question, parseCodex),
};

export const claude = {
  command: 'claude',
  instructions: () => [],
  ask: (question, { model }) => ask('claude', [
    '-p', '--safe-mode', '--strict-mcp-config', '--tools', 'WebSearch', '--allowedTools', 'WebSearch',
    '--no-session-persistence', '--output-format', 'stream-json', '--verbose', '--system-prompt', CLAUDE_PROMPT,
    ...(model ? ['--model', model] : []),
  ], question, parseClaude),
};

export const agy = {
  command: 'agy',
  instructions: () => instructionFiles(['GEMINI.md', 'AGENTS.md'].map(f => join(homedir(), '.gemini', f))),
  ask: (question, { model }) => ask('agy', [
    '--disable-slash-commands', '--sandbox', '--output-format', 'stream-json', '--print-timeout', '280s',
    ...(model ? ['--model', model] : []), '-p', question,
  ], '', parseAgy),
};
