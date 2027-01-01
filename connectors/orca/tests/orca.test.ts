import { describe, expect, it } from 'vitest';
import { verifyStandardWebhook } from '../../standard-webhooks.ts';
import manifest from '../orca-plugin.json' with { type: 'json' };
import {
  ALLOWLIST_STORAGE_KEY,
  DEFAULT_CAFE_ORIGIN,
  DESKTOP_SECRET_KEY,
  NOTIFY_SECRET_KEY,
  ORCA_DISCONNECT_BODY,
  SENT_EVENTS_STORAGE_KEY,
  SESSIONS_STORAGE_KEY,
  createDeviceKeypair,
  deterministicProfileId,
  redactCredentials,
  unsealHandover,
  validateCafeOrigin,
  validateDesktopDeviceUrl,
  validateWebhookUrl,
} from '../lib/protocol.mjs';
import { createStatusNotifier } from '../lib/notifier.mjs';
import activate, { deactivate } from '../lib/worker.mjs';

const INFO = new TextEncoder().encode('pa-cafe herdr link v1');

async function sealTestHandover(devicePublicKey: string, payload: Record<string, unknown>) {
  const peer = await crypto.subtle.importKey(
    'raw',
    Uint8Array.from(Buffer.from(devicePublicKey, 'base64url')),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: peer }, eph.privateKey, 256);
  const hkdf = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: INFO },
    hkdf,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt'],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: INFO },
    key,
    new TextEncoder().encode(JSON.stringify(payload)),
  );
  return {
    v: 1,
    epk: Buffer.from(await crypto.subtle.exportKey('raw', eph.publicKey) as ArrayBuffer).toString('base64url'),
    iv: Buffer.from(iv).toString('base64url'),
    ct: Buffer.from(ct).toString('base64url'),
  };
}

function createFakeOrca(options: {
  settings?: Record<string, unknown>;
  secrets?: Record<string, string>;
  storage?: Record<string, unknown>;
  agentsByWorkspace?: Record<string, unknown[]>;
  projects?: Array<{ id: string; name: string; kind?: 'git' | 'folder'; path: string; hostId?: string | null }>;
  onWorkspaceCreate?: (params: Record<string, unknown>) => Promise<Record<string, unknown>> | Record<string, unknown>;
  onAgentLaunch?: (params: Record<string, unknown>) => Promise<Record<string, unknown>> | Record<string, unknown>;
  onTerminalSendText?: (params: Record<string, unknown>) => Promise<Record<string, unknown>> | Record<string, unknown>;
  onTerminalRead?: (params: Record<string, unknown>) => Promise<Record<string, unknown>> | Record<string, unknown>;
  onWorkspaceOpen?: (params: Record<string, unknown>) => Promise<Record<string, unknown>> | Record<string, unknown>;
  grantedCapabilities?: string[];
} = {}) {
  const ALLOWED_STATUS_TONES = new Set(['neutral', 'accent', 'success', 'warning', 'danger']);
  const ALLOWED_STATUS_KEYS = new Set(['id', 'text', 'icon', 'tone', 'tooltip', 'visible']);
  const storageMap = new Map<string, unknown>(Object.entries(options.storage ?? {}));
  const secretsMap = new Map<string, string>(Object.entries(options.secrets ?? {}));
  const settingsMap = new Map<string, unknown>(
    Object.entries({ cafeUrl: 'https://pacafe.dnplus.dev', shareReplies: false, ...(options.settings ?? {}) }),
  );
  const eventHandlers = new Map<string, Set<(payload: unknown) => Promise<void> | void>>();
  const commands = new Map<string, (args?: unknown) => unknown>();
  const panelHandlers = new Map<string, (input?: unknown) => unknown>();
  const panelPosts: Array<{ event: string; payload: unknown }> = [];
  const hostCalls: Array<{ method: string; params: unknown }> = [];
  const notifications: unknown[] = [];
  const statusUpdates: Array<Record<string, unknown>> = [];
  const invalidStatusUpdates: Array<{ params: Record<string, unknown>; reason: string }> = [];
  const settingsListeners = new Set<(change: { key: string }) => void>();

  const orca = {
    api: { major: 1, minor: 10 },
    grantedCapabilities: options.grantedCapabilities ?? manifest.capabilities.map(c => c.kind),
    logs: [] as string[],
    log(msg: string) { this.logs.push(msg); },
    events: {
      on(event: string, fn: (payload: unknown) => Promise<void> | void) {
        if (!eventHandlers.has(event)) eventHandlers.set(event, new Set());
        eventHandlers.get(event)!.add(fn);
        return { dispose: () => { eventHandlers.get(event)?.delete(fn); } };
      },
    },
    commands: {
      register(id: string, fn: (args?: unknown) => unknown) {
        commands.set(id, fn);
        return { dispose: () => { commands.delete(id); } };
      },
    },
    panels: {
      handle(name: string, fn: (input?: unknown) => unknown) {
        panelHandlers.set(name, fn);
        return { dispose: () => { panelHandlers.delete(name); } };
      },
      post(event: string, payload: unknown) {
        panelPosts.push({ event, payload });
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
      set: async (key: string, value: unknown) => {
        settingsMap.set(key, value);
        for (const listener of settingsListeners) listener({ key });
      },
      onDidChange: (listener: (change: { key: string }) => void) => {
        settingsListeners.add(listener);
        return { dispose: () => { settingsListeners.delete(listener); } };
      },
    },
    host: {
      has: () => true,
      call: async (method: string, params: Record<string, unknown> = {}) => {
        hostCalls.push({ method, params });
        switch (method) {
          case 'statusBar.update': {
            const unknownKey = Object.keys(params).find(k => !ALLOWED_STATUS_KEYS.has(k));
            if (unknownKey) {
              invalidStatusUpdates.push({ params, reason: `Unknown key: ${unknownKey}` });
              throw new Error(`Invalid statusBar.update key: ${unknownKey}`);
            }
            if (params.tone !== undefined && !ALLOWED_STATUS_TONES.has(String(params.tone))) {
              invalidStatusUpdates.push({ params, reason: `Invalid tone: ${String(params.tone)}` });
              throw new Error(`Invalid statusBar.update tone: ${String(params.tone)}`);
            }
            statusUpdates.push(params);
            return { ok: true };
          }
          case 'notifications.show': notifications.push(params); return { delivered: true };
          case 'project.list': return { projects: options.projects ?? [{ id: 'proj-1', name: 'my-repo', path: '/repo', hostId: null }] };
          case 'agents.list': {
            const wsId = String(params.workspaceId ?? 'default');
            return { agents: options.agentsByWorkspace?.[wsId] ?? options.agentsByWorkspace?.default ?? [] };
          }
          case 'workspace.create':
            return options.onWorkspaceCreate ? options.onWorkspaceCreate(params) : { workspaceId: 'wt-new', terminalId: 'term-new' };
          case 'agent.launch':
            return options.onAgentLaunch ? options.onAgentLaunch(params) : { terminalId: 'term-existing' };
          case 'terminal.sendText':
            return options.onTerminalSendText ? options.onTerminalSendText(params) : { accepted: true };
          case 'terminal.read':
            return options.onTerminalRead ? options.onTerminalRead(params) : { lines: ['Done!'], truncated: false };
          case 'workspace.open':
            return options.onWorkspaceOpen ? options.onWorkspaceOpen(params) : { opened: true };
          default:
            throw new Error(`Unexpected host call: ${method}`);
        }
      },
    },
  };

  return {
    orca,
    storageMap,
    secretsMap,
    settingsMap,
    hostCalls,
    statusUpdates,
    invalidStatusUpdates,
    panelPosts,
    notifications,
    emitAgentStatus: async (payload: unknown) => {
      for (const fn of eventHandlers.get('agent.status.changed') ?? []) {
        await fn(payload);
      }
    },
    invokeCommand: async (id: string, args?: unknown) => commands.get(id)?.(args),
    callPanel: async (name: string, input?: unknown) => panelHandlers.get(name)?.(input),
  };
}

function createMockWebSocketFactory() {
  const sockets: Array<{
    url: string;
    protocols: unknown;
    readyState: number;
    closedCode?: number;
    emitOpen: () => void;
    emitMessage: (data: string) => void;
    emitClose: (code: number) => void;
  }> = [];

  const createWebSocket = (url: string, protocols: unknown) => {
    const listeners = new Map<string, Set<(event: Record<string, unknown>) => void>>();
    const sock = {
      url,
      protocols,
      readyState: 0,
      closedCode: undefined as number | undefined,
      addEventListener(type: string, fn: (event: Record<string, unknown>) => void) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      close(code = 1000) {
        this.readyState = 3;
        this.closedCode = code;
      },
      emitOpen() {
        this.readyState = 1;
        for (const fn of listeners.get('open') ?? []) fn({});
      },
      emitMessage(data: string) {
        for (const fn of listeners.get('message') ?? []) fn({ data });
      },
      emitClose(code: number) {
        this.readyState = 3;
        this.closedCode = code;
        for (const fn of listeners.get('close') ?? []) fn({ code });
      },
    };
    sockets.push(sock);
    return sock;
  };

  return { createWebSocket, sockets };
}

describe('PA Cafe Orca plugin manifest & protocol', () => {
  it('declares valid Orca manifest v2 metadata, capabilities, settings, and keepalive status bar', () => {
    expect(manifest.manifestVersion).toBe(2);
    expect(manifest.execution).toBe('trusted-worker');
    expect(manifest.pluginApi).toBe(1);
    expect(manifest.id).toBe('pa-cafe');
    expect(manifest.engines.orca).toBe('>=1.4.326');
    expect(manifest).not.toHaveProperty('publisher');
    expect(manifest.contributes.events).toEqual([{ on: 'agent.status.changed' }]);
    expect(manifest.contributes.statusBarItems.length).toBeGreaterThan(0);

    const caps = new Set(manifest.capabilities.map(item => item.kind));
    for (const required of [
      'agent:read',
      'workspace:read',
      'workspace:create',
      'agent:launch',
      'terminal:send',
      'terminal:read',
      'secrets:own',
      'storage:own',
      'settings:own',
    ]) {
      expect(caps.has(required)).toBe(true);
    }
    const replySetting = manifest.contributes.settings.find(item => item.key === 'shareReplies');
    expect(replySetting?.type).toBe('boolean');
    expect(replySetting?.default).toBe(false);
  });

  it('validates URLs, unseals ECDH P-256 handovers, and redacts credentials cleanly', async () => {
    expect(validateCafeOrigin('https://pacafe.dnplus.dev/')).toBe('https://pacafe.dnplus.dev');
    expect(validateCafeOrigin('http://127.0.0.1:8787')).toBe('http://127.0.0.1:8787');
    expect(() => validateCafeOrigin('http://evil.example.com')).toThrow();
    expect(validateWebhookUrl('https://pacafe.dnplus.dev/api/inbound/home/src-1')).toBe('https://pacafe.dnplus.dev/api/inbound/home/src-1');
    expect(validateDesktopDeviceUrl('https://pacafe.dnplus.dev/api/orca/desktop/device/11111111-1111-4111-8111-111111111111').deviceId)
      .toBe('11111111-1111-4111-8111-111111111111');

    const { privateKey, publicKey } = await createDeviceKeypair();
    const sealed = await sealTestHandover(publicKey, {
      url: 'https://pacafe.dnplus.dev/api/inbound/home/src-1',
      secret: 'whsec_testsecret',
      house: 'home',
      cafe: 'My Cafe',
    });
    const opened = await unsealHandover(privateKey, sealed);
    expect(opened.secret).toBe('whsec_testsecret');
    expect(redactCredentials(`tok=${'hdd_' + 'a'.repeat(43)} ok`, ['customsecret123'])).toBe('tok=[redacted] ok');
  });
});

describe('Phase 1: pairing, privacy-minimal status notifications, retry, disconnect, and restart recovery', () => {
  it('pairs via ECDH device code, stores secret in orca.secrets, and disconnects via signed DELETE', async () => {
    const fake = createFakeOrca();
    const rawSecret = Buffer.from('0123456789abcdef0123456789abcdef').toString('base64');
    const whsec = `whsec_${rawSecret}`;
    const calls: Array<{ url: string; method: string; body: string; headers: Headers }> = [];
    let pollStage = 0;

    const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? init.body : '';
      const headers = new Headers(init?.headers);
      calls.push({ url, method, body, headers });

      if (url === `${DEFAULT_CAFE_ORIGIN}/api/orca/link`) {
        return new Response(JSON.stringify({ deviceCode: 'hd_code', userCode: 'ABCD-EFGH', verificationUrl: `${DEFAULT_CAFE_ORIGIN}/?orca=ABCD-EFGH`, expiresAt: Date.now() + 60_000 }), { status: 201 });
      }
      if (url === `${DEFAULT_CAFE_ORIGIN}/api/orca/link/poll`) {
        const req = JSON.parse(body);
        expect(req.deviceCode).toBe('hd_code');
        pollStage += 1;
        if (pollStage === 1) return new Response(JSON.stringify({ status: 'pending' }), { status: 200 });
        const startReq = JSON.parse(calls[0].body);
        const sealed = await sealTestHandover(startReq.publicKey, {
          url: `${DEFAULT_CAFE_ORIGIN}/api/inbound/home/src-orca`,
          secret: whsec,
          house: 'home',
          cafe: 'Blue Bottle',
        });
        return new Response(JSON.stringify({ status: 'approved', sealed }), { status: 200 });
      }
      if (method === 'DELETE' && url === `${DEFAULT_CAFE_ORIGIN}/api/inbound/home/src-orca`) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      throw new Error(`Unexpected fetch ${method} ${url}`);
    }) as typeof fetch;

    const worker = await activate(fake.orca, { fetcher, pairingPollMs: 5, doneSettleMs: 5, retryDelaysMs: [] });
    const started = await fake.invokeCommand('pacafe.connectNotify', { label: 'Mac Studio' });
    expect(started).toMatchObject({ userCode: 'ABCD-EFGH', verificationUrl: `${DEFAULT_CAFE_ORIGIN}/?orca=ABCD-EFGH` });

    await new Promise(resolve => setTimeout(resolve, 60));
    expect(worker.getState()).toMatchObject({ notify: { connected: true, house: 'home', cafe: 'Blue Bottle' } });
    expect(fake.invalidStatusUpdates).toEqual([]);
    expect(fake.statusUpdates.some(u => u.tone === 'success' && String(u.text).includes('Notify'))).toBe(true);
    expect(fake.secretsMap.get(NOTIFY_SECRET_KEY)).toContain('src-orca');

    await fake.invokeCommand('pacafe.disconnectNotify');
    const del = calls.find(c => c.method === 'DELETE');
    expect(del).toBeDefined();
    expect(del!.body).toBe(ORCA_DISCONNECT_BODY);
    expect(await verifyStandardWebhook([Uint8Array.from(Buffer.from(rawSecret, 'base64'))], del!.headers.get('webhook-id')!, del!.headers.get('webhook-timestamp')!, del!.body, del!.headers.get('webhook-signature')!)).toBe(true);
    expect(fake.secretsMap.has(NOTIFY_SECRET_KEY)).toBe(false);
    expect(fake.storageMap.has(SENT_EVENTS_STORAGE_KEY)).toBe(false);
    await deactivate();
  });

  it('sends privacy-minimal done/blocked events, re-checks done after delay, retries with same webhook-id, and deduplicates repeats', async () => {
    const rawKey = Uint8Array.from(Buffer.from('fedcba9876543210fedcba9876543210'));
    const secret = `whsec_${Buffer.from(rawKey).toString('base64')}`;
    const deliveries: Array<{ id: string; body: Record<string, unknown> }> = [];
    let attempt = 0;

    let agentState = { terminalId: 'term-1', title: 'Secret PR #99 Work', agent: 'codex', state: 'done', stateStartedAt: 1000, sessionId: 'sess-1' };
    const storage = new Map<string, unknown>();

    const notifier = createStatusNotifier({
      getConnection: async () => ({ url: 'https://pacafe.dnplus.dev/api/inbound/home/src-1', secret, house: 'home' }),
      listAgents: async () => ({ agents: [agentState] }),
      storageGet: async k => storage.get(k) ?? null,
      storageSet: async (k, v) => { storage.set(k, v); },
      doneSettleMs: 15,
      retryDelaysMs: [1],
      sleep: async () => undefined,
      fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        attempt += 1;
        if (attempt === 1) return new Response('busy', { status: 503 });
        const headers = new Headers(init?.headers);
        const body = JSON.parse(String(init?.body));
        deliveries.push({ id: headers.get('webhook-id')!, body });
        const ok = await verifyStandardWebhook([rawKey], headers.get('webhook-id')!, headers.get('webhook-timestamp')!, String(init?.body), headers.get('webhook-signature')!);
        expect(ok).toBe(true);
        return new Response(JSON.stringify({ ok: true }), { status: 202 });
      }) as typeof fetch,
    });

    // 1) Transient retry keeps same webhook-id and omits title/prompt/output
    const firstDone = await notifier.handleEvent({
      workspaceId: 'wt-internal',
      workspaceListId: 'ws-list-1',
      paneKey: 'tab-1:leaf-1',
      title: 'TOP SECRET TITLE DO NOT LEAK',
      state: 'done',
      receivedAt: 1000,
      mainAgent: { state: 'done', outcome: 'success', stateStartedAt: 1000 },
      sessionId: 'sess-1',
    });
    expect(firstDone.sent).toBe(true);
    expect(attempt).toBe(2);
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0].body).toEqual({
      event: 'pane.agent_status_changed',
      data: { pane_id: 'term-1', workspace_id: 'ws-list-1', agent_status: 'done', agent: 'codex' },
    });
    expect(JSON.stringify(deliveries[0].body)).not.toContain('TOP SECRET');
    expect(JSON.stringify(deliveries[0].body)).not.toContain('Secret PR');

    // 2) Duplicate completion for same stateStartedAt is suppressed
    const dupDone = await notifier.handleEvent({
      workspaceId: 'wt-internal',
      workspaceListId: 'ws-list-1',
      paneKey: 'tab-1:leaf-1',
      state: 'done',
      receivedAt: 1050,
      mainAgent: { state: 'done', outcome: 'success', stateStartedAt: 1000 },
      sessionId: 'sess-1',
    });
    expect(dupDone).toMatchObject({ sent: false, reason: 'duplicate' });
    expect(deliveries).toHaveLength(1);

    // 3) Agent resumes working before 15ms settle -> aborted!
    const abortedPromise = notifier.handleEvent({
      workspaceId: 'wt-internal',
      workspaceListId: 'ws-list-2',
      paneKey: 'tab-2:leaf-1',
      state: 'done',
      receivedAt: 2000,
      mainAgent: { state: 'done', outcome: 'success', stateStartedAt: 2000 },
      sessionId: 'sess-2',
    });
    await new Promise(resolve => setTimeout(resolve, 4));
    await notifier.handleEvent({
      workspaceId: 'wt-internal',
      workspaceListId: 'ws-list-2',
      paneKey: 'tab-2:leaf-1',
      state: 'working',
      receivedAt: 2005,
      sessionId: 'sess-2',
    });
    const aborted = await abortedPromise;
    expect(aborted.sent).toBe(false);
    expect(deliveries).toHaveLength(1);

    // 4) Waiting maps to blocked and falls back to paneKey when terminalId absent
    agentState = { terminalId: null as unknown as string, title: 'Wait', agent: 'claude', state: 'waiting', stateStartedAt: 3000, sessionId: 'sess-3' };
    const blockedRes = await notifier.handleEvent({
      workspaceId: 'wt-only-id',
      paneKey: 'tab-9:leaf-9',
      state: 'waiting',
      receivedAt: 3000,
      sessionId: 'sess-3',
    });
    expect(blockedRes.sent).toBe(true);
    expect(deliveries[1].body).toEqual({
      event: 'pane.agent_status_changed',
      data: { pane_id: 'tab-9:leaf-9', workspace_id: 'wt-only-id', agent_status: 'blocked', agent: 'claude' },
    });
  });

  it('recovers webhook secrets and event subscriptions automatically on restart', async () => {
    const rawKey = Uint8Array.from(Buffer.from('00112233445566778899aabbccddeeff'));
    const secret = `whsec_${Buffer.from(rawKey).toString('base64')}`;
    const received: unknown[] = [];

    const fake = createFakeOrca({
      secrets: {
        [NOTIFY_SECRET_KEY]: JSON.stringify({ url: 'https://pacafe.dnplus.dev/api/inbound/home/src-restored', secret, house: 'home', cafe: 'Cafe' }),
      },
      agentsByWorkspace: {
        'ws-1': [{ terminalId: 'term-r', title: 'work', agent: 'claude', state: 'blocked', stateStartedAt: 5000, sessionId: 'sess-r' }],
      },
    });

    await activate(fake.orca, {
      doneSettleMs: 0,
      fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        received.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ ok: true }), { status: 202 });
      }) as typeof fetch,
    });
    await fake.emitAgentStatus({ workspaceId: 'ws-1', paneKey: 'pane-r', state: 'blocked', receivedAt: 5000, sessionId: 'sess-r' });
    expect(received).toHaveLength(1);
    await deactivate();
  });
});

describe('Phase 2: remote dispatch, allowlist, outcomes, follow-ups, consent-gated terminal.read, and revocation', () => {
  it('enforces project+agent allowlist, launches via workspace.create, maps outcomes, delivers follow-ups, and blocks terminal.read without consent', async () => {
    const deviceId = '22222222-2222-4222-8222-222222222222';
    const deviceUrl = `https://pacafe.dnplus.dev/api/orca/desktop/device/${deviceId}`;
    const allowedProfileId = deterministicProfileId('proj-1', null, 'codex');
    const blockedProfileId = deterministicProfileId('proj-secret', null, 'claude');
    const taskId = '33333333-3333-4333-8333-333333333333';
    const inputId = '44444444-4444-4444-8444-444444444444';

    const syncBodies: Array<Record<string, unknown>> = [];
    const deviceOps: Array<Record<string, unknown>> = [];
    let pendingTasks: Array<{ task: string; profile: string }> = [
      { task: '99999999-9999-4999-8999-999999999999', profile: blockedProfileId },
      { task: taskId, profile: allowedProfileId },
    ];
    let pendingInputs: Array<{ task: string; session: string; terminal: string; id: string }> = [];
    let claimedSession = '';

    const fake = createFakeOrca({
      settings: { shareReplies: false },
      secrets: {
        [DESKTOP_SECRET_KEY]: JSON.stringify({ url: deviceUrl, deviceId, secret: `hdd_${'x'.repeat(43)}`, house: 'home', cafe: 'Cafe' }),
      },
      storage: {
        [ALLOWLIST_STORAGE_KEY]: [{ id: allowedProfileId, projectId: 'proj-1', projectName: 'my-repo', agent: 'codex', enabled: true }],
      },
      onWorkspaceCreate: async params => {
        expect(params).toMatchObject({ projectId: 'proj-1', agent: 'codex', prompt: 'Fix failing login test', open: false });
        return { workspaceId: 'wt-task-1', terminalId: 'term-task-1' };
      },
    });
    const wsMock = createMockWebSocketFactory();

    const worker = await activate(fake.orca, {
      syncIntervalMs: 0,
      doneSettleMs: 5,
      retryDelaysMs: [],
      createWebSocket: wsMock.createWebSocket,
      fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body));
        deviceOps.push(body);
        if (body.op === 'sync') {
          syncBodies.push(body);
          return new Response(JSON.stringify({
            pending: pendingTasks,
            inputs: pendingInputs,
          }), { status: 200 });
        }
        if (body.op === 'claim') {
          expect(body.profile).toBe(allowedProfileId);
          expect(body.shareReplies).toBeUndefined();
          claimedSession = body.session;
          pendingTasks = [];
          return new Response(JSON.stringify({ task: taskId, profile: allowedProfileId, prompt: 'Fix failing login test' }), { status: 200 });
        }
        if (body.op === 'take') {
          pendingInputs = [];
          return new Response(JSON.stringify({ text: 'Also update README', remaining: 5000 }), { status: 200 });
        }
        if (body.op === 'check' || body.op === 'result' || body.op === 'disconnect') {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        throw new Error(`Unexpected op: ${body.op}`);
      }) as typeof fetch,
    });

    await new Promise(resolve => setTimeout(resolve, 20));
    expect(syncBodies[0].profiles).toHaveLength(1);
    expect(deviceOps.some(op => op.op === 'claim' && op.task === '99999999-9999-4999-8999-999999999999')).toBe(false);
    expect(claimedSession).not.toBe('');

    // Agent finishes turn successfully -> turn-finished, AND terminal.read is NEVER called while shareReplies=false
    await fake.emitAgentStatus({
      workspaceId: 'wt-task-1',
      paneKey: 'pane-t1',
      state: 'done',
      receivedAt: 4000,
      mainAgent: { state: 'done', outcome: 'success', stateStartedAt: 4000 },
    });
    await new Promise(resolve => setTimeout(resolve, 20));
    const afterDone = syncBodies.at(-1) as { reports: Array<Record<string, unknown>> };
    expect(afterDone.reports[0]).toMatchObject({ task: taskId, status: 'turn-finished', terminal: 'term-task-1', canSend: true });
    expect(fake.hostCalls.some(c => c.method === 'terminal.read')).toBe(false);

    // Server sends wake WS ping to deliver follow-up text
    pendingInputs = [{ task: taskId, session: claimedSession, terminal: 'term-task-1', id: inputId }];
    wsMock.sockets[0].emitOpen();
    wsMock.sockets[0].emitMessage('wake');
    await new Promise(resolve => setTimeout(resolve, 30));

    expect(fake.hostCalls.some(c => c.method === 'terminal.sendText' && (c.params as { text: string }).text === 'Also update README')).toBe(true);
    expect(deviceOps.some(op => op.op === 'result' && op.outcome === 'sent')).toBe(true);

    // Agent fails -> agent-error; another event cancelled -> ended
    await fake.emitAgentStatus({
      workspaceId: 'wt-task-1',
      paneKey: 'pane-t1',
      state: 'done',
      receivedAt: 5000,
      mainAgent: { state: 'done', outcome: 'failure', stateStartedAt: 5000 },
    });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect((syncBodies.at(-1) as { reports: Array<Record<string, unknown>> }).reports[0]).toMatchObject({ status: 'agent-error', detail: 'Agent failed' });
    expect(worker.getState().dispatch).toBeDefined();
    await deactivate();
  });

  it('focuses workspace before retrying terminal.sendText when out of active worktree, uploads reply only with consent, and halts on revocation', async () => {
    const deviceId = '55555555-5555-4555-8555-555555555555';
    const deviceUrl = `https://pacafe.dnplus.dev/api/orca/desktop/device/${deviceId}`;
    const profileId = deterministicProfileId('proj-2', 'ssh:box', 'claude');
    const taskId = '66666666-6666-4666-8666-666666666666';
    const sessionId = '77777777-7777-4777-8777-777777777777';
    const replyText = 'Implemented fix cleanly.';
    const postedReplies: Array<Record<string, unknown>> = [];
    let sendCalls = 0;

    const fake = createFakeOrca({
      settings: { shareReplies: true },
      secrets: {
        [DESKTOP_SECRET_KEY]: JSON.stringify({ url: deviceUrl, deviceId, secret: `hdd_${'y'.repeat(43)}`, house: 'home', cafe: 'Cafe' }),
      },
      storage: {
        [ALLOWLIST_STORAGE_KEY]: [{ id: profileId, projectId: 'proj-2', projectName: 'remote-repo', hostId: 'ssh:box', agent: 'claude', enabled: true }],
        [SESSIONS_STORAGE_KEY]: [{
          task: taskId, id: sessionId, profile: profileId, projectId: 'proj-2', hostId: 'ssh:box', agent: 'claude',
          workspaceId: 'wt-remote', terminalId: 'term-remote', shareReplies: true, status: 'turn-finished', turn: 1, replyUploadedTurn: 0,
        }],
      },
      onTerminalRead: () => ({ lines: ['\u001b[32m' + replyText + '\u001b[0m'], truncated: false }),
      onTerminalSendText: () => {
        sendCalls += 1;
        if (sendCalls === 1) throw new Error('terminal is outside the active worktree');
        return { accepted: true };
      },
    });
    const wsMock = createMockWebSocketFactory();

    const worker = await activate(fake.orca, {
      syncIntervalMs: 0,
      doneSettleMs: 5,
      retryDelaysMs: [],
      createWebSocket: wsMock.createWebSocket,
      fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body));
        if (body.op === 'sync') {
          return new Response(JSON.stringify({
            pending: [],
            inputs: sendCalls === 0 ? [{ task: taskId, session: sessionId, terminal: 'term-remote', id: '88888888-8888-4888-8888-888888888888' }] : [],
          }), { status: 200 });
        }
        if (body.op === 'reply') {
          postedReplies.push(body);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (body.op === 'take') return new Response(JSON.stringify({ text: 'Continue', remaining: 5000 }), { status: 200 });
        if (body.op === 'check' || body.op === 'result') return new Response(JSON.stringify({ ok: true }), { status: 200 });
        throw new Error(`Unexpected op: ${body.op}`);
      }) as typeof fetch,
    });

    await new Promise(resolve => setTimeout(resolve, 30));
    expect(postedReplies).toHaveLength(1);
    expect(postedReplies[0]).toMatchObject({ task: taskId, turn: 1, text: replyText });
    expect(fake.hostCalls.some(c => c.method === 'workspace.open' && (c.params as { workspaceId: string }).workspaceId === 'wt-remote')).toBe(true);
    expect(sendCalls).toBe(2);

    // Server closes WS with 4001 ("Disconnected" on revoke) -> wipes desktop secret & stops dispatch
    wsMock.sockets[0].emitOpen();
    wsMock.sockets[0].emitClose(4001);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(fake.secretsMap.has(DESKTOP_SECRET_KEY)).toBe(false);
    expect(worker.getState()).toMatchObject({
      desktop: { connected: false, wakeStatus: 'revoked' },
    });
    expect(fake.notifications.length).toBeGreaterThan(0);
    await deactivate();
  });

  it('launches into an existing workspace via agent.launch when configured with workspaceId', async () => {
    const deviceId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const deviceUrl = `https://pacafe.dnplus.dev/api/orca/desktop/device/${deviceId}`;
    const profileId = deterministicProfileId('proj-3', null, 'gemini');
    const taskId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

    const fake = createFakeOrca({
      secrets: {
        [DESKTOP_SECRET_KEY]: JSON.stringify({ url: deviceUrl, deviceId, secret: `hdd_${'z'.repeat(43)}`, house: 'home', cafe: 'Cafe' }),
      },
      storage: {
        [ALLOWLIST_STORAGE_KEY]: [{ id: profileId, projectId: 'proj-3', projectName: 'existing-repo', workspaceId: 'wt-existing', agent: 'gemini', enabled: true }],
      },
    });
    await activate(fake.orca, {
      syncIntervalMs: 0,
      createWebSocket: createMockWebSocketFactory().createWebSocket,
      fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body));
        if (body.op === 'sync') return new Response(JSON.stringify({ pending: [{ task: taskId, profile: profileId }] }), { status: 200 });
        if (body.op === 'claim') return new Response(JSON.stringify({ task: taskId, profile: profileId, prompt: 'Review docs' }), { status: 200 });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    });
    await new Promise(resolve => setTimeout(resolve, 25));
    expect(fake.hostCalls.some(c => c.method === 'agent.launch' && (c.params as { workspaceId: string; agent: string }).workspaceId === 'wt-existing')).toBe(true);
    await deactivate();
  });

  it('returns publicState() from startNotifyPairing and startDesktopPairing panel handlers', async () => {
    const fake = createFakeOrca();
    const fetcher = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === `${DEFAULT_CAFE_ORIGIN}/api/orca/link`) {
        return new Response(JSON.stringify({
          deviceCode: 'hd_n0', userCode: 'N000-1111', verificationUrl: `${DEFAULT_CAFE_ORIGIN}/?orca=N000-1111`, expiresAt: Date.now() + 60_000,
        }), { status: 201 });
      }
      if (url === `${DEFAULT_CAFE_ORIGIN}/api/orca/desktop/link`) {
        return new Response(JSON.stringify({
          deviceCode: 'hd_d0', userCode: 'D000-1111', verificationUrl: `${DEFAULT_CAFE_ORIGIN}/?orcaDesktop=D000-1111`, expiresAt: Date.now() + 60_000,
        }), { status: 201 });
      }
      return new Response(JSON.stringify({ status: 'pending' }), { status: 200 });
    }) as typeof fetch;

    await activate(fake.orca, { fetcher, pairingPollMs: 60_000, syncIntervalMs: 0 });
    const notifyPanelState = await fake.callPanel('startNotifyPairing', { label: 'Mac' }) as Record<string, unknown>;
    expect(notifyPanelState).toMatchObject({
      cafeOrigin: DEFAULT_CAFE_ORIGIN,
      notify: { connected: false, pairing: { userCode: 'N000-1111', status: 'pending' } },
    });
    const desktopPanelState = await fake.callPanel('startDesktopPairing', { label: 'Mac' }) as Record<string, unknown>;
    expect(desktopPanelState).toMatchObject({
      cafeOrigin: DEFAULT_CAFE_ORIGIN,
      desktop: { connected: false, pairing: { userCode: 'D000-1111', status: 'pending' } },
    });
    await deactivate();
  });

  it('discards in-flight pairing poll results after cancel, disconnect, or deactivate', async () => {
    const fake = createFakeOrca();
    const rawSecret = Buffer.from('0123456789abcdef0123456789abcdef').toString('base64');
    const whsec = `whsec_${rawSecret}`;
    let notifyPollResolve: ((res: Response) => void) | null = null;
    let desktopPollResolve: ((res: Response) => void) | null = null;
    let notifyPubKey = '';
    let desktopPubKey = '';

    const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {};
      if (url === `${DEFAULT_CAFE_ORIGIN}/api/orca/link`) {
        notifyPubKey = String(body.publicKey);
        return new Response(JSON.stringify({
          deviceCode: 'hd_n1', userCode: 'N111-2222', verificationUrl: `${DEFAULT_CAFE_ORIGIN}/?orca=N111-2222`, expiresAt: Date.now() + 60_000,
        }), { status: 201 });
      }
      if (url === `${DEFAULT_CAFE_ORIGIN}/api/orca/desktop/link`) {
        desktopPubKey = String(body.publicKey);
        return new Response(JSON.stringify({
          deviceCode: 'hd_d1', userCode: 'D111-2222', verificationUrl: `${DEFAULT_CAFE_ORIGIN}/?orcaDesktop=D111-2222`, expiresAt: Date.now() + 60_000,
        }), { status: 201 });
      }
      if (url === `${DEFAULT_CAFE_ORIGIN}/api/orca/link/poll`) {
        return new Promise<Response>(resolve => { notifyPollResolve = resolve; });
      }
      if (url === `${DEFAULT_CAFE_ORIGIN}/api/orca/desktop/link/poll`) {
        return new Promise<Response>(resolve => { desktopPollResolve = resolve; });
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as typeof fetch;

    const worker = await activate(fake.orca, { fetcher, pairingPollMs: 5, syncIntervalMs: 0 });
    await fake.invokeCommand('pacafe.connectNotify', { label: 'Mac' });

    await new Promise(resolve => setTimeout(resolve, 20));
    expect(notifyPollResolve).not.toBeNull();
    // Disconnect while poll fetch is in flight, then resolve poll as approved
    await fake.callPanel('disconnectNotify');
    const sealedNotify = await sealTestHandover(notifyPubKey, {
      url: `${DEFAULT_CAFE_ORIGIN}/api/inbound/home/src-race`,
      secret: whsec,
      house: 'home',
      cafe: 'Cafe',
    });
    notifyPollResolve!(new Response(JSON.stringify({ status: 'approved', sealed: sealedNotify }), { status: 200 }));
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(fake.secretsMap.has(NOTIFY_SECRET_KEY)).toBe(false);
    expect(worker.getState()).toMatchObject({ notify: { connected: false, pairing: null } });

    await fake.invokeCommand('pacafe.connectDispatch', { label: 'Mac' });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(desktopPollResolve).not.toBeNull();
    await deactivate();
    const sealedDesktop = await sealTestHandover(desktopPubKey, {
      url: `${DEFAULT_CAFE_ORIGIN}/api/orca/desktop/device/11111111-1111-4111-8111-111111111111`,
      secret: `hdd_${'r'.repeat(43)}`,
      house: 'home',
      cafe: 'Cafe',
    });
    desktopPollResolve!(new Response(JSON.stringify({ status: 'approved', sealed: sealedDesktop }), { status: 200 }));
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(fake.secretsMap.has(DESKTOP_SECRET_KEY)).toBe(false);
  });

  it('ignores mismatched terminal/session events in the same workspace and avoids agent-kind fallback when stronger ids exist', async () => {
    const deviceId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const deviceUrl = `https://pacafe.dnplus.dev/api/orca/desktop/device/${deviceId}`;
    const profileId = deterministicProfileId('proj-shared', null, 'codex');
    const taskWorking = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const syncBodies: Array<Record<string, unknown>> = [];

    const fake = createFakeOrca({
      secrets: {
        [DESKTOP_SECRET_KEY]: JSON.stringify({ url: deviceUrl, deviceId, secret: `hdd_${'w'.repeat(43)}`, house: 'home', cafe: 'Cafe' }),
      },
      agentsByWorkspace: {
        // term-working is absent while another codex terminal term-stranger is done -> must NOT hijack by agent kind
        'wt-shared': [{ terminalId: 'term-stranger', sessionId: 'sess-stranger', agent: 'codex', state: 'done' }],
      },
      storage: {
        [ALLOWLIST_STORAGE_KEY]: [{ id: profileId, projectId: 'proj-shared', projectName: 'Shared Repo', agent: 'codex', enabled: true }],
        [SESSIONS_STORAGE_KEY]: [
          {
            task: taskWorking, id: '11111111-1111-4111-8111-111111111112', profile: profileId,
            projectId: 'proj-shared', agent: 'codex', workspaceId: 'wt-shared',
            terminalId: 'term-working', paneKey: null, orcaSessionId: 'sess-working',
            shareReplies: true, status: 'working', turn: 1, replyUploadedTurn: 0,
          },
        ],
      },
    });

    const worker = await activate(fake.orca, {
      syncIntervalMs: 0,
      doneSettleMs: 5,
      retryDelaysMs: [],
      createWebSocket: createMockWebSocketFactory().createWebSocket,
      fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (body.op === 'sync') syncBodies.push(body);
        return new Response(JSON.stringify({ pending: [], inputs: [] }), { status: 200 });
      }) as typeof fetch,
    });

    await new Promise(resolve => setTimeout(resolve, 25));
    expect((syncBodies[0].reports as Array<Record<string, unknown>>)[0]).toMatchObject({
      task: taskWorking, status: 'working', terminal: 'term-working',
    });

    await fake.emitAgentStatus({
      workspaceId: 'wt-shared',
      terminalId: 'term-stranger',
      paneKey: 'pane-stranger',
      sessionId: 'sess-stranger',
      state: 'done',
      receivedAt: 6000,
      mainAgent: { state: 'done', outcome: 'success', stateStartedAt: 6000 },
    });
    await fake.emitAgentStatus({
      workspaceId: 'wt-shared',
      paneKey: 'pane-stranger-2',
      sessionId: 'sess-stranger',
      state: 'done',
      receivedAt: 6001,
      mainAgent: { state: 'done', outcome: 'success', stateStartedAt: 6001 },
    });
    const sessionsAfter = (worker.getState().dispatch as { sessions: Array<Record<string, unknown>> }).sessions;
    expect(sessionsAfter[0]).toMatchObject({ task: taskWorking, status: 'working', terminalId: 'term-working', paneKey: null });
    await deactivate();
  });

  it('reconciles restored blocked and starting sessions to turn-finished when host reports done', async () => {
    const deviceId = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
    const deviceUrl = `https://pacafe.dnplus.dev/api/orca/desktop/device/${deviceId}`;
    const profileId = deterministicProfileId('proj-shared', null, 'codex');
    const taskBlocked = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    const taskStarting = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
    const syncBodies: Array<Record<string, unknown>> = [];
    const postedReplies: Array<Record<string, unknown>> = [];

    const fake = createFakeOrca({
      settings: { shareReplies: true },
      secrets: {
        [DESKTOP_SECRET_KEY]: JSON.stringify({ url: deviceUrl, deviceId, secret: `hdd_${'w'.repeat(43)}`, house: 'home', cafe: 'Cafe' }),
      },
      agentsByWorkspace: {
        'wt-blocked': [{ terminalId: 'term-blocked', sessionId: 'sess-blocked', agent: 'codex', state: 'done' }],
        'wt-starting': [{ terminalId: 'term-starting', sessionId: 'sess-starting', agent: 'codex', state: 'done' }],
      },
      storage: {
        [ALLOWLIST_STORAGE_KEY]: [{ id: profileId, projectId: 'proj-shared', projectName: 'Shared Repo', agent: 'codex', enabled: true }],
        [SESSIONS_STORAGE_KEY]: [
          {
            task: taskBlocked, id: '11111111-1111-4111-8111-111111111113', profile: profileId,
            projectId: 'proj-shared', agent: 'codex', workspaceId: 'wt-blocked',
            terminalId: 'term-blocked', paneKey: null, orcaSessionId: 'sess-blocked',
            shareReplies: true, status: 'blocked', turn: 1, replyUploadedTurn: 0,
          },
          {
            task: taskStarting, id: '11111111-1111-4111-8111-111111111114', profile: profileId,
            projectId: 'proj-shared', agent: 'codex', workspaceId: 'wt-starting',
            terminalId: 'term-starting', paneKey: null, orcaSessionId: 'sess-starting',
            shareReplies: false, status: 'starting', turn: 1, replyUploadedTurn: 0,
          },
        ],
      },
      onTerminalRead: () => ({ lines: ['Recovered final output'], truncated: false }),
    });

    await activate(fake.orca, {
      syncIntervalMs: 0,
      retryDelaysMs: [],
      createWebSocket: createMockWebSocketFactory().createWebSocket,
      fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (body.op === 'sync') {
          syncBodies.push(body);
          return new Response(JSON.stringify({ pending: [], inputs: [] }), { status: 200 });
        }
        if (body.op === 'reply') {
          postedReplies.push(body);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    });

    await new Promise(resolve => setTimeout(resolve, 25));
    const reports = syncBodies[0].reports as Array<Record<string, unknown>>;
    expect(reports.find(r => r.task === taskBlocked)).toMatchObject({ status: 'turn-finished', canSend: true });
    expect(reports.find(r => r.task === taskStarting)).toMatchObject({ status: 'turn-finished', canSend: true });
    expect(postedReplies).toHaveLength(1);
    expect(postedReplies[0]).toMatchObject({ task: taskBlocked, text: 'Recovered final output' });
    await deactivate();
  });

  it('sends offlineProfiles in sync, filters folder projects, and reports workspace.open failures as refused', async () => {
    const deviceId = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2';
    const deviceUrl = `https://pacafe.dnplus.dev/api/orca/desktop/device/${deviceId}`;
    const profileId = deterministicProfileId('proj-shared', null, 'codex');
    const taskBlocked = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2';
    const syncBodies: Array<Record<string, unknown>> = [];
    const resultOps: Array<Record<string, unknown>> = [];

    const fake = createFakeOrca({
      secrets: {
        [DESKTOP_SECRET_KEY]: JSON.stringify({ url: deviceUrl, deviceId, secret: `hdd_${'w'.repeat(43)}`, house: 'home', cafe: 'Cafe' }),
      },
      projects: [
        { id: 'proj-folder', name: 'Folder Only', kind: 'folder', path: '/folder' },
        { id: 'proj-shared', name: 'Shared Repo', kind: 'git', path: '/shared' },
      ],
      storage: {
        [ALLOWLIST_STORAGE_KEY]: [{ id: profileId, projectId: 'proj-shared', projectName: 'Shared Repo', agent: 'codex', enabled: true }],
        [SESSIONS_STORAGE_KEY]: [
          {
            task: taskBlocked, id: '11111111-1111-4111-8111-111111111115', profile: profileId,
            projectId: 'proj-shared', agent: 'codex', workspaceId: 'wt-shared',
            terminalId: 'term-shared', paneKey: null, orcaSessionId: 'sess-shared',
            shareReplies: false, status: 'turn-finished', turn: 1, replyUploadedTurn: 0,
          },
        ],
      },
      onTerminalSendText: () => { throw new Error('terminal is outside the active worktree'); },
      onWorkspaceOpen: () => { throw new Error('cannot focus workspace'); },
    });

    let queuedInputs: Array<{ task: string; session: string; terminal: string; id: string }> = [
      { task: taskBlocked, session: '11111111-1111-4111-8111-111111111115', terminal: 'term-shared', id: '99999999-9999-4999-8999-999999999991' },
    ];

    const worker = await activate(fake.orca, {
      syncIntervalMs: 0,
      doneSettleMs: 5,
      retryDelaysMs: [],
      createWebSocket: createMockWebSocketFactory().createWebSocket,
      fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (body.op === 'sync') {
          syncBodies.push(body);
          return new Response(JSON.stringify({ pending: [], inputs: queuedInputs }), { status: 200 });
        }
        if (body.op === 'take') {
          queuedInputs = [];
          return new Response(JSON.stringify({ text: 'Follow up', remaining: 5000 }), { status: 200 });
        }
        if (body.op === 'check') return new Response(JSON.stringify({ ok: true }), { status: 200 });
        if (body.op === 'result') {
          resultOps.push(body);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    });

    await new Promise(resolve => setTimeout(resolve, 25));
    expect(worker.getState().dispatch).toMatchObject({
      projects: [{ id: 'proj-shared', name: 'Shared Repo' }],
    });
    expect(syncBodies[0]).toMatchObject({ op: 'sync', offlineProfiles: [] });
    expect(resultOps[0]).toMatchObject({ op: 'result', task: taskBlocked, outcome: 'refused' });

    await fake.callPanel('setAllowlist', { entries: [] });
    await new Promise(resolve => setTimeout(resolve, 25));
    expect(syncBodies.at(-1)).toMatchObject({ op: 'sync', profiles: [], offlineProfiles: [] });
    await deactivate();
  });

  it('does not send done notifications when agents.list fails or the target pane is no longer listed', async () => {
    const rawKey = Uint8Array.from(Buffer.from('fedcba9876543210fedcba9876543210'));
    const secret = `whsec_${Buffer.from(rawKey).toString('base64')}`;
    const deliveries: unknown[] = [];

    const failNotifier = createStatusNotifier({
      getConnection: async () => ({ url: 'https://pacafe.dnplus.dev/api/inbound/home/src-1', secret, house: 'home' }),
      listAgents: async () => { throw new Error('agents.list unavailable'); },
      storageGet: async () => null,
      storageSet: async () => undefined,
      doneSettleMs: 5,
      retryDelaysMs: [],
      fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        deliveries.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ ok: true }), { status: 202 });
      }) as typeof fetch,
    });

    const resOnErr = await failNotifier.handleEvent({
      workspaceId: 'ws-1',
      terminalId: 'term-1',
      paneKey: 'pane-1',
      state: 'done',
      receivedAt: 1000,
    });
    expect(resOnErr.sent).toBe(false);
    expect(deliveries).toHaveLength(0);

    const closedNotifier = createStatusNotifier({
      getConnection: async () => ({ url: 'https://pacafe.dnplus.dev/api/inbound/home/src-1', secret, house: 'home' }),
      listAgents: async () => ({ agents: [{ terminalId: 'term-other', title: null, agent: 'claude', state: 'done', stateStartedAt: 2000, sessionId: 'sess-other' }] }),
      storageGet: async () => null,
      storageSet: async () => undefined,
      doneSettleMs: 5,
      retryDelaysMs: [],
      fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        deliveries.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ ok: true }), { status: 202 });
      }) as typeof fetch,
    });

    const resOnMissing = await closedNotifier.handleEvent({
      workspaceId: 'ws-1',
      terminalId: 'term-closed',
      paneKey: 'pane-closed',
      sessionId: 'sess-closed',
      state: 'done',
      receivedAt: 2000,
    });
    expect(resOnMissing.sent).toBe(false);
    expect(deliveries).toHaveLength(0);
  });

  it('rechecks shareReplies before each terminal.read and before posting op: reply (Codex 5086378825)', async () => {
    const deviceId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const deviceUrl = `https://pacafe.dnplus.dev/api/orca/desktop/device/${deviceId}`;
    const profileId = deterministicProfileId('proj-consent', undefined, 'claude');
    const task1 = '11111111-1111-4111-8111-111111111111';
    const task2 = '22222222-2222-4222-8222-222222222222';
    const repliesPosted: unknown[] = [];
    const terminalsRead: string[] = [];
    let releaseRead!: () => void;
    let enteredRead!: () => void;
    const readStarted = new Promise<void>(resolve => { enteredRead = resolve; });

    const fake = createFakeOrca({
      settings: { shareReplies: true },
      secrets: {
        [DESKTOP_SECRET_KEY]: JSON.stringify({ url: deviceUrl, deviceId, secret: `hdd_${'s'.repeat(43)}`, house: 'home', cafe: 'Cafe' }),
      },
      storage: {
        [ALLOWLIST_STORAGE_KEY]: [{ id: profileId, projectId: 'proj-consent', agent: 'claude', enabled: true }],
        [SESSIONS_STORAGE_KEY]: [
          {
            task: task1, id: 'sess-consent-1', profile: profileId, projectId: 'proj-consent', agent: 'claude',
            workspaceId: 'wt-consent-1', terminalId: 'term-consent-1', shareReplies: true, status: 'turn-finished', turn: 1, replyUploadedTurn: 0,
          },
          {
            task: task2, id: 'sess-consent-2', profile: profileId, projectId: 'proj-consent', agent: 'claude',
            workspaceId: 'wt-consent-2', terminalId: 'term-consent-2', shareReplies: true, status: 'turn-finished', turn: 1, replyUploadedTurn: 0,
          },
        ],
      },
      onTerminalRead: async ({ terminalId }: { terminalId?: unknown }) => {
        terminalsRead.push(String(terminalId ?? ''));
        enteredRead();
        await new Promise<void>(resolve => { releaseRead = resolve; });
        return { lines: ['Sensitive output that must not upload after consent withdrawal'], truncated: false };
      },
    });
    const wsMock = createMockWebSocketFactory();

    await activate(fake.orca, {
      syncIntervalMs: 0,
      doneSettleMs: 5,
      retryDelaysMs: [],
      createWebSocket: wsMock.createWebSocket,
      fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body));
        if (body.op === 'sync') return new Response(JSON.stringify({ pending: [], inputs: [] }), { status: 200 });
        if (body.op === 'reply') {
          repliesPosted.push(body);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        throw new Error(`Unexpected op: ${body.op}`);
      }) as typeof fetch,
    });

    await readStarted;
    await fake.callPanel('updateSettings', { shareReplies: false });
    releaseRead();
    await new Promise(resolve => setTimeout(resolve, 25));

    expect(terminalsRead).toEqual(['term-consent-1']);
    expect(repliesPosted).toHaveLength(0);
    await deactivate();
  });

  it('rejects pending workspace.create and agent.launch after dispatcher disposal while claim is in flight (Codex 5086378839)', async () => {
    const deviceId = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
    const deviceUrl = `https://pacafe.dnplus.dev/api/orca/desktop/device/${deviceId}`;
    const existingWsProfile = deterministicProfileId('proj-live', undefined, 'claude');
    const worktreeProfile = deterministicProfileId('proj-wt', undefined, 'codex');
    const taskId = '33333333-3333-4333-8333-333333333333';
    let enteredClaim!: () => void;
    let releaseClaim!: () => void;
    const claimStarted = new Promise<void>(resolve => { enteredClaim = resolve; });

    const fake = createFakeOrca({
      secrets: {
        [DESKTOP_SECRET_KEY]: JSON.stringify({ url: deviceUrl, deviceId, secret: `hdd_${'d'.repeat(43)}`, house: 'home', cafe: 'Cafe' }),
      },
      storage: {
        [ALLOWLIST_STORAGE_KEY]: [
          { id: existingWsProfile, projectId: 'proj-live', workspaceId: 'wt-live', agent: 'claude', enabled: true },
          { id: worktreeProfile, projectId: 'proj-wt', agent: 'codex', enabled: true },
        ],
      },
    });
    const wsMock = createMockWebSocketFactory();

    await activate(fake.orca, {
      syncIntervalMs: 0,
      doneSettleMs: 5,
      retryDelaysMs: [],
      createWebSocket: wsMock.createWebSocket,
      fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body));
        if (body.op === 'sync') {
          return new Response(JSON.stringify({ pending: [{ task: taskId, profile: existingWsProfile }], inputs: [] }), { status: 200 });
        }
        if (body.op === 'claim') {
          enteredClaim();
          await new Promise<void>(resolve => { releaseClaim = resolve; });
          return new Response(JSON.stringify({ task: taskId, profile: existingWsProfile, prompt: 'Should never launch' }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    });

    await claimStarted;
    await deactivate();
    releaseClaim();
    await new Promise(resolve => setTimeout(resolve, 25));

    expect(fake.hostCalls.some(c => c.method === 'agent.launch' || c.method === 'workspace.create')).toBe(false);
  });

  it('invalidates in-flight claim immediately when disconnectDispatch starts and still works after re-pairing (Codex 5086472385)', async () => {
    const deviceId = 'cccccccc-1111-4111-8111-111111111111';
    const deviceUrl = `https://pacafe.dnplus.dev/api/orca/desktop/device/${deviceId}`;
    const profId = deterministicProfileId('proj-disc', undefined, 'claude');
    const taskId = '44444444-4444-4444-8444-444444444444';
    let enteredClaim!: () => void;
    let releaseClaim!: () => void;
    let enteredDisconnect!: () => void;
    let releaseDisconnect!: () => void;
    const claimStarted = new Promise<void>(resolve => { enteredClaim = resolve; });
    const disconnectStarted = new Promise<void>(resolve => { enteredDisconnect = resolve; });

    const fake = createFakeOrca({
      secrets: {
        [DESKTOP_SECRET_KEY]: JSON.stringify({ url: deviceUrl, deviceId, secret: `hdd_${'k'.repeat(43)}`, house: 'home', cafe: 'Cafe' }),
      },
      storage: {
        [ALLOWLIST_STORAGE_KEY]: [{ id: profId, projectId: 'proj-disc', agent: 'claude', enabled: true }],
      },
    });
    const wsMock = createMockWebSocketFactory();

    const worker = await activate(fake.orca, {
      syncIntervalMs: 0,
      doneSettleMs: 5,
      retryDelaysMs: [],
      createWebSocket: wsMock.createWebSocket,
      fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (body.op === 'sync') {
          return new Response(JSON.stringify({ pending: [{ task: taskId, profile: profId }], inputs: [] }), { status: 200 });
        }
        if (body.op === 'claim') {
          enteredClaim();
          await new Promise<void>(resolve => { releaseClaim = resolve; });
          return new Response(JSON.stringify({ task: taskId, profile: profId, prompt: 'Do not launch during disconnect' }), { status: 200 });
        }
        if (body.op === 'disconnect') {
          enteredDisconnect();
          await new Promise<void>(resolve => { releaseDisconnect = resolve; });
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    });

    await claimStarted;
    const disconnectPromise = fake.callPanel('disconnectDispatch');
    await disconnectStarted;
    releaseClaim();
    await new Promise(resolve => setTimeout(resolve, 25));

    expect(fake.hostCalls.some(c => c.method === 'workspace.create' || c.method === 'agent.launch')).toBe(false);
    releaseDisconnect();
    await disconnectPromise;
    expect(worker.getState()).toMatchObject({ desktop: { connected: false, wakeStatus: 'disconnected' } });
    await deactivate();
  });

  it('rechecks notification pane epoch and disposed state after async checks before delivering (Codex 5086472396)', async () => {
    const rawKey = Uint8Array.from(Buffer.from('0123456789abcdef0123456789abcdef'));
    const secret = `whsec_${Buffer.from(rawKey).toString('base64')}`;
    const deliveries: unknown[] = [];
    let releaseStorage!: () => void;
    let enteredStorage!: () => void;
    const storageEntered = new Promise<void>(resolve => { enteredStorage = resolve; });
    let holdFirstStorage = true;

    const notifier = createStatusNotifier({
      getConnection: async () => ({ url: 'https://pacafe.dnplus.dev/api/inbound/home/src-epoch', secret, house: 'home' }),
      listAgents: async () => ({ agents: [{ terminalId: 'term-epoch', title: null, agent: 'claude', state: 'done', stateStartedAt: 10_000, sessionId: 'sess-e1' }] }),
      storageGet: async () => {
        if (holdFirstStorage) {
          holdFirstStorage = false;
          enteredStorage();
          await new Promise<void>(resolve => { releaseStorage = resolve; });
        }
        return [];
      },
      storageSet: async () => undefined,
      doneSettleMs: 0,
      retryDelaysMs: [],
      fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        deliveries.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ ok: true }), { status: 202 });
      }) as typeof fetch,
    });

    const staleDonePromise = notifier.handleEvent({
      workspaceId: 'ws-epoch',
      terminalId: 'term-epoch',
      paneKey: 'pane-epoch',
      sessionId: 'sess-e1',
      state: 'done',
      receivedAt: 10_000,
      mainAgent: { state: 'done', outcome: 'success', stateStartedAt: 10_000 },
    });

    await storageEntered;
    const newerWorking = await notifier.handleEvent({
      workspaceId: 'ws-epoch',
      terminalId: 'term-epoch',
      paneKey: 'pane-epoch',
      sessionId: 'sess-e1',
      state: 'working',
      receivedAt: 11_000,
    });
    expect(newerWorking).toEqual({ sent: false, reason: 'working' });
    releaseStorage();
    const res = await staleDonePromise;
    expect(res.sent).toBe(false);
    expect(deliveries).toHaveLength(0);
  });

  it('reconciles restored active sessions whose terminal/agent disappeared across repeated agents.list polls (Codex 5086472405)', async () => {
    const deviceId = 'dddddddd-1111-4111-8111-111111111111';
    const deviceUrl = `https://pacafe.dnplus.dev/api/orca/desktop/device/${deviceId}`;
    const profId = deterministicProfileId('proj-gone', undefined, 'codex');
    const taskId = '55555555-5555-4555-8555-555555555555';
    const syncBodies: Array<{ reports: Array<Record<string, unknown>> }> = [];

    const fake = createFakeOrca({
      secrets: {
        [DESKTOP_SECRET_KEY]: JSON.stringify({ url: deviceUrl, deviceId, secret: `hdd_${'g'.repeat(43)}`, house: 'home', cafe: 'Cafe' }),
      },
      agentsByWorkspace: {
        'wt-gone': [],
      },
      storage: {
        [ALLOWLIST_STORAGE_KEY]: [{ id: profId, projectId: 'proj-gone', agent: 'codex', enabled: true }],
        [SESSIONS_STORAGE_KEY]: [{
          task: taskId, id: '66666666-6666-4666-8666-666666666666', profile: profId,
          projectId: 'proj-gone', agent: 'codex', workspaceId: 'wt-gone',
          terminalId: 'term-removed', paneKey: 'pane-removed', orcaSessionId: 'sess-removed',
          shareReplies: false, status: 'working', turn: 1, replyUploadedTurn: 0,
        }],
      },
    });
    const wsMock = createMockWebSocketFactory();

    const worker = await activate(fake.orca, {
      syncIntervalMs: 0,
      doneSettleMs: 5,
      retryDelaysMs: [],
      createWebSocket: wsMock.createWebSocket,
      fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { op: string; reports: Array<Record<string, unknown>> };
        if (body.op === 'sync') syncBodies.push(body);
        return new Response(JSON.stringify({ pending: [], inputs: [] }), { status: 200 });
      }) as typeof fetch,
    });

    await new Promise(resolve => setTimeout(resolve, 20));
    wsMock.sockets[0].emitOpen();
    wsMock.sockets[0].emitMessage('wake');
    await new Promise(resolve => setTimeout(resolve, 25));

    const lastReport = syncBodies.at(-1)?.reports.find(r => r.task === taskId);
    expect(lastReport).toMatchObject({ task: taskId, status: 'unavailable', canSend: false, terminal: null });
    expect((worker.getState().dispatch as { sessions: Array<Record<string, unknown>> }).sessions[0]).toMatchObject({
      task: taskId, status: 'unavailable', terminalId: null,
    });
    await deactivate();
  });

  it('stops active/finished tasks of removed allowlist profiles and blocks follow-ups and reply uploads (Req B)', async () => {
    const deviceId = 'eeeeeeee-1111-4111-8111-111111111111';
    const deviceUrl = `https://pacafe.dnplus.dev/api/orca/desktop/device/${deviceId}`;
    const profA = deterministicProfileId('proj-a', undefined, 'claude');
    const profB = deterministicProfileId('proj-b', undefined, 'codex');
    const taskWorkingA = '77777777-1111-4111-8111-111111111111';
    const taskFinishedA = '77777777-2222-4222-8222-222222222222';
    const taskWorkingB = '77777777-3333-4333-8333-333333333333';
    const inputA = '88888888-1111-4111-8111-111111111111';
    const replies: unknown[] = [];
    const results: Array<Record<string, unknown>> = [];
    const syncBodies: Array<{ profiles: Array<{ id: string }>; offlineProfiles: unknown[]; reports: Array<Record<string, unknown>> }> = [];
    let offerInputs: unknown[] = [];

    const fake = createFakeOrca({
      settings: { shareReplies: true },
      secrets: {
        [DESKTOP_SECRET_KEY]: JSON.stringify({ url: deviceUrl, deviceId, secret: `hdd_${'a'.repeat(43)}`, house: 'home', cafe: 'Cafe' }),
      },
      agentsByWorkspace: {
        'wt-a': [{ terminalId: 'term-a', agent: 'claude', state: 'working' }],
        'wt-fa': [{ terminalId: 'term-fa', agent: 'claude', state: 'done' }],
        'wt-b': [{ terminalId: 'term-b', agent: 'codex', state: 'working' }],
      },
      projects: [
        { id: 'proj-a', name: 'Project A', kind: 'git', path: '/a' },
        { id: 'proj-b', name: 'Project B', kind: 'git', path: '/b' },
      ],
      storage: {
        [ALLOWLIST_STORAGE_KEY]: [
          { id: profA, projectId: 'proj-a', projectName: 'Project A', agent: 'claude', enabled: true },
          { id: profB, projectId: 'proj-b', projectName: 'Project B', agent: 'codex', enabled: true },
        ],
        [SESSIONS_STORAGE_KEY]: [
          {
            task: taskWorkingA, id: 'sess-wa', profile: profA, projectId: 'proj-a', agent: 'claude',
            workspaceId: 'wt-a', terminalId: 'term-a', shareReplies: false, status: 'working', turn: 1, replyUploadedTurn: 0,
          },
          {
            task: taskFinishedA, id: 'sess-fa', profile: profA, projectId: 'proj-a', agent: 'claude',
            workspaceId: 'wt-fa', terminalId: 'term-fa', shareReplies: true, status: 'turn-finished', turn: 1, replyUploadedTurn: 0,
          },
          {
            task: taskWorkingB, id: 'sess-wb', profile: profB, projectId: 'proj-b', agent: 'codex',
            workspaceId: 'wt-b', terminalId: 'term-b', shareReplies: false, status: 'working', turn: 1, replyUploadedTurn: 0,
          },
        ],
      },
    });
    const wsMock = createMockWebSocketFactory();

    const worker = await activate(fake.orca, {
      syncIntervalMs: 0,
      doneSettleMs: 5,
      retryDelaysMs: [],
      createWebSocket: wsMock.createWebSocket,
      fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (body.op === 'sync') {
          syncBodies.push(body as typeof syncBodies[number]);
          return new Response(JSON.stringify({ pending: [], inputs: offerInputs }), { status: 200 });
        }
        if (body.op === 'reply') {
          replies.push(body);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (body.op === 'take') return new Response(JSON.stringify({ text: 'Do not send to A', remaining: 5000 }), { status: 200 });
        if (body.op === 'check') return new Response(JSON.stringify({ ok: true }), { status: 200 });
        if (body.op === 'result') {
          results.push(body);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    });

    await new Promise(resolve => setTimeout(resolve, 20));
    replies.length = 0;

    // Owner unchecks Project A -> keep only Project B
    offerInputs = [{ task: taskWorkingA, session: 'sess-wa', terminal: 'term-a', id: inputA }];
    await fake.callPanel('setAllowlist', { entries: [{ projectId: 'proj-b', projectName: 'Project B', agent: 'codex' }] });
    await new Promise(resolve => setTimeout(resolve, 25));

    const sessionsAfter = (worker.getState().dispatch as { sessions: Array<{ task: string; status: string }> }).sessions;
    expect(sessionsAfter.find(s => s.task === taskWorkingA)?.status).toBe('unavailable');
    expect(sessionsAfter.find(s => s.task === taskFinishedA)?.status).toBe('unavailable');
    expect(sessionsAfter.find(s => s.task === taskWorkingB)?.status).toBe('working');

    expect(syncBodies.at(-1)).toMatchObject({
      profiles: [expect.objectContaining({ id: profB })],
      offlineProfiles: [],
    });
    expect(fake.hostCalls.some(c => c.method === 'terminal.sendText')).toBe(false);
    expect(replies).toHaveLength(0);

    // Later status events for Project A's removed workspace/terminal must not revive or change its stopped session
    await fake.emitAgentStatus({
      workspaceId: 'wt-a',
      terminalId: 'term-a',
      state: 'done',
      receivedAt: 9000,
      mainAgent: { state: 'done', outcome: 'success', stateStartedAt: 9000 },
    });
    const sessionsFinal = (worker.getState().dispatch as { sessions: Array<{ task: string; status: string }> }).sessions;
    expect(sessionsFinal.find(s => s.task === taskWorkingA)?.status).toBe('unavailable');
    await deactivate();
  });

  it('revalidates lifecycle, connection, and allowlist permission before retrying terminal.sendText after workspace.open (Codex 5086662203)', async () => {
    const deviceId = 'ffffffff-1111-4111-8111-111111111111';
    const deviceUrl = `https://pacafe.dnplus.dev/api/orca/desktop/device/${deviceId}`;
    const profId = deterministicProfileId('proj-retry', undefined, 'claude');
    const taskId = '99999999-1111-4111-8111-111111111111';
    const sessionId = 'sess-retry-1';
    const inputId = 'aaaaaaaa-1111-4111-8111-111111111111';

    let sendCalls1 = 0;
    const results1: Array<Record<string, unknown>> = [];
    let enteredOpen1!: () => void;
    let releaseOpen1!: () => void;
    const openStarted1 = new Promise<void>(resolve => { enteredOpen1 = resolve; });

    const fake1 = createFakeOrca({
      secrets: {
        [DESKTOP_SECRET_KEY]: JSON.stringify({ url: deviceUrl, deviceId, secret: `hdd_${'r'.repeat(43)}`, house: 'home', cafe: 'Cafe' }),
      },
      agentsByWorkspace: {
        'wt-retry': [{ terminalId: 'term-retry', agent: 'claude', state: 'working' }],
      },
      storage: {
        [ALLOWLIST_STORAGE_KEY]: [{ id: profId, projectId: 'proj-retry', agent: 'claude', enabled: true }],
        [SESSIONS_STORAGE_KEY]: [{
          task: taskId, id: sessionId, profile: profId, projectId: 'proj-retry', agent: 'claude',
          workspaceId: 'wt-retry', terminalId: 'term-retry', shareReplies: false, status: 'working', turn: 1, replyUploadedTurn: 0,
        }],
      },
      onTerminalSendText: () => {
        sendCalls1 += 1;
        if (sendCalls1 === 1) throw new Error('terminal is outside the active worktree');
        return { accepted: true };
      },
      onWorkspaceOpen: async () => {
        enteredOpen1();
        await new Promise<void>(resolve => { releaseOpen1 = resolve; });
        return { opened: true };
      },
    });
    const wsMock1 = createMockWebSocketFactory();

    await activate(fake1.orca, {
      syncIntervalMs: 0,
      doneSettleMs: 5,
      retryDelaysMs: [],
      createWebSocket: wsMock1.createWebSocket,
      fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (body.op === 'sync') {
          return new Response(JSON.stringify({
            pending: [],
            inputs: sendCalls1 === 0 ? [{ task: taskId, session: sessionId, terminal: 'term-retry', id: inputId }] : [],
          }), { status: 200 });
        }
        if (body.op === 'take') return new Response(JSON.stringify({ text: 'Continue after reopen', remaining: 5000 }), { status: 200 });
        if (body.op === 'check') return new Response(JSON.stringify({ ok: true }), { status: 200 });
        if (body.op === 'result') {
          results1.push(body);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    });

    await openStarted1;
    await deactivate();
    releaseOpen1();
    await new Promise(resolve => setTimeout(resolve, 25));

    expect(sendCalls1).toBe(1);
    expect(results1).toHaveLength(0);

    // Also verify allowlist revocation while workspace.open is pending prevents retry and refuses the input
    let sendCalls2 = 0;
    const results2: Array<Record<string, unknown>> = [];
    let enteredOpen2!: () => void;
    let releaseOpen2!: () => void;
    const openStarted2 = new Promise<void>(resolve => { enteredOpen2 = resolve; });

    const fake2 = createFakeOrca({
      secrets: {
        [DESKTOP_SECRET_KEY]: JSON.stringify({ url: deviceUrl, deviceId, secret: `hdd_${'r'.repeat(43)}`, house: 'home', cafe: 'Cafe' }),
      },
      projects: [{ id: 'proj-retry', name: 'Retry Repo', kind: 'git', path: '/retry' }],
      agentsByWorkspace: {
        'wt-retry': [{ terminalId: 'term-retry', agent: 'claude', state: 'working' }],
      },
      storage: {
        [ALLOWLIST_STORAGE_KEY]: [{ id: profId, projectId: 'proj-retry', projectName: 'Retry Repo', agent: 'claude', enabled: true }],
        [SESSIONS_STORAGE_KEY]: [{
          task: taskId, id: sessionId, profile: profId, projectId: 'proj-retry', agent: 'claude',
          workspaceId: 'wt-retry', terminalId: 'term-retry', shareReplies: false, status: 'working', turn: 1, replyUploadedTurn: 0,
        }],
      },
      onTerminalSendText: () => {
        sendCalls2 += 1;
        if (sendCalls2 === 1) throw new Error('terminal is outside the active worktree');
        return { accepted: true };
      },
      onWorkspaceOpen: async () => {
        enteredOpen2();
        await new Promise<void>(resolve => { releaseOpen2 = resolve; });
        return { opened: true };
      },
    });
    const wsMock2 = createMockWebSocketFactory();

    await activate(fake2.orca, {
      syncIntervalMs: 0,
      doneSettleMs: 5,
      retryDelaysMs: [],
      createWebSocket: wsMock2.createWebSocket,
      fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (body.op === 'sync') {
          return new Response(JSON.stringify({
            pending: [],
            inputs: sendCalls2 === 0 ? [{ task: taskId, session: sessionId, terminal: 'term-retry', id: inputId }] : [],
          }), { status: 200 });
        }
        if (body.op === 'take') return new Response(JSON.stringify({ text: 'Continue after allowlist removal', remaining: 5000 }), { status: 200 });
        if (body.op === 'check') return new Response(JSON.stringify({ ok: true }), { status: 200 });
        if (body.op === 'result') {
          results2.push(body);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    });

    await openStarted2;
    await fake2.callPanel('setAllowlist', { entries: [] });
    releaseOpen2();
    await new Promise(resolve => setTimeout(resolve, 25));

    expect(sendCalls2).toBe(1);
    expect(results2).toEqual([expect.objectContaining({ op: 'result', outcome: 'refused' })]);
    await deactivate();
  });

  it('rechecks that session is still turn-finished on the captured turn after terminal.read before posting op: reply (Codex 5086662213)', async () => {
    const deviceId = 'ffffffff-2222-4222-8222-222222222222';
    const deviceUrl = `https://pacafe.dnplus.dev/api/orca/desktop/device/${deviceId}`;
    const profId = deterministicProfileId('proj-turn', undefined, 'claude');
    const taskId = '99999999-2222-4222-8222-222222222222';
    const repliesPosted: Array<Record<string, unknown>> = [];
    let releaseRead!: () => void;
    let enteredRead!: () => void;
    const readStarted = new Promise<void>(resolve => { enteredRead = resolve; });

    const agentRecord = { terminalId: 'term-turn', agent: 'claude', state: 'done' };
    const fake = createFakeOrca({
      settings: { shareReplies: true },
      secrets: {
        [DESKTOP_SECRET_KEY]: JSON.stringify({ url: deviceUrl, deviceId, secret: `hdd_${'t'.repeat(43)}`, house: 'home', cafe: 'Cafe' }),
      },
      agentsByWorkspace: {
        'wt-turn': [agentRecord],
      },
      storage: {
        [ALLOWLIST_STORAGE_KEY]: [{ id: profId, projectId: 'proj-turn', agent: 'claude', enabled: true }],
        [SESSIONS_STORAGE_KEY]: [{
          task: taskId, id: 'sess-turn-1', profile: profId, projectId: 'proj-turn', agent: 'claude',
          workspaceId: 'wt-turn', terminalId: 'term-turn', shareReplies: true, status: 'turn-finished', turn: 1, replyUploadedTurn: 0,
        }],
      },
      onTerminalRead: async () => {
        enteredRead();
        await new Promise<void>(resolve => { releaseRead = resolve; });
        return { lines: ['Stale turn 1 output read while turn 2 started'], truncated: false };
      },
    });
    const wsMock = createMockWebSocketFactory();

    const worker = await activate(fake.orca, {
      syncIntervalMs: 0,
      doneSettleMs: 5,
      retryDelaysMs: [],
      createWebSocket: wsMock.createWebSocket,
      fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (body.op === 'sync') return new Response(JSON.stringify({ pending: [], inputs: [] }), { status: 200 });
        if (body.op === 'reply') {
          repliesPosted.push(body);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    });

    await readStarted;
    agentRecord.state = 'working';
    await fake.emitAgentStatus({
      workspaceId: 'wt-turn',
      terminalId: 'term-turn',
      state: 'working',
      receivedAt: 10_000,
    });
    releaseRead();
    await new Promise(resolve => setTimeout(resolve, 25));

    expect(repliesPosted).toHaveLength(0);
    const sessionsAfter = (worker.getState().dispatch as { sessions: Array<{ task: string; status: string; turn: number; replyUploadedTurn: number }> }).sessions;
    expect(sessionsAfter.find(s => s.task === taskId)).toMatchObject({
      task: taskId,
      status: 'working',
      turn: 2,
      replyUploadedTurn: 0,
    });
    await deactivate();
  });
});
