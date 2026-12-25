#!/usr/bin/env node
// pa-cafe-mods review <kind> <file or folder> [--json]
// pa-cafe-mods listing <listings/id.json> [more files]
// pa-cafe-mods catalog
// pa-cafe-mods play <game> --bot ./bot.js [--seed N] [--runs N] [--version V] [--cast a,b,c] [--model M --tool T [--human-edited]] [--json] [--no-limits]
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { playAuthor, playLimits, playLimitsProvisional } from '../games/kit/play.ts';
import { catalog } from './catalog.ts';
import { listing } from './listing.ts';
import { review } from './review.ts';
import { playableCard, simulate, summarize, type SimRun } from './simulate.ts';

if (process.argv[2] === 'review') process.exit(await review(process.argv.slice(3)));
if (process.argv[2] === 'listing') process.exit(await listing(process.argv.slice(3)));
if (process.argv[2] === 'catalog') process.exit(await catalog(join(import.meta.dirname, '..')));

const usage = `Usage: pa-cafe-mods play <game> --bot <file> [options]

       pa-cafe-mods review <kind> <file or folder>   (check a data mod before you list it)
       pa-cafe-mods listing <listings/id.json>       (check a listing and the mod it points at)
       pa-cafe-mods catalog                          (print the one file cafes read)

Plays your bot against the game's real rules and prints the score the cafe would record.

  --bot <file>      the bot module; it exports play(input, rules)
  --seed <n>        the first seed (1); run k plays seed + k
  --runs <n>        how many seeds to play (1)
  --version <v>     rules version (the game's current one)
  --cast <a,b,...>  your cafe's residents' looks (every look the game knows)
  --model <m>       the model that wrote the bot, as your submission says it
  --tool <t>        what it was written with (Claude Code, Codex, self)
  --human-edited    a person edited the code
  --json            one JSON line per run, then a summary line
  --no-limits       skip the time limit, for tuning
`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    bot: { type: 'string' }, seed: { type: 'string' }, runs: { type: 'string' }, version: { type: 'string' },
    cast: { type: 'string' }, model: { type: 'string' }, tool: { type: 'string' }, 'human-edited': { type: 'boolean' }, json: { type: 'boolean' }, 'no-limits': { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  },
});
const [command, game] = positionals;
if (values.help || command !== 'play' || !game || !values.bot) {
  process.stdout.write(usage);
  process.exit(values.help ? 0 : 2);
}
const whole = (name: string, text: string | undefined) => {
  if (text === undefined) return undefined;
  const value = Number(text);
  if (!Number.isInteger(value) || value < 0) { process.stderr.write(`--${name} must be a whole number\n`); process.exit(2); }
  return value;
};

const card = playableCard(game);
// The cafe fills `resident` from who is signed in; here it is just "local".
const claimed = values.model || values.tool ? playAuthor('local', { model: values.model, tool: values.tool, humanEdited: Boolean(values['human-edited']) }) : null;
if (claimed && !claimed.ok) { process.stderr.write(`${claimed.message}\n`); process.exit(2); }
const options = {
  game, bot: values.bot, seed: whole('seed', values.seed), runs: whole('runs', values.runs), version: whole('version', values.version),
  cast: values.cast?.split(',').map((look) => look.trim()).filter(Boolean), limits: !values['no-limits'],
  ...(claimed?.ok ? { author: claimed.author } : {}),
};
const version = options.version ?? card.version;
if (!values.json) {
  process.stdout.write(`${card.title.en} rules v${version}${version === card.version ? ' (current)' : ''}`
    + ` · limits ${playLimits.wallMs} ms (CPU backstop ${playLimits.cpuMs} ms)${playLimitsProvisional ? ' (provisional)' : ''}${options.limits ? '' : ' · limits off'}\n`);
}
const line = (run: SimRun) => values.json
  ? JSON.stringify(run)
  : `seed ${run.seed}  ${run.ok ? `score ${run.score}` : `scores nothing: ${run.reason} (${run.message})`}`
    + `  cpu ${run.cpuMs.toFixed(1)} ms${run.warning ? ` (${run.warning})` : ''}${run.detail ? `  ${JSON.stringify(run.detail)}` : ''}${run.why ? `  why: ${run.why}` : ''}`;
const runs = await simulate(options, (run) => process.stdout.write(`${line(run)}\n`));
const summary = summarize(runs);
process.stdout.write(values.json ? `${JSON.stringify({ summary })}\n` : runs.length > 1
  ? `${summary.runs} runs, ${summary.failed} scored nothing · median ${summary.median} · p95 ${summary.p95} · best ${summary.best} · mean ${Math.round(summary.mean)} · most CPU ${summary.cpuMs.toFixed(1)} ms\n`
  : '');
process.exit(summary.failed ? 1 : 0);
