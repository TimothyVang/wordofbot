const LINK = /\[([^\]]*)\]\(\s*<?(https?:\/\/[^\s)>]+)>?[^)]*\)/gi;
const BARE_URL = /https?:\/\/[^\s<>"'`\])}]+/gi;

const fold = text => text.normalize('NFKC').replace(/[\u2018\u2019\u02BC]/g, "'").replace(/[\u2010-\u2015]/g, '-');

/** Text a reader sees: link targets and emphasis marks removed, so a URL alone is never a mention. */
const visibleText = markdown => fold(markdown.replace(LINK, '$1').replace(BARE_URL, ' ').replace(/[*`]|__/g, ''));

export function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

export const hostMatches = (host, domains) => domains.some(d => host === d || host.endsWith(`.${d}`));

export function linksIn(markdown) {
  const urls = [...markdown.matchAll(LINK)].map(m => m[2]);
  const rest = markdown.replace(LINK, ' ');
  for (const [url] of rest.matchAll(BARE_URL)) urls.push(url.replace(/[.,;:!?*_]+$/, ''));
  return [...new Set(urls)].filter(hostOf);
}

function patternFor(alias, exactCase) {
  const body = fold(alias).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+').replace(/\\s\+(?:&|and)\\s\+/gi, '\\s+(?:&|and)\\s+');
  // The edges reject longer words, email addresses and bare domains such as "acme.com".
  return new RegExp(`(?<![\\p{L}\\p{N}@/]|[\\p{L}\\p{N}]\\.)${body}(?![\\p{L}\\p{N}@]|\\.[A-Za-z]{2,}(?![\\p{L}\\p{N}]))`, exactCase ? 'gu' : 'giu');
}

/** Brand names in the order the answer first uses them. A name inside a longer tracked name is not counted. */
export function mentionsIn(markdown, brands) {
  const text = visibleText(markdown);
  const hits = brands.flatMap(brand => [brand.name, ...brand.aliases].flatMap(alias =>
    [...text.matchAll(patternFor(alias, brand.exactCase))].map(m => ({ name: brand.name, start: m.index, end: m.index + m[0].length }))));
  const kept = hits.filter(a => !hits.some(b => b.name !== a.name
    && b.start <= a.start && b.end >= a.end && b.end - b.start > a.end - a.start));
  kept.sort((a, b) => a.start - b.start);
  return [...new Set(kept.map(h => h.name))];
}

/** Bold names and link labels at the start of a list item or heading: likely businesses the config does not track. */
export function candidateNames(markdown, brands) {
  const names = new Set();
  for (const line of markdown.split('\n')) {
    const match = line.match(/^\s*(?:[-*+]|\d+[.)]|#{1,6})\s+(?:\d+[.)]\s+)?(?:\*\*\[?([^*\]]{3,60})\]?(?:\([^)]*\))?\*\*|\[([^\]]{3,60})\]\()(.?)/);
    const name = (match?.[1] ?? match?.[2])?.trim();
    if (!name || /[:?]$/.test(name) || (match[3] === ':') || !/^[\p{Lu}\p{N}]/u.test(name)) continue;
    if (!mentionsIn(name, brands).length) names.add(name);
  }
  return [...names];
}

export function analyze(record, config) {
  const brands = [config.brand, ...config.competitors];
  const order = mentionsIn(record.answer, brands);
  const cited = [...new Set([...linksIn(record.answer), ...(record.citations ?? [])])];
  const hosts = [...new Set(cited.map(hostOf).filter(Boolean))];
  return {
    ...record,
    mentioned: order,
    named: order.includes(config.brand.name),
    first: order[0] === config.brand.name,
    cited,
    hosts,
    linked: hosts.some(h => hostMatches(h, config.brand.domains)),
    branded: mentionsIn(record.question, [config.brand]).length > 0,
    candidates: candidateNames(record.answer, brands),
  };
}
