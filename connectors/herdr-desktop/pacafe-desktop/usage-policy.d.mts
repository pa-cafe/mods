export const scanLimit: number;
export const quotaLimit: number;
export const requestLimit: number;
export const helperLimit: number;
export function afterActivity(deadline: number, last: number, now: number): number;
export function afterAttempt(now: number, retry: boolean): number;
export function combineReports(history: unknown, quota: unknown): unknown;
