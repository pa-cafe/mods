import { expect, it } from 'vitest';
import { dataModKinds } from './check.ts';
import { modGroupOf, readListing, repeatedListings, type Listing } from './listing.ts';

const good: Listing = {
  format: 'pa-cafe-listing', version: 1, id: 'pour-over-notes', kind: 'skill', repo: 'acme/skills', path: 'skills/pour-over', commit: 'a'.repeat(40),
  title: '手沖筆記', summary: 'Keeps a log of each brew.', author: { name: 'Acme', url: 'https://github.com/acme' }, license: 'MIT',
};
const problems = (change: object, name = 'pour-over-notes.json') => readListing(name, JSON.stringify({ ...good, ...change })).problems;

it('reads a listing, for a folder or a whole repo', () => {
  expect(readListing('pour-over-notes.json', JSON.stringify(good)).listing).toEqual(good);
  expect(problems({ path: '' })).toEqual([]);
});

it.each([
  ['a branch in place of a commit', { commit: 'main' }], ['a short commit', { commit: 'abcdef1' }],
  ['a repo that is an address', { repo: 'https://github.com/acme/skills' }], ['a repo named ..', { repo: 'acme/..' }],
  ['a path that climbs out', { path: 'skills/../../x' }], ['a path from the root', { path: '/skills' }], ['a path that ends in a slash', { path: 'skills/' }],
  ['a link that is not https', { author: { name: 'Acme', url: 'javascript:alert(1)' } }],
  ['a title over two lines', { title: 'Brew\nApproved' }], ['a title with a direction override', { title: 'Brew\u202E' }], ['a blank title', { title: ' ' }],
  ['a kind that is code', { kind: 'game' }], ['a field it does not know', { approved: true }], ['an id with a slash', { id: '../x' }],
])('refuses %s', (_what, change) => { expect(problems(change)).not.toEqual([]); });

it('holds the file name to the id, and refuses what is not JSON', () => {
  expect(problems({}, 'other.json')).toEqual(['Must be named pour-over-notes.json, after its id.']);
  expect(readListing('pour-over-notes.json', '{').problems).toEqual(['Is not JSON.']);
});

it('puts what a room holds under rooms, and pictures under looks', () => {
  expect(dataModKinds.map((kind) => [kind, modGroupOf[kind]])).toEqual([['skill', 'room'], ['course', 'room'], ['character', 'look'], ['look-pack', 'look'], ['recipe', 'room'], ['room', 'room']]);
});

it('finds one mod listed under two ids', () => {
  expect(repeatedListings([good, { ...good, id: 'again', repo: 'Acme/Skills' }, { ...good, id: 'other', path: 'skills/other' }])).toEqual(['again lists the same mod as pour-over-notes.']);
});
