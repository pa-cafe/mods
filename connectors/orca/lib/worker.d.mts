export function deactivate(): Promise<void>;
export default function activate(orca: Record<string, unknown>, testDeps?: {
  fetcher?: typeof fetch;
  createWebSocket?: (url: string, protocols?: string | string[]) => unknown;
  setTimer?: typeof setTimeout;
  clearTimer?: typeof clearTimeout;
  doneSettleMs?: number;
  retryDelaysMs?: number[];
  pairingPollMs?: number;
  syncIntervalMs?: number;
}): Promise<{ getState: () => Record<string, unknown>; deactivate: () => Promise<void> }>;
