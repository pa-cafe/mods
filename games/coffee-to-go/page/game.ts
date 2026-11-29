// COFFEE TO GO in the browser. It owns one shift of the rules, turns real time into `tick` moves and the player's hands
// into the other moves, and shows the result on the street and the bench. Nothing here decides who is right: `judge`
// does. What this file keeps is the pace: when the clock runs, when a card waits for a tap, how long a verdict stays.
import { days } from '../days.ts';
import { regularOf, regulars, type RegularId } from '../regulars/index.ts';
import { servedOn, spilled, startTogo, stepTogo, stories, togoTuning as T, type Cup, type Move, type Shift } from '../rules.ts';
import { drawCup, CUP_BOX } from './cup.ts';
import { togoHost } from './host.ts';
import { t } from './i18n.ts';
import { buildUi, cupNote, dayOf, hideScrim, markText, setHud, setLabels, showCard, showNotebook, showVerdict, syncBench, weatherGlyph, type Card, type Ui } from './ui.ts';
import { loadSprites, clipMs } from './sprites.ts';
import { Street, type Front } from './street.ts';
import { installStyle } from './style.ts';

const BEST = 'coffee-to-go-best';
const STEP_MS = 1000 / T.hz;
/** How much coffee a held pour adds a second, in hundredths of a cup. */
const POUR_PER_SECOND = 40;
/** The clock runs this many times faster while nobody is in the line and no cup is on the bench. */
const LULL_RATE = 3;
/** How long a verdict stays up, and how long the closing card waits so that the last verdict can be read. */
const VERDICT_MS = 2600;
/** The longest a frame may count for, so a tab that comes back does not get the whole time it was away as one lump. */
const FRAME_MAX = 250;

export type TogoResult = { total: number; record: boolean };
export type TogoOptions = {
  /** The three days are over. `record` is true when the total beats the best this browser has kept. */
  ended?(result: TogoResult): void;
};
export type TogoGame = {
  /** Holds the clock still while the page asks something, and lets it go on after. */
  pause(on: boolean): void;
  /** Takes the game off the page and lets go of everything it listens to. */
  dispose(): void;
};

function readBest() { try { return Number(localStorage.getItem(BEST)) || 0; } catch { return 0; } }
function writeBest(total: number) { try { localStorage.setItem(BEST, String(total)); } catch { /* kept nowhere; the game goes on */ } }

const guestKey = (day: number, regular: string, visit: number) => `${day}-${regular}-${visit}`;

export function playTogo(root: HTMLElement, options: TogoOptions = {}): TogoGame {
  installStyle();
  const ui: Ui = buildUi(root), street = new Street(ui.street), context = ui.cup.getContext('2d');
  let shift: Shift = startTogo();
  let best = readBest(), record = false;
  let paused = false, notebook = false, pouring = false, pourOwed = 0, tickOwed = 0;
  let last = 0, raf = 0, disposed = false;
  let verdictUntil = 0, closingAt = 0, overlay: (() => void) | null = null;
  let quietSince = 0, greeted = '', announced = '';
  let locale = togoHost().locale();
  const shown = { stage: '', day: 0, till: -1, cup: undefined as Cup | null | undefined, here: false, active: false, note: '', more: -1, quiet: false, hint: false };

  const reduce = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const calm = () => { street.calm = reduce?.matches ?? false; };
  calm();
  reduce?.addEventListener?.('change', calm);
  void loadSprites();

  const serving = () => shift.stage === 'serving' ? shift : null;
  const covered = () => ui.scrim.hidden === false;
  const running = () => !paused && !notebook && !covered();

  // The overlay is a card or the notebook. Each is drawn by a closure so that a change of language can draw it again.
  function show(draw: () => void) { overlay = draw; draw(); }
  function dismiss() { overlay = null; hideScrim(ui); }

  function card(): Card | null {
    switch (shift.stage) {
      case 'opening': {
        const day = dayOf(shift.day);
        return {
          title: t('Day {day}', { day: shift.day }), sub: day.name[locale], glyph: weatherGlyph[day.weather],
          notes: [`${t('Forecast')}: ${day.forecast[locale]}`, ...(shift.day === 1 ? [t('Pour up to the line for your ice. Let go to stop.')] : [])],
          action: t('Open the window'),
        };
      }
      case 'closing': {
        const today = servedOn(shift.book, shift.day), next = days[shift.day] as (typeof days)[number] | undefined;
        return {
          title: t('Closing time'), sub: t('Day {day}', { day: shift.day }), glyph: '🌙',
          rows: [
            [t('Cups served'), String(today.length)],
            [t('Tips'), String(today.reduce((sum, served) => sum + served.verdict.tip, 0))],
            [t('Hearts'), `♥ ${today.reduce((sum, served) => sum + served.verdict.hearts, 0)}`],
            [t('Till'), t('{coins} coins', { coins: shift.book.till })],
          ],
          notes: next ? [`${t('Tomorrow’s forecast')}: ${next.forecast[locale]}`] : [],
          action: next ? t('Next day') : t('See the total'),
        };
      }
      case 'done':
        return {
          title: t('Three days done'), glyph: '☕', ...(record ? { flash: t('New best!') } : {}),
          rows: [
            ...regulars.map(regular => [regular.name[locale], `♥ ${shift.book.hearts[regular.id]}`] as [string, string]),
            [t('Total'), t('{coins} coins', { coins: shift.book.till })],
          ],
          notes: [t('Best total {coins}', { coins: best })],
          action: t('Play again'),
        };
      default: return null;
    }
  }

  function showStageCard() {
    const view = card();
    if (view) show(() => showCard(ui, card() ?? view, advance));
  }

  function advance() {
    if (shift.stage === 'opening') {
      dispatch({ action: 'open' });
      dismiss();
      ui.drinks.values().next().value?.focus({ preventScroll: true });
    } else if (shift.stage === 'closing') {
      const finishing = shift.day >= days.length;
      dispatch({ action: 'next' });
      if (finishing) finish();
      showStageCard();
    } else if (shift.stage === 'done') {
      shift = startTogo(); record = false;
      enter();
      showStageCard();
    }
  }

  function finish() {
    const total = shift.book.till;
    record = total > best;
    if (record) { best = total; writeBest(total); }
    options.ended?.({ total, record });
  }

  /** Called whenever a new day's opening card goes up: nobody is in the street, and the weather is the day's. */
  function enter() {
    street.clear();
    street.setWeather(dayOf(shift.stage === 'done' ? days.length : shift.day).weather);
    showVerdict(ui, null); verdictUntil = 0; closingAt = 0; pouring = false; tickOwed = 0; quietSince = 0; greeted = ''; announced = '';
    ui.pour.classList.remove('on');
  }

  function dispatch(move: Move) {
    const before = shift, after = stepTogo(before, move);
    if (after === before) return;
    shift = after;
    if (before.stage === 'serving' && move.action === 'hand') handedOver(before, after);
    if (before.stage === 'closing' && move.action === 'next' && after.stage === 'opening') enter();
    sync();
  }

  function handedOver(before: Extract<Shift, { stage: 'serving' }>, after: Shift) {
    const guest = before.line[0], cup = before.cup, served = after.book.log[after.book.log.length - 1];
    if (!guest || !cup || !served) return;
    const { verdict } = served, now = performance.now();
    pouring = false; ui.pour.classList.remove('on');
    street.served({ key: guestKey(before.day, guest.regular, guest.visit), stars: verdict.stars }, cup, now);
    const marks = verdict.misses.map(mark => markText(mark, cup));
    const note = verdict.stars === 3 && regularOf(guest.regular).visits[guest.visit].story !== undefined;
    showVerdict(ui, { stars: verdict.stars, tip: verdict.tip, hearts: verdict.hearts, marks, story: note });
    ui.status.textContent = [t('{stars} out of 3 stars', { stars: verdict.stars }), ...(marks.length ? marks : [t('Perfect cup!')])].join(' ');
    verdictUntil = now + VERDICT_MS;
    if (after.stage === 'closing') closingAt = now + VERDICT_MS;
  }

  // The bench.
  const press = (node: HTMLElement, move: () => Move | null) => node.addEventListener('click', () => { const next = move(); if (next) dispatch(next); });
  for (const [drink, node] of ui.drinks) press(node, () => ({ action: 'pick', drink }));
  for (const [temp, node] of ui.temps) press(node, () => ({ action: 'temp', temp }));
  ui.sweets.forEach((node, level) => press(node, () => ({ action: 'sweet', level: level as 0 | 1 | 2 })));
  ui.ices.forEach((node, level) => press(node, () => ({ action: 'ice', level: level as 0 | 1 | 2 })));
  press(ui.lid, () => ({ action: 'lid' }));
  press(ui.sleeve, () => ({ action: 'sleeve' }));
  for (const [sticker, node] of ui.stickers) press(node, () => ({ action: 'sticker', sticker: serving()?.cup?.sticker === sticker ? null : sticker }));
  press(ui.toss, () => ({ action: 'toss' }));
  press(ui.hand, () => ({ action: 'hand' }));

  // The pour is the one thing held down: by pointer, or by Space or Enter on the button.
  function startPour() {
    const cup = serving()?.cup;
    if (!cup || cup.lid || spilled(cup) || !running()) return;
    pouring = true; pourOwed = 0; ui.pour.classList.add('on');
  }
  function stopPour() { pouring = false; ui.pour.classList.remove('on'); }
  ui.pour.addEventListener('pointerdown', event => { if (event.button > 0) return; try { ui.pour.setPointerCapture(event.pointerId); } catch { /* no capture: the up still ends it */ } startPour(); });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur'] as const) ui.pour.addEventListener(type, stopPour);
  ui.pour.addEventListener('contextmenu', event => event.preventDefault());
  ui.pour.addEventListener('keydown', event => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); if (!event.repeat) startPour(); } });
  ui.pour.addEventListener('keyup', event => { if (event.key === ' ' || event.key === 'Enter') stopPour(); });

  // The notebook stops the clock and puts the game under a sheet; Escape and its own button put it away.
  function closeNotebook() { notebook = false; dismiss(); ui.notebook.focus({ preventScroll: true }); }
  function openNotebook() {
    if (covered() || shift.stage === 'closing' && closingAt) return;
    stopPour(); notebook = true;
    show(() => showNotebook(ui, shift.book, locale, closeNotebook, stories(shift.book).map(entry => ({ regular: entry.regular, story: entry.story[locale] }))));
  }
  ui.notebook.addEventListener('click', openNotebook);
  ui.frame.addEventListener('keydown', event => {
    if (event.key === 'Escape' && notebook) { event.preventDefault(); closeNotebook(); return; }
    if (event.key !== 'Tab' || !covered()) return;
    // Focus stays on the sheet: Tab goes round its buttons.
    const stops = [...ui.scrim.querySelectorAll<HTMLElement>('button:not(:disabled)')];
    if (!stops.length) return;
    const first = stops[0], end = stops[stops.length - 1], at = document.activeElement;
    if (event.shiftKey && (at === first || !ui.scrim.contains(at))) { event.preventDefault(); end.focus(); }
    else if (!event.shiftKey && (at === end || !ui.scrim.contains(at))) { event.preventDefault(); first.focus(); }
  });

  // What the street is told each frame, from the shift.
  function tellStreet(now: number) {
    const shiftNow = shift;
    if (shiftNow.stage !== 'serving') { street.line([], null, now); return; }
    const queued = shiftNow.line.map(guest => ({ key: guestKey(shiftNow.day, guest.regular, guest.visit), look: regularOf(guest.regular).look, thanks: regularOf(guest.regular).visits[guest.visit].thanks[locale] }));
    const guest = shiftNow.line[0];
    let front: Front | null = null;
    if (guest) {
      const regular = regularOf(guest.regular), visit = regular.visits[guest.visit];
      front = { key: guestKey(shiftNow.day, guest.regular, guest.visit), says: visit.says[locale], ratio: Math.max(0, Math.min(1, 1 - guest.waited / (regular.patience * T.hz))), here: guest.waited >= 0 };
    }
    street.line(queued, front, now);
    if (front && front.here && greeted !== front.key) { greeted = front.key; street.act('greet', now); }
    if (front && front.key !== announced && front.here) { announced = front.key; ui.status.textContent = saysOf(shiftNow.line[0])[locale]; }

    // The barista: brewing while the pour is held, back to standing when a clip has run out, a wipe of the counter in a lull.
    const current = street.barista();
    if (pouring) street.act('brew', now);
    else if (current === 'brew' || (current !== 'idle' && street.clipAge(now) >= clipMs(current))) street.act('idle', now);
    if (shiftNow.line.length) quietSince = 0;
    else if (!quietSince) quietSince = now;
    else if (now - quietSince > 2600 && street.barista() === 'idle') { street.act('wipe', now); quietSince = now; }
  }
  const saysOf = (guest: { regular: RegularId; visit: number }) => regularOf(guest.regular).visits[guest.visit].says;

  // The cup on the bench, in the cup's own canvas.
  function paintCup(now: number) {
    if (!context) return;
    const cup = serving()?.cup ?? null;
    context.setTransform(2, 0, 0, 2, 0, 0);
    context.clearRect(0, 0, CUP_BOX.width, CUP_BOX.height);
    if (cup) { drawCup(context, cup, 0, 0, 1, { guide: true, pouring, now, calm: reduce?.matches }); return; }
    // An empty bench shows where the cup will stand, and the lines it will carry.
    context.globalAlpha = 0.3;
    drawCup(context, { drink: 'americano', temp: 'iced', sweet: 0, ice: 1, fill: 0, lid: false, sleeve: false, sticker: null }, 0, 0, 1, { guide: true });
    context.globalAlpha = 1;
  }

  /** Brings the page's words and states in step with the shift. Each part is touched only when it changed. */
  function sync() {
    const language = togoHost().locale();
    if (language !== locale) {
      locale = language; setLabels(ui, locale); shown.till = -1; shown.note = ''; shown.cup = undefined; shown.more = -1; overlay?.();
    }
    const day = shift.stage === 'done' ? days.length : shift.day;
    if (shown.stage !== shift.stage || shown.day !== day || shown.till !== shift.book.till) {
      shown.stage = shift.stage; shown.day = day; shown.till = shift.book.till;
      ui.frame.dataset.stage = shift.stage;
      setHud(ui, { day, weather: dayOf(day).weather, coins: shift.book.till, opened: shift.stage !== 'opening' });
    }
    const now = serving(), cup = now?.cup ?? null, guest = now?.line[0], here = !!guest && guest.waited >= 0;
    const active = shift.stage === 'serving';
    if (shown.cup !== cup || shown.here !== here || shown.active !== active) {
      shown.cup = cup; shown.here = here; shown.active = active;
      syncBench(ui, cup, here, active);
    }
    const note = shift.stage === 'serving' ? cupNote(cup, locale) : '';
    if (note !== shown.note) { shown.note = note; ui.cupNote.textContent = note; }
    const hint = !!cup && cup.fill === 0;
    if (hint !== shown.hint) { shown.hint = hint; ui.hint.hidden = !hint; ui.hint.textContent = hint ? t('Pour up to the line for your ice. Let go to stop.') : ''; }
    const more = now ? Math.max(0, now.line.length - 3) : 0;
    if (more !== shown.more) { shown.more = more; ui.more.hidden = !more; ui.more.textContent = more ? t('{count} more waiting', { count: more }) : ''; }
    const quiet = !!now && now.line.length === 0;
    if (quiet !== shown.quiet) { shown.quiet = quiet; ui.quiet.hidden = !quiet; }
  }

  function update(dt: number, now: number) {
    const live = serving();
    if (live && running()) {
      if (pouring) {
        const cup = live.cup;
        if (!cup || cup.lid || spilled(cup)) stopPour();
        else {
          pourOwed += dt / 1000 * POUR_PER_SECOND;
          const whole = Math.min(T.full, Math.floor(pourOwed));
          if (whole > 0) { pourOwed -= whole; dispatch({ action: 'pour', amount: whole }); }
        }
      }
      const idle = live.line.length === 0 && !live.cup;
      tickOwed += dt * (idle ? LULL_RATE : 1);
      const steps = Math.min(T.tickMax, Math.floor(tickOwed / STEP_MS));
      if (steps > 0) { tickOwed -= steps * STEP_MS; dispatch({ action: 'tick', steps }); }
    }
    if (verdictUntil && now >= verdictUntil) { verdictUntil = 0; showVerdict(ui, null); }
    if (closingAt && now >= closingAt && running()) { closingAt = 0; showStageCard(); }
  }

  function frame(stamp: number) {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    const dt = last ? Math.min(stamp - last, FRAME_MAX) : 0;
    last = stamp;
    update(paused ? 0 : dt, stamp);
    sync();
    tellStreet(stamp);
    street.draw(stamp, dt);
    paintCup(stamp);
  }

  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => street.resize()) : null;
  observer?.observe(ui.street);
  street.resize();
  setLabels(ui, locale);
  enter();
  showStageCard();
  sync();
  raf = requestAnimationFrame(frame);

  return {
    pause(on) { paused = on; if (on) stopPour(); else last = 0; },
    dispose() {
      disposed = true; cancelAnimationFrame(raf); observer?.disconnect(); reduce?.removeEventListener?.('change', calm);
      root.replaceChildren();
    },
  };
}
