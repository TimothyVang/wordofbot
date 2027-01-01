import { readFileSync } from 'node:fs';
import { ENGINES } from './engines/index.js';

export class UserError extends Error {}

const hostOf = value => String(value).trim().toLowerCase()
  .replace(/^https?:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/^www\./, '');

const stringList = (value, label) => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some(v => typeof v !== 'string' || !v.trim())) {
    throw new UserError(`${label} must be a list of non-empty strings.`);
  }
  return value.map(v => v.trim());
};

function parseBrand(raw, label) {
  if (!raw || typeof raw !== 'object' || typeof raw.name !== 'string' || !raw.name.trim()) {
    throw new UserError(`${label} needs a "name".`);
  }
  if (raw.exactCase !== undefined && typeof raw.exactCase !== 'boolean') throw new UserError(`${label}.exactCase must be true or false.`);
  const name = raw.name.trim();
  return {
    name,
    exactCase: raw.exactCase ?? false,
    aliases: stringList(raw.aliases, `${label}.aliases`),
    domains: stringList(raw.domains, `${label}.domains`).map(hostOf),
  };
}

function parseEngine(raw, index) {
  const entry = typeof raw === 'string' ? { type: raw } : raw;
  const spec = ENGINES[entry?.type];
  if (!spec) {
    throw new UserError(`engines[${index}]: unknown engine "${entry?.type}". Choose from: ${Object.keys(ENGINES).join(', ')}.`);
  }
  if (entry.model !== undefined && !/^[\w][\w.:/@-]*$/.test(entry.model)) {
    throw new UserError(`engines[${index}]: model "${entry.model}" has characters that are not allowed.`);
  }
  if (spec.needsModel && !entry.model) throw new UserError(`engines[${index}]: "${entry.type}" needs a "model".`);
  return { type: entry.type, model: entry.model, label: entry.model ? `${entry.type}:${entry.model}` : entry.type };
}

export function parseConfig(raw) {
  const brand = parseBrand(raw?.brand, 'brand');
  const competitors = (raw.competitors ?? []).map((c, i) => parseBrand(c, `competitors[${i}]`));
  const names = [brand, ...competitors].map(b => b.name.toLowerCase());
  const repeated = names.find((n, i) => names.indexOf(n) !== i);
  if (repeated) throw new UserError(`"${repeated}" is listed twice. Each business needs a unique name.`);

  const questions = [...new Set(stringList(raw.questions, 'questions'))];
  if (!questions.length) throw new UserError('Add at least one question.');

  const engines = (raw.engines ?? []).map(parseEngine);
  if (!engines.length) throw new UserError(`Add at least one engine: ${Object.keys(ENGINES).join(', ')}.`);
  const labels = engines.map(e => e.label);
  if (new Set(labels).size !== labels.length) throw new UserError('The same engine is listed twice.');

  const positive = (key, fallback, integer) => {
    const value = raw[key] ?? fallback;
    if (!(Number.isFinite(value) && value > 0) || (integer && !Number.isInteger(value))) {
      throw new UserError(`${key} must be a positive ${integer ? 'whole number' : 'number'}.`);
    }
    return value;
  };
  return {
    brand, competitors, questions, engines,
    location: raw.location,
    repeats: positive('repeats', 1, true),
    maxCalls: positive('maxCalls', 100, true),
    maxCostUsd: positive('maxCostUsd', 1, false),
  };
}

export function loadConfig(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') throw new UserError(`${path} not found. Run "wordofbot init" first.`);
    throw error;
  }
  try {
    return parseConfig(JSON.parse(text.replace(/^\uFEFF/, '')));
  } catch (error) {
    if (error instanceof SyntaxError) throw new UserError(`${path} is not valid JSON: ${error.message}`);
    throw error;
  }
}
