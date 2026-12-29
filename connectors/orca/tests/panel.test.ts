// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAFE_ORIGIN } from '../lib/protocol.mjs';
import activate, { deactivate } from '../lib/worker.mjs';

function createPanelHarness(options: {
  projects?: Array<{ id: string; name: string; kind?: 'git' | 'folder'; path: string; hostId?: string | null }>;
  withShell?: boolean;
  fetcher?: typeof fetch;
} = {}) {
  document.body.innerHTML = '<div id="app">Loading PA Cafe...</div>';

  const storageMap = new Map<string, unknown>();
  const secretsMap = new Map<string, string>();
  const settingsMap = new Map<string, unknown>([
    ['cafeUrl', DEFAULT_CAFE_ORIGIN],
    ['shareReplies', false],
  ]);
  const panelHandlers = new Map<string, (input?: unknown) => Promise<unknown> | unknown>();
  const panelListeners = new Map<string, Set<(payload: unknown) => void>>();
  const openedUrls: string[] = [];

  const orca: Record<string, unknown> = {
    api: { major: 1, minor: 10 },
    grantedCapabilities: ['agent:read', 'workspace:read', 'workspace:create', 'agent:launch', 'terminal:send', 'terminal:read', 'secrets:own', 'storage:own', 'settings:own', 'notifications:show', 'workspace:write'],
    log: () => undefined,
    events: { on: () => ({ dispose: () => undefined }) },
    commands: { register: () => ({ dispose: () => undefined }) },
    panels: {
      handle(name: string, fn: (input?: unknown) => unknown) {
        panelHandlers.set(name, fn);
        return { dispose: () => { panelHandlers.delete(name); } };
      },
      post(event: string, payload: unknown) {
        for (const fn of panelListeners.get(event) ?? []) fn(payload);
      },
    },
    storage: {
      get: async (key: string) => storageMap.get(key) ?? null,
      set: async (key: string, value: unknown) => { storageMap.set(key, value); },
      delete: async (key: string) => { storageMap.delete(key); },
      keys: async () => [...storageMap.keys()],
      onDidChange: () => ({ dispose: () => undefined }),
    },
    secrets: {
      get: async (key: string) => secretsMap.get(key) ?? null,
      set: async (key: string, value: string) => { secretsMap.set(key, value); },
      delete: async (key: string) => { secretsMap.delete(key); },
    },
    settings: {
      get: async (key?: string) => (key ? settingsMap.get(key) : Object.fromEntries(settingsMap.entries())),
      set: async (key: string, value: unknown) => { settingsMap.set(key, value); },
      onDidChange: () => ({ dispose: () => undefined }),
    },
    host: {
      has: () => true,
      call: async (method: string) => {
        if (method === 'statusBar.update') return { ok: true };
        if (method === 'project.list') {
          return { projects: options.projects ?? [{ id: 'proj-git', name: 'my-repo', kind: 'git', path: '/repo', hostId: null }] };
        }
        return {};
      },
    },
  };

  const windowOrca: Record<string, unknown> = {
    plugin: {
      request: async (name: string, input?: unknown) => {
        const handler = panelHandlers.get(name);
        if (!handler) throw new Error(`Unknown panel request: ${name}`);
        return handler(input);
      },
      on: (event: string, fn: (payload: unknown) => void) => {
        if (!panelListeners.has(event)) panelListeners.set(event, new Set());
        panelListeners.get(event)!.add(fn);
        return { dispose: () => { panelListeners.get(event)?.delete(fn); } };
      },
    },
  };
  if (options.withShell !== false) {
    windowOrca.shell = {
      openExternal: (url: string) => { openedUrls.push(url); },
    };
  }
  (window as unknown as { orca?: unknown }).orca = windowOrca;

  return { orca, secretsMap, openedUrls };
}

async function flushUi() {
  await Promise.resolve();
  await new Promise(resolve => setTimeout(resolve, 15));
}

beforeEach(() => {
  vi.resetModules();
});

afterEach(async () => {
  await deactivate();
  delete (window as unknown as { orca?: unknown }).orca;
  document.body.innerHTML = '';
});

describe('PA Cafe Orca sidebar panel', () => {
  it('preserves full panel state and displays pairing code + Open PA Cafe link after starting notify or desktop pairing', async () => {
    const fetcher = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === `${DEFAULT_CAFE_ORIGIN}/api/orca/link`) {
        return new Response(JSON.stringify({
          deviceCode: 'hd_notify',
          userCode: 'ABCD-1234',
          verificationUrl: `${DEFAULT_CAFE_ORIGIN}/?orca=ABCD-1234`,
          expiresAt: Date.now() + 60_000,
        }), { status: 201 });
      }
      if (url === `${DEFAULT_CAFE_ORIGIN}/api/orca/desktop/link`) {
        return new Response(JSON.stringify({
          deviceCode: 'hd_desktop',
          userCode: 'EFGH-5678',
          verificationUrl: `${DEFAULT_CAFE_ORIGIN}/?orcaDesktop=EFGH-5678`,
          expiresAt: Date.now() + 60_000,
        }), { status: 201 });
      }
      return new Response(JSON.stringify({ status: 'pending' }), { status: 200 });
    }) as typeof fetch;

    const harness = createPanelHarness({ fetcher });
    await activate(harness.orca, { fetcher, pairingPollMs: 60_000, syncIntervalMs: 0 });
    await import('../panel/panel.mjs');
    await flushUi();

    const notifyBtn = document.querySelector<HTMLButtonElement>('button[data-action="startNotifyPairing"]');
    expect(notifyBtn).not.toBeNull();
    notifyBtn!.click();
    await flushUi();

    expect(document.body.textContent).toContain('ABCD-1234');
    const notifyOpenBtn = document.querySelector<HTMLButtonElement>(`button[data-open-url="${DEFAULT_CAFE_ORIGIN}/?orca=ABCD-1234"]`);
    expect(notifyOpenBtn).not.toBeNull();

    const desktopBtn = document.querySelector<HTMLButtonElement>('button[data-action="startDesktopPairing"]');
    expect(desktopBtn).not.toBeNull();
    desktopBtn!.click();
    await flushUi();

    expect(document.body.textContent).toContain('EFGH-5678');
    expect(document.querySelector(`button[data-open-url="${DEFAULT_CAFE_ORIGIN}/?orcaDesktop=EFGH-5678"]`)).not.toBeNull();
  });

  it('does not crash when window.orca.shell is undefined (orca serve web preview) and excludes folder projects from allowlist UI', async () => {
    const fetcher = (async () => new Response(JSON.stringify({ pending: [], inputs: [] }), { status: 200 })) as typeof fetch;
    const harness = createPanelHarness({
      withShell: false,
      fetcher,
      projects: [
        { id: 'proj-folder', name: 'Notes Folder', kind: 'folder', path: '/notes', hostId: null },
        { id: 'proj-git', name: 'Git Repo', kind: 'git', path: '/repo', hostId: null },
      ],
    });
    harness.secretsMap.set(
      'pacafe.desktop.link',
      JSON.stringify({
        url: `${DEFAULT_CAFE_ORIGIN}/api/orca/desktop/device/11111111-1111-4111-8111-111111111111`,
        secret: `hdd_${'a'.repeat(43)}`,
        house: 'home',
        cafe: 'Cafe',
      }),
    );

    const worker = await activate(harness.orca, { fetcher, pairingPollMs: 60_000, syncIntervalMs: 0 });
    expect(worker.getState().dispatch).toMatchObject({
      projects: [{ id: 'proj-git', name: 'Git Repo' }],
    });

    await import('../panel/panel.mjs');
    await flushUi();

    expect(document.body.textContent).toContain('Git Repo');
    expect(document.body.textContent).not.toContain('Notes Folder');
    expect(document.querySelector('input[data-allow-project="proj-folder"]')).toBeNull();

    const notifyBtn = document.querySelector<HTMLButtonElement>('button[data-action="startNotifyPairing"]');
    expect(notifyBtn).not.toBeNull();
    notifyBtn!.click();
    await flushUi();

    const openBtn = document.querySelector<HTMLButtonElement>('button[data-open-url]');
    expect(openBtn).not.toBeNull();
    const winOpen = vi.spyOn(window, 'open').mockImplementation(() => null);
    try {
      expect(() => openBtn!.click()).not.toThrow();
    } finally {
      winOpen.mockRestore();
    }
  });
});
