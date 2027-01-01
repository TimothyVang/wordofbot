import { analyze, hostMatches } from './detect.js';

/** 95% Wilson score interval. */
export function wilson(hits, total) {
  if (!total) return { low: 0, high: 1 };
  const z = 1.959964;
  const p = hits / total;
  const scale = 1 + z * z / total;
  const middle = (p + z * z / (2 * total)) / scale;
  const half = z * Math.sqrt(p * (1 - p) / total + z * z / (4 * total * total)) / scale;
  return { low: Math.max(0, middle - half), high: Math.min(1, middle + half) };
}

export const rate = (hits, total) => ({ hits, total, share: total ? hits / total : null, ...wilson(hits, total) });

export function change(now, before) {
  if (!now.total || !before.total) return 'not enough data';
  if (now.low > before.high) return 'up';
  if (now.high < before.low) return 'down';
  return 'no clear change';
}

const count = (rows, test) => rows.filter(test).length;
const ranked = map => [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

function tally(rows, listOf) {
  const map = new Map();
  for (const row of rows) for (const item of listOf(row)) map.set(item, (map.get(item) ?? 0) + 1);
  return ranked(map);
}

/** Latest run per engine, compared with that engine's previous run on the questions both runs asked. */
export function summarize(records, config) {
  const asked = new Set(config.questions);
  const rows = records.filter(r => !r.error && asked.has(r.question)).map(r => analyze(r, config));
  const brands = [config.brand, ...config.competitors];
  const engines = [];
  const latest = [];

  for (const engine of [...new Set(rows.map(r => r.engine))].sort()) {
    const mine = rows.filter(r => r.engine === engine);
    const runs = [...new Set(mine.map(r => r.run))].sort();
    const current = mine.filter(r => r.run === runs.at(-1));
    const previous = mine.filter(r => r.run === runs.at(-2));
    const open = current.filter(r => !r.branded);
    const shared = new Set(open.map(r => r.question).filter(q => previous.some(p => p.question === q)));
    const now = open.filter(r => shared.has(r.question));
    const before = previous.filter(r => shared.has(r.question));
    engines.push({
      engine,
      run: runs.at(-1),
      models: [...new Set(current.map(r => r.model).filter(Boolean))],
      named: rate(count(open, r => r.named), open.length),
      first: rate(count(open, r => r.first), open.length),
      linked: rate(count(open, r => r.linked), open.length),
      previous: shared.size ? {
        run: runs.at(-2),
        questions: shared.size,
        now: rate(count(now, r => r.named), now.length),
        before: rate(count(before, r => r.named), before.length),
      } : null,
    });
    latest.push(...current);
  }
  for (const e of engines) if (e.previous) e.previous.change = change(e.previous.now, e.previous.before);

  const open = latest.filter(r => !r.branded);
  const missing = open.filter(r => !r.named);
  const owned = brands.flatMap(b => b.domains);
  return {
    brand: config.brand.name,
    engines,
    leaderboard: brands.map(b => ({
      name: b.name,
      you: b === config.brand,
      named: rate(count(open, r => r.mentioned.includes(b.name)), open.length),
      first: count(open, r => r.mentioned[0] === b.name),
    })).sort((a, b) => b.named.hits - a.named.hits || b.first - a.first),
    questions: config.questions.map(question => ({ question, answers: latest.filter(r => r.question === question) }))
      .filter(q => q.answers.length),
    gaps: tally(missing, r => r.hosts.filter(h => !hostMatches(h, owned))).map(([host, answers]) => ({ host, answers })),
    untracked: tally(open, r => r.candidates).filter(([, n]) => n > 1).map(([name, answers]) => ({ name, answers })),
  };
}
