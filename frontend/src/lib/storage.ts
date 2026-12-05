const SESSION_KEY = 'nis2.session';
const TOKEN_PREFIX = 'nis2.token.';

function safeGet(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // Private browsing can make sessionStorage unavailable. The API remains
    // token based, but browser navigation will not survive a full reload.
  }
}

function safeRemove(key: string): void {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // ignore storage failures
  }
}

export function getSessionToken(): string | null {
  const value = safeGet(SESSION_KEY);
  return value && /^[0-9a-f]{64}$/.test(value) ? value : null;
}

export function setSessionToken(token: string): void {
  safeSet(SESSION_KEY, token);
}

export function setSessionExpiry(value: string): void {
  safeSet(SESSION_KEY + '.expires', value);
}

export function getSessionExpiry(): string | null {
  return safeGet(SESSION_KEY + '.expires');
}

export function setAssessmentToken(id: string, token: string): void {
  safeSet(TOKEN_PREFIX + id, token);
}

export function getToken(id: string): string | null {
  const specific = safeGet(TOKEN_PREFIX + id);
  if (specific && /^[0-9a-f]{64}$/.test(specific)) return specific;
  return getSessionToken();
}

function writableStorages(): Storage[] {
  const stores: Storage[] = [];
  try { stores.push(sessionStorage); } catch { /* unavailable */ }
  try { stores.push(localStorage); } catch { /* unavailable */ }
  return stores;
}

export function clearAuthStorage(): void {
  for (const storage of writableStorages()) {
    try {
      const keys: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key === SESSION_KEY || key === SESSION_KEY + '.expires' || key?.startsWith(TOKEN_PREFIX)) keys.push(key);
      }
      keys.forEach((key) => storage.removeItem(key));
    } catch {
      // ignore storage failures
    }
  }
}

/** Include legacy persistent tokens only so a fresh start can delete their server-side data. */
export function listKnownTokens(): string[] {
  const tokens = new Set<string>();
  for (const storage of writableStorages()) {
    try {
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key !== SESSION_KEY && !key?.startsWith(TOKEN_PREFIX)) continue;
        const token = storage.getItem(key);
        if (token && /^[0-9a-f]{64}$/.test(token)) tokens.add(token);
      }
    } catch {
      // ignore storage failures
    }
  }
  return [...tokens];
}
