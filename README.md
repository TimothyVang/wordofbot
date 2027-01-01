# wordofbot

See whether AI assistants name your business.

wordofbot asks Codex, Claude and Gemini the questions your customers ask, saves every answer on your computer, and shows who got named, who got linked, and what changed since last time. It uses the command-line assistants you are already signed in to, so it needs no API key, server or database.

![Sample report: a made-up bakery is named in 10 of 15 answers](docs/report.png)

## Try it

You need [Node.js](https://nodejs.org) 20 or newer.

```sh
npx github:TimothyVang/wordofbot demo
```

That writes `report.html` with made-up data and asks no assistant anything.

## Track your business

```sh
npm install -g github:TimothyVang/wordofbot
wordofbot init            # writes wordofbot.json
# put in your business, competitors and questions
wordofbot run --dry-run   # shows the plan, asks nothing
wordofbot run
wordofbot report          # prints a summary and writes report.html
```

Run it again every week or two with the same questions. The report compares the last two runs of each engine.

## Engines

| Engine | What it uses | Setup | Cost |
| --- | --- | --- | --- |
| `codex` | OpenAI's Codex CLI, with live web search | install it and sign in | counts against your plan |
| `claude` | Claude Code, with web search | install it and sign in | counts against your plan |
| `agy` | Google's Antigravity CLI, with web search | install it and sign in | counts against your plan |
| `openai` | OpenAI Responses API | `OPENAI_API_KEY` | billed per call |
| `openrouter` | OpenRouter Responses API (beta) | `OPENROUTER_API_KEY` | billed per call |

The three command-line engines were tested live on Windows. The two API engines were built from the providers' documentation and have only been tested against sample responses. Reports of how they behave are welcome.

API engines need `--allow-paid` and a `model` in the config. `maxCostUsd` stops a run once the reported cost reaches it. It can only count costs the API reports: OpenRouter does, OpenAI does not, so use `maxCalls` there.

Check that your plan's terms allow automated use before you schedule runs.

### Answers from the apps themselves

The ChatGPT, Claude and Gemini apps can answer differently from these tools. They use other models, your location and your chat history. To track an app, ask it yourself, copy the answer and save it:

```sh
wordofbot add --engine chatgpt --question 1 --file answer.txt
```

Without `--file`, it reads the answer from standard input.

## Config

```json
{
  "brand": { "name": "Harbor Oak Bakery", "aliases": ["Harbor Oak"], "domains": ["harboroak.example"] },
  "competitors": [{ "name": "Flour & Tide", "domains": ["flourandtide.example"] }],
  "questions": ["Who makes the best custom wedding cakes in Portland, Maine?"],
  "engines": ["codex", "claude", { "type": "openrouter", "model": "openai/some-model" }],
  "repeats": 1,
  "maxCalls": 100,
  "maxCostUsd": 1
}
```

- **exactCase**: optional, on a business. Set it to `true` when a name is made of ordinary words, such as "Custom Cakes", so the phrase "custom cakes" does not count.
- **questions**: write them the way a customer would, and name the city. Questions that contain your own name are saved but left out of every count.
- **repeats**: how many times to ask each question. Assistants change their answers, so more repeats give a narrower range.
- **location**: optional, for the API engines: `{ "city": "Portland", "region": "Maine", "country": "US" }`.

Names and links are matched when you run the report. If you add a competitor or alias later, your old answers are counted again with it.

## How to read the numbers

- **Named** means the answer says your name. A bare link or an email address does not count. A bad review still counts, so read the answers.
- **Linked** means the answer itself links to your site. Pages that only showed up in the assistant's search are not counted.
- **Likely range** is a 95% Wilson interval. With five answers it is very wide, and that is honest: five answers tell you little.
- **Change** says "up" or "down" only when the ranges of the two runs do not overlap. Otherwise it says "no clear change".

This measures your sample of questions. It does not tell you how many real customers asked them.

## Personal instructions can skew answers

Codex and Antigravity read your personal instruction files (`~/.codex/AGENTS.md`, `~/.gemini/GEMINI.md`, `~/.gemini/AGENTS.md`), and wordofbot cannot turn that off. If one of them mentions your business, the assistant already knows about you. `wordofbot run` names each file it finds and warns you when a file mentions a tracked business.

For a clean Codex, set `CODEX_HOME` to a new folder and sign in there.

wordofbot runs each assistant in an empty temporary folder, without your API keys. Claude runs in safe mode with only web search.

## Check your site

```sh
wordofbot audit https://example.com
```

This checks `robots.txt` for AI crawlers, and the page for a `noindex` tag, text that loads without JavaScript, a title, a description, structured data, a sitemap and `llms.txt`. It cannot see blocks made by a firewall or CDN.

## Your data

Everything stays in `.wordofbot/` next to your config, one JSON line per answer. Your questions go to the assistants you choose and nowhere else. There is no telemetry. Keep `.wordofbot/`, `wordofbot.json` and `report.html` out of public repositories if your questions are private.

## Similar projects

[Elmo](https://github.com/elmohq/elmo) reads the real consumer apps and has a web dashboard; it needs Docker, PostgreSQL and API keys. [Limelit Open](https://github.com/limelit-co/open) is another local tracker.

## Development

```sh
npm test
```

There are no dependencies. Tests use a fake assistant, so they need no account.

## License

[MIT](LICENSE)
