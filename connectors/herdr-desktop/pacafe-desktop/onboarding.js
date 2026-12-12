export function hasLocalSpace(spaces) {
  return Array.isArray(spaces) && spaces.some(space => space && space.machine === null);
}

export function approvedAgentKeys(permissions) {
  return Array.isArray(permissions?.agents) ? permissions.agents.filter(key => typeof key === 'string' && key.length > 0) : [];
}

/**
 * Computes the 3-step guided onboarding state for PA Cafe Settings.
 * Never auto-approves any Agent; Step 3 completes only after the user
 * explicitly saves at least one approved Agent in dispatch permissions.
 */
export function onboardingState({
  spaces = [],
  receiverActive = false,
  receiverStatus = '接收器未啟動',
  connection = null,
  pairing = null,
  target = null,
  targetNames = { official: '正式小屋', local: '本機測試', custom: '自訂小屋' },
  permissions = null,
} = {}) {
  const localSpace = hasLocalSpace(spaces);
  const step1Done = localSpace && Boolean(receiverActive);
  const step2Done = Boolean(connection);
  const approvedAgents = approvedAgentKeys(permissions);
  const step3Done = step2Done && approvedAgents.length > 0;

  const targetLabel = target?.kind && targetNames[target.kind] ? ` · ${targetNames[target.kind]}` : '';

  const step1 = {
    id: 'local-space',
    number: 1,
    title: '1. 本機 Space 與接收器',
    done: step1Done,
    status: step1Done ? receiverStatus
      : !localSpace ? '尚未建立本機 Space，請先選擇資料夾以開啟 PA Cafe 分頁。'
      : '接收器尚未啟動，請開啟 PA Cafe 分頁以接收手機派工。',
    action: step1Done ? null : !localSpace ? 'create-local-space' : 'start-receiver',
    actionLabel: step1Done ? null : !localSpace ? '選擇資料夾並開啟 PA Cafe' : '開啟 PA Cafe 分頁',
  };

  const step2 = {
    id: 'pairing',
    number: 2,
    title: '2. 配對小屋',
    done: step2Done,
    status: step2Done ? `Paired with ${connection.cafe}${targetLabel}`
      : pairing ? `Approval code: ${pairing.userCode}`
      : '尚未配對小屋，請取得配對碼並在小屋核准。',
    action: step2Done ? null : pairing ? 'open-approval' : 'pair',
    actionLabel: step2Done ? null : pairing ? '前往小屋核准' : '取得配對碼',
  };

  const step3 = {
    id: 'agents',
    number: 3,
    title: '3. 開放派工 Agents',
    done: step3Done,
    status: step3Done ? `已開放 ${approvedAgents.length} 個 Agent`
      : step2Done ? '尚未選擇 Agent，手機目前無法派工。請在下方勾選並套用。'
      : '完成配對後，在下方選擇允許派工的 Agent 並套用。',
    action: step3Done || !step2Done ? null : 'open-agents',
    actionLabel: step3Done || !step2Done ? null : '選擇 Agents',
  };

  const steps = [step1, step2, step3];
  const completedCount = steps.filter(step => step.done).length;
  const activeStep = steps.find(step => !step.done) ?? null;
  const ready = completedCount === steps.length;
  const showAgentCallout = step2Done && approvedAgents.length === 0;

  return {
    steps,
    completedCount,
    totalSteps: steps.length,
    activeStep,
    ready,
    hasLocalSpace: localSpace,
    approvedAgentCount: approvedAgents.length,
    showAgentCallout,
    optionalCollapsedByDefault: true,
    readySummary: ready
      ? `${receiverStatus} · Paired with ${connection.cafe} · ${approvedAgents.length} 個 Agent`
      : null,
  };
}
