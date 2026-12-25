import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readStopped, stoppedBy, writeCatalog, type Catalog } from '../review/catalog.ts';
import { readListing, repeatedListings } from '../review/listing.ts';
import { item } from './review.ts';

/** Everything in `listings/` and `stopped/` under `home`, and what is wrong with it. */
export async function gather(home: string): Promise<{ catalog: Catalog; problems: string[] }> {
  const catalog: Catalog = { listings: [], stopped: [] }, problems: string[] = [];
  const files = async (folder: string) => (await readdir(join(home, folder))).filter((name) => name !== 'README.md').sort();
  for (const name of await files('listings')) {
    const read = readListing(name, await readFile(join(home, 'listings', name), 'utf8'));
    if (read.listing) catalog.listings.push(read.listing); else problems.push(...read.problems.map((problem) => `listings/${name}: ${problem}`));
  }
  for (const name of await files('stopped')) {
    const read = readStopped(name, await readFile(join(home, 'stopped', name), 'utf8'));
    if (read.stopped) catalog.stopped.push(read.stopped); else problems.push(...read.problems.map((problem) => `stopped/${name}: ${problem}`));
  }
  problems.push(...repeatedListings(catalog.listings));
  for (const listing of catalog.listings) {
    const by = stoppedBy(catalog.stopped, listing);
    if (by) problems.push(`listings/${listing.id}.json lists a mod that stopped/${by.id}.json stops.`);
  }
  return { catalog, problems };
}

/** Writes the file cafes read. Exits 1, with nothing written, when something in it must be fixed. */
export async function catalog(home: string, write: (text: string) => void = (text) => { process.stdout.write(text); }, complain: (text: string) => void = (text) => { process.stderr.write(text); }): Promise<number> {
  const { catalog: found, problems } = await gather(home);
  if (problems.length) { complain(problems.map(item).join('')); return 1; }
  write(writeCatalog(found)); return 0;
}
