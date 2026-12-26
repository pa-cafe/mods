import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { defaultPermissions } from '../pacafe-desktop/dispatch-permissions.js';
import { approvedAgentKeys, hasLocalSpace, onboardingState } from '../pacafe-desktop/onboarding.js';

const localSpace = { id: 'local-1', machine: null, active: true, tabs: [] };
const remoteSpace = { id: 'remote-1', machine: 'work-mac', active: false, tabs: [] };

test('no local Space keeps Step 1 active with folder picker regardless of bootstrap token state', () => {
  assert.equal(hasLocalSpace([]), false);
  assert.equal(hasLocalSpace([remoteSpace]), false);
  assert.equal(hasLocalSpace([remoteSpace, localSpace]), true);

  const state = onboardingState({
    spaces: [remoteSpace],
    receiverActive: false,
    connection: null,
    permissions: defaultPermissions(),
  });
  assert.equal(state.ready, false);
  assert.equal(state.completedCount, 0);
  assert.equal(state.totalSteps, 3);
  assert.equal(state.activeStep?.id, 'local-space');
  assert.equal(state.activeStep?.action, 'create-local-space');
  assert.equal(state.activeStep?.actionLabel, '選擇資料夾並開啟 PA Cafe');
  assert.equal(state.showAgentCallout, false);
  assert.equal(state.optionalCollapsedByDefault, true);
});

test('local Space without active receiver prompts to open the PA Cafe receiver tab', () => {
  const state = onboardingState({
    spaces: [localSpace],
    receiverActive: false,
    connection: null,
    permissions: defaultPermissions(),
  });
  assert.equal(state.ready, false);
  assert.equal(state.completedCount, 0);
  assert.equal(state.activeStep?.id, 'local-space');
  assert.equal(state.activeStep?.action, 'start-receiver');
  assert.equal(state.activeStep?.actionLabel, '開啟 PA Cafe 分頁');
});

test('active receiver without pairing highlights Step 2 and reflects in-progress approval', () => {
  const unpaired = onboardingState({
    spaces: [localSpace],
    receiverActive: true,
    receiverStatus: '接收器已啟動，等候配對',
    connection: null,
    pairing: null,
    permissions: defaultPermissions(),
  });
  assert.equal(unpaired.completedCount, 1);
  assert.equal(unpaired.steps[0].done, true);
  assert.equal(unpaired.activeStep?.id, 'pairing');
  assert.equal(unpaired.activeStep?.action, 'pair');
  assert.equal(unpaired.activeStep?.actionLabel, '取得配對碼');

  const pairing = onboardingState({
    spaces: [localSpace],
    receiverActive: true,
    receiverStatus: '接收器已啟動，等候配對',
    connection: null,
    pairing: { userCode: 'ABCD-1234', verificationUrl: 'https://pacafe.dnplus.dev/pair' },
    permissions: defaultPermissions(),
  });
  assert.equal(pairing.activeStep?.id, 'pairing');
  assert.equal(pairing.activeStep?.action, 'open-approval');
  assert.equal(pairing.activeStep?.actionLabel, '前往小屋核准');
  assert.match(pairing.activeStep?.status ?? '', /ABCD-1234/);
});

test('paired with zero approved Agents surfaces Step 3 and inline callout without auto-approving', () => {
  const start = defaultPermissions();
  assert.deepEqual(approvedAgentKeys(start), []);

  const state = onboardingState({
    spaces: [localSpace],
    receiverActive: true,
    receiverStatus: '接收器已啟動',
    connection: { cafe: 'my-cafe' },
    target: { kind: 'official', origin: 'https://pacafe.dnplus.dev' },
    permissions: start,
  });
  assert.equal(state.ready, false);
  assert.equal(state.completedCount, 2);
  assert.equal(state.steps[0].done, true);
  assert.equal(state.steps[1].done, true);
  assert.equal(state.steps[1].status, 'Paired with my-cafe · 正式小屋');
  assert.equal(state.steps[2].done, false);
  assert.equal(state.activeStep?.id, 'agents');
  assert.equal(state.activeStep?.action, 'open-agents');
  assert.equal(state.showAgentCallout, true);
  assert.equal(state.optionalCollapsedByDefault, true);
});

test('approving at least one Agent completes onboarding and collapses into ready summary', () => {
  const state = onboardingState({
    spaces: [localSpace],
    receiverActive: true,
    receiverStatus: '接收器已啟動',
    connection: { cafe: 'my-cafe' },
    target: { kind: 'official', origin: 'https://pacafe.dnplus.dev' },
    permissions: { version: 2, excludedSpaces: [], agents: ['claude'] },
  });
  assert.equal(state.ready, true);
  assert.equal(state.completedCount, 3);
  assert.equal(state.activeStep, null);
  assert.equal(state.showAgentCallout, false);
  assert.equal(state.approvedAgentCount, 1);
  assert.match(state.readySummary ?? '', /my-cafe/);
  assert.match(state.readySummary ?? '', /1 個 Agent/);
});

test('restarting Herdr with existing pairing and approved Agents highlights Step 1 until receiver starts', () => {
  const state = onboardingState({
    spaces: [localSpace],
    receiverActive: false,
    receiverStatus: '接收器未啟動',
    connection: { cafe: 'my-cafe' },
    permissions: { version: 2, excludedSpaces: [], agents: ['codex'] },
  });
  assert.equal(state.ready, false);
  assert.equal(state.completedCount, 2);
  assert.equal(state.steps[0].done, false);
  assert.equal(state.steps[1].done, true);
  assert.equal(state.steps[2].done, true);
  assert.equal(state.activeStep?.id, 'local-space');
  assert.equal(state.activeStep?.action, 'start-receiver');
});

test('main.js removes bootstrap gate, orders 派工權限 above 選用功能, and README matches live button labels', () => {
  const mainJs = readFileSync(new URL('../pacafe-desktop/main.js', import.meta.url), 'utf8');
  assert.equal(mainJs.includes('this.bootstrap'), false);
  assert.match(mainJs, /open-desktop\.mjs`, 'consume'/);
  const pairedBranch = mainJs.slice(mainJs.indexOf('if (!bridge.connection)'));
  assert.ok(pairedBranch.indexOf('this.permissionPicker(bridge, onboarding)') < pairedBranch.indexOf('this.optionalFeaturesSection(bridge)'));

  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.equal(readme.includes('啟動接收器'), false);
  assert.match(readme, /開啟 PA Cafe 分頁/);
});

test('lists in the settings page put max_h on the element that scrolls', () => {
  const mainJs = readFileSync(new URL('../pacafe-desktop/main.js', import.meta.url), 'utf8');
  // overflow_y_scrollbar() keeps max_h on a wrapper, so the rows past it are cut off and cannot be reached.
  assert.doesNotMatch(mainJs, /\.max_h\([^)]*\)[^\n]*\.overflow_y_scrollbar\(\)/);
  assert.doesNotMatch(mainJs, /\.overflow_y_scrollbar\(\)[^\n]*\.max_h\(/);
  assert.match(mainJs, /\.max_h\(maxHeight\)[^\n]*\.overflow_y_scroll\(\)/);
  for (const id of ['permission-${kind}-options', 'codex-picker']) {
    assert.ok([`scrollList(\`${id}\``, `scrollList('${id}'`].some(call => mainJs.includes(call)), id);
  }
});
