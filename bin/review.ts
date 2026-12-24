import { lstat, readFile, readdir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { dataModKinds, reviewDataMod, type DataModKind, type Finding, type ModFile } from '../review/check.ts';

const usage = `Usage: pa-cafe-mods review <${dataModKinds.join('|')}> <file or folder> [--json]

Checks a data mod the way its reviewer will. Exits 1 when something must be fixed.
`;

/** The text files under a path. Links are not followed, so a folder cannot bring in a file from outside itself. */
export async function readMod(path: string): Promise<{ files: ModFile[]; skipped: string[] }> {
  const files: ModFile[] = [], skipped: string[] = [];
  const read = async (at: string, name: string) => {
    const bytes = await readFile(at);
    if (bytes.includes(0)) skipped.push(name); else files.push({ path: name, text: bytes.toString('utf8') });
  };
  const walk = async (folder: string, under: string) => {
    for (const entry of (await readdir(folder, { withFileTypes: true })).sort((a, b) => a.name < b.name ? -1 : 1)) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const name = `${under}${entry.name}`;
      if (entry.isDirectory()) await walk(join(folder, entry.name), `${name}/`);
      else if (entry.isFile()) await read(join(folder, entry.name), name);
      else skipped.push(name);
    }
  };
  if ((await lstat(path)).isDirectory()) await walk(path, ''); else await read(path, basename(path));
  return { files, skipped };
}

const line = (finding: Finding) => `  ${finding.path || '.'}${finding.line ? `:${finding.line}` : ''}  ${finding.code}  ${finding.message}\n`;

/** Runs the command and answers its exit code: 0 clean, 1 something to fix, 2 not a command. */
export async function review(args: readonly string[], write: (text: string) => void = (text) => { process.stdout.write(text); }): Promise<number> {
  const [kind, path] = args.filter((arg) => !arg.startsWith('--'));
  if (!path || !dataModKinds.some((known) => known === kind)) { write(usage); return 2; }
  const { files, skipped } = await readMod(path);
  const report = reviewDataMod(kind as DataModKind, files);
  if (args.includes('--json')) write(`${JSON.stringify({ ...report, skipped })}\n`);
  else {
    write(`${files.length} text file(s) read${skipped.length ? `, ${skipped.length} not text and not read: ${skipped.slice(0, 10).join(', ')}` : ''}\n`);
    write(report.problems.length ? `\nTo fix (${report.problems.length})\n${report.problems.map(line).join('')}` : '\nNothing to fix.\n');
    if (report.look.length) write(`\nFor a person to read (${report.look.length})\n${report.look.map(line).join('')}`);
  }
  return report.problems.length ? 1 : 0;
}
