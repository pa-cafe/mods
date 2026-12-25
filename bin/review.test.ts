import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { review } from './review.ts';

let folder: string, said: string;
const write = (text: string) => { said += text; };
beforeEach(async () => { folder = await mkdtemp(join(tmpdir(), 'mod-review-')); said = ''; });
afterEach(() => rm(folder, { recursive: true, force: true }));

it('finds nothing to fix in the recipes this repo ships', async () => {
  expect(await review(['recipe', new URL('../recipes/automation', import.meta.url).pathname], write), said).toBe(0);
});

it('reads a folder without following links, says what it did not read, and exits 1 when something must be fixed', async () => {
  await mkdir(join(folder, 'art'));
  await writeFile(join(folder, 'SKILL.md'), '# no front matter');
  await writeFile(join(folder, 'art', 'cup.png'), Buffer.from([0x89, 0, 1]));
  await symlink('/etc/hosts', join(folder, 'hosts.md'));
  expect(await review(['skill', folder, '--json'], write)).toBe(1);
  expect(JSON.parse(said)).toMatchObject({ kind: 'skill', problems: [{ code: 'contract', path: 'SKILL.md' }], skipped: ['art/cup.png', 'hosts.md'] });
});

it('prints how to use it for a kind it does not know', async () => {
  expect(await review(['game', folder], write)).toBe(2);
  expect(said).toContain('Usage:');
});
