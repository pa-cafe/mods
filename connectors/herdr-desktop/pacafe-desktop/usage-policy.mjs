export function afterActivity(deadline, last, now) {
  return Math.min(deadline, Math.max(now + 3000, last + 60_000));
}

export function afterAttempt(now, retry) {
  return now + (retry ? 5 : 45) * 60_000;
}

export function combineReports(history, quota) {
  if (!quota) return history;
  if (!history) return quota;
  if (!history.device?.id || history.device.id !== quota.device?.id || !quota.quota?.pools?.length) throw new Error('device');
  return { ...history, quota: quota.quota };
}
