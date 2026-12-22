// A first scan reads the whole history: about 70 s for 160 busy days. The helper waits for the scan,
// the quota reading and the check and upload requests, so it must outlast all of them.
export const scanLimit = 180_000;
export const quotaLimit = 95_000;
export const requestLimit = 10_000;
export const helperLimit = scanLimit + quotaLimit + 3 * requestLimit + 15_000;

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
