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
  assert.deepEqual((await readdir(root)).filter(n => !n.startsWith(".studio-cache-")), []);
  data[0] = 4;
  assert.deepEqual(await receiveWorkspace(p, dest, read), { files: 3, bytes: data.length + 5, reused: 0, downloaded: data.length + 5 });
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

test('only the latest manifest and missing or corrupted chunks cross the network', async t => {
  const root = await mkdtemp(join(tmpdir(), 'delta-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const job = { projectId: 'project', taskId: 'task' };
  const remote = new Map();
  const reads = [];
  const get = async (url, offset, size) => {
    reads.push(url);
    const data = remote.get(url);
    return { structuredContent: { size: data.length, offset, bytesRead: size, data: data.toString('base64') } };
  };
  async function submit(text) {
    const { hash, artifacts } = await packWorkspace(job, [['sound', Buffer.from('wave')], ['edit', Buffer.from(text)]], async (name, bytes) => {
      remote.set(name, bytes);
      return name;
    });
    job.storyboard = { hash };
    job.artifacts = artifacts.map(a => ({ ...a, file: { name: a.label, url: a.label, size: remote.get(a.label).length } }));
  }
  await submit('one');
  await receiveWorkspace(job, join(root, 'v1'), get);
  reads.length = 0;
  await submit('two');
  assert.equal((await receiveWorkspace(job, join(root, 'v2'), get)).reused, 4);
  assert.deepEqual(reads, ['studio-workspace.json', job.artifacts[1].label]);
  const cache = join(root, (await readdir(root)).find(n => n.startsWith('.studio-cache-')));
  assert.equal((await readdir(cache)).length, 2);
  const { writeFile } = await import('node:fs/promises');
  await writeFile(join(cache, job.artifacts[0].label.slice(7, -4)), 'oops');
  reads.length = 0;
  await receiveWorkspace(job, join(root, 'v3'), get);
  assert.deepEqual(reads, ['studio-workspace.json', job.artifacts[0].label]);
  assert.equal(await readFile(join(root, 'v3', 'sound'), 'utf8'), 'wave');
});

test('loss of claim and release receipts retries identical writes without replaying the edit', async () => {
  const { withStudioAssignment } = await import('../pacafe-desktop/workspace.mjs');
  const calls = [];
  const task = { id: 'task', toAgent: 'resident', runId: 'assignment', leaseToken: 'lease' };
  const status = async args => {
    calls.push(args);
    if (calls.length % 2) throw Object.assign(Error('retry'), { status: 503 });
    return { task };
  };
  const p = { taskId: task.id, projectId: 'project', assigneeId: task.toAgent, revision: 2, artifacts: [] };
  let edits = 0;
  await withStudioAssignment({ projectId: p.projectId, taskId: task.id, agentId: task.toAgent, runId: task.runId, status, get: async () => p }, () => ++edits);
  assert.equal(edits, 1);
  assert.equal(calls.length, 4);
  assert.deepEqual(calls[0], calls[1]);
  assert.deepEqual(calls[2], calls[3]);
});

test('offline edits use one local turn without the default tool catalog', async () => {
  const { editArgs } = await import('../pacafe-desktop/qwen-edit.mjs');
  const options = { port: 11434, model: 'local', instruction: 'change border', excerpt: 'width = 3' };
  const args = editArgs(options);
  assert.ok(args.includes('http://127.0.0.1:11434/v1'));
  assert.ok(args.includes('--exclude-tools') && args.includes('tool_call') && args.includes('read_file'));
  assert.equal(args.at(-1), 'change border\nSource:\nwidth = 3');
  assert.throws(() => editArgs({ ...options, port: 'external' }));
});
