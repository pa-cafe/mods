# PA Cafe for Orca

Connect [Orca](https://github.com/stablyai/orca) (v1.4.326+) to your PA Cafe for:

1. **Status Notifications (`Orca`)**: notifies PA Cafe when coding agents finish (`done`, verified after 15 s) or wait for input/approval (`blocked` / `waiting`).
2. **Remote Task Dispatch**: pairs Orca as a computer in PA Cafe so you can start new worktree agents or follow up on existing tasks from your phone or residents (after owner approval).

## Install

Install from a local clone of `pa-cafe/mods` (Orca v1.4.326 installs local directories rather than GitHub monorepo `/tree/` subdirectory URLs) or a custom catalog:

```sh
git clone https://github.com/pa-cafe/mods.git
orca plugin install ./mods/connectors/orca
```

During installation, review and approve the requested plugin capabilities:

- `agent:read`, `workspace:read` — read coding agent status and list your Orca projects/workspaces.
- `workspace:create`, `agent:launch`, `terminal:send`, `workspace:write` — create new worktrees, launch agents, and deliver approved follow-up messages.
- `terminal:read` — read the end of a dispatched terminal **only** if you explicitly enable **"Share final replies from dispatched tasks"** in plugin settings (disabled by default).
- `secrets:own`, `storage:own`, `settings:own` — store pairing secrets in Orca's encrypted secret store and keep local allowlist/session state.
- `notifications:show` — notify you if PA Cafe revokes the connection.

## Pairing & Disconnecting

### 1. Status Notifications
1. Open the **PA Cafe** sidebar panel in Orca.
2. Click **Pair status notifications**, open the PA Cafe link (or visit `https://pacafe.dnplus.dev/?orca=<CODE>`), and approve the connection.
3. PA Cafe creates an **Orca** source under **Settings → External sources** with default 45 s dedupe / 15 m quiet reset.
4. Click **Disconnect notifications** in the plugin panel to send a signed `DELETE` request (`{"type":"pacafe.orca.disconnect"}`) and erase the local signing secret.

### 2. Remote Task Dispatch
1. In the **PA Cafe** panel, click **Pair remote dispatch**, open the approval link (`?orcaDesktop=<CODE>`), and approve pairing.
2. Select which **Project + Agent** combinations are permitted for dispatch. Non-selected projects and agents are never exposed or launched.
3. (Optional) Enable **Share final terminal replies back to PA Cafe** only if you explicitly want finished turn tails sent to PA Cafe.
4. Click **Disconnect dispatch** in Orca (or **Revoke access** in PA Cafe Settings → External sources → Orca) to immediately stop dispatch and wipe local credentials.

## Privacy & Data Sent

- **Status Notifications (`pane.agent_status_changed`)**: sends only `pane_id`, `workspace_id`, `agent_status` (`done` or `blocked`), and `agent` kind (if known), signed with Standard Webhooks v1 headers (`webhook-id`, `webhook-timestamp`, `webhook-signature`). Never sends pane titles, prompts, terminal output, or replies.
- **Remote Dispatch**: syncs only allowlisted `(project name, agent)` profiles and dispatched task status/outcomes (`working`, `blocked`, `turn-finished`, `agent-error`, `ended`). Terminal output is never read or sent unless `shareReplies` is explicitly turned on by the owner.
- **Excluded**: does not connect to Orca Cloud bot webhooks or Orca mobile relay (`relay.onorca.dev`), and never streams live terminal screens.
