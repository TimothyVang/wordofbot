import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { audit, inspectPage, robotsAllows } from '../src/audit.js';

test('robots.txt follows RFC 9309', () => {
  const robots = 'User-agent: *\nDisallow: /\n\nUser-agent: GPTBot\nUser-agent: Bingbot\nDisallow: /private\nAllow: /private/ok$\nDisallow:';
  assert.equal(robotsAllows(robots, 'Googlebot', '/'), false);
  assert.equal(robotsAllows(robots, 'gptbot', '/'), true);
  assert.equal(robotsAllows(robots, 'Bingbot', '/private/x'), false);
  assert.equal(robotsAllows(robots, 'GPTBot', '/private/ok'), true);
  assert.equal(robotsAllows('User-agent: *\nDisallow: /a\nAllow: /a', 'X', '/a'), true);
  assert.equal(robotsAllows('User-agent: *\nDisallow: /*.pdf$', 'X', '/f.pdf?x'), true);
  assert.equal(robotsAllows('', 'X', '/'), true);
});

test('page facts come from visible HTML', () => {
  const f = inspectPage(`<title>Hi &amp; bye&#39;s</title><meta content="A 'quoted' line" name="description"><meta name=robots content="noindex">
    <script>lots of words here</script><script type="application/ld+json">{"@graph":[{"@type":"Bakery"}]}</script><p>two words</p>`);
  assert.deepEqual([f.title, f.description, f.noindex, f.words, f.schema.types], ["Hi & bye's", "A 'quoted' line", true, 2, ['Bakery']]);
});

test('a live page blocked for an AI search bot fails, and an HTML fallback is not llms.txt', async t => {
  const server = createServer((req, res) => {
    if (req.url === '/robots.txt') return res.end('User-agent: OAI-SearchBot\nDisallow: /');
    if (req.url === '/sitemap.xml') { res.statusCode = 404; return res.end(); }
    res.end('<!doctype html><html><title>Shop</title><p>short</p></html>');
  }).listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const { checks } = await audit(`http://127.0.0.1:${server.address().port}/`);
  const level = name => checks.find(c => c.name.startsWith(name)).level;
  assert.equal(level('OAI-SearchBot'), 'fail');
  assert.equal(level('Googlebot'), 'pass');
  assert.equal(level('Sitemap'), 'warn');
  assert.match(checks.find(c => c.name === 'llms.txt').detail, /Not found/);
});
