// @vitest-environment happy-dom
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { motionOff, watchMotion } from './motion.ts';

afterEach(() => { delete document.documentElement.dataset.motion; });

it('keeps motion on until the house switch turns it off, whatever the system asks for', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  expect(motionOff()).toBe(false);
  document.documentElement.dataset.motion = 'off';
  expect(motionOff()).toBe(true);
  vi.unstubAllGlobals();
});

it('follows the switch while a game is open, and stops when the game closes', async () => {
  const seen: boolean[] = [], stop = watchMotion(off => seen.push(off));
  document.documentElement.dataset.motion = 'off';
  await vi.waitFor(() => expect(seen).toEqual([false, true]));
  delete document.documentElement.dataset.motion;
  await vi.waitFor(() => expect(seen).toEqual([false, true, false]));
  stop();
  document.documentElement.dataset.motion = 'off';
  await new Promise(done => setTimeout(done, 20));
  expect(seen).toHaveLength(3);
});

it('leaves no game reading the system setting', () => {
  const games = join(import.meta.dirname, '../..');
  const readers = readdirSync(games, { recursive: true, encoding: 'utf8' })
    .filter(file => /\.(ts|css|html)$/.test(file) && !file.endsWith('.test.ts'))
    .filter(file => readFileSync(join(games, file), 'utf8').includes('prefers-reduced-motion'));
  expect(readers).toEqual([]);
});
