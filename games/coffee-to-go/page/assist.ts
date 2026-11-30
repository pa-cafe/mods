// Assist: the button to press next lights up. On by default; the player's choice is kept in this browser.
const KEY = 'coffee-to-go-assist';
export function assistOn() { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } }
export function chooseAssist(on: boolean) { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* kept for this visit only */ } }
