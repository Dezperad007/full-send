/** Captured ?ref= code, kept until one sign-in has carried it to the server (v3.46 attribution; invisible in the UI). */
const KEY = "sendit:ref";
export const REF_CODE = /^[A-Za-z0-9]{10}$/;

export function storeRef(code: string): boolean {
  if (!REF_CODE.test(code)) return false;
  try { if (localStorage.getItem(KEY)) return false; localStorage.setItem(KEY, code); return true; } catch { /* private mode: fall through */ }
  try { if (sessionStorage.getItem(KEY)) return false; sessionStorage.setItem(KEY, code); return true; } catch { return false; }
}

export function readRef(): string | undefined {
  try { const c = localStorage.getItem(KEY) ?? sessionStorage.getItem(KEY); return c && REF_CODE.test(c) ? c : undefined; } catch { return undefined; }
}

/** After a successful sign-in that sent the code: first touch is per device, so one wallet at most is credited from it. */
export function clearRef() {
  try { localStorage.removeItem(KEY); } catch { /* */ }
  try { sessionStorage.removeItem(KEY); } catch { /* */ }
}
