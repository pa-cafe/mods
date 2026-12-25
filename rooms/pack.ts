// What a room mod is: a folder with a room.json, and the text that file names. It says who works in the room, what they
// know, what the barista can ask them, which outside services help, and how the room could look.
//
// It is text and settings. There is nowhere in it to put a key, a permission, coffee beans or a tool, because those are
// the barista's to give: the format turns away any field it does not know.

import { z } from 'zod';
import { courseProblems, courseSchema, courseTextSchema } from '../courses/pack.ts';
import { LIBRARY_SKILL_MAX, PACK_FILE_MAX, PACK_FILES_MAX, PACK_MAX_BYTES, parseSkillFrontmatter } from '../skills/skill-file.ts';

/** One text file of the mod. `path` is relative to the room's folder, with `/` between parts. */
export interface RoomFile { path: string; text: string }

const slug = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/, 'must be 1 to 40 lowercase letters, digits or hyphens');
const words = (max: number) => courseTextSchema.refine((text) => Object.values(text).every((value) => value !== undefined && value.trim() !== '' && value.length <= max), `must hold 1 to ${max} characters in each language it has`);
const plain = (max: number) => z.string().trim().min(1).max(max);
const link = z.url({ protocol: /^https$/ }).max(500);
/** Every folder and file name starts with a letter or digit, so a path cannot leave the room's folder. */
const file = (pattern: RegExp, what: string) => z.string().max(200).regex(/^[A-Za-z0-9][\w.-]*(?:\/[A-Za-z0-9][\w.-]*)*$/, 'must be a plain path inside the room').regex(pattern, what);
const book = file(/^books\/[^/]+\.md$/, 'must be books/<name>.md');

const connection = {
  id: slug,
  name: plain(60),
  /** What the room does with it, so the barista can decide. */
  why: words(300),
  /** False when the room is still useful without it. */
  required: z.boolean(),
};

export const roomSchema = z.strictObject({
  format: z.literal('pa-cafe-room'),
  version: z.literal(1),
  id: slug,
  name: words(40),
  summary: words(300),
  license: z.strictObject({ name: plain(80), url: link }),
  credits: z.array(z.strictObject({ name: plain(80), role: plain(120), url: link.optional() })).min(1).max(12),
  /** Jobs in the room. The barista seats a resident in each, and one resident may hold several. */
  roles: z.array(z.strictObject({
    id: slug,
    name: words(40),
    /** What the resident is told about the job. */
    brief: words(2000),
    /** Skills this job uses, by folder name. */
    skills: z.array(slug).max(20),
  })).min(1).max(8),
  /** Folder names under skills/. */
  skills: z.array(slug).max(20),
  /** Put on the bookshelf as this room's books, one file per language. */
  books: z.array(z.strictObject({
    id: slug,
    title: words(80),
    summary: words(300),
    files: z.strictObject({ 'zh-TW': book, 'zh-CN': book.optional(), ja: book.optional(), ko: book.optional(), en: book.optional() }),
  })).max(20),
  /** What a barista can say, ready to send. */
  prompts: z.array(z.strictObject({ id: slug, role: slug, title: words(40), text: words(1000) })).min(1).max(20),
  courses: z.array(file(/^courses\/[^/]+\.json$/, 'must be courses/<name>.json')).max(5),
  connections: z.array(z.discriminatedUnion('kind', [
    /** An MCP server the barista signs in to. They choose its tools; the cafe opens read-only ones. */
    z.strictObject({ kind: z.literal('mcp'), ...connection, url: link }),
    /** Something outside that tells the cafe when it happens, set up from a recipe. */
    z.strictObject({ kind: z.literal('event'), ...connection, recipe: z.union([
      z.string().regex(/^cafe:[a-z0-9-]+\.(?:json|js|sh|txt)$/, 'must be cafe:<file in recipes/automation>'),
      file(/^recipes\/[^/]+\.(?:json|js|sh|txt|md)$/, 'must be recipes/<name>'),
    ]) }),
  ])).max(8),
  /** A suggestion. Names are the cafe's own; a cafe skips a piece it does not know or the barista does not own. */
  look: z.strictObject({
    wall: slug.optional(),
    floor: slug.optional(),
    furniture: z.array(z.strictObject({
      kind: z.string().regex(/^[A-Za-z][A-Za-z0-9-]{0,39}$/), variant: z.string().regex(/^[a-z0-9-]{1,40}$/),
      x: z.number().min(-50).max(50), z: z.number().min(-50).max(50), turn: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
      wall: z.enum(['back', 'left']).optional(),
    })).max(60),
  }).optional(),
});
export type Room = z.infer<typeof roomSchema>;

const bytesOf = (text: string) => new TextEncoder().encode(text).length;
const alongside = /^(?:README|LICENSE|LICENCE|COPYING|NOTICE)(?:\.(?:md|txt))?$/i;

/** Reads a room's folder. `problems` is empty when a cafe could take it. */
export function readRoom(files: readonly RoomFile[]): { room: Room | null; problems: string[] } {
  const texts = new Map(files.map((entry) => [entry.path, entry.text])), manifest = texts.get('room.json');
  if (manifest === undefined) return { room: null, problems: ['There is no room.json here.'] };
  let value: unknown;
  try { value = JSON.parse(manifest); } catch { return { room: null, problems: ['room.json is not JSON.'] }; }
  const parsed = roomSchema.safeParse(value);
  if (!parsed.success) return { room: null, problems: parsed.error.issues.map((issue) => `room.json ${issue.path.map(String).join('.') || 'as a whole'}: ${issue.message}`) };
  return { room: parsed.data, problems: roomProblems(parsed.data, texts) };
}

function roomProblems(room: Room, texts: ReadonlyMap<string, string>): string[] {
  const problems: string[] = [];
  const named = new Set(['room.json']);
  const need = (path: string, from: string) => {
    named.add(path);
    const text = texts.get(path);
    if (text === undefined) problems.push(`${from} names ${path}, which is not here.`);
    else if (!text.trim()) problems.push(`${path} is empty.`);
    return text;
  };
  const once = (what: string, ids: readonly string[]) => {
    for (const id of new Set(ids.filter((entry, at) => ids.indexOf(entry) !== at))) problems.push(`The ${what} ${id} is there twice.`);
  };
  once('role', room.roles.map((role) => role.id));
  once('skill', room.skills);
  once('book', room.books.map((entry) => entry.id));
  once('prompt', room.prompts.map((prompt) => prompt.id));
  once('connection', room.connections.map((entry) => entry.id));

  for (const role of room.roles) for (const skill of role.skills) if (!room.skills.includes(skill)) problems.push(`The role ${role.id} uses the skill ${skill}, which the room does not bring.`);
  for (const prompt of room.prompts) if (!room.roles.some((role) => role.id === prompt.role)) problems.push(`The prompt ${prompt.id} is for the role ${prompt.role}, which the room does not have.`);

  for (const skill of room.skills) {
    const path = `skills/${skill}/SKILL.md`, text = need(path, 'The room');
    if (text === undefined) continue;
    if (bytesOf(text) > LIBRARY_SKILL_MAX) problems.push(`${path} is larger than ${LIBRARY_SKILL_MAX / 1024} KB.`);
    const head = parseSkillFrontmatter(text);
    if (!head) problems.push(`${path} needs front matter with a name of at most 64 characters and a description.`);
    else for (const field of ['allowed-tools', 'hooks']) if (field in head.fields) problems.push(`${path} sets ${field}. A room cannot give itself permissions.`);
  }
  for (const entry of room.books) for (const path of Object.values(entry.files)) if (path) {
    const text = need(path, `The book ${entry.id}`);
    if (text !== undefined && bytesOf(text) > LIBRARY_SKILL_MAX) problems.push(`${path} is larger than ${LIBRARY_SKILL_MAX / 1024} KB.`);
  }
  for (const path of room.courses) {
    const text = need(path, 'The room');
    if (text === undefined) continue;
    let value: unknown;
    try { value = JSON.parse(text); } catch { problems.push(`${path} is not JSON.`); continue; }
    const course = courseSchema.safeParse(value);
    if (course.success) problems.push(...courseProblems(course.data).map((problem) => `${path}: ${problem}`));
    else {
      // A long list of nonsense gives one issue an entry, and the first few say enough.
      const { issues } = course.error;
      problems.push(...issues.slice(0, 20).map((issue) => `${path} ${issue.path.map(String).join('.')}: ${issue.message}`));
      if (issues.length > 20) problems.push(`${path} has ${issues.length - 20} more problems.`);
    }
  }
  for (const entry of room.connections) if (entry.kind === 'event' && !entry.recipe.startsWith('cafe:')) need(entry.recipe, `The connection ${entry.id}`);

  // Whatever is left would reach a cafe without anyone having been told about it.
  for (const [path, text] of texts) {
    if (bytesOf(text) > PACK_FILE_MAX) problems.push(`${path} is larger than ${PACK_FILE_MAX / 1024} KB.`);
    if (named.has(path) || alongside.test(path)) continue;
    if (!room.skills.some((skill) => path.startsWith(`skills/${skill}/`))) problems.push(`${path} is not named in room.json.`);
    else if (!/\.(?:md|txt|json|csv)$/i.test(path) || text.startsWith('#!')) problems.push(`${path} is not a text file a room's skill may bring (.md, .txt, .json or .csv). A skill with scripts is listed on its own.`);
  }
  if (texts.size > PACK_FILES_MAX) problems.push(`The room holds ${texts.size} files; it may hold ${PACK_FILES_MAX}.`);
  if ([...texts.values()].reduce((sum, text) => sum + bytesOf(text), 0) > PACK_MAX_BYTES) problems.push(`The room holds more than ${PACK_MAX_BYTES / 1024 / 1024} MB of text.`);
  return problems;
}
