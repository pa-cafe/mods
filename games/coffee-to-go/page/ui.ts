// The game's DOM: the bar on top, the window, the bench, the cards and the notebook. Everything the player presses is a
// real button. This file builds the nodes and keeps their words and states in step with the shift; it decides nothing.
import type { Locale } from '../../../locales.ts';
import { drinkIds, drinks, type DrinkId, type Order } from '../drinks.ts';
import { regulars } from '../regulars/index.ts';
import { spilled, type Book, type Cup, type Stars } from '../rules.ts';
import { days, type Weather } from '../days.ts';
import { levels, stickers, type Mark, type Sticker, type Temp } from '../types.ts';
import { CUP_BOX } from './cup.ts';
import { portrait } from './sprites.ts';
import { t, type TextKey } from './i18n.ts';

type Props = Record<string, string>;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) node.setAttribute(name, value);
  // `appendChild` rather than `append`: the cafe's worker typings give `append` a second meaning that these do not.
  for (const kid of kids) node.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
  return node;
}
const button = (className: string, ...kids: (Node | string)[]) => h('button', { type: 'button', class: className }, ...kids);

const SVG = 'http://www.w3.org/2000/svg';
const svgOf = (markup: string) => { const svg = document.createElementNS(SVG, 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.innerHTML = markup; return svg; };
const stickerArt: Record<Sticker, string> = {
  smile: '<circle cx="12" cy="12" r="9.5" fill="#FFC83D" stroke="#263F35" stroke-width="2"/><circle cx="8.8" cy="10" r="1.4" fill="#263F35"/><circle cx="15.2" cy="10" r="1.4" fill="#263F35"/><path d="M7.5 13.5q4.5 4.5 9 0" fill="none" stroke="#263F35" stroke-width="2" stroke-linecap="round"/>',
  heart: '<path d="M12 21 4.2 12.6C1.6 9.6 3.4 5 7.2 5c2 0 3.4 1 4.8 2.8C13.4 6 14.800 5 16.800 5c3.800 0 5.600 4.600 3 7.600Z" fill="#FF5C8A" stroke="#263F35" stroke-width="2" stroke-linejoin="round"/>',
  star: '<path d="m12 2.500 2.800 6 6.500.8-4.800 4.500 1.300 6.500L12 17l-5.800 3.300 1.300-6.500L2.700 9.300l6.500-.8Z" fill="#FFC83D" stroke="#263F35" stroke-width="2" stroke-linejoin="round"/>',
};

export interface Ui {
  frame: HTMLElement;
  day: HTMLElement; coins: HTMLElement; notebook: HTMLButtonElement;
  street: HTMLCanvasElement; verdict: HTMLElement; quiet: HTMLElement; more: HTMLElement; status: HTMLElement;
  drinks: Map<DrinkId, HTMLButtonElement>; temps: Map<Temp, HTMLButtonElement>; sweets: HTMLButtonElement[]; ices: HTMLButtonElement[];
  pour: HTMLButtonElement; lid: HTMLButtonElement; sleeve: HTMLButtonElement; stickers: Map<Sticker, HTMLButtonElement>; toss: HTMLButtonElement; hand: HTMLButtonElement;
  cup: HTMLCanvasElement; cupNote: HTMLElement; hint: HTMLElement;
  scrim: HTMLElement;
}

/** Builds the game inside `root`, with no words in it yet: `setLabels` puts them in. */
export function buildUi(root: HTMLElement): Ui {
  const day = h('span', { class: 'ctg-chip' }), coins = h('span', { class: 'ctg-chip' });
  const notebook = button('ctg-open-book');
  const street = h('canvas', { class: 'ctg-street', 'aria-hidden': 'true' });
  const verdict = h('div', { class: 'ctg-verdict', hidden: '' }), quiet = h('span', { class: 'ctg-quiet', hidden: '' }), more = h('span', { class: 'ctg-more', hidden: '' });
  const status = h('div', { class: 'ctg-sr', role: 'status', 'aria-live': 'polite', style: 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)' });

  const drinkButtons = new Map<DrinkId, HTMLButtonElement>(), tempButtons = new Map<Temp, HTMLButtonElement>(), stickerButtons = new Map<Sticker, HTMLButtonElement>();
  for (const id of drinkIds) {
    const swatch = h('span', { class: 'ctg-swatch', 'aria-hidden': 'true' }), layers = drinks[id].layers;
    swatch.style.setProperty('--liquid', layers.length > 1 ? `linear-gradient(${layers.slice().reverse().join(',')})` : layers[0]);
    drinkButtons.set(id, button('ctg-drink', swatch, h('span')));
  }
  for (const temp of ['hot', 'iced'] as const) tempButtons.set(temp, button('ctg-btn'));
  const sweets = levels.map(() => button('ctg-btn')), ices = levels.map(() => button('ctg-btn'));
  const pour = button('ctg-btn ctg-pour'), lid = button('ctg-btn'), sleeve = button('ctg-btn'), toss = button('ctg-btn'), hand = button('ctg-hand');
  for (const sticker of stickers) { const stick = button('ctg-btn', svgOf(stickerArt[sticker])); stickerButtons.set(sticker, stick); }
  const cup = h('canvas', { class: 'ctg-cup-canvas', 'aria-hidden': 'true' }), cupNote = h('p', { class: 'ctg-cup-note' });
  cup.width = CUP_BOX.width * 2; cup.height = CUP_BOX.height * 2;
  const hint = h('p', { class: 'ctg-hint' });
  const scrim = h('div', { class: 'ctg-scrim', hidden: '' });

  const group = (className: string, label: TextKey | '', ...kids: HTMLElement[]) => h('div', { class: className, role: 'group', 'data-label': label }, ...kids);
  const frame = h('div', { class: 'ctg', 'data-stage': 'opening' },
    h('div', { class: 'ctg-hud' }, h('div', { class: 'ctg-hud-left' }, day, coins), notebook),
    h('section', { class: 'ctg-window' }, street, more, verdict, quiet, status),
    h('section', { class: 'ctg-bench' },
      group('ctg-drinks', 'Drink', ...drinkButtons.values()),
      h('div', { class: 'ctg-mid' },
        h('div', { class: 'ctg-cup' }, cup, cupNote),
        h('div', { class: 'ctg-opts' }, group('ctg-seg', 'Temperature', ...tempButtons.values()), group('ctg-seg', 'Sugar', ...sweets), group('ctg-seg', 'Ice', ...ices))),
      group('ctg-act', '', pour, lid, sleeve),
      group('ctg-stick', 'Stickers', ...stickerButtons.values(), toss),
      hand, hint),
    scrim);
  root.replaceChildren(frame);
  return { frame, day, coins, notebook, street, verdict, quiet, more, status, drinks: drinkButtons, temps: tempButtons, sweets, ices, pour, lid, sleeve, stickers: stickerButtons, toss, hand, cup, cupNote, hint, scrim };
}

const weatherWord: Record<Weather, TextKey> = { sunny: 'Sunny', rain: 'Rain', dusk: 'Dusk' };
export const weatherGlyph: Record<Weather, string> = { sunny: '☀️', rain: '🌧️', dusk: '🌇' };
const sugarWord = ['No sugar', 'Half sugar', 'Full sugar'] as const, iceWord = ['No ice', 'Light ice', 'Regular ice'] as const;
export const stars = (count: number) => '★'.repeat(count) + '☆'.repeat(3 - count);

/** Puts every word on the buttons, in the page's language. */
export function setLabels(ui: Ui, locale: Locale) {
  const set = (node: HTMLElement, key: TextKey) => { node.textContent = t(key); };
  const name = (button: HTMLButtonElement, key: TextKey, group?: TextKey) => { set(button, key); button.setAttribute('aria-label', group ? `${t(group)}: ${t(key)}` : t(key)); };
  for (const [id, node] of ui.drinks) node.querySelector('span:last-child')!.textContent = drinks[id].name[locale];
  for (const [id, node] of ui.drinks) node.setAttribute('aria-label', `${t('Drink')}: ${drinks[id].name[locale]}`);
  for (const [temp, node] of ui.temps) name(node, temp === 'hot' ? 'Hot' : 'Iced', 'Temperature');
  levels.forEach(level => { name(ui.sweets[level], sugarWord[level], 'Sugar'); name(ui.ices[level], iceWord[level], 'Ice'); });
  name(ui.pour, 'Hold to pour'); name(ui.lid, 'Lid'); name(ui.sleeve, 'Sleeve'); name(ui.toss, 'Toss'); set(ui.hand, 'Hand it over');
  const keys: Record<Sticker, TextKey> = { smile: 'Smile sticker', heart: 'Heart sticker', star: 'Star sticker' };
  for (const [sticker, node] of ui.stickers) node.setAttribute('aria-label', t(keys[sticker]));
  set(ui.notebook, 'Notebook');
  ui.frame.querySelectorAll<HTMLElement>('[data-label]').forEach(node => { if (node.dataset.label) node.setAttribute('aria-label', t(node.dataset.label as TextKey)); });
  ui.quiet.textContent = t('Quiet for now');
}

export type Hud = { day: number; weather: Weather; coins: number; opened: boolean };
export function setHud(ui: Ui, hud: Hud) {
  ui.day.replaceChildren(h('span', { 'aria-hidden': 'true' }, weatherGlyph[hud.weather]), h('b', {}, t('Day {day}', { day: hud.day })), ` · ${t(weatherWord[hud.weather])}`);
  ui.coins.textContent = t('{coins} coins', { coins: hud.coins });
}

/** Which buttons can be pressed, and which are pressed in, for the cup on the bench. */
export function syncBench(ui: Ui, cup: Cup | null, atWindow: boolean, active: boolean) {
  const open = cup !== null && !spilled(cup), fresh = open && cup.fill === 0, can = (temp: Temp) => cup !== null && (drinks[cup.drink].temps as readonly Temp[]).includes(temp);
  for (const [id, node] of ui.drinks) { node.disabled = !active || (cup !== null && cup.fill > 0); node.setAttribute('aria-pressed', String(cup?.drink === id)); }
  for (const [temp, node] of ui.temps) { node.disabled = !fresh || !can(temp); node.setAttribute('aria-pressed', String(cup?.temp === temp)); }
  ui.sweets.forEach((node, level) => { node.disabled = !fresh; node.setAttribute('aria-pressed', String(cup?.sweet === level)); });
  ui.ices.forEach((node, level) => { node.disabled = !fresh || cup.temp !== 'iced'; node.setAttribute('aria-pressed', String(cup?.temp === 'iced' && cup.ice === level)); });
  ui.pour.disabled = !open || cup.lid;
  ui.lid.disabled = !open || cup.fill === 0; ui.lid.setAttribute('aria-pressed', String(cup?.lid ?? false));
  ui.sleeve.disabled = !open; ui.sleeve.setAttribute('aria-pressed', String(cup?.sleeve ?? false));
  for (const [sticker, node] of ui.stickers) { node.disabled = !open; node.setAttribute('aria-pressed', String(cup?.sticker === sticker)); }
  ui.toss.disabled = cup === null;
  ui.hand.disabled = !open || cup.fill === 0 || !atWindow;
}

/** The line under the cup: what it is, how full, or what to do next. */
export function cupNote(cup: Cup | null, locale: Locale) {
  if (!cup) return t('Pick a drink.');
  if (spilled(cup)) return t('Spilled! Toss it.');
  return [drinks[cup.drink].name[locale], t(cup.temp === 'hot' ? 'Hot' : 'Iced'), `${Math.round(cup.fill)}%`].join(' · ');
}

const markWords: Record<Exclude<Mark, 'sleeve'>, TextKey> = {
  drink: 'Wrong drink.', temp: 'Wrong temperature.', sweet: 'Wrong sweetness.', ice: 'Wrong ice.', fill: 'Not filled to the line.', lid: 'No lid.', wait: 'Kept waiting.',
};
export const markText = (mark: Mark, cup: Cup) => mark === 'sleeve' ? t(cup.temp === 'hot' ? 'A hot cup needs a sleeve.' : 'An iced cup needs no sleeve.') : t(markWords[mark]);

export type VerdictView = { stars: Stars; tip: number; hearts: number; marks: readonly string[]; story: boolean };
/** The verdict at the window: stars, the tip, and which marks missed, in words. */
export function showVerdict(ui: Ui, view: VerdictView | null) {
  if (!view) { ui.verdict.hidden = true; ui.verdict.replaceChildren(); return; }
  const glyphs = h('div', { class: 'ctg-stars', role: 'img', 'aria-label': t('{stars} out of 3 stars', { stars: view.stars }) }, '★'.repeat(view.stars), h('i', {}, '★'.repeat(3 - view.stars)));
  const pay = [view.tip ? t('+{coins} tip', { coins: view.tip }) : '', view.hearts ? `♥ ×${view.hearts}` : ''].filter(Boolean).join(' · ');
  ui.verdict.replaceChildren(glyphs,
    ...(view.marks.length ? view.marks.map(mark => h('div', { class: 'ctg-verdict-line' }, mark)) : [h('div', { class: 'ctg-verdict-line' }, t('Perfect cup!'))]),
    ...(pay ? [h('div', { class: 'ctg-verdict-pay' }, pay)] : []),
    ...(view.story ? [h('div', { class: 'ctg-verdict-note' }, t('New in the notebook'))] : []));
  ui.verdict.hidden = false;
  // Replays the pop-in when a verdict follows another.
  ui.verdict.style.animation = 'none'; void ui.verdict.offsetWidth; ui.verdict.style.animation = '';
}

export type Card = {
  title: string; sub?: string; glyph?: string; rows?: readonly [string, string][]; notes?: readonly string[]; flash?: string; action: string;
};
/** A card over the whole game. Its one button is the only way on, and it takes the keyboard's focus. */
export function showCard(ui: Ui, card: Card, onAction: () => void) {
  const go = button('ctg-go', card.action);
  go.addEventListener('click', onAction);
  const heading = h('h2', {}, card.title);
  heading.id = 'ctg-card-title';
  const panel = h('div', { class: 'ctg-card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ctg-card-title' },
    ...(card.glyph ? [h('div', { class: 'ctg-card-glyph', 'aria-hidden': 'true' }, card.glyph)] : []),
    heading,
    ...(card.sub ? [h('p', { class: 'ctg-card-sub' }, card.sub)] : []),
    ...(card.flash ? [h('p', { class: 'ctg-card-flash' }, card.flash)] : []),
    ...(card.rows ? [h('dl', { class: 'ctg-card-rows' }, ...card.rows.map(([label, value]) => h('div', {}, h('dt', {}, label), h('dd', {}, value))))] : []),
    ...(card.notes ?? []).map(note => h('p', { class: 'ctg-card-note' }, note)),
    go);
  ui.scrim.replaceChildren(panel); ui.scrim.hidden = false;
  go.focus({ preventScroll: true });
}
export function hideScrim(ui: Ui) { ui.scrim.hidden = true; ui.scrim.replaceChildren(); }

const orderLine = (order: Order, locale: Locale) => [drinks[order.drink].name[locale], t(order.temp === 'hot' ? 'Hot' : 'Iced'), t(sugarWord[order.sweet]), ...(order.temp === 'iced' ? [t(iceWord[order.ice])] : [])].join(' · ');

/** The notebook: each regular, what they wanted on every visit so far, and what a good cup has taught the player. */
export function showNotebook(ui: Ui, book: Book, locale: Locale, close: () => void, stories: readonly { regular: string; story: string }[]) {
  const done = button('ctg-x', '✕');
  done.setAttribute('aria-label', t('Close'));
  done.addEventListener('click', close);
  const heading = h('h2', {}, t('Notebook'));
  heading.id = 'ctg-book-title';
  const sections = regulars.map(regular => {
    const served = book.log.filter(entry => entry.regular === regular.id);
    const face = portrait(regular.look, 48), image = h('img', { src: face.src, alt: '', decoding: 'async' });
    image.style.left = `${face.left}px`; image.style.top = `${face.top}px`; image.style.transform = `scale(${face.scale})`;
    const ledger = served.length
      ? h('ul', { class: 'ctg-ledger' },
        h('li', { class: 'usual' }, h('span', { class: 'day' }, t('The usual')), orderLine(regular.usual, locale)),
        ...served.map(entry => h('li', {}, h('span', { class: 'day' }, t('Day {day}', { day: entry.day })), orderLine(entry.wanted, locale), h('span', { class: 'got', 'aria-label': t('{stars} out of 3 stars', { stars: entry.verdict.stars }) }, stars(entry.verdict.stars)))))
      : h('p', { class: 'ctg-empty' }, t('Not met yet'));
    return h('section', { class: 'ctg-regular', 'aria-label': regular.name[locale] },
      h('div', { class: 'ctg-regular-head' }, h('div', { class: 'ctg-face' }, image), h('span', { class: 'ctg-regular-name' }, regular.name[locale]), h('span', { class: 'ctg-hearts', 'aria-label': t('Hearts') }, `♥ ${book.hearts[regular.id]}`)),
      ledger,
      ...stories.filter(entry => entry.regular === regular.id).map(entry => h('p', { class: 'ctg-story' }, entry.story)));
  });
  const panel = h('div', { class: 'ctg-notebook', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ctg-book-title' }, h('div', { class: 'ctg-notebook-head' }, heading, done), ...sections);
  ui.scrim.replaceChildren(panel); ui.scrim.hidden = false;
  done.focus({ preventScroll: true });
}

/** Which day's name and weather a card shows: the day after the last has none. */
export const dayOf = (day: number) => days[Math.min(day, days.length) - 1];
