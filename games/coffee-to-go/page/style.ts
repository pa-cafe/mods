// The game's own stylesheet. It is put into the document once, under an id, so the game looks the same wherever it is carried.
const STYLE_ID = 'coffee-to-go-style';

const css = `
.ctg { --ink:#263F35; --cream:#FFF8E7; --pink:#FF5C8A; --mint:#6BFFD8; --gold:#FFC83D; --bean:#8A5A3C; --espresso:#3B2418; --red:#E0572F;
  position:relative; box-sizing:border-box; display:grid; grid-template-columns:minmax(0,1fr); grid-template-rows:auto minmax(150px,1fr) auto; gap:8px; width:100%; height:100%; min-height:0; overflow:auto;
  padding:8px 10px calc(8px + env(safe-area-inset-bottom)); color:var(--ink); background:#2E2520; font:600 14px/1.25 var(--house-font, system-ui, sans-serif); }
.ctg *, .ctg *::before, .ctg *::after { box-sizing:border-box; }
.ctg button { word-break:auto-phrase; text-wrap:balance; font:inherit; color:inherit; cursor:pointer; touch-action:manipulation; -webkit-tap-highlight-color:transparent; user-select:none; -webkit-user-select:none; }
.ctg button:focus-visible { outline:3px solid var(--pink); outline-offset:2px; }

.ctg-hud { display:flex; align-items:center; justify-content:space-between; gap:8px; }
.ctg-hud-left { display:flex; align-items:center; gap:6px; flex-wrap:wrap; min-width:0; }
.ctg-chip { display:inline-flex; align-items:center; gap:6px; min-height:36px; padding:0 12px; border:2.5px solid var(--ink); border-radius:999px; background:var(--cream); font-weight:800; white-space:nowrap; }
.ctg-chip b { font-weight:900; }
.ctg-open-book { min-height:44px; padding:0 14px; border:2.5px solid var(--ink); border-radius:999px; background:var(--gold); font-weight:800; box-shadow:0 3px 0 var(--ink); }
.ctg-open-book:active { transform:translateY(2px); box-shadow:0 1px 0 var(--ink); }

.ctg-window { position:relative; min-height:0; border:3px solid var(--ink); border-radius:18px; overflow:hidden; background:#87A9D9; }
.ctg-street { position:absolute; inset:0; display:block; width:100%; height:100%; }
.ctg-quiet { position:absolute; left:10px; bottom:10px; padding:4px 10px; border:2px solid var(--ink); border-radius:999px; background:var(--cream); font-size:12px; font-weight:800; }
.ctg-more { position:absolute; left:10px; top:10px; padding:4px 10px; border:2px solid var(--ink); border-radius:999px; background:var(--cream); font-size:12px; font-weight:800; }
.ctg-verdict { position:absolute; right:8px; top:8px; display:grid; gap:2px; max-width:min(240px, 62%); padding:8px 12px; border:3px solid var(--ink); border-radius:14px; background:var(--cream); box-shadow:0 3px 0 var(--ink); pointer-events:none; animation:ctg-pop .25s ease-out; }
.ctg-verdict[hidden], .ctg-quiet[hidden], .ctg-more[hidden] { display:none; }
/* The hint's line stays reserved so the street above it does not jump when the hint comes and goes. */
.ctg-hint[hidden] { display:block; visibility:hidden; }
.ctg-stars { font-size:20px; line-height:1; letter-spacing:2px; color:var(--gold); text-shadow:-1px 0 var(--ink), 1px 0 var(--ink), 0 -1px var(--ink), 0 1px var(--ink); }
.ctg-stars i { font-style:normal; color:rgba(38,63,53,.25); text-shadow:none; }
.ctg-verdict-line { font-size:12.5px; font-weight:700; }
.ctg-verdict-pay { font-weight:900; }
.ctg-verdict-note { font-size:12px; font-weight:800; color:var(--bean); }
@keyframes ctg-pop { from { opacity:0; transform:translateY(-6px) scale(.96); } to { opacity:1; transform:none; } }

.ctg-bench { display:grid; gap:6px; padding:8px; border:3px solid var(--ink); border-radius:18px; background:var(--cream); }
.ctg-drinks { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:4px; }
.ctg-drink { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:3px; min-height:52px; padding:3px 0; border:2.5px solid var(--ink); border-radius:12px; background:#fff; font-size:10.5px; letter-spacing:-.1px; overflow-wrap:break-word; font-weight:800; line-height:1.1; text-align:center; box-shadow:0 3px 0 var(--ink); }
.ctg-swatch { display:block; width:18px; height:16px; border:2px solid var(--ink); border-radius:3px 3px 8px 8px; background:var(--liquid); }
.ctg-btn { display:inline-flex; align-items:center; justify-content:center; gap:4px; min-height:44px; padding:2px 2px; border:2.5px solid var(--ink); border-radius:12px; background:#fff; font-size:12.5px; font-weight:800; line-height:1.1; text-align:center; box-shadow:0 3px 0 var(--ink); }
.ctg-btn:active:not(:disabled), .ctg-drink:active:not(:disabled), .ctg-pour.on { transform:translateY(2px); box-shadow:0 1px 0 var(--ink); }
.ctg-btn[aria-pressed="true"], .ctg-drink[aria-pressed="true"] { background:var(--mint); }
.ctg-btn:disabled, .ctg-drink:disabled { opacity:.4; cursor:default; box-shadow:0 3px 0 rgba(38,63,53,.5); }
.ctg-mid { display:grid; grid-template-columns:140px minmax(0,1fr); gap:8px; align-items:center; }
.ctg-cup { position:relative; width:140px; height:164px; }
.ctg-cup-canvas { display:block; width:140px; height:150px; }
.ctg-cup-note { position:absolute; left:0; right:0; bottom:0; margin:0; overflow:hidden; font-size:11px; font-weight:800; text-align:center; text-overflow:ellipsis; white-space:nowrap; color:var(--bean); pointer-events:none; }
.ctg-opts { display:grid; gap:6px; min-width:0; }
.ctg-seg { display:grid; grid-auto-flow:column; grid-auto-columns:minmax(0,1fr); gap:4px; }
.ctg-act { display:grid; grid-template-columns:minmax(0,2.2fr) minmax(0,1fr) minmax(0,1fr); gap:4px; }
.ctg-pour { background:var(--gold); font-size:15px; touch-action:none; }
.ctg-stick { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)) minmax(0,1.3fr); gap:4px; }
.ctg-stick svg { width:26px; height:26px; display:block; }
.ctg-hand { min-height:52px; border:3px solid var(--ink); border-radius:14px; background:var(--pink); font-size:18px; font-weight:900; box-shadow:0 4px 0 var(--ink); }
.ctg-hand:active:not(:disabled) { transform:translateY(3px); box-shadow:0 1px 0 var(--ink); }
.ctg-hand:disabled { opacity:.45; cursor:default; }
.ctg-hint { margin:0; min-height:15px; font-size:12px; font-weight:700; text-align:center; color:var(--bean); }

.ctg-scrim { position:absolute; inset:0; z-index:5; display:grid; place-items:center; padding:14px; background:rgba(38,63,53,.6); overflow:auto; }
.ctg-scrim[hidden] { display:none; }
.ctg-card { display:grid; gap:10px; width:min(360px,100%); padding:18px; border:3px solid var(--ink); border-radius:22px; background:var(--cream); text-align:center; box-shadow:0 6px 0 var(--ink); animation:ctg-pop .25s ease-out; }
.ctg-card h2 { margin:0; font-size:24px; font-weight:900; }
.ctg-card-sub { margin:0; font-size:15px; font-weight:800; color:var(--bean); }
.ctg-card-glyph { font-size:40px; line-height:1; }
.ctg-card-rows { display:grid; gap:4px; margin:0; padding:8px 12px; border-radius:12px; background:rgba(138,90,60,.12); }
.ctg-card-rows div { display:flex; justify-content:space-between; gap:12px; font-size:15px; }
.ctg-card-rows dt { font-weight:700; }
.ctg-card-rows dd { margin:0; font-weight:900; }
.ctg-card-note { margin:0; font-size:14px; font-weight:700; }
.ctg-card-flash { margin:0; font-size:16px; font-weight:900; color:var(--pink); }
.ctg-go { min-height:52px; border:3px solid var(--ink); border-radius:14px; background:var(--pink); font-size:18px; font-weight:900; box-shadow:0 4px 0 var(--ink); }
.ctg-go:active { transform:translateY(3px); box-shadow:0 1px 0 var(--ink); }

.ctg-notebook { display:grid; gap:10px; width:min(420px,100%); max-height:100%; overflow:auto; padding:14px; border:3px solid var(--ink); border-radius:22px; background:var(--cream); box-shadow:0 6px 0 var(--ink); animation:ctg-pop .25s ease-out; }
.ctg-notebook-head { display:flex; align-items:center; justify-content:space-between; gap:8px; }
.ctg-notebook h2 { margin:0; font-size:20px; font-weight:900; }
.ctg-x { min-width:44px; min-height:44px; border:2.5px solid var(--ink); border-radius:12px; background:#fff; font-size:15px; font-weight:900; box-shadow:0 3px 0 var(--ink); }
.ctg-regular { display:grid; gap:6px; padding:10px; border:2.5px solid var(--ink); border-radius:16px; background:#fff; }
.ctg-regular-head { display:flex; align-items:center; gap:10px; }
.ctg-face { position:relative; flex:none; width:48px; height:48px; overflow:hidden; border:2.5px solid var(--ink); border-radius:50%; background:#fff; }
.ctg-face img { position:absolute; max-width:none; transform-origin:0 0; }
.ctg-regular-name { flex:1; font-size:17px; font-weight:900; }
.ctg-hearts { font-weight:900; color:var(--pink); white-space:nowrap; }
.ctg-ledger { display:grid; gap:3px; margin:0; padding:0; list-style:none; font-size:13px; font-weight:700; }
.ctg-ledger li { display:flex; gap:8px; align-items:baseline; }
.ctg-ledger .day { flex:none; min-width:3.6em; color:var(--bean); font-weight:800; }
.ctg-ledger .got { margin-left:auto; flex:none; color:var(--gold); text-shadow:-1px 0 var(--ink), 1px 0 var(--ink), 0 -1px var(--ink), 0 1px var(--ink); letter-spacing:1px; }
.ctg-ledger .usual { color:var(--bean); }
.ctg-story { margin:0; padding:6px 10px; border-left:4px solid var(--gold); background:rgba(255,200,61,.16); font-size:13px; font-weight:700; }
.ctg-empty { margin:0; font-size:13px; color:var(--bean); font-weight:700; }

@media (min-width:860px) {
  .ctg { grid-template-columns:minmax(0,1.3fr) minmax(340px,430px); grid-template-rows:auto minmax(0,1fr); column-gap:14px; align-items:stretch; }
  .ctg-hud { grid-column:1 / -1; }
  .ctg-bench { align-self:center; }
}
@media (prefers-reduced-motion:reduce) {
  .ctg *, .ctg *::before, .ctg *::after { animation:none !important; transition:none !important; }
}
`;

/** Puts the stylesheet into the document, once. */
export function installStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID; style.textContent = css;
  document.head.appendChild(style);
}
