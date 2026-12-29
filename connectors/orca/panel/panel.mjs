const app = document.getElementById('app');

let currentState = null;
let uiError = '';

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

async function request(name, input = {}) {
  uiError = '';
  try {
    currentState = await window.orca.plugin.request(name, input);
    render();
  } catch (error) {
    uiError = error instanceof Error ? error.message : String(error);
    render();
  }
}

function renderPairing(pairing, startAction, cancelAction) {
  if (!pairing) return '';
  return `
    <div style="margin-top:8px">
      <div class="muted">Enter this code in PA Cafe to approve connection:</div>
      <div class="code">${escapeHtml(pairing.userCode)}</div>
      <div class="row">
        <button type="button" class="primary" data-open-url="${escapeHtml(pairing.verificationUrl)}">Open PA Cafe</button>
        <button type="button" data-action="${cancelAction}">Cancel</button>
      </div>
      ${pairing.error ? `<div class="error">${escapeHtml(pairing.error)}</div>` : ''}
    </div>
  `;
}

function renderAllowlist(state) {
  const dispatch = state.dispatch || {};
  const projects = (Array.isArray(dispatch.projects) ? dispatch.projects : []).filter(
    project => project && project.kind !== 'folder',
  );
  const agents = Array.isArray(dispatch.supportedAgents) ? dispatch.supportedAgents : [];
  const enabledKeys = new Set(
    (dispatch.allowlist || [])
      .filter(item => item.enabled !== false)
      .map(item => `${item.projectId}:${item.hostId || ''}:${item.agent}`),
  );

  if (!projects.length) {
    return `<div class="muted">No Orca projects loaded yet. Click Refresh projects.</div>`;
  }
  return projects
    .map(project => {
      const checks = agents
        .map(agent => {
          const key = `${project.id}:${project.hostId || ''}:${agent}`;
          const checked = enabledKeys.has(key) ? 'checked' : '';
          return `<label class="check"><input type="checkbox" data-allow-project="${escapeHtml(project.id)}" data-allow-name="${escapeHtml(project.name)}" data-allow-host="${escapeHtml(project.hostId || '')}" data-allow-agent="${escapeHtml(agent)}" ${checked} /> ${escapeHtml(agent)}</label>`;
        })
        .join('');
      return `
        <div class="allowlist-project">
          <strong>${escapeHtml(project.name)}</strong>
          <div class="agent-checks">${checks}</div>
        </div>
      `;
    })
    .join('');
}

function render() {
  if (!app || !currentState) return;
  const state = currentState;
  const notify = state.notify || {};
  const desktop = state.desktop || {};
  const dispatch = state.dispatch || {};
  const sessions = Array.isArray(dispatch.sessions) ? dispatch.sessions : [];

  const notifyBadge = notify.connected
    ? `<span class="badge ok">Connected (${escapeHtml(notify.house || 'cafe')})</span>`
    : `<span class="badge">Not paired</span>`;

  const desktopBadge = desktop.connected
    ? `<span class="badge ok">${escapeHtml(desktop.wakeStatus || 'connected')} (${escapeHtml(desktop.house || 'cafe')})</span>`
    : desktop.wakeStatus === 'revoked'
      ? `<span class="badge warn">Revoked</span>`
      : `<span class="badge">Not paired</span>`;

  app.innerHTML = `
    <section>
      <h2>PA Cafe Server</h2>
      <div class="row">
        <input id="cafe-url" type="url" value="${escapeHtml(state.cafeOrigin || 'https://pacafe.dnplus.dev')}" />
        <button type="button" data-save-url="1">Save URL</button>
      </div>
    </section>

    <section>
      <h2>Status Notifications ${notifyBadge}</h2>
      <p class="muted">Sends only pane ID, workspace ID, status (done / blocked), and agent kind.</p>
      ${
        notify.connected
          ? `<div class="row"><button type="button" class="danger" data-action="disconnectNotify">Disconnect notifications</button></div>`
          : notify.pairing
            ? renderPairing(notify.pairing, 'startNotifyPairing', 'cancelNotifyPairing')
            : `<div class="row"><button type="button" class="primary" data-action="startNotifyPairing">Pair status notifications</button></div>`
      }
    </section>

    <section>
      <h2>Remote Task Dispatch ${desktopBadge}</h2>
      <p class="muted">Allows PA Cafe to start workspaces or agents only for the Project + Agent combinations you allow below.</p>
      ${
        desktop.connected
          ? `
            <div class="row">
              <button type="button" data-action="refreshProjects">Refresh projects</button>
              <button type="button" class="danger" data-action="disconnectDispatch">Disconnect dispatch</button>
            </div>
            <div style="margin-top:10px">
              <div class="muted">Allowed Project + Agent combinations:</div>
              ${renderAllowlist(state)}
            </div>
            <div class="consent-box">
              <label class="check">
                <input id="share-replies" type="checkbox" ${state.shareReplies ? 'checked' : ''} ${state.canReadTerminal ? '' : 'disabled'} />
                <span>Share final terminal replies back to PA Cafe (terminal.read)</span>
              </label>
              <div class="muted">Off by default. Only enable if you consent to sending the end of finished dispatched terminals back to PA Cafe.</div>
            </div>
            ${
              sessions.length
                ? `<ul class="sessions">${sessions
                    .slice(0, 8)
                    .map(
                      s => `<li><span>${escapeHtml(s.agent)} · ${escapeHtml(s.task.slice(0, 8))}</span><span>${escapeHtml(s.status)}</span></li>`,
                    )
                    .join('')}</ul>`
                : `<div class="muted" style="margin-top:8px">No dispatched tasks yet.</div>`
            }
          `
          : desktop.pairing
            ? renderPairing(desktop.pairing, 'startDesktopPairing', 'cancelDesktopPairing')
            : `<div class="row"><button type="button" class="primary" data-action="startDesktopPairing">Pair remote dispatch</button></div>`
      }
      ${desktop.lastError ? `<div class="error">${escapeHtml(desktop.lastError)}</div>` : ''}
    </section>

    ${uiError ? `<div class="error" role="alert">${escapeHtml(uiError)}</div>` : ''}
  `;
}

app?.addEventListener('click', event => {
  const target = event.target instanceof Element ? event.target.closest('button') : null;
  if (!target) return;

  const openUrl = target.getAttribute('data-open-url');
  if (openUrl) {
    if (window.orca?.shell?.openExternal) {
      void window.orca.shell.openExternal(openUrl);
    } else {
      window.open?.(openUrl, '_blank', 'noopener,noreferrer');
    }
    return;
  }
  if (target.getAttribute('data-save-url')) {
    const input = document.getElementById('cafe-url');
    if (input instanceof HTMLInputElement) {
      void request('updateSettings', { cafeUrl: input.value.trim() });
    }
    return;
  }
  const action = target.getAttribute('data-action');
  if (action) {
    void request(action);
  }
});

app?.addEventListener('change', event => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  if (target.id === 'share-replies') {
    void request('updateSettings', { shareReplies: target.checked });
    return;
  }
  if (target.hasAttribute('data-allow-project')) {
    const checkedInputs = [...app.querySelectorAll('input[data-allow-project]:checked')];
    const entries = checkedInputs.map(el => ({
      projectId: el.getAttribute('data-allow-project'),
      projectName: el.getAttribute('data-allow-name'),
      hostId: el.getAttribute('data-allow-host') || undefined,
      agent: el.getAttribute('data-allow-agent'),
      enabled: true,
    }));
    void request('setAllowlist', { entries });
  }
});

if (window.orca?.plugin) {
  window.orca.plugin.on('state', next => {
    currentState = next;
    render();
  });
  void request('getState');
}
