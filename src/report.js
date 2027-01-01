const escapeHtml = value => String(value).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const percent = share => `${Math.round(share * 100)}%`;
const range = r => `${percent(r.low)} to ${percent(r.high)}`;
const day = run => run.slice(0, 10);

/** Fills a template with escaped values. Nested templates and lists of them pass through unchanged. */
class Html { constructor(text) { this.text = text; } }
const html = (parts, ...values) => new Html(parts.reduce((out, part, i) => {
  const value = values[i - 1];
  const list = Array.isArray(value) ? value : [value ?? ''];
  return out + list.map(v => v instanceof Html ? v.text : escapeHtml(v)).join('') + part;
}));

const changeText = previous => previous
  ? `${previous.change} since ${day(previous.run)} (${previous.before.hits} of ${previous.before.total} before, ${previous.now.hits} of ${previous.now.total} now)`
  : 'first run';

export function renderText(summary) {
  const lines = [`How often AI assistants name ${summary.brand}`, ''];
  for (const e of summary.engines) {
    lines.push(e.engine);
    if (e.named.total) {
      lines.push(`  named   ${e.named.hits} of ${e.named.total} answers (${percent(e.named.share)}, likely range ${range(e.named)})`);
      lines.push(`  first   ${e.first.hits}    linked   ${e.linked.hits}`);
      lines.push(`  ${changeText(e.previous)}`);
    } else lines.push('  only questions that already contain your name');
  }
  lines.push('', 'Who gets named');
  for (const b of summary.leaderboard) lines.push(`  ${String(b.named.hits).padStart(3)} of ${b.named.total}  ${b.name}${b.you ? '  (you)' : ''}`);
  if (summary.gaps.length) {
    lines.push('', 'Sites cited when you are missing');
    for (const g of summary.gaps.slice(0, 8)) lines.push(`  ${String(g.answers).padStart(3)}  ${g.host}`);
  }
  if (summary.untracked.length) {
    lines.push('', 'Names you do not track yet');
    for (const u of summary.untracked.slice(0, 8)) lines.push(`  ${String(u.answers).padStart(3)}  ${u.name}`);
  }
  return lines.join('\n');
}

const link = url => html`<a href="${url}" rel="noreferrer nofollow">${url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a>`;

const answerRow = (answer, brand) => html`
      <details>
        <summary>
          <span class="engine">${answer.engine}</span>
          <span class="names">${answer.mentioned.length
            ? answer.mentioned.map((n, i) => html`${i ? ', ' : ''}${n === brand ? html`<mark>${n}</mark>` : n}`)
            : html`<span class="muted">none of the tracked businesses</span>`}</span>
          ${answer.linked ? html`<span class="tag">linked</span>` : ''}
        </summary>
        <pre>${answer.answer}</pre>
        ${answer.cited.length ? html`<p class="muted">Cited</p><ul class="links">${answer.cited.map(u => html`<li>${link(u)}</li>`)}</ul>` : ''}
        ${answer.searches?.length ? html`<p class="muted">Searched for</p><ul class="links">${answer.searches.map(s => html`<li>${s}</li>`)}</ul>` : ''}
      </details>`;

const tallyTable = (title, note, head, rows) => rows.length ? html`
    <section>
      <h2>${title}</h2>
      <p class="muted">${note}</p>
      <table><thead><tr><th>${head}</th><th class="num">Answers</th></tr></thead>
      <tbody>${rows.slice(0, 15).map(([label, n]) => html`<tr><td>${label}</td><td class="num">${n}</td></tr>`)}</tbody></table>
    </section>` : '';

const STYLE = `
:root{color-scheme:light dark;--bg:#f7f6f2;--fg:#1d211f;--muted:#626a66;--line:#d9d8d1;--you:#0b6b53;--them:#b9bdb8;--mark:#cfeee2}
@media(prefers-color-scheme:dark){:root{--bg:#151817;--fg:#e9ebe8;--muted:#9aa39e;--line:#303633;--you:#4cc9a4;--them:#56605b;--mark:#1d4a3d}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,"Segoe UI",sans-serif}
main{max-width:920px;margin:0 auto;padding:48px 20px 80px}
h1{font-size:clamp(1.7rem,4.5vw,2.5rem);line-height:1.15;letter-spacing:-.02em;margin:0 0 10px;text-wrap:balance}
h2{font-size:1.2rem;margin:52px 0 6px}
h3{font-size:1rem;margin:26px 0 6px}
p{margin:0 0 12px;max-width:68ch}
.muted{color:var(--muted)}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{text-align:left;padding:10px 12px 10px 0;border-bottom:1px solid var(--line);vertical-align:top}
th{font-weight:600;font-size:.875rem;color:var(--muted)}
.num{text-align:right;padding-right:0}
.scroll{overflow-x:auto}
td small{display:block;color:var(--muted)}td:first-child small{white-space:nowrap}
.bars{display:grid;grid-template-columns:minmax(110px,max-content) 1fr max-content;gap:10px 14px;align-items:center;margin-top:16px}
.bar{height:14px;background:var(--line)}
.bar i{display:block;height:100%;background:var(--them)}
.you{font-weight:650}.you+.bar i{background:var(--you)}
details{border-top:1px solid var(--line)}
summary{display:flex;flex-wrap:wrap;gap:4px 14px;padding:10px 0;cursor:pointer}
summary:focus-visible,a:focus-visible{outline:2px solid var(--you);outline-offset:3px}
.engine{min-width:110px;color:var(--muted)}
.names{flex:1;min-width:180px}
mark{background:var(--mark);color:inherit;padding:1px 4px}
.tag{color:var(--you);font-size:.875rem}
pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;border-left:2px solid var(--line);padding-left:16px;margin:4px 0 16px;max-width:72ch}
.links{margin:0 0 16px;padding-left:18px;overflow-wrap:anywhere}
a{color:var(--you)}
footer{margin-top:60px;color:var(--muted);font-size:.9rem}`;

export function renderHtml(summary) {
  const { brand } = summary;
  const total = summary.leaderboard[0].named.total;
  const hits = summary.leaderboard.find(b => b.you).named.hits;
  const page = html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${brand} in AI answers</title>
<style>${new Html(STYLE)}</style>
</head>
<body>
<main>
  <h1>${total ? `AI assistants named ${brand} in ${hits} of ${total} answers` : `${brand} in AI answers`}</h1>
  <p class="muted">Latest run of each assistant. Questions that already contain the name ${brand} are listed below but left out of every count.</p>

  <section>
    <h2>By assistant</h2>
    <div class="scroll"><table>
      <thead><tr><th>Assistant</th><th>Named</th><th>Named first</th><th>Linked to you</th><th>Change</th></tr></thead>
      <tbody>${summary.engines.map(e => html`<tr>
        <td>${e.engine}<small>${day(e.run)}</small></td>
        ${e.named.total ? html`<td>${e.named.hits} of ${e.named.total}<small>likely range ${range(e.named)}</small></td>
        <td>${e.first.hits}</td><td>${e.linked.hits}</td>` : html`<td colspan="3" class="muted">only questions with your name</td>`}
        <td>${e.previous ? html`${e.previous.change}<small>${e.previous.before.hits} of ${e.previous.before.total} on ${day(e.previous.run)}, same questions</small>` : html`<span class="muted">first run</span>`}</td>
      </tr>`)}</tbody>
    </table></div>
  </section>

  ${total ? html`<section>
    <h2>Who gets named</h2>
    <div class="bars">${summary.leaderboard.map(b => html`
      <span class="${b.you ? 'you' : 'them'}">${b.name}</span><span class="bar"><i style="width:${Math.round(b.named.share * 100)}%"></i></span><span>${b.named.hits} of ${total}</span>`)}
    </div>
  </section>` : ''}

  ${tallyTable('Sites cited when you are missing', 'Assistants used these sites in answers that left you out. A listing or mention there may help.', 'Site', summary.gaps.map(g => [g.host, g.answers]))}
  ${tallyTable('Names you do not track yet', 'These stood out in two or more answers. Add real competitors to your config and run the report again.', 'Name', summary.untracked.map(u => [u.name, u.answers]))}

  <section>
    <h2>Every answer</h2>
    ${summary.questions.map(q => html`<h3>${q.question}</h3>${q.answers.map(a => answerRow(a, brand))}`)}
  </section>

  <footer>
    <p>The likely range is a 95% Wilson interval. Change says "up" or "down" only when the two ranges do not overlap. Answers from command-line tools and APIs can differ from what people see in the apps.</p>
  </footer>
</main>
</body>
</html>
`;
  return page.text;
}
