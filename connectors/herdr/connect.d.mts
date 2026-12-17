// Types for connect.mjs (plain JavaScript, see link.d.mts).
export type ExecFileRunner = (
  command: string,
  args: string[],
  options: { shell: false },
  callback: () => void,
) => unknown;

export type OpenBrowserOptions = {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  runner?: ExecFileRunner;
};

export function validateOrigin(input: string | URL): URL;
export function validateVerificationUrl(rawUrl: unknown, originInput: string | URL, userCode?: unknown): string;
export function browserLaunchCommand(url: string | URL, platform?: NodeJS.Platform): [string, string[]];
export function openBrowser(url: string | URL, options?: OpenBrowserOptions): boolean;
export function connect(env?: NodeJS.ProcessEnv): Promise<boolean>;
