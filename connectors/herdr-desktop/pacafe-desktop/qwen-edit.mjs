import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const excluded = 'web_fetch get_goal update_goal tool_call tool_search skill grep_search glob report_findings enter_worktree exit_worktree record_artifact cron_create cron_list cron_delete loop_wakeup read_mcp_resource prune_tool_result agent list_agents task_stop send_message read_file manage_memory search_memory zoom_image'.split(' ');

export function editArgs({ port, model, instruction, excerpt }) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || typeof model !== "string" || !/^[\w./:-]+$/.test(model) || !instruction || !excerpt) throw Error('Expected local model settings and edit context');
  return ['--safe-mode', '--exclude-tools', ...excluded, '--auth-type', 'openai', '--openai-base-url', 'http://127.0.0.1:' + port + '/v1',
    '--openai-api-key', 'ollama', '--model', model, '--telemetry=false', '--max-session-turns', '1', '--system-prompt',
    'Return only the requested replacement code. Do not call tools or describe the edit.', '-o', 'stream-json', '-p', instruction + '\nSource:\n' + excerpt];
}

export async function qwenEdit(options) {
  const started = Date.now();
  const pending = promisify(execFile)('qwen', editArgs(options), { timeout: 200000, maxBuffer: 4 * 1024 * 1024 });
  pending.child.stdin?.end();
  const run = await pending.catch(error => error);
  const lines = (run.stdout ?? '').split('\n').filter(line => line.startsWith('{'));
  const result = lines.map(line => JSON.parse(line)).findLast(row => row.type === 'result');
  return {
    elapsedMs: Date.now() - started, usage: result?.usage ?? null,
    code: run.code ?? (run.signal || result?.is_error || !result ? 1 : 0),
    text: run.code || run.signal || result?.is_error ? null : result?.result ?? null,
  };
}
