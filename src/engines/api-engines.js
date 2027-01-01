const TIMEOUT_MS = 180_000;
const unique = list => [...new Set(list.filter(Boolean))];

/** Reads the OpenAI Responses shape, which OpenRouter also returns. */
export function parseResponses(body) {
  const output = body.output ?? [];
  const parts = output.filter(o => o.type === 'message').flatMap(o => o.content ?? []).filter(c => c.type === 'output_text');
  return {
    answer: parts.map(p => p.text).join('\n'),
    model: body.model,
    citations: unique(parts.flatMap(p => p.annotations ?? [])
      .filter(a => a.type === 'url_citation').map(a => a.url ?? a.url_citation?.url)),
    searches: unique(output.filter(o => o.type?.includes('web_search'))
      .flatMap(o => o.action?.queries ?? [o.action?.query])),
    retrieved: [],
    usage: body.usage,
    costUsd: body.usage?.cost,
  };
}

async function post(url, key, body) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 300)}`);
  const parsed = parseResponses(JSON.parse(text));
  if (!parsed.answer.trim()) throw new Error('The API returned no answer text.');
  return parsed;
}

const place = location => location ? { user_location: { type: 'approximate', ...location } } : {};

export const openai = {
  keyName: 'OPENAI_API_KEY',
  needsModel: true,
  instructions: () => [],
  ask: (question, { model, location }) => post('https://api.openai.com/v1/responses', process.env.OPENAI_API_KEY, {
    model, input: question, store: false, tools: [{ type: 'web_search', ...place(location) }],
  }),
};

export const openrouter = {
  keyName: 'OPENROUTER_API_KEY',
  needsModel: true,
  instructions: () => [],
  ask: (question, { model, location }) => post('https://openrouter.ai/api/v1/responses', process.env.OPENROUTER_API_KEY, {
    model, input: question, tools: [{ type: 'openrouter:web_search', parameters: { max_uses: 3, ...place(location) } }],
  }),
};
