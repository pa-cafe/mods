import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { readListing, repeatedListings } from '../review/listing.ts';
import { fetchMod, listing } from './listing.ts';

let home: string, origin: string, first: string, second: string, loose: string;
const git = (...args: string[]) => execFileSync('git', ['-C', origin, '-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' }).trim();
const save = (message: string) => { git('add', '-A'); git('commit', '-qm', message); return git('rev-parse', 'HEAD'); };
const skill = (body: string) => `---\nname: brew\ndescription: Brew coffee\nlicense: MIT\n---\n${body}`;
beforeAll(() => {
  home = mkdtempSync(join(tmpdir(), 'listing-test-')); origin = join(home, 'origin'); mkdirSync(join(origin, 'skills/brew'), { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'main', origin]);
  for (const name of ['uploadpack.allowFilter', 'uploadpack.allowAnySHA1InWant']) git('config', name, 'true');
  writeFileSync(join(origin, 'secret.md'), 'outside the mod');
  writeFileSync(join(origin, 'skills/brew/SKILL.md'), skill('First.'));
  writeFileSync(join(origin, 'skills/brew/cup.png'), Buffer.from([0x89, 0, 1]));
  symlinkSync('/etc/hosts', join(origin, 'skills/brew/hosts.md'));
  first = save('first');
  writeFileSync(join(origin, 'skills/brew/SKILL.md'), skill('Second.')); second = save('second');
  // A commit the server holds and no branch does, as GitHub does with a fork's.
  git('checkout', '-q', '--detach'); writeFileSync(join(origin, 'skills/brew/SKILL.md'), skill('Not theirs.')); loose = save('loose'); git('checkout', '-q', 'main');
});
afterAll(() => { rmSync(home, { recursive: true, force: true }); });
const fetch = (commit: string, path = 'skills/brew') => fetchMod({ repo: 'acme/skills', path, commit }, `file://${origin}`);

it('reads the mod at the listed commit, not the newest, and follows no link', async () => {
  expect(await fetch(first)).toEqual({ files: [{ path: 'SKILL.md', text: skill('First.') }], skipped: ['hosts.md', 'cup.png'] });
  expect((await fetch(second, 'skills/brew/SKILL.md')).files).toEqual([{ path: 'SKILL.md', text: skill('Second.') }]);
  expect((await fetch(first, '')).files.map((file) => file.path)).toEqual(['secret.md', 'skills/brew/SKILL.md']);
});

it('refuses a commit no branch holds, a commit that is not there and an empty path', async () => {
  await expect(fetch(loose)).rejects.toThrow('No branch or tag');
  await expect(fetch('0'.repeat(40))).rejects.toThrow('No branch or tag');
  await expect(fetch(first, 'skills/none')).rejects.toThrow('has nothing at skills/none');
});

it('reports each listing and exits 1 when the file or the mod must be fixed', async () => {
  const file = (id: string, change: object = {}) => {
    const at = join(home, `${id}.json`);
    writeFileSync(at, JSON.stringify({ format: 'pa-cafe-listing', version: 1, id, kind: 'skill', repo: 'acme/skills', path: 'skills/brew', commit: first, title: 'Brew', summary: 'Brew coffee', author: { name: 'Acme', url: 'https://github.com/acme' }, license: 'MIT', ...change }));
    return at;
  };
  let said = ''; const write = (text: string) => { said += text; };
  const from = (item: { path: string; commit: string }) => fetch(item.commit, item.path);
  expect(await listing([file('brew')], write, from), said).toBe(0);
  expect(said).toContain(`https://github.com/acme/skills/tree/${first}/skills/brew`);
  said = '';
  expect(await listing([file('branch', { commit: 'main', 'x\n::error::forged': 1 }), file('loose', { commit: loose }), file('brew')], write, from)).toBe(1);
  expect(said).not.toContain('\n::');
  expect(said).toContain('commit: must be the full 40-character commit'); expect(said).toContain('No branch or tag'); expect(said).toContain('Nothing to fix.');
  const forged = async () => ({ files: [{ path: 'x\n::error::forged/SKILL.md', text: 'x' }, { path: 'SKILL.md', text: 'none' }], skipped: ['a\n::warning::b'] });
  said = ''; await listing([file('brew')], write, forged);
  expect(said.split('\n').filter((row) => row.trimStart().startsWith('::'))).toEqual([]);
  expect(await listing([], write)).toBe(2);
});

it('holds every listing in this repo to the format', () => {
  const folder = new URL('../listings/', import.meta.url);
  const read = readdirSync(folder).filter((name) => name !== 'README.md').map((name) => ({ name, ...readListing(name, readFileSync(new URL(name, folder), 'utf8')) }));
  expect(read.filter((item) => !item.listing).map(({ name, problems: found }) => ({ name, found }))).toEqual([]);
  expect(repeatedListings(read.flatMap((item) => item.listing ? [item.listing] : []))).toEqual([]);
});
