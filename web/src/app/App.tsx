import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { LoginPage } from '../features/auth/LoginPage';
import { WorkspacePage } from '../features/organization/WorkspacePage';
import { PatientChart } from '../features/patients/PatientChart';
import { OrganizationsPage, AuditPage } from '../features/admin/AdminPages';
import { AppShell } from '../components/AppShell';

function Guard({ children, admin = false }: { children: React.ReactNode; admin?: boolean }) {
  const { session } = useAuth();
  const location = useLocation();
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (admin && session.role !== 'admin') return <Navigate to="/workspace" replace />;
  if (!admin && session.role === 'admin') return <Navigate to="/admin/organizations" replace />;
  return <>{children}</>;
}

export function App() {
  const { session } = useAuth();
  return <Routes>
    <Route path="/login" element={session ? <Navigate to={session.role === 'admin' ? '/admin/organizations' : '/workspace'} replace/> : <LoginPage/>}/>
    <Route path="/workspace" element={<Guard><AppShell><WorkspacePage/></AppShell></Guard>}/>
    <Route path="/patients/:patientId" element={<Guard><AppShell><PatientChart/></AppShell></Guard>}/>
    <Route path="/admin/organizations" element={<Guard admin><AppShell><OrganizationsPage/></AppShell></Guard>}/>
    <Route path="/admin/audit" element={<Guard admin><AppShell><AuditPage/></AppShell></Guard>}/>
    <Route path="*" element={<Navigate to={session ? (session.role === 'admin' ? '/admin/organizations' : '/workspace') : '/login'} replace/>}/>
  </Routes>;
}
