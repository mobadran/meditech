import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, ArrowRight, CalendarDays, Check, ChevronRight, CircleHelp, FilePlus2, FileText, FlaskConical, LockKeyhole, Plus, Search, ShieldCheck, UserRoundPlus, Users } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { apiRequest, getErrorMessage, itemsFrom, jsonBody } from '../../api/client';
import { apiRoutes } from '../../api/routes';
import { demoHistory, demoPatients } from '../../api/demo';
import { useAuth } from '../../app/AuthContext';
import { Alert, Badge, Button, Card, Dialog, DialogContent, DialogHeader, Field, Input, SectionTitle } from '../../components/ui';

const NATIONAL_ID_PATTERN = /^\d{14}$/;
const NATIONAL_ID_ERROR = 'National ID must be exactly 14 digits.';
const sanitizeNationalId = (value: string) => value.replace(/\D/g, '').slice(0, 14);

const tempSchema = z.object({ full_name: z.string().trim().min(2, 'Enter the patient’s full name.'), national_id: z.string().trim().regex(NATIONAL_ID_PATTERN, NATIONAL_ID_ERROR), date_of_birth: z.string().min(1, 'Enter a date of birth.'), sex: z.enum(['female', 'male'], { message: 'Select male or female.' }) });
type TempForm = z.infer<typeof tempSchema>;
type TempIdentity = { id: string; name: string; nationalId: string };


function PatientRow({ patient, onOpen }: { patient: Record<string, unknown>; onOpen: () => void }) {
  const name = String(patient.name ?? patient.full_name ?? patient.display_name ?? 'Patient name not provided');
  const id = String(patient.patient_id ?? patient.id ?? patient.public_id ?? '');
  const rawStatus = String(patient.status ?? 'Status not provided');
  const statusKey = rawStatus.toLowerCase();
  const isTemporary = patient.is_temporary === true || patient.is_provisional === true || patient.temporary === true || patient.provisional === true || patient.claimed === false || patient.is_claimed === false || ['temporary', 'provisional', 'unclaimed'].some((value) => statusKey.includes(value));
  const initials = name.split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase();
  return <button className={`patient-row ${isTemporary ? 'patient-row-temporary' : ''}`} onClick={onOpen} disabled={!id}><div className={`patient-avatar ${isTemporary ? 'patient-avatar-temporary' : ''}`}>{initials}</div><div className="patient-main"><strong>{name}</strong>{isTemporary ? <><span>NATIONAL ID · {String(patient.national_id ?? patient.nationalId ?? 'Not provided')}</span><small>Record ID · {id || 'Not provided'}</small></> : <span>ID · {String(patient.national_id ?? patient.masked_national_id ?? (id || '—'))}</span>}</div><div className="patient-meta"><span>{String(patient.last_visit ?? patient.updated_at ?? 'Date not provided')}</span><Badge tone={isTemporary ? 'blue' : statusKey.includes('active') || statusKey.includes('authoriz') ? 'success' : 'neutral'}>{isTemporary ? 'TEMP · UNCLAIMED' : rawStatus}</Badge></div><ChevronRight size={17} className="patient-chevron"/></button>;
}

export function WorkspacePage() {
  const { session } = useAuth();
  const demo = Boolean(session?.demo);
  const navigate = useNavigate();
  const [nationalId, setNationalId] = useState('');
  const [submittedId, setSubmittedId] = useState('');
  const [searchError, setSearchError] = useState('');
  const [accessOpen, setAccessOpen] = useState(false);
  const [tempOpen, setTempOpen] = useState(false);
  const [accessSuccess, setAccessSuccess] = useState(false);
  const [accessError, setAccessError] = useState('');
  const [tempSuccess, setTempSuccess] = useState<TempIdentity | null>(null);
  const [tempError, setTempError] = useState('');
  const queryClient = useQueryClient();
  const demoTemporaryPatientsQuery = useQuery({ queryKey: ['demo-temporary-patients'], queryFn: () => Promise.resolve([] as Record<string, unknown>[]), enabled: demo, initialData: () => queryClient.getQueryData<Record<string, unknown>[]>(['demo-temporary-patients']) ?? [], staleTime: Infinity });
  const demoTemporaryPatients = demoTemporaryPatientsQuery.data ?? [];
  const search = useQuery({
    queryKey: ['patient-search', submittedId, demo],
    enabled: Boolean(submittedId),
    queryFn: async () => {
      if (demo) {
        return demoPatients.filter((item) => item.national_id.toLowerCase().includes(submittedId.toLowerCase()) || submittedId.toLowerCase() === 'demo');
      }
      const payload = await apiRequest<unknown>(apiRoutes.organizations.searchPatient(submittedId));
      if (payload && typeof payload === 'object' && 'found' in payload) {
        const rec = payload as Record<string, unknown>;
        return rec.found ? [{ ...rec, national_id: submittedId, status: 'authorized' }] : [];
      }
      return itemsFrom<Record<string, unknown>>(payload, ['patients', 'items']);
    },
  });
  const overviewQuery = useQuery({ queryKey: ['organization-dashboard', session?.organization, demo], enabled: !demo, queryFn: () => apiRequest<Record<string, unknown>>(apiRoutes.organizations.dashboard) });
  const overview = (overviewQuery.data ?? {}) as Record<string, unknown>;
  const liveMetrics = (overview.metrics && typeof overview.metrics === 'object' ? overview.metrics : {}) as Record<string, unknown>;
  const demoMetrics = { recent_patient_records: demoPatients.length + demoTemporaryPatients.length, results_on_file: demoHistory.results.length, documents_on_file: demoHistory.files.length };
  const metricValue = (key: keyof typeof demoMetrics) => { const value = demo ? demoMetrics[key] : liveMetrics[key]; return value === undefined || value === null || value === '' ? '—' : String(value); };
  const recent = demo ? [...demoTemporaryPatients, ...demoPatients] : itemsFrom<Record<string, unknown>>(overview.recent_patients, ['patients', 'items']);
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<TempForm>({ resolver: zodResolver(tempSchema) });
  const tempNationalIdField = register('national_id');
  const tempMutation = useMutation({
    mutationFn: (values: TempForm) => apiRequest<Record<string, unknown>>(apiRoutes.organizations.temporaryPatients, { method: 'POST', body: jsonBody({ national_id: values.national_id, full_name: values.full_name }) }),
    onSuccess: (data, values) => { setTempSuccess({ id: String(data.patient_id ?? data.id ?? ''), name: values.full_name, nationalId: values.national_id }); setTempError(''); queryClient.invalidateQueries({ queryKey: ['patient-search'] }); queryClient.invalidateQueries({ queryKey: ['organization-dashboard'] }); },
    onError: (error) => setTempError(getErrorMessage(error)),
  });
  async function submitAccess() {
    const trimmed = nationalId.trim();
    if (!NATIONAL_ID_PATTERN.test(trimmed)) {
      setAccessError(NATIONAL_ID_ERROR);
      return;
    }
    setAccessError(''); setAccessSuccess(false);
    try {
      if (!demo) await apiRequest(apiRoutes.organizations.requestPatientAccess(trimmed), { method: 'POST' });
      setAccessSuccess(true);
    } catch (e) { setAccessError(getErrorMessage(e)); }
  }
  function submitSearch(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = nationalId.trim();
    if (!NATIONAL_ID_PATTERN.test(trimmed)) {
      setSearchError(NATIONAL_ID_ERROR);
      return;
    }
    setSearchError('');
    setSubmittedId(trimmed);
  }
  const results = useMemo(() => search.data ?? [], [search.data]);
  function openPatient(p: Record<string, unknown>) { const id = String(p.patient_id ?? p.id ?? ''); if (id) navigate(`/patients/${encodeURIComponent(id)}`); }
  return <div className="workspace-page">
    <section className="welcome-strip"><div className="welcome-symbol"><Activity size={22}/></div><div><span className="welcome-overline">{session?.organizationType?.replaceAll('_', ' ').toUpperCase() ?? 'ORGANIZATION'} PORTAL</span><h1>Good morning, {session?.name.split(' ')[0] ?? 'care team'}.</h1><p>Your patient workspace is ready. Search an authorized record or begin a new care entry.</p></div><div className="welcome-date"><CalendarDays size={16}/><span>{new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date())}</span></div></section>
    {demo && <Alert tone="warning"><strong>Sample-data preview.</strong> All patient records and clinical details shown here are examples. Preview changes remain in this browser session and are not sent to the clinical service.</Alert>}
    <div className="workspace-content-grid">
      <div className="workspace-primary">
        <Card className="search-card"><div className="card-topline"><div className="search-icon-box"><Search size={19}/></div><div><h2>Find a patient</h2><p>Search by national ID to open an authorized record.</p></div><div className="privacy-chip"><LockKeyhole size={14}/> Private lookup</div></div><form className="patient-search-form" onSubmit={submitSearch}><div className="search-input-wrap"><Search size={18}/><input id="patient-search" aria-label="National ID" inputMode="numeric" maxLength={14} pattern="\d{14}" placeholder="Enter 14-digit national ID" value={nationalId} onChange={(e) => { setNationalId(sanitizeNationalId(e.target.value)); setSearchError(''); }} required/><span className="input-shortcut">ID</span></div><Button type="submit" disabled={!NATIONAL_ID_PATTERN.test(nationalId.trim()) || search.isFetching}>{search.isFetching ? 'Searching…' : 'Search records'}<ArrowRight size={16}/></Button></form>{searchError && <Alert tone="danger">{searchError}</Alert>}<div className="search-helper"><ShieldCheck size={14}/> Only patients your organization is authorized to access will appear.</div>
          {submittedId && <div className="search-results"><div className="results-caption"><strong>Search results</strong><span>{search.isFetching ? 'Searching…' : search.isError ? '' : `${results.length} record${results.length === 1 ? '' : 's'}`}</span></div>{search.isError ? <Alert tone="danger">{getErrorMessage(search.error)}</Alert> : search.isLoading ? <div className="skeleton-row"/> : results.length ? results.map((patient, index) => <PatientRow key={String(patient.patient_id ?? patient.id ?? index)} patient={patient} onOpen={() => openPatient(patient)}/>) : <div className="no-match"><span className="no-match-icon"><Users size={18}/></span><span><strong>No authorized records found</strong><small>Request access if this patient may be receiving care here.</small></span><Button variant="outline" size="sm" onClick={() => setAccessOpen(true)}>Request access</Button></div>}</div>}
        </Card>
        <div className="quick-actions-row"><button className="quick-action" onClick={() => { setTempSuccess(null); setTempError(''); setTempOpen(true); }}><span className="quick-action-icon aqua"><UserRoundPlus size={19}/></span><span><strong>Create temporary patient</strong><small>For care before patient claim</small></span><ChevronRight size={17}/></button><button className="quick-action" onClick={() => { setAccessSuccess(false); setAccessError(''); setAccessOpen(true); }}><span className="quick-action-icon blue"><FilePlus2 size={19}/></span><span><strong>Request patient access</strong><small>Continue care with permission</small></span><ChevronRight size={17}/></button></div>
        <Card className="recent-card"><SectionTitle title="Recent patient records" description={demo ? 'Synthetic examples from your connected workspace' : 'Records you have recently accessed'} action={<button className="small-link" onClick={() => document.getElementById('patient-search')?.focus()}>Search by ID <ArrowRight size={14}/></button>}/>{overviewQuery.isLoading ? <div className="empty-state compact"><strong>Loading recent patient records…</strong></div> : overviewQuery.isError ? <Alert tone="danger">{getErrorMessage(overviewQuery.error)}</Alert> : recent.length ? <div className="patient-list">{recent.map((patient) => { const record = patient as unknown as Record<string, unknown>; const id = String(record.patient_id ?? record.id ?? ''); return <PatientRow key={id || String(record.national_id ?? record.name)} patient={record} onOpen={() => id && navigate(`/patients/${encodeURIComponent(id)}`, { state: { demoPatient: record } })}/>; })}</div> : <div className="empty-state compact"><div className="empty-icon"><Users size={20}/></div><strong>No recent patient records</strong><span>Search by national ID to view records your organization is authorized to access.</span></div>}</Card>
      </div>
      <aside className="workspace-aside"><Card className="aside-card"><div className="aside-card-heading"><div><span className="mini-eyebrow">AT A GLANCE</span><h3>Care overview</h3></div><Activity size={18} className="aside-accent"/></div><div className="overview-metric"><span className="metric-icon metric-blue"><Users size={17}/></span><span><strong>{metricValue('recent_patient_records')}</strong><small>Recent patient records</small></span></div><div className="overview-metric"><span className="metric-icon metric-aqua"><FlaskConical size={17}/></span><span><strong>{metricValue('results_on_file')}</strong><small>Lab &amp; scan results</small></span></div><div className="overview-metric"><span className="metric-icon metric-violet"><FileText size={17}/></span><span><strong>{metricValue('documents_on_file')}</strong><small>Clinical documents</small></span></div><div className="overview-footnote"><span className="footnote-dot"/> {demo ? 'Sample patient data' : overviewQuery.isLoading ? 'Loading workspace data…' : overview.updated_at && !Number.isNaN(new Date(String(overview.updated_at)).valueOf()) ? `Updated ${new Date(String(overview.updated_at)).toLocaleString()}` : 'Latest update not provided'}</div></Card>
        <Card className="help-card"><span className="help-icon"><CircleHelp size={18}/></span><div><h3>Need help with access?</h3><p>Access requests are reviewed by the appropriate care organization. Patient matches are never disclosed in the confirmation.</p><button className="text-link" onClick={() => { setAccessSuccess(false); setAccessError(''); setAccessOpen(true); }}>Request patient access <ArrowRight size={14}/></button></div></Card>
        <div className="secure-note"><ShieldCheck size={16}/><span><strong>Privacy by design</strong><br/>Patient access is permission-based and all chart activity is auditable.</span></div>
      </aside>
    </div>

    <Dialog open={accessOpen} onOpenChange={(open) => { setAccessOpen(open); if (!open) { setNationalId(''); setAccessSuccess(false); setAccessError(''); } }}><DialogContent><DialogHeader title="Request patient access" description="Submit a request for your organization to access a patient record."/>{accessSuccess ? <div className="success-panel"><span className="success-check"><Check size={20}/></span><div><strong>{demo ? 'Access request previewed; no service request was sent.' : 'Your access request has been received.'}</strong><p>{demo ? 'No request was sent to the clinical service.' : 'The request will be reviewed by the appropriate care organization. For privacy, we cannot confirm whether a record matched.'}</p></div></div> : <div className="dialog-form"><Field label="National ID" hint="Must be exactly 14 digits. Sent securely to the access service."><Input autoComplete="off" inputMode="numeric" maxLength={14} pattern="\d{14}" value={nationalId} onChange={(e) => { setNationalId(sanitizeNationalId(e.target.value)); setAccessError(''); }} placeholder="Enter 14-digit national ID"/></Field>{accessError && <Alert tone="danger">{accessError}</Alert>}<div className="dialog-actions"><Button variant="outline" onClick={() => setAccessOpen(false)}>Cancel</Button><Button onClick={submitAccess} disabled={!NATIONAL_ID_PATTERN.test(nationalId.trim())}>Send access request <ArrowRight size={15}/></Button></div></div>}</DialogContent></Dialog>
    <Dialog open={tempOpen} onOpenChange={(open) => { setTempOpen(open); if (!open) { setTempSuccess(null); setTempError(''); reset(); } }}><DialogContent><DialogHeader title="Create a temporary patient" description="Create a provisional entry for care before the patient claims their record."/>{tempSuccess ? <div className="temp-created-panel"><div className="temp-created-heading"><span className="success-check"><Check size={20}/></span><div><strong>Temporary patient created</strong><Badge tone="blue">TEMPORARY · UNCLAIMED</Badge></div></div><div className="temp-record-id"><span>INTERNAL PATIENT RECORD ID</span><strong>{tempSuccess.id || 'Not returned by service'}</strong></div><div className="temp-national-id"><span>PATIENT NATIONAL ID</span><strong>{tempSuccess.nationalId}</strong></div><p className="temp-created-copy">Patient: <strong>{tempSuccess.name}</strong>. Use the National ID to identify the person and the record ID to reference this provisional chart. The backend should check for duplicates and link this same chart when the patient claims it.</p></div> : <form className="dialog-form" onSubmit={handleSubmit(async (values) => { setTempError(''); if (demo) { const id = `TMP-DEMO-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2,6).toUpperCase()}`; const patient = { id, patient_id: id, full_name: values.full_name, name: values.full_name, national_id: values.national_id, date_of_birth: values.date_of_birth, sex: values.sex, is_temporary: true, status: 'unclaimed', created_at: new Date().toISOString() }; queryClient.setQueryData<Record<string, unknown>[]>(['demo-temporary-patients'], (current = []) => [patient, ...current]); setTempSuccess({ id, name: values.full_name, nationalId: values.national_id }); return; } await tempMutation.mutateAsync(values); })}><Field label="Patient name" error={errors.full_name?.message}><Input placeholder="Full name" {...register('full_name')}/></Field><Field label="National ID" error={errors.national_id?.message} hint="Must be exactly 14 digits. Used to identify the patient and prevent duplicate temporary records."><Input autoComplete="off" inputMode="numeric" maxLength={14} pattern="\d{14}" placeholder="Enter 14-digit national ID" {...tempNationalIdField} onChange={(e) => { e.target.value = sanitizeNationalId(e.target.value); tempNationalIdField.onChange(e); }}/></Field><Field label="Date of birth" error={errors.date_of_birth?.message}><Input type="date" {...register('date_of_birth')}/></Field><Field label="Sex" error={errors.sex?.message}><select className="input select-input" {...register('sex')}><option value="">Select value</option><option value="female">Female</option><option value="male">Male</option></select></Field>{tempError && <Alert tone="danger">{tempError}</Alert>}<div className="dialog-note"><ShieldCheck size={15}/> Patient ID identifies the person; the service-generated record ID identifies this temporary chart until claim.</div><div className="dialog-actions"><Button type="button" variant="outline" onClick={() => setTempOpen(false)}>Cancel</Button><Button type="submit" disabled={isSubmitting || tempMutation.isPending}>{isSubmitting || tempMutation.isPending ? 'Creating…' : 'Create provisional record'}<Plus size={15}/></Button></div></form>}</DialogContent></Dialog>
  </div>;
}
