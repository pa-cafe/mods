import { View, div, image } from 'gpui-kit';
import { Button, Checkbox, Input, InputState, ScrollHandle, Scrollbar, h_flex, v_flex } from 'gpui-base';
import { appHome, checking, closeOverlay, exec, focused, nextCommand, panes, pickFolder, props, run, spaces, theme, window as herdrWindow } from 'herdr';
import { DispatchBridge } from './bridge.js';
import { placeInMain, terminalFor, verifyWorkspace } from './core.js';
import { liveBinding } from './session.js';
import { firstChoice, changePermissionChoices, dispatchProfileLimit, editablePermissions, permissionSelected, planPermissions } from './dispatch-permissions.js';
import { onboardingState } from './onboarding.js';
import { receiverTabCommand } from './receiver-tab.js';

/** @param {string} value @returns {`#${string}`} */
const hex = value => value.startsWith('#') ? `#${value.slice(1)}` : '#808080';

function button(id, text, action) {
  const t = theme();
  return div().id(id).px(10).py(6).rounded(6).cursor_pointer().bg(hex(t.raised)).hover(style => style.bg(hex(t.hover)))
    .on_click((_event, cx) => action(cx)).child(text);
}

function permissionCheck(id, name, detail, checked, disabled, toggle) {
  const t = theme();
  return Checkbox.new(id).checked(checked).disabled(disabled).accessibility_label(detail ? `${name} · ${detail}` : name).on_change(toggle)
    .w_full().rounded(6).bg(hex(checked ? t.raised : t.surface)).hover(style => style.bg(hex(t.hover)))
    .child(h_flex().w_full().items_center().gap(8).px(4).py(4)
      .child(h_flex().size(16).flex_none().rounded(4).border_1()
        .border_color(hex(checked ? t.solid : t.border)).bg(hex(checked ? t.solid : t.background))
        .items_center().justify_center().text_size(11).text_color(hex(t.solid_foreground))
        .child(checked ? '✓' : ''))
      .child(v_flex().min_w(0).flex_1().gap(2)
        .child(div().truncate().child(name))
        .when(Boolean(detail), label => label.child(div().truncate().text_size(11).text_color(hex(t.muted)).tooltip(detail).child(detail)))));
}

// A list inside the settings page that scrolls by itself once its rows pass maxHeight.
// The cap sits on the element that scrolls: overflow_y_scrollbar() keeps max_h on a
// wrapper of its own, so the area inside grows to every row and has nothing to scroll.
function scrollList(id, maxHeight, gap, scroll, rows) {
  return div().w_full().relative()
    // The list scrolls first. The page behind it must not take the same wheel event.
    .on_scroll_wheel((_event, cx) => {
      if (scroll.content_size().height > scroll.viewport_size().height + 1) cx.stop_propagation();
    })
    .child(div().id(id).w_full().max_h(maxHeight).overflow_y_scroll().track_scroll(scroll)
      .child(v_flex().w_full().gap(gap).children(rows)))
    .child(Scrollbar.vertical(id).absolute().inset_0());
}

// Herdr shares a mod's module across its layout and overlay copies.
let activeBridge = null;
const mod = 'pacafe-desktop';
const badge = `mods/${mod}/pa-cafe-badge.svg`;
const usageMessages = {
  sent: '已上傳', preview: '僅在本機預覽', off: '未開啟', unchanged: '未變更', partial: '部分資料未採用',
  'no-device': '裝置識別有衝突，請先確認原有裝置設定',
  'no-timezone': '找不到原有統計時區，請先恢復舊版 Tokscale 的報表時區',
  provisional: '依本機時區暫估，未傳送', 'no-observation': '還沒有新的額度讀數',
  empty: '尚無使用紀錄，完成第一個任務後再看看', 'too-large': '資料超過上傳上限',
  rejected: '小屋未接受這份資料', busy: '另一個視窗正在同步', disconnected: '配對已失效',
  'house-not-verified': '小屋尚未支援用量同步或配對已失效',
  unavailable: '無法讀取資料或連線，請稍後再試',
};

export default class PACafeDesktop extends View {
  /** @param {unknown} _props @param {import('gpui-kit').AsyncContext} cx */
  init(_props, cx) {
    const hostProps = props();
    this.overlay = hostProps?.overlay;
    this.sidebar = !this.overlay && hostProps?.role === 'sidebar';
    this.receiver = !this.overlay && !this.sidebar;
    if ((this.sidebar || this.receiver) && !checking()) {
      if (herdrWindow()?.platform === 'macos') cx.timer.every(4000, () => this.ownedBridge?.wakeMac());
      cx.spawn(async cx => {
        while (activeBridge && !this.closed) await cx.sleep(2500);
        if (this.closed) return;
        this.ownedBridge = activeBridge = new DispatchBridge();
        // For keys.json: Herdr delivers a mod's commands only while this copy is shown.
        cx.spawn(async cx => {
          while (!this.closed) {
            const command = await nextCommand();
            if (this.closed) return;
            if (command === 'confirm-next') this.showConfirmation(cx);
            else if (command === 'recheck') this.action(cx, bridge => bridge.recheck(null, true));
          }
        });
        await this.ownedBridge.run(cx);
      });
    }
    if (this.overlay) {
      this.targetInput = InputState.new({ placeholder: 'https://pacafe.dnplus.dev' });
      this.scrolls = { spaces: ScrollHandle.new(), agents: ScrollHandle.new(), codex: ScrollHandle.new() };
      if (!checking()) cx.spawn(cx => this.requestedOpen(cx));
      // The short-lived settings bridge can pair but never advertise or dispatch.
      // A real (tab or existing sidebar) bridge takes over from disk.
      cx.timer.every(250, cx => {
        if (!checking()) {
          if (activeBridge) {
            this.configurationBridge?.stop();
            this.configurationBridge = null;
          } else if (!this.configurationBridge) {
            const bridge = this.configurationBridge = new DispatchBridge({ dispatchEnabled: false });
            cx.spawn(cx => bridge.run(cx));
          }
        }
        if (this.configurationBridge?.justPaired) {
          this.configurationBridge.justPaired = false;
          this.startReceiver(cx);
        }
        if (this.opening) {
          const { profile, session, binding, until } = this.opening;
          const pane = panes().find(pane => pane.terminal === session.address);
          if (!activeBridge?.usable(profile.id) || Date.now() >= until) {
            this.opening = null;
            this.openError = 'Herdr could not place this terminal in the main window.';
            cx.notify();
          } else if (pane && this.action(cx, async bridge => {
            if (await this.verifyTerminal(bridge, profile, session) !== binding ||
                !panes().some(current => current.pane === pane.pane && current.terminal === session.address)) {
              throw new Error('This agent terminal is unavailable.');
            }
            run('pane.focus', { pane: pane.pane });
            closeOverlay(this.overlay);
          })) {
            this.opening = null;
          }
        }
        const bridge = activeBridge ?? this.configurationBridge;
        if (this.observedBridge === bridge && this.observedRevision === bridge?.revision) return;
        this.observedBridge = bridge;
        this.observedRevision = bridge?.revision;
        cx.notify();
      });
    }
  }

  close() {
    this.closed = true;
    this.targetInput?.release();
    for (const scroll of Object.values(this.scrolls ?? {})) scroll.release();
    this.configurationBridge?.stop();
    if (this.ownedBridge && activeBridge === this.ownedBridge) {
      this.ownedBridge.stop();
      activeBridge = null;
    }
  }

  action(cx, work) {
    if (!(activeBridge ?? this.configurationBridge)?.enqueue(work)) return false;
    cx.notify();
    return true;
  }

  info(id, topic) {
    const open = this.infoOpen === id;
    return Button.new('info-' + id).px(7).py(4).rounded(6).text_color(hex(open ? theme().done : theme().muted))
      .accessibility_label((open ? '收起' : '查看') + topic + '說明')
      .on_click((_event, cx) => { this.infoOpen = open ? null : id; cx.notify(); }).child('ⓘ');
  }

  permissionPicker(bridge, onboarding) {
    const t = theme();
    const options = bridge.permissionOptions();
    const saved = editablePermissions(bridge.permissions, options.spaces);
    const savedKey = JSON.stringify(bridge.permissions);
    if (!this.permissionDraft || this.permissionDraft.connection !== bridge.connection || this.permissionDraft.saved !== savedKey) {
      this.permissionDraft = { connection: bridge.connection, saved: savedKey, selection: saved };
    }
    if (!bridge.permissions && !this.permissionDraft.suggested && options.discovered.length) {
      this.permissionDraft.suggested = true;
      this.permissionDraft.selection = firstChoice(options);
    }
    const { selection } = this.permissionDraft;
    const preview = planPermissions(selection, bridge.profiles, options.discovered);
    const disabled = !bridge.connection || !bridge.catalog || bridge.busy;
    const dirty = JSON.stringify(preview.permissions) !== JSON.stringify(saved) || preview.added.length > 0 || preview.removed.length > 0;
    const activeMenu = this.permissionOpen === undefined && onboarding?.showAgentCallout ? 'agents' : this.permissionOpen;
    const change = (kind, keys, enabled, cx) => {
      if (disabled) return;
      const current = this.permissionDraft.selection;
      this.permissionDraft.selection = keys !== null ? changePermissionChoices(current, kind, keys, enabled)
        : kind === 'spaces' ? { ...current, excludedSpaces: [] } : { ...current, agents: [] };
      cx.notify();
    };
    const list = (heading, kind, choices, empty) => {
      const isOpen = activeMenu === kind;
      const selected = choices.filter(row => permissionSelected(selection, kind, row.key));
      const allSpaces = kind === 'spaces' && selected.length > 0 && selection.excludedSpaces.length === 0;
      const control = name => Button.new(`permission-${kind}-${name}`);
      const bulk = (text, name, enabled) => control(name).flex_1().py(6).rounded(6).disabled(disabled)
        .bg(hex(t.raised)).hover(style => style.bg(hex(t.hover)))
        .on_click((_event, cx) => change(kind, enabled === (kind === 'spaces') ? null : choices.map(row => row.key), enabled, cx))
        .child(h_flex().justify_center().child(text));
      const chips = allSpaces ? [h_flex().px(8).py(3).rounded(10).bg(hex(t.raised)).child('所有 Spaces')]
        : selected.slice(0, 3).map(({ key, name }) => h_flex().min_w(0).items_center().gap(3).pl(8).rounded(10).bg(hex(t.raised))
          .child(div().max_w(100).truncate().child(name))
          .child(control(`remove-${encodeURIComponent(key)}`).disabled(disabled).accessibility_label(`移除 ${name}`)
            .px(5).py(3).on_click((_event, cx) => change(kind, [key], false, cx)).child('×')));
      return v_flex().gap(5).w_full()
        .child(div().font_semibold().child(heading))
        .child(h_flex().w_full().items_center().gap(5).px(7).py(5).min_h(34).rounded(8).border_1().border_color(hex(t.border))
          .children(chips)
          .when(!allSpaces && selected.length > 3, row => row.child(div().px(4).text_color(hex(t.muted)).child(`+${selected.length - 3}`)))
          .child(control('toggle').flex_1().min_w(24).accessibility_label(heading)
            .on_click((_event, cx) => { this.permissionOpen = isOpen ? null : kind; cx.notify(); })
            .child(h_flex().w_full().items_center().justify_between().gap(6)
              .child(div().text_color(hex(t.muted)).child(selected.length ? '' : '尚未選擇'))
              .child(div().text_color(hex(t.muted)).child(isOpen ? '⌃' : '⌄')))))
        .when(isOpen, menu => menu.child(v_flex().w_full().gap(5).p(5).rounded(8).border_1().border_color(hex(t.border)).bg(hex(t.surface))
          .child(h_flex().w_full().gap(5).child(bulk('全選', 'select-all', true)).child(bulk('清除', 'clear-all', false)))
          .when(!choices.length, column => column.child(div().px(4).text_color(hex(t.muted)).child(empty)))
          .child(scrollList(`permission-${kind}-options`, 174, 2, this.scrolls[kind], choices.map(({ key, name, machine, folder }) => permissionCheck(
            `permission-${kind}-${encodeURIComponent(key)}`, name, folder ? `${machine} · ${folder}` : machine, permissionSelected(selection, kind, key), disabled,
            (enabled, cx) => change(kind, [key], enabled, cx)))))));
    };
    const count = preview.profiles.length;
    return v_flex().gap(10).w_full()
      .child(h_flex().items_center().child(div().font_semibold().text_size(15).child('派工權限'))
        .child(this.info('permissions', '派工權限')).child(div().flex_1())
        .child(button('refresh', '重新整理', cx => this.action(cx, bridge => bridge.refresh()))))
      .when(!bridge.connection, section => section.child(div().text_color(hex(t.muted)).child('請先配對。')))
      .when(Boolean(onboarding?.showAgentCallout), section => section.child(v_flex().w_full().gap(4).p(8).rounded(6)
        .border_1().border_color(hex(t.working)).bg(hex(t.raised))
        .child(div().w_full().whitespace_normal().text_size(12).text_color(hex(t.working))
          .child('尚未開放任何 Agent，手機目前無法派工。請在下方勾選至少一個 Agent，再點擊「套用權限」。'))))
      .when(Boolean(bridge.connection && !bridge.permissions), row => row.child(div().whitespace_normal().child('確認要開放的資料夾與隊員。套用後會在電腦試啟動，不會送出工作。以後新增的 Space 也會套用這些隊員。')))
      .child(list('允許使用的 Spaces', 'spaces', options.spaces, bridge.catalog ? '沒有可用的 Space。' : '正在查詢 Spaces…'))
      .child(list('允許使用的 Agents', 'agents', options.agents, '沒有可用的 Agent。'))
      .child(div().whitespace_normal().text_color(hex(t.muted)).child('帶隊的 Agent 可操作這台電腦的所有 Herdr 終端機。'))
      .when(this.infoOpen === 'permissions', section => section.child(div().whitespace_normal().text_color(hex(t.muted))
        .child('只開放信任的 Space 和 Agent。Claude Code 或 Codex 可在同一個 Space 叫用已開放的隊員。隊員的確認請求由帶隊的 Agent 回覆。')))
      .when(Boolean(bridge.connection), section => section
        .when(count > dispatchProfileLimit, section => section.child(div().text_color(hex(t.blocked))
          .child(`最多開放 ${dispatchProfileLimit} 個組合，請縮小選擇。`)))
        .child(h_flex().justify_end().child(Button.new('apply-dispatch-permissions')
          .disabled(disabled || !dirty || count > dispatchProfileLimit).px(10).py(6).rounded(6)
          .bg(hex(disabled || !dirty ? t.surface : t.raised))
          .on_click((_event, cx) => this.action(cx, bridge => bridge.applyPermissions(preview.permissions, preview.fingerprint)))
          .child('套用權限'))));
  }

  onboardingCard(bridge, onboarding) {
    const t = theme();
    if (onboarding.ready) {
      return h_flex().w_full().items_center().justify_between().gap(8).px(10).py(8).rounded(8)
        .border_1().border_color(hex(t.border)).bg(hex(t.raised))
        .child(h_flex().items_center().gap(6)
          .child(div().text_color(hex(t.done)).font_semibold().child('✓'))
          .child(div().font_semibold().child('已完成設定，手機可以派工')))
        .child(div().min_w(0).truncate().text_size(12).text_color(hex(t.muted)).child(onboarding.readySummary));
    }
    const activeMenu = this.permissionOpen === undefined && onboarding.showAgentCallout ? 'agents' : this.permissionOpen;
    const renderAction = step => {
      if (step.action === 'create-local-space') {
        return Button.new('create-local-space').disabled(this.creatingSpace).px(10).py(6).rounded(6)
          .bg(hex(t.raised)).hover(style => style.bg(hex(t.hover)))
          .on_click((_event, cx) => cx.spawn(cx => this.createLocalSpace(cx)))
          .child(step.actionLabel);
      }
      if (step.action === 'start-receiver') {
        return button('start-receiver', step.actionLabel, cx => this.startReceiver(cx));
      }
      if (step.action === 'pair') {
        const disabled = !bridge.target || Boolean(this.editingTarget) || bridge.busy;
        return Button.new('onboarding-pair').disabled(disabled).px(10).py(6).rounded(6)
          .bg(hex(disabled ? t.surface : t.raised)).hover(style => style.bg(hex(t.hover)))
          .on_click((_event, cx) => this.action(cx, bridge => bridge.pair()))
          .child(step.actionLabel);
      }
      if (step.action === 'open-approval') {
        return button('onboarding-approval', step.actionLabel, cx => this.action(cx, bridge => bridge.openApproval()));
      }
      if (step.action === 'open-agents' && activeMenu !== 'agents') {
        return button('onboarding-open-agents', step.actionLabel, cx => { this.permissionOpen = 'agents'; cx.notify(); });
      }
      return null;
    };
    const card = v_flex().w_full().gap(8).p(12).rounded(8).border_1().border_color(hex(t.border)).bg(hex(t.raised))
      .child(div().font_semibold().text_size(14).child(`完成設定以開始派工 (${onboarding.completedCount}/${onboarding.totalSteps})`));
    for (const step of onboarding.steps) {
      const isActive = onboarding.activeStep?.id === step.id;
      if (step.done) {
        card.child(h_flex().w_full().items_center().justify_between().gap(8).px(8).py(6).rounded(6)
          .border_1().border_color(hex(t.border)).bg(hex(t.surface))
          .child(h_flex().items_center().gap(6)
            .child(div().text_color(hex(t.done)).font_semibold().child('✓'))
            .child(div().child(step.title)))
          .child(div().min_w(0).truncate().text_size(12).text_color(hex(t.muted)).child(step.status)));
      } else if (isActive) {
        const actionButton = renderAction(step);
        card.child(v_flex().w_full().gap(6).px(10).py(8).rounded(6)
          .border_1().border_color(hex(t.working)).bg(hex(t.surface))
          .child(h_flex().w_full().items_center().justify_between().gap(8)
            .child(h_flex().items_center().gap(6)
              .child(div().text_color(hex(t.working)).font_semibold().child('●'))
              .child(div().font_semibold().text_color(hex(t.working)).child(step.title)))
            .when(Boolean(actionButton), row => row.child(actionButton)))
          .child(div().w_full().whitespace_normal().text_size(12).text_color(hex(t.muted)).child(step.status)));
      } else {
        card.child(h_flex().w_full().items_center().justify_between().gap(8).px(8).py(6).rounded(6)
          .border_1().border_color(hex(t.border)).bg(hex(t.surface))
          .child(h_flex().items_center().gap(6)
            .child(div().text_color(hex(t.dim)).child('○'))
            .child(div().text_color(hex(t.muted)).child(step.title)))
          .child(div().min_w(0).truncate().text_size(12).text_color(hex(t.muted)).child('等候前一步驟')));
      }
    }
    return card;
  }

  connectionSection(bridge, targetNames, onboarding) {
    const t = theme();
    const title = (text, size = 15) => div().font_semibold().text_size(size).child(text);
    const step2Active = onboarding.activeStep?.id === 'pairing';
    const section = v_flex().w_full().gap(8)
      .child(v_flex().gap(6)
        .child(title('連線目標', 14))
        .child(div().text_color(hex(t.muted)).child(bridge.target ? `${targetNames[bridge.target.kind]} · ${bridge.target.origin}` : '正在讀取小屋網址…'))
        .when(Boolean(bridge.target && !bridge.pairing && !bridge.connection && !this.editingTarget), row =>
          row.child(button('edit-target', '變更網址', cx => {
            this.targetInput.set_value(bridge.target.origin);
            this.editingTarget = true;
            cx.notify();
            this.targetInput.focus();
          })))
        .when(Boolean(this.editingTarget), row => row.child(h_flex().gap(8).items_center()
          .child(Input.new(this.targetInput).flex_1())
          .child(button('save-target', '儲存', cx => {
            const value = this.targetInput.value();
            this.action(cx, async bridge => {
              await bridge.saveTarget(value);
              if (!this.closed) this.editingTarget = false;
            });
          }))
          .child(button('cancel-target', '取消', cx => { this.editingTarget = false; cx.notify(); })))));
    if (bridge.connection) {
      section.child(h_flex().gap(8).items_center()
        .child(div().flex_1().child(`Paired with ${bridge.connection.cafe}`))
        .child(button('disconnect', 'Disconnect', cx => this.action(cx, bridge => bridge.disconnect()))));
    } else {
      if (!step2Active) {
        section.child(h_flex().gap(8).items_center()
          .child(div().flex_1().child(bridge.pairing ? `Approval code: ${bridge.pairing.userCode}` : 'Pair with your cafe to dispatch tasks from the phone.'))
          .child(bridge.pairing ? button('approval', '前往小屋核准', cx => this.action(cx, bridge => bridge.openApproval()))
            : bridge.target && !this.editingTarget ? button('pair', '取得配對碼', cx => this.action(cx, bridge => bridge.pair())) : div()));
      }
      if (bridge.pairing) {
        section.child(h_flex().items_center().gap(8)
          .child(div().flex_1().truncate().text_color(hex(t.muted)).child(bridge.pairing.verificationUrl))
          .child(button('cancel-pairing', 'Cancel', cx => this.action(cx, bridge => bridge.cancelPairing()))));
      }
    }
    return section;
  }

  optionalFeaturesSection(bridge) {
    if (!bridge.connection) return null;
    const t = theme();
    const isMac = herdrWindow()?.platform === 'macos';
    const isOpen = Boolean(this.optionalOpen);
    const label = isMac ? '選用功能（保持待命、AI 用量）' : '選用功能（AI 用量）';
    const sharing = bridge.connection.sharing;
    const result = bridge.usageResult;
    const usage = v_flex().w_full().min_w_0().gap(6)
      .child(h_flex().items_center().child(div().font_semibold().text_size(14).child('AI 用量')).child(this.info('usage', '用量分享')))
      .when(this.infoOpen === 'usage', section => section.child(div().w_full().whitespace_normal()
        .child('可先在本機預覽 Claude Code 和 Codex 用量。分享包含每日用量、模型、估計費用及小屋任務的工作階段代碼與用量，不含對話與路徑。')));
    const choose = (id, label, mode) => button(id, label, cx => this.action(cx, bridge => {
      void bridge.syncUsage(mode);
    }));
    if (!bridge.connection.usageHelperAvailable) usage.child(div().w_full().whitespace_normal().child('未安裝用量工具，請更新 PA Cafe Mod。'));
    else if (bridge.usageBusy) usage.child(div().child('正在處理用量…'));
    else if (bridge.busy) usage.child(div().text_color(hex(t.muted)).child('等候 PA Cafe 更新完成…'));
    else {
      usage.child(div().whitespace_normal().text_color(hex(t.muted)).child('上傳後，小屋成員可查看用量統計。'));
      usage.child(h_flex().gap(8).child(choose('preview-usage', '在本機預覽', 'preview'))
        .child(choose('upload-usage', '上傳一次', 'upload')));
      if (this.infoOpen === 'usage' || sharing?.enabled) usage.child(div().whitespace_normal().child('同步頻率為每 45 分鐘及任務完成時。'));
      usage.child(sharing?.enabled ? choose('stop-usage', '停止用量同步', 'disable') : choose('start-usage', '開啟用量同步', 'enable'));
      if (sharing?.enabled) {
        usage.child(div().w_full().whitespace_normal().child('額度分享會透過內建 Tokscale 和已安裝的 Colab CLI 查詢已登入的服務及設定的 Grok Bot 帳號，送出帳號代碼、方案、餘額及重置時間。'));
        usage.child(sharing.quota ? choose('stop-quota', '停止分享額度', 'quota-off') : choose('start-quota', '另外開啟額度分享', 'quota-on'));
      }
      if (result) {
        if (typeof result.days === 'number') usage.child(div().w_full().whitespace_normal().child(
          '本機共 ' + result.days + ' 天，' + result.tokens.toLocaleString() + ' tokens，' + (result.cost > 0 ? '估計至少 US$' + result.cost.toFixed(2) : '無可用估價')));
        usage.child(div().w_full().whitespace_normal().child('用量 ' + (usageMessages[result.history] ?? usageMessages.unavailable) +
          (result.days === undefined ? '　額度 ' + (usageMessages[result.quota] ?? usageMessages.unavailable) : '')));
      }
    }
    return v_flex().w_full().gap(8).p(8).rounded(8).border_1().border_color(hex(t.border))
      .child(Button.new('toggle-optional-features').w_full().px(4).py(4).rounded(6)
        .hover(style => style.bg(hex(t.hover)))
        .accessibility_label(label)
        .on_click((_event, cx) => { this.optionalOpen = !isOpen; cx.notify(); })
        .child(h_flex().w_full().items_center().justify_between().gap(8)
          .child(div().text_color(hex(t.muted)).child(label))
          .child(div().text_color(hex(t.muted)).child(isOpen ? '⌃' : '›'))))
      .when(isOpen, panel => panel.child(v_flex().w_full().gap(10).px(4).py(4)
        .when(isMac, mac => mac.child(h_flex().gap(8).items_center()
          .child(div().flex_1().whitespace_normal().child('接電時保持待命，無法喚醒睡眠中的 Mac。'))
          .child(button('keep-awake', bridge.keepAwake ? '關閉待命' : '保持待命', cx => this.action(cx, async bridge => {
            bridge.keepAwake = !bridge.keepAwake;
            await bridge.save();
            bridge.wakeMac();
          })))))
        .child(usage)));
  }

  // Brings the terminal of a first-run check forward so the barista can answer it.
  showConfirmation(cx, id = null) {
    let placed;
    const placing = new Promise(resolve => { placed = resolve; });
    const queued = this.action(cx, async bridge => {
      try {
        const { profile, address } = await bridge.confirmTerminal(id);
        placed({ address, shown: placeInMain(profile, address, true), name: `確認 ${profile.agent} · ${profile.workspace}` });
      } catch (error) {
        placed(null);
        throw error;
      }
    });
    if (!queued) return false;
    // Herdr adds the tab in the background; focus it once its pane is there.
    cx.spawn(async cx => {
      const target = await placing;
      const until = Date.now() + 5000;
      while (target && !this.closed && Date.now() < until) {
        const pane = panes().find(item => item.terminal === target.address);
        if (pane) {
          // Say what the tab is for, in place of the check's terminal name.
          if (pane.tab) run('tab.rename', { id: pane.tab, name: target.name });
          if (!target.shown) run('pane.focus', { pane: pane.pane });
        }
        if (target.shown || pane) {
          if (this.overlay) closeOverlay(this.overlay);
          return;
        }
        await cx.sleep(150);
      }
    });
    return true;
  }

  // Choices that wait for the barista sit at the top of Settings, with the button.
  firstRunAttention(bridge) {
    const t = theme();
    const rows = bridge.checkRows().filter(row => row.state === 'confirm' || row.state === 'failed');
    if (!rows.length) return null;
    const block = v_flex().gap(8).w_full().p(10).rounded(8).border_1().border_color(hex(t.blocked))
      .child(div().font_semibold().child('第一次啟動，需要你在這台電腦處理'))
      .child(div().w_full().whitespace_normal().text_color(hex(t.muted))
        .child('Agent 第一次進一個資料夾時，會先停在它自己的確認畫面，例如信任資料夾或 Codex 的 hooks 檢查。這一步手機按不到；在這裡確認一次，之後手機派來的工作就不會卡在這裡。'));
    for (const row of rows) {
      block.child(h_flex().w_full().items_center().gap(8)
        .child(v_flex().min_w(0).flex_1().gap(2)
          .child(div().truncate().child(row.name))
          .child(div().w_full().whitespace_normal().text_size(11).text_color(hex(t.blocked))
            .child(row.state === 'confirm' ? '等你確認一次' : `沒試成：${row.note ?? '原因不明。'}`)))
        .child(row.state === 'confirm'
          ? button(`confirm-${row.id}`, '開啟確認畫面', cx => this.showConfirmation(cx, row.id))
          : button(`retry-${row.id}`, '再試一次', cx => this.action(cx, bridge => bridge.recheck(row.id)))));
    }
    return block;
  }

  codexSettings(bridge) {
    const state = bridge.modelState;
    const { selected, backup } = bridge.codex;
    const t = theme();
    const label = row => row ? row.model + ' · ' + row.effort : '沿用 Codex 預設';
    const task = (id, text, work) => Button.new('codex-' + id).px(8).py(5).rounded(6).bg(hex(t.raised))
      .disabled(Boolean(state.busy || bridge.busy)).accessibility_label(text)
      .on_click((_event, cx) => this.action(cx, work)).child(text);
    const section = v_flex().w_full().gap(6)
      .child(h_flex().items_center().gap(6)
        .child(div().font_semibold().child('Codex 派工模型'))
        .child(this.info('codex', '派工模型')).child(div().flex_1())
        .child(task('list', state.models ? '重讀清單' : '選擇與測試', b => { void b.checkModel(); })))
      .when(this.infoOpen === 'codex', section => section.child(div().whitespace_normal().text_color(hex(t.muted))
        .child('只影響這台電腦的新派工。既有工作和 Codex 全域設定不變。測試只送出一句短訊息，不含工作內容。備援需手動切換。')))
      .child(div().whitespace_normal().child('新派工 · ' + (selected ? label(selected) : state.current ? '預設 ' + label(state.current) : label(null)) + (backup ? '　備援 · ' + label(backup) : '')));
    if (backup || selected) {
      const actions = h_flex().gap(6);
      if (backup) actions.child(task('swap', '改用備援模型', b => b.applyModel('swap')));
      actions.child(task('reset', '恢復預設並清除備援', b => b.applyModel('reset')));
      section.child(actions);
    }
    if (state.choice) {
      const row = state.models.find(item => item.model === state.choice.model);
      const choose = value => {
        state.choice = { model: value.model, effort: value.effort };
        state.issue = null;
        state.applied = false;
        state.verified = null;
        this.modelPicker = null;
      };
      const toggle = (id, text) => button('codex-' + id, text + ' ▾', cx => {
        if (state.busy) return;
        this.modelPicker = this.modelPicker === id ? null : id;
        cx.notify();
      });
      section.child(h_flex().gap(6).items_center().child(toggle('model', row.model)).child(toggle('effort', state.choice.effort))
          .child(task('test', '測試模型', b => { void b.checkModel(state.choice); }))
          .child(div().text_color(hex(t.muted)).text_size(11).child('使用少量額度')));
      if (this.modelPicker) {
        const models = this.modelPicker === 'model';
        const options = models ? state.models : row.efforts.map(effort => ({ model: row.model, effort }));
        section.child(scrollList('codex-picker', 145, 3, this.scrolls.codex, options.map((value, i) => button('model-choice-' + i,
          models ? value.model : value.effort, cx => { if (!state.busy) choose(value); cx.notify(); }))));
      }
    }
    if (state.busy) section.child(div().child('檢查中…'));
    else if (state.verified) {
      const actions = h_flex().items_center().gap(6)
        .child(div().text_color(hex(t.done)).child('測試通過'))
        .child(task('apply', '套用至新派工', b => b.applyModel('selected')));
      if (state.verified.model !== (selected ?? state.current)?.model) actions.child(task('backup', '設為備援', b => b.applyModel('backup')));
      section.child(actions);
    } else if (state.applied) section.child(div().text_color(hex(t.done)).child('已儲存'));
    if (state.issue) section.child(div().whitespace_normal().text_color(hex(t.blocked)).child(({
      list: '無法取得清單，請確認本機已安裝 Codex 並登入。',
      unsupported: '不支援此模型，請換一個。',
      quota: '額度已用完，請換模型或暫時交接。',
      login: '請在本機登入 Codex 後再試。', timeout: '模型回覆逾時，請確認連線。'
    })[state.issue] ?? '尚未收到預期回覆，請檢查 Codex 連線後再試。'));
    return section;
  }

  firstRunSection(bridge) {
    const t = theme();
    // Only the receiver runs checks; the pairing-only bridge has nothing to show or retry.
    if (!bridge.dispatchEnabled) return null;
    const rows = bridge.checkRows();
    const checked = bridge.profiles.some(row => row.firstRun === 'ready');
    if (!rows.length && !checked) return null;
    const progress = rows.filter(row => row.state === 'trying' || row.state === 'queued');
    const waiting = rows.length - progress.length;
    const section = v_flex().gap(8).w_full()
      .child(h_flex().items_center().child(div().font_semibold().text_size(15).flex_1().child('第一次啟動'))
        .child(button('recheck-all', '全部重新試開', cx => this.action(cx, bridge => bridge.recheck(null, true)))))
      .child(div().w_full().whitespace_normal().text_color(hex(t.muted))
        .child('每個開放的組合會先在背景試開一次，不交代任何工作。能直接啟動的就記下來；停在 Agent 自己確認畫面的，會通知你並列在最上面。'));
    for (const row of progress) {
      section.child(h_flex().w_full().items_center().gap(8)
        .child(div().min_w(0).flex_1().truncate().child(row.name))
        .child(div().text_color(hex(t.muted)).child(row.state === 'trying' ? '正在試開…' : '等著試開')));
    }
    if (waiting) section.child(div().text_color(hex(t.blocked)).child(`有 ${waiting} 個組合等你處理，列在最上面。`));
    else if (!progress.length) section.child(div().text_color(hex(t.done)).child('已完成啟動檢查。請另用「測試模型」確認本機 Codex 能回覆。'));
    return section;
  }

  async requestedOpen(cx) {
    const home = appHome();
    const result = await exec('node', [`${home}/mods/pacafe-desktop/open-desktop.mjs`, 'consume', home], { timeout: 1500 }).catch(() => null);
    if (this.closed || result?.code !== 0) return;
    const request = JSON.parse(result.stdout);
    if (!request) return;
    if (request.origin) {
      const until = Date.now() + 15000;
      while (!this.closed && Date.now() < until) {
        if (this.action(cx, async bridge => {
          if (bridge.connection && bridge.target?.origin === request.origin) this.startReceiver(cx);
          await bridge.acceptInvite(request.origin);
        })) return;
        await cx.sleep(200);
      }
      this.openError = '無法開始配對，請檢查 Herdr 連線後重試。';
      if (!this.closed) cx.notify();
      return;
    }
    await this.revealRequestedTab(cx);
  }

  async createLocalSpace(cx) {
    if (this.creatingSpace || this.closed) return;
    this.creatingSpace = true;
    cx.notify();
    try {
      const folder = await pickFolder({ prompt: '選擇工作資料夾' });
      if (!folder || this.closed) return;
      // Pick explicitly; do not create a shell in an inferred/default folder.
      run('space.new', { folder, machine: '', focus: true });
      await this.revealRequestedTab(cx);
    } catch {
      if (!this.closed) this.receiverError = '無法開啟這個資料夾。選擇另一個資料夾再試一次。';
    } finally {
      this.creatingSpace = false;
      if (!this.closed) cx.notify();
    }
  }

  async revealRequestedTab(cx) {
    // The control socket can be up before Core has restored its Spaces.
    const until = Date.now() + 6_000;
    let command;
    while (!this.closed && !command && Date.now() < until) {
      command = receiverTabCommand(spaces(), panes());
      if (!command) await cx.sleep(200);
    }
    if (this.closed) return;
    if (!command) {
      this.receiverError = 'PA Cafe 分頁需要一個本機 Space。請選擇要在 Herdr 開啟的資料夾。';
      cx.notify();
      return;
    }
    this.receiverError = '';
    run(...command);
    const verify = Date.now() + 3_000;
    while (!this.closed && Date.now() < verify) {
      const selected = focused()?.tab;
      if (selected && panes().some(pane => pane.tab === selected && pane.mod === mod)) {
        closeOverlay(this.overlay);
        return;
      }
      await cx.sleep(100);
    }
    if (!this.closed) cx.notify();
  }

  startReceiver(cx) {
    if (activeBridge || Date.now() < (this.receiverStartingUntil ?? 0)) return;
    const next = receiverTabCommand(spaces(), panes());
    if (!next) {
      this.receiverError = '請開啟一個本機 Space，再啟動 PA Cafe 接收器。';
      cx.notify();
      return;
    }
    this.receiverError = '';
    this.receiverStartingUntil = Date.now() + 2_500;
    run(...next);
    cx.notify();
  }

  receiverStatus() {
    return activeBridge?.pollError ? '連線異常'
      : activeBridge?.connection ? '接收器已啟動'
      : activeBridge?.ready ? '接收器已啟動，等候配對' : activeBridge ? '接收器啟動中' : '接收器未啟動';
  }

  openTerminal(cx, profile, session) {
    if (this.opening) return;
    this.openError = '';
    this.action(cx, async bridge => {
      const binding = await this.verifyTerminal(bridge, profile, session);
      if (placeInMain(profile, session.address, true, session.ownedSpace)) {
        closeOverlay(this.overlay);
        return;
      }
      this.opening = { profile, session, binding, until: Date.now() + 5000 };
    });
  }

  async verifyTerminal(bridge, profile, session) {
    await verifyWorkspace(profile);
    const binding = liveBinding(profile, session, await terminalFor(profile, session));
    if (this.closed || !bridge.usable(profile.id) || !binding) throw new Error('This agent terminal is unavailable.');
    return binding;
  }

  renderBadge() {
    const t = theme();
    const bridge = activeBridge;
    const [status, color] = bridge?.pollError ? ['Connection issue', t.blocked]
      : bridge?.needsBarista() ? ['Needs you', t.blocked]
      : bridge?.connection ? ['Paired', t.done]
      : bridge?.pairing ? ['Awaiting approval', t.working]
      : bridge?.ready ? ['Unpaired', t.dim] : ['Starting', t.dim];
    const width = this.width ?? 0;
    const compact = width < 150;
    return h_flex().id('pacafe-sidebar').size_full().items_center().gap(compact ? 2 : 7).px(compact ? 2 : 10)
      .text_size(12).text_color(hex(t.foreground)).cursor_pointer().hover(style => style.bg(hex(t.hover)))
      .on_size_change(({ width }, cx) => { this.width = width; cx.notify(); })
      .on_click(() => run('mod.open', { name: mod }))
      .tooltip(`PA Cafe settings · ${status}`)
      .when(compact, row => row.justify_center())
      .child(image(badge).size(17))
      .when(!compact, row => row.child(div().font_medium().child('PA Cafe')))
      .child(div().size(6).rounded(3).flex_none().bg(hex(color)))
      .when(width >= 200, row => row.child(div().text_color(hex(t.muted)).child(status)));
  }

  render() {
    if (this.sidebar) return this.renderBadge();
    const bridge = activeBridge ?? this.configurationBridge;
    const t = theme();
    const title = (text, size = 15) => div().font_semibold().text_size(size).child(text);
    const root = v_flex().id('pacafe-desktop').size_full().overflow_y_scrollbar().gap(12).p(18).bg(hex(t.surface)).text_color(hex(t.foreground)).text_size(13)
      .child(h_flex().items_center().gap(10)
        .child(image(badge).size(24))
        .child(title(this.receiver ? 'PA Cafe 接收器' : 'PA Cafe Settings', 18).flex_1())
        .when(Boolean(this.overlay), row => row.child(button('close-settings', 'Close', () => closeOverlay(this.overlay)))));
    if (this.receiver) {
      root.child(title(this.receiverStatus()))
        .child(div().text_color(hex(t.muted)).child(this.ownedBridge === activeBridge
          ? '這個分頁正在接收派工。可切到其他分頁繼續工作。'
          : 'PA Cafe 只會開一個接收器。可在設定查看狀態。'))
        .child(h_flex().child(button('receiver-settings', 'PA Cafe Settings', () => run('mod.open', { name: mod }))));
      for (const offer of bridge?.assistance ?? []) {
        const name = `${offer.workspace} · ${offer.task.slice(-8)}`;
        root.child(h_flex().items_center().gap(8)
          .child(div().flex_1().child(name))
          .child(Button.new(`request-help-${offer.task}`).px(10).py(6).rounded(6).bg(hex(t.raised))
            .disabled(bridge.busy || Boolean(bridge.pollError)).accessibility_label(`${name}，請負責住民協助`)
            .on_click((_event, cx) => this.action(cx, bridge => bridge.requestHelp(offer))).child('請負責住民協助')));
      }
      if (bridge?.assistanceNotice) root.child(div().text_color(hex(t.done)).child(bridge.assistanceNotice));
      if (bridge?.actionError) root.child(div().text_color(hex(t.blocked)).child(bridge.actionError));
      return root;
    }
    if (!this.overlay || !bridge?.ready) {
      return root.child(div().child(bridge?.pollError ?? '正在讀取 PA Cafe 設定…'));
    }
    const targetNames = { official: '正式小屋', local: '本機測試', custom: '自訂小屋' };
    const onboarding = onboardingState({
      spaces: spaces(),
      receiverActive: Boolean(activeBridge),
      receiverStatus: this.receiverStatus(),
      connection: bridge.connection,
      pairing: bridge.pairing,
      target: bridge.target,
      targetNames,
      permissions: bridge.permissions,
    });
    root.child(this.onboardingCard(bridge, onboarding));
    if (this.receiverError && !activeBridge) {
      root.child(div().w_full().whitespace_normal().text_color(hex(t.blocked)).child(this.receiverError));
    }
    const message = this.openError || bridge.actionError || bridge.pollError;
    if (message) root.child(div().w_full().whitespace_normal().text_color(hex(t.blocked)).child(message));
    if (bridge.busy) root.child(div().text_color(hex(t.muted)).child('Updating PA Cafe…'));
    const attention = bridge.connection && this.firstRunAttention(bridge);
    if (attention) root.child(attention);

    if (!bridge.connection) {
      root.child(this.connectionSection(bridge, targetNames, onboarding));
      root.child(this.permissionPicker(bridge, onboarding));
    } else {
      root.child(this.permissionPicker(bridge, onboarding));
      if (bridge.dispatchEnabled) root.child(this.codexSettings(bridge));
      const optional = this.optionalFeaturesSection(bridge);
      if (optional) root.child(optional);
      const firstRun = this.firstRunSection(bridge);
      if (firstRun) root.child(firstRun);
      root.child(this.connectionSection(bridge, targetNames, onboarding));
    }

    const visibleSessions = bridge.sessions.filter(session => session.prompt && bridge.usable(session.profile) && !['ended', 'unavailable', 'launch-failed'].includes(bridge.taskStatus.get(session.task)));
    if (visibleSessions.length) root.child(title('等待手動開始'));
    for (const session of visibleSessions) {
      const profile = bridge.usable(session.profile);
      root.child(h_flex().gap(8).items_center()
        .child(div().flex_1().child(`${profile.agent} · ${profile.workspace} · ${session.task.slice(0, 8)}`))
        .when(Boolean(session.address), row => row.child(button(`open-${session.id}`, 'Open terminal', cx => this.openTerminal(cx, profile, session)))));
      if (session.prompt) root.child(div().child(`Start locally: ${session.prompt}`));
    }
    return root;
  }
}
