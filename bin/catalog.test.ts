import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { readCatalog } from '../review/catalog.ts';
import { catalog, gather } from './catalog.ts';

let home: string;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'catalog-test-')); for (const folder of ['listings', 'stopped']) { mkdirSync(join(home, folder)); writeFileSync(join(home, folder, 'README.md'), '# x'); } });
afterEach(() => { rmSync(home, { recursive: true, force: true }); });
const a = 'a'.repeat(40);
const list = (id: string, path: string) => { writeFileSync(join(home, `listings/${id}.json`), JSON.stringify({ format: 'pa-cafe-listing', version: 1, id, kind: 'skill', repo: 'acme/skills', path, commit: a, title: id, summary: id, author: { name: 'Acme', url: 'https://github.com/acme' }, license: 'MIT' })); };
const stop = (id: string, path: string) => { writeFileSync(join(home, `stopped/${id}.json`), JSON.stringify({ format: 'pa-cafe-stopped', version: 1, id, repo: 'acme/skills', path, reason: 'Bad.' })); };

it('this repo’s own listings and stopped mods are sound', async () => { expect((await gather(join(import.meta.dirname, '..'))).problems).toEqual([]); });

it('writes one file of both, and nothing when a listed mod is also stopped', async () => {
  list('brew', 'brew'); stop('leaky', 'leaky');
  let said = '', wrong = ''; const run = () => { said = ''; wrong = ''; return catalog(home, (text) => { said += text; }, (text) => { wrong += text; }); };
  expect(await run()).toBe(0);
  expect(readCatalog(said)).toMatchObject({ listings: [{ id: 'brew' }], stopped: [{ id: 'leaky' }] });
  list('drip', 'leaky/drip'); list('again', 'brew'); writeFileSync(join(home, 'stopped/note.txt'), 'x');
  expect(await run()).toBe(1); expect(said).toBe('');
  for (const problem of ['listings/drip.json lists a mod that stopped/leaky.json stops.', 'lists the same mod', 'stopped/note.txt: Is not JSON.']) expect(wrong).toContain(problem);
});
