import type { ApiErrorBody, AuthResponse } from '@glimpse/shared';

interface StoredSession {
  installId: string;
  token?: string;
  expiresAt?: number;
}

const REFRESH_MARGIN_MS = 24 * 3600 * 1000;
let inflight: Promise<string> | null = null;

async function readSession(): Promise<StoredSession> {
  const { session } = (await chrome.storage.local.get('session')) as { session?: StoredSession };
  if (session?.installId) return session;
  const fresh: StoredSession = { installId: crypto.randomUUID() };
  await chrome.storage.local.set({ session: fresh });
  return fresh;
}

async function register(session: StoredSession): Promise<string> {
  const res = await fetch(`${__API_BASE_URL__}/v1/auth/anonymous`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ installId: session.installId }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
    throw new SessionError(body?.error.message ?? `Sign-in failed (${res.status})`, res.status);
  }
  const { token, expiresAt } = (await res.json()) as AuthResponse;
  await chrome.storage.local.set({ session: { ...session, token, expiresAt } });
  return token;
}

export class SessionError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/**
 * Returns a valid bearer token, registering this install anonymously when
 * needed. Concurrent callers share a single in-flight registration.
 */
export async function getToken({ forceRefresh = false } = {}): Promise<string> {
  if (inflight) return inflight;
  const session = await readSession();
  if (
    !forceRefresh &&
    session.token &&
    session.expiresAt &&
    session.expiresAt - Date.now() > REFRESH_MARGIN_MS
  ) {
    return session.token;
  }
  inflight = register(session).finally(() => {
    inflight = null;
  });
  return inflight;
}
