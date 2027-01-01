const AGENT = 'wordofbot/0.1 (+https://github.com/TimothyVang/wordofbot)';
const LIMIT = 5 * 1024 * 1024;

export const BOTS = [
  ['OAI-SearchBot', 'ChatGPT search results'],
  ['ChatGPT-User', 'pages ChatGPT opens for a user'],
  ['Claude-SearchBot', 'Claude search results'],
  ['Claude-User', 'pages Claude opens for a user'],
  ['PerplexityBot', 'Perplexity results'],
  ['Googlebot', 'Google Search and its AI answers'],
  ['Bingbot', 'Bing and Copilot'],
  ['GPTBot', 'OpenAI model training'],
  ['ClaudeBot', 'Anthropic model training'],
  ['Google-Extended', 'Gemini training and grounding'],
];

function ruleMatches(rule, path) {
  const anchored = rule.endsWith('$');
  const body = (anchored ? rule.slice(0, -1) : rule).split('*').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${body}${anchored ? '$' : ''}`).test(path);
}

/** RFC 9309: the group naming the bot wins over "*", the longest rule wins, and Allow wins a tie. */
export function robotsAllows(robots, bot, path) {
  const groups = [];
  let group;
  for (const raw of robots.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const match = raw.replace(/#.*$/, '').match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/);
    if (!match) continue;
    const key = match[1].toLowerCase();
    if (key === 'user-agent') {
      if (!group || group.rules.length) groups.push(group = { agents: [], rules: [] });
      group.agents.push(match[2].toLowerCase());
    } else if (group && (key === 'allow' || key === 'disallow')) {
      group.rules.push({ allow: key === 'allow', path: match[2] });
    }
  }
  const named = groups.filter(g => g.agents.includes(bot.toLowerCase()));
  const rules = (named.length ? named : groups.filter(g => g.agents.includes('*'))).flatMap(g => g.rules)
    .filter(r => r.path && ruleMatches(r.path, path))
    .sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow));
  return rules[0]?.allow ?? true;
}

async function get(url) {
  const response = await fetch(url, { headers: { 'user-agent': AGENT }, signal: AbortSignal.timeout(20_000) });
  const decoder = new TextDecoder();
  let text = '';
  for await (const chunk of response.body ?? []) {
    text += decoder.decode(chunk, { stream: true });
    if (text.length > LIMIT) break;
  }
  return { status: response.status, url: response.url, headers: response.headers, text };
}

function schemaTypes(html) {
  const types = new Set();
  let broken = 0;
  const walk = node => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    [node['@type']].flat().filter(Boolean).forEach(t => types.add(t));
    Object.values(node).forEach(walk);
  };
  for (const [, json] of html.matchAll(/<script[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walk(JSON.parse(json)); } catch { broken++; }
  }
  return { types: [...types], broken };
}

const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
const decode = text => text
  .replace(/&#(\d{1,6}|x[\da-f]{1,5});/gi, (_, n) => String.fromCodePoint(Number(/^x/i.test(n) ? `0${n}` : n)))
  .replace(/&(amp|quot|apos|lt|gt|nbsp);/gi, (_, name) => ENTITIES[name.toLowerCase()]);

export function inspectPage(html, robotsHeader = '') {
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map(m => m[0]);
  const meta = name => metas.find(m => new RegExp(`name=["']?${name}["'\\s/>]`, 'i').test(m))
    ?.match(/content=(?:"([^"]*)"|'([^']*)')/i)?.slice(1).find(v => v !== undefined) ?? '';
  const text = html.replace(/<(script|style|noscript|template|title)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
  return {
    title: decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1].trim() ?? ''),
    description: decode(meta('description').trim()),
    noindex: /\b(noindex|none)\b/i.test(`${meta('robots')} ${robotsHeader}`),
    words: text.split(/\s+/).filter(Boolean).length,
    schema: schemaTypes(html),
  };
}

export async function audit(input) {
  const target = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  const page = await get(target);
  const final = new URL(page.url);
  const [robots, sitemap, llms] = await Promise.all(['/robots.txt', '/sitemap.xml', '/llms.txt'].map(p => get(new URL(p, final))));
  const checks = [];
  const add = (level, name, detail) => checks.push({ level, name, detail });

  add(page.status < 400 ? 'pass' : 'fail', 'Page loads', `HTTP ${page.status} at ${page.url}`);
  const rulesFail = robots.status >= 500;
  const rules = robots.status < 300 ? robots.text : '';
  for (const [bot, use] of BOTS) {
    const allowed = !rulesFail && robotsAllows(rules, bot, final.pathname + final.search);
    const training = /training/.test(use);
    add(allowed ? 'pass' : training ? 'info' : 'fail', `${bot} ${allowed ? 'allowed' : 'blocked'}`,
      `${use}${rulesFail ? `; robots.txt returned HTTP ${robots.status}` : ''}`);
  }
  if (page.status < 400) {
    const facts = inspectPage(page.text, page.headers.get('x-robots-tag') ?? '');
    add(facts.noindex ? 'fail' : 'pass', 'Indexing', facts.noindex ? 'The page asks search engines not to list it (noindex).' : 'No noindex tag.');
    add(facts.words >= 150 ? 'pass' : 'warn', 'Text without JavaScript', `${facts.words} words in the raw HTML. Many AI crawlers do not run JavaScript.`);
    add(facts.title ? 'pass' : 'warn', 'Title', facts.title || 'Missing.');
    add(facts.description ? 'pass' : 'warn', 'Meta description', facts.description || 'Missing.');
    add(facts.schema.broken ? 'warn' : facts.schema.types.length ? 'pass' : 'warn', 'Structured data',
      facts.schema.broken ? `${facts.schema.broken} JSON-LD block(s) do not parse.` : facts.schema.types.join(', ') || 'No JSON-LD found.');
  }
  const isXml = sitemap.status < 300 && /<(urlset|sitemapindex)\b/i.test(sitemap.text);
  const listed = rules.match(/^\s*sitemap\s*:\s*(\S+)/im)?.[1];
  add(isXml || listed ? 'pass' : 'warn', 'Sitemap', isXml ? 'Found at /sitemap.xml.' : listed ? `Listed in robots.txt: ${listed}` : 'Not found.');
  const hasLlms = llms.status < 300 && !/<html\b|<!doctype/i.test(llms.text);
  add('info', 'llms.txt', hasLlms ? 'Found.' : 'Not found. Optional: no major assistant has confirmed that it uses this file.');
  return { url: page.url, checks };
}
