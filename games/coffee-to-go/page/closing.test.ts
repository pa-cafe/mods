// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { buildUi, showCard } from './ui.ts';

describe('Coffee To Go closing card', () => {
  it('puts a quieter second button beside the way on, and runs it on a press', () => {
    const root = document.createElement('div'), ui = buildUi(root), run = vi.fn(), go = vi.fn();
    showCard(ui, { title: 'The window is shut', action: 'Play again', aside: { label: 'Share this season', run } }, go);
    expect(ui.notice.hidden).toBe(true);
    expect([...root.querySelectorAll('.ctg-card > button')].map(node => node.textContent)).toEqual(['Share this season', 'Play again']);
    (root.querySelector('.ctg-aside') as HTMLButtonElement).click();
    expect([run.mock.calls.length, go.mock.calls.length]).toEqual([1, 0]);
  });
});
