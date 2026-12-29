// The game's DOM: the window with the day and the clock over it, the bench, the till, the cards and the recipes. Everything the player
// presses is a real button. This file builds the nodes and keeps their words and states in step with the shift; it
// decides nothing.
import type { Locale } from '../../../locales.ts';
import { drinkOf, liquidIds, liquids, syrupIds, syrups, tools, type DrinkId, type LiquidId, type Order, type SyrupId } from '../drinks.ts';
import { billOf, fillOf, hasTool, madeAs, menuOf, owed, spilled, togoTuning as T, type Cup, type Paying, type Stars } from '../rules.ts';
import { expansionIds, type UpgradeId } from '../shop.ts';
import { dayAt, type Weather } from '../days.ts';
import type { Mark, Temp } from '../types.ts';
import { t, type TextKey } from './i18n.ts';
import type { CupLook } from './look.ts';
import type { Step } from './ticket.ts';

type Props = Record<string, string>;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) node.setAttribute(name, value);
  // `appendChild` rather than `append`: the cafe's worker typings give `append` a second meaning that these do not.
  for (const kid of kids) node.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
  return node;
}
const button = (className: string, ...kids: (Node | string)[]) => h('button', { type: 'button', class: className }, ...kids);
/** A bench button: a small picture of the thing, and its name under it. */
const tool = (className: string, icon: string, ...kids: Node[]) => button(className, h('i', { class: `ctg-icon ctg-icon-${icon}`, 'aria-hidden': 'true' }), h('span'), ...kids);
/** A bench button that also shows, on its corner, how many times it has been pressed for this cup. */
const counter = (className: string, icon: string) => tool(className, icon, h('b', { class: 'ctg-count', hidden: '' }));

export interface Ui {
  frame: HTMLElement;
  /** The day, the clock and the takings, over the top of the window. */
  hud: HTMLElement;
  day: HTMLElement; goal: HTMLElement; streak: HTMLElement; clock: HTMLElement; fever: HTMLElement; sound: HTMLButtonElement; recipes: HTMLButtonElement;
  /** In the recipes, beside the sound: whether the button to press next lights up. */
  assist: HTMLButtonElement;
  /** Over the whole game, for coins that fly to the takings and for the glow of a fever. */
  fx: HTMLElement;
  /** The canvas the picture is drawn on, and what lies over it: the guest's speech, the thanks of the guest who leaves, the ticket and the meter. */
  view: HTMLCanvasElement; portrait: HTMLCanvasElement; notice: HTMLElement; noticeText: HTMLElement; noticeRetry: HTMLButtonElement; bubble: HTMLElement; says: HTMLElement; ring: HTMLElement; thanks: HTMLElement;
  verdict: HTMLElement; quiet: HTMLElement; more: HTMLElement; status: HTMLElement;
  /** A word across the window for a moment: the rush, a fever, closing time. */
  banner: HTMLElement;
  cups: Map<Temp, HTMLButtonElement>; dripper: HTMLButtonElement; shot: HTMLButtonElement; pumps: Map<SyrupId, HTMLButtonElement>; pours: Map<LiquidId, HTMLButtonElement>;
  art: HTMLButtonElement; lid: HTMLButtonElement; toss: HTMLButtonElement; hand: HTMLButtonElement;
  /** Under the cup: the order as steps, or a line about the cup when nobody has ordered. */
  ticket: HTMLElement; hint: HTMLElement; work: HTMLElement; brew: HTMLButtonElement; delegate: HTMLButtonElement;
  /** Beside the cup: how full it is against the bands it should stop in. */
  meter: HTMLElement; bands: HTMLElement[];
  /** Over the cup while a heart is being poured: a marker that swings, to be stopped in the middle. */
  swing: HTMLElement;
  till: { panel: HTMLElement; bill: HTMLElement; coins: Map<number, HTMLButtonElement>; clear: HTMLButtonElement; take: HTMLButtonElement };
  scrim: HTMLElement;
  /** The squeaky hammer, for the guest at the window. */
  bonk: HTMLButtonElement;
  /** One chip for each resident behind the counter: what they keep, how much is left, and what they are doing. Pressed, it wakes one who naps. */
  crew: HTMLButtonElement[];
  crewPanel: HTMLElement;
  /** Turns the barista to the left or the right, and back to the window. */
  turns: { left: HTMLButtonElement; right: HTMLButtonElement };
  /** The floating dock of buttons over the bottom of the picture. */
  bench: HTMLElement;
  /** First-day guide: a finger over the button to press next. */
  finger: HTMLElement;
}

/** Builds the game inside `root`, with no words in it yet: `setLabels` puts them in. */
export function buildUi(root: HTMLElement): Ui {
  const day = h('span', { class: 'ctg-chip' }), goal = h('span', { class: 'ctg-chip ctg-goal' }), streak = h('span', { class: 'ctg-chip ctg-streak', hidden: '' }), clock = h('span', { class: 'ctg-chip ctg-clock', hidden: '' }), fever = h('span', { class: 'ctg-chip ctg-fever', hidden: '' });
  const fx = h('div', { class: 'ctg-fx', 'aria-hidden': 'true' });
  const sound = button('ctg-top ctg-sound'), recipes = button('ctg-top'), assist = button('ctg-top ctg-sound ctg-assist', '💡');
  const view = h('canvas', { class: 'ctg-view', 'aria-hidden': 'true' });
  const portrait = h('canvas', { class: 'ctg-portrait', 'aria-hidden': 'true', hidden: '' });
  const noticeText = h('span', { class: 'ctg-notice-text' }), noticeRetry = button('ctg-notice-retry');
  const notice = h('div', { class: 'ctg-notice', role: 'status', 'aria-live': 'polite', hidden: '' }, noticeText, noticeRetry);
  const ring = h('span', { class: 'ctg-ring', 'aria-hidden': 'true' }), says = h('span', { class: 'ctg-says' });
  const bubble = h('div', { class: 'ctg-bubble', hidden: '' }, ring, says), thanks = h('div', { class: 'ctg-bubble ctg-thanks', hidden: '' });
  const verdict = h('div', { class: 'ctg-verdict', hidden: '' }), quiet = h('span', { class: 'ctg-quiet', hidden: '' }), more = h('span', { class: 'ctg-more', hidden: '' }), banner = h('div', { class: 'ctg-banner', role: 'status', hidden: '' });
  const status = h('div', { class: 'ctg-sr', role: 'status', 'aria-live': 'polite', style: 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)' });

  const cups = new Map<Temp, HTMLButtonElement>((['hot', 'iced'] as const).map(temp => [temp, tool(`ctg-btn ctg-cup-${temp}`, temp)]));
  const dripper = tool('ctg-btn', 'dripper'), shot = counter('ctg-btn ctg-shot', 'shot');
  const brew = tool('ctg-btn ctg-auto', 'brewer'), delegate = tool('ctg-btn ctg-delegate', 'twin');
  brew.hidden = delegate.hidden = true;
  const work = h('div', { class: 'ctg-work', role: 'status', hidden: '' });
  const pumps = new Map<SyrupId, HTMLButtonElement>(syrupIds.map(syrup => [syrup, counter(`ctg-btn ctg-pump ctg-pump-${syrup}`, syrup)]));
  const pours = new Map<LiquidId, HTMLButtonElement>(liquidIds.map(liquid => [liquid, tool(`ctg-btn ctg-pour ctg-pour-${liquid}`, liquid)]));
  const art = tool('ctg-btn ctg-art-btn', 'art'), lid = tool('ctg-btn', 'lid'), toss = tool('ctg-btn', 'toss'), hand = button('ctg-hand');
  const ticket = h('div', { class: 'ctg-ticket' });
  const bands = T.stages.map(() => h('i', { class: 'ctg-meter-band' }));
  const meter = h('div', { class: 'ctg-meter', 'aria-hidden': 'true', hidden: '' }, h('i', { class: 'ctg-meter-fill' }), ...bands);
  const swing = h('div', { class: 'ctg-swing', 'aria-hidden': 'true', hidden: '' }, h('i', { class: 'ctg-swing-zone' }), h('i', { class: 'ctg-swing-mark' }));
  const hint = h('p', { class: 'ctg-hint' });
  const scrim = h('div', { class: 'ctg-scrim', hidden: '' });
  const bonk = button('ctg-bonk', h('i', { 'aria-hidden': 'true' }, '🔨'), h('span'));
  bonk.hidden = true;
  const crew = [0, 1].map(at => button(`ctg-crew-chip ctg-crew-${at}`));
  const crewPanel = h('div', { class: 'ctg-crew' }, ...crew, bonk, work, more);
  const turns = { left: button('ctg-turn ctg-turn-left'), right: button('ctg-turn ctg-turn-right') };

  const coins = new Map<number, HTMLButtonElement>(T.coins.map(value => [value, button('ctg-coin', String(value))]));
  const bill = h('dl', { class: 'ctg-bill' }), clear = button('ctg-btn'), take = button('ctg-hand ctg-take');
  const panel = h('div', { class: 'ctg-till' }, bill, h('div', { class: 'ctg-coins', role: 'group' }, ...coins.values(), clear), take);

  const hud = h('div', { class: 'ctg-hud' }, h('div', { class: 'ctg-hud-left' }, day, clock, goal, streak, fever), h('div', { class: 'ctg-hud-right' }, recipes));
  const finger = h('div', { class: 'ctg-finger', 'aria-hidden': 'true', hidden: '' }, h('i', {}, '👇'));
  const group = (className: string, label: TextKey, ...kids: HTMLElement[]) => h('div', { class: `ctg-row ${className}`, role: 'group', 'data-label': label }, ...kids);
  const bench = h('section', { class: 'ctg-bench' },
    h('div', { class: 'ctg-make' },
      group('ctg-cups', 'Cups', ...cups.values(), brew, delegate),
      group('ctg-machine', 'Machine', shot, ...pumps.values()),
      group('ctg-pours', 'Pour', ...pours.values(), dripper),
      group('ctg-finish', 'Finish', toss, art, lid, hand)),
    panel);
  const frame = h('div', { class: 'ctg', 'data-stage': 'opening' },
    h('section', { class: 'ctg-window' }, view, portrait, hud,
      h('div', { class: 'ctg-service' }, notice, crewPanel, turns.left, turns.right, bubble, thanks, quiet, meter, swing, banner, verdict, h('div', { class: 'ctg-foot' }, hint, ticket)), status),
    bench,
    fx,
    finger,
    scrim);
  root.replaceChildren(frame);
  // What is said over the picture sits just above the dock, however tall it is now.
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => frame.style.setProperty('--dock', `${bench.offsetHeight}px`)).observe(bench);
  return { frame, hud, assist, day, goal, streak, clock, fever, fx, sound, recipes, view, portrait, notice, noticeText, noticeRetry, bubble, says, ring, thanks, verdict, quiet, more, status, banner, cups, brew, delegate, work, dripper, shot, pumps, pours, art, lid, toss, hand, ticket, hint, meter, bands, swing, till: { panel, bill, coins, clear, take }, scrim, bonk, crew, crewPanel, turns, bench, finger };
}

const weatherWord: Record<Weather, TextKey> = { sunny: 'Sunny', rain: 'Rain', dusk: 'Dusk' };
export const weatherGlyph: Record<Weather, string> = { sunny: '☀️', rain: '🌧️', dusk: '🌇' };

/** Puts every word on the buttons, in the page's language. */
export function setLabels(ui: Ui, locale: Locale) {
  const name = (node: HTMLButtonElement, text: string) => { (node.querySelector('span') ?? node).textContent = text; node.setAttribute('aria-label', text); };
  name(ui.brew, t('Auto brew')); name(ui.delegate, t('Delegate a cup'));
  name(ui.cups.get('hot')!, t('Hot cup')); name(ui.cups.get('iced')!, t('Iced cup')); name(ui.dripper, t('Dripper')); name(ui.shot, t('Espresso'));
  for (const [syrup, node] of ui.pumps) name(node, syrups[syrup].name[locale]);
  for (const [liquid, node] of ui.pours) name(node, liquids[liquid].name[locale]);
  name(ui.art, t('Latte art')); name(ui.lid, t('Lid')); name(ui.toss, t('Toss')); ui.hand.textContent = t('Hand it over');
  name(ui.till.clear, t('Take back')); ui.till.take.textContent = t('Take payment');
  for (const [value, node] of ui.till.coins) node.setAttribute('aria-label', `${t('Change')}: ${value}`);
  ui.recipes.textContent = '📖'; ui.recipes.setAttribute('aria-label', t('Recipes')); ui.sound.setAttribute('aria-label', t('Sound')); ui.assist.setAttribute('aria-label', t('Assist: light the next button')); ui.assist.title = t('Assist: light the next button');
  ui.frame.querySelectorAll<HTMLElement>('[data-label]').forEach(node => node.setAttribute('aria-label', t(node.dataset.label as TextKey)));
  ui.quiet.textContent = t('Quiet for now');
  ui.noticeRetry.textContent = t('Retry');
  (ui.bonk.querySelector('span') ?? ui.bonk).textContent = t('Bonk'); ui.bonk.setAttribute('aria-label', t('Bonk the guest at the window'));
}

/** What a resident chip shows: whose it is, what they keep and how much is left as a share of full, and what they are doing. */
export type CrewChip = { name: string; job: 'beans' | 'milk'; left: number; doing: 'ready' | 'fetching' | 'napping' };
export function wakeHint(job: CrewChip['job'], name: string) {
  return t('{supply} restock paused. Wake {name}.', { supply: t(job === 'beans' ? 'Beans' : 'Milk'), name });
}

export function setCrew(ui: Ui, chips: readonly CrewChip[]) {
  chips.forEach((chip, at) => {
    const node = ui.crew[at];
    if (!node) return;
    const icon = chip.job === 'beans' ? '🫘' : '🥛', state = chip.doing === 'napping' ? '😴' : chip.doing === 'fetching' ? '📦' : '';
    const word = chip.doing === 'napping' ? t('Wake up') : chip.doing === 'fetching' ? t('Fetching more') : chip.left <= 0 ? t(chip.job === 'beans' ? 'Out of beans!' : 'Out of milk!') : '';
    node.replaceChildren(h('i', { 'aria-hidden': 'true' }, icon), h('i', { class: 'ctg-crew-bar', style: `--ratio:${Math.max(0, Math.min(1, chip.left))}`, 'aria-hidden': 'true' }), ...(state ? [h('i', { 'aria-hidden': 'true' }, state)] : []), ...(word ? [h('span', {}, word)] : []));
    node.dataset.doing = chip.doing; node.toggleAttribute('data-empty', chip.left <= 0);
    node.disabled = chip.doing !== 'napping';
    const supply = t(chip.job === 'beans' ? 'Beans' : 'Milk');
    node.setAttribute('aria-label', chip.doing === 'napping' ? wakeHint(chip.job, chip.name)
      : `${chip.name}: ${supply} ${Math.round(chip.left * 100)}%${word ? `. ${word}` : ''}`);
    node.title = chip.name;
  });
}

/** The turn buttons for where the barista looks now: from the window both sides, from a side only the way back. */
export function setTurn(ui: Ui, view: 'front' | 'left' | 'right') {
  const { left, right } = ui.turns;
  left.hidden = view === 'left'; right.hidden = view === 'right';
  left.textContent = view === 'right' ? '◀ 🪟' : '◀ 🫘'; right.textContent = view === 'left' ? '🪟 ▶' : '🥛 ▶';
  left.setAttribute('aria-label', t(view === 'right' ? 'Look at the window' : 'Turn to the beans'));
  right.setAttribute('aria-label', t(view === 'left' ? 'Look at the window' : 'Turn to the milk'));
  ui.frame.dataset.view = view;
}

/** Shows or hides the inline resilience notice banner inside the window. */
export function setNotice(ui: Ui, text: string | null, showRetry = false) {
  const returnFocus = ui.noticeRetry === document.activeElement && (!text || !showRetry);
  ui.notice.hidden = !text;
  ui.noticeText.textContent = text ?? '';
  ui.noticeRetry.hidden = !text || !showRetry;
  if (returnFocus) (ui.scrim.querySelector<HTMLElement>('.ctg-go, .ctg-x') ?? ui.recipes).focus({ preventScroll: true });
}

/**
 * `left` is the seconds until the window shuts, and `span` the whole of that time; null while it is shut. `called` says
 * the last guest of the day has set out. `fever` is the seconds left of a fever, 0 without one, and `feverAt` how many
 * perfect cups in a row start one.
 */
export type Hud = { day: number; weather: Weather; sales: number; goal: number; streak: number; left: number | null; span: number; called: boolean; fever: number; feverAt: number };
export function setHud(ui: Ui, hud: Hud) {
  ui.clock.hidden = hud.left === null;
  if (hud.left !== null) {
    const over = hud.left <= 0, time = `${Math.floor(hud.left / 60)}:${String(hud.left % 60).padStart(2, '0')}`;
    ui.clock.replaceChildren(h('span', { 'aria-hidden': 'true' }, over ? '🌙' : hud.called ? '🔔' : '⏰'), over ? t('Closed') : time);
    ui.clock.setAttribute('aria-label', over ? t('Closed') : `${hud.called ? `${t('Last call')}. ` : ''}${t('Until closing')} ${time}`);
    ui.clock.style.setProperty('--ratio', String(over || !hud.span ? 0 : Math.min(1, hud.left / hud.span)));
    ui.clock.classList.toggle('low', !over && hud.left <= 15); ui.clock.classList.toggle('over', over);
  }
  ui.day.replaceChildren(h('span', { 'aria-hidden': 'true' }, weatherGlyph[hud.weather]), h('b', {}, t('Day {day}', { day: hud.day })), h('span', { class: 'ctg-day-word' }, ` · ${t(weatherWord[hud.weather])}`));
  ui.day.setAttribute('aria-label', `${t('Day {day}', { day: hud.day })} · ${t(weatherWord[hud.weather])}`);
  ui.goal.replaceChildren(h('span', { 'aria-hidden': 'true' }, hud.sales >= hud.goal ? '🎯' : '💰'), `${hud.sales} / ${hud.goal}`);
  ui.goal.setAttribute('aria-label', `${t('Today’s takings')} ${hud.sales}, ${t('Goal')} ${hud.goal}`);
  ui.goal.style.setProperty('--ratio', String(Math.min(1, hud.goal ? hud.sales / hud.goal : 0)));
  ui.goal.classList.toggle('made', hud.sales >= hud.goal);
  // Short on purpose: the full words are in the verdict, and a long chip pushes the window down a row on a phone.
  // The streak counts toward the next fever; while one burns, the fever chip takes its place.
  ui.streak.hidden = hud.streak < 1 || hud.fever > 0;
  ui.streak.textContent = hud.streak < 1 ? '' : `🔥 ${hud.streak % hud.feverAt}/${hud.feverAt}`;
  ui.streak.setAttribute('aria-label', hud.streak < 1 ? '' : t('{count} in a row', { count: hud.streak }));
  ui.fever.hidden = hud.fever <= 0;
  ui.fever.textContent = hud.fever > 0 ? `⚡ ×${T.feverTip} ${hud.fever}s` : '';
  ui.fever.setAttribute('aria-label', hud.fever > 0 ? t('Fever! Tips ×{times}', { times: T.feverTip }) : '');
  ui.frame.toggleAttribute('data-fever', hud.fever > 0);
}

/** Puts a word across the window for a moment. */
export function showBanner(ui: Ui, text: string) {
  ui.banner.textContent = text; ui.banner.hidden = false;
  ui.banner.style.animation = 'none'; void ui.banner.offsetWidth; ui.banner.style.animation = '';
}
export const hideBanner = (ui: Ui) => { ui.banner.hidden = true; };

/** Coins fly from the window to the takings: one for every so many coins, at most a handful. */
export function flyCoins(ui: Ui, coins: number) {
  if (coins <= 0) return;
  const from = ui.view.getBoundingClientRect(), to = ui.goal.getBoundingClientRect(), base = ui.frame.getBoundingClientRect();
  const count = Math.min(6, Math.max(1, Math.round(coins / 25)));
  for (let at = 0; at < count; at++) {
    const coin = h('i', { class: 'ctg-fly' }, '🪙');
    const x = from.left - base.left + from.width * (0.42 + 0.16 * Math.random()), y = from.top - base.top + from.height * 0.55;
    coin.style.cssText = `left:${x}px;top:${y}px;--dx:${to.left - base.left + to.width / 2 - x}px;--dy:${to.top - base.top + to.height / 2 - y}px;animation-delay:${at * 70}ms`;
    coin.addEventListener('animationend', () => coin.remove());
    ui.fx.appendChild(coin);
    // A page that never runs the animation does not keep the coin.
    setTimeout(() => coin.remove(), 1600);
  }
}
export function setAssist(ui: Ui, on: boolean) { ui.assist.setAttribute('aria-pressed', String(on)); ui.frame.toggleAttribute('data-assist', on); }
/** Lights the one button to press next, or none. `bad` marks a cup to throw away. */
export function setCue(ui: Ui, next: HTMLButtonElement | null, tone: 'do' | 'bad' | 'go') {
  for (const node of ui.frame.querySelectorAll<HTMLElement>('[data-cue]')) if (node !== next) delete node.dataset.cue;
  if (next) next.dataset.cue = tone;
}
export function setSound(ui: Ui, on: boolean) { ui.sound.textContent = on ? '🔊' : '🔇'; ui.sound.setAttribute('aria-pressed', String(on)); }

export type BenchState = { cup: Cup | null; atWindow: boolean; active: boolean; tools: number; owned: readonly UpgradeId[]; available: 'brew' | 'delegate' | null; swinging: boolean; stock: { beans: number; milk: number } };
/** Which buttons can be pressed, which are pressed in and which are not there yet, for the cup on the bench. */
export function syncBench(ui: Ui, { cup, atWindow, active, tools: count, owned, available, swinging, stock }: BenchState) {
  const open = cup !== null && !spilled(cup), fill = cup ? fillOf(cup) : 0, working = open && !cup.lid && !swinging;
  const tally = (node: HTMLButtonElement, pressed: number) => { const badge = node.querySelector<HTMLElement>('.ctg-count')!; badge.hidden = pressed === 0; badge.textContent = pressed ? `×${pressed}` : ''; };
  for (const [temp, node] of ui.cups) { node.disabled = !active || cup !== null; node.setAttribute('aria-pressed', String(cup?.temp === temp)); }
  ui.brew.hidden = !owned.includes('brewer');
  ui.delegate.hidden = !owned.includes('twin');
  ui.brew.disabled = available !== 'brew';
  ui.delegate.disabled = available !== 'delegate';
  ui.dripper.hidden = !hasTool(count, 'dripper');
  ui.dripper.disabled = !working || fill > 0 || syrupIds.some(syrup => cup.pumps[syrup] > 0); ui.dripper.setAttribute('aria-pressed', String(cup?.dripper ?? false));
  ui.shot.disabled = !working || cup.dripper || cup.shots >= T.shots || stock.beans < 1; tally(ui.shot, cup?.shots ?? 0);
  for (const [syrup, node] of ui.pumps) {
    node.hidden = syrup !== 'sugar' && !hasTool(count, syrup);
    node.disabled = !working || cup.pumps[syrup] >= T.pumps; tally(node, cup?.pumps[syrup] ?? 0);
  }
  for (const [liquid, node] of ui.pours) {
    node.hidden = liquid === 'brew' && !hasTool(count, 'tap');
    node.disabled = !working || (cup.dripper && liquid !== 'water') || (liquid === 'milk' && stock.milk < 1);
  }
  const milky = open && cup.temp === 'hot' && cup.poured.milk > 0 && cup.poured.water + cup.poured.brew === 0;
  ui.art.disabled = !(swinging || (working && milky && cup.art === null)); ui.art.setAttribute('aria-pressed', String(swinging));
  (ui.art.querySelector('span') ?? ui.art).textContent = t(swinging ? 'Stop!' : 'Latte art');
  ui.lid.disabled = !open || fill === 0 || swinging; ui.lid.setAttribute('aria-pressed', String(cup?.lid ?? false));
  ui.toss.disabled = cup === null;
  ui.hand.disabled = !open || fill === 0 || !atWindow || swinging;
}

const pips = (want: number, have: number) => h('span', { class: 'ctg-pips', 'aria-label': `${Math.min(have, 9)}/${want}` },
  ...Array.from({ length: Math.max(want, have) }, (_, index) => h('i', { class: index >= want ? 'over' : index < have ? 'on' : '' })));
const stepGlyph: Record<Step['state'], string> = { todo: '', done: '✓', wrong: '✗', bonus: '♥' };

/** What a step of the ticket is called, and how far along it is. */
function stepChip(step: Step, locale: Locale) {
  const chip = (label: string, ...kids: Node[]) => h('span', { class: `ctg-step ${step.state}`, 'data-kind': step.kind }, label, ...kids, ...(stepGlyph[step.state] ? [h('b', { 'aria-hidden': 'true' }, stepGlyph[step.state])] : []));
  switch (step.kind) {
    case 'cup': return chip(t(step.temp === 'hot' ? 'Hot cup' : 'Iced cup'));
    case 'dripper': return chip(t('Dripper'));
    case 'shots': return chip(t('Espresso'), pips(step.want, step.have));
    case 'pour': return chip(liquids[step.liquid].name[locale], ...(step.want > 1 ? [pips(step.want, step.have)] : []));
    case 'pumps': return chip(syrups[step.syrup].name[locale], pips(step.want, step.have));
    case 'art': return chip(t('Latte art'));
    case 'lid': return chip(t('Lid'));
    case 'extra': {
      const thing = step.what === 'shots' ? t('Espresso') : step.what === 'dripper' ? t('Dripper') : step.what in liquids ? liquids[step.what as LiquidId].name[locale] : syrups[step.what as SyrupId].name[locale];
      return chip(t('Not asked for: {thing}', { thing }));
    }
  }
}

/** Under the cup: the order's steps, or one line when there is no order to show them for. */
export function setTicket(ui: Ui, steps: readonly Step[] | null, note: string, locale: Locale) {
  ui.ticket.replaceChildren(...(steps ? steps.map(step => stepChip(step, locale)) : note ? [h('span', { class: 'ctg-step note' }, note)] : []));
}

const drinkName = (drink: DrinkId, locale: Locale) => drinkOf(drink).name[locale];
const shotWords = (count: number) => count === 1 ? t('1 shot') : t('{count} shots', { count });
export const pumpWords = (syrup: SyrupId, count: number, locale: Locale) => count === 0 ? t('no syrup') : count === 1 ? t('1 pump of {syrup}', { syrup: syrups[syrup].name[locale] }) : t('{count} pumps of {syrup}', { count, syrup: syrups[syrup].name[locale] });

export function brewHint(order: Order, locale: Locale) {
  const liquid = liquids[drinkOf(order.drink).liquid].name[locale];
  const base = order.shots ? `${shotWords(order.shots)} + ${liquid}` : liquid;
  return t('Auto brew fills to the line with {base}.', { base });
}

/** The order as the guest says it. */
export function orderSays(order: Order, locale: Locale) {
  const recipe = drinkOf(order.drink), name = recipe.name[locale];
  const a = recipe.temps.length === 1 ? name : t(order.temp === 'hot' ? 'Hot {drink}' : 'Iced {drink}', { drink: name });
  const c = pumpWords(recipe.syrup, order.pumps, locale);
  return order.shots > 0 ? t('{a}, {b}, {c}.', { a, b: shotWords(order.shots), c }) : t('{a}, {b}.', { a, b: c });
}
/** What the guest says as they pay. */
export const paySays = (paying: Paying) => {
  const price = billOf(paying.served);
  // Once they have asked for the rest, they say how much is still missing for as long as some is.
  if (paying.short && owed(paying) > 0) return t('That is {coins} short.', { coins: owed(paying) });
  return paying.cash === 0 ? t('Card, please.') : paying.cash === price ? t('Exactly {cash}. No change.', { cash: paying.cash }) : t('Here is {cash}.', { cash: paying.cash });
};

/** What the cup on the bench is, in a line, for when nobody has ordered it yet. */
export function cupNote(cup: Cup | null, locale: Locale) {
  if (!cup) return t('Take a cup.');
  if (spilled(cup)) return t('Spilled! Toss it.');
  const made = madeAs(cup), flavour = syrupIds.filter(syrup => cup.pumps[syrup] > 0);
  return [t(cup.temp === 'hot' ? 'Hot cup' : 'Iced cup'), ...(fillOf(cup) > 0 ? [made ? drinkName(made, locale) : t('Not on the menu')] : []), ...(cup.shots ? [shotWords(cup.shots)] : []), ...flavour.map(syrup => pumpWords(syrup, cup.pumps[syrup], locale))].join(' · ');
}

/** The meter beside the cup: how full it is, the bands it should stop in, and whether it has. Away once the lid is on. */
export function setMeter(ui: Ui, look: CupLook | null) {
  const on = look !== null && !look.lid && look.spill === 0;
  ui.meter.hidden = !on;
  if (!on) return;
  const percent = (share: number) => `${Math.round(share * 1000) / 10}%`;
  ui.meter.style.setProperty('--fill', percent(look.level));
  ui.bands.forEach((node, index) => {
    const band = look.bands[index];
    node.hidden = !band;
    if (!band) return;
    node.style.setProperty('--from', percent(band.from)); node.style.setProperty('--to', percent(band.to));
    node.dataset.state = index < look.aim ? 'past' : index === look.aim ? look.reach : 'ahead';
  });
  ui.meter.dataset.reach = look.reach; ui.meter.dataset.fill = String(Math.round(look.level * 100));
}

/** The till, while the guest at the window pays: what the cup costs, what they handed over, and the change counted out so far. */
export function setTill(ui: Ui, paying: Paying | null) {
  const open = ui.frame.hasAttribute('data-paying');
  const focused = document.activeElement;
  ui.frame.toggleAttribute('data-paying', paying !== null);
  if (!paying) {
    if (open && ui.till.panel.contains(focused)) ui.cups.get('hot')?.focus({ preventScroll: true });
    return;
  }
  const price = billOf(paying.served), tip = paying.served.reduce((sum, cup) => sum + cup.verdict.tip, 0), due = paying.cash ? paying.cash - price : 0;
  const row = (label: string, value: string, className = '', warning = '') => h('div', { class: className },
    h('dt', {}, label, ...(warning ? [h('span', { class: 'ctg-short' }, warning)] : [])), h('dd', {}, value));
  ui.till.bill.replaceChildren(
    row(t('Price'), `${price}${tip ? `  (${t('+{coins} tip', { coins: tip })})` : ''}`),
    row(t('Paid'), paying.cash ? String(paying.cash) : t('Card')),
    // What the change comes to is the barista's sum to do: the till shows only what has been counted out.
    ...(due ? [row(t('Counted'), String(paying.given), 'ctg-change', paying.short && owed(paying) > 0 ? paySays(paying) : '')] : []));
  for (const [value, node] of ui.till.coins) { node.hidden = due === 0; node.disabled = paying.given + value > paying.cash; }
  ui.till.clear.hidden = due === 0; ui.till.clear.disabled = paying.given === 0;
  ui.till.take.textContent = due ? t('Hand over the change') : t('Take payment');
  ui.till.take.disabled = due !== 0 && paying.given === 0;
  if (!open || (focused?.hasAttribute('disabled') && ui.till.panel.contains(focused))) {
    ([...ui.till.coins.values()].find(coin => !coin.hidden && !coin.disabled) ?? ui.till.take).focus({ preventScroll: true });
  }
}

const markWords: Record<Mark, TextKey> = {
  drink: 'Not what they asked for.', temp: 'Wrong temperature.', shots: 'Wrong number of shots.', pumps: 'Wrong number of pumps.', flavour: 'A flavour nobody asked for.',
  fill: 'Not filled to the band.', brew: 'The pour-over was rushed.', lid: 'No lid.', wait: 'Kept waiting.', bonk: 'Bonked a guest who did nothing.',
};
export const markText = (mark: Mark) => t(markWords[mark]);

/** `note` is a line of its own under the marks: where the cup went, when it did not go out of the window. */
export type VerdictView = { stars: Stars; tip: number; marks: readonly string[]; art: boolean; streak: number; note?: string;
  /** Shown in place of the stars when nothing was served: the hammer, say. */
  glyph?: string };
/** The verdict at the window: stars, the tip, and which marks missed, in words. */
export function showVerdict(ui: Ui, view: VerdictView | null) {
  if (!view) { ui.verdict.hidden = true; ui.verdict.replaceChildren(); return; }
  // Each star pops in after the one before.
  const glyphs = view.glyph ? h('div', { class: 'ctg-stars', 'aria-hidden': 'true' }, view.glyph) : h('div', { class: 'ctg-stars', role: 'img', 'aria-label': t('{stars} out of 3 stars', { stars: view.stars }) }, ...[0, 1, 2].map(at => at < view.stars ? h('b', { style: `animation-delay:${120 + at * 110}ms` }, '★') : h('i', {}, '★')));
  const pay = [view.tip ? t('+{coins} tip', { coins: view.tip }) : '', view.art ? `♥ ${t('A heart!')}` : '', view.streak > 1 ? `🔥 ${t('{count} in a row', { count: view.streak })}` : ''].filter(Boolean).join(' · ');
  ui.verdict.replaceChildren(glyphs,
    ...(view.marks.length ? view.marks.map(mark => h('div', { class: 'ctg-verdict-line' }, mark)) : view.glyph ? [] : [h('div', { class: 'ctg-verdict-line' }, t('Perfect cup!'))]),
    ...(view.note ? [h('div', { class: 'ctg-verdict-note' }, view.note)] : []),
    ...(pay ? [h('div', { class: 'ctg-verdict-pay' }, pay)] : []));
  ui.verdict.dataset.stars = String(view.stars);
  ui.verdict.hidden = false;
  // Replays the pop-in when a verdict follows another.
  ui.verdict.style.animation = 'none'; void ui.verdict.offsetWidth; ui.verdict.style.animation = '';
}

export type Card = {
  title: string; sub?: string; glyph?: string; rows?: readonly [string, string][]; notes?: readonly string[]; flash?: string; action: string;
  /** How far the day's takings came toward its goal, 0 to 1 and beyond. */
  bar?: number;
  tips?: readonly string[];
  growth?: { name: string; level: number; detail: string };
  /** What the till can buy tonight. */
  shop?: { purse: number; items: readonly ShopItem[]; buy(upgrade: UpgradeId): void };
  /** A second, quieter button beside the way on. */
  aside?: { label: string; run(): void | Promise<unknown> };
};
export type ShopItem = { id: UpgradeId; name: string; does: string; price: number; owned: boolean; featured: boolean };
/** A card over the whole game. Its one button is the only way on, and it takes the keyboard's focus. */
export function showCard(ui: Ui, card: Card, onAction: () => void) {
  const go = button('ctg-go', card.action);
  go.addEventListener('click', onAction);
  const heading = h('h2', {}, card.title);
  heading.id = 'ctg-card-title';
  const bar = h('div', { class: `ctg-card-bar${(card.bar ?? 0) >= 1 ? ' made' : ''}`, 'aria-hidden': 'true' }, h('i'));
  bar.style.setProperty('--ratio', String(Math.min(1, card.bar ?? 0)));
  const info = h('div', { class: 'ctg-card-info', tabindex: '0', role: 'group', 'aria-labelledby': 'ctg-card-title' },
    ...(card.glyph ? [h('div', { class: 'ctg-card-glyph', 'aria-hidden': 'true' }, card.glyph)] : []),
    heading,
    ...(card.sub ? [h('p', { class: 'ctg-card-sub' }, card.sub)] : []),
    ...(card.aside ? [] : [ui.notice]),
    ...(card.flash ? [h('p', { class: 'ctg-card-flash' }, card.flash)] : []),
    ...(card.bar === undefined ? [] : [bar]),
    ...(card.growth ? [growthOf(card.growth)] : []),
    ...(card.rows ? [h('dl', { class: 'ctg-card-rows' }, ...card.rows.map(([label, value]) => h('div', {}, h('dt', {}, label), h('dd', {}, value))))] : []),
    ...(card.shop ? [shopOf(card.shop)] : []),
    ...(card.notes ?? []).map(note => h('p', { class: 'ctg-card-note' }, note)),
    ...(card.tips?.length ? [h('details', { class: 'ctg-tips' }, h('summary', {}, t('Serving tips')), ...card.tips.map(tip => h('p', {}, tip)))] : []),
    ...(card.aside ? [ui.notice] : []));
  const panel = h('div', { class: 'ctg-card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ctg-card-title' },
    info,
    ...(card.aside ? [asideOf(card.aside)] : []),
    go);
  showPanel(ui, panel, go);
}
function asideOf(aside: NonNullable<Card['aside']>) {
  const quiet = button('ctg-aside', aside.label);
  quiet.addEventListener('click', () => {
    if (quiet.hasAttribute('aria-busy')) return;
    const pending = aside.run();
    if (!pending) return;
    quiet.setAttribute('aria-busy', 'true');
    quiet.setAttribute('aria-disabled', 'true');
    const restore = () => {
      quiet.removeAttribute('aria-busy');
      quiet.removeAttribute('aria-disabled');
    };
    void pending.then(restore, restore);
  });
  return quiet;
}
function growthOf(growth: NonNullable<Card['growth']>) {
  const track = h('div', { class: 'ctg-track', 'aria-hidden': 'true' },
    ...['hot', ...expansionIds].map((id, at) => h('i', { class: `ctg-icon ctg-icon-${id}${at <= growth.level ? ' built' : ''}${at === growth.level ? ' current' : ''}` })));
  return h('section', { class: 'ctg-growth' }, track, h('b', {}, growth.name),
    ...(growth.detail ? [h('p', {}, growth.detail)] : []));
}

function shopOf(shop: NonNullable<Card['shop']>) {
  const items = shop.items.map(item => {
    const buy = button('ctg-buy', item.owned ? `✓ ${t('Bought')}` : t('{coins} coins', { coins: item.price }));
    buy.disabled = item.owned || item.price > shop.purse;
    buy.setAttribute('aria-label', `${item.name}: ${item.owned ? t('Bought') : t('{coins} coins', { coins: item.price })}`);
    buy.addEventListener('click', () => shop.buy(item.id));
    const gap = item.price - shop.purse;
    return h('li', { class: `ctg-shop-item${item.owned ? ' owned' : ''}${item.featured ? ' featured' : ''}`, 'data-upgrade': item.id },
      h('i', { class: `ctg-icon ctg-icon-${item.id}`, 'aria-hidden': 'true' }),
      h('div', {}, ...(item.featured ? [h('small', {}, t('Next up'))] : []), h('b', {}, item.name), h('span', {}, item.does)),
      h('div', { class: 'ctg-price' }, buy, ...(item.featured && gap > 0 ? [h('strong', {}, t('{coins} more to go', { coins: gap }))] : [])));
  });
  return h('section', { class: 'ctg-shop', 'aria-label': t('Shop') }, h('div', { class: 'ctg-shop-head' }, h('b', {}, t('Shop')), h('span', {}, t('{coins} in the till to spend', { coins: shop.purse }))), h('ul', {}, ...items));
}
function showPanel(ui: Ui, panel: HTMLElement, initial: HTMLElement) {
  ui.scrim.replaceChildren(panel);
  ui.scrim.hidden = false;
  ui.view.parentElement!.inert = ui.bench.inert = true;
  initial.focus({ preventScroll: true });
}

export function hideScrim(ui: Ui) {
  ui.crewPanel.insertAdjacentElement('beforebegin', ui.notice);
  ui.view.parentElement!.inert = ui.bench.inert = false;
  ui.scrim.hidden = true;
  ui.scrim.replaceChildren();
}

/** The recipes: everything the kiosk can make now, and what each takes. */
export function showRecipes(ui: Ui, count: number, locale: Locale, close: () => void) {
  const done = button('ctg-x', '✕');
  done.setAttribute('aria-label', t('Close'));
  done.addEventListener('click', close);
  const heading = h('h2', {}, t('Recipes'));
  heading.id = 'ctg-book-title';
  const part = (text: string, className = '') => h('span', { class: `ctg-step ${className}` }, text);
  const rows = menuOf(count).map(id => {
    const recipe = drinkOf(id), both = recipe.temps.length > 1;
    return h('section', { class: 'ctg-recipe', 'aria-label': recipe.name[locale] },
      h('div', { class: 'ctg-recipe-head' }, h('b', {}, recipe.name[locale]), h('span', {}, t('{coins} coins', { coins: recipe.price }))),
      h('div', { class: 'ctg-recipe-steps' },
        part(t(both ? 'Hot or iced' : recipe.temps[0] === 'hot' ? 'Hot only' : 'Iced only'), 'note'),
        ...(recipe.dripper ? [part(t('Dripper'))] : []),
        ...(recipe.shots.some(shots => shots > 0) ? [part(t('Espresso'))] : []),
        part(liquids[recipe.liquid].name[locale]),
        part(syrups[recipe.syrup].name[locale]),
        ...(recipe.art ? [part(`${t('Latte art')} ♥`, 'bonus')] : []),
        part(t('Lid'))));
  });
  const next = tools[count];
  const panel = h('div', { class: 'ctg-notebook', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ctg-book-title' }, h('div', { class: 'ctg-notebook-head' }, heading, h('div', { class: 'ctg-notebook-tools' }, ui.assist, ui.sound, done)), ui.notice, ...rows,
    ...(next ? [h('p', { class: 'ctg-empty' }, `🔒 ${t('Hit the goal to unlock the {tool} for free.', { tool: next.name[locale] })}`)] : []));
  showPanel(ui, panel, done);
}

/** Which day's name and weather a card shows: the day after the last has none. */
export const dayOf = dayAt;
