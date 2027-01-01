export function createDispatcher(options: {
  getConnection: () => Promise<{ url: string; secret: string; house?: string; cafe?: string; deviceId?: string } | null>;
  onRevoked?: (reason: string) => Promise<void> | void;
  storageGet: (key: string) => Promise<unknown>;
  storageSet: (key: string, value: unknown) => Promise<unknown>;
  hostCall: (method: string, params?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  grantedCapabilities?: () => readonly string[];
  isShareRepliesEnabled?: () => boolean;
  fetcher?: typeof fetch;
  createWebSocket?: (url: string, protocols?: string | string[]) => unknown;
  now?: () => number;
  setTimer?: typeof setTimeout;
  clearTimer?: typeof clearTimeout;
  syncIntervalMs?: number;
  onStateChanged?: () => void;
  log?: (message: string) => void;
}): {
  init: () => Promise<void>;
  start: () => Promise<void>;
  dispose: () => void;
  syncNow: () => Promise<unknown>;
  refreshProjects: () => Promise<unknown[]>;
  setAllowlist: (entries: unknown[]) => Promise<unknown[]>;
  onAgentStatusChanged: (event: unknown) => Promise<boolean>;
  disconnect: () => Promise<void>;
  state: () => Record<string, unknown>;
};
