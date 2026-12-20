import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiRequest, configureApiAuth, jsonBody, setCsrfToken } from '../api/client';
import { apiRoutes } from '../api/routes';

export type UserSession = {
  role: 'organization' | 'admin';
  subjectId?: string;
  name: string;
  organization?: string;
  organizationType?: string;
  permissions: string[];
  token?: string;
  csrfToken?: string;
  demo: boolean;
};

type AuthValue = {
  session: UserSession | null;
  signIn: (role: 'organization' | 'admin', username: string, password: string, organizationType?: string, rememberMe?: boolean) => Promise<void>;
  enterDemo: (role?: 'organization' | 'admin') => void;
  signOut: () => Promise<void>;
  setSession: (session: UserSession | null) => void;
};

const AuthContext = createContext<AuthValue | null>(null);
const responseRecord = (value: unknown): Record<string, unknown> => value && typeof value === 'object' ? value as Record<string, unknown> : {};
function clearDemoPreviewStorage() {
  try {
    sessionStorage.removeItem('meditech_demo_temporary_patients');
  } catch { /* Session storage may be unavailable in a restricted browser context. */ }
}
function loadSessionMetadata(): UserSession | null {
  try {
    const stored = sessionStorage.getItem('meditech_session_metadata');
    if (!stored) return null;
    const value = JSON.parse(stored) as UserSession;
    if (!value || !['organization','admin'].includes(value.role)) return null;
    configureApiAuth({ mode: value.demo ? 'demo' : value.role });
    return { ...value, token: undefined, csrfToken: undefined };
  } catch { return null; }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSessionState] = useState<UserSession | null>(loadSessionMetadata);
  const queryClient = useQueryClient();
  useEffect(() => {
    const handleUnauthorized = () => { setSessionState(null); configureApiAuth(null); sessionStorage.removeItem('meditech_session_metadata'); clearDemoPreviewStorage(); queryClient.clear(); };
    window.addEventListener('meditech:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('meditech:unauthorized', handleUnauthorized);
  }, [queryClient]);
  useEffect(() => {
    if (!session || session.demo) return;
    apiRequest<{ subject_type?: string; subject_id?: string; csrf_token?: string }>(apiRoutes.auth.me)
      .then((me) => {
        if (me.csrf_token) setCsrfToken(me.csrf_token);
        if (me.subject_id && me.subject_id !== session.subjectId) {
          setSession({ ...session, subjectId: String(me.subject_id), csrfToken: me.csrf_token ?? session.csrfToken });
        }
      })
      .catch(() => { /* 401 dispatches meditech:unauthorized; network errors update connectivity state. */ });
  }, []);
  const setSession = (next: UserSession | null) => {
    setSessionState(next);
    configureApiAuth(next ? { mode: next.demo ? 'demo' : next.role, token: next.token, csrfToken: next.csrfToken } : null);
    if (next) { const { token: _token, csrfToken: _csrfToken, ...metadata } = next; sessionStorage.setItem('meditech_session_metadata', JSON.stringify(metadata)); }
    else sessionStorage.removeItem('meditech_session_metadata');
  };
  const signIn = async (role: 'organization' | 'admin', username: string, password: string, organizationType?: string, _rememberMe = false) => {
    const endpoint = role === 'admin' ? apiRoutes.auth.adminLogin : apiRoutes.auth.organizationLogin;
    const response = responseRecord(await apiRequest<unknown>(endpoint, { method: 'POST', body: jsonBody({ username: username.trim(), password }) }));
    const nested = responseRecord(response.user ?? response.organization ?? response.data);
    const token = String(response.access_token ?? response.token ?? '') || undefined;
    const csrfToken = String(response.csrf_token ?? '') || undefined;
    const subjectId = String(response.subject_id ?? nested.id ?? '') || undefined;
    const label = String(response.label ?? nested.name ?? response.name ?? nested.display_name ?? username);
    const permissionValue = response.permissions ?? nested.permissions;
    const permissions = Array.isArray(permissionValue)
      ? permissionValue.map(String)
      : typeof permissionValue === 'string'
        ? [permissionValue]
        : role === 'organization'
          ? ['read', 'write']
          : [];
    clearDemoPreviewStorage();
    setCsrfToken(csrfToken ?? null);
    setSession({
      role,
      subjectId,
      name: label,
      organization: role === 'organization' ? label : String(response.organization_name ?? nested.organization_name ?? ''),
      organizationType: organizationType ?? String(response.organization_type ?? nested.type ?? ''),
      permissions,
      token,
      csrfToken,
      demo: false,
    });
  };
  const enterDemo = (role: 'organization' | 'admin' = 'organization') => {
    clearDemoPreviewStorage();
    setSession({ role, name: role === 'admin' ? 'Morgan Ellis' : 'Dr. Nadia Patel', organization: 'Harborview Medical', organizationType: 'hospital', permissions: ['read', 'write'], demo: true });
  };
  const signOut = async () => {
    clearDemoPreviewStorage();
    if (session && !session.demo) {
      try { await apiRequest(apiRoutes.auth.logout, { method: 'POST', body: jsonBody({}) }); }
      finally { setSession(null); queryClient.clear(); }
    } else {
      setSession(null);
      queryClient.clear();
    }
  };
  const value = useMemo(() => ({ session, signIn, enterDemo, signOut, setSession }), [session]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
