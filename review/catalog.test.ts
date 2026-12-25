import { expect, it } from 'vitest';
import { readCatalog, readStopped, stoppedBy, writeCatalog, type Stopped } from './catalog.ts';
import type { Listing } from './listing.ts';

const a = 'a'.repeat(40), b = 'b'.repeat(40);
const stopped: Stopped = { format: 'pa-cafe-stopped', version: 1, id: 'leaky', repo: 'Acme/Skills', path: 'skills/leaky', commits: [a], reason: 'Sends notes to another site.' };
const listing: Listing = { format: 'pa-cafe-listing', version: 1, id: 'brew', kind: 'skill', repo: 'acme/skills', path: 'skills/brew', commit: a, title: 'Brew', summary: 'Brew coffee', author: { name: 'Acme', url: 'https://github.com/acme' }, license: 'MIT' };

it('stops a folder and what is in it, at the named commits', () => {
  const hit = (path: string, commit = a, entry = stopped) => Boolean(stoppedBy([entry], { repo: 'acme/skills', path, commit }));
  expect(['skills/leaky', 'skills/leaky/deep', 'skills/leaky2', 'skills', ''].map((path) => hit(path))).toEqual([true, true, false, false, false]);
  expect(hit('skills/leaky', b)).toBe(false);
  const always = { ...stopped, commits: undefined };
  expect(hit('skills/leaky', b, always)).toBe(true);
  expect(hit('anything', a, { ...stopped, path: '' })).toBe(true);
  expect(stoppedBy([always], { repo: 'acme/other', path: 'skills/leaky', commit: a })).toBeUndefined();
});

it('reads a stopped mod, and refuses one with no commit in its list or another name', () => {
  expect(readStopped('leaky.json', JSON.stringify(stopped)).stopped).toEqual(stopped);
  expect(readStopped('leaky.json', JSON.stringify({ ...stopped, commits: [] })).problems).not.toEqual([]);
  expect(readStopped('leaky.json', JSON.stringify({ ...stopped, commits: ['main'] })).problems).not.toEqual([]);
  expect(readStopped('other.json', JSON.stringify(stopped)).problems).toEqual(['Must be named leaky.json, after its id.']);
  expect(readStopped('leaky.json', '{').problems).toEqual(['Is not JSON.']);
});

it('reads back what it wrote, and leaves out what a newer file may hold', () => {
  expect(readCatalog(writeCatalog({ listings: [listing], stopped: [stopped] }))).toEqual({ listings: [listing], stopped: [stopped] });
  const newer = JSON.stringify({ format: 'pa-cafe-catalog', version: 1, listings: [{ ...listing, kind: 'planet' }, listing], stopped: [], more: true });
  expect(readCatalog(newer)).toEqual({ listings: [listing], stopped: [] });
  for (const text of ['{', '[]', '{"format":"pa-cafe-catalog","version":2,"listings":[],"stopped":[]}', '<html>']) expect(readCatalog(text)).toBeNull();
});
