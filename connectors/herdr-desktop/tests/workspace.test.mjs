import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { packWorkspace, receiveWorkspace } from '../pacafe-desktop/workspace.mjs';

test('handoff reads image and ranged MCP results, rejects changed data and never replaces a checkout', async t => {
  const root = await mkdtemp(join(tmpdir(), 'workspace-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const dest = join(root, 'edit');
  const job = { projectId: 'production', taskId: 'task' };
  const bytes = new Map();
  const data = Buffer.alloc(10 * 1024 * 1024 + 20, 4);
  const entries = [['@assets/source', data], ['still', Buffer.from('image')], ['blank', Buffer.alloc(0)]];
  const { hash, artifacts } = await packWorkspace(job, entries, async (name, part) => {
    bytes.set(name, part);
    return name;
  });
  const p = { ...job, storyboard: { hash }, artifacts: artifacts.map(({ label }) => ({ label, attachmentId: label, file: { name: label, url: label, size: bytes.get(label).length } })) };
  const read = async (url, offset, size) => {
    const all = bytes.get(url);
    const data = all.subarray(offset, offset + size).toString('base64');
    const meta = { size: all.length, offset, bytesRead: size };
    return all.length === 5 ? { structuredContent: meta, content: [{ type: 'image', data }] } : { structuredContent: { ...meta, data } };
  };
  const uploads = [];
  const repacked = await packWorkspace(p, entries, async label => { uploads.push(label); return label; });
  assert.deepEqual(uploads, ['studio-workspace.json']);
  assert.equal(repacked.hash, hash);
  await assert.rejects(receiveWorkspace({ ...p, taskId: 'other' }, dest, read));
  data[0] = 0;
  await assert.rejects(receiveWorkspace(p, dest, read));
  assert.deepEqual(await readdir(root), []);
  data[0] = 4;
  assert.deepEqual(await receiveWorkspace(p, dest, read), { files: 3, bytes: data.length + 5 });
  for (const [name, expected] of entries) assert.deepEqual(await readFile(join(dest, name)), expected);
  await assert.rejects(receiveWorkspace(p, dest, read));
  for (const name of ['../bad', 'a/../b', '/outside', 'a\\b', '.env', 'C:/bad']) {
    await assert.rejects(packWorkspace(job, [[name, data]], assert.fail), /Invalid studio workspace/);
  }
});

test('a failed download releases the lease and a changed assignment never runs the editor', async () => {
  const { withStudioAssignment } = await import('../pacafe-desktop/workspace.mjs');
  const actions = [];
  const task = { id: 'task', toAgent: 'resident', runId: 'assignment', leaseToken: 'lease' };
  const status = async args => { actions.push(args.action); return { task }; };
  const p = { taskId: task.id, projectId: 'project', assigneeId: task.toAgent, revision: 2, artifacts: [{ file: { name: 'studio-workspace.json' } }] };
  const job = { projectId: p.projectId, taskId: task.id, agentId: task.toAgent, runId: task.runId, status, get: async () => p };
  await assert.rejects(withStudioAssignment(job, assert.fail), /Invalid studio workspace/);
  assert.deepEqual(actions, ['claim', 'wait']);
  p.artifacts = [];
  let revision = 2;
  await assert.rejects(withStudioAssignment({ ...job, get: async () => ({ ...p, revision: revision++ }) }, assert.fail), /Invalid studio workspace/);
  assert.deepEqual(actions, ['claim', 'wait', 'claim', 'wait']);
  assert.equal(await withStudioAssignment(job, ({ workspace }) => workspace), null);
  assert.deepEqual(actions.slice(-2), ['claim', 'wait']);
  p.assigneeId = 'new';
  await assert.rejects(withStudioAssignment(job, assert.fail), /Invalid studio workspace/);
  assert.equal(actions.length, 6);
});
