import type { AssessmentResult, OrganizationProfile } from './model';

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 500,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export class NetworkError extends Error {
  constructor() {
    super('Network request failed');
    this.name = 'NetworkError';
  }
}

type Envelope<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };

async function post<T>(path: string, payload: unknown, timeoutMs = 15000): Promise<T> {
  let response: Response;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    response = await fetch(`/api/${path}`, {
      signal: controller.signal,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-CyberPulse-Request': '1',
      },
      credentials: 'same-origin',
      body: JSON.stringify(payload),
    });
  } catch {
    throw new NetworkError();
  } finally {
    window.clearTimeout(timeout);
  }
  let body: Envelope<T> | null = null;
  try {
    body = (await response.json()) as Envelope<T>;
  } catch {
    body = null;
  }
  if (!body) {
    throw new ApiError('BAD_RESPONSE', `Unexpected server response (${response.status})`, response.status || 500);
  }
  if (!body.ok) {
    throw new ApiError(body.error.code, body.error.message, response.status || 500);
  }
  return body.data;
}

export interface SessionInfo {
  expires_at: string;
  assessment_id: string | null;
  status: 'draft' | 'completed' | null;
}

export interface AssessmentSnapshot {
  id: string;
  status: 'draft' | 'completed';
  profile: OrganizationProfile | null;
  answers: Record<string, string>;
}

export const api = {
  startOpenSession: (previousSessions: string[], turnstileToken: string) =>
    post<{ session: string; expires_at: string }>('start-session.php', { previousSessions, turnstileToken }),
  getSession: (session: string) => post<SessionInfo>('session.php', { session }),
  endSession: (session: string) => post<{ ok: true }>('end-session.php', { session }),
  createAssessment: (session: string, profile: OrganizationProfile) =>
    post<{ id: string }>('create-assessment.php', { session, profile }),
  getAssessment: (id: string, token: string) => post<AssessmentSnapshot>('get-assessment.php', { id, token }),
  updateProfile: (id: string, token: string, profile: OrganizationProfile) =>
    post<{ profile: OrganizationProfile }>('update-profile.php', { id, token, profile }),
  saveAnswer: (id: string, token: string, question: string, option: string) =>
    post<{ ok: true }>('save-answer.php', { id, token, question, option }),
  calculate: (id: string, token: string) => post<AssessmentResult>('calculate.php', { id, token }, 45000),
  getResult: (id: string, token: string) => post<AssessmentResult | null>('get-result.php', { id, token }),
};

export async function fetchTurnstileConfig(): Promise<{ siteKey: string; bypass: boolean }> {
  try {
    const response = await fetch('/api/turnstile-site-key.php', { headers: { Accept: 'application/json' }, credentials: 'same-origin' });
    const body = (await response.json()) as { ok: boolean; data?: { siteKey: string; bypass: boolean } };
    return body.ok && body.data ? body.data : { siteKey: '', bypass: false };
  } catch {
    return { siteKey: '', bypass: false };
  }
}
