import { spawn, execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { modelArgs, modelChoice, modelIssue } from './codex-choice.js';

export async function listModels(command) {
  const child = spawn(command, ['app-server', '--listen', 'stdio://'], { cwd: tmpdir(), stdio: ['pipe', 'pipe', 'ignore'], timeout: 20000 });
  const lines = createInterface({ input: child.stdout });
  const send = (id, method, params) => child.stdin.write(JSON.stringify({ id, method, params }) + '\n');
  child.on('error', () => lines.close());
  child.stdin.on('error', () => lines.close());
  let config;
  let models;
  try {
    send(1, 'initialize', { clientInfo: { name: 'pacafe_desktop', version: '1' } });
    for await (const line of lines) {
      const { id, result, error } = JSON.parse(line);
      if (error && id === 3) config = {};
      else if (error) break;
      else if (id === 1) {
        send(undefined, 'initialized');
        send(2, 'model/list', { limit: 100 });
        send(3, 'config/read', {});
      } else if (id === 2) {
        models = result.data.filter(row => !row.hidden).map(row => {
          const efforts = row.supportedReasoningEfforts.map(item => item.reasoningEffort).filter(effort => modelChoice({ model: row.model, effort }));
          return { model: row.model, efforts, effort: row.defaultReasoningEffort, primary: row.isDefault };
        }).filter(row => row.efforts.includes(row.effort));
      } else if (id === 3) config = result.config;
      if (models && config) {
        const current = models.find(row => config.model ? row.model === config.model : row.primary);
        const effort = config.model_reasoning_effort ?? current?.effort;
        return { models, current: current?.efforts.includes(effort) ? modelChoice({ ...current, effort }) : null };
      }
    }
    throw new Error('Codex model list unavailable');
  } finally {
    lines.close();
    child.stdin.end();
    child.kill();
  }
}

export async function testModel(command, choice) {
  if (!modelChoice(choice)) return { issue: 'invalid' };
  const cwd = await mkdtemp(join(tmpdir(), 'pacafe-model-'));
  try {
    const run = promisify(execFile)(command, ['exec', '--ephemeral', '--skip-git-repo-check',
      '--sandbox', 'read-only', '--disable', 'hooks', ...modelArgs(choice),
      'Reply with exactly PA_CAFE_OK. Do not use tools or read any files.'],
      { cwd, timeout: 60000, maxBuffer: 256 * 1024 });
    run.child.stdin.end();
    const { stdout } = await run;
    return stdout.trim() === 'PA_CAFE_OK' ? { verified: modelChoice(choice) } : { issue: 'unknown' };
  } catch (error) {
    return { issue: error.killed ? 'timeout' : modelIssue(error.stderr ?? '') };
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
