// COFFEE TO GO in the browser. It owns one shift of the rules, turns real time into `tick` moves and the player's hands
// into the other moves, and tells the picture what the shift holds. Nothing here decides who is right: `judge` does.
// What this file keeps is the pace: when the clock runs, when a card waits for a tap, how long a verdict stays.
import type { Receipt } from '../../kit/receipt.ts';
import { motionOff, watchMotion } from '../../kit/page/motion.ts';
import { attachWebGLContext, watchVisibility, type AssetStatus } from '../../kit/page/resilience.ts';
import { growth, togoClosingCard, togoReceipt } from './receipt.ts';
import { days } from '../days.ts';
import { drinkOf, tools, type LiquidId, type ToolId } from '../drinks.ts';
import { guests } from '../guests.ts';
import { tape } from '../log.ts';
import { bandOf, billOf, closesAt, continues, feverOf, judge, lull, machineJob, matchOf, ordersAtBench, owed, patienceOf, purseOf, servedOn, spilled, startTogo, stepTogo, TOGO_VERSION, togoTuning as T, type Art, type Cup, type Move, type Paying, type Shift } from '../rules.ts';
import { nextExpansion, upgrades, type UpgradeId } from '../shop.ts';
import { upgradeIds as furnishingIds } from '../upgrades.ts';
import { togoHost } from './host.ts';
import { t, type TextKey } from './i18n.ts';
import { cupLook, type CupLook, type View } from './look.ts';
import type { Picture, Queued, Spot, Worker } from './picture.ts';
import { chooseSound, openSound, soundOn, type Cue } from './sound.ts';
import { assistOn, chooseAssist } from './assist.ts';
import { loadAtlas, poseBox } from './sprites.ts';
import { installStyle } from './style.ts';
import { ticketOf, type Step } from './ticket.ts';
import { brewHint, buildUi, cupNote, dayOf, flyCoins, hideBanner, hideScrim, markText, orderSays, paySays, pumpWords, setHud, setLabels, setAssist, setCue, setMeter, setNotice, setSound, setTicket, setTill, setCrew, setTurn, showBanner, showCard, showRecipes, showVerdict, syncBench, wakeHint, weatherGlyph, type Card, type CrewChip, type Ui } from './ui.ts';
import type { AtlasLook } from '../../barista-blast/page/art.ts';

const BEST = 'coffee-to-go-best';
const STEP_MS = 1000 / T.hz;
/** How much a held pour adds a second, in hundredths of a cup. */
const POUR_PER_SECOND = 40;
/** How long a verdict stays up, and how long the closing card waits so that the last verdict can be read. */
const VERDICT_MS = 2600, ASIDE_MS = 1500, BANNER_MS = 1800;
/** Seconds after last call that the light reaches the evening. */
const EVENING_AFTER = 12;
/** The longest a frame may count for, so a tab that comes back does not get the whole time it was away as one lump. */
const FRAME_MAX = 250;
/**
 * The marker over the milk swings from side to side once in this long, at an even speed, and gives up after this long. Even,
 * not a sine: a sine is fastest through the middle, just where the heart is, and left about 80 ms to stop it there.
 */
export const SWING_MS = 1600;
const SWING_MAX = 9600;
/** How near the middle the marker must stop for a heart, and for a blob. The middle is 0 and the ends are 1. */
const HEART = 0.22, BLOB = 0.6;

/** `seed` and `log` are the whole game: the cafe plays them again under rules `version` to score it, and reads nothing else. */
export type TogoResult = { total: number; record: boolean; version: number; seed: number; log: string; receipt: Receipt };
export type TogoOptions = {
  /** The five days are over. `record` is true when the total beats the best this browser has kept. */
  ended?(result: TogoResult): void;
  /** Opens the picture on the game's canvas. By default, the three.js scene, where the browser has WebGL; where it has none, or this returns nothing, the game goes on without a picture. */
  picture?(canvas: HTMLCanvasElement): Picture | null | Promise<Picture | null>;
  /** The closing card offers to share the season when this is given: the carrying page decides where it goes. A phone opens its share sheet only on the press itself, so draw `ended`'s receipt before it comes. */
  share?(receipt: Receipt): void | Promise<unknown>;
  /** Who comes and what they ask for is drawn from this. By default, a new number for every game. */
  seed?(): number;
  started?(): void;
};
export type TogoGame = {
  /** Holds the clock still while the page asks something, and lets it go on after. */
  pause(on: boolean): void;
  /** Takes the game off the page and lets go of everything it listens to. */
  dispose(): void;
};

function readBest() { try { return Number(localStorage.getItem(BEST)) || 0; } catch { return 0; } }
function writeBest(total: number) { try { localStorage.setItem(BEST, String(total)); } catch { /* kept nowhere; the game goes on */ } }

const guestKey = (day: number, index: number) => `${day}-${index}`;
/** What a new tool is for, said on the card of the day it arrives. */
const lessons: Record<ToolId, TextKey> = {
  tap: 'Cold brew: an iced cup, and the tap up to the band. No espresso.',
  caramel: 'Caramel latte: a latte with the caramel pump in place of syrup.',
  dripper: 'Pour-over: set the dripper, then water in three pours. Let it rest in each band.',
  chocolate: 'Mocha: a latte with the chocolate pump in place of syrup.',
};

const off = (): Spot => ({ x: 0, y: 0, on: false });
/** A resident's name, from their look. */
const crewNames: Record<AtlasLook, string> = { dots: 'Dots', muse: 'Muse', claude: 'Claude', 'grok-bot': 'Grok', gemini: 'Gemini', deepseek: 'DeepSeek', qwen: 'Qwen', doubao: 'Doubao' };
/** The picture the game starts with, and keeps if none can be opened: it shows nothing and the game does not need it. */
const blank: Picture = { resize() {}, start() {}, daylight() {}, line() {}, bench() {}, served() {}, kept() {}, shelf() {}, takings() {}, turn() {}, crew() {}, bonk() {}, calm: false, heads: { front: off(), leaving: off() }, draw() {}, dispose() {} };

/** The three.js scene, loaded when it is wanted: a page without WebGL never downloads it. */
async function openScene(canvas: HTMLCanvasElement, onAssetStatus?: (status: AssetStatus) => void): Promise<Picture | null> {
  if (typeof WebGL2RenderingContext === 'undefined') return null;
  return (await import('./scene3d.ts')).openScene(canvas, onAssetStatus);
}

/** A speech bubble over the picture: where it was last put, and how big it is. */
type Pinned = { el: HTMLElement; w: number; h: number; mode: '' | 'above' | 'docked'; x: number; y: number; stale: boolean };
const pinned = (el: HTMLElement): Pinned => ({ el, w: 0, h: 0, mode: '', x: NaN, y: NaN, stale: true });
/** The longest a guest's first words wait for the guest to step up when the window is in view, before they are shown at the top anyway. */
const SPEECH_WAIT = 1500;

export function playTogo(root: HTMLElement, options: TogoOptions = {}): TogoGame {
  installStyle();
  const ui: Ui = buildUi(root);
  const seed = options.seed ?? (() => Math.floor(Math.random() * 0x100000000));
  let picture: Picture = blank;
  let drawn = seed(), shift: Shift = startTogo(drawn);
  /** Every move of this game that changed it, from the first card on. */
  const played = tape();
  let best = readBest(), record = false;
  let paused = false, sheet = false, pouring: LiquidId | null = null, pourOwed = 0, tickOwed = 0;
  /** When the marker over the milk began to swing, while a heart is being poured. */
  let swing: number | null = null;
  /** The tool that came with this morning, to be said on the day's card. */
  let arrived: ToolId | null = null;
  let last = 0, raf = 0, disposed = false;
  let napBanner: number | undefined;
  let verdictUntil = 0, closingAt = 0, bannerUntil = 0, overlay: (() => void) | null = null;
  /** How far through the day the picture's light was last told, in hundredths. */
  let toldLight = -1;
  let locale = togoHost().locale();
  let heard = soundOn(), assisted = assistOn();
  /** On the first day, the button the finger points at. */
  let pointAt: HTMLButtonElement | null = null;
  const sound = openSound(() => heard);
  const visibility = watchVisibility({
    onMute: muted => sound.hush(muted),
    onHiddenChange: hidden => {
      if (hidden) {
        cancelAnimationFrame(raf);
        raf = 0;
        stopPour();
        return;
      }
      last = 0;
      if (!disposed && !raf) raf = requestAnimationFrame(frame);
    },
  });
  const clockNow = () => visibility.gameTime(performance.now());
  let noticeKind: 'none' | 'lost' | 'unavailable' | 'loading' | 'asset-error' = 'none';
  let noticeCanRetry = false;
  const flat = () => picture === blank && noticeKind !== 'none';
  const syncNotice = () => {
    ui.frame.toggleAttribute('data-flat', flat());
    if (noticeKind === 'none') { setNotice(ui, null); return; }
    const key: TextKey = noticeKind === 'lost' ? '3D view paused. Restoring…'
      : noticeKind === 'unavailable' ? '3D view unavailable.'
        : noticeKind === 'loading' ? 'Loading artwork…'
          : 'Some artwork failed to load.';
    setNotice(ui, t(key), noticeCanRetry);
  };
  const shown = { stage: '', day: 0, hud: '', cup: undefined as Cup | null | undefined, bench: '', ticket: '', paying: undefined as Paying | null | undefined, more: -1, quiet: false, hint: '', hand: '', shelf: -1, second: -1, work: '', look: null as CupLook | null };
  /** What the picture was last told, so it hears only what changed. */
  const told = { cup: undefined as Cup | null | undefined, pouring: null as LiquidId | null, leaning: false, line: '', crew: '' };
  /** Where the barista has turned, and who works behind the counter. */
  let view: View = 'front';
  const crewLooks = () => togoHost().crew();
  const crewName = (who: number) => crewNames[crewLooks()[who] ?? 'dots'];
  /** The guest whose words are up, when they began, and how much of their patience is left on the ring. */
  const speech = { key: '', since: 0, ring: -1 };
  const bubble = pinned(ui.bubble), thanks = pinned(ui.thanks);
  let thanksFrom = 0, thanksUntil = 0, thanksText = '';
  let viewWidth = 0, orderRight = 0;


  const serving = () => shift.stage === 'serving' ? shift : null;
  const covered = () => ui.scrim.hidden === false;
  const running = () => !paused && !covered();
  const salesToday = () => shift.stage === 'done' ? 0 : servedOn(shift.book, shift.day).reduce((sum, served) => sum + served.paid, 0);

  // The overlay is a card or the recipes. Each is drawn by a closure so that a change of language can draw it again.
  function show(draw: () => void) { overlay = draw; draw(); }
  function dismiss() { overlay = null; hideScrim(ui); }

  function card(): Card | null {
    switch (shift.stage) {
      case 'opening': {
        const day = dayOf(shift.day), nextTool = tools[shift.book.tools];
        return {
          title: t('Day {day}', { day: shift.day }), sub: day.name[locale], glyph: weatherGlyph[day.weather],
          flash: t('Today’s goal: {coins} coins', { coins: shift.goal }),
          growth: growth(shift),
          notes: [
            `${t('Forecast')}: ${day.forecast[locale]}`,
            ...(arrived ? [`${t('New today: {tool}', { tool: tools.find(tool => tool.id === arrived)!.name[locale] })}. ${t(lessons[arrived])}`] : []),
            ...(shift.day === 1 ? [t('Follow the pointing hand to serve your first hot Americano.')] : []),
            ...(shift.day === T.multiFrom ? [t('From today a guest may ask for several cups. They wait in the carrier and go out together.')] : []),
            ...(shift.day === T.pestFrom ? [t('Bonk only 💢 guests.')] : []),
            ...(shift.day === T.napFrom ? [t('Sleeping crew stop restocking. Tap 😴 to wake them.')] : []),
            ...(nextTool ? [t('Hit the goal to unlock the {tool} for free.', { tool: nextTool.name[locale] })] : []),
          ],
          tips: [
            ...(shift.day === T.rushFrom ? [t('From today the middle of the day brings a rush: guests come close together. After it the street goes quiet for a while.')] : []),
            ...(shift.day === T.pestFrom ? [t('From today some guests are pests 💢 with half the patience. Bonk one with the squeaky hammer and they calm down, but tip nothing. Bonk a nice guest and they storm off.')] : []),
            ...(shift.day === 1 ? [
              t('Behind you, {beans} keeps the beans and {milk} the milk. They fetch more when it runs low. Turn with the arrows to watch them.', { beans: crewName(0), milk: crewName(1) }),
              t('Americano: espresso, then hot water up to the band.'), t('Latte: espresso, then milk up to the band.'),
              t('A guest who waits too long walks off.'), t('The window shuts when the clock runs out. Anyone still in line behind the window goes home.'),
              t('{count} perfect cups in a row start a fever: double tips for a while.', { count: feverOf(shift.book.owned) }),
            ] : []),
          ],
          action: t('Open the window'),
        };
      }
      case 'closing': {
        const today = servedOn(shift.book, shift.day), { sales, goal, won } = shift, next = continues(shift) ? dayOf(shift.day + 1) : null, late = shift.day >= days.length;
        const feature = nextExpansion(shift.book.owned);
        const items = feature ? [feature, ...furnishingIds] : furnishingIds;
        return {
          title: t('Closing time'), sub: t('Day {day}', { day: shift.day }), glyph: sales >= goal ? '🎯' : '🌙',
          flash: sales >= goal ? t('Goal made!') : t('{coins} short of the goal.', { coins: goal - sales }),
          bar: goal ? sales / goal : 0,
          growth: growth(shift, today),
          rows: [
            [t('Cups served'), String(today.filter(served => served.cup).length)],
            ...(today.some(served => !served.cup) ? [[t('Walked away'), String(today.filter(served => !served.cup).length)] as [string, string]] : []),
            [t('Tips'), String(today.reduce((sum, served) => sum + served.verdict.tip, 0))],
            [t('Today’s takings'), `${sales} / ${goal}`],
          ],
          notes: [
            ...(won && next ? [t('New tomorrow: {tool}', { tool: tools.find(tool => tool.id === won)!.name[locale] })] : []),
            ...(late && next ? [t('The season is over, and the window stays open. It shuts on the first day that misses its goal.')] : []),
            ...(next ? [`${t('Tomorrow’s forecast')}: ${next.forecast[locale]}`] : []),
          ],
          action: next ? t('Next day') : t('See the total'),
          ...(next ? { shop: {
            purse: purseOf(shift.book),
            items: items.map(id => ({ id, featured: id === feature, name: upgrades[id].name[locale], does: upgrades[id].does[locale], price: upgrades[id].price, owned: shift.book.owned.includes(id) })),
            buy,
          } } : {}),
        };
      }
      case 'done':
        return {
          ...togoClosingCard(shift, best, record),
          ...(options.share ? { aside: { label: t('Share this season'), run: () => options.share!(receiptOf()) } } : {}),
        };
      default: return null;
    }
  }

  /** Buys an upgrade from the closing card, and draws the card again with what is left in the till. */
  function buy(upgrade: UpgradeId) {
    const before = shift;
    dispatch({ action: 'buy', upgrade });
    if (shift === before) return;
    sound.play('paid');
    const scroll = ui.scrim.querySelector('.ctg-card-info')?.scrollTop ?? 0;
    overlay?.();
    const info = ui.scrim.querySelector<HTMLElement>('.ctg-card-info');
    if (info) { info.scrollTop = scroll; info.focus({ preventScroll: true }); }
  }

  function showStageCard() {
    const view = card();
    if (!view) return;
    if (shift.stage === 'closing' && shift.sales >= shift.goal) sound.play('goal');
    show(() => showCard(ui, card() ?? view, advance));
  }

  function advance() {
    if (shift.stage === 'opening') {
      const first = shift.day === 1;
      dispatch({ action: 'open' });
      if (first) options.started?.();
      dismiss();
      ui.cups.get('hot')?.focus({ preventScroll: true });
    } else if (shift.stage === 'closing') {
      arrived = shift.won;
      dispatch({ action: 'next' });
      if ((shift as Shift).stage === 'done') finish();
      showStageCard();
    } else if (shift.stage === 'done') {
      drawn = seed(); shift = startTogo(drawn); played.clear(); record = false; arrived = null;
      enter();
      showStageCard();
    }
  }

  const receiptOf = () => togoReceipt(shift, best, record);

  function finish() {
    const total = shift.book.till;
    record = total > best;
    if (record) { best = total; writeBest(total); }
    options.ended?.({ total, record, version: TOGO_VERSION, seed: drawn, log: played.code(), receipt: receiptOf() });
  }

  /** Called whenever a new day's opening card goes up: nobody is in the street, and the weather is the day's. */
  function enter() {
    picture.start(dayOf(shift.day).weather, shift.book.tools, shift.book.owned);
    told.cup = undefined; told.line = ''; told.crew = ''; toldLight = -1; picture.daylight(0);
    view = 'front'; picture.turn(view); setTurn(ui, view);
    showVerdict(ui, null); verdictUntil = 0; bannerUntil = 0; hideBanner(ui); closingAt = 0; tickOwed = 0; speech.key = ''; thanksText = '';
    stopPour(); stopSwing();
  }

  /** What the bench's own moves sound like. */
  const benchCue: Partial<Record<Move['action'], Cue>> = { brew: 'shot', delegate: 'cup', cup: 'cup', dripper: 'cup', shot: 'shot', pump: 'pump', lid: 'lid', toss: 'toss', coin: 'coin', bonk: 'bonk', nudge: 'cup' };

  function dispatch(move: Move) {
    const before = shift, after = stepTogo(before, move);
    if (after === before) return;
    shift = after;
    played.push(move);
    const cue = benchCue[move.action];
    if (cue) sound.play(cue);
    if (move.action === 'cup' && move.temp === 'iced') sound.play('ice');
    if (before.stage === 'serving') {
      const gone = after.book.log.length > before.book.log.length;
      const placed = move.action === 'hand';
      if (placed && (gone || (after.stage === 'serving' && after.paying))) handedOver(before, after);
      else if (placed && after.stage === 'serving') setAside(before, after);
      else if (move.action === 'bonk') bonked(before, after);
      else if (move.action === 'tick' && gone) walkedOff(after.stage === 'serving' ? after.clock : before.clock + (move.action === 'tick' ? move.steps : 0), before);
      else if (before.paying && gone) paid(before.paying.served, -owed(before.paying), before.paying.short);
      else if (move.action === 'change' && after.stage === 'serving' && after.paying?.short) { sound.play('bad'); ui.status.textContent = paySays(after.paying); }
      if (after.stage === 'serving') {
        // The rush comes up the street, and a fever starts: each says so across the window.
        if (after.arrived > before.arrived && after.plan.slice(before.arrived, after.arrived).some(arrival => arrival.rush) && !before.plan.slice(0, before.arrived).some(arrival => arrival.rush)) banner(t('Rush hour!'));
        if (after.fever > before.fever) { banner(t('Fever! Tips ×{times}', { times: T.feverTip })); sound.play('goal'); }
        // A resident nods off: the window says who.
        const dozed = after.crew.findIndex((hand, at) => hand.doing === 'napping' && before.crew[at]?.doing !== 'napping');
        // Another word already across the window keeps its place: the chip still says who is napping.
        if (dozed >= 0 && !bannerUntil) { banner(wakeHint(after.crew[dozed].job, crewName(dozed)), dozed); sound.play('fine'); }
        if (move.action === 'nudge' && napBanner === move.who) {
          hideBanner(ui); bannerUntil = 0;
        }
      }
      if (after.stage === 'closing') { stopPour(); stopSwing(); closingAt = clockNow() + VERDICT_MS; }
    }
    if (before.stage === 'closing' && move.action === 'next' && after.stage === 'opening') enter();
    sync();
    tellLine();
  }

  function banner(text: string, who?: number) { napBanner = who; showBanner(ui, text); bannerUntil = clockNow() + BANNER_MS; }

  /** The guest at the window takes what was made for them: one verdict for it all, the worst of the cups. */
  function handedOver(before: Extract<Shift, { stage: 'serving' }>, after: Shift) {
    const guest = before.line[0], served = after.stage === 'serving' && after.paying ? after.paying.served : after.book.log.slice(before.book.log.length), cup = served[served.length - 1]?.cup;
    if (!guest || !cup) return;
    const now = clockNow(), stars = Math.min(...served.map(each => each.verdict.stars)) as 0 | 1 | 2 | 3;
    const marks = [...new Set(served.flatMap(each => each.verdict.misses))].map(markText), perfect = served.filter(each => each.verdict.stars === 3).length;
    stopPour(); stopSwing();
    picture.served(guestKey(before.day, guest.index), stars, cup);
    const cashier = served[0].cashier ? t('{name} took payment', { name: crewName(0) }) : '';
    showVerdict(ui, {
      stars, note: cashier, tip: served.reduce((sum, each) => sum + each.verdict.tip, 0), marks, art: served.some(each => each.verdict.art),
      streak: served[served.length - 1].verdict.stars === 3 ? before.book.streak + perfect : 0,
    });
    ui.status.textContent = [t('{stars} out of 3 stars', { stars }), ...(marks.length ? marks : [t('Perfect cup!')]), cashier].filter(Boolean).join(' ');
    if (cashier) paid(served);
    sound.play(stars === 3 ? 'good' : stars === 0 ? 'bad' : 'fine');
    verdictUntil = now + VERDICT_MS;
  }

  /** A cup went into the carrier, to wait for the rest of the order. It is judged as it stands. */
  function setAside(before: Extract<Shift, { stage: 'serving' }>, after: Extract<Shift, { stage: 'serving' }>) {
    const index = Object.keys(after.trays).map(Number).find(at => (after.trays[at]?.length ?? 0) > (before.trays[at]?.length ?? 0));
    if (index === undefined) return;
    const tray = after.trays[index], { order, cup } = tray[tray.length - 1], arrival = after.plan[index], verdict = judge(order, cup, 1, 0, 0, bandOf(after.book.owned));
    const marks = verdict.misses.map(markText);
    stopPour(); stopSwing();
    picture.kept(cup);
    showVerdict(ui, {
      stars: verdict.stars, tip: 0, marks, art: verdict.art, streak: 0,
      note: t('In the carrier. {made} of {want}.', { made: tray.length, want: arrival.orders.length }),
    });
    sound.play(verdict.stars === 3 ? 'good' : verdict.stars === 0 ? 'bad' : 'fine');
    verdictUntil = clockNow() + ASIDE_MS;
  }

  /** The guest has paid, and goes: with a word of thanks when every cup was perfect and the change was right. */
  function paid(served: Paying['served'], over = 0, short = false) {
    const now = clockNow(), coins = served.reduce((sum, cup) => sum + cup.paid, 0) - Math.max(0, over);
    sound.play(over > 0 ? 'bad' : 'paid');
    flyCoins(ui, coins);
    if (over > 0) {
      const lost = t('Gave {coins} too much change.', { coins: over });
      showVerdict(ui, { stars: 0, tip: 0, marks: [lost], art: false, streak: 0 }); ui.status.textContent = lost; verdictUntil = now + ASIDE_MS;
    }
    thanksText = over <= 0 && !short && served.every(cup => cup.verdict.stars === 3) ? guests[served[0].guest].thanks[locale] : ''; thanksFrom = now + 250; thanksUntil = now + 2400;
  }

  /** The hammer came down on the guest at the window: a pest calms down and waits again; anyone else storms off with nothing. */
  function bonked(before: Extract<Shift, { stage: 'serving' }>, after: Shift) {
    const guest = before.line[0];
    if (!guest) return;
    stopPour(); stopSwing();
    picture.bonk(guestKey(before.day, guest.index));
    const stayed = after.stage === 'serving' && after.line[0]?.index === guest.index;
    const words = stayed ? t('Calmed down. No tip from this one.') : t('They stormed off. Bonk only the pests 💢.');
    showVerdict(ui, { stars: 0, tip: 0, marks: stayed ? [] : [markText('bonk')], art: false, streak: 0, note: words, glyph: stayed ? '🔨💫' : '🔨💢' });
    ui.status.textContent = words;
    if (!stayed) sound.play('bad');
    verdictUntil = clockNow() + (stayed ? ASIDE_MS : VERDICT_MS);
  }

  /** A guest gave up and left with nothing, or closing time sent the line home: the window says so, as it says a verdict. */
  function walkedOff(clock: number, before: Extract<Shift, { stage: 'serving' }>) {
    const shut = clock >= closesAt(before.plan) && before.clock < closesAt(before.plan);
    if (shut) banner(t('Closing time'));
    const gone = shut ? t('Sent home at closing time.') : t('Walked off without a cup.');
    if (sheet) closeRecipes();
    showVerdict(ui, { stars: 0, tip: 0, marks: [gone], art: false, streak: 0 });
    ui.status.textContent = gone;
    sound.play('bad');
    verdictUntil = clockNow() + VERDICT_MS;
  }

  // The bench.
  const press = (node: HTMLButtonElement, move: () => Move | null) => node.addEventListener('click', () => { if (node.disabled) return; const next = move(); if (next) dispatch(next); });
  for (const [temp, node] of ui.cups) press(node, () => ({ action: 'cup', temp }));
  press(ui.brew, () => running() && !pouring && swing === null ? { action: 'brew' } : null);
  press(ui.delegate, () => running() ? { action: 'delegate' } : null);
  press(ui.dripper, () => ({ action: 'dripper' }));
  press(ui.shot, () => ({ action: 'shot' }));
  for (const [syrup, node] of ui.pumps) press(node, () => ({ action: 'pump', syrup }));
  press(ui.lid, () => { stopSwing(); return { action: 'lid' }; });
  press(ui.toss, () => { stopSwing(); return { action: 'toss' }; });
  press(ui.hand, () => running() && !ui.hand.disabled ? { action: 'hand' } : null);
  press(ui.bonk, () => ({ action: 'bonk' }));
  ui.crew.forEach((node, who) => press(node, () => ({ action: 'nudge', who })));
  // Turning: from the window to either side, and from a side back to the window.
  const turnTo = (next: View) => { view = next; picture.turn(view); setTurn(ui, view); };
  ui.turns.left.addEventListener('click', () => turnTo(view === 'right' ? 'front' : 'left'));
  ui.turns.right.addEventListener('click', () => turnTo(view === 'left' ? 'front' : 'right'));
  // The till.
  for (const [value, node] of ui.till.coins) press(node, () => ({ action: 'coin', value }));
  press(ui.till.clear, () => ({ action: 'clear' }));
  // One big button at the till: the change goes over once it is counted, and a card or the exact cash is simply taken.
  press(ui.till.take, () => { const paying = serving()?.paying; return paying && paying.cash && paying.cash !== billOf(paying.served) ? { action: 'change' } : { action: 'take' }; });

  // A pour is the one thing held down: by pointer, or by Space or Enter on the button. When the hand comes off, the drink rests.
  function startPour(liquid: LiquidId, node: HTMLElement) {
    const cup = serving()?.cup;
    if (!cup || cup.lid || spilled(cup) || !running() || swing !== null || serving()?.paying) return;
    stopPour();
    pouring = liquid; pourOwed = 0; node.classList.add('on'); sound.pour(true);
  }
  function stopPour() {
    if (pouring === null) return;
    ui.pours.get(pouring)?.classList.remove('on'); pouring = null; sound.pour(false);
    dispatch({ action: 'rest' });
  }
  for (const [liquid, node] of ui.pours) {
    const mine = () => { if (pouring === liquid) stopPour(); };
    node.addEventListener('pointerdown', event => { if (node.disabled || event.button > 0) return; try { node.setPointerCapture(event.pointerId); } catch { /* no capture: the up still ends it */ } startPour(liquid, node); });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur'] as const) node.addEventListener(type, mine);
    node.addEventListener('contextmenu', event => event.preventDefault());
    node.addEventListener('keydown', event => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); if (!event.repeat && !node.disabled) startPour(liquid, node); } });
    node.addEventListener('keyup', event => { if (event.key === ' ' || event.key === 'Enter') mine(); });
  }

  // Latte art: one press sets the marker swinging over the milk, and the next stops it. The nearer the middle, the better the heart.
  /** Where the marker is, from -1 to 1: it sets out from the middle to the right, as a triangle wave. */
  const swingAt = (now: number) => {
    if (swing === null) return 0;
    const phase = ((now - swing) / SWING_MS) % 1;
    return phase < 0.25 ? phase * 4 : phase < 0.75 ? 2 - phase * 4 : phase * 4 - 4;
  };
  function stopSwing() { if (swing === null) return; swing = null; ui.swing.hidden = true; shown.bench = ''; }
  ui.art.addEventListener('click', () => {
    const now = clockNow();
    if (swing === null) { if (!running()) return; stopPour(); swing = now; ui.swing.hidden = false; shown.bench = ''; sync(); return; }
    const miss = Math.abs(swingAt(now)), quality: Art = miss <= HEART ? 2 : miss <= BLOB ? 1 : 0;
    stopSwing();
    sound.play(quality === 2 ? 'art' : 'fine');
    dispatch({ action: 'art', quality });
  });

  ui.assist.addEventListener('click', () => { assisted = !assisted; chooseAssist(assisted); setAssist(ui, assisted); shown.hint = '\n'; sync(); });
  ui.sound.addEventListener('click', () => { heard = !heard; chooseSound(heard); setSound(ui, heard); if (!heard) sound.pour(false); else sound.play('coin'); });

  // The recipes go over the game, and the clock waits while they are read. Escape and their own button put them away.
  function closeRecipes() { sheet = false; dismiss(); ui.recipes.focus({ preventScroll: true }); }
  function openRecipes() {
    if (covered() || shift.stage === 'closing' && closingAt) return;
    stopPour(); stopSwing(); sheet = true;
    show(() => showRecipes(ui, shift.book.tools, locale, closeRecipes));
  }
  ui.recipes.addEventListener('click', openRecipes);
  ui.frame.addEventListener('keydown', event => {
    if (event.key === 'Escape' && sheet) { event.preventDefault(); closeRecipes(); return; }
    if (event.key !== 'Tab' || !covered()) return;
    // Focus stays on the sheet: Tab goes round its buttons.
    const stops = [...ui.scrim.querySelectorAll<HTMLElement>('button:not(:disabled, [hidden]), summary, [tabindex="0"]')];
    if (!stops.length) return;
    const first = stops[0], end = stops[stops.length - 1], at = document.activeElement;
    if (event.shiftKey && (at === first || !ui.scrim.contains(at))) { event.preventDefault(); end.focus(); }
    else if (!event.shiftKey && (at === end || !ui.scrim.contains(at))) { event.preventDefault(); first.focus(); }
  });

  /** Tells the picture who is in the line, when that has changed. */
  function tellLine() {
    const live = serving(), queued: Queued[] = live ? live.line.map((guest, place) => {
      const arrival = live.plan[guest.index];
      return { key: guestKey(live.day, guest.index), look: guests[arrival.guest].look, late: place === 0 && !live.paying && guest.waited > patienceOf(arrival, live.book.owned, guest.bonked) * T.hz, pest: arrival.pest && !guest.bonked, dazed: guest.bonked };
    }) : [];
    const sig = queued.map(guest => `${guest.key}${guest.late ? '!' : ''}${guest.pest ? 'p' : ''}${guest.dazed ? 'd' : ''}`).join();
    if (sig === told.line) return;
    told.line = sig; picture.line(queued);
  }

  /** Puts a bubble where it belongs: over a head the picture can see (`above`), or at the top of the picture (`docked`), or away. */
  function pin(at: Pinned, mode: Pinned['mode'], spot: Spot) {
    if (!mode) { if (at.mode) { at.el.hidden = true; at.mode = ''; } return; }
    if (at.mode !== mode) { if (!at.mode) at.el.hidden = false; at.el.classList.toggle('docked', mode === 'docked'); at.mode = mode; at.stale = true; at.x = NaN; }
    if (at.stale) { at.w = at.el.offsetWidth; at.h = at.el.offsetHeight; at.stale = false; }
    // The day and the clock sit over the top of the window: a bubble stays under them.
    const ceiling = ui.notice.hidden ? ui.hud : ui.notice;
    const top = ceiling.offsetTop + ceiling.offsetHeight + 14 + at.h;
    const center = mode === 'docked' ? viewWidth / 2 : spot.x;
    const x = Math.round(Math.min(Math.max(center, at.w / 2 + 8), orderRight - at.w / 2));
    const y = Math.round(mode === 'docked' ? top : Math.max(spot.y - 12, top));
    if (x === at.x && y === at.y) return;
    at.x = x; at.y = y;
    at.el.style.setProperty('--x', `${x}px`); at.el.style.setProperty('--y', `${y}px`);
    at.el.style.setProperty('--tail', `${Math.round(Math.min(Math.max(spot.x - (x - at.w / 2), 16), Math.max(16, at.w - 16)))}px`);
  }

  /** The words of the guest at the window, with their patience on the corner; and the thanks of the one who has just left. */
  function tellBubbles(now: number) {
    const live = serving(), guest = live?.line[0];
    if (live && guest && guest.waited >= 0) {
      const arrival = live.plan[guest.index], tray = live.trays[guest.index] ?? [], busy = !!live.cup && arrival.orders.length > 1 && !live.paying, key = `${guestKey(live.day, guest.index)}${live.paying ? `-pays${live.paying.short && owed(live.paying) > 0 ? `-short${owed(live.paying)}` : ''}` : `-${tray.length}${live.secondBar ? '-pending' : ''}${busy ? '-busy' : ''}`}${arrival.pest ? guest.bonked ? '-calm' : '-pest' : ''}`;
      if (speech.key !== key) {
        speech.key = key; speech.since = now; speech.ring = -1;
        const left = ordersAtBench(live);
        // Several cups are said one to a line, with a tick on the ones already in the carrier.
        const cups = arrival.orders.length === 1 ? orderSays(arrival.orders[0], locale) : [t('{count} cups, please.', { count: arrival.orders.length }), ...arrival.orders.map(order => `${left.includes(order) ? '・' : order === live.secondBar?.made.order ? '⌛' : '✓'} ${orderSays(order, locale)}`)].join('\n');
        // While one of several cups is on the bench the words must not cover it: only how far the order is, and the cup being made.
        const one = busy && live.cup ? `✓ ${tray.length}/${arrival.orders.length}\n・ ${orderSays(left[matchOf(left, live.cup)], locale)}` : null;
        // A pest says it rudely, until the hammer; then meekly.
        const temper = arrival.pest && !live.paying ? guest.bonked ? `💫 ${t('Ow… okay, okay. I can wait.')}\n` : `💢 ${t('Hurry up! I have places to be!')}\n` : '';
        const says = live.paying ? paySays(live.paying) : `${temper}${one ?? cups}`;
        ui.says.textContent = says; bubble.stale = true; ui.status.textContent = says;
        ui.bubble.classList.toggle('ctg-pest', arrival.pest && !guest.bonked && !live.paying);
      }
      // The ring runs down once for their patience, and then once more in red for how long they will still stand there. A guest with their cup waits for nothing.
      const patience = patienceOf(arrival, live.book.owned, guest.bonked) * T.hz, late = !live.paying && guest.waited > patience;
      const ratio = live.paying ? 1 : Math.max(0, Math.min(1, late ? 1 - (guest.waited - patience) / (patience * (T.leave - 1)) : 1 - guest.waited / patience)), step = Math.round(ratio * 50) + (late ? 100 : 0);
      if (step !== speech.ring) {
        speech.ring = step;
        ui.ring.style.setProperty('--ratio', String(Math.round(ratio * 50) / 50));
        ui.ring.style.setProperty('--tone', late || ratio <= 0.25 ? '#E0572F' : ratio > 0.5 ? '#2FA36B' : '#FFC83D');
        ui.bubble.classList.toggle('late', late);
      }
      const spot = picture.heads.front, waiting = picture !== blank && !spot.on && !live.cup && now - speech.since < SPEECH_WAIT;
      pin(bubble, waiting ? '' : spot.on ? 'above' : 'docked', spot);
    } else { pin(bubble, '', picture.heads.front); speech.key = ''; }
    const gone = picture.heads.leaving;
    if (thanksText && now >= thanksFrom && now < thanksUntil && gone.on) {
      if (ui.thanks.textContent !== thanksText) { ui.thanks.textContent = thanksText; thanks.stale = true; }
      pin(thanks, 'above', gone);
    } else pin(thanks, '', gone);
  }

  /** Tells the picture what is on the bench, when that has changed. */
  function tellBench() {
    const cup = serving()?.cup ?? null;
    const leaning = swing !== null;
    if (cup === told.cup && pouring === told.pouring && leaning === told.leaning) return;
    told.cup = cup; told.pouring = pouring; told.leaning = leaning;
    picture.bench(cup, pouring, leaning);
  }

  function teamwork(live: ReturnType<typeof serving>, job: ReturnType<typeof machineJob>) {
    if (!live) return '';
    if (live.paying && live.book.owned.includes('cashier')) return t('{name} is away. Take payment.', { name: crewName(0) });
    if (job?.blocked === 'busy') return live.crew[1].doing === 'napping'
      ? wakeHint('milk', crewName(1)) : t('{name} is busy. Make it by hand or wait.', { name: crewName(1) });
    if (job?.blocked && (job.action === 'delegate' || !assisted)) return restock(job.blocked)[0];
    const made = live.secondBar?.made ?? live.trays[live.line[0]?.index]?.find(one => one.cup.machine === 'twin');
    if (!made || live.paying) return '';
    return t(live.secondBar ? '{name} is making a {drink}' : '{name} put a {drink} in the carrier', { name: crewName(1), drink: drinkOf(made.order.drink).name[locale] });
  }

  /** What the barista should do next: in words, how it should look (a plain nudge, a mistake, or the last step), and the button that does it. */
  function nextStep(steps: readonly Step[] | null, cup: Cup | null, last: string, job: ReturnType<typeof machineJob>, waiting: boolean): [string, 'do' | 'bad' | 'go', HTMLButtonElement | null] {
    if (swing !== null) return [t('Stop the marker in the middle to pour a heart.'), 'do', ui.art];
    if (cup && spilled(cup)) return [t('It spilled. Toss it and start again.'), 'bad', ui.toss];
    if (!steps) return ['', 'go', null];
    if (steps.some(step => step.state === 'wrong')) return [t('That is not what they asked for. Toss it and start again.'), 'bad', ui.toss];
    if (job?.action === 'brew') {
      if (job.blocked === 'beans' || job.blocked === 'milk') return restock(job.blocked);
      return [brewHint(job.order, locale), 'do', ui.brew];
    }
    if (job && !job.blocked) return [t('Let {name} start a {drink} while you work.', { name: crewName(1), drink: drinkOf(job.order.drink).name[locale] }), 'do', ui.delegate];
    const next = cup?.lid ? undefined : steps.find(step => step.state === 'todo');
    if (!next) return waiting ? ['', 'do', null] : [last, 'go', ui.hand];
    switch (next.kind) {
      case 'cup': return [t(next.temp === 'hot' ? 'Take a hot cup.' : 'Take an iced cup.'), 'do', ui.cups.get(next.temp) ?? null];
      case 'dripper': return [t('Put the dripper on the cup.'), 'do', ui.dripper];
      case 'shots': return serving()?.stock.beans ? [t('Tap Espresso once for each shot.'), 'do', ui.shot] : restock('beans');
      case 'pumps': return [t(cup?.machine === 'brewer' ? 'Brewed. Add {pumps}.' : 'Add {pumps}.', { pumps: pumpWords(next.syrup, next.want - next.have, locale) }), 'do', ui.pumps.get(next.syrup) ?? null];
      case 'pour': if (next.liquid === 'milk' && !serving()?.stock.milk) return restock('milk');
        return [t(next.want > 1 ? 'Pour to a band, let go, and let it rest. Three times.' : 'Hold a pour button until the drink is in the pink band, then let go.'), 'do', ui.pours.get(next.liquid) ?? null];
      case 'lid': return [t(cup?.machine === 'brewer' ? 'Brewed. Put the lid on.' : 'Put the lid on.'), 'do', ui.lid];
      case 'art': return ['', 'do', ui.art];
      default: return ['', 'do', null];
    }
  }

  function restock(job: CrewChip['job']): [string, 'bad', HTMLButtonElement | null] {
    const who = serving()?.crew.findIndex(hand => hand.job === job && hand.doing === 'napping') ?? -1;
    return who < 0 ? [t(job === 'beans' ? 'Waiting for beans' : 'Waiting for milk'), 'bad', null]
      : [wakeHint(job, crewName(who)), 'bad', ui.crew[who]];
  }

  let portraitLook: AtlasLook | undefined;
  async function showPortrait(look: AtlasLook | undefined) {
    portraitLook = look;
    ui.portrait.hidden = true;
    if (!look) return;
    const atlas = await loadAtlas().catch(() => null);
    if (!atlas || disposed || portraitLook !== look) return;
    const { x, y, width, height } = poseBox(look, 'stand');
    const ctx = ui.portrait.getContext('2d');
    if (!ctx) return;
    ui.portrait.width = width;
    ui.portrait.height = height;
    ctx.drawImage(atlas, x, y, width, height, 0, 0, width, height);
    ui.portrait.hidden = false;
  }

  /** Tells the picture and the chips who works behind the counter and how much is left, when that has changed. */
  function tellCrew() {
    const live = serving(), looks = crewLooks();
    const stock = live ? { beans: live.stock.beans / T.beans, milk: live.stock.milk / T.milk } : { beans: 1, milk: 1 };
    const crew = live?.crew ?? [{ job: 'beans', doing: 'ready', left: 0 }, { job: 'milk', doing: 'ready', left: 0 }] as const;
    const sig = `${looks.join()}|${crew.map(hand => hand.doing).join()}|${Math.round(stock.beans * 20)}|${Math.round(stock.milk * 20)}|${locale}`;
    if (sig === told.crew) return;
    told.crew = sig;
    const workers: Worker[] = crew.map((hand, at) => ({ look: looks[at] ?? 'dots', doing: hand.doing }));
    picture.crew(workers, stock);
    setCrew(ui, crew.map((hand, at): CrewChip => ({ name: crewName(at), job: hand.job, left: hand.job === 'beans' ? stock.beans : stock.milk, doing: hand.doing })));
  }

  /** Brings the page's words and states in step with the shift. Each part is touched only when it changed. */
  function sync() {
    const language = togoHost().locale();
    if (language !== locale) {
      locale = language; setLabels(ui, locale); syncNotice(); shown.hud = ''; shown.ticket = '\n'; shown.bench = ''; shown.paying = undefined; shown.more = -1; shown.hint = '\n'; shown.hand = ''; speech.key = ''; thanks.stale = bubble.stale = true; overlay?.();
    }
    const day = shift.day, sales = salesToday(), goal = shift.stage === 'done' ? 0 : shift.goal;
    // The day's clock: how long until the window shuts. Last call comes before it, when the last guest of the day sets out.
    const live = shift.stage === 'serving' ? shift : null, shuts = live ? closesAt(live.plan) : 0;
    const span = Math.ceil(shuts / T.hz), untilShut = live ? Math.max(0, Math.ceil((shuts - live.clock) / T.hz)) : null;
    const called = !!live && live.clock >= (live.plan[live.plan.length - 1]?.at ?? 0), fever = live ? Math.ceil(live.fever / T.hz) : 0;
    const hud = `${shift.stage}|${day}|${sales}|${goal}|${shift.book.streak}|${untilShut}|${called}|${fever}`;
    if (shown.hud !== hud) {
      shown.hud = hud;
      ui.frame.dataset.stage = shift.stage;
      if (shift.book.owned.includes('cashier')) picture.takings(sales);
      setHud(ui, { day, weather: dayOf(day).weather, sales, goal, streak: shift.book.streak, left: untilShut, span, called, fever, feverAt: feverOf(shift.book.owned) });
    }
    // The light follows the clock toward evening, and is nearly there by last call: a day that is served quickly closes soon after it.
    if (live) { const dusk = (live.plan[live.plan.length - 1]?.at ?? 0) + EVENING_AFTER * T.hz, light = Math.min(100, Math.round(live.clock / Math.max(1, dusk) * 100)); if (light !== toldLight) { toldLight = light; picture.daylight(light / 100); } }
    const now = serving(), cup = now?.cup ?? null, guest = now?.line[0], paying = now?.paying ?? null;
    if (now && flat()) {
      const look = view !== 'front' ? crewLooks()[view === 'left' ? 0 : 1]
        : guest && guest.waited >= 0 ? guests[now.plan[guest.index].guest].look : undefined;
      if (look !== portraitLook) void showPortrait(look);
    } else if (portraitLook) void showPortrait(undefined);
    const left = now ? ordersAtBench(now) : [];
    const waiting = !!now?.secondBar && left.length === 1;
    const job = now && !pouring && swing === null ? machineJob(now) : null;
    const available = job && !job.blocked ? job.action : null;
    const work = teamwork(now, job);
    if (shown.work !== work) { shown.work = work; ui.work.hidden = !work; ui.work.textContent = work; }
    const atWindow = left.length > 0 && !waiting;
    const stock = now?.stock ?? { beans: T.beans, milk: T.milk };
    const bench = `${atWindow}|${available}|${shift.stage}|${shift.book.tools}|${swing !== null}|${stock.beans > 0}|${stock.milk > 0}`;
    if (shown.cup !== cup || shown.bench !== bench) {
      shown.cup = cup; shown.bench = bench;
      syncBench(ui, { cup, atWindow, active: shift.stage === 'serving', tools: shift.book.tools, owned: shift.book.owned, available, swinging: swing !== null, stock });
      shown.look = cup ? cupLook(cup, bandOf(shift.book.owned)) : null;
      setMeter(ui, shown.look);
    }
    if (shown.paying !== paying) { shown.paying = paying; setTill(ui, paying); }
    const steps = left.length ? ticketOf(left[cup ? matchOf(left, cup) : 0], cup, bandOf(shift.book.owned)) : null;
    const note = shift.stage !== 'serving' ? '' : paying ? (paying.cash && paying.cash !== billOf(paying.served) ? t('Count out the change.') : '') : cupNote(cup, locale);
    // What the big button does with this cup: out of the window, or into the carrier to wait for the rest.
    const handing = left.length > 1 ? t('Into the carrier') : t('Hand it over');
    if (handing !== shown.hand) { shown.hand = handing; ui.hand.textContent = handing; }
    // The picture shows the cups waiting in the carrier.
    const carried = now && guest && !paying ? now.trays[guest.index]?.length ?? 0 : 0;
    const second = now?.secondBar?.left ?? 0;
    if (carried !== shown.shelf || second !== shown.second) {
      shown.shelf = carried; shown.second = second;
      const progress = second ? 1 - second / T.secondBarSteps : null;
      picture.shelf(carried, progress);
      ui.work.style.setProperty('--progress', `${100 * (progress ?? 1)}%`);
    }
    const ticket = steps ? JSON.stringify(steps) : note;
    if (ticket !== shown.ticket) { shown.ticket = ticket; setTicket(ui, steps, note, locale); }
    // With assist off, nothing says or lights what comes next. The first day is guided whatever assist says, and a finger
    // points at the button to press.
    const firstDay = shift.stage === 'serving' && shift.day === 1;
    const [said, tone, cue] = (assisted || firstDay) && shift.stage === 'serving' && !paying ? nextStep(steps, cup, `${handing}!`, job, waiting) : ['', 'do' as const, null];
    setCue(ui, cue, tone);
    pointAt = !firstDay ? null : paying ? (ui.till.take.disabled ? null : ui.till.take) : cue;
    if (said !== shown.hint) {
      shown.hint = said; ui.hint.hidden = !said; ui.hint.textContent = said; ui.hint.dataset.tone = tone;
      ui.hint.toggleAttribute('data-compact', cue === ui.brew || cup?.machine === 'brewer' || (tone === 'bad' && cue !== ui.toss));
    }
    const more = now ? Math.max(0, now.line.length - 3) : 0;
    if (more !== shown.more) { shown.more = more; ui.more.hidden = !more; ui.more.textContent = more ? t('{count} more waiting', { count: more }) : ''; }
    // The hammer is there while someone stands at the window and has not got their cups yet.
    const bonkable = !!now && now.day >= T.pestFrom && !paying && !!guest && guest.waited >= 0;
    if (ui.bonk.hidden === bonkable) { ui.bonk.hidden = !bonkable; }
    ui.bonk.toggleAttribute('data-pest', bonkable && !!now && now.plan[guest!.index].pest && !guest!.bonked);
    tellCrew();
    const quiet = !!now && now.line.length === 0;
    if (quiet !== shown.quiet) { shown.quiet = quiet; ui.quiet.hidden = !quiet; }
  }

  function update(dt: number, now: number) {
    const live = serving();
    if (live && running()) {
      if (pouring !== null) {
        const cup = live.cup;
        if (!cup || cup.lid || spilled(cup)) stopPour();
        else {
          pourOwed += dt / 1000 * POUR_PER_SECOND;
          const whole = Math.min(T.full, Math.floor(pourOwed));
          if (whole > 0) { pourOwed -= whole; dispatch({ action: 'pour', liquid: pouring, amount: whole }); }
        }
      }
      // A lull runs fast.
      tickOwed += dt * (lull(live) ? T.lullRate : 1);
      const steps = Math.min(T.tickMax, Math.floor(tickOwed / STEP_MS));
      if (steps > 0) { tickOwed -= steps * STEP_MS; dispatch({ action: 'tick', steps }); }
    }
    if (swing !== null) {
      if (now - swing > SWING_MAX || !serving()?.cup) stopSwing();
      else ui.swing.style.setProperty('--pos', String(Math.round((swingAt(now) * 0.5 + 0.5) * 1000) / 1000));
    }
    if (verdictUntil && now >= verdictUntil) { verdictUntil = 0; showVerdict(ui, null); }
    if (bannerUntil && now >= bannerUntil) { bannerUntil = 0; hideBanner(ui); }
    if (closingAt && now >= closingAt && running()) { closingAt = 0; showStageCard(); }
  }

  /** Keeps the first-day finger over the button it points at, wherever the dock has put that button this frame. */
  function tellFinger() {
    const target = pointAt && running() ? pointAt : null, box = target?.getBoundingClientRect();
    const shown = !!box && box.width > 0 && box.height > 0;
    if (ui.finger.hidden === shown) ui.finger.hidden = !shown;
    if (!shown || !box) return;
    const frameBox = ui.frame.getBoundingClientRect();
    ui.finger.style.left = `${Math.round(box.left - frameBox.left + box.width / 2 + ui.frame.scrollLeft)}px`;
    ui.finger.style.top = `${Math.round(box.top - frameBox.top + ui.frame.scrollTop + 4)}px`;
  }

  function frame(stamp: number) {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    const dt = last ? Math.min(stamp - last, FRAME_MAX) : 0;
    last = stamp;
    const now = visibility.gameTime(stamp);
    update(paused ? 0 : dt, now);
    sync();
    tellBench();
    tellFinger();
    picture.draw(now, dt);
    tellBubbles(now);
  }

  const fitOrders = () => {
    viewWidth = ui.view.clientWidth;
    orderRight = (ui.crewPanel.offsetLeft || viewWidth) - 16;
    ui.frame.style.setProperty('--after-crew', `${ui.crewPanel.offsetTop + ui.crewPanel.offsetHeight + 10}px`);
    ui.frame.style.setProperty('--order-width', `${Math.max(0, orderRight - 8)}px`);
    bubble.stale = thanks.stale = true;
  };
  const measure = () => { fitOrders(); picture.resize(); };
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
  observer?.observe(ui.view);
  // A bubble whose words grow to a second line is measured again, so it still clears the HUD and the head.
  const sized = typeof ResizeObserver === 'function' ? new ResizeObserver(entries => {
    if (entries.some(entry => entry.target === ui.crewPanel)) fitOrders();
    bubble.stale = thanks.stale = true; bubble.x = thanks.x = NaN;
  }) : null;
  sized?.observe(ui.bubble); sized?.observe(ui.thanks); sized?.observe(ui.crewPanel);
  measure();

  /** Takes the picture the page opened and tells it all it has missed. */
  function attach(next: Picture) {
    if (disposed) { next.dispose(); return; }
    picture = next; picture.calm = motionOff(); measure();
    shown.shelf = -1; shown.hud = '';
    told.cup = undefined; told.line = ''; told.crew = '';
    picture.start(dayOf(shift.day).weather, shift.book.tools, shift.book.owned); toldLight = -1;
    picture.turn(view);
    tellLine(); tellBench(); tellCrew();
  }
  const onAssetStatus = (status: AssetStatus) => {
    if (disposed || picture === blank) return;
    if (status === 'error') { noticeKind = 'asset-error'; noticeCanRetry = true; }
    else if (status === 'loading') { noticeKind = 'loading'; noticeCanRetry = false; }
    else { noticeKind = 'none'; noticeCanRetry = false; }
    syncNotice();
  };
  const webgl = attachWebGLContext(ui.view, {
    open: () => (options.picture ? options.picture(ui.view) : openScene(ui.view, onAssetStatus)),
    onChange: next => {
      if (next) {
        noticeKind = 'none'; noticeCanRetry = false; syncNotice();
        attach(next);
      } else {
        picture = blank;
        if (!disposed && !webgl.isLost() && (noticeKind === 'none' || noticeKind === 'loading')) {
          noticeKind = 'unavailable';
          noticeCanRetry = Boolean(options.picture) || typeof WebGL2RenderingContext !== 'undefined';
          syncNotice();
        }
      }
    },
    onLost: () => {
      noticeKind = 'lost';
      noticeCanRetry = false;
      syncNotice();
    },
    onRestored: () => {
      noticeKind = 'loading';
      noticeCanRetry = false;
      syncNotice();
    },
    onError: () => {
      picture = blank;
      noticeKind = 'unavailable';
      noticeCanRetry = true;
      syncNotice();
    },
  });
  ui.noticeRetry.addEventListener('click', () => {
    if (picture === blank) {
      noticeKind = 'loading'; noticeCanRetry = false; syncNotice();
      webgl.open();
    } else {
      picture.retryAssets?.();
    }
  });

  const stopMotion = watchMotion(off => { picture.calm = off; });
  setLabels(ui, locale); setSound(ui, heard); setAssist(ui, assisted); syncNotice();
  enter();
  showStageCard();
  sync();
  tellLine();
  if (!visibility.isHidden()) raf = requestAnimationFrame(frame);

  return {
    pause(on) { paused = on; if (on) { stopPour(); stopSwing(); } else last = 0; },
    dispose() {
      disposed = true; cancelAnimationFrame(raf); raf = 0;
      visibility.dispose(); webgl.dispose();
      observer?.disconnect(); sized?.disconnect(); stopMotion();
      sound.dispose(); picture = blank;
      root.replaceChildren();
    },
  };
}
