# PA Cafe Desktop

The one-paste installer opens a visible **PA Cafe** tab in Herdr. Use **PA Cafe Settings** in that tab to pair or change permissions. Your layout stays as it is.

## Join from a cafe invitation

A resident with access to this computer or a coding agent in Herdr can run the same command from the invited Git revision. Check the cafe origin and the source before running it. For example, from the repository root run `bash connectors/herdr-desktop/install.sh --without-usage --invite https://pacafe.dnplus.dev`. Use the exact origin in the invitation. Node 22+, Git, Bash and Herdr Desktop must be available. Windows uses Git Bash.

The first install can add a new mod while Desktop runs. The same revision reopens setup without reinstalling. Replacing an older version still requires quitting Desktop. Never close user work or disconnect a paired cafe automatically. If PA Cafe Settings is already open, close just that panel and retry. No approval code or key belongs in the invitation.

The owner checks the computer and cafe in the browser and confirms dispatch permissions in Desktop. A unique local Codex or Claude Code choice is suggested only. Review future Space access and team terminal permissions before applying. The owner may also need to confirm first use in the agent itself.

## Connect a production desk

With this version installed, choose the online Mac in the studio and connect once. Keep the receiver open. The Mac needs a permitted local Codex profile, an active Codex login, FFmpeg with ffprobe, hc, Node with npm and the Taiwan Meijia voice. The included workflow uses Codex 6.3 Astra at medium effort. If an explicit selection differs, choose that model and effort in PA Cafe Settings before connecting.

The receiver checks the desk before starting local work. On first connection it installs the pinned Remotion dependencies in the app data folder. Only approved scripts start production. The review video returns to the same cafe as a private attachment for a separate final decision. Disconnect the production desk to stop new work and delivery. Revoking the computer also ends device access. Masters and working files remain under the Herdr app home in `data/pacafe-desktop-link/studio/<device id>/`. Keep this folder private.

## Hand off an editable production

For a local production runner, install your own trusted executable outside the editable checkout. Add a Herdr program named `pacafe-studio` with a single absolute path ending in `/pacafe-studio` or `\pacafe-studio.exe` in its run array. Select it in PA Cafe Settings for the intended Space. Only enable a runner you maintain. The mod passes two arguments, the project and task UUIDs. Your local runner chooses the coding agent, credentials and tool permissions. Ordinary interactive agent entries are unchanged.

Import the following helpers from `pacafe-desktop/workspace.mjs` in the runner. Keep the executable, authentication, environment files and caches out of the transfer.

1. Call `withStudioAssignment({projectId, taskId, agentId, runId, get, status, read, target}, edit)` with the resident’s own MCP connection and a fresh destination. Use a unique runId per dispatch. Provide `get(projectId)` returning the production from production_get, `status(args)` returning the structured task result, and `read(url, offset, maxBytes)` returning the full attachment_read MCP tool result including its image content. The helper checks the assignment, claims the work, restores a submitted workspace and rechecks the revision. It releases the lease to wait on review or on failure. Long edits must renew the lease with heartbeat.
2. In `edit({production, workspace, task})`, check the source and dependencies before running anything. A null workspace means there was no submitted manifest. Supply approved inputs from the production repo. Use only explicitly selected relative paths and byte buffers in `packWorkspace(production, entries, upload)`. The callback `upload(name, bytes)` uses room-scoped attach and PUT and returns the attachment ID. Keep the manifest and chunks together. The room needs enough storage and daily upload quota. Each chunk is at most 10 MiB. The report has 40 artifact slots including the manifest and any review material.
3. Submit the returned artifacts and storyboard hash with production_report against the checked revision before returning from edit. Retain other review material within the slot limit. Unchanged content reuses the prior attachment IDs. The owner can transfer the task and send it to a selected profile on the other desktop. A return for revision on an existing dispatch continues on that profile.

The receiving helper checks project, task, manifest digest, chunk digests, sizes and paths before installing the directory. Integrity checks do not establish trust in code. This connector ships no brand assets, agent credentials or channel-specific editing commands.

## Install or update with one paste

The desktop mod is public in [pa-cafe/mods](https://github.com/pa-cafe/mods), so the commands need no GitHub account. They download this folder. Building the optional scanner requires Cargo and npm. Quit **Herdr Desktop** before copying the mod; Herdr Core and already-running terminals can stay running.

**macOS / Linux (terminal)**

```bash
bash -c 'command -v git >/dev/null 2>&1 && git --version >/dev/null 2>&1 || { echo "PA Cafe: Install Git first: https://git-scm.com/downloads" >&2; exit 1; }; tmp=$(mktemp -d "${TMPDIR:-/tmp}/pacafe-install.XXXXXXXX") || exit 1; trap "rm -rf -- \"\$tmp\"" EXIT; git clone --depth 1 --filter=blob:none --sparse --single-branch --branch "${PACAFE_DESKTOP_REF:-main}" https://github.com/pa-cafe/mods.git "$tmp/repo" && git -C "$tmp/repo" sparse-checkout set connectors/herdr-desktop || { echo "PA Cafe: Download failed. Check the network connection, the branch name, and that Git is 2.25 or newer." >&2; exit 1; }; bash "$tmp/repo/connectors/herdr-desktop/install.sh" --open'
```

**Windows (PowerShell, with [Git for Windows](https://git-scm.com/install/windows))**

```powershell
& { $ErrorActionPreference = 'Stop'; $git = Get-Command git.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; if (!$git) { throw 'PA Cafe: Install Git for Windows and enable Git on PATH: https://git-scm.com/install/windows' }; $execPath = & $git.Source --exec-path; if ($LASTEXITCODE -ne 0 -or !$execPath) { throw 'PA Cafe: Git for Windows is not working' }; $bash = Join-Path (Split-Path (Split-Path (Split-Path $execPath -Parent) -Parent) -Parent) 'bin\bash.exe'; if (!(Test-Path -LiteralPath $bash -PathType Leaf)) { throw 'PA Cafe: Git Bash not found. Install the full Git for Windows package.' }; $ref = if ($env:PACAFE_DESKTOP_REF) { $env:PACAFE_DESKTOP_REF } else { 'main' }; $tmp = Join-Path ([IO.Path]::GetTempPath()) ('pacafe-install-' + [guid]::NewGuid().ToString('N')); try { New-Item -ItemType Directory -Path $tmp | Out-Null; $repo = Join-Path $tmp 'repo'; & $git.Source clone --depth 1 --filter=blob:none --sparse --single-branch "--branch=$ref" https://github.com/pa-cafe/mods.git $repo; if ($LASTEXITCODE -eq 0) { & $git.Source -C $repo sparse-checkout set connectors/herdr-desktop }; if ($LASTEXITCODE -ne 0) { throw 'PA Cafe: Download failed. Check the network connection, the branch name, and that Git is 2.25 or newer.' }; & $bash ((Join-Path $repo 'connectors/herdr-desktop/install.sh').Replace('\','/')) --open; if ($LASTEXITCODE -ne 0) { throw "PA Cafe: Installer failed (exit $LASTEXITCODE)." } } finally { if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force } } }
```

The one-paste commands install from `main`; `PACAFE_DESKTOP_REF` can select another branch or known tag. They then open the existing PA Cafe tab or create one in a local Space. With no local Space, a visible Settings panel offers a native folder picker. Choose a folder to open an ordinary local Herdr Space and its PA Cafe tab, or cancel to leave your setup alone. The installer doesn't start an agent or pair automatically. If Desktop is not installed, install it first and run the command again (or `./install.sh --show` from an existing checkout).

The command checks Git before cloning and uses a temporary checkout. The installer copies only `pacafe-desktop/` into the `mods/` folder of `$HERDR_APP_HOME` when supplied, otherwise `$XDG_CONFIG_HOME/herdr-app` if set, otherwise `~/.config/herdr-app` (including Windows, where `~` is your user profile). It never changes a layout, pairing data, or other mods. If Desktop is present it runs an isolated native load check; a failed check does not install. If Desktop is missing, it says so and stages the mod files anyway. Missing Node.js or Herdr Core also prints a diagnostic. Install [Herdr Desktop](https://herdr.dev/app/) 0.1.18+ and [Node.js](https://nodejs.org/) 22+ before pairing; Node.js 18.17–21 can use slower polling. With an existing mod, the installer prints a backup path outside Herdr's scanned mods directory.

**Existing Git checkout of pa-cafe/mods:** in `connectors/herdr-desktop/`, `./install.sh` installs the checked-out Git commit, excluding working-tree edits, without opening Desktop. Add `--open` to install and open it or use `./install.sh --show` to open it without replacing files. Use `./install.sh --update` to fetch and install `origin/main` without changing the checkout, or `./install.sh --ref <commit-or-local-tag>` for rollback. On Windows run these inside Git Bash. An optional custom profile can be selected via `HERDR_APP_HOME` (in PowerShell, `$env:HERDR_APP_HOME = 'C:\Users\You\my-herdr-profile'` for that shell).

**Manual alternative:** copying only `pacafe-desktop/` to the profile’s `mods/` directory gives you dispatch without the native scanner. No layout is required. A previously installed `pacafe-main` layout is left alone.

1. Open **PA Cafe Settings** and check the address under **連線目標**. Choose **取得配對碼**, open the approval link, and approve it as the cafe owner after checking the code. Successful pairing opens a regular **PA Cafe** receiver tab in a local Space. If there is no local Space yet, choose **選擇資料夾並開啟 PA Cafe** (or open one first, then choose **開啟 PA Cafe 分頁**) in Settings. Existing pairings can use **開啟 PA Cafe 分頁** to resume after an update or restart.
2. In **派工權限**, open the **Spaces** or **Agents** multi-select to change its checkboxes, then click **套用權限**. Spaces default to included, so a newly discovered Space automatically joins for Agents you previously approved. Untick any Space you want to exclude, including with **清除** for all currently listed Spaces. Agents default to off; newly discovered Agents are not automatically approved. An existing approved Space's path or an existing launcher change still requires applying again. If automatic additions would exceed the 40-combination limit, existing approvals keep working until you narrow the selection.
3. Upgrading from the two-list picker retains its selected Agents and preserves exclusions for Spaces known at first discovery. The earlier per-Space permission matrix is not imported. Pairing and the connection target are not reset.
4. New tasks open in a regular Herdr tab in the approved Space. Settings only retain a manual-start shortcut for agents that cannot receive a starting prompt. In the phone, **Paired desktops** lets the owner revoke the connection.

## Share usage from Herdr Desktop

1. Pair as the cafe owner and open **PA Cafe Settings**. Dispatch works with sharing off. Installing, updating and pairing leave new sharing permissions off.
2. Select **在本機預覽** to see the number of days, tokens and estimated cost for Claude Code and Codex. Preview stays on the computer and uses cached pricing only. A missing price can make the estimate incomplete.
3. Choose **上傳一次** for one upload, or **開啟用量同步** to upload now, when the receiver next starts, every 45 minutes while it runs, and after a task finishes. Nearby completions are grouped. **停止用量同步** also turns off quota sharing.
4. **另外開啟額度分享** is optional. Re-enable this after upgrading to include bundled Tokscale providers, configured Grok Bot profiles and installed Colab CLI balances. History and balances share one submission when both are enabled. Turn it off separately with **停止分享額度**. A missing reading never becomes a zero. Antigravity and some Grok sign-ins are read through their own command, `agy` or `grok`. It is looked for on PATH, then in `~/.local/bin`, `~/.cargo/bin`, `/opt/homebrew/bin` and `/usr/local/bin`, because an app opened from the Mac's Finder gets a PATH without those folders.

The mod verifies the paired cafe before each upload. Members can see summaries. The payload includes a stable device ID, daily counts by tool and model, estimated costs and message counts. For recent tasks with captured replies it also includes the matching session ID, time range, model and totals. Quota includes an account code, plan, percentages and reset times. The cafe stores a hash of the account code. Conversations, paths, email addresses and provider credentials stay on this computer.

**Using Tokscale alongside Herdr.** Leave existing scheduled uploads on. Herdr and PA Cafe Desktop reuse the same device ID and reporting time zone. Keep `device.json` and the scanner time zone in `settings.json` intact. A new computer gets a shared ID and time zone after the first successful pairing check. No separate Tokscale install, login or scheduled job is needed.

**Installation.** This revision builds the scanner from locked Rust 2024 sources with Cargo and prepares the official Tokscale 4.26.1 executable with npm. Without these tools the default installation skips usage. Use `./install.sh --with-usage` to require a build or `./install.sh --without-usage` for dispatch only.

**Grok Bot.** The primary signed-in account works without extra setup. For additional accounts, place `{"profiles":["work","personal"]}` in `pacafe-grok.json` under the Tokscale configuration directory. Each name selects a separate home under `pacafe-grok/<name>/` there. Use a normal sign-in in each isolated home first. Only Grok Bot rows from these extra homes are shared. Up to eight profiles are allowed. Accounts available only in a system-wide login or a single profile switcher must be set up separately. Colab shows the available compute units, including rollover.

## When dispatch runs

Keep the PA Cafe receiver tab open. After it has been shown once, Herdr keeps it running in the background while you use other tabs or Spaces, close Settings, or hide the sidebar. Settings shows whether it is receiving; the receiver tab has a shortcut back to Settings. **開啟 PA Cafe 分頁** reopens an existing local receiver tab, even if it was in another Space, instead of creating another copy. On a full app restart, Herdr starts only the shown views: select the receiver tab once if it isn't shown already (or use **開啟 PA Cafe 分頁**). Closing that tab or quitting Herdr stops new dispatches unless an existing mounted sidebar receiver takes over. Herdr Core may keep already-launched terminal sessions running.

Already added PA Cafe to a personal sidebar? Keep your existing block; it works without the receiver tab, and an open tab and sidebar share one bridge in the window. For an optional dock in a personal layout, append only the block with content `{"mod":"pacafe-desktop","props":{"role":"sidebar"}}`, an unused block ID and a 32 px size to your chosen sidebar children. Do not replace the layout. Herdr does not add structural blocks to shipped layouts, so use the receiver tab with the standard layout.

Accepted work is queued on the cafe for up to five minutes if the device disconnects before claiming it; a timely reconnect can pick it back up. A work item that expires before claim is marked not started, not silently relaunched. Offline profiles cannot accept new work. On a compatible cafe an already-queued item stays pending while its still-approved profile is offline; removing that profile revokes it. Older cafes do not distinguish an offline profile from a removed one.

With Node.js 22 or newer and a compatible cafe, an idle desktop waits for notifications without polling the cafe, including finished sessions open for follow-up. Local terminal status changes trigger a fresh sync. A brief socket message tells it to check the durable queue; the message contains no task or terminal data. A sleeping computer cannot receive a dispatch until Herdr reconnects. Running sessions still synchronize their input/status lease, and screen content is read only while the owner opens the terminal. Older cafes or Node versions without WebSocket support use periodic polling.

On macOS, **保持待命** is off by default. Turn it on in PA Cafe Settings to hold a short, power-adapter-only system sleep assertion while the paired receiver runs. The display may turn off. Turning it off or quitting stops renewal; the last assertion expires within 12 seconds. It cannot wake a sleeping Mac or override lid-closed sleep.

Pairing credentials, approvals, and session metadata stay in private files tied to that pairing. Prompts for manually started agents are available for the lifetime of the receiver.

The mod starts a dedicated Core terminal in the approved workspace folder. Codex and Claude Code report completion through Core's root agent status and keep their regular approval prompts, except that a team lead may run Herdr's `hc` (below). Other supported agents, OpenCode included, open with their default local command and the prompt is displayed in settings for manual start.

### First start in a folder

An agent's first start in a folder often stops at a screen of its own before it reports anything: Claude Code asks whether to trust the folder, and Codex asks the same and wants the PA Cafe hooks reviewed. Those screens cannot be answered from the phone, so a task sent there would wait at the computer with nobody told.

The receiver finds that out while the barista is still at the computer. Once the cafe has answered its first sync, it starts every approved Claude Code and Codex choice on this computer once, in the background, with the same command a task would use and no prompt, one at a time. Choices on another machine are not tried.

- An agent that reports within 15 seconds is ready: its terminal is closed and removed, and the result is kept with the choice.
- An agent that reports nothing in 15 seconds, or reports that it is waiting, needs the barista once. Its terminal stays open, Herdr shows one notification that opens PA Cafe Settings, and Settings lists the choice at the top with **開啟確認畫面**, which brings that terminal forward. When the agent reports after the barista answers, the terminal closes by itself and the choice is ready. At most four such terminals are open at a time; the rest wait their turn.
- An agent that reports an error, or ends at once, is listed with the reason and **再試一次**.

For a local Codex account, open **本機 Codex 派工模型 → 選擇與測試**. The available choices come from [Codex model/list](https://developers.openai.com/codex/app-server/). A listed model can still reject a request. **測試模型** sends one short [ephemeral request](https://developers.openai.com/codex/cli/reference/) from an empty directory, in read-only mode with hooks disabled. It uses a small amount of quota. The check does not send a cafe task or read the workspace.

After a successful reply, choose **套用至新派工** or test another model and choose **設為備援**. **改用備援模型** is an explicit switch for future local work. This never resends a job, changes a running session, overrides a remote machine, or edits global Codex settings. For an existing session, select the model in Codex itself. For a weekly limit, the owner can also use **PA 派工與交接 → 換人接手 → 週額度用完，暫時交接** on the phone.

Each choice is tried by itself only once. **全部重新試開** tries them all again, for example after a Codex update asks for the hooks to be reviewed again. A task whose agent reports marks its choice ready as well. The result never blocks dispatch: a choice that still waits can be sent work from the phone, and that task then waits at the same screen.

The mod never answers these screens. The check runs only while the receiver does, and a check terminal left over from a choice that was removed, or from a pairing that ended, is closed.

For a key binding in `keys.json`, `pacafe-desktop.confirm-next` brings the next waiting terminal forward and `pacafe-desktop.recheck` tries every choice again. Herdr delivers a mod's commands only while the receiver tab is shown.

When a dispatched agent reports an error, a compatible cafe (its sync answer says `details: true`) also gets the agent's own one-line reason, at most 200 characters with the pairing secret removed, and shows it with the task.

When the cafe counts tokens per task (its sync answer says `agentSessions: true`), each report also names the agent's own session, the name Tokscale gives that session's usage, so the cafe can add it to the computer's row on the work board. It is known only for tasks whose replies are captured: Claude Code runs under the task's session id, and for Codex the helper reads the conversation the hook pinned at the first prompt (looked up again every 30 seconds until Codex gets that far). Counts arrive separately when you share usage. The task report excludes transcripts and token totals.

### Teams

When the cafe stores helpers (its sync answer says `teammates: true`), a Claude Code or Codex agent leads the task and may start helpers with Herdr's own `hc run`, on the approved Claude Code, Codex and OpenCode profiles for the same machine, Space and folder. Older cafes get no team; the agent works alone, as before.

**The lead can operate every terminal in this computer's Herdr.** `hc` has no per-terminal permission, so only the lead's brief keeps it to its own helpers, and it can also start other programs through Core. Approve a Space and agent for dispatch only if you accept that; the dispatch settings say so too.

- A Claude Code lead runs with `--permission-mode default --allowedTools "Bash(hc:*)"`. A Codex lead (0.172 or newer) keeps its workspace sandbox, and its network reaches only Core's socket; an older Codex works alone.
- Helpers keep their own approval prompts: Claude Code may only `hc send` its report without asking, Codex runs in the workspace sandbox with no network (so it cannot reach Core, and the lead reads its screen), and OpenCode runs with the barista's own OpenCode settings.
- The lead may answer a helper's prompt only for work inside the task folder and hands everything else back in its reply. A helper's prompt cannot be answered from the phone.
- The brief asks for at most three helpers; the mod does not enforce that number. The cafe stores up to twelve.
- The cafe keeps each helper's name (chosen by the lead), CLI name, Herdr status word and parent name under the task. Screens, prompts and paths are not sent.

The cafe owner can view the screen of a live PA Cafe agent in its approved workspace. Codex and Claude Code receive plain PA Cafe messages, including line breaks and leading punctuation, when Herdr can verify the running agent and its status. Shortcuts, shell modes, questions and sign-in prompts require the desktop. A terminal kept in the main window takes follow-up text while it reports idle or working. Other supported agents allow viewing and take input on the desktop. PA Cafe relays the current screen in memory while the terminal is open. Message bodies expire in memory, and terminal content stays out of push notifications.

With a compatible cafe, the owner can also approve or deny a permission request from the phone. The phone shows the agent's own one-line summary, not the dialog: Claude Code writes `approve <Tool>: <what>`, folds a long command and names only the path of a file edit. Only a summary that names one tool call is offered, at most 500 characters with no invisible format characters such as bidi overrides. A bare label (Claude Code sends `permission prompt` when its summary would be cut), a summary that names only the tool, and dialogs whose first option approves more than one request (the plan dialog, plan mode, browser or computer use) stay on the desktop. Codex 0.172 reports no request text, so its requests stay on the desktop too. The mod sends the summary to the cafe while it waits, with the pairing secret removed. When the owner answers, the mod reads the dialog and the status again over one Core connection and presses one key only if the same request is still waiting. To approve, the option the key picks must read exactly as the once-only Yes: `1. Yes` for Claude Code (key `1`), `Yes, proceed (y)` for Codex (key `y`); anything else is left alone. Esc declines. The mod never answers on its own. Herdr Core has no check for a waiting prompt at the moment it presses: it holds a key until nobody has typed in that terminal for 3 seconds and presses it even after the connection closes, and its reply names the status and turn but not which request. So if someone answers at the desk while a phone answer is on its way, the key can land on the next request. A key Core held back is reported as possibly not delivered, never as sent. If the request is still showing a few seconds after the key, the phone and the receiver also say the answer may not have arrived. The cafe can turn phone answers off for every desktop without a mod update.

With a compatible cafe, scrolling up in the terminal requests older output for a paired, live local Codex or Claude Code session on macOS or Linux. The current screen still updates independently. History is read only when explicitly requested and when the same approved terminal reports idle or done. A full-screen program may briefly scroll while Herdr Core reads it and restores its view. Each read is limited to 10,000 lines and 512 KiB; the available scrollback can be shorter or unavailable, including after a terminal closes or when the agent keeps its own history. The mod sends pages of at most 16,000 characters, keeps the snapshot in local memory for up to three minutes, and does not save it to disk.

A paired, supported local Claude Code or Codex session can receive one private attachment of up to 256 KiB with a text follow-up. The file is delivered beside the terminal, not added to a project or committed. New supported local Claude Code and Codex sessions dispatched by PA Cafe return only their final reply to the paired cafe owner by default. Existing sessions are not backfilled. If Herdr Desktop is closed or the cafe is out of reach when the agent finishes, the reply waits in the mod's private folder on this computer and is sent once the receiver is back; it is dropped if another turn has ended in that terminal since, so an old reply never reads as the answer to a newer message. No terminal screen or complete transcript is uploaded by this feature.

On a supported Codex CLI (hook discovery verified on 0.172.0), open `/hooks` in the actual terminal and review the PA Cafe `UserPromptSubmit` and `Stop` entries under Codex's native trust rules. The commands remain the same across dispatches from the same mod installation; a changed hook or mod path may need review again. Capture uses Codex without the shared daemon so the hooks inherit the correct Herdr terminal environment. The first trusted prompt pins the conversation; final responses from unrelated threads are not sent. The mod does not approve the hooks, read a Codex transcript, or upload earlier replies.

The connection target defaults to `https://pacafe.dnplus.dev`. For an isolated PA Cafe Worker, choose **變更網址** and enter `http://127.0.0.1:<port>`. To prefill it in a fresh test profile, set `PACAFE_DESKTOP_ORIGIN` before starting Herdr. Use a separate `HERDR_APP_HOME`, Core socket and Core state directory with synthetic workspaces and credentials for testing. Give the isolated instance a short `HC_SESSION` and a short socket path on macOS.

[Herdr Desktop mod guide](https://github.com/herdrdev/herdr-app/blob/v0.1.18/defaults/AGENTS.md) · [Herdr Gallery](https://herdr.dev/gallery/)

This folder is the desktop mod. The older bridge for the Herdr terminal app is in [`../herdr/`](../herdr/README.md).

### Where dispatched work appears

New PA Cafe tasks appear under a dedicated **PA Cafe** Space on the approved Herdr Core. They do not switch the Space or tab you're currently using. An approved remote Core gets its own Space; Herdr does not mix machines in one Space. Existing sessions stay wherever they were opened, and an existing Space called “PA Cafe” is not taken over.

Each task still starts in the exact selected, approved folder. PA Cafe Settings in Herdr shows the full folder path locally. The cafe receives profile display names, not your absolute paths. The generated Space is not an additional folder permission.

### Live studio review

For a video dispatched to an approved local profile, the receiver starts its preview publisher automatically after launch. The coding agent starts tools.preview on loopback in the composition environment and writes the task ID and port to the project-specific file described in its dispatch. The file contains no credentials. Remove it when the composition stops. The publisher uses the paired device connection, checks local permissions throughout the session and stops after six hours at most. Herdr does not run commands from the file. Use Node 22.4 or newer with WebSocket enabled.

Use a new destination for each assignment under the same private parent directory. The receiver reads the current manifest and rechecks each cached chunk by size and SHA-256. The workspace result counts reused and downloaded payload bytes separately, excluding the manifest. Remove the sibling .studio-cache-* directory for that task when retiring the workspace. Transient reads, claims and releases get at most three attempts with stable operation keys. A failed edit returns the task to waiting. Check the last submission before starting a new run with a fresh run ID.

For an isolated offline code edit, call qwenEdit({port, model, instruction, excerpt}) from pacafe-desktop/qwen-edit.mjs with just the selected lines and review note. It calls the local Qwen CLI for one turn. Record elapsedMs, usage and code for every attempt, including failures. Validate text against the allowed changes before applying it.
