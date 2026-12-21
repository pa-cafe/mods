import { chmodSync, copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const [, , targetDir, target] = process.argv;
const platform = process.platform, cpu = process.arch;
const suffix = platform === 'win32' ? '.exe' : '';
const abi = platform === 'linux' ? process.report.getReport().header.glibcVersionRuntime ? '-gnu' : '-musl' : platform === 'win32' ? '-msvc' : '';
const binary = createRequire(import.meta.url).resolve(`@tokscale/cli-${platform}-${cpu}${abi}`);
mkdirSync(targetDir, { recursive: true });
const dest = join(targetDir, 'tokscale' + (target ? '-' + target : '') + suffix);
copyFileSync(binary, dest);
chmodSync(dest, 0o755);
copyFileSync(new URL('Tokscale-LICENSE.txt', import.meta.url), join(targetDir, 'Tokscale-LICENSE.txt'));
