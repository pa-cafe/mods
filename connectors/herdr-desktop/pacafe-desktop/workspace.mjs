import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { dirname, join, resolve } from 'node:path';

const limit = 10 * 1024 * 1024;
const sha = data => createHash('sha256').update(data).digest('hex');
const name = 'studio-workspace.json';
const partName = hash => 'studio-' + hash + '.bin';
const valid = path => typeof path === 'string' && path.length <= 512 && path.split('/').every(piece => /^[\p{L}\p{N}@_-][\p{L}\p{N}_. -]*$/u.test(piece) && !/[. ]$/.test(piece));
const check = condition => { if (!condition) throw new Error('Invalid studio workspace'); };
const artifact = (label, attachmentId) => ({ kind: 'log', label, attachmentId });

export async function packWorkspace({ projectId, taskId, artifacts: previous = [] }, entries, upload) {
  check(projectId && taskId);
  const files = [];
  const artifacts = [];
  const parts = new Map();
  let total = 0;
  for (const [path, bytes] of entries) {
    check(valid(path) && Buffer.isBuffer(bytes) && files.length < 1024 && (total += bytes.length) <= 39 * limit);
    const chunks = [];
    for (let offset = 0; offset < bytes.length; offset += limit) {
      const chunk = bytes.subarray(offset, offset + limit);
      const hash = sha(chunk);
      if (!parts.has(hash)) {
        check(parts.size < 39);
        parts.set(hash, chunk);
      }
      chunks.push(hash);
    }
    files.push({ path, size: bytes.length, chunks });
  }
  check(files.length && new Set(files.map(file => file.path.toLowerCase())).size === files.length);
  const manifest = Buffer.from(JSON.stringify({ version: 1, projectId, taskId, files }));
  check(manifest.length <= 1048576);
  for (const [hash, bytes] of parts) {
    const label = partName(hash);
    const prior = previous.find(item => item.file?.name === label && item.file.size === bytes.length && item.label === label);
    artifacts.push(artifact(label, prior?.attachmentId ?? await upload(label, bytes)));
  }
  artifacts.push(artifact(name, await upload(name, manifest)));
  return { hash: sha(manifest), artifacts };
}

async function retry(operation) {
  for (let attempt = 0; ; attempt++) {
    try { return await operation(); }
    catch (error) {
      if (attempt >= 2 || !(error?.retryable || [408, 429, 500, 502, 503, 504].includes(error?.status) ||
        ['ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN'].includes(error?.cause?.code ?? error?.code) || error?.name === 'TimeoutError')) throw error;
      await delay(250 * 2 ** attempt);
    }
  }
}

export async function receiveWorkspace(production, target, read) {
  const { projectId, taskId, artifacts, storyboard } = production;
  check(projectId && taskId && storyboard?.hash && Array.isArray(artifacts));
  const source = label => {
    const matches = artifacts.filter(item => item.label === label && item.file?.name === label);
    check(matches.length === 1);
    return matches[0].file;
  };
  const fetchFile = async (label, hash, max) => {
    const file = source(label);
    check(Number.isSafeInteger(file.size) && file.size > 0 && file.size <= max);
    const bytes = Buffer.alloc(file.size);
    for (let offset = 0; offset < bytes.length;) {
      const size = Math.min(1048576, bytes.length - offset);
      const result = await retry(() => read(file.url, offset, size));
      const metadata = result.structuredContent;
      check(!result.isError && metadata?.offset === offset && metadata.size === file.size && metadata.bytesRead === size);
      const data = metadata.data ?? result.content?.find(item => item.type === 'image')?.data;
      check(typeof data === 'string');
      const part = Buffer.from(data, 'base64');
      check(part.length === size);
      part.copy(bytes, offset);
      offset += size;
    }
    check(sha(bytes) === hash);
    return bytes;
  };
  const manifest = JSON.parse(await fetchFile(name, storyboard.hash, 1048576));
  check(manifest.version === 1 && manifest.projectId === projectId && manifest.taskId === taskId && Array.isArray(manifest.files) && manifest.files.length > 0 && manifest.files.length <= 1024);
  const dest = resolve(target);
  await mkdir(dirname(dest), { recursive: true });
  const cache = join(dirname(dest), '.studio-cache-' + sha(JSON.stringify([projectId, taskId])));
  await mkdir(cache, { recursive: true, mode: 0o700 });
  check((await lstat(cache)).isDirectory());
  const active = new Set();
  let reused = 0;
  const root = await mkdtemp(join(dirname(dest), '.studio-'));
  try {
    let total = 0;
    const seen = new Set();
    for (const { path, size, chunks } of manifest.files) {
      check(valid(path) && !seen.has(path.toLowerCase()) && Number.isSafeInteger(size) && size >= 0 && (total += size) <= 39 * limit && Array.isArray(chunks) && chunks.length === Math.ceil(size / limit));
      seen.add(path.toLowerCase());
      const output = join(root, path);
      await mkdir(dirname(output), { recursive: true });
      await writeFile(output, '', { flag: 'wx', mode: 0o600 });
      let remaining = size;
      for (const hash of chunks) {
        check(/^[a-f0-9]{64}$/.test(hash));
        const size = Math.min(remaining, limit);
        const label = partName(hash);
        check(source(label).size === size);
        const cached = join(cache, hash);
        active.add(hash);
        let bytes;
        const stat = await lstat(cached).catch(error => { if (error.code !== 'ENOENT') throw error; });
        if (stat?.isFile() && stat.size === size) {
          const local = await readFile(cached);
          if (sha(local) === hash) bytes = local;
        }
        if (bytes) reused += size;
        else {
          bytes = await fetchFile(label, hash, size);
          check(bytes.length === size);
          const temp = join(cache, randomUUID());
          try {
            await writeFile(temp, bytes, { flag: 'wx', mode: 0o600 });
            await rename(temp, cached);
          } finally { await rm(temp, { force: true }); }
        }
        await writeFile(output, bytes, { flag: 'a' });
        remaining -= bytes.length;
      }
    }
    check(!await lstat(dest).catch(error => { if (error.code !== 'ENOENT') throw error; }));
    for (const hash of await readdir(cache)) {
      if (/^[a-f0-9]{64}$/.test(hash) && !active.has(hash)) await rm(join(cache, hash), { force: true });
    }
    await rename(root, dest);
    return { bytes: total, files: seen.size, reused, downloaded: total - reused };
  } finally {
    await rm(root, { force: true, recursive: true });
  }
}

export async function withStudioAssignment({ projectId, taskId, agentId, runId, get, status, read, target }, edit) {
  const current = async () => {
    const p = await retry(() => get(projectId));
    check(p.projectId === projectId && p.taskId === taskId && p.assigneeId === agentId && !p.waiting);
    return p;
  };
  const production = await current();
  const { task } = await retry(() => status({ action: 'claim', agentId, taskId, runId, idempotencyKey: 'claim-' + runId }));
  check(task.id === taskId && task.toAgent === agentId && task.runId === runId && task.leaseToken);
  let result = 'Studio work stopped before submission. Check the workspace and retry.';
  try {
    const workspace = production.artifacts.some(item => item.file?.name === name)
      ? await receiveWorkspace(production, target, read) : null;
    check((await current()).revision === production.revision);
    const output = await edit({ production, workspace, task });
    result = 'Studio work submitted for review.';
    return output;
  } finally {
    await retry(() => status({ action: 'wait', agentId, taskId, leaseToken: task.leaseToken, result, idempotencyKey: 'wait-' + runId }));
  }
}
