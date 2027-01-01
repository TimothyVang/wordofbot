import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { text as readAll } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { audit } from './audit.js';
import { loadConfig, UserError } from './config.js';
import { stopAll } from './engines/process.js';
import { renderHtml, renderText } from './report.js';
import { planRun, runAll } from './run.js';
import { summarize } from './stats.js';
import { appendRecord, readRecords } from './store.js';

const EXAMPLES = join(dirname(fileURLToPath(import.meta.url)), '..', 'examples');

const HELP = `wordofbot: see whether AI assistants name your business

  wordofbot init                 write a starter wordofbot.json
  wordofbot run                  ask every question and save the answers
      --dry-run                  show the plan, ask nothing
      --allow-paid               allow engines that bill per call
  wordofbot add                  save an answer you copied from an app (reads stdin)
      --engine chatgpt           the app it came from
      --question 3               question number or exact text
      --file answer.txt          read a file instead of stdin
  wordofbot report               print a summary and write report.html
      --out report.html          where to write it
      --json                     print the data instead
  wordofbot audit <url>          check whether AI crawlers can read a page
      --json                     print the data instead
  wordofbot demo                 write a sample report with made-up data

  --config <file>                use another config (default wordofbot.json)
  --version, --help`;

const OPTIONS = {
  'allow-paid': { type: 'boolean' },
  config: { type: 'string', default: 'wordofbot.json' },
  'dry-run': { type: 'boolean' },
  engine: { type: 'string' },
  file: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
  json: { type: 'boolean' },
  out: { type: 'string', default: 'report.html' },
  question: { type: 'string' },
  version: { type: 'boolean', short: 'v' },
};

const say = line => process.stdout.write(`${line}\n`);
const runsDir = configPath => join(dirname(resolve(configPath)), '.wordofbot', 'runs');
const localDay = () => {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-');
};

function init({ config }) {
  if (existsSync(config)) throw new UserError(`${config} already exists. Nothing was changed.`);
  writeFileSync(config, readFileSync(join(EXAMPLES, 'wordofbot.json')));
  say(`Wrote ${config}. Put in your business, competitors and questions, then run "wordofbot run --dry-run".`);
  return 0;
}

async function run(options) {
  const config = loadConfig(options.config);
  const plan = planRun(config, { allowPaid: options['allow-paid'] });
  say(`${config.questions.length} questions x ${config.repeats} repeat(s) x ${config.engines.length} engine(s) = ${plan.calls} calls`);
  plan.warnings.forEach(w => say(`Note: ${w}`));
  if (options['dry-run']) {
    plan.problems.forEach(p => say(`Problem: ${p}`));
    return plan.problems.length ? 1 : 0;
  }
  const interrupt = () => { stopAll(); process.exit(130); };
  process.once('SIGINT', interrupt);
  const totals = await runAll(config, { dir: runsDir(options.config), log: say, allowPaid: options['allow-paid'] });
  process.off('SIGINT', interrupt);
  say(`\n${totals.answered} answered, ${totals.failed} failed${totals.costUsd ? `, $${totals.costUsd.toFixed(4)} billed` : ''}.`);
  totals.stopped.forEach(s => say(`Stopped early. ${s}.`));
  if (totals.answered) say('Run "wordofbot report" to see the results.');
  return totals.answered && !totals.stopped.length ? 0 : 1;
}

async function add(options) {
  const config = loadConfig(options.config);
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(options.engine ?? '')) {
    throw new UserError('Say which app the answer came from, for example --engine chatgpt.');
  }
  const question = /^\d+$/.test(options.question ?? '') ? config.questions[options.question - 1] : options.question;
  if (!config.questions.includes(question)) {
    throw new UserError(`--question must be one of these:\n${config.questions.map((q, i) => `  ${i + 1}. ${q}`).join('\n')}`);
  }
  if (options.file && !existsSync(options.file)) throw new UserError(`${options.file} not found.`);
  const answer = (options.file ? readFileSync(options.file, 'utf8') : await readAll(process.stdin)).trim();
  if (!answer) throw new UserError('The answer is empty.');
  appendRecord(runsDir(options.config), {
    run: `${localDay()}-app`, at: new Date().toISOString(), engine: `app:${options.engine.toLowerCase()}`, question, answer,
  });
  say('Saved. Links are only counted if the pasted text still contains them.');
  return 0;
}

function report(options, { config = loadConfig(options.config), dir = runsDir(options.config) } = {}) {
  const { records, damaged } = readRecords(dir);
  const summary = summarize(records, config);
  if (!summary.engines.length) throw new UserError('No saved answers for these questions yet. Run "wordofbot run" first.');
  if (options.json) {
    say(JSON.stringify(summary, null, 2));
    return 0;
  }
  writeFileSync(options.out, renderHtml(summary));
  say(renderText(summary));
  if (damaged) say(`\n${damaged} damaged line(s) in the saved data were skipped.`);
  say(`\nFull report: ${resolve(options.out)}`);
  return 0;
}

async function auditPage(url, options) {
  if (!url) throw new UserError('Give a page to check, for example: wordofbot audit example.com');
  let result;
  try {
    result = await audit(url);
  } catch (error) {
    throw new UserError(`Could not check ${url}: ${error.cause?.code ?? error.message}`);
  }
  if (options.json) say(JSON.stringify(result, null, 2));
  else {
    say(`${result.url}\n`);
    for (const c of result.checks) say(`${c.level.toUpperCase().padEnd(5)} ${c.name}: ${c.detail}`);
  }
  return result.checks.some(c => c.level === 'fail') ? 1 : 0;
}

export async function main(argv) {
  try {
    let parsed;
    try {
      parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
    } catch (error) {
      throw new UserError(error.message);
    }
    const { values, positionals: [command, target] } = parsed;
    if (values.version) {
      say(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
      return 0;
    }
    if (values.help || !command) {
      say(HELP);
      return 0;
    }
    switch (command) {
      case 'init': return init(values);
      case 'run': return await run(values);
      case 'add': return await add(values);
      case 'report': return report(values);
      case 'audit': return await auditPage(target, values);
      case 'demo': return report(values, { config: loadConfig(join(EXAMPLES, 'demo', 'wordofbot.json')), dir: join(EXAMPLES, 'demo', 'runs') });
      default: throw new UserError(`Unknown command "${command}". Run "wordofbot --help".`);
    }
  } catch (error) {
    if (!(error instanceof UserError)) throw error;
    process.stderr.write(`${error.message}\n`);
    return 2;
  }
}
