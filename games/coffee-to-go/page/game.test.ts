// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drinkOf, liquids, syrups, type LiquidId, type Order } from '../drinks.ts';
import { planDay, togoTuning as T, type Cup } from '../rules.ts';
import { installTogoHost } from './host.ts';
import { playTogo, SWING_MS, type TogoGame } from './game.ts';
import type { Picture, Queued } from './picture.ts';

let root: HTMLElement, game: TogoGame, seed = 7;
const button = (label: string) => [...root.querySelectorAll('button')].find(node => node.textContent === label || node.getAttribute('aria-label')?.endsWith(label)) as HTMLButtonElement;
const press = (node: Element) => node.dispatchEvent(new Event('click', { bubbles: true }));
const $ = (selector: string) => root.querySelector(selector) as HTMLElement;
const steps = () => [...root.querySelectorAll('.ctg-step')].map(node => `${(node as HTMLElement).dataset.kind ?? 'note'}:${node.className.replace('ctg-step', '').trim()}`);

/** A stand-in for the scene: it remembers what it was told, and says where heads are when it is told to. There is no WebGL here. */
function standIn() {
  const told = { weather: [] as string[], line: [] as (readonly Queued[])[], bench: [] as { cup: Cup | null; pouring: LiquidId | null }[], served: [] as { key: string; stars: number; cup: Cup }[], kept: [] as Cup[], shelf: [] as number[], progress: [] as (number | null)[], sales: [] as number[], turned: [] as string[], bonked: [] as string[], crew: [] as string[], tools: [] as number[], owned: [] as (readonly string[])[], light: [] as number[], disposed: 0, resized: 0 };
  const picture: Picture = {
    resize: () => { told.resized++; }, start: (weather, tools, owned) => { told.weather.push(weather); told.tools.push(tools); told.owned.push(owned); }, daylight: share => { told.light.push(share); }, line: queued => { told.line.push(queued); }, bench: (cup, pouring) => { told.bench.push({ cup, pouring }); },
    served: (key, stars, cup) => { told.served.push({ key, stars, cup }); }, kept: cup => { told.kept.push(cup); }, takings: value => { told.sales.push(value); }, shelf: (carried, progress) => { told.shelf.push(carried); told.progress.push(progress); }, turn: view => { told.turned.push(view); }, bonk: key => { told.bonked.push(key); }, crew: workers => { told.crew.push(workers.map(worker => `${worker.look}:${worker.doing}`).join()); }, calm: false,
    heads: { front: { x: 150, y: 120, on: true }, leaving: { x: 200, y: 120, on: true } },
    draw() {}, dispose: () => { told.disposed++; },
  };
  return { picture, told };
}
let scene: ReturnType<typeof standIn>;

const started = vi.fn();
const open = () => { game = playTogo(root, { started: started.mockClear(), picture: () => scene.picture, seed: () => seed }); };
/** Lets the stand-in be handed over, which is a promise away. */
const settle = async () => { await vi.advanceTimersByTimeAsync(0); };
const frame = () => vi.advanceTimersByTime(40);
/** Holds a pour button down for `ms`. */
function hold(liquid: LiquidId, ms: number) {
  const node = button(liquids[liquid].name.en);
  node.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  vi.advanceTimersByTime(ms);
  node.dispatchEvent(new Event('pointerup', { bubbles: true }));
  frame();
}
/** Waits for the next guest to say what they want. */
function untilGuest() {
  for (let guard = 0; guard < 300 && ($('.ctg-bubble').hidden || root.hasAttribute('data-x')); guard++) vi.advanceTimersByTime(100);
  frame();
}
/** Makes `order` as asked and hands it out of the window. */
function make(order: Order, auto = false) {
  const recipe = drinkOf(order.drink);
  press(button(order.temp === 'hot' ? 'Hot cup' : 'Iced cup'));
  if (auto) press(button('Auto brew'));
  else for (let shot = 0; shot < order.shots; shot++) press(button('Espresso'));
  for (let pump = 0; pump < order.pumps; pump++) press(button(syrups[recipe.syrup].name.en));
  if (!auto) hold(recipe.liquid, (T.line - order.shots * T.shot) / 40 * 1000);
  press(button('Lid'));
  press($('button.ctg-hand:not(.ctg-take)'));
  frame();
}
/** Works the change out from the bill as a barista would, counts it out biggest coin first and hands it over; or takes the card. */
function pay() {
  const value = (label: string) => [...root.querySelectorAll('.ctg-bill > div')].find(row => row.querySelector('dt')?.textContent === label)?.querySelector('dd')?.textContent ?? '';
  for (let guard = 0; guard < 30 && $('.ctg').hasAttribute('data-paying'); guard++) {
    const cash = parseInt(value('Paid'), 10), due = cash ? cash - parseInt(value('Price'), 10) - (parseInt(value('Counted'), 10) || 0) : 0;
    const coin = due > 0 ? [...root.querySelectorAll<HTMLButtonElement>('.ctg-coin')].find(node => !node.hidden && Number(node.textContent) <= due) : undefined;
    press(coin ?? button(due === 0 && value('Counted') ? 'Hand over the change' : 'Take payment'));
  }
  frame();
}

/** Plays a whole day as well as it can be played: every cup as asked, in the order the guests come, into the carrier while more are to come, and the till. */
/** Every word that went across the window while a day was played. */
let banners: string[] = [];
function playDay(plan: ReturnType<typeof planDay>, auto = false) {
  let next = 0, made = 0;
  for (let guard = 0; guard < 4000 && $('.ctg-scrim').hasAttribute('hidden'); guard++) {
    vi.advanceTimersByTime(100); frame();
    if (!$('.ctg-banner').hidden && banners.at(-1) !== $('.ctg-banner').textContent) banners.push($('.ctg-banner').textContent!);
    // A resident who nods off is woken at once.
    const napping = [...root.querySelectorAll<HTMLButtonElement>('.ctg-crew-chip')].find(chip => !chip.disabled);
    if (napping) { press(napping); continue; }
    // A pest at the window gets the hammer first.
    if (root.querySelector('.ctg-bonk[data-pest]:not([hidden])')) { press($('.ctg-bonk')); continue; }
    if ($('.ctg').hasAttribute('data-paying')) { pay(); continue; }
    if ($('.ctg-bubble').hidden || next >= plan.length) continue;
    make(plan[next].orders[made], auto);
    if (++made === plan[next].orders.length) { next++; made = 0; }
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  try { localStorage.clear(); } catch { /* no storage here */ }
  installTogoHost({ locale: () => 'en' });
  seed = 7;
  root = document.createElement('div');
  document.body.append(root);
  scene = standIn();
  open();
});
afterEach(() => { game.dispose(); vi.useRealTimers(); root.remove(); });

describe('COFFEE TO GO page', () => {
  it('opens on a card for the day with its goal, and the bench waits behind it', () => {
    expect($('.ctg-card h2').textContent).toBe('Day 1');
    expect($('.ctg-tips').hasAttribute('open')).toBe(false);
    expect($('.ctg-tips').textContent).toContain('Dots');
    expect($('.ctg-card').textContent).toContain('Cold brew tap for free');
    expect($('.ctg-card-flash').textContent).toMatch(/^Today’s goal: \d+ coins$/);
    expect($('.ctg-scrim').hasAttribute('hidden')).toBe(false);
    expect(button('Hot cup').disabled).toBe(true);
    expect(($('.ctg-hand') as HTMLButtonElement).disabled).toBe(true);
    expect(document.activeElement?.className).toBe('ctg-go');
  });

  it('starts with the tools of the first day only', () => {
    expect(started).not.toHaveBeenCalled();
    press(button('Open the window'));
    expect(started).toHaveBeenCalledTimes(1);
    for (const name of ['Dripper', 'Caramel', 'Chocolate', 'Cold brew', 'Auto brew', 'Delegate a cup']) expect(button(name).hidden, name).toBe(true);
    for (const name of ['Hot cup', 'Iced cup', 'Espresso', 'Syrup', 'Water', 'Milk']) expect(button(name).hidden, name).toBe(false);
  });

  it('takes a cup, counts what goes into it, and tosses it again', () => {
    press(button('Open the window'));
    expect($('.ctg-scrim').hasAttribute('hidden')).toBe(true);
    expect(button('Espresso').disabled).toBe(true);
    press(button('Iced cup'));
    expect(button('Iced cup').getAttribute('aria-pressed')).toBe('true');
    expect(button('Hot cup').disabled).toBe(true);
    press(button('Espresso')); press(button('Espresso')); press(button('Syrup'));
    expect(button('Espresso').querySelector('.ctg-count')?.textContent).toBe('×2');
    expect(button('Syrup').querySelector('.ctg-count')?.textContent).toBe('×1');
    expect($('.ctg-ticket').textContent).toBe('Iced cup · Not on the menu · 2 shots · 1 pump of Syrup');
    press(button('Toss'));
    expect(button('Iced cup').getAttribute('aria-pressed')).toBe('false');
    expect($('.ctg-ticket').textContent).toBe('Take a cup.');
  });

  it('pours while a pour button is held, and not after it is let go', async () => {
    await settle();
    press(button('Open the window'));
    press(button('Hot cup'));
    const meter = $('.ctg-meter');
    button('Milk').dispatchEvent(new Event('pointerdown', { bubbles: true }));
    vi.advanceTimersByTime(500);
    expect(scene.told.bench.at(-1)).toMatchObject({ pouring: 'milk' });
    vi.advanceTimersByTime(500);
    button('Milk').dispatchEvent(new Event('pointerup', { bubbles: true }));
    frame();
    const poured = Number(meter.dataset.fill);
    expect(poured).toBeGreaterThan(30); expect(poured).toBeLessThan(50);
    expect(meter.dataset.reach).toBe('low');
    expect(scene.told.bench.at(-1)).toMatchObject({ pouring: null });
    vi.advanceTimersByTime(500);
    expect(Number(meter.dataset.fill)).toBe(poured);
    expect($('.ctg-ticket').textContent).toContain('Not on the menu');
  });

  it('keeps the order and its patience ring clear of the crew while facing the window and when turned away', async () => {
    game.dispose();
    const left = vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) { return this.matches('.ctg-crew') ? 186 : 0; });
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(154);
    const screen = vi.spyOn(HTMLCanvasElement.prototype, 'clientWidth', 'get').mockReturnValue(272);
    try {
      open(); await settle();
      press(button('Open the window'));
      untilGuest();
      const bubble = $('.ctg-bubble');
      for (const on of [true, false]) {
        scene.picture.heads.front.on = on;
        vi.advanceTimersByTime(2000);
        expect(bubble.hidden).toBe(false);
        expect(bubble.classList.contains('docked')).toBe(!on);
        const center = parseFloat(bubble.style.getPropertyValue('--x'));
        expect(center - bubble.offsetWidth / 2).toBeGreaterThanOrEqual(8);
        expect(center + bubble.offsetWidth / 2 + 10).toBeLessThan($('.ctg-crew').offsetLeft);
      }
    } finally {
      screen.mockRestore(); width.mockRestore(); left.mockRestore();
    }
  });

  it('shows the first guest’s order as words and as a ticket that ticks off', () => {
    press(button('Open the window'));
    untilGuest();
    expect($('.ctg-says').textContent).toBe('Hot Americano, 1 shot, no syrup.');
    expect(steps()).toEqual(['cup:todo', 'shots:todo', 'pour:todo', 'lid:todo']);
    press(button('Hot cup')); press(button('Espresso'));
    frame();
    expect(steps()).toEqual(['cup:done', 'shots:done', 'pour:todo', 'lid:todo']);
    press(button('Espresso')); press(button('Syrup'));
    frame();
    expect(steps()).toEqual(['cup:done', 'shots:wrong', 'pour:todo', 'lid:todo', 'extra:wrong']);
  });

  it('serves the first guest a perfect cup, takes their card, and counts it toward the goal', async () => {
    await settle();
    press(button('Open the window'));
    untilGuest();
    make({ drink: 'americano', temp: 'hot', shots: 1, pumps: 0 });
    expect($('.ctg-stars').getAttribute('aria-label')).toBe('3 out of 3 stars');
    expect($('.ctg-verdict').textContent).toContain('Perfect cup!');
    expect(scene.told.served).toHaveLength(1);
    expect(scene.told.served[0]).toMatchObject({ key: '1-0', stars: 3 });
    expect($('.ctg').hasAttribute('data-paying')).toBe(true);
    expect($('.ctg-says').textContent).toBe('Card, please.');
    expect($('.ctg-bill').textContent).toContain('Card');
    expect(document.activeElement).toBe(button('Take payment'));
    expect($('.ctg-goal').textContent).toMatch(/^💰0 \/ \d+$/);
    press(button('Take payment'));
    frame();
    expect($('.ctg').hasAttribute('data-paying')).toBe(false);
    expect($('.ctg-goal').textContent).toMatch(/^💰83 \/ \d+$/);
    expect(document.activeElement).toBe(button('Hot cup'));
  });

  it('counts change out for a guest who pays in cash', () => {
    while (planDay(seed, 1, 0)[1].cash !== 100) seed++;
    game.dispose(); open();
    const plan = planDay(seed, 1, 0);
    press(button('Open the window'));
    untilGuest(); make(plan[0].orders[0]); pay();
    untilGuest(); make(plan[1].orders[0]);
    const due = 100 - drinkOf(plan[1].orders[0].drink).price;
    expect($('.ctg-says').textContent).toBe('Here is 100.');
    // The till shows only what has been counted: what the change comes to is the barista's sum.
    expect($('.ctg-change dd').textContent).toBe('0');
    expect(button('Hand over the change').disabled).toBe(true);
    button('10').focus();
    press(button('10'));
    expect($('.ctg-change dd').textContent).toBe('10');
    expect(document.activeElement).toBe(button('10'));
    button('Take back').focus();
    press(button('Take back'));
    expect($('.ctg-change dd').textContent).toBe('0');
    expect(document.activeElement).toBe(button('100'));
    // Too little, and the guest asks for the rest.
    press(button('10')); press(button('Hand over the change')); frame();
    expect($('.ctg-says').textContent).toBe(`That is ${due - 10} short.`);
    expect($('.ctg-change').textContent).toContain(`That is ${due - 10} short.`);
    press(button('5'));
    expect($('.ctg-change').textContent).toContain(`That is ${due - 15} short.`);
    expect($('.ctg').hasAttribute('data-paying')).toBe(true);
    pay();
    expect($('.ctg').hasAttribute('data-paying')).toBe(false);
  });

  it('loses change counted out past what was owed', () => {
    while (planDay(seed, 1, 0)[1].cash !== 100) seed++;
    game.dispose(); open();
    const plan = planDay(seed, 1, 0);
    press(button('Open the window'));
    untilGuest(); make(plan[0].orders[0]); pay();
    const before = parseInt($('.ctg-goal').textContent!.replace('💰', ''), 10);
    untilGuest(); make(plan[1].orders[0]);
    const price = drinkOf(plan[1].orders[0].drink).price, due = 100 - price, tip = parseInt(/\+(\d+)/.exec($('.ctg-bill').textContent!)?.[1] ?? '0', 10);
    press(button('100')); press(button('Hand over the change')); frame();
    expect($('.ctg').hasAttribute('data-paying')).toBe(false);
    expect($('.ctg-verdict').textContent).toContain(`Gave ${100 - due} too much change.`);
    expect($('.ctg-goal').textContent).toMatch(new RegExp(`^💰${before + price + tip - (100 - due)} /`));
  });

  it('pours a heart when the marker is stopped in the middle', async () => {
    await settle();
    press(button('Open the window'));
    press(button('Hot cup'));
    expect(button('Latte art').disabled).toBe(true);
    hold('milk', 1000);
    expect(button('Latte art').disabled).toBe(false);
    press(button('Latte art'));
    expect($('.ctg-swing').hidden).toBe(false);
    expect(button('Latte art').textContent).toBe('Stop!');
    expect(button('Lid').disabled).toBe(true);
    // One whole swing brings the marker back to the middle.
    vi.advanceTimersByTime(SWING_MS);
    press(button('Latte art'));
    frame();
    expect($('.ctg-swing').hidden).toBe(true);
    expect(scene.told.bench.at(-1)?.cup?.art).toBe(2);
    expect(button('Latte art').disabled).toBe(true);
  });

  it('gives a heart to a stop that is a little late, as the marker moves at an even speed', async () => {
    await settle();
    press(button('Open the window'));
    press(button('Hot cup'));
    hold('milk', 1000);
    press(button('Latte art'));
    // 80 ms past the middle is still a heart: the heart spans 88 ms either side of it. The old sine was at 0.42 by then.
    vi.advanceTimersByTime(SWING_MS / 2 + 80);
    press(button('Latte art'));
    frame();
    expect(scene.told.bench.at(-1)?.cup?.art).toBe(2);
  });

  it('pours a blob when the marker is stopped at the side', async () => {
    await settle();
    press(button('Open the window'));
    press(button('Hot cup'));
    hold('milk', 1000);
    press(button('Latte art'));
    vi.advanceTimersByTime(SWING_MS / 4);
    press(button('Latte art'));
    frame();
    expect(scene.told.bench.at(-1)?.cup?.art).toBe(0);
  });

  it('loses a guest who is kept waiting too long', () => {
    press(button('Open the window'));
    untilGuest();
    press(button('Hot cup'));
    vi.advanceTimersByTime(61_500);
    expect($('.ctg-verdict').textContent).toContain('Walked off without a cup.');
    expect($('.ctg-stars').getAttribute('aria-label')).toBe('0 out of 3 stars');
  });

  it('turns to the beans and the milk behind the counter, and back to the window', () => {
    press(button('Open the window')); frame();
    expect($('.ctg-turn-right').hidden).toBe(false);
    press($('.ctg-turn-left'));
    expect(scene.told.turned.at(-1)).toBe('left');
    expect($('.ctg-turn-left').hidden).toBe(true);
    press($('.ctg-turn-right'));
    expect(scene.told.turned.at(-1)).toBe('front');
    press($('.ctg-turn-right'));
    expect(scene.told.turned.at(-1)).toBe('right');
    expect(scene.told.crew.at(-1)).toBe('dots:ready,muse:ready');
    expect([...root.querySelectorAll<HTMLButtonElement>('.ctg-crew-chip')].every(chip => chip.disabled)).toBe(true);
  });

  it('keeps the hammer away on the first day, before there are pests', () => {
    press(button('Open the window'));
    untilGuest();
    expect($('.ctg-bonk').hidden).toBe(true);
  });

  it('wakes a resident who naps when their chip is pressed', async () => {
    game.dispose(); scene = standIn();
    // A game whose first day has a nap early on: the seed's own day 1 has none, so the tuning is borrowed for this game.
    const before = { napFrom: T.napFrom, napWindow: T.napWindow };
    Object.assign(T as Record<string, unknown>, { napFrom: 1, napWindow: [0.01, 0.02] });
    try {
      open(); await settle();
      press(button('Open the window'));
      for (let guard = 0; guard < 200 && [...root.querySelectorAll<HTMLButtonElement>('.ctg-crew-chip')].every(chip => chip.disabled); guard++) vi.advanceTimersByTime(100);
      const chip = [...root.querySelectorAll<HTMLButtonElement>('.ctg-crew-chip')].find(node => !node.disabled)!;
      expect(chip.dataset.doing).toBe('napping');
      expect(scene.told.crew.at(-1)).toMatch(/napping/);
      expect(chip.textContent).toContain('Wake up');
      expect(chip.getAttribute('aria-label')).toMatch(/^(Beans|Milk) restock paused. Wake (Dots|Muse)\.$/);
      expect($('.ctg-banner').textContent).toBe(chip.getAttribute('aria-label'));
      press(chip); frame();
      expect($('.ctg-banner').hidden).toBe(true);
      expect(chip.disabled).toBe(true);
    } finally { Object.assign(T as Record<string, unknown>, before); }
  });

  it('points to the keeper of the missing stock and stops asking for a wake-up during replenishment', async () => {
    game.dispose(); scene = standIn();
    const before = { napFrom: T.napFrom, napWindow: T.napWindow };
    Object.assign(T, { napFrom: 1, napWindow: [0, 0] });
    try {
      open(); await settle();
      press(button('Open the window')); untilGuest();
      const beans = $('.ctg-crew-0'), milk = $('.ctg-crew-1');
      expect([beans.dataset.doing, milk.dataset.doing]).toEqual(['napping', 'napping']);
      for (let i = 0; i < T.beans; i++) {
        if (i % T.shots === 0) press(button('Hot cup'));
        press(button('Espresso'));
        if (i % T.shots === T.shots - 1) press(button('Toss'));
      }
      press(button('Hot cup'));
      expect(beans.dataset.cue).toBe('bad');
      expect($('.ctg-hint').textContent).toBe('Beans restock paused. Wake Dots.');
      press(beans); vi.advanceTimersByTime(150);
      expect(beans.dataset.doing).toBe('fetching');
      expect(milk.dataset.doing).toBe('napping');
      expect(milk.dataset.cue).toBeUndefined();
      expect($('.ctg-hint').textContent).toBe('Waiting for beans');
      vi.advanceTimersByTime(T.fetch * 1000 / T.hz);
      expect(button('Espresso').dataset.cue).toBe('do');
    } finally { Object.assign(T, before); }
  });

  it('opens the recipes over the game, and the clock waits', () => {
    press(button('Open the window'));
    press(button('Recipes'));
    expect([...root.querySelectorAll('.ctg-recipe b')].map(node => node.textContent)).toEqual(['Americano', 'Latte']);
    expect($('.ctg-notebook').textContent).toContain('Cold brew tap');
    vi.advanceTimersByTime(20_000);
    expect($('.ctg-bubble').hidden).toBe(true);
    $('.ctg').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect($('.ctg-scrim').hasAttribute('hidden')).toBe(true);
    untilGuest();
    expect($('.ctg-bubble').hidden).toBe(false);
  });

  it('plays a perfect day to its goal, and the next day brings the cold brew tap', () => {
    const plan = planDay(seed, 1, 0);
    press(button('Open the window'));
    for (const arrival of plan) { untilGuest(); make(arrival.orders[0]); pay(); }
    vi.advanceTimersByTime(3000);
    expect($('.ctg-card h2').textContent).toBe('Closing time');
    expect($('.ctg-card-flash').textContent).toBe('Goal made!');
    expect($('.ctg-card').textContent).toContain('New tomorrow: Cold brew tap');
    press(button('Next day'));
    expect($('.ctg-card h2').textContent).toBe('Day 2');
    expect($('.ctg-card').textContent).toContain('New today: Cold brew tap');
    expect($('.ctg-card').textContent).toContain('Sleeping crew stop restocking. Tap 😴 to wake them.');
    press(button('Open the window'));
    expect(button('Cold brew').hidden).toBe(false);
    expect(button('Caramel').hidden).toBe(true);
    untilGuest();
    expect($('.ctg-says').textContent).toMatch(/^Cold brew, /);
  });

  it('tells the picture the weather, the line and the cup, and lets go of it at the end', async () => {
    await settle();
    expect(scene.told.weather).toEqual(['sunny']);
    press(button('Open the window'));
    untilGuest();
    expect(scene.told.line.at(-1)).toHaveLength(1);
    expect(scene.told.line.at(-1)?.[0].key).toBe('1-0');
    press(button('Iced cup'));
    frame();
    expect(scene.told.bench.at(-1)?.cup).toMatchObject({ temp: 'iced' });
    game.dispose();
    expect(scene.told.disposed).toBe(1);
    open();
  });

  it('speaks the language of the page, and changes with it', () => {
    let locale: 'en' | 'zh-TW' = 'zh-TW';
    installTogoHost({ locale: () => locale });
    game.dispose(); open();
    expect($('.ctg-card h2').textContent).toBe('第 1 天');
    press(button('開窗營業'));
    untilGuest();
    expect($('.ctg-says').textContent).toBe('熱美式，濃縮 1 份，不加糖。');
    expect(button('熱杯').textContent).toBe('熱杯');
    locale = 'en';
    frame();
    expect(button('Hot cup').textContent).toBe('Hot cup');
    expect($('.ctg-says').textContent).toBe('Hot Americano, 1 shot, no syrup.');
  });

  it('lights the one button to press next while assist is on, always on the first day, and nothing after it when off', async () => {
    const lit = () => [...root.querySelectorAll<HTMLElement>('[data-cue]')].map(node => `${node.getAttribute('aria-label') ?? node.textContent}:${node.dataset.cue}`);
    press(button('Open the window')); untilGuest();
    const order = planDay(seed, 1, 0)[0].orders[0], recipe = drinkOf(order.drink);
    expect(lit()).toEqual([`${order.temp === 'hot' ? 'Hot cup' : 'Iced cup'}:do`]);
    press(button(order.temp === 'hot' ? 'Hot cup' : 'Iced cup')); frame();
    expect(lit()).toEqual([order.shots ? 'Espresso:do' : order.pumps ? `${syrups[recipe.syrup].name.en}:do` : `${liquids[recipe.liquid].name.en}:do`]);
    // A cup that is not what was asked lights the bin, in red.
    for (let shot = 0; shot <= order.shots + 1; shot++) press(button('Espresso'));
    frame();
    expect(lit()).toEqual(['Toss:bad']);
    press(button('Recipes')); press(button('Assist: light the next button'));
    expect(button('Assist: light the next button').getAttribute('aria-pressed')).toBe('false');
    // The first day is a lesson: the guide stays on.
    press(button('Recipes')); frame();
    expect(lit()).toEqual(['Toss:bad']);
    press(button('Toss'));
    game.dispose(); scene = standIn(); open(); await settle();
    expect(root.querySelector('.ctg')!.hasAttribute('data-assist')).toBe(false);
    press(button('Open the window'));
    playDay(planDay(seed, 1, 0));
    vi.advanceTimersByTime(3000); frame();
    press(button('Next day')); press(button('Open the window')); untilGuest();
    expect([lit(), $('.ctg-hint').hidden]).toEqual([[], true]);
  });

  it('keeps the sound in the recipes, and remembers that it was turned off', () => {
    const sound = () => { press(button('Open the window')); press(button('Recipes')); return button('Sound'); };
    expect($('.ctg-hud').querySelector('.ctg-sound')).toBeNull();
    expect(sound().getAttribute('aria-pressed')).toBe('true');
    press(button('Sound'));
    expect(button('Sound').getAttribute('aria-pressed')).toBe('false');
    game.dispose(); open();
    expect(sound().getAttribute('aria-pressed')).toBe('false');
  });

  it('puts the cups of one guest in the carrier, and hands them out together', async () => {
    const second = (at: number) => planDay(seed, 2, 1)[at];
    while (second(0).orders.length !== 1 || second(1).orders.length !== 2 || second(1).cash) seed++;
    game.dispose(); scene = standIn(); open(); await settle();
    press(button('Open the window')); playDay(planDay(seed, 1, 0));
    press(button('Next day'));
    expect($('.ctg-card').textContent).toContain('several cups');
    press(button('Open the window'));
    const plan = planDay(seed, 2, 1), before = scene.told.served.length;
    untilGuest(); make(plan[0].orders[0]); pay();
    vi.advanceTimersByTime(3000);
    untilGuest();
    expect($('.ctg-says').textContent).toMatch(/^2 cups, please\.\n・ .+\n・ /);
    expect($('button.ctg-hand:not(.ctg-take)').textContent).toBe('Into the carrier');
    make(plan[1].orders[0]);
    expect(scene.told.kept).toHaveLength(1);
    expect(scene.told.shelf.at(-1)).toBe(1);
    expect($('.ctg-verdict').textContent).toContain('In the carrier. 1 of 2.');
    expect($('.ctg-says').textContent).toMatch(/\n✓ .+\n・ /);
    expect($('button.ctg-hand:not(.ctg-take)').textContent).toBe('Hand it over');
    make(plan[1].orders[1]);
    expect(scene.told.served.length - before).toBe(2);
    expect(scene.told.shelf.at(-1)).toBe(0);
    expect($('.ctg').hasAttribute('data-paying')).toBe(true);
    expect($('.ctg-bill').textContent).toContain(String(plan[1].orders.reduce((sum, order) => sum + drinkOf(order.drink).price, 0)));
  });

  it('shows the next investment and the shortfall even after a day with no sales', () => {
    expect($('.ctg-growth').textContent).toContain('Handmade stand');
    expect($('.ctg-growth').textContent).toContain('200 coins');
    press(button('Open the window'));
    vi.advanceTimersByTime(220_000);
    expect($('.ctg-shop-item.featured').dataset.upgrade).toBe('brewer');
    expect($('.ctg-price strong').textContent).toBe('200 more to go');
    expect(($('.ctg-buy') as HTMLButtonElement).disabled).toBe(true);
    expect(root.querySelector('[data-upgrade="cashier"]')).toBeNull();
    expect(root.querySelectorAll('.ctg-shop-item')).toHaveLength(5);
  });

  it('keeps the same controls on the counter and shows what auto brew fills and what is left', () => {
    press(button('Open the window'));
    playDay(planDay(seed, 1, 0));
    press($('.featured .ctg-buy')); press(button('Next day'));
    expect($('.ctg-growth').textContent).toContain('right empty cup');
    press(button('Open the window')); untilGuest();
    const tools = () => [...root.querySelectorAll<HTMLButtonElement>('.ctg-make button:not([hidden])')]
      .filter(node => getComputedStyle(node).display !== 'none' && getComputedStyle(node.parentElement!).display !== 'none');
    const rack = tools(), brewer = button('Auto brew');
    expect(rack).toEqual(expect.arrayContaining([brewer, button('Espresso'), button('Syrup'), button('Lid'), $('.ctg-hand')]));
    expect(brewer.disabled).toBe(true);
    press(button('Hot cup'));
    expect(brewer.disabled).toBe(true);
    press(button('Toss')); press(button('Iced cup'));
    expect(brewer.dataset.cue).toBe('do');
    expect($('.ctg-hint').textContent).toBe('Auto brew fills to the line with Cold brew.');
    press(button('Espresso'));
    expect(brewer.disabled).toBe(true);
    expect(tools()).toEqual(rack);
    press(button('Toss')); press(button('Iced cup')); press(brewer);
    expect(brewer.disabled).toBe(true);
    expect($('.ctg-hint').textContent).toBe('Brewed. Put the lid on.');
    press(button('Lid')); press($('.ctg-hand')); pay(); untilGuest();
    press(button('Hot cup'));
    expect($('.ctg-hint').textContent).toContain('3 shots + Water');
    press(brewer);
    expect($('.ctg-hint').textContent).toBe('Brewed. Add 1 pump of Syrup.');
    expect(button('Syrup').dataset.cue).toBe('do');
    press(button('Syrup'));
    expect(button('Lid').dataset.cue).toBe('do');
    expect(tools()).toEqual(rack);
  });

  it('grows by earning, unlocks one station at a time and keeps working on a pour-over during delegation', async () => {
    await settle();
    for (const [day, id] of ['brewer', 'cashier', 'twin'].entries()) {
      press(button('Open the window'));
      expect(button('Delegate a cup').hidden).toBe(true);
      playDay(planDay(seed, day + 1, day), day > 0);
      expect($('.ctg-shop-item.featured').dataset.upgrade).toBe(id);
      if (day > 0) expect($('.ctg-growth').textContent).toContain('Auto brewed ×');
      if (day > 1) expect($('.ctg-growth').textContent).toContain('Staff checkout ×');
      expect(($('.featured .ctg-buy') as HTMLButtonElement).disabled).toBe(false);
      press($('.featured .ctg-buy'));
      expect($('.ctg-track .current').classList.contains('ctg-icon-' + id)).toBe(true);
      if (day === 0) expect($('.ctg-price strong').textContent).toMatch(/more to go/);
      expect(document.activeElement).toBe($('.ctg-card-info'));
      press(button('Next day'));
      expect(scene.told.owned.at(-1)?.at(-1)).toBe(id);
    }
    expect($('.ctg-growth').textContent).toContain('Twin-bar café');
    press(button('Open the window'));
    untilGuest();
    const helper = button('Delegate a cup');
    expect(helper.dataset.cue).toBe('do');
    game.pause(true); press(helper);
    expect($('.ctg-work').hidden).toBe(true);
    game.pause(false); press(helper); frame();
    expect(helper.hidden).toBe(false);
    expect(helper.disabled).toBe(true);
    expect($('.ctg-says').textContent).toContain('⌛');
    expect($('.ctg-work').textContent).toContain('Muse is making a Latte');
    press(button('Hot cup'));
    expect(button('Auto brew').hidden).toBe(false);
    expect(button('Auto brew').disabled).toBe(true);
    press(button('Dripper'));
    hold('water', 750);
    expect(scene.told.progress.at(-1)).toBeGreaterThan(0);
    game.pause(true);
    const progress = scene.told.progress.at(-1);
    vi.advanceTimersByTime(3000);
    expect(scene.told.progress.at(-1)).toBe(progress);
    game.pause(false);
    hold('water', 700); hold('water', 675);
    for (let pump = 0; pump < planDay(seed, 4, 3, true)[0].orders[0].pumps; pump++) press(button('Syrup'));
    press(button('Lid'));
    expect(($('.ctg-hand') as HTMLButtonElement).disabled).toBe(true);
    expect(root.querySelector('.ctg-hand[data-cue]')).toBeNull();
    vi.advanceTimersByTime(500);
    expect($('.ctg-work').textContent).toContain('in the carrier');
    expect(scene.told.shelf.at(-1)).toBe(1);
    expect(scene.told.progress.at(-1)).toBeNull();
    expect(($('.ctg-hand') as HTMLButtonElement).disabled).toBe(false);
    press($('.ctg-hand')); frame();
    expect($('.ctg-verdict').textContent).toContain('Dots took payment');
    expect($('.ctg').hasAttribute('data-paying')).toBe(false);
    expect($('.ctg-work').hidden).toBe(true);
    expect(scene.told.shelf.at(-1)).toBe(0);
    expect(scene.told.served.at(-1)?.stars).toBe(3);
    expect(scene.told.sales.at(-1)).toBe(Number(/(\d+) \//.exec($('.ctg-goal').textContent!)![1]));
  });

  it('sells upgrades from the till at closing, and sets off a fever every fourth perfect cup in a row', async () => {
    game.dispose(); scene = standIn(); open(); await settle();
    press(button('Open the window'));
    playDay(planDay(seed, 1, 0));
    vi.advanceTimersByTime(3000); frame();
    expect($('.ctg-card h2').textContent).toBe('Closing time');
    const purse = () => parseInt(/(\d+)/.exec($('.ctg-shop-head span').textContent!)![1], 10), before = purse();
    expect(before).toBe(parseInt(/(\d+) \//.exec($('.ctg-goal').textContent!)![1], 10));
    const guide = $('[data-upgrade="guide"] button') as HTMLButtonElement, lights = $('[data-upgrade="lights"] button') as HTMLButtonElement;
    expect(guide.disabled).toBe(before < 250);
    press(guide);
    expect(purse()).toBe(before - 250);
    expect($('[data-upgrade="guide"] button').textContent).toBe('✓ Bought');
    expect(($('[data-upgrade="guide"] button') as HTMLButtonElement).disabled).toBe(true);
    expect(lights.isConnected).toBe(false);
    press(button('Next day'));
    expect(scene.told.owned.at(-1)).toEqual(['guide']);
    // Day 1 ended on four perfect cups in a row; the run goes on into day 2 and the eighth sets a fever going.
    expect($('.ctg-banner').textContent).toBe('');
    press(button('Open the window'));
    banners = [];
    playDay(planDay(seed, 2, 1));
    expect(banners).toContain('Fever! Tips ×2');
  });

  it('counts the day down to closing time on the clock, and rings last call when the last guest sets out', () => {
    const plan = planDay(seed, 1, 0), span = Math.ceil((plan[plan.length - 1].at + T.grace * T.hz) / T.hz);
    expect($('.ctg-clock').hidden).toBe(true);
    press(button('Open the window')); frame();
    expect($('.ctg-clock').hidden).toBe(false);
    expect($('.ctg-clock').textContent).toMatch(new RegExp(`^⏰${Math.floor(span / 60)}:${String(span % 60).padStart(2, '0')}$`));
    for (let guard = 0; guard < 3000 && !$('.ctg-clock').textContent!.startsWith('🔔'); guard++) { vi.advanceTimersByTime(100); frame(); }
    expect($('.ctg-clock').textContent).toMatch(/^🔔0:3[45]$/);
    expect($('.ctg-clock').getAttribute('aria-label')).toMatch(/^Last call\. Until closing 0:3[45]$/);
  });
});
