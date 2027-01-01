import { spawn, spawnSync } from 'node:child_process';
import { accessSync, constants, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

const WINDOWS = process.platform === 'win32';
const MAX_OUTPUT = 32 * 1024 * 1024;

export function findCommand(name) {
  const suffixes = WINDOWS ? ['.exe', '.cmd', '.bat'] : [''];
  for (const dir of (process.env.PATH ?? '').split(delimiter).filter(Boolean)) {
    for (const suffix of suffixes) {
      const path = join(dir.replace(/^"|"$/g, ''), name + suffix);
      try {
        if (!statSync(path).isFile()) continue;
        accessSync(path, constants.X_OK);
        return path;
      } catch { /* not in this folder */ }
    }
  }
  return null;
}

/** Drops API keys so a signed-in CLI cannot silently switch to paid per-call billing, plus outer agent-session variables. */
export function cleanEnv(env = process.env) {
  return Object.fromEntries(Object.entries(env).filter(([key]) =>
    !/_(API_KEY|AUTH_TOKEN|ACCESS_TOKEN)$/i.test(key)
    && !/^(CLAUDECODE|CLAUDE_CODE_|ANTHROPIC_|OPENAI_|CODEX_(?!HOME$))/i.test(key)));
}

function stop(child) {
  if (WINDOWS) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
}

const active = new Set();
export const stopAll = () => active.forEach(stop);

/**
 * Runs a CLI in an empty temp folder: assistants read folder names and files,
 * and a folder named after your business tilts the answer toward it.
 */
export function runCli(command, args, { input = '', timeoutMs }) {
  const path = findCommand(command);
  if (!path) return Promise.reject(new Error(`"${command}" is not installed or not on PATH.`));
  const shim = /\.(cmd|bat)$/i.test(path);
  // cmd.exe re-parses arguments, so only plain characters may pass through an npm .cmd shim.
  if (shim && args.some(a => /["%!^&|<>\r\n]/.test(a))) {
    return Promise.reject(new Error(`"${command}" is a .cmd file and cannot be given this argument safely.`));
  }
  const cwd = mkdtempSync(join(tmpdir(), 'ask-'));
  const options = { cwd, env: cleanEnv(), windowsHide: true, detached: !WINDOWS, stdio: 'pipe' };
  const child = shim
    ? spawn([path, ...args].map(a => `"${a}"`).join(' '), { ...options, shell: true })
    : spawn(path, args, options);
  active.add(child);

  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let failure;
    const fail = message => { failure ??= new Error(message); stop(child); };
    const timer = setTimeout(() => fail(`No answer after ${Math.round(timeoutMs / 1000)} seconds.`), timeoutMs);
    child.stdout.setEncoding('utf8').on('data', chunk => {
      stdout += chunk;
      if (stdout.length > MAX_OUTPUT) fail('The command printed too much output.');
    });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr = (stderr + chunk).slice(-4000); });
    child.stdin.on('error', () => { /* the exit code reports a child that quit early */ });
    child.on('error', error => { failure ??= error; });
    child.on('close', code => {
      clearTimeout(timer);
      active.delete(child);
      rmSync(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      if (failure) reject(failure);
      else resolve({ code, stdout, stderr: stderr.trim() });
    });
    child.stdin.end(input);
  });
}

export function parseJsonLines(text) {
  return text.split('\n').flatMap(line => {
    if (!line.trim().startsWith('{')) return [];
    try { return [JSON.parse(line)]; } catch { return []; }
  });
}
