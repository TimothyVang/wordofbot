import { UserError } from './config.js';
import { mentionsIn } from './detect.js';
import { ENGINES } from './engines/index.js';
import { findCommand } from './engines/process.js';
import { appendRecord, newRunId } from './store.js';

const MAX_FAILURES_IN_A_ROW = 3;

export function planRun(config, { engines = ENGINES, allowPaid = false } = {}) {
  const calls = config.questions.length * config.repeats * config.engines.length;
  const paid = config.engines.filter(e => engines[e.type].keyName);
  const problems = [];
  if (calls > config.maxCalls) problems.push(`This run needs ${calls} calls, over the maxCalls limit of ${config.maxCalls}.`);
  if (paid.length && !allowPaid) problems.push(`${paid.map(e => e.label).join(', ')} bills per call. Add --allow-paid to use it.`);
  for (const e of config.engines) {
    const { keyName, command } = engines[e.type];
    if (keyName && !process.env[keyName]) problems.push(`${e.label} needs the ${keyName} environment variable.`);
    if (command && !findCommand(command)) problems.push(`${e.label} needs the "${command}" command, which is not on PATH.`);
  }
  const brands = [config.brand, ...config.competitors];
  const warnings = config.engines.flatMap(e => engines[e.type].instructions().map(({ path, text }) => {
    const names = mentionsIn(text, brands);
    return names.length
      ? `${e.label} also reads ${path}, which names ${names.join(', ')}. Its answers will be skewed.`
      : `${e.label} also reads your personal instructions in ${path}. They name no tracked business.`;
  }));
  return { calls, problems, warnings };
}

export async function runAll(config, { dir, log, engines = ENGINES, allowPaid = false }) {
  const { problems } = planRun(config, { engines, allowPaid });
  if (problems.length) throw new UserError(problems.join('\n'));

  const run = newRunId();
  const totals = { run, answered: 0, failed: 0, costUsd: 0, stopped: [] };
  const overBudget = () => totals.costUsd >= config.maxCostUsd;

  await Promise.all(config.engines.map(async ({ type, model, label }) => {
    const engine = engines[type];
    let failures = 0;
    for (let sample = 1; sample <= config.repeats; sample++) {
      for (const question of config.questions) {
        if (engine.keyName && overBudget()) {
          totals.stopped.push(`${label}: reached the $${config.maxCostUsd} limit`);
          return;
        }
        const record = { run, at: new Date().toISOString(), engine: label, model, question, sample };
        try {
          Object.assign(record, await engine.ask(question, { model, location: config.location }));
          totals.answered++;
          // A CLI's cost is an estimate covered by its plan, so only API calls count as billed.
          if (engine.keyName) totals.costUsd += record.costUsd ?? 0;
          failures = 0;
        } catch (error) {
          record.error = error.message;
          totals.failed++;
          failures++;
        }
        appendRecord(dir, record);
        const named = record.error ? [] : mentionsIn(record.answer, [config.brand, ...config.competitors]);
        log(`${label}  ${question}\n    ${record.error ? `failed: ${record.error}` : named.length ? `named: ${named.join(', ')}` : 'named none of the tracked businesses'}`);
        if (failures === MAX_FAILURES_IN_A_ROW) {
          totals.stopped.push(`${label}: ${failures} failures in a row`);
          return;
        }
      }
    }
  }));
  return totals;
}
