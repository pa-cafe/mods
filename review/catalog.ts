// What a cafe reads about data mods: the approved ones, and the ones no resident should read. Both change by pull request
// and reach every cafe without a release, as one file on the `listed` branch.

import { z } from 'zod';
import { listingSchema, type Listing } from './listing.ts';

const { id, repo, path, commit, summary } = listingSchema.shape;

export const stoppedSchema = z.strictObject({
  format: z.literal('pa-cafe-stopped'),
  version: z.literal(1),
  /** Also the file's name: `stopped/<id>.json`. */
  id,
  repo,
  /** The folder that is stopped, with everything in it; empty for the whole repo. */
  path,
  /** The commits that are stopped. Left out, every commit is. */
  commits: z.array(commit).min(1).max(100).optional(),
  /** Why, in one line. The barista reads it. */
  reason: summary,
});
export type Stopped = z.infer<typeof stoppedSchema>;

export interface Catalog { listings: Listing[]; stopped: Stopped[] }

/** Reads one stopped mod. `name` is its file name, which has to agree with its id. */
export function readStopped(name: string, text: string): { stopped: Stopped; problems: [] } | { stopped: null; problems: string[] } {
  let value: unknown;
  try { value = JSON.parse(text); } catch { return { stopped: null, problems: ['Is not JSON.'] }; }
  const parsed = stoppedSchema.safeParse(value);
  if (!parsed.success) return { stopped: null, problems: parsed.error.issues.map((issue) => `${issue.path.map(String).join('.') || 'The file'}: ${issue.message}`) };
  if (name !== `${parsed.data.id}.json`) return { stopped: null, problems: [`Must be named ${parsed.data.id}.json, after its id.`] };
  return { stopped: parsed.data, problems: [] };
}

/** What stops the mod at this place and commit, if anything does. GitHub does not tell upper case from lower in a repo's name. */
export const stoppedBy = (stopped: readonly Stopped[], mod: { repo: string; path: string; commit: string }) => stopped.find((entry) =>
  entry.repo.toLowerCase() === mod.repo.toLowerCase()
  && (entry.path === '' || mod.path === entry.path || mod.path.startsWith(`${entry.path}/`))
  && (!entry.commits || entry.commits.includes(mod.commit)));

export const writeCatalog = ({ listings, stopped }: Catalog) => `${JSON.stringify({ format: 'pa-cafe-catalog', version: 1, listings, stopped })}\n`;

/**
 * Reads the whole file, or answers null when it is not one. A cafe may be older than the file: a listing it does not know
 * how to read is left out, and so the mod counts as not reviewed there.
 */
export function readCatalog(text: string): Catalog | null {
  let value: unknown;
  try { value = JSON.parse(text); } catch { return null; }
  const file = z.object({ format: z.literal('pa-cafe-catalog'), version: z.literal(1), listings: z.array(z.unknown()), stopped: z.array(z.unknown()) }).safeParse(value);
  if (!file.success) return null;
  const known = <T>(schema: z.ZodType<T>, items: unknown[]) => items.flatMap((item) => { const parsed = schema.safeParse(item); return parsed.success ? [parsed.data] : []; });
  return { listings: known(listingSchema, file.data.listings), stopped: known(stoppedSchema, file.data.stopped) };
}
