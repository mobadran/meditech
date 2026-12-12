import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Activity, Building2, ChevronDown, ClipboardList, HeartPulse, LogOut, Menu, Search, ShieldCheck, Users, X } from 'lucide-react';
import { getApiConnectivity, type ApiConnectivity } from '../api/client';
import { useAuth } from '../app/AuthContext';
import { Button, Dialog, DialogContent, DialogHeader } from './ui';

export function AppShell({ children }: { children: React.ReactNode }) {
  const { session, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [connectionOpen, setConnectionOpen] = useState(false);
  const [apiConnectivity, setApiConnectivity] = useState<ApiConnectivity>(getApiConnectivity);
  const workspaceMenuRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const admin = session?.role === 'admin';
  const apiBase = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '');
  const title = location.pathname.startsWith('/patients/') ? 'Patient chart' : location.pathname.includes('/audit') ? 'Audit events' : location.pathname.includes('/admin') ? 'Organizations' : 'Patient workspace';
  const links = admin ? [
    { to: '/admin/organizations', label: 'Organizations', icon: Building2 },
    { to: '/admin/audit', label: 'Audit events', icon: ClipboardList },
  ] : [
    { to: '/workspace', label: 'Patient workspace', icon: Users },
  ];
  useEffect(() => {
    const closeOnOutside = (event: PointerEvent) => {
      if (workspaceMenuRef.current && !workspaceMenuRef.current.contains(event.target as Node)) setWorkspaceMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setWorkspaceMenuOpen(false); };
    document.addEventListener('pointerdown', closeOnOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => { document.removeEventListener('pointerdown', closeOnOutside); document.removeEventListener('keydown', closeOnEscape); };
  }, []);
  useEffect(() => {
    const updateConnectivity = (event: Event) => {
      const status = (event as CustomEvent<{ status: ApiConnectivity }>).detail?.status;
      if (status) setApiConnectivity(status);
    };
    window.addEventListener('meditech:api-connectivity', updateConnectivity);
    return () => window.removeEventListener('meditech:api-connectivity', updateConnectivity);
  }, []);
  async function logout() { await signOut(); navigate('/login', { replace: true }); }
  async function signOutFromMenu() { setWorkspaceMenuOpen(false); await logout(); }
  function openSearch() {
    navigate(admin ? '/admin/organizations' : '/workspace');
    window.setTimeout(() => document.querySelector<HTMLInputElement>(admin ? '#organization-search' : '#patient-search')?.focus(), 80);
  }
  const connectivityLabel = session?.demo ? 'Sample data preview' : apiConnectivity === 'reachable' ? 'API reachable' : apiConnectivity === 'unreachable' ? 'API unavailable' : 'API not checked';
  const connectivityCopy = session?.demo ? 'Synthetic sample data; clinical-service requests are disabled.' : apiConnectivity === 'reachable' ? 'This browser has received an HTTP response from the service.' : apiConnectivity === 'unreachable' ? 'The latest request could not reach the configured service.' : 'The API is configured but has not responded to a request yet.';
  return <div className="app-frame">
    {open && <button className="mobile-scrim" aria-label="Close menu" onClick={() => setOpen(false)} />}
    <aside className={`sidebar ${open ? 'sidebar-open' : ''}`}>
      <div className="brand-lockup"><div className="brand-mark"><span/><span/><span/><span/></div><div><div className="brand-name">Medi<span>Tech</span></div><div className="brand-caption">CLINICAL WORKSPACE</div></div><button className="mobile-close" onClick={() => setOpen(false)} aria-label="Close menu"><X size={18}/></button></div>
      <div className="workspace-switcher" ref={workspaceMenuRef}>
        <button className="workspace-switch" aria-expanded={workspaceMenuOpen} aria-haspopup="menu" onClick={() => setWorkspaceMenuOpen((value) => !value)}>
          <span className="workspace-avatar">{admin ? <ShieldCheck size={17}/> : <HeartPulse size={17}/>}</span>
          <span className="workspace-meta"><strong>{admin ? 'Administrator' : session?.organization || 'Organization not provided'}</strong><span>{admin ? 'Platform access' : session?.organizationType?.replaceAll('_', ' ') || 'Type not provided'}</span></span>
          <ChevronDown size={15} className={`muted-icon workspace-chevron ${workspaceMenuOpen ? 'workspace-chevron-open' : ''}`}/>
        </button>
        {workspaceMenuOpen && <div className="workspace-menu" role="menu"><span className="workspace-menu-label">CURRENT ACCOUNT</span><strong>{admin ? 'System administrator' : session?.organization || 'Organization not provided'}</strong><small>{session?.name || 'User name not provided'}{!admin && session?.organizationType ? ` · ${session.organizationType.replaceAll('_', ' ')}` : ''}</small><div className="workspace-menu-divider"/><button role="menuitem" onClick={signOutFromMenu}><LogOut size={15}/> Sign out</button></div>}
      </div>
      <div className="nav-label">{admin ? 'ADMINISTRATION' : 'CARE'}</div>
      <nav className="side-nav">{links.map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} className={({ isActive }) => `nav-link ${isActive ? 'nav-active' : ''}`} onClick={() => setOpen(false)}><Icon size={18}/><span>{label}</span>{label === 'Patient workspace' && <span className="nav-dot"/>}</NavLink>)}</nav>
      {!admin && <button className="sidebar-note" onClick={() => setConnectionOpen(true)} aria-haspopup="dialog"><span className="note-icon"><Activity size={16}/></span><span className="sidebar-note-copy"><strong>{session?.demo ? 'Sample data workspace' : apiConnectivity === 'reachable' ? 'Service reachable' : 'Service status'}</strong><span>{session?.demo ? 'Synthetic data only.' : apiConnectivity === 'reachable' ? 'The service has returned an HTTP response.' : apiConnectivity === 'unreachable' ? 'Latest request failed.' : 'Waiting for first response.'}</span></span><span className="note-action-hint">Details</span></button>}
      <div className="sidebar-bottom"><div className="security-row"><ShieldCheck size={16}/><span>Secure clinical environment</span></div><div className="profile-row"><div className="profile-avatar">{session?.name.split(' ').map((part) => part[0]).slice(0,2).join('')}</div><div className="profile-info"><strong>{session?.name}</strong><span>{session?.demo ? 'Preview access' : admin ? 'System administrator' : 'Clinical staff'}</span></div><button className="icon-button" onClick={logout} title="Sign out" aria-label="Sign out"><LogOut size={17}/></button></div></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div className="topbar-left"><button className="menu-button" aria-label="Open navigation" onClick={() => setOpen(true)}><Menu size={20}/></button><div className="breadcrumb"><span>MediTech</span><span className="breadcrumb-sep">/</span><strong>{title}</strong></div></div><div className="topbar-right"><div className="connection-status" aria-live="polite"><span className={`status-pip ${session?.demo ? 'pip-demo' : apiConnectivity === 'unreachable' ? 'pip-unavailable' : apiConnectivity === 'unknown' ? 'pip-unknown' : ''}`}/>{connectivityLabel}</div><button className="top-search" onClick={openSearch} aria-label={admin ? 'Search organizations' : 'Search patients'}><Search size={17}/></button><div className="top-avatar">{session?.name.split(' ').map((part) => part[0]).slice(0,2).join('')}</div></div></header>
      <div className="page-content">{children}</div>
      <footer className="app-footer"><span>© {new Date().getFullYear()} MediTech Clinical Systems</span><span><ShieldCheck size={13}/> Protected health information · Authorized use only</span></footer>
    </main>
    <Dialog open={connectionOpen} onOpenChange={setConnectionOpen}><DialogContent><DialogHeader title="Workspace connection" description="Connection status is based on the latest request made from this browser."/><div className="connection-details"><div className="connection-detail-row"><span className={`status-pip ${session?.demo ? 'pip-demo' : apiConnectivity === 'unreachable' ? 'pip-unavailable' : apiConnectivity === 'unknown' ? 'pip-unknown' : ''}`}/><div><strong>{connectivityLabel}</strong><small>{connectivityCopy}</small></div></div><div className="connection-api-path"><span>CONFIGURED API PATH</span><code>{apiBase}</code></div><div className="connection-detail-row"><ShieldCheck size={16}/><div><strong>Request security</strong><small>Cookie-authenticated changes include the CSRF token. The backend remains authoritative for permissions.</small></div></div></div><div className="dialog-actions"><Button variant="outline" onClick={() => setConnectionOpen(false)}>Close</Button></div></DialogContent></Dialog>
  </div>;
}
