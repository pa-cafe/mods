// The game's own stylesheet. It is put into the document once, under an id, so the game looks the same wherever it is carried.
const STYLE_ID = 'coffee-to-go-style';

// The pictures on the bench buttons: small drawings in the game's own ink, so each thing is told by its shape as well as its name.
const INK_LINE = '#263F35';
const icon = (body: string) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='${INK_LINE}' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'>${body}</svg>`)}")`;
const drop = (x: number, y: number, fill: string) => `<path d='M${x} ${y}c1.3 1.8 1.8 2.6 1.8 3.5a1.8 1.8 0 0 1-3.6 0c0-.9.5-1.7 1.8-3.5z' fill='${fill}'/>`;
const bottle = (fill: string) => `<path d='M8 11.5h8v9a1.5 1.5 0 0 1-1.5 1.5h-5A1.5 1.5 0 0 1 8 20.5z' fill='${fill}'/><path d='M10 8.5h4v3h-4z' fill='${INK_LINE}'/><path d='M12 8.5V4.5H6.5v2.2'/>`;
const icons: Record<string, string> = {
  hot: `<path d='M6 8.5h12L16.5 21.5h-9z' fill='#fff'/><path d='M6.5 12.5h11l-.5 4.5H7z' fill='#C98A52'/><path d='M9.5 5.8c-1-1.4 1-2 0-3.5M14.5 5.8c-1-1.4 1-2 0-3.5'/>`,
  iced: `<path d='M6 6.5h12L16.5 21.5h-9z' fill='#DDF3FF'/><rect x='8.3' y='10' width='4' height='4' rx='.8' fill='#fff'/><rect x='11.8' y='15' width='4' height='4' rx='.8' fill='#fff'/><path d='M14 6.5l2.3-4.5' stroke='#FF5C8A'/>`,
  dripper: `<path d='M4 4.5h16l-5.5 9h-5z' fill='#fff'/><path d='M6.5 14.5h11'/>${drop(12, 16.5, '#8A5A3C')}`,
  shot: `<path d='M3 4.5h12v3a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3z' fill='#8E979E'/><path d='M15 6h6'/><path d='M7 12.5v3M11 12.5v3' stroke='#3B2418'/><path d='M4.5 17.5h9l-.8 4H5.3z' fill='#fff'/>`,
  sugar: bottle('#F2D08A'), caramel: bottle('#C97B2A'), chocolate: bottle('#6B3A22'),
  water: `<path d='M7 10h9l1.5 10.5h-12z' fill='#9FD3EE'/><path d='M9.5 10V7.5h4V10'/><path d='M6.5 13L3 9.5'/><path d='M16.6 12c4.2 0 4.2 6 .7 6'/>`,
  milk: `<path d='M7 9l2.5-4h5L17 9v12.5H7z' fill='#fff'/><path d='M7 9h10M9.5 5V2.8h5V5'/><path d='M7 13.5h10v4.5H7z' fill='#8FC7F0'/>`,
  brew: `<path d='M3.5 6h10a3.5 3.5 0 0 1 3.5 3.5v3h-4.5V10.5h-9z' fill='#C9CED3'/><path d='M8.5 6V2.5M6 2.5h5'/>${drop(14.8, 14.5, '#2A1A12')}`,
  art: `<circle cx='12' cy='12' r='9.2' fill='#D9A77A'/><path d='M12 17.3c-4-2.8-5.5-4.6-5.5-6.6A2.700 2.700 0 0 1 12 9.2a2.700 2.700 0 0 1 5.5 1.5c0 2-1.5 3.8-5.5 6.6z' fill='#fff' stroke='none'/>`,
  lid: `<path d='M5.5 14.5c0-5 2.8-8 6.5-8s6.5 3 6.5 8z' fill='#fff'/><path d='M3 14.5h18v3.5H3z' fill='#fff'/><path d='M10.5 9.5h3'/>`,
  toss: `<path d='M6 8.5h12l-1 13H7z' fill='#E7E2D6'/><path d='M4 8.5h16M9.5 8.5V5h5v3.5M10 12v6M14 12v6'/>`,
  // What the shop sells.
  brewer: `<rect x='3' y='2.5' width='18' height='7' rx='2' fill='#6BFFD8'/><path d='M5 10v10h14V10M3 21h18M9 9.5v2h6v-2'/><circle cx='7' cy='6' r='1.2' fill='#FFC83D'/><path d='M13 6h5M12 12v2'/><path d='M8.5 14.5h7l-.8 5H9.3z' fill='#fff'/>`,
  cashier: `<rect x='8' y='2' width='12' height='7' rx='1.5' fill='#6BFFD8'/><path d='M12 9v2M11 5.5h5.5'/><path d='M5 11h13l3 6v4H3v-4z' fill='#FFC83D'/><path d='M4 17h16M10 19h4M8 14h1M12 14h1M16 14h1'/>`,
  twin: `<path d='M2 9h9l-1 12H3z' fill='#6BFFD8'/><path d='M13 9h9l-1 12h-7z' fill='#FF8FA3'/><path d='M2 12h9M13 12h9M6 6c-1.5-1 1.5-2 0-3.5M17 6c-1.5-1 1.5-2 0-3.5'/>`,
  awning: `<path d='M2.5 6.5h19l-1.5 5h-16z' fill='#FF8FA3'/><path d='M7.5 6.5l-1 5M12 6.5v5M16.5 6.5l1 5'/><path d='M5 11.5v9M19 11.5v9'/>`,
  guide: `<path d='M6 4.5h12L16.5 21.5h-9z' fill='#DDF3FF'/><path d='M7 9h3M7.4 12.5h3M7.8 16h3'/><path d='M6.8 10.5h10.4l-.6 4.5H7.4z' fill='#FF5C8A' stroke='none' opacity='.45'/>`,
  neon: `<rect x='2.5' y='6' width='19' height='12' rx='3' fill='#3B2418'/><path d='M7 15V9l4 6V9M14 9h3.5M14 12h3M14 15h3.5M14 9v6' stroke='#6BFFD8'/>`,
  lights: `<path d='M2.5 6c6 5 13 5 19 0'/><circle cx='6' cy='10' r='1.9' fill='#FFC83D'/><circle cx='12' cy='11.6' r='1.9' fill='#FF8FA3'/><circle cx='18' cy='10' r='1.9' fill='#6BFFD8'/>`,
};
const iconRules = Object.entries(icons).map(([name, body]) => `.ctg-icon-${name} { background-image:${icon(body)}; }`).join('\n');

const css = `
.ctg { --ink:#263F35; --cream:#FFF8E7; --pink:#FF5C8A; --mint:#6BFFD8; --gold:#FFC83D; --bean:#8A5A3C; --espresso:#3B2418; --red:#E0572F;
  position:relative; box-sizing:border-box; display:grid; grid-template-columns:minmax(0,1fr); grid-template-rows:minmax(150px,1fr) auto; gap:8px; width:100%; height:100%; min-height:0; overflow:auto;
  padding:8px 10px calc(8px + env(safe-area-inset-bottom)); color:var(--ink); background:#2E2520; font:600 14px/1.25 var(--house-font, system-ui, sans-serif); }
.ctg *, .ctg *::before, .ctg *::after { box-sizing:border-box; }
.ctg button { word-break:auto-phrase; text-wrap:balance; font:inherit; color:inherit; cursor:pointer; touch-action:manipulation; -webkit-tap-highlight-color:transparent; user-select:none; -webkit-user-select:none; }
.ctg button:focus-visible { outline:3px solid var(--pink); outline-offset:2px; }

/* Over the top of the window, so the picture keeps the whole height. Only its button takes a touch. */
.ctg-hud { position:absolute; left:5px; right:5px; top:5px; z-index:3; display:flex; align-items:center; justify-content:space-between; gap:8px; pointer-events:none; }
.ctg-hud .ctg-top { pointer-events:auto; }
.ctg-hud .ctg-chip { min-height:26px; padding:0 7px; border-width:2px; font-size:12px; background-color:rgba(255,248,231,.82); }
.ctg-hud .ctg-goal:not(.made) { background:linear-gradient(90deg, rgba(255,224,138,.9) calc(var(--ratio,0) * 100%), rgba(255,248,231,.82) 0); }
.ctg-hud .ctg-clock:not(.low):not(.over) { background:linear-gradient(90deg, rgba(205,239,224,.9) calc(var(--ratio,0) * 100%), rgba(255,248,231,.82) 0); }
.ctg-hud .ctg-top { padding:0; border-width:2px; font-size:16px; box-shadow:0 2px 0 var(--ink); }
.ctg-hud-left { display:flex; align-items:center; gap:5px; min-width:0; overflow-x:auto; scrollbar-width:none; }
.ctg-hud-right { display:flex; align-items:center; gap:6px; flex:none; }
.ctg-chip { flex:none; display:inline-flex; align-items:center; gap:4px; min-height:32px; padding:0 9px; border:2.5px solid var(--ink); border-radius:999px; background:var(--cream); font-weight:800; white-space:nowrap; }
.ctg-chip b { font-weight:900; }
.ctg-chip[hidden] { display:none; }
/* The day's takings against its goal: the chip fills from the left as the till does. */
.ctg-goal { background:linear-gradient(90deg, #FFE08A calc(var(--ratio,0) * 100%), var(--cream) 0); font-variant-numeric:tabular-nums; transition:background .3s; }
.ctg-goal.made { background:var(--mint); animation:ctg-bump .5s ease-out; }
.ctg-streak { background:#FFD9C2; animation:ctg-bump .4s ease-out; font-variant-numeric:tabular-nums; }
/* A fever: the chip burns, and the whole game glows at its edges. */
.ctg-fever { background:linear-gradient(90deg, #FF8FB0, #FFC83D); color:var(--ink); font-variant-numeric:tabular-nums; animation:ctg-tick .4s ease-in-out infinite alternate; }
.ctg[data-fever] .ctg-window { box-shadow:0 0 0 3px #FFC83D, 0 0 22px 6px rgba(255,92,138,.75); animation:ctg-glow 1s ease-in-out infinite alternate; }
.ctg-notice { position:absolute; left:8px; top:52px; max-width:var(--order-width, calc(100% - 128px)); z-index:6; display:flex; align-items:center; justify-content:center; gap:8px; padding:4px 10px; border:2.5px solid var(--ink); border-radius:12px; background:rgba(255,248,231,.94); box-shadow:0 2px 0 var(--ink); font-size:12px; font-weight:800; line-height:1.2; text-align:center; }
.ctg-notice[hidden], .ctg-notice-retry[hidden] { display:none; }
.ctg-notice-retry { flex:none; min-height:40px; padding:0 10px; border:2px solid var(--ink); border-radius:12px; background:var(--gold); font-size:14px; font-weight:900; box-shadow:0 2px 0 var(--ink); }
.ctg-notice-retry:active { transform:translateY(1px); box-shadow:0 1px 0 var(--ink); }
@keyframes ctg-glow { from { box-shadow:0 0 0 3px #FFC83D, 0 0 14px 3px rgba(255,92,138,.55); } to { box-shadow:0 0 0 3px #FF5C8A, 0 0 26px 8px rgba(255,200,61,.8); } }
/* Coins that fly from the window to the takings. */
.ctg-fx { position:absolute; inset:0; z-index:6; pointer-events:none; overflow:hidden; }
.ctg-fly { position:absolute; font-style:normal; font-size:22px; line-height:1; transform:translate(-50%,-50%); animation:ctg-fly .75s cubic-bezier(.5,-0.4,.7,1) both; }
@keyframes ctg-fly { 0% { transform:translate(-50%,-50%) scale(.4); opacity:0; } 15% { transform:translate(-50%,-90%) scale(1.15); opacity:1; } 100% { transform:translate(calc(-50% + var(--dx)), calc(-50% + var(--dy))) scale(.55); opacity:.9; } }
html[data-motion=off] .ctg-fly { display:none; }
/* The banner of the rush hour, across the window for a moment. */
.ctg-banner { position:absolute; left:50%; top:38%; z-index:4; width:max-content; max-width:88%; padding:6px 12px; border:3px solid var(--ink); border-radius:14px; background:var(--gold); font-size:clamp(15px,3vw,22px); font-weight:900; text-align:center; pointer-events:none; transform:translate(-50%,-50%) rotate(-3deg); animation:ctg-banner 1.8s ease-out both; }
.ctg-banner[hidden] { display:none; }
@keyframes ctg-banner { 0% { transform:translate(-50%,-50%) rotate(-3deg) scale(.3); opacity:0; } 15% { transform:translate(-50%,-50%) rotate(-3deg) scale(1.12); opacity:1; } 25%, 80% { transform:translate(-50%,-50%) rotate(-3deg) scale(1); opacity:1; } 100% { transform:translate(-50%,-50%) rotate(-3deg) scale(1); opacity:0; } }
.ctg-clock { font-variant-numeric:tabular-nums; background:linear-gradient(90deg, #CDEFE0 calc(var(--ratio,0) * 100%), var(--cream) 0); }
.ctg-clock.low { background:linear-gradient(90deg, #FFC9B8 calc(var(--ratio,0) * 100%), var(--cream) 0); color:#B23A14; animation:ctg-tick .5s ease-in-out infinite alternate; }
@keyframes ctg-tick { from { transform:scale(1); } to { transform:scale(1.06); } }
.ctg-clock.over { background:var(--gold); }
@keyframes ctg-bump { 0% { transform:scale(1); } 40% { transform:scale(1.14); } 100% { transform:scale(1); } }
.ctg-top { min-width:40px; min-height:40px; padding:0 12px; border:2.5px solid var(--ink); border-radius:999px; background:var(--gold); font-weight:800; box-shadow:0 3px 0 var(--ink); }
.ctg-top:active { transform:translateY(2px); box-shadow:0 1px 0 var(--ink); }
.ctg-sound { padding:0; background:var(--cream); }

.ctg-window { position:relative; min-height:0; border:3px solid var(--ink); border-radius:18px; overflow:hidden; background:#87A9D9; }
.ctg-view { position:absolute; inset:0; display:block; width:100%; height:100%; }
.ctg[data-flat] .ctg-window {
  background:
    repeating-linear-gradient(90deg,#F68593 0 34px,#FFF2D5 34px 68px) top / 100% 45px no-repeat,
    linear-gradient(to bottom, var(--ink) 48px, transparent 48px 75%, var(--ink) 75% calc(75% + 3px), #EDB17D calc(75% + 3px) calc(75% + 18px), #AF674C calc(75% + 18px) calc(75% + 21px), #D08556 calc(75% + 21px)),
    radial-gradient(ellipse 100% 46% at 85% 85%, #A9CFA5 65%, transparent 65.5%),
    radial-gradient(ellipse 110% 45% at 10% 90%, #7BB49D 75%, transparent 75.5%),
    linear-gradient(#9ADBED, #FFF4CE 70%);
}
.ctg[data-flat] .ctg-view { visibility:hidden; }
.ctg-portrait { position:absolute; left:25%; bottom:24%; width:50%; height:min(44%, 315px); object-fit:contain; object-position:center bottom; filter:drop-shadow(0 4px 0 rgba(38,63,53,.2)); pointer-events:none; }
.ctg:not([data-flat]) .ctg-portrait { display:none; }
/* The guest's words, over their head; or docked at the top while the cup is on the bench and the head is out of view. */
.ctg-bubble { position:absolute; left:0; top:0; z-index:2; max-width:min(260px, var(--order-width, calc(100% - 16px))); padding:7px 13px 8px; border:3px solid var(--ink); border-radius:16px; background:#fff; box-shadow:0 3px 0 rgba(38,63,53,.35); font-size:14px; font-weight:800; line-height:1.25; pointer-events:none;
  transform:translate(var(--x,0px), var(--y,0px)) translate(-50%,-100%); animation:ctg-pop .25s ease-out; }
.ctg-bubble::after { content:''; position:absolute; left:var(--tail,50%); bottom:-9px; width:12px; height:12px; background:#fff; border-right:3px solid var(--ink); border-bottom:3px solid var(--ink); transform:translateX(-50%) rotate(45deg); }
.ctg-bubble.docked::after { display:none; }
.ctg-bubble[hidden] { display:none; }
.ctg-thanks { background:var(--gold); font-size:13px; }
.ctg-thanks::after { background:var(--gold); }
.ctg-ring { position:absolute; right:-10px; top:-10px; width:22px; height:22px; border:2.5px solid var(--ink); border-radius:50%; background:conic-gradient(var(--tone,#2FA36B) calc(var(--ratio,1) * 360deg), var(--cream) 0); }
.ctg-bubble.late .ctg-ring { animation:ctg-late .6s ease-in-out infinite alternate; }
@keyframes ctg-late { from { transform:scale(1); } to { transform:scale(1.25); } }
.ctg-quiet { position:absolute; left:10px; top:52px; padding:4px 10px; border:2px solid var(--ink); border-radius:999px; background:var(--cream); font-size:12px; font-weight:800; }
.ctg-more { padding:4px 8px; text-align:center; border:2px solid var(--ink); border-radius:999px; background:var(--cream); font-size:12px; font-weight:800; }
.ctg-verdict { position:absolute; left:8px; right:8px; bottom:8px; z-index:3; display:flex; flex-wrap:wrap; align-items:center; gap:3px 10px; padding:6px 10px; border:3px solid var(--ink); border-radius:14px; background:var(--cream); box-shadow:0 3px 0 var(--ink); pointer-events:none; animation:ctg-pop .25s ease-out; }
.ctg-verdict > * { flex:none; }
.ctg-verdict-line { padding:1px 8px; border-radius:999px; background:rgba(138,90,60,.14); }
.ctg-verdict:not([hidden]) ~ .ctg-foot { display:none; }
.ctg-verdict[data-stars="3"] { background:#FFF3C9; }
.ctg-verdict[hidden], .ctg-quiet[hidden], .ctg-more[hidden] { display:none; }
/* The residents behind the counter, under the takings: what each keeps, how much is left, and a nap to wake. */
.ctg-crew { position:absolute; right:8px; top:52px; max-width:40%; z-index:3; display:flex; flex-direction:column; align-items:flex-end; gap:4px; pointer-events:none; }
.ctg-crew-chip { pointer-events:auto; max-width:100%; display:inline-flex; align-items:center; gap:4px; min-height:40px; padding:0 7px; border:2px solid var(--ink); border-radius:999px; background:rgba(255,248,231,.88); font-size:12px; font-weight:800; }
.ctg-work { max-width:100%; padding:4px 8px; border:2px solid var(--ink); border-radius:10px; background:linear-gradient(90deg,#B6F6DF var(--progress),var(--cream) 0); font-size:12px; font-weight:800; overflow-wrap:anywhere; }
.ctg-crew-chip:disabled { cursor:default; opacity:1; }
.ctg-crew-chip i { font-style:normal; }
.ctg-crew-bar { flex:none; width:34px; height:8px; border:1.5px solid var(--ink); border-radius:99px; background:linear-gradient(90deg, #2FA36B calc(var(--ratio,1) * 100%), #fff 0); }
.ctg-crew-chip[data-empty] .ctg-crew-bar { background:#fff; }
.ctg-crew-chip[data-empty] { background:#FFE1D6; }
.ctg-crew-chip[data-doing="napping"] { background:var(--gold); box-shadow:0 2px 0 var(--ink); animation:ctg-nap 1.2s ease-in-out infinite; }
.ctg-crew-chip[data-cue] { outline:3px solid var(--red); outline-offset:1px; }
.ctg-crew-chip[data-doing="napping"]:active { box-shadow:none; }
@keyframes ctg-nap { 50% { box-shadow:0 2px 0 var(--ink), 0 0 0 3px #fff; } }
/* Turning round: an arrow on either side of the window. */
.ctg-turn { position:absolute; top:clamp(106px, 46%, calc(100% - var(--dock, 0px) - 56px)); z-index:3; min-width:44px; min-height:40px; padding:0 8px; border:2.5px solid var(--ink); border-radius:999px; background:rgba(255,248,231,.9); font-size:14px; font-weight:900; box-shadow:0 2px 0 var(--ink); }
.ctg-turn:active { transform:translateY(2px); box-shadow:none; }
.ctg-turn-left { left:8px; } .ctg-turn-right { right:46px; }
.ctg-window:has(.ctg-notice:not([hidden])) .ctg-quiet { display:none; }
.ctg-turn[hidden] { display:none; }
.ctg[data-view="left"] .ctg-turn-right, .ctg[data-view="right"] .ctg-turn-left { background:var(--gold); }
/* The squeaky hammer, near the guest at the window. It shakes when the guest there is a pest. */
.ctg-bonk { pointer-events:auto; display:inline-flex; align-items:center; gap:4px; min-height:40px; padding:0 12px 0 8px; border:2.5px solid var(--ink); border-radius:999px; background:#FFD1DC; font-weight:900; box-shadow:0 3px 0 var(--ink); }
.ctg-bonk i { font-style:normal; font-size:20px; display:inline-block; transform-origin:70% 80%; }
.ctg-bonk:active { transform:translateY(2px); box-shadow:0 1px 0 var(--ink); }
.ctg-bonk:active i { transform:rotate(-40deg); }
.ctg-bonk[hidden] { display:none; }
.ctg-bonk[data-pest] { background:#FF8FB0; animation:ctg-shake .9s ease-in-out infinite; }
@keyframes ctg-shake { 0%,60%,100% { transform:rotate(0); } 70% { transform:rotate(-6deg); } 80% { transform:rotate(6deg); } 90% { transform:rotate(-3deg); } }
.ctg-bubble.ctg-pest { border-color:var(--red); }
/* The hint's line stays reserved so the street above it does not jump when the hint comes and goes. */
.ctg-hint[hidden] { display:none; }
.ctg-stars { font-size:20px; line-height:1; letter-spacing:2px; color:var(--gold); text-shadow:-1px 0 var(--ink), 1px 0 var(--ink), 0 -1px var(--ink), 0 1px var(--ink); }
.ctg-stars i { font-style:normal; color:rgba(38,63,53,.25); text-shadow:none; }
.ctg-stars b { display:inline-block; font-weight:inherit; animation:ctg-star .4s cubic-bezier(.3,1.6,.5,1) both; }
@keyframes ctg-star { 0% { transform:scale(0) rotate(-40deg); } 100% { transform:scale(1) rotate(0); } }
.ctg-verdict[data-stars="3"] .ctg-stars b { animation-name:ctg-star, ctg-shine; animation-duration:.4s, 1.2s; animation-delay:inherit; }
@keyframes ctg-shine { 0%, 100% { filter:none; } 50% { filter:drop-shadow(0 0 6px #FFC83D); } }
.ctg-verdict-line { font-size:12px; font-weight:800; }
.ctg-verdict-pay { font-weight:900; }
.ctg-verdict-note { font-size:12px; font-weight:800; color:var(--bean); }
.ctg-says { white-space:pre-line; }
@keyframes ctg-pop { from { opacity:0; transform:translateY(-6px) scale(.96); } to { opacity:1; transform:none; } }

.ctg-make, .ctg-till { display:grid; gap:5px; }
.ctg[data-paying] .ctg-make, .ctg:not([data-paying]) .ctg-till { display:none; }
.ctg-row { display:grid; grid-auto-flow:column; grid-auto-columns:minmax(0,1fr); gap:7px; }
.ctg-btn { position:relative; display:inline-flex; flex-direction:row; align-items:center; justify-content:center; gap:5px; min-height:42px; padding:3px 6px; border:2.5px solid var(--ink); border-radius:12px; background:#fff; font-size:13px; font-weight:800; line-height:1.1; text-align:center; box-shadow:0 3px 0 var(--ink); }
.ctg-btn > span { min-width:0; max-width:100%; overflow-wrap:anywhere; }
.ctg-icon { flex:none; width:22px; height:22px; background:center / contain no-repeat; }
${iconRules}
.ctg-btn[hidden], .ctg-coin[hidden], .ctg-take[hidden] { display:none; }
.ctg-btn:active:not(:disabled), .ctg-pour.on, .ctg-coin:active:not(:disabled) { box-shadow:0 1px 0 var(--ink); }
.ctg-btn:is(.ctg-auto, .ctg-delegate) { background:var(--mint); }
.ctg-btn[aria-pressed="true"] { background:var(--mint); }
.ctg-btn:disabled { opacity:.4; cursor:default; box-shadow:0 3px 0 rgba(38,63,53,.5); }
.ctg-cup-hot { background:#FFE9D6; }
.ctg-cup-iced { background:#DDF3FF; }
.ctg-shot { background:#E8D5C4; }
.ctg-pump-sugar { background:#FFF1C4; }
.ctg-pump-caramel { background:#F6CF9A; }
.ctg-pump-chocolate { background:#D9B8A3; }
.ctg-pour { min-height:48px; font-size:14px; touch-action:none; }
.ctg-pour-water { background:#D6EEF9; }
.ctg-pour-milk { background:#FFFDF6; }
.ctg-pour-brew { background:#C9B5A6; }
.ctg-pour.on { outline:3px solid var(--pink); outline-offset:1px; }
/* How many times a button has been pressed for this cup. */
/* On the corner, so a count never widens a button that four share a row with. */
.ctg-count { position:absolute; top:-8px; right:-5px; z-index:1; display:grid; place-items:center; min-width:24px; height:22px; padding:0 5px; border:2px solid var(--cream); border-radius:999px; background:var(--ink); color:#fff; font-size:12px; font-weight:900; animation:ctg-bump .22s ease-out; }
.ctg-count[hidden] { display:none; }
.ctg-hand { min-height:48px; border:3px solid var(--ink); border-radius:14px; background:#FF8FB0; color:var(--ink); font-size:18px; font-weight:900; box-shadow:0 4px 0 var(--ink); }
.ctg-hand:active:not(:disabled) { box-shadow:0 1px 0 var(--ink); }
.ctg-hand:disabled { opacity:.45; cursor:default; }
/* Assist: the button to press next wears a ring that breathes; a cup to throw away, a red one. A ring of shadow, not an
   outline: a carrying page may take outlines off focused buttons, as the cafe does for a pointer. */
.ctg .ctg-btn[data-cue], .ctg .ctg-hand[data-cue] { --cue:255,200,61; z-index:1; animation:ctg-cue 1s ease-in-out infinite alternate; }
.ctg .ctg-btn[data-cue="bad"] { --cue:224,87,47; }
@keyframes ctg-cue { from { box-shadow:0 3px 0 var(--ink), 0 0 0 3px rgb(var(--cue)), 0 0 4px 3px rgba(var(--cue),.4); } to { box-shadow:0 3px 0 var(--ink), 0 0 0 3px rgb(var(--cue)), 0 0 14px 6px rgba(var(--cue),.85); } }
/* What to do next, said large over the picture, where the eyes already are. */
.ctg-foot { position:absolute; left:8px; right:8px; bottom:8px; z-index:1; display:grid; justify-items:center; gap:6px; pointer-events:none; }
.ctg-hint { margin:0; max-width:100%; padding:6px 14px; border:3px solid var(--ink); border-radius:14px; background:var(--gold); box-shadow:0 3px 0 rgba(38,63,53,.35); font-size:16px; font-weight:900; line-height:1.25; text-align:center; color:var(--ink); animation:ctg-nudge 1.6s ease-in-out infinite; }
.ctg-hint[data-tone="bad"] { background:#FFC9B8; }
.ctg-hint[data-tone="go"] { background:var(--mint); }
@keyframes ctg-nudge { 0%, 100% { transform:translateY(0); } 50% { transform:translateY(-3px); } }

/* The order under the cup, as steps that tick off. */
.ctg-ticket { display:flex; flex-wrap:wrap; justify-content:center; gap:4px; pointer-events:none; }
.ctg-ticket:empty { display:none; }
.ctg-step { display:inline-flex; align-items:center; gap:5px; min-height:30px; padding:2px 11px; border:2.5px solid var(--ink); border-radius:999px; background:var(--cream); font-size:14px; font-weight:800; white-space:nowrap; }
.ctg-step.done { background:#BDF5D3; animation:ctg-bump .3s ease-out; }
.ctg-step.wrong { background:#FFC9B8; border-color:#B23A16; color:#7A2208; }
.ctg-step.bonus { border-style:dashed; background:#FFE3EC; }
.ctg-step.note { background:rgba(255,248,231,.92); }
.ctg-step b { font-weight:900; }
.ctg-pips { display:inline-flex; gap:3px; }
.ctg-pips i { width:12px; height:12px; border:2px solid var(--ink); border-radius:50%; background:#fff; }
.ctg-pips i.on { background:var(--espresso); }
.ctg-pips i.over { background:var(--red); border-color:#7A2208; }
.ctg-step[data-kind="pumps"] .ctg-pips i.on { background:#E0A030; }
.ctg-step[data-kind="pour"] .ctg-pips i.on { background:#3E9BD1; }

/* The meter beside the cup: a tube that fills as the cup does, with the bands the drink should stop in. */
.ctg-meter { position:absolute; right:12px; top:max(23%, var(--after-crew, 120px)); bottom:max(31%, calc(var(--dock, 0px) + 16px)); z-index:1; width:24px; overflow:hidden; border:3px solid var(--ink); border-radius:12px; background:rgba(255,248,236,.88); box-shadow:0 3px 0 rgba(38,63,53,.35); pointer-events:none; }
.ctg-meter[hidden], .ctg-meter-band[hidden] { display:none; }
.ctg-meter-fill { position:absolute; left:0; right:0; bottom:0; height:var(--fill,0%); background:var(--bean); transition:height .08s linear; }
.ctg-meter-band { position:absolute; left:0; right:0; bottom:var(--from,0%); height:calc(var(--to,0%) - var(--from,0%)); box-sizing:border-box; border-block:2.5px solid #FF5C8A; background:rgba(255,92,138,.4); }
.ctg-meter-band[data-state="ahead"] { border-color:rgba(255,92,138,.5); background:rgba(255,92,138,.14); }
.ctg-meter-band[data-state="past"] { border-color:rgba(38,63,53,.35); background:rgba(38,63,53,.12); }
.ctg-meter-band[data-state="right"] { border-color:#178A4C; background:rgba(47,191,113,.7); }
.ctg-meter-band[data-state="over"] { border-color:#B23A16; background:rgba(224,87,47,.55); }
.ctg-meter[data-reach="over"] .ctg-meter-fill { background:#B23A16; }

/* Latte art: a marker that swings along a bar, to be stopped in the middle. */
.ctg-swing { position:absolute; left:50%; top:27%; z-index:2; width:min(240px, 70%); height:26px; border:3px solid var(--ink); border-radius:999px; background:rgba(255,248,236,.94); box-shadow:0 3px 0 rgba(38,63,53,.35); transform:translateX(-50%); pointer-events:none; }
.ctg-swing[hidden] { display:none; }
.ctg-swing-zone { position:absolute; top:0; bottom:0; left:39%; width:22%; background:rgba(255,92,138,.55); }
.ctg-swing-zone::after { content:'♥'; position:absolute; inset:0; display:grid; place-items:center; font-style:normal; font-size:14px; color:#fff; }
.ctg-swing-mark { position:absolute; top:-5px; bottom:-5px; left:calc(var(--pos,.5) * 100%); width:6px; margin-left:-3px; border-radius:3px; background:var(--ink); }

/* The till, while a guest pays. */
.ctg-bill { display:grid; gap:4px; margin:0; padding:8px 12px; border:2.5px solid var(--ink); border-radius:12px; background:#fff; }
.ctg-bill div { display:flex; justify-content:space-between; gap:12px; font-size:15px; }
.ctg-bill dt { font-weight:700; }
.ctg-bill dd { margin:0; font-weight:900; font-variant-numeric:tabular-nums; }
.ctg-bill .ctg-change dd { color:#B23A16; font-size:17px; }
.ctg-coins { display:grid; grid-auto-flow:column; grid-auto-columns:minmax(0,1fr); gap:6px; align-items:center; }
.ctg-coin { justify-self:center; width:min(62px, 100%); padding:0; aspect-ratio:1; border:3px solid var(--ink); border-radius:50%; background:radial-gradient(circle at 35% 30%, #FFE9A6, #F2B632); font-size:19px; font-weight:900; box-shadow:0 4px 0 var(--ink); }
.ctg-coin:first-child { width:min(86px, 100%); height:100%; max-height:62px; aspect-ratio:auto; border-radius:10px; background:linear-gradient(135deg, #CDEFD8, #7FCF9E); }
.ctg-coin:disabled { opacity:.35; cursor:default; }

.ctg-scrim { container:counter-overlay / size; position:absolute; inset:0; z-index:5; display:grid; grid-template:minmax(0,1fr) / minmax(0,1fr); place-items:center; padding:14px; background:rgba(38,63,53,.6); overflow:auto; }
.ctg-scrim[hidden] { display:none; }
.ctg-card { display:grid; grid-template-rows:minmax(0,1fr); grid-template-columns:minmax(0,1fr); gap:10px; width:min(360px,100%); max-height:100%; padding:18px; border:3px solid var(--ink); border-radius:22px; background:var(--cream); text-align:center; box-shadow:0 6px 0 var(--ink); animation:ctg-pop .25s ease-out; }
.ctg-card-info { display:grid; align-content:start; gap:10px; min-height:0; overflow:auto; overscroll-behavior:contain; padding:4px 5px 7px; }
.ctg-card-info:focus-visible { outline:3px solid var(--ink); outline-offset:1px; border-radius:8px; }
.ctg-scrim .ctg-notice { position:static; max-width:none; padding:5px 8px; background:#FFE8CC; font-size:13px; box-shadow:none; }
.ctg-card h2 { margin:0; font-size:24px; font-weight:900; }
.ctg-card-sub { margin:0; font-size:15px; font-weight:800; color:var(--bean); }
.ctg-card-glyph { font-size:40px; line-height:1; }
.ctg-card-rows { display:grid; gap:4px; margin:0; padding:8px 12px; border-radius:12px; background:rgba(138,90,60,.12); }
.ctg-card-rows div { display:flex; justify-content:space-between; gap:12px; font-size:15px; }
.ctg-card-rows dt { text-align:start; font-weight:700; }
.ctg-card-rows dd { margin:0; text-align:end; font-weight:900; font-variant-numeric:tabular-nums; }
.ctg-card-note { margin:0; font-size:14px; font-weight:700; }
/* The shop on the closing card. */
.ctg-card:has(.ctg-growth) { width:min(408px,100%); }
.ctg-card:has(.ctg-shop) :is(.ctg-card-glyph, .ctg-card-bar) { display:none; }
.ctg-card:has(.ctg-shop) { padding-block:12px; }
.ctg-card:has(.ctg-shop) h2 { font-size:21px; }
.ctg-tips { padding:0 12px; border-radius:12px; background:#F0E5D2; text-align:start; }
.ctg-tips summary { cursor:pointer; font-weight:800; padding:12px 0; }
.ctg-tips p { margin:0 0 10px; line-height:1.4; }
.ctg-card:has(.ctg-shop) .ctg-card-info { gap:6px; }
.ctg-growth { display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:6px 12px; padding:7px; background:#E3F3DF; border-radius:12px; }
.ctg-growth b { font-size:15px; }
.ctg-growth p { flex-basis:100%; margin:0; font-size:13px; }
.ctg-track { display:flex; gap:8px; align-items:center; }
.ctg-track i { position:relative; width:29px; height:29px; background-color:#fff; background-size:20px; border:2px solid var(--ink); border-radius:50%; }
.ctg-track i:not(.built) { opacity:.43; filter:grayscale(1); }
.ctg-track i.current { background-color:var(--gold); box-shadow:0 2px 0 var(--ink); }
.ctg-track i + i::before { content:''; position:absolute; right:calc(100% + 2px); top:calc(50% - 1px); width:8px; height:2px; background:var(--ink); }
.ctg-shop { display:grid; gap:6px; padding:8px; border:2.5px solid var(--ink); border-radius:12px; background:#FFF3C9; text-align:left; }
.ctg-shop-head { display:flex; justify-content:space-between; gap:8px; font-size:13px; }
.ctg-shop ul { display:grid; gap:5px; margin:0; padding:0; list-style:none; }
.ctg-shop-item { display:grid; grid-template-columns:auto minmax(0,1fr) auto; align-items:center; gap:8px; }
.ctg-shop-item div { display:grid; font-size:12px; line-height:1.2; }
.ctg-shop-item b { font-size:14px; }
.ctg-shop-item.featured { padding:8px; border:2px solid var(--ink); border-radius:10px; background:#fffdf6; }
.ctg-shop-item.featured div { gap:3px; }
.ctg-shop-item.featured small { color:var(--bean); font-size:11px; font-weight:800; }
.ctg-shop-item.featured b { font-size:16px; }
.ctg-shop-item.featured .ctg-icon { width:30px; height:30px; }
.ctg-shop-item .ctg-price { text-align:center; gap:5px; font-size:14px; }
.ctg-price .ctg-buy { font-weight:900; min-height:42px; }
.ctg-price strong { font-size:11px; color:#B82555; }
@container counter-overlay (max-width:330px) {
  .ctg-shop-item { gap:5px; }
  .ctg-shop-item.featured { grid-template-columns:minmax(0,1fr) auto; }
  .ctg-shop-item.featured .ctg-icon { display:none; }
  .ctg-growth { gap:4px 8px; }
  .ctg-track i { width:24px; height:24px; background-size:17px; }
}
.ctg-shop-item.owned { opacity:.7; }
.ctg-buy { min-width:74px; min-height:40px; padding:0 8px; border:2.5px solid var(--ink); border-radius:10px; background:var(--mint); font-weight:900; box-shadow:0 3px 0 var(--ink); }
.ctg-buy:disabled { background:#E7E2D6; box-shadow:none; cursor:default; }
.ctg-buy:not(:disabled):active { transform:translateY(2px); box-shadow:0 1px 0 var(--ink); }
.ctg-card-flash { margin:0; font-size:16px; font-weight:900; color:#B82555; }
.ctg-card-bar { height:14px; overflow:hidden; border:2.5px solid var(--ink); border-radius:999px; background:#fff; }
.ctg-card-bar i { display:block; width:calc(var(--ratio,0) * 100%); height:100%; background:var(--gold); }
.ctg-card-bar.made i { background:#2FBF71; }
.ctg-aside { min-height:44px; border:3px solid var(--ink); border-radius:14px; background:var(--cream, #FFF8E7); font-size:16px; font-weight:800; box-shadow:0 3px 0 var(--ink); }
.ctg-aside[aria-busy="true"] { background:#E7E2D6; box-shadow:none; cursor:progress; }
.ctg-aside:active:not([aria-disabled]) { transform:translateY(2px); box-shadow:0 1px 0 var(--ink); }
.ctg-go { min-height:52px; border:3px solid var(--ink); border-radius:14px; background:#FF8FB0; color:var(--ink); font-size:18px; font-weight:900; box-shadow:0 4px 0 var(--ink); }
.ctg-go:active { transform:translateY(3px); box-shadow:0 1px 0 var(--ink); }

.ctg-notebook { display:grid; gap:10px; width:min(420px,100%); max-height:100%; overflow:auto; padding:14px; border:3px solid var(--ink); border-radius:22px; background:var(--cream); box-shadow:0 6px 0 var(--ink); animation:ctg-pop .25s ease-out; }
.ctg-notebook-head { position:sticky; top:0; z-index:1; background:var(--cream); padding-block:2px 6px; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; }
.ctg-notebook-tools { display:flex; gap:6px; margin-inline-start:auto; }
.ctg-notebook-tools .ctg-assist[aria-pressed="true"] { background:var(--gold); }
.ctg-notebook-tools .ctg-assist[aria-pressed="false"] { filter:grayscale(1); opacity:.6; }
.ctg-notebook-tools .ctg-sound { min-width:44px; min-height:44px; border:2.5px solid var(--ink); border-radius:12px; box-shadow:0 3px 0 var(--ink); }
@media (max-width:380px), (max-height:540px) {
  .ctg-scrim { padding:8px 8px 14px; }
  .ctg-card, .ctg-notebook { padding:10px; gap:8px; }
  .ctg-card-info { gap:7px; }
  .ctg-card-glyph { font-size:30px; }
  .ctg-card .ctg-go { min-height:46px; }
}
@media (max-height:360px) {
  .ctg-scrim:has(.ctg-aside) { padding-block:3px 9px; }
}
@container counter-overlay (max-height:400px) {
  .ctg-card:has(> .ctg-aside) {
    width:min(420px,100%); grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; padding:10px;
    .ctg-card-info { grid-column:1 / -1; gap:5px; }
    .ctg-card-glyph { display:none; }
    h2 { font-size:19px; }
    .ctg-card-rows { gap:2px; padding:6px 9px; }
    .ctg-card-rows div { font-size:14px; }
    .ctg-go, .ctg-aside { min-width:0; min-height:46px; padding:5px; font-size:14px; line-height:1.18; overflow-wrap:anywhere; }
  }
}
@container counter-overlay (max-height:300px) {
  .ctg-card:has(> .ctg-aside) {
    padding-block:6px 9px; row-gap:6px;
    .ctg-card-info { gap:2px; padding-block:0 2px; line-height:1.2; }
    .ctg-card-rows { gap:1px; padding-block:3px; }
    .ctg-card-flash { font-size:14px; }
    .ctg-notice { padding-block:1px; }
  }
}
.ctg-notebook h2 { margin:0; font-size:20px; font-weight:900; }
.ctg-x { min-width:44px; min-height:44px; border:2.5px solid var(--ink); border-radius:12px; background:#fff; font-size:15px; font-weight:900; box-shadow:0 3px 0 var(--ink); }
.ctg-recipe { display:grid; gap:6px; padding:10px; border:2.5px solid var(--ink); border-radius:16px; background:#fff; }
.ctg-recipe-head { display:flex; justify-content:space-between; gap:10px; font-size:16px; }
.ctg-recipe-head b { font-weight:900; }
.ctg-recipe-head span { font-weight:800; color:var(--bean); }
.ctg-recipe-steps { display:flex; flex-wrap:wrap; gap:4px; }
.ctg-empty { margin:0; font-size:13px; color:var(--bean); font-weight:700; }

@media (max-width:520px) {
  .ctg-verdict { left:6px; right:6px; bottom:6px; }
  .ctg-day-word { display:none; }
  .ctg-turn { padding:0 6px; font-size:12px; }
  .ctg-hud { gap:5px; }
}
@media (max-width:420px) {
  .ctg-hud, .ctg-hud-right { gap:4px; }
  .ctg-hud-left { flex:1; display:grid; grid-template:repeat(2,20px) / auto auto; grid-auto-flow:column; gap:2px 4px; }
  .ctg-hud .ctg-chip { justify-content:center; padding:0 4px; min-height:20px; line-height:1; }
  .ctg-hud-left:not(:has(.ctg-streak:not([hidden]), .ctg-fever:not([hidden]))) .ctg-goal { grid-area:1 / 2 / 3; min-height:28px; }
}

.ctg { grid-template-columns:minmax(0,1fr); grid-template-rows:minmax(0,1fr); }
.ctg:not([data-paying]) { container:counter / size; }
.ctg-window { grid-area:1 / 1; }
.ctg-bench { grid-area:1 / 1; align-self:end; min-width:0; z-index:4; margin:0 6px 8px; pointer-events:none; }
.ctg-make { width:min(100%, 904px); margin:auto; grid-template-columns:repeat(2,minmax(0,1fr)); gap:9px 14px; padding:8px 8px 11px; border:2.5px solid var(--ink); border-radius:18px; background:rgba(255,248,231,.92); box-shadow:0 3px 0 rgba(38,63,53,.35); pointer-events:auto; }
.ctg-make :is(.ctg-btn,.ctg-hand) { min-width:0; height:48px; min-height:0; padding:2px 4px; gap:3px; font-size:13px; line-height:1.1; font-weight:800; overflow-wrap:anywhere; }
.ctg-make .ctg-hand { font-size:15px; }
.ctg-make .ctg-btn[aria-pressed="true"]:disabled { opacity:.76; }
.ctg-make .ctg-pour { touch-action:none; }
.ctg-make .ctg-btn:is(.ctg-auto,.ctg-delegate) { gap:2px; }
.ctg-till { pointer-events:auto; width:min(440px, 100%); margin:0 auto; padding:8px; border:3px solid var(--ink); border-radius:18px; background:var(--cream); box-shadow:0 4px 0 var(--ink); animation:ctg-pop .2s ease-out; }
.ctg-foot, .ctg-verdict { bottom:calc(var(--dock, 0px) + 12px); transition:bottom .15s; }
/* First-day guide: a finger over the button to press next. */
.ctg-finger { position:absolute; left:0; top:0; z-index:7; font-size:30px; line-height:1; pointer-events:none; filter:drop-shadow(0 2px 0 rgba(38,63,53,.5)); transform:translate(-50%,-100%); }
.ctg-finger > i { display:block; font-style:normal; animation:ctg-point .8s ease-in-out infinite alternate; }
.ctg-finger[hidden] { display:none; }
@keyframes ctg-point { from { transform:translateY(-8px); } to { transform:translateY(0); } }
@container counter (max-width:760px) and (min-height:401px) {
  .ctg-make { max-width:476px; column-gap:7px; }
  .ctg-row { grid-column:1 / -1; }
  .ctg-make:not(:has(.ctg-auto:not([hidden]), .ctg-pump-caramel:not([hidden]))) :is(.ctg-cups, .ctg-machine) { grid-column:auto; }
}
@container counter (max-width:520px) or (max-height:470px) {
  .ctg-foot .ctg-ticket, .ctg-foot .ctg-hint:not([data-compact]) { display:none; }
  .ctg-foot .ctg-hint { padding:4px 8px; border-width:2px; font-size:13px; animation:none; }
  .ctg-crew .ctg-crew-chip { width:88px; justify-content:center; font-size:12px; gap:3px; padding:0 4px; }
  .ctg-crew-chip:not([data-doing="napping"]) span, .ctg-crew-chip[data-doing="napping"] .ctg-crew-bar { display:none; }
  .ctg-make { gap:7px; padding:6px 6px 9px; }
  .ctg-make :is(.ctg-btn,.ctg-hand) { padding-inline:2px; height:44px; font-size:12px; }
  .ctg-make .ctg-icon { width:18px; height:18px; }
}
@container counter (min-height:401px) and (max-height:610px) {
  .ctg-crew { right:32px; }
  .ctg-meter { right:6px; top:54px; width:19px; }
  .ctg-turn-right { right:32px; }
  .ctg-foot { left:60px; right:86px; }
  .ctg-foot .ctg-hint { padding-inline:5px; font-size:12px; }
}
@container counter (min-height:401px) and (max-height:470px) and (max-width:459px) {
  .ctg-crew { display:grid; grid-template-columns:42px 84px; max-width:none; }
  .ctg-crew-chip { grid-column:2; }
  .ctg-crew .ctg-bonk { grid-area:1 / 1; justify-content:center; padding:0; }
  .ctg-bonk span { display:none; }
  .ctg-work, .ctg-more { grid-column:1 / -1; }
  .ctg-bubble { padding:4px 7px; font-size:12px; }
}
@container counter (max-height:400px) or ((max-height:470px) and (min-width:460px)) {
  .ctg-make .ctg-row { grid-column:auto; }
  .ctg-crew { right:40px; max-width:54%; flex-flow:row wrap; justify-content:flex-end; }
  .ctg-crew .ctg-bonk { padding:0 8px; }
  .ctg-bonk span { display:none; }
  .ctg-meter { right:11px; top:52px; bottom:62px; }
  .ctg-foot { left:8px; right:38px; }
  .ctg-bench { margin:0 48px 8px; }
  .ctg-turn { top:auto; bottom:10px; min-width:42px; padding:0 1px; font-size:12px; }
  .ctg-turn-left { left:2px; }
  .ctg-turn-right { right:2px; }
  .ctg-make { max-width:800px; }
}
@container counter (max-width:345px) or ((max-width:820px) and (max-height:470px)) {
  .ctg-make :is(.ctg-btn,.ctg-hand) { flex-direction:column; gap:1px; padding:0 1px; font-size:11px; line-height:1.05; word-break:normal; text-wrap:wrap; }
  .ctg-make .ctg-icon { flex-shrink:1; height:16px; width:16px; }
  .ctg-make .ctg-hand { padding-inline:0; }
  .ctg-make, .ctg-row { column-gap:4px; }
}
@container counter (max-height:280px) {
  .ctg-foot { display:none; }
  .ctg-bubble { padding:4px 7px; font-size:12px; }
  .ctg-make { padding:4px 4px 7px; }
  .ctg-make :is(.ctg-btn,.ctg-hand) { height:42px; }
}
.ctg-service { display:contents; }
.ctg-short { display:none; }
.ctg[data-paying] { container:cashier / size; }
.ctg-coins:not(:has(.ctg-coin:not([hidden]))) { display:none; }
.ctg-coins .ctg-btn { min-width:0; min-height:44px; }
@container cashier (max-height:610px) {
  .ctg-window, .ctg-bench { --till-width:clamp(212px, 51cqw, 376px); }
  .ctg-service {
    position:absolute; inset:48px 4px calc(var(--dock, 0px) + 12px); display:grid;
    grid-template-columns:auto minmax(0,1fr) auto; align-items:center; align-content:space-between;
    gap:6px 4px; padding:2px 3px 6px; overflow:auto; overscroll-behavior:contain;
  }
  .ctg-service :is(.ctg-notice, .ctg-crew, .ctg-turn, .ctg-verdict) { position:relative; inset:auto; max-width:100%; }
  .ctg-service .ctg-notice { grid-column:1/-1; justify-self:start; padding:2px 5px; gap:4px; font-size:12px; }
  .ctg-service .ctg-notice-retry { padding-inline:7px; }
  .ctg-service .ctg-turn { grid-column:1; padding-inline:5px; min-height:42px; }
  .ctg-service .ctg-crew { order:1; grid-column:2; justify-self:center; justify-content:center; flex-flow:row wrap; }
  .ctg-service .ctg-turn-right { order:2; grid-column:3; }
  .ctg-service .ctg-verdict { order:3; grid-column:1/-1; padding:4px 6px; gap:3px 6px; font-size:13px; }
  .ctg-service .ctg-verdict > * { max-width:100%; }
  .ctg-service :is(.ctg-crew-chip:not([data-doing="napping"]) span, .ctg-crew-chip[data-doing="napping"] .ctg-crew-bar, .ctg-bubble, .ctg-foot, .ctg-quiet), .ctg-finger, .ctg-portrait { display:none; }
  .ctg-short { display:inline-block; margin-inline-start:6px; color:#B23A16; font-size:12px; }
  .ctg-bench { min-width:0; margin:0 8px 9px; }
  .ctg-till { padding:6px; gap:6px; }
  .ctg-bill { padding:5px 7px; gap:2px; }
  .ctg-bill div { gap:5px; font-size:14px; }
  .ctg-bill dd { white-space:nowrap; }
  .ctg-till .ctg-coin { max-height:48px; max-width:48px; }
  .ctg-till .ctg-coin:first-child { max-width:74px; }
  .ctg-till .ctg-take { font-size:16px; min-height:44px; }
}
@container cashier (min-width:380px) and (max-height:390px) {
  .ctg-service { right:calc(var(--till-width) + 10px); bottom:2px; }
  .ctg-bench { justify-self:end; width:var(--till-width); }
  .ctg-till { overflow:auto; overscroll-behavior:contain; }
  .ctg-till .ctg-coin { font-size:16px; }
  .ctg-coins { gap:4px; }
  .ctg-coins .ctg-btn { padding-inline:2px; font-size:12px; }
  .ctg-service .ctg-turn { padding-inline:2px; font-size:12px; }
  .ctg-service .ctg-crew-chip { padding-inline:3px; gap:2px; }
  .ctg-service .ctg-crew-bar { width:22px; }
  .ctg-service .ctg-stars { font-size:16px; letter-spacing:1px; }
  .ctg-service .ctg-verdict-line { order:1; padding-inline:4px; }
}
@container cashier (max-height:400px) {
  .ctg-bench { margin-bottom:7px; }
  .ctg-service { row-gap:4px; }
  .ctg-service .ctg-verdict { padding:4px; gap:2px 4px; font-size:12px; }
  .ctg-till { padding:4px; border-width:2px; gap:5px; max-height:calc(100cqh - 56px); }
  .ctg-bill { padding:3px 6px; gap:1px; border-width:2px; line-height:1.15; }
  .ctg-bill .ctg-change dd { font-size:15px; }
  .ctg-till .ctg-coin { max-height:44px; max-width:44px; }
}
html[data-motion=off] .ctg *, html[data-motion=off] .ctg *::before, html[data-motion=off] .ctg *::after { animation:none !important; transition:none !important; }
html[data-motion=off] .ctg :is(.ctg-btn, .ctg-hand)[data-cue] { box-shadow:0 3px 0 var(--ink), 0 0 0 3px rgb(var(--cue)), 0 0 10px 4px rgba(var(--cue),.7); }
`;

/** Puts the stylesheet into the document, once. */
export function installStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID; style.textContent = css;
  document.head.appendChild(style);
}
