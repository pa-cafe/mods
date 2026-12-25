import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import { reviewDataMod, type ModFile, type ReviewReport } from '../review/check.ts';
import { readListing, type Listing } from '../review/listing.ts';
import { item, printReport } from './review.ts';

const usage = `Usage: pa-cafe-mods listing <listings/id.json> [more files]

Fetches each listed mod at its commit and checks it the way its reviewer will. Exits 1 when something must be fixed.
`;
const MOD_FILES_MAX = 2000, MOD_BYTES_MAX = 32 * 1024 * 1024, FETCH_MS = 180_000;

const run = promisify(execFile);
const git = async (repo: string, ...args: string[]) => (await run('git', ['-C', repo, ...args], {
  encoding: 'buffer', maxBuffer: MOD_BYTES_MAX * 2, timeout: FETCH_MS, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_LITERAL_PATHSPECS: '1' },
})).stdout;

export class ListingError extends Error {}

/**
 * The mod's text files at the listed commit. Files are read out of git's own storage and never checked out, so a link, a
 * submodule or a filter in the author's repo does nothing here.
 */
export async function fetchMod(listing: Pick<Listing, 'repo' | 'path' | 'commit'>, url = `https://github.com/${listing.repo}.git`): Promise<{ files: ModFile[]; skipped: string[] }> {
  const home = await mkdtemp(join(tmpdir(), 'mod-listing-'));
  try {
    const history = join(home, 'history'), content = join(home, 'content');
    for (const repo of [history, content]) await run('git', ['init', '--quiet', '--bare', repo]);
    // GitHub answers for a commit that exists only in someone's fork as if it were in this repo. Its branches and tags do not.
    try { await git(history, 'fetch', '--quiet', '--no-tags', '--filter=tree:0', url, '+refs/heads/*:refs/heads/*', '+refs/tags/*:refs/tags/*'); }
    catch { throw new ListingError(`Could not read ${listing.repo}. Check that the repo is public.`); }
    const holders = await git(history, 'for-each-ref', '--count=1', '--contains', listing.commit).catch(() => null);
    if (!holders?.length) throw new ListingError(`No branch or tag of ${listing.repo} holds commit ${listing.commit}.`);
    try { await git(content, 'fetch', '--quiet', '--no-tags', '--depth=1', url, listing.commit); }
    catch { throw new ListingError(`Could not fetch commit ${listing.commit} of ${listing.repo}.`); }

    const listed = (await git(content, 'ls-tree', '-r', '-l', '-z', '--full-tree', listing.commit, ...(listing.path ? ['--', listing.path] : []))).toString('utf8').split('\0').filter(Boolean).map((entry) => {
      const tab = entry.indexOf('\t'), [mode, type, object, size] = entry.slice(0, tab).split(/ +/), path = entry.slice(tab + 1);
      return { mode, type, object, size: Number(size) || 0, path: path === listing.path ? basename(path) : listing.path ? path.slice(listing.path.length + 1) : path };
    });
    if (!listed.length) throw new ListingError(`Commit ${listing.commit} has nothing at ${listing.path || 'its root'}.`);
    const plain = listed.filter((entry) => entry.type === 'blob' && entry.mode !== '120000');
    if (plain.length > MOD_FILES_MAX) throw new ListingError(`Holds ${plain.length} files. Point path at the mod's own folder.`);
    if (plain.reduce((sum, entry) => sum + entry.size, 0) > MOD_BYTES_MAX) throw new ListingError(`Holds more than ${MOD_BYTES_MAX / 1024 / 1024} MB. Point path at the mod's own folder.`);

    const files: ModFile[] = [], skipped = listed.filter((entry) => !plain.includes(entry)).map((entry) => entry.path);
    for (const entry of plain) {
      const bytes = await git(content, 'cat-file', 'blob', entry.object);
      if (bytes.includes(0)) skipped.push(entry.path); else files.push({ path: entry.path, text: bytes.toString('utf8') });
    }
    return { files, skipped };
  } finally { await rm(home, { recursive: true, force: true }); }
}

/** Runs the command and answers its exit code: 0 clean, 1 something to fix, 2 not a command. */
export async function listing(paths: readonly string[], write: (text: string) => void = (text) => { process.stdout.write(text); }, fetch: (listing: Listing) => ReturnType<typeof fetchMod> = fetchMod): Promise<number> {
  if (!paths.length || paths.some((path) => path.startsWith('-'))) { write(usage); return 2; }
  let failed = false;
  for (const path of paths) {
    write(`\n${JSON.stringify(path)}\n`);
    const read = readListing(basename(path), await readFile(path, 'utf8'));
    if (!read.listing) { failed = true; write(`To fix (${read.problems.length})\n${read.problems.map(item).join('')}`); continue; }
    const { kind, repo, commit, path: folder } = read.listing;
    write(`${kind} · https://github.com/${repo}/tree/${commit}${folder ? `/${folder.split('/').map(encodeURIComponent).join('/')}` : ''}\n`);
    let report: ReviewReport, mod: Awaited<ReturnType<typeof fetchMod>>;
    try { mod = await fetch(read.listing); report = reviewDataMod(kind, mod.files); }
    catch (error) {
      if (!(error instanceof ListingError)) throw error;
      failed = true; write(`To fix (1)\n${item(error.message)}`); continue;
    }
    printReport(report, mod, write);
    if (report.problems.length) failed = true;
  }
  return failed ? 1 : 0;
}
