import { watchFile, unwatchFile, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_ORIGIN, readConnection } from './link.mjs';
import { syncTokscale, usageHelperAvailable } from './tokscale.mjs';
import { afterAttempt, afterActivity } from './usage-policy.mjs';

const env = process.env;
const state = env.HERDR_PLUGIN_STATE_DIR;
const connection = readConnection(env);
const permitted = () => {
  const current = readConnection(env);
  return !!current && current.house === connection?.house && current.url === connection.url && current.secret === connection.secret;
};
if (!state || !connection?.house || new URL(connection.url).origin !== DEFAULT_ORIGIN ||
    !env.PACAFE_USAGE_TOKEN || !usageHelperAvailable()) {
  throw new Error('Pair a PA Cafe house, install the collector and supply PACAFE_USAGE_TOKEN.');
}
const paired = { house: connection.house, url: DEFAULT_ORIGIN, secret: env.PACAFE_USAGE_TOKEN };
const sharing = { enabled: true, quota: process.argv.includes('--quota') };
mkdirSync(state, { recursive: true, mode: 0o700 });
const activity = join(state, 'usage-activity');
let timer, last = 0, due = 0, busy = false, pending = false;
function schedule(at) {
  clearTimeout(timer);
  due = at;
  timer = setTimeout(run, Math.max(0, due - Date.now()));
}
function wake() {
  if (busy) pending = true;
  else schedule(afterActivity(due, last, Date.now()));
}
async function run() {
  busy = true;
  const result = await syncTokscale(DEFAULT_ORIGIN, {
    terminal: true, mode: 'auto', paired, permitted, lockFile: join(state, 'usage.lock'),
    readSource: () => null, saveSource: () => {}, readSharing: () => sharing,
  }).catch(() => ({ history: 'unavailable', quota: 'unavailable' }));
  console.log(JSON.stringify({ history: result.history, quota: result.quota }));
  busy = false;
  if (!permitted() || !process.argv.includes('--watch')) {
    unwatchFile(activity);
    if (!['empty', 'sent'].includes(result.history) || !['off', 'sent'].includes(result.quota)) process.exitCode = 1;
    return;
  }
  const now = Date.now();
  if (result.history === 'sent' || result.quota === 'sent') last = now;
  schedule(afterAttempt(now, !['empty', 'sent'].includes(result.history) || !['off', 'sent'].includes(result.quota)));
  if (pending) wake();
  pending = false;
}
if (process.argv.includes('--watch')) watchFile(activity, { interval: 1000 }, (a, b) => { if (a.mtimeMs > b.mtimeMs) wake(); });
await run();
