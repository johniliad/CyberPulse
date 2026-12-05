import { useEffect, useState } from 'react';
import { api, ApiError } from './api';
import { clearAuthStorage, getSessionExpiry, getSessionToken } from './storage';
import type { Route } from './router';

export type SessionState =
  | { kind: 'loading' }
  | { kind: 'none' }
  | { kind: 'error'; token: string }
  | {
      kind: 'active';
      token: string;
      assessmentId: string | null;
      assessmentStatus: 'draft' | 'completed' | null;
      expiresAt: string;
    };

/** Resolve the current browser-tab session against the server. */
export function useSessionState(): SessionState {
  const [state, setState] = useState<SessionState>({ kind: 'loading' });
  useEffect(() => {
    const token = getSessionToken();
    if (!token) {
      setState({ kind: 'none' });
      return;
    }
    let cancelled = false;
    setState({ kind: 'loading' });
    api.getSession(token)
      .then((session) => {
        if (cancelled) return;
        setState({
          kind: 'active',
          token,
          assessmentId: session.assessment_id,
          assessmentStatus: session.status,
          expiresAt: session.expires_at,
        });
      })
      .catch((error) => {
        if (cancelled) return;
        if (error instanceof ApiError && ['ACCESS_EXPIRED', 'NOT_FOUND'].includes(error.code)) {
          clearAuthStorage();
          setState({ kind: 'none' });
        } else {
          setState({ kind: 'error', token });
        }
      });
    return () => { cancelled = true; };
  }, []);
  return state;
}

export function continueRouteFor(state: SessionState): Route {
  if (state.kind === 'active' && state.assessmentId) {
    return state.assessmentStatus === 'completed'
      ? { name: 'results', id: state.assessmentId }
      : { name: 'question', id: state.assessmentId, index: 1 };
  }
  return { name: 'profile' };
}


export function useNow(intervalMs = 30000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}


export function useStoredExpiryState(): { iso: string | null; remainingMs: number; expired: boolean; finalWarning: boolean } {
  const now = useNow(1000);
  const iso = getSessionExpiry();
  const timestamp = iso ? new Date(iso).getTime() : Number.NaN;
  const remainingMs = Number.isNaN(timestamp) ? Number.POSITIVE_INFINITY : Math.max(0, timestamp - now);
  return {
    iso,
    remainingMs,
    expired: iso !== null && remainingMs <= 0,
    finalWarning: iso !== null && remainingMs > 0 && remainingMs <= 5 * 60 * 1000,
  };
}

export function formatSessionExpiry(expiresAt: string, now = Date.now()): { relative: string; exact: string; expired: boolean } {
  const expiry = new Date(expiresAt);
  const timestamp = expiry.getTime();
  const exact = Number.isNaN(timestamp)
    ? expiresAt
    : new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(expiry);
  if (Number.isNaN(timestamp)) return { relative: 'at an unknown time', exact, expired: false };
  const remaining = timestamp - now;
  if (remaining <= 0) return { relative: 'expired', exact, expired: true };
  const minutes = Math.ceil(remaining / 60000);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const relative = hours > 0
    ? `in ${hours} hr ${rest} min`
    : `in ${minutes} min`;
  return { relative, exact, expired: false };
}

/** True only when the server says an assessment exists. Unknown/offline state is treated as potentially destructive. */
export function startWouldDestroyData(state: SessionState): boolean {
  return state.kind === 'error' || (state.kind === 'active' && state.assessmentId !== null);
}
