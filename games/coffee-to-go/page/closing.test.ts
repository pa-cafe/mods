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

  it('presents the season total before a scene notice and never puts it on a second card', () => {
    const root = document.createElement('div'), ui = buildUi(root);
    showCard(ui, { title: 'The window is shut', rows: [['Total', '480']], action: 'Play again', aside: { label: 'Share', run: vi.fn() } }, vi.fn());
    expect(root.querySelector('.ctg-card-info dl')!.nextElementSibling).toBe(ui.notice);
    expect(root.querySelectorAll('.ctg-notice')).toHaveLength(1);
  });

  it.each(['done', 'failed'])('keeps share focused and ignores repeat activations until the share is %s', async outcome => {
    const root = document.createElement('div'), ui = buildUi(root);
    document.body.appendChild(root);
    try {
      let done!: () => void, fail!: (error: Error) => void;
      const request = new Promise<void>((resolve, reject) => { done = resolve; fail = reject; });
      const run = vi.fn(() => request);
      showCard(ui, { title: 'The window is shut', action: 'Play again', aside: { label: 'Share', run } }, vi.fn());
      const share = root.querySelector<HTMLButtonElement>('.ctg-aside')!;
      share.focus();
      share.click();
      share.click();
      expect(run).toHaveBeenCalledOnce();
      expect(share.getAttribute('aria-busy')).toBe('true');
      expect(share.getAttribute('aria-disabled')).toBe('true');
      expect(root.querySelector<HTMLButtonElement>('.ctg-go')!.disabled).toBe(false);
      if (outcome === 'done') done();
      else fail(new Error('Cancelled'));
      await request.catch(() => {});
      expect(share.hasAttribute('aria-busy')).toBe(false);
      expect(share.hasAttribute('aria-disabled')).toBe(false);
      expect(document.activeElement).toBe(share);
    } finally { root.remove(); }
  });
});
