export type AuthSnapshot = {
  token?: string;
  csrfToken?: string;
  mode: 'organization' | 'admin' | 'demo';
};

let authSnapshot: AuthSnapshot | null = null;
let csrfToken: string | null = null;
let csrfRefreshPromise: Promise<string | null> | null = null;
export type ApiConnectivity = 'unknown' | 'reachable' | 'unreachable';
let apiConnectivity: ApiConnectivity = 'unknown';

export function getApiConnectivity() { return apiConnectivity; }

function reportApiConnectivity(status: ApiConnectivity) {
  apiConnectivity = status;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('meditech:api-connectivity', { detail: { status } }));
  }
}

export function setCsrfToken(token: string | null) {
  csrfToken = token?.trim() || null;
}

export function configureApiAuth(snapshot: AuthSnapshot | null) {
  authSnapshot = snapshot;
  if (!snapshot || snapshot.mode === 'demo') {
    csrfToken = null;
    csrfRefreshPromise = null;
  } else if (snapshot.csrfToken) {
    csrfToken = snapshot.csrfToken.trim() || null;
  }
}

export class ApiError extends Error {
  status: number;
  detail: unknown;
  constructor(status: number, detail: unknown, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Please try again.';
}

function readCookie(name: string) {
  return document.cookie.split('; ').find((part) => part.startsWith(`${name}=`))?.split('=').slice(1).join('=');
}

function readCsrfCookie(): string | null {
  if (typeof document === 'undefined') return null;
  const raw = readCookie('meditech_csrf');
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function isAuthEntryPath(normalizedPath: string) {
  return normalizedPath.startsWith('/auth/') && !normalizedPath.endsWith('/logout');
}

function messageFromDetail(detail: unknown, status: number) {
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) return detail.map((item) => typeof item === 'object' && item && 'msg' in item ? String(item.msg) : String(item)).join(' · ');
  if (detail && typeof detail === 'object' && 'message' in detail) return String((detail as { message: unknown }).message);
  const byStatus: Record<number, string> = {
    400: 'The request could not be completed. Review the submitted information.',
    401: 'Your session has expired. Please sign in again.',
    403: 'You do not have permission to perform this action.',
    404: 'The requested record could not be found.',
    409: 'This change conflicts with a newer record. Refresh and try again.',
    413: 'The file is too large. The maximum upload size is 100 MiB.',
    415: 'This file type is not supported. Choose a PDF, JPEG, or PNG.',
    422: 'Some information is missing or invalid. Please review the form.',
    503: 'The clinical service is temporarily unavailable. Please try again shortly.',
  };
  return byStatus[status] ?? 'The request could not be completed. Please try again.';
}

const apiBase = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '');
const mutating = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function fetchCsrfFromSession(): Promise<string | null> {
  if (csrfRefreshPromise) return csrfRefreshPromise;
  const headers = new Headers({ Accept: 'application/json' });
  if (authSnapshot?.token) headers.set('Authorization', `Bearer ${authSnapshot.token}`);
  csrfRefreshPromise = (async () => {
    try {
      const response = await fetch(`${apiBase}/auth/me`, {
        method: 'GET',
        headers,
        credentials: 'include',
        cache: 'no-store',
      });
      reportApiConnectivity('reachable');
      if (response.status === 401 && authSnapshot) {
        window.dispatchEvent(new Event('meditech:unauthorized'));
        return null;
      }
      if (!response.ok) return null;
      const body = await response.json().catch(() => null);
      const token = body && typeof body === 'object' && 'csrf_token' in body
        ? String((body as { csrf_token?: unknown }).csrf_token ?? '').trim()
        : '';
      if (!token) return null;
      csrfToken = token;
      return token;
    } catch {
      reportApiConnectivity('unreachable');
      return null;
    } finally {
      csrfRefreshPromise = null;
    }
  })();
  return csrfRefreshPromise;
}

async function executeApiRequest<T>(path: string, options: RequestInit = {}, csrfOverride?: string): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (authSnapshot?.token) headers.set('Authorization', `Bearer ${authSnapshot.token}`);
  const shouldSendCsrf = mutating.has(method) && !isAuthEntryPath(normalizedPath);
  let sentCsrf: string | null = null;
  if (shouldSendCsrf) {
    let csrf = csrfOverride ?? readCsrfCookie() ?? csrfToken;
    if (!csrf && authSnapshot && !authSnapshot.token && authSnapshot.mode !== 'demo') {
      csrf = await fetchCsrfFromSession();
    }
    if (csrf) {
      sentCsrf = csrf;
      headers.set('X-CSRF-Token', csrf);
    }
  }
  let response: Response;
  try {
    response = await fetch(`${apiBase}${normalizedPath}`, { ...options, method, headers, credentials: 'include' });
  } catch {
    reportApiConnectivity('unreachable');
    throw new ApiError(0, null, 'Unable to reach the MediTech service. Check the API connection or choose the sample workspace.');
  }
  reportApiConnectivity('reachable');
  if (!response.ok) {
    if (response.status === 401 && authSnapshot) window.dispatchEvent(new Event('meditech:unauthorized'));
    let body: unknown = null;
    try { body = await response.json(); } catch { body = await response.text().catch(() => ''); }
    const detail = body && typeof body === 'object' && 'detail' in body ? (body as { detail: unknown }).detail : body;
    if (
      !csrfOverride
      && response.status === 403
      && detail === 'CSRF validation failed'
      && shouldSendCsrf
      && !authSnapshot?.token
      && authSnapshot?.mode !== 'demo'
    ) {
      const refreshed = await fetchCsrfFromSession();
      if (refreshed && refreshed !== sentCsrf) {
        return executeApiRequest<T>(path, options, refreshed);
      }
    }
    throw new ApiError(response.status, detail, messageFromDetail(detail, response.status));
  }
  if (response.status === 204) return undefined as T;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) return response.json() as Promise<T>;
  return response as T;
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  return executeApiRequest<T>(path, options);
}

export function jsonBody(value: unknown) { return JSON.stringify(value); }

export async function downloadFile(fileId: string) {
  const response = await apiRequest<Response>(`/files/${encodeURIComponent(fileId)}/download`);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `meditech-file-${fileId}`;
  link.click();
  URL.revokeObjectURL(url);
}

export function itemsFrom<T>(payload: unknown, keys: string[] = []): T[] {
  if (Array.isArray(payload)) return payload as T[];
  if (payload && typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    for (const key of keys) if (Array.isArray(record[key])) return record[key] as T[];
    for (const key of ['items', 'results', 'data', 'records']) if (Array.isArray(record[key])) return record[key] as T[];
  }
  return [];
}
