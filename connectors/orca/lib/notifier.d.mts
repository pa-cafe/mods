export function createStatusNotifier(options: {
  getConnection: () => Promise<{ url: string; secret: string; house?: string } | null>;
  listAgents: (params?: { workspaceId?: string }) => Promise<{ agents: Array<{ terminalId: string | null; title: string | null; agent: string | null; state: string; stateStartedAt: number; sessionId?: string | null }> }>;
  storageGet: (key: string) => Promise<unknown>;
  storageSet: (key: string, value: unknown) => Promise<unknown>;
  fetcher?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  setTimer?: typeof setTimeout;
  clearTimer?: typeof clearTimeout;
  doneSettleMs?: number;
  retryDelaysMs?: number[];
  onSent?: (info: unknown) => void;
  onError?: (err: unknown) => void;
}): {
  handleEvent: (event: unknown) => Promise<{ sent: boolean; status?: string; reason?: string; webhookId?: string }>;
  reset: () => void;
  dispose: () => void;
};
