import assert from 'node:assert/strict';
import test from 'node:test';
import { analyze, candidateNames, linksIn, mentionsIn } from '../src/detect.js';

const brand = (name, aliases = [], domains = []) => ({ name, aliases, domains });
const acme = brand('Acme', [], ['acme.com']);
const supply = brand('Acme Supply', [], ['acmesupply.com']);

test('a name counts, a longer word, address or bare domain does not', () => {
  for (const yes of ['Try Acme.', "Acme's shop", '**Acme** is good', '(ACME)', 'I like [Acme](https://x.com)', 'Acme, Inc.', 'Call Acme']) {
    assert.deepEqual(mentionsIn(yes, [acme]), ['Acme'], yes);
  }
  for (const no of ['Acmeology', 'see acme.com', 'mail bob@acme.com', 'mail acme@mail.com', 'https://x.com/Acme', '[site](https://acme.com)', 'www.acme.com']) {
    assert.deepEqual(mentionsIn(no, [acme]), [], no);
  }
});

test('a name inside a longer tracked name belongs to the longer one', () => {
  assert.deepEqual(mentionsIn('Acme Supply is fine', [acme, supply]), ['Acme Supply']);
  assert.deepEqual(mentionsIn('Acme Supply, then Acme', [acme, supply]), ['Acme Supply', 'Acme']);
});

test('spelling variants of the same name match', () => {
  assert.deepEqual(mentionsIn('Flour and Tide', [brand('Flour & Tide')]), ['Flour & Tide']);
  assert.deepEqual(mentionsIn('Joe\u2019s  Caf\u00e9', [brand("Joe's Cafe\u0301")]), ["Joe's Cafe\u0301"]);
  assert.deepEqual(mentionsIn('C++ (Shop) rocks', [brand('C++ (Shop)')]), ['C++ (Shop)']);
});

test('exactCase keeps a name made of ordinary words apart from the phrase', () => {
  const generic = { ...brand('Custom Restaurant Furniture'), exactCase: true };
  assert.deepEqual(mentionsIn('They build custom restaurant furniture.', [generic]), []);
  assert.deepEqual(mentionsIn('Try **Custom Restaurant Furniture**.', [generic]), ['Custom Restaurant Furniture']);
});

test('links are read from markdown and plain text without trailing punctuation', () => {
  assert.deepEqual(linksIn('[a](https://a.com/x) and https://b.com/y. Also <https://c.com> [a](https://a.com/x)'),
    ['https://a.com/x', 'https://b.com/y', 'https://c.com']);
});

test('linked means cited in the answer, on the domain or a subdomain, not just found in a search', () => {
  const config = { brand: acme, competitors: [] };
  const at = (answer, extra) => analyze({ question: 'q', answer, ...extra }, config).linked;
  assert.equal(at('[x](https://shop.acme.com/a)'), true);
  assert.equal(at('[x](https://notacme.com)'), false);
  assert.equal(at('nothing', { retrieved: ['https://acme.com'] }), false);
  assert.equal(at('nothing', { citations: ['https://www.acme.com/'] }), true);
});

test('untracked names come from list items, not from labels or tracked brands', () => {
  const answer = '1. **North Pier** is good\n- **Price:** low\n- **Acme** ok\n- **Hours**: 9\n- [Oak Shop](https://o.com) nice';
  assert.deepEqual(candidateNames(answer, [acme]), ['North Pier', 'Oak Shop']);
});
