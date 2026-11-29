// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installTogoHost } from './host.ts';
import { playTogo, type TogoGame } from './game.ts';

let root: HTMLElement, game: TogoGame;
const button = (label: string) => [...root.querySelectorAll('button')].find(node => node.textContent === label || node.getAttribute('aria-label')?.endsWith(label)) as HTMLButtonElement;
const press = (node: Element) => node.dispatchEvent(new Event('click', { bubbles: true }));

beforeEach(() => {
  vi.useFakeTimers();
  installTogoHost({ locale: () => 'en' });
  root = document.createElement('div');
  document.body.append(root);
  game = playTogo(root);
});
afterEach(() => { game.dispose(); vi.useRealTimers(); root.remove(); });

describe('COFFEE TO GO page', () => {
  it('opens on a card for the day, and the bench waits behind it', () => {
    expect(root.querySelector('.ctg-card h2')?.textContent).toBe('Day 1');
    expect(root.querySelector('.ctg-scrim')?.hasAttribute('hidden')).toBe(false);
    expect((root.querySelector('.ctg-hand') as HTMLButtonElement).disabled).toBe(true);
    expect(document.activeElement?.className).toBe('ctg-go');
  });

  it('opens the window, picks a drink, and tosses it again', () => {
    press(button('Open the window'));
    expect(root.querySelector('.ctg-scrim')?.hasAttribute('hidden')).toBe(true);
    const latte = button('Drink: Latte');
    expect(latte.disabled).toBe(false);
    press(latte);
    expect(latte.getAttribute('aria-pressed')).toBe('true');
    // A hot latte: the ice buttons are off, and there is nothing in the cup to hand over.
    expect((root.querySelector('.ctg-hand') as HTMLButtonElement).disabled).toBe(true);
    expect(button('No ice').disabled).toBe(true);
    press(button('Toss'));
    expect(latte.getAttribute('aria-pressed')).toBe('false');
  });

  it('pours while the button is held, and not after it is let go', () => {
    press(button('Open the window'));
    press(button('Drink: Americano'));
    const pour = button('Hold to pour');
    pour.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    vi.advanceTimersByTime(1000);
    pour.dispatchEvent(new Event('pointerup', { bubbles: true }));
    const note = root.querySelector('.ctg-cup-note')!.textContent!;
    const poured = Number(/(\d+)%/.exec(note)?.[1]);
    expect(poured).toBeGreaterThan(25);
    expect(poured).toBeLessThan(55);
    vi.advanceTimersByTime(1000);
    expect(root.querySelector('.ctg-cup-note')!.textContent).toBe(note);
  });

  it('brings the first guest up the street by the clock', () => {
    press(button('Open the window'));
    expect(root.querySelector('.ctg-quiet')?.hasAttribute('hidden')).toBe(false);
    vi.advanceTimersByTime(30_000);
    expect(root.querySelector('.ctg-quiet')?.hasAttribute('hidden')).toBe(true);
  });

  it('keeps the clock still behind the notebook', () => {
    press(button('Open the window'));
    press(button('Notebook'));
    expect(root.querySelector('.ctg-notebook h2')?.textContent).toBe('Notebook');
    expect(root.querySelectorAll('.ctg-regular').length).toBe(3);
    vi.advanceTimersByTime(30_000);
    press(root.querySelector('.ctg-x')!);
    expect(root.querySelector('.ctg-quiet')?.hasAttribute('hidden')).toBe(false);
  });

  it('speaks the page\'s language', () => {
    game.dispose();
    installTogoHost({ locale: () => 'zh-TW' });
    game = playTogo(root);
    expect(root.querySelector('.ctg-card h2')?.textContent).toBe('第 1 天');
    expect(root.querySelector('.ctg-open-book')?.textContent).toBe('筆記本');
  });

  it('lets go of the page when it is disposed', () => {
    game.dispose();
    expect(root.childElementCount).toBe(0);
  });
});
