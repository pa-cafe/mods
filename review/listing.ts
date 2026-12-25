// A listing is one small file in `listings/` that points at a data mod in its author's own repo, held at one commit. The
// mod itself is never copied here. Merging the pull request that adds the file is the approval, and it covers that commit
// only: a newer version of the mod is a new pull request.

import { z } from 'zod';
import { dataModKinds, type DataModKind } from './check.ts';

export const modGroups = ['room', 'look', 'game'] as const;
export type ModGroup = (typeof modGroups)[number];
/**
 * What people browse by. `kind` says which format the file is in and so which check it gets; the group follows from it
 * and is not written in the listing. A game is code, so no kind here leads to it.
 */
export const modGroupOf: Readonly<Record<DataModKind, ModGroup>> = { skill: 'room', recipe: 'room', course: 'room', room: 'room', character: 'look', 'look-pack': 'look' };

/** Words shown to people: one line, with nothing in it that cannot be seen. */
const line = (max: number) => z.string().min(1).max(max).refine((text) => text === text.trim() && !/[\p{Cc}\p{Zl}\p{Zp}\u200B\u202A-\u202E\u2060\u2066-\u2069\uFEFF]|[\u{E0000}-\u{E01EF}]/u.test(text), 'must be one line of visible text, with no space at either end');
const part = (text: string) => text !== '' && text !== '.' && text !== '..' && text.toLowerCase() !== '.git';

export const listingSchema = z.strictObject({
  format: z.literal('pa-cafe-listing'),
  version: z.literal(1),
  /** Also the file's name: `listings/<id>.json`. It stays the same when a new commit is listed. */
  id: z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/, 'must be 1 to 40 lowercase letters, digits or hyphens'),
  kind: z.enum(dataModKinds),
  /** `owner/name` on GitHub. */
  repo: z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/, 'must be owner/name on GitHub').refine((repo) => part(repo.split('/')[1] ?? ''), 'must be owner/name on GitHub'),
  /** The mod's folder or file in that repo; empty for the whole repo. */
  path: z.string().max(300).refine((path) => path === '' || /^[^\\\p{Cc}]+$/u.test(path) && path.split('/').every(part), 'must be a plain path inside the repo, with no slash at either end'),
  commit: z.string().regex(/^[0-9a-f]{40}$/, 'must be the full 40-character commit, not a branch or a tag'),
  title: line(80),
  summary: line(300),
  author: z.strictObject({ name: line(80), url: z.url({ protocol: /^https$/ }).max(300) }),
  license: line(80),
});
export type Listing = z.infer<typeof listingSchema>;

/** Reads one listing. `name` is its file name, which has to agree with its id. */
export function readListing(name: string, text: string): { listing: Listing; problems: [] } | { listing: null; problems: string[] } {
  let value: unknown;
  try { value = JSON.parse(text); } catch { return { listing: null, problems: ['Is not JSON.'] }; }
  const parsed = listingSchema.safeParse(value);
  if (!parsed.success) return { listing: null, problems: parsed.error.issues.map((issue) => `${issue.path.map(String).join('.') || 'The file'}: ${issue.message}`) };
  if (name !== `${parsed.data.id}.json`) return { listing: null, problems: [`Must be named ${parsed.data.id}.json, after its id.`] };
  return { listing: parsed.data, problems: [] };
}

/** The same mod listed twice, under two ids. */
export function repeatedListings(listings: readonly Listing[]): string[] {
  const seen = new Map<string, string>(), repeated: string[] = [];
  for (const { id, repo, path } of listings) {
    const key = `${repo.toLowerCase()}/${path}`, first = seen.get(key);
    if (first) repeated.push(`${id} lists the same mod as ${first}.`); else seen.set(key, id);
  }
  return repeated;
}
