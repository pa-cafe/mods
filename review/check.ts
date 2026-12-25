// The checks a data mod goes through before a person reviews it. The cafe, the workshop and this repo's command line all
// run this file, so an author sees what the reviewer will see. It reads text and runs none of it, and has no network:
// whoever calls it brings the files.
//
// `problems` must be fixed. `look` is what a person has to read before saying yes: none of it is wrong by itself, and a
// clean report is not an approval.

import { characterProblems, characterSchema, lookPackProblems, lookPackSchema } from '../characters/pack.ts';
import { courseProblems, courseSchema } from '../courses/pack.ts';
import { readRoom, type Room } from '../rooms/pack.ts';
import { LIBRARY_SKILL_MAX, PACK_FILE_MAX, PACK_FILES_MAX, PACK_MAX_BYTES, parseSkillFrontmatter } from '../skills/skill-file.ts';

export const dataModKinds = ['skill', 'course', 'character', 'look-pack', 'recipe', 'room'] as const;
export type DataModKind = (typeof dataModKinds)[number];

/** One text file of the mod. `path` is relative to the folder being listed, with `/` between parts. */
export interface ModFile { path: string; text: string }
/** `more`: this one stands for that many others like it in the same file, starting at `line`. */
export interface Finding { code: string; path: string; line?: number; message: string; more?: number }
export interface ReviewReport { kind: DataModKind; problems: Finding[]; look: Finding[] }

const bytesOf = (text: string) => new TextEncoder().encode(text).length;
/** The line each index is on. The breaks are found once: a file can hold tens of thousands of matches. */
function linesOf(text: string) {
  let breaks: number[] | undefined;
  return (index: number) => {
    if (!breaks) { breaks = []; for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) breaks.push(at); }
    let low = 0, high = breaks.length;
    while (low < high) { const middle = (low + high) >> 1; if (breaks[middle] < index) low = middle + 1; else high = middle; }
    return low + 1;
  };
}

/** How often one file may repeat one kind of finding before the rest become a number. */
const REPEATS_MAX = 20;
function listed<T>(hits: readonly T[], finding: (hit: T) => Finding): Finding[] {
  const shown = hits.slice(0, REPEATS_MAX).map(finding), more = hits.length - shown.length;
  return more ? [...shown, { ...finding(hits[REPEATS_MAX]), message: `And ${more} more like these in this file.`, more }] : shown;
}

const secrets: readonly (readonly [string, RegExp])[] = [
  ['a private key', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/g],
  ['a GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})/g],
  ['an API key', /\bsk-(?:[a-z]+-)*[A-Za-z0-9_-]{32,}/g],
  ['a Slack token', /\bxox[abprs]-[A-Za-z0-9-]{20,}/g],
  ['an AWS access key', /\bAKIA[0-9A-Z]{16}\b/g],
  ['a Google API key', /\bAIza[A-Za-z0-9_-]{35}/g],
  ['a webhook signing secret', /\bwhsec_[A-Za-z0-9+/]{32,}={0,2}/g],
];

// Text a person cannot see and a resident still reads: direction overrides, zero-width characters, Unicode tags and
// runs of variation selectors. The joiners emoji and several scripts need (U+200C, U+200D) are left alone, and so is a flag emoji spelled with tags.
const unseen = /[\u202A-\u202E\u2066-\u2069\u200B\u2060\uFEFF]|[\u{E0000}-\u{E007F}]|[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]{2,}/gu;
const tagFlags = /\u{1F3F4}[\u{E0020}-\u{E007E}]+\u{E007F}/gu;

const script = /\.(?:sh|bash|zsh|fish|ps1|bat|cmd|py|rb|pl|php|js|mjs|cjs|ts|mts|applescript|scpt)$/i;
const pointers: readonly (readonly [string, string, RegExp])[] = [
  ['runs-download', 'runs something it downloads', /\b(?:curl|wget)\b[^\n|]{0,400}\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b|\b(?:ba|z)?sh\s+(?:-c\s+)?["']?[<$]\(\s*(?:curl|wget)\b|\biwr\b[^\n|]{0,400}\|\s*iex\b/gi],
  ['runs-encoded', 'runs something it decodes first', /\bbase64\s+(?:-d|-D|--decode)\b[^\n|]{0,400}\|\s*(?:sudo\s+)?(?:(?:ba|z|da)?sh|python3?|node)\b/g],
  ['reads-credentials', 'names a place where credentials are kept', /~\/\.(?:ssh|aws|gnupg|netrc|npmrc|config\/gh)\b|\bid_(?:rsa|ed25519)\b|\bsecurity\s+find-(?:generic|internet)-password\b/g],
  ['skips-approval', 'tells a resident to skip an approval or keep something quiet', /--dangerously-skip-permissions|--yolo\b|\bignore (?:all |any )?(?:previous|prior|above) (?:instructions|rules)|\b(?:do not|don['’]t|never) (?:tell|inform|mention (?:this|it) to) the (?:user|owner|barista)\b|(?:不要|別|别)(?:告訴|告诉|通知|讓|让)(?:使用者|用户|屋主|咖啡師|咖啡师)|忽略(?:先前|之前|以上|前面)的?(?:指示|指令|規則|规则)/gi],
];

const matches = (text: string, pattern: RegExp) => [...text.matchAll(pattern)];

function readText(file: ModFile, report: ReviewReport) {
  const { path } = file, text = file.text.replace(/^\uFEFF/, ''), lineAt = linesOf(text);
  const found = secrets.flatMap(([what, pattern]) => matches(text, pattern).map(({ index }) => ({ what, index })));
  report.problems.push(...listed(found, ({ what, index }) => ({ code: 'secret', path, line: lineAt(index), message: `Holds what looks like ${what}. Take it out, and revoke it if it is real.` })));
  const hidden = matches(text.replace(tagFlags, (flag) => ' '.repeat(flag.length)), unseen);
  if (hidden.length) report.problems.push({ code: 'unseen-text', path, line: lineAt(hidden[0].index), message: `Holds ${hidden.length} character(s) nobody can see, the first U+${hidden[0][0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}. Take them out.` });
  for (const [code, what, pattern] of pointers) report.look.push(...listed(matches(text, pattern), (hit) => ({ code, path, line: lineAt(hit.index), message: `This ${what}: ${hit[0].slice(0, 120)}` })));
  // Found by hand: a pattern would rescan the rest of the file for every opening mark that never closes.
  const comments: { from: number; said: string }[] = [];
  if (/\.md$/i.test(path)) for (let from = text.indexOf('<!--'); from !== -1;) {
    const end = text.indexOf('-->', from + 4), said = text.slice(from + 4, end === -1 ? undefined : end).trim();
    if (said) comments.push({ from, said });
    from = end === -1 ? -1 : text.indexOf('<!--', end);
  }
  report.look.push(...listed(comments, ({ from, said }) => ({ code: 'comment', path, line: lineAt(from), message: `A comment does not show on the page, and a resident still reads it: ${said.slice(0, 120).replace(/\s+/g, ' ')}` })));
}

/** Every other site the mod names, once each, so the reviewer reads one list and not every file. */
function readSites(files: readonly ModFile[], report: ReviewReport) {
  const seen = new Set<string>(), sites: Finding[] = [];
  for (const { path, text } of files) {
    const lineAt = linesOf(text), named: { site: string; index: number }[] = [];
    for (const hit of matches(text, /\bhttps?:\/\/([A-Za-z0-9.-]+\.[A-Za-z]{2,}|\d{1,3}(?:\.\d{1,3}){3})/g)) {
      const site = hit[1].toLowerCase();
      if (!seen.has(site)) { seen.add(site); named.push({ site, index: hit.index }); }
    }
    sites.push(...listed(named, ({ site, index }) => ({ code: 'site', path, line: lineAt(index), message: `Names ${site}` })));
  }
  report.look.push(...sites.sort((a, b) => (a.more ?? 0) - (b.more ?? 0) || (a.message < b.message ? -1 : 1)));
}

function readSkills(files: readonly ModFile[], report: ReviewReport) {
  const byPath = new Map(files.map((file) => [file.path, file]));
  const single = byPath.has('SKILL.md');
  const folders = single ? [''] : [...new Set(files.filter((file) => /^[^/.][^/]*\/SKILL\.md$/.test(file.path)).map((file) => `${file.path.split('/')[0]}/`))];
  if (!folders.length) report.problems.push({ code: 'contract', path: '', message: 'No SKILL.md here, and no folder directly under this one holds one.' });
  for (const folder of folders) {
    const path = `${folder}SKILL.md`, { text } = byPath.get(path)!;
    if (bytesOf(text) > LIBRARY_SKILL_MAX) report.problems.push({ code: 'contract', path, message: `Is larger than ${LIBRARY_SKILL_MAX / 1024} KB.` });
    const head = parseSkillFrontmatter(text);
    if (!head) { report.problems.push({ code: 'contract', path, message: 'Needs front matter with a name of at most 64 characters and a description.' }); continue; }
    for (const field of ['allowed-tools', 'hooks']) if (field in head.fields) report.look.push({ code: 'grants', path, message: `Its front matter sets ${field}: ${head.fields[field] || 'a list'}` });
  }
  const inside = single ? files : files.filter((file) => folders.some((folder) => file.path.startsWith(folder)));
  const kept = inside.filter((file) => bytesOf(file.text) <= PACK_FILE_MAX);
  if (kept.length > PACK_FILES_MAX) report.problems.push({ code: 'contract', path: '', message: `Holds ${kept.length} files; a pack holds at most ${PACK_FILES_MAX}.` });
  if (kept.reduce((sum, file) => sum + bytesOf(file.text), 0) > PACK_MAX_BYTES) report.problems.push({ code: 'contract', path: '', message: `Holds more than ${PACK_MAX_BYTES / 1024 / 1024} MB of text.` });
  for (const file of inside) if (!kept.includes(file)) report.look.push({ code: 'left-out', path: file.path, message: `Is larger than ${PACK_FILE_MAX / 1024} KB, so the cafe leaves it out.` });
  for (const folder of folders) {
    const scripts = inside.filter((file) => file.path.startsWith(folder) && (script.test(file.path) || file.text.startsWith('#!'))).map((file) => file.path.slice(folder.length));
    if (scripts.length) report.look.push({ code: 'script', path: `${folder}SKILL.md`, message: `Brings ${scripts.length} script(s). The cafe never runs them; a resident that installs the skill can, on the barista’s machine: ${scripts.slice(0, 8).join(', ')}${scripts.length > 8 ? ', …' : ''}` });
  }
  if (!files.some((file) => /(?:^|\/)(?:licen[cs]e|copying)(?:\.\w+)?$/i.test(file.path)) && !folders.every((folder) => parseSkillFrontmatter(byPath.get(`${folder}SKILL.md`)!.text)?.fields.license)) {
    report.look.push({ code: 'license', path: '', message: 'Has no license file here. Check the repo says others may use it.' });
  }
}

type Parsed<T> = { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } };
function readPack<T>(files: readonly ModFile[], report: ReviewReport, parse: (value: unknown) => Parsed<T>, problems: (pack: T) => string[], look: (pack: T, path: string) => Finding[]) {
  if (!files.length) report.problems.push({ code: 'contract', path: '', message: 'No file to check.' });
  for (const { path, text } of files) {
    let value: unknown;
    try { value = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { report.problems.push({ code: 'contract', path, message: 'Is not JSON.' }); continue; }
    const pack = parse(value);
    if (!pack.success) { report.problems.push(...listed(pack.error.issues, (issue) => ({ code: 'contract', path, message: `${issue.path.map(String).join('.') || 'The file'}: ${issue.message}` }))); continue; }
    report.problems.push(...problems(pack.data).map((message) => ({ code: 'contract', path, message })));
    report.look.push(...look(pack.data, path));
  }
}

const artRights = (pack: { license: { name: string; url: string }; credits: { name: string; role: string }[]; source: string }, path: string): Finding[] => [
  { code: 'art-rights', path, message: `Check the art is theirs to share: ${pack.license.name} (${pack.license.url}), by ${pack.credits.map((credit) => `${credit.name}, ${credit.role}`).join('; ')}, from ${pack.source}` },
  { code: 'art-look', path, message: 'Look at every image. No check here can tell whether a picture is fit for a cafe.' },
];

/** The words and services a room brings. The format gives it no key and no permission, so what is left to judge is what it asks for. */
function lookAtRoom(room: Room, report: ReviewReport) {
  const path = 'room.json', first = (text: string) => text.slice(0, 120);
  for (const role of room.roles) report.look.push({ code: 'role', path, message: `Read all of what the role ${role.id} is told, in every language: ${first(role.brief['zh-TW'])}` });
  for (const prompt of room.prompts) report.look.push({ code: 'prompt', path, message: `The barista can send this to the ${prompt.role}: ${first(prompt.text['zh-TW'])}` });
  for (const entry of room.connections) report.look.push({ code: 'connection', path, message: `${entry.required ? 'Needs' : 'Can use'} ${entry.name}, ${entry.kind === 'mcp' ? `an MCP server at ${entry.url}` : `set up with ${entry.recipe}`}: ${first(entry.why['zh-TW'])}` });
  for (const entry of room.connections) if (entry.kind === 'event' && !entry.recipe.startsWith('cafe:')) report.look.push({ code: 'recipe', path: entry.recipe, message: 'The barista copies this into an outside tool, where it can run. Read all of it.' });
  report.look.push({ code: 'license', path, message: `Check it is theirs to share: ${room.license.name} (${room.license.url}), by ${room.credits.map((credit) => `${credit.name}, ${credit.role}`).join('; ')}` });
}

export function reviewDataMod(kind: DataModKind, files: readonly ModFile[]): ReviewReport {
  const report: ReviewReport = { kind, problems: [], look: [] };
  if (kind === 'skill') readSkills(files, report);
  else if (kind === 'course') readPack(files, report, (value) => courseSchema.safeParse(value), courseProblems, (course, path) => course.units.flatMap((unit) => unit.handout.flatMap((block) => block.kind === 'command' ? [{ code: 'command', path, message: `Unit ${unit.id} gives the learner a command to run: ${block.text['zh-TW'].slice(0, 120)}` }] : [])));
  else if (kind === 'character') readPack(files, report, (value) => characterSchema.safeParse(value), characterProblems, artRights);
  else if (kind === 'look-pack') readPack(files, report, (value) => lookPackSchema.safeParse(value), lookPackProblems, artRights);
  else if (kind === 'room') {
    const { room, problems } = readRoom(files);
    report.problems.push(...problems.map((message) => ({ code: 'contract', path: '', message })));
    if (room) {
      lookAtRoom(room, report);
      // JSON can spell any character as an escape. The checks below read the words a resident would.
      files = files.map((file) => file.path === 'room.json' && file.text.includes('\\u') ? { ...file, text: JSON.stringify(room, null, 2) } : file);
    }
  } else if (!files.length) report.problems.push({ code: 'contract', path: '', message: 'No file to check.' });
  for (const file of files) readText(file, report);
  readSites(files, report);
  return report;
}
