import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const newRunId = (now = new Date()) => now.toISOString().replace(/[:.]/g, '-');

export function appendRecord(dir, record) {
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, `${record.run}.jsonl`), `${JSON.stringify(record)}\n`);
}

/** Reads every run. A line cut off by a crash is skipped and counted, never fatal. */
export function readRecords(dir) {
  const records = [];
  let damaged = 0;
  if (!existsSync(dir)) return { records, damaged };
  for (const file of readdirSync(dir).filter(f => f.endsWith('.jsonl')).sort()) {
    for (const line of readFileSync(join(dir, file), 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        records.push(JSON.parse(line));
      } catch {
        damaged++;
      }
    }
  }
  return { records, damaged };
}
