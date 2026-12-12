import { useMemo, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, AlertTriangle, ArrowDownToLine, BrainCircuit, CalendarDays, Check, ClipboardPlus, FileImage, FileText, FlaskConical, HeartPulse, Loader2, MoreHorizontal, Pencil, Plus, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { apiRequest, downloadFile, getErrorMessage, itemsFrom, jsonBody } from '../../api/client';
import { apiRoutes } from '../../api/routes';
import { demoHistory, demoPatients } from '../../api/demo';
import { useAuth } from '../../app/AuthContext';
import { Alert, Badge, Button, Card, Dialog, DialogContent, DialogHeader, Field, Input } from '../../components/ui';

type TabKey = 'visits' | 'diagnoses' | 'medications' | 'allergies' | 'conditions' | 'results' | 'files' | 'ai';
type Item = Record<string, unknown>;
const tabs: { key: TabKey; label: string; icon: typeof Activity }[] = [
  { key: 'visits', label: 'Visits', icon: CalendarDays }, { key: 'diagnoses', label: 'Diagnoses', icon: ClipboardPlus }, { key: 'medications', label: 'Medications', icon: FlaskConical }, { key: 'allergies', label: 'Allergies', icon: AlertTriangle }, { key: 'conditions', label: 'Conditions', icon: HeartPulse }, { key: 'results', label: 'Lab & scan results', icon: Activity }, { key: 'files', label: 'Files', icon: FileText }, { key: 'ai', label: 'AI summaries', icon: BrainCircuit },
];
const str = (item: Item, ...keys: string[]) => { for (const key of keys) if (item[key] !== undefined && item[key] !== null && item[key] !== '') return String(item[key]); return ''; };
function ageFromDateOfBirth(value: string) {
  const birth = new Date(value);
  if (!value || Number.isNaN(birth.valueOf()) || birth > new Date()) return '';
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  if (today.getMonth() < birth.getMonth() || (today.getMonth() === birth.getMonth() && today.getDate() < birth.getDate())) age--;
  return String(age);
}
function ownedByCurrent(item: Item, orgName: string, subjectId?: string) {
  return item.current_org === true
    || item.owned_by_current_organization === true
    || Boolean(subjectId && item.organization_id === subjectId)
    || (!!orgName && (item.organization_name === orgName || item.owner === orgName));
}

function readDemoChart(patientId: string): Record<string, unknown> {
  return patientId.startsWith('TMP-') ? { visits: [], records: [], results: [], files: [] } : JSON.parse(JSON.stringify(demoHistory)) as Record<string, unknown>;
}

export function PatientChart() {
  const location = useLocation();
  const { patientId = '' } = useParams();
  const { session } = useAuth();
  const demo = Boolean(session?.demo);
  const [tab, setTab] = useState<TabKey>('visits');
  const [editor, setEditor] = useState<{ mode: 'create' | 'edit' | 'delete'; kind: string; item?: Item } | null>(null);
  const [formError, setFormError] = useState('');
  const [toast, setToast] = useState('');
  const [summary, setSummary] = useState<Record<string, string>>({});
  const [summaryBusy, setSummaryBusy] = useState('');
  const [fileResultId, setFileResultId] = useState('');
  const [optionsOpen, setOptionsOpen] = useState(false);
  const queryClient = useQueryClient();
  const demoTemporaryPatients = queryClient.getQueryData<Item[]>(['demo-temporary-patients']) ?? [];
  const historyQuery = useQuery({ queryKey: ['patient-history', patientId, demo], staleTime: demo ? Infinity : 0, gcTime: demo ? Infinity : 5 * 60 * 1000, queryFn: () => demo ? Promise.resolve(readDemoChart(patientId)) : apiRequest<unknown>(apiRoutes.patients.history(patientId)) });
  const resultsQuery = useQuery({ queryKey: ['patient-results', patientId, demo], staleTime: demo ? Infinity : 0, gcTime: demo ? Infinity : 5 * 60 * 1000, queryFn: () => demo ? Promise.resolve(readDemoChart(patientId).results) : apiRequest<unknown>(apiRoutes.patients.results(patientId)) });
  const filesQuery = useQuery({ queryKey: ['patient-files', patientId, demo], staleTime: demo ? Infinity : 0, gcTime: demo ? Infinity : 5 * 60 * 1000, queryFn: () => demo ? Promise.resolve(readDemoChart(patientId).files) : apiRequest<unknown>(apiRoutes.patients.files(patientId)) });
  const history = (historyQuery.data && typeof historyQuery.data === 'object' ? historyQuery.data : {}) as Record<string, unknown>;
  const records = Array.isArray(history.records)
    ? itemsFrom<Item>(history.records, ['records'])
    : [
        ...itemsFrom<Item>(history.diagnoses).map((item) => ({ ...item, kind: 'diagnosis' })),
        ...itemsFrom<Item>(history.medications).map((item) => ({ ...item, kind: 'medication' })),
        ...itemsFrom<Item>(history.allergies).map((item) => ({ ...item, kind: 'allergy' })),
        ...itemsFrom<Item>(history.conditions).map((item) => ({ ...item, kind: 'condition' })),
      ];
  const visits = itemsFrom<Item>(history.visits, ['visits']);
  const resultItems = itemsFrom<Item>(resultsQuery.data, ['results', 'lab_results']);
  const files = itemsFrom<Item>(filesQuery.data, ['files']);
  const patientAccessLevel = history.patient && typeof history.patient === 'object' ? str(history.patient as Item, 'access_level') : '';
  const canWrite = demo || (patientAccessLevel ? patientAccessLevel === 'write' : Boolean(session?.permissions.includes('write')));
  const patient = useMemo(() => {
    const fromHistory = (history.patient && typeof history.patient === 'object' ? history.patient : history) as Item;
    const routedDemoPatient = location.state?.demoPatient as Item | undefined;
    const demoPatient: Item | undefined = demo ? (demoPatients.find((item) => item.patient_id === patientId) as unknown as Item | undefined) ?? (String(routedDemoPatient?.patient_id ?? routedDemoPatient?.id ?? '') === patientId ? routedDemoPatient : undefined) ?? demoTemporaryPatients.find((patient) => String(patient.patient_id ?? patient.id ?? '') === patientId) : undefined;
    const status = str(fromHistory, 'status', 'patient_status', 'record_status').toLowerCase();
    const temporary = fromHistory.is_temporary === true || fromHistory.is_provisional === true || fromHistory.temporary === true || fromHistory.provisional === true || fromHistory.claimed === false || fromHistory.is_claimed === false || demoPatient?.is_temporary === true || ['temporary', 'provisional', 'unclaimed'].some((value) => status.includes(value));
    const recordId = str(fromHistory, 'patient_id', 'id') || patientId;
    const conditionsReported = Array.isArray(fromHistory.conditions) || Array.isArray(demoPatient?.conditions);
    const conditions = Array.isArray(fromHistory.conditions) ? fromHistory.conditions.map((condition) => typeof condition === 'string' ? condition : str(condition as Item, 'title', 'name')).filter(Boolean) : Array.isArray(demoPatient?.conditions) ? demoPatient.conditions.map((condition) => typeof condition === 'string' ? condition : str(condition as Item, 'title', 'name')).filter(Boolean) : [];
    const birthDate = str(fromHistory, 'date_of_birth', 'birth_date', 'dob') || str(demoPatient ?? {}, 'date_of_birth', 'birth_date', 'dob');
    return { name: str(fromHistory, 'name', 'full_name', 'display_name') || str(demoPatient ?? {}, 'name') || 'Patient record', age: str(fromHistory, 'age') || str(demoPatient ?? {}, 'age') || ageFromDateOfBirth(birthDate) || '—', sex: str(fromHistory, 'sex', 'gender') || str(demoPatient ?? {}, 'sex') || '—', blood: str(fromHistory, 'blood_type') || str(demoPatient ?? {}, 'blood_type') || '—', nationalId: str(fromHistory, 'masked_national_id', 'national_id') || str(demoPatient ?? {}, 'national_id') || 'Not provided', recordId, temporary, conditions, conditionsReported, accessStatus: str(fromHistory, 'access_status', 'authorization_status') || 'Access status not provided' };
  }, [demo, demoTemporaryPatients, history, location.state, patientId]);
  const categoryRecords = (kind: string) => records.filter((item) => str(item, 'kind', 'record_kind', 'type').toLowerCase() === kind);
  function applyDemoRecordChange(mode: 'create' | 'edit' | 'delete', kind: string, record?: Item, original?: Item) {
    const collection = kind === 'visit' ? 'visits' : kind === 'result' ? 'results' : kind === 'file' ? 'files' : 'records';
    const recordId = str(original ?? record ?? {}, 'id', 'record_id', 'result_id', 'file_id');
    const update = (items: Item[]) => mode === 'delete' ? items.filter((item) => str(item, 'id', 'record_id', 'result_id', 'file_id') !== recordId) : mode === 'edit' ? items.map((item) => str(item, 'id', 'record_id', 'result_id', 'file_id') === recordId ? { ...item, ...record } : item) : [record!, ...items];
    const snapshot = readDemoChart(patientId);
    if (collection === 'results' || collection === 'files') {
      const queryKey = collection === 'results' ? ['patient-results', patientId, true] : ['patient-files', patientId, true];
      const current = (queryClient.getQueryData<Item[]>(queryKey) ?? snapshot[collection]) as Item[];
      const next = update(current);
      queryClient.setQueryData(queryKey, next);

    } else {
      const queryKey = ['patient-history', patientId, true];
      const current = queryClient.getQueryData<Record<string, unknown>>(queryKey) ?? snapshot;
      const next = update(itemsFrom<Item>(current[collection], [collection]));
      queryClient.setQueryData(queryKey, { ...current, [collection]: next });

    }
  }
  function refresh() {
    if (!demo) {
      queryClient.invalidateQueries({ queryKey: ['patient-history', patientId] });
      queryClient.invalidateQueries({ queryKey: ['patient-results', patientId] });
      queryClient.invalidateQueries({ queryKey: ['patient-files', patientId] });
    }
    setToast(demo ? 'Sample records refreshed; changes remain in this browser session.' : 'Record updated by the service.');
    window.setTimeout(() => setToast(''), 3000);
  }
  async function copyRecordId() { try { await navigator.clipboard.writeText(patient.recordId); setToast('Record ID copied.'); } catch { setToast('Clipboard access is unavailable in this browser.'); } window.setTimeout(() => setToast(''), 3000); }
  const saveMutation = useMutation({ mutationFn: async ({ form, current }: { form: HTMLFormElement; current: typeof editor }) => {
    const data = new FormData(form); const value = Object.fromEntries(data.entries());
    const textOrNull = (entry: FormDataEntryValue | undefined) => { const v = String(entry ?? '').trim(); return v ? v : null; };
    const title = String(value.title ?? '').trim();
    if (current?.mode === 'edit' && current.item) {
      const patch: Record<string, string | null> = {};
      if (current.kind === 'visit') {
        if (value.date) patch.occurred_at = new Date(String(value.date)).toISOString();
        patch.reason = title || null;
        patch.notes = textOrNull(value.notes);
      } else if (current.kind === 'diagnosis') {
        patch.description = title;
      } else if (current.kind === 'medication') {
        patch.name = title;
        patch.dose = textOrNull(value.dosage);
        patch.frequency = textOrNull(value.notes);
      } else if (current.kind === 'allergy') {
        patch.substance = title;
        patch.reaction = textOrNull(value.reaction);
      } else if (current.kind === 'condition') {
        patch.name = title;
      } else if (current.kind === 'result') {
        patch.result_type = String(value.result_type || 'laboratory');
        patch.result_kind = String(value.result_kind || 'quantitative');
        patch.test_name = title;
        if (patch.result_kind === 'quantitative') {
          patch.measured_value = textOrNull(value.measured_value);
          patch.unit = textOrNull(value.unit);
          patch.reference_range = textOrNull(value.reference_range);
          patch.abnormality = textOrNull(value.abnormality);
        } else {
          patch.narrative = textOrNull(value.narrative);
        }
      }
      return apiRequest(apiRoutes.records.item(current.kind, str(current.item, 'id', 'record_id', 'result_id')), { method: 'PATCH', body: jsonBody(patch) });
    }
    if (current?.kind === 'visit') {
      const occurredAt = value.date ? new Date(String(value.date)).toISOString() : new Date().toISOString();
      return apiRequest(apiRoutes.patients.visits(patientId), { method: 'POST', body: jsonBody({ occurred_at: occurredAt, reason: title || null, notes: textOrNull(value.notes) }) });
    }
    if (current?.kind === 'result') {
      const resultType = String(value.result_type || 'laboratory');
      const resultKind = String(value.result_kind || 'quantitative');
      const base = { result_type: resultType, result_kind: resultKind, test_name: title, reported_at: new Date().toISOString() };
      const clinical = resultKind === 'quantitative'
        ? { measured_value: textOrNull(value.measured_value), unit: textOrNull(value.unit), reference_range: textOrNull(value.reference_range), abnormality: textOrNull(value.abnormality) }
        : { narrative: textOrNull(value.narrative) };
      return apiRequest(apiRoutes.patients.results(patientId), { method: 'POST', body: jsonBody({ ...base, ...clinical }) });
    }
    const recordData: Record<string, string | null> =
      current?.kind === 'diagnosis' ? { description: title, status: 'active' } :
      current?.kind === 'medication' ? { name: title, dose: textOrNull(value.dosage), frequency: textOrNull(value.notes) } :
      current?.kind === 'allergy' ? { substance: title, reaction: textOrNull(value.reaction) } :
      { name: title, status: 'active' };
    return apiRequest(apiRoutes.patients.records(patientId), { method: 'POST', body: jsonBody({ kind: current?.kind, data: recordData }) });
  }, onSuccess: () => { setEditor(null); setFormError(''); refresh(); }, onError: (error) => setFormError(getErrorMessage(error)) });
  const deleteMutation = useMutation({ mutationFn: () => apiRequest(apiRoutes.records.item(editor?.kind ?? '', str(editor?.item ?? {}, 'id', 'record_id', 'result_id')), { method: 'DELETE' }), onSuccess: () => { setEditor(null); refresh(); }, onError: (e) => setFormError(getErrorMessage(e)) });
  const uploadMutation = useMutation({ mutationFn: async (file: File) => {
    if (demo) { const id = `demo-file-${Date.now()}-${Math.random().toString(36).slice(2,6)}`; return { id, file_id: id, filename: file.name, content_type: file.type || 'application/octet-stream', uploaded_at: new Date().toISOString(), result_id: fileResultId || undefined, owner: session?.organization || 'Preview access', current_org: true }; }
    const form = new FormData(); form.append('file', file);
    return apiRequest(apiRoutes.patients.files(patientId, fileResultId || undefined), { method: 'POST', body: form });
  }, onSuccess: (data) => { if (demo) { applyDemoRecordChange('create', 'file', data as Item); setToast('File added to this preview; nothing was uploaded to the service.'); } else { queryClient.invalidateQueries({ queryKey: ['patient-files', patientId] }); setToast('File uploaded securely.'); } window.setTimeout(() => setToast(''), 3000); }, onError: (e) => setToast(getErrorMessage(e)) });
  async function requestSummary(kind: 'result' | 'file', id: string) {
    setSummaryBusy(id);
    try {
      const result = demo ? { non_authoritative: true, summary: '[MOCK AI] This synthetic record appears consistent with the patient’s documented history. Review the original source before clinical use.' } : await apiRequest<Record<string, unknown>>(kind === 'result' ? apiRoutes.patients.resultSummary(patientId, id) : apiRoutes.patients.fileSummary(patientId, id), { method: 'POST' });
      const text = str(result, 'summary', 'summary_text', 'text') || JSON.stringify(result);
      setSummary((current) => ({ ...current, [id]: text }));
    } catch (error) { setSummary((current) => ({ ...current, [id]: `Error: ${getErrorMessage(error)}` })); }
    finally { setSummaryBusy(''); }
  }
  const titleForTab: Record<TabKey, string> = { visits: 'Visits', diagnoses: 'Diagnoses', medications: 'Medications', allergies: 'Allergies', conditions: 'Conditions', results: 'Lab & scan results', files: 'Medical files', ai: 'AI summaries' };
  const kindForTab: Partial<Record<TabKey, string>> = { diagnoses: 'diagnosis', medications: 'medication', allergies: 'allergy', conditions: 'condition' };
  const items = tab === 'visits' ? visits : tab === 'results' ? resultItems : tab === 'files' ? files : tab === 'ai' ? [] : categoryRecords(kindForTab[tab] || '');
  const activeError = tab === 'results' ? resultsQuery.error : tab === 'files' ? filesQuery.error : historyQuery.error;
  const activeLoading = tab === 'results' ? resultsQuery.isLoading : tab === 'files' ? filesQuery.isLoading : historyQuery.isLoading;
  const iconForKind = tab === 'allergies' ? <AlertTriangle size={17}/> : tab === 'medications' ? <FlaskConical size={17}/> : tab === 'results' ? <Activity size={17}/> : tab === 'files' ? <FileText size={17}/> : <ClipboardPlus size={17}/>;
  const showAi = tab === 'ai';
  return <div className="chart-page">
    {demo && <Alert tone="warning"><strong>Sample-data preview.</strong> Synthetic patient data; do not use for care decisions.</Alert>}
    {toast && <div className="toast-message"><Check size={16}/>{toast}</div>}
    <div className="chart-breadcrumb"><span>Patient workspace</span><span>/</span><strong>{patient.name}</strong></div>
    <Card className="patient-banner"><div className="patient-profile"><div className="patient-large-avatar">{patient.name.split(' ').map((part) => part[0]).slice(0,2).join('').toUpperCase()}</div><div className="patient-identity"><div className={`identity-kicker ${patient.temporary ? 'identity-kicker-temporary' : ''}`}><span className={`record-dot ${patient.temporary ? 'record-dot-temporary' : ''}`}/> {patient.temporary ? 'TEMPORARY PATIENT · UNCLAIMED' : 'PATIENT RECORD'} <span className="identity-separator">·</span> {patient.temporary ? patient.recordId : patientId}</div><h1>{patient.name}</h1><div className="patient-facts"><span>{patient.age === '—' ? 'Age not provided' : `${patient.age} years`}</span><i/><span>{patient.sex}</span><i/><span>Blood type {patient.blood}</span><i/>{patient.temporary ? <><span>National ID · {patient.nationalId}</span><i/><span>Record ID · {patient.recordId}</span></> : <span>ID · {patient.nationalId}</span>}</div></div></div><div className="patient-banner-actions"><Badge tone={patient.temporary ? 'blue' : patient.accessStatus.toLowerCase().includes('authoriz') ? 'success' : 'neutral'}><span className={`status-pip ${patient.temporary ? 'pip-demo' : ''}`}/> {patient.temporary ? 'TEMP · UNCLAIMED' : patient.accessStatus}</Badge>{canWrite && <Button variant="outline" size="sm" onClick={() => setEditor({ mode: 'create', kind: 'visit' })}><Plus size={15}/> Add visit</Button>}</div><div className="patient-summary-strip"><div><span className="summary-label">CURRENT ORGANIZATION</span><strong>{session?.organization || 'Organization not provided'}</strong></div><div><span className="summary-label">ACCESS LEVEL</span><strong className={canWrite ? 'write-level' : ''}><ShieldCheck size={14}/> {canWrite ? 'Read & write' : 'Read only'}</strong></div><div><span className="summary-label">LAST UPDATED</span><strong><ClockIcon/> {str(history, 'updated_at', 'last_updated') || 'Not provided'}</strong></div><div className="chart-actions-spacer"/><button className="icon-button" title="Patient options" aria-label="Patient options" onClick={() => setOptionsOpen(true)}><MoreHorizontal size={19}/></button></div></Card>
    <div className="clinical-alert"><div className="clinical-alert-icon"><HeartPulse size={16}/></div><span><strong>Active conditions</strong>{patient.conditions.length ? patient.conditions.map((condition) => <Badge key={condition} tone="outline">{condition}</Badge>) : <span className="muted-text">{patient.conditionsReported ? 'No active conditions reported.' : 'Condition data not provided.'}</span>}</span></div>
    <div className="chart-tabs" role="tablist" aria-label="Patient chart sections">{tabs.map(({ key, label, icon: Icon }) => <button key={key} role="tab" aria-selected={tab === key} className={`chart-tab ${tab === key ? 'chart-tab-active' : ''}`} onClick={() => setTab(key)}><Icon size={16}/>{label}{key === 'results' && resultItems.length > 0 && <span className="tab-count">{resultItems.length}</span>}</button>)}</div>
    <div className="chart-section-heading"><div><span className="mini-eyebrow">PATIENT HISTORY</span><h2>{titleForTab[tab]}</h2><p>{tab === 'ai' ? 'AI-generated summaries are advisory only and never replace source records.' : 'Clinical documentation shared with authorized care organizations.'}</p></div>{canWrite && tab !== 'ai' && tab !== 'files' && <Button onClick={() => setEditor({ mode: 'create', kind: tab === 'visits' ? 'visit' : tab === 'results' ? 'result' : kindForTab[tab] ?? 'diagnosis' })}><Plus size={16}/>{tab === 'visits' ? 'Add visit' : tab === 'results' ? 'Add result' : `Add ${tab.slice(0,-1)}`}</Button>}{canWrite && tab === 'files' && <div className="file-upload-actions"><label className="file-association"><span>Link result</span><select value={fileResultId} onChange={(event) => setFileResultId(event.target.value)} aria-label="Optional result association"><option value="">No result linked</option>{resultItems.map((item,index)=><option key={str(item,'result_id','id')||index} value={str(item,'result_id','id')}>{str(item,'title','name')||'Clinical result'}</option>)}</select></label><label className={`button button-primary button-md upload-label ${uploadMutation.isPending ? 'is-disabled' : ''}`}><Upload size={16}/>{uploadMutation.isPending ? 'Uploading…' : 'Upload file'}<input type="file" accept="application/pdf,image/jpeg,image/png" hidden disabled={uploadMutation.isPending} onChange={(event) => { const file = event.target.files?.[0]; if (!file) return; if (file.size > 100 * 1024 * 1024) { setToast('File is too large. Maximum size is 100 MiB.'); return; } if (!['application/pdf','image/jpeg','image/png'].includes(file.type)) { setToast('Choose a PDF, JPEG, or PNG file.'); return; } uploadMutation.mutate(file); event.target.value = ''; }}/></label></div>}</div>
    {activeError && <Alert tone="danger">{getErrorMessage(activeError)}</Alert>}
    {showAi ? <AiSummaryPanel results={resultItems} files={files} summary={summary} busy={summaryBusy} onSummarize={requestSummary}/> : activeLoading ? <Card className="records-card"><div className="skeleton-row"/><div className="skeleton-row"/><div className="skeleton-row"/></Card> : items.length ? <div className="records-list">{items.map((item, index) => <RecordCard key={str(item, 'id', 'record_id', 'file_id') || String(index)} item={item} kind={tab} icon={iconForKind} owner={session?.organization ?? ''} subjectId={session?.subjectId} canWrite={canWrite} onEdit={() => setEditor({ mode: 'edit', kind: str(item,'kind','record_kind','type') || kindForTab[tab] || (tab === 'visits' ? 'visit' : 'result'), item })} onDelete={() => { setFormError(''); setEditor({ mode: 'delete', kind: str(item,'kind','record_kind','type') || kindForTab[tab] || (tab === 'visits' ? 'visit' : 'result'), item }); }} onDownload={() => { if (demo) { setToast('Sample files are not available for download from this preview.'); window.setTimeout(() => setToast(''), 3000); return; } downloadFile(str(item,'file_id','id')).catch((e) => setToast(getErrorMessage(e))); }} onSummarize={() => requestSummary(tab === 'files' ? 'file' : 'result', str(item,'file_id','result_id','id'))} summary={summary[str(item,'file_id','result_id','id')]}/>)}</div> : <Card className="empty-records"><div className="empty-icon">{iconForKind}</div><h3>No {titleForTab[tab].toLowerCase()} yet</h3><p>{canWrite ? 'Add a clinical entry to keep this patient’s history current.' : 'No entries are available for this section.'}</p>{canWrite && tab !== 'files' && <Button variant="outline" size="sm" onClick={() => setEditor({ mode:'create',kind:tab==='visits'?'visit':tab==='results'?'result':kindForTab[tab]??'diagnosis' })}><Plus size={15}/> Add entry</Button>}</Card>}

    <Dialog open={Boolean(editor)} onOpenChange={(open) => { if (!open) { setEditor(null); setFormError(''); } }}><DialogContent className={editor?.mode === 'delete' ? 'dialog-narrow' : ''}><DialogHeader title={editor?.mode === 'delete' ? 'Delete this record?' : editor?.mode === 'edit' ? 'Edit clinical record' : editor?.kind === 'visit' ? 'Add a visit' : editor?.kind === 'result' ? 'Add a lab or scan result' : `Add ${editor?.kind}`} description={editor?.mode === 'delete' ? 'This action will soft-delete the record. The original record will remain in the audit history.' : 'Clinical changes are attributed to your organization.'}/>
      {editor?.mode === 'delete' ? <div className="dialog-form"><div className="delete-record-preview"><span className="delete-icon"><Trash2 size={18}/></span><div><strong>{str(editor.item ?? {},'title','name') || 'Clinical record'}</strong><small>Owned by {str(editor.item ?? {},'owner','organization_name') || 'your organization'}</small></div></div>{formError && <Alert tone="danger">{formError}</Alert>}<div className="dialog-actions"><Button variant="outline" onClick={() => setEditor(null)}>Keep record</Button><Button variant="danger" onClick={() => { if (demo) { if (editor?.item) applyDemoRecordChange('delete', editor.kind, undefined, editor.item); setEditor(null); setToast('Record removed from this preview; the source sample records remain unchanged.'); window.setTimeout(() => setToast(''),3000); } else deleteMutation.mutate(); }} disabled={deleteMutation.isPending}>{deleteMutation.isPending ? 'Deleting…' : 'Soft-delete record'}<Trash2 size={15}/></Button></div></div> : <form className="dialog-form" onSubmit={(event) => { event.preventDefault(); if (demo) {
          if (!editor) return;
          const values = Object.fromEntries(new FormData(event.currentTarget).entries());
          const title = String(values.title ?? '');
          const now = new Date().toISOString();
          const original = editor.item ?? {};
          const id = editor.mode === 'edit' ? str(original, 'id', 'record_id') : `preview-${editor.kind}-${Date.now()}-${Math.random().toString(36).slice(2,6)}`;
          const record: Item = { ...original, id, title, name: title, notes: String(values.notes ?? ''), detail: String(values.notes ?? ''), owner: session?.organization || 'Preview access', current_org: true, created_at: now };
          if (editor.kind === 'visit') { record.clinician = String(values.clinician ?? ''); record.visit_date = String(values.date ?? ''); record.date = String(values.date ?? '') || new Date().toLocaleDateString(); }
          if (editor.kind === 'result') { record.result_type = String(values.result_type ?? ''); record.result_kind = String(values.result_kind ?? ''); record.measured_value = String(values.measured_value ?? ''); record.unit = String(values.unit ?? ''); record.reference_range = String(values.reference_range ?? ''); record.abnormality = String(values.abnormality ?? ''); record.narrative = String(values.narrative ?? ''); }
          if (editor.kind === 'medication') record.dosage = String(values.dosage ?? '');
          if (editor.kind === 'allergy') record.allergy_reaction = String(values.reaction ?? '');
          if (!['visit', 'result'].includes(editor.kind)) record.kind = editor.kind;
          applyDemoRecordChange(editor.mode, editor.kind, record, original);
          setEditor(null); setToast('Preview updated locally; no service request was made.'); window.setTimeout(() => setToast(''), 3000); return;
        }
        saveMutation.mutate({ form: event.currentTarget, current: editor }); }}>
        {(editor?.kind === 'visit' || editor?.kind === 'result' || editor?.mode === 'edit') ? <Field label="Title"><Input name="title" required defaultValue={str(editor?.item ?? {},'title','name','test_name','description','reason','substance')} placeholder={editor?.kind === 'visit' ? 'Visit reason' : editor?.kind === 'result' ? 'Test name' : 'Record title'}/></Field> : <Field label="Name"><Input name="title" required defaultValue={str(editor?.item ?? {},'title','name','test_name','description','reason','substance')} placeholder={`e.g. ${editor?.kind === 'medication' ? 'Medication name' : editor?.kind === 'allergy' ? 'Substance or allergy' : 'Clinical diagnosis'}`}/></Field>}
        {editor?.kind === 'visit' && <><Field label="Clinician"><Input name="clinician" defaultValue={str(editor?.item ?? {},'clinician')} placeholder="Clinician name"/></Field><Field label="Visit date"><Input name="date" type="date" defaultValue={str(editor?.item ?? {},'occurred_at','visit_date','date').slice(0,10)}/></Field></>}
        {editor?.kind === 'result' && <><div className="field-row"><Field label="Result type"><select className="input select-input" name="result_type" defaultValue={str(editor?.item ?? {},'result_type')} required><option value="">Choose type</option><option value="laboratory">Laboratory</option><option value="scan">Scan</option></select></Field><Field label="Result format"><select className="input select-input" name="result_kind" defaultValue={str(editor?.item ?? {},'result_kind')} required><option value="">Choose format</option><option value="quantitative">Quantitative</option><option value="narrative">Narrative</option></select></Field></div><div className="field-row"><Field label="Measured value"><Input name="measured_value" defaultValue={str(editor?.item ?? {},'measured_value')} placeholder="e.g. 5.2"/></Field><Field label="Unit"><Input name="unit" defaultValue={str(editor?.item ?? {},'unit')} placeholder="e.g. mmol/L"/></Field></div><div className="field-row"><Field label="Reference range"><Input name="reference_range" defaultValue={str(editor?.item ?? {},'reference_range')} placeholder="e.g. 3.5–5.5"/></Field><Field label="Abnormality"><select className="input select-input" name="abnormality" defaultValue={str(editor?.item ?? {},'abnormality')}><option value="">Not reported</option><option value="normal">Normal</option><option value="low">Low</option><option value="high">High</option><option value="critical">Critical</option></select></Field></div><Field label="Narrative result"><textarea className="input textarea" name="narrative" rows={3} defaultValue={str(editor?.item ?? {},'narrative')} placeholder="Use for narrative result format"/></Field></>}
        {editor?.kind === 'medication' && <Field label="Dosage"><Input name="dosage" defaultValue={str(editor?.item ?? {},'dose','dosage')} placeholder="Dose and frequency"/></Field>}{editor?.kind === 'allergy' && <Field label="Reaction"><Input name="reaction" defaultValue={str(editor?.item ?? {},'allergy_reaction','reaction')} placeholder="Documented reaction"/></Field>}
        <Field label={editor?.kind === 'visit' ? 'Clinical notes' : editor?.kind === 'medication' ? 'Frequency / notes' : 'Notes'}><textarea className="input textarea" name="notes" rows={3} defaultValue={str(editor?.item ?? {},'notes','detail','frequency')} placeholder="Add clinical context"/></Field>
        {formError && <Alert tone="danger">{formError}</Alert>}<div className="dialog-note"><ShieldCheck size={15}/> This entry will be recorded under {session?.organization || 'Organization not provided'}.</div><div className="dialog-actions"><Button type="button" variant="outline" onClick={() => setEditor(null)}>Cancel</Button><Button type="submit" disabled={saveMutation.isPending}>{saveMutation.isPending ? 'Saving…' : editor?.mode === 'edit' ? 'Save changes' : 'Save clinical entry'}<Check size={15}/></Button></div></form>}
    </DialogContent></Dialog>
    <Dialog open={optionsOpen} onOpenChange={setOptionsOpen}><DialogContent className="dialog-narrow"><DialogHeader title="Patient chart options" description="Refresh this chart or copy its internal record identifier."/><div className="dialog-actions"><Button variant="outline" onClick={() => { refresh(); setOptionsOpen(false); }}>Refresh chart</Button><Button onClick={() => { void copyRecordId(); setOptionsOpen(false); }}>Copy record ID</Button></div></DialogContent></Dialog>
  </div>;
}

function ClockIcon() { return <CalendarDays size={14}/>; }

function RecordCard({ item, kind, icon, owner, subjectId, canWrite, onEdit, onDelete, onDownload, onSummarize, summary }: { item: Item; kind: TabKey; icon: React.ReactNode; owner: string; subjectId?: string; canWrite: boolean; onEdit: () => void; onDelete: () => void; onDownload: () => void; onSummarize: () => void; summary?: string }) {
  const title = str(item, 'title', 'name', 'test_name', 'description', 'reason', 'substance', 'filename') || 'Clinical record';
  const currentOwner = ownedByCurrent(item, owner, subjectId);
  const hasRecordId = Boolean(str(item, 'id', 'record_id', 'result_id'));
  const resultStatus = str(item,'abnormality').toLowerCase();
  const abnormal = ['high','low','critical','abnormal'].includes(resultStatus);
  const fileContentType = str(item,'content_type','media_type').toLowerCase();
  const fileType = fileContentType === 'application/pdf' ? 'PDF' : fileContentType.startsWith('image/') ? fileContentType.split('/')[1].toUpperCase() : 'Type not provided';
  const isFile = kind === 'files';
  const isResult = kind === 'results';
  return <Card className="record-card"><div className={`record-type-icon ${kind === 'allergies' ? 'red' : isResult && abnormal ? 'amber' : ''}`}>{icon}</div><div className="record-copy"><div className="record-title-line"><h3>{title}</h3>{isResult && (str(item,'result_kind') === 'quantitative' || item.measured_value !== undefined) && <Badge tone={abnormal ? 'danger' : ['normal','within_range'].includes(resultStatus) ? 'success' : 'neutral'}>{abnormal ? String(item.abnormality) : ['normal','within_range'].includes(resultStatus) ? 'Within range' : 'Status not reported'}</Badge>}{isFile && <Badge tone="outline">{fileType}</Badge>}</div>
    {isResult && (item.measured_value !== undefined && item.measured_value !== null ? <div className="result-measure"><strong>{str(item,'measured_value')} {str(item,'unit')}</strong><span>Reference range: {str(item,'reference_range') || 'Not provided'}</span></div> : <p className="record-detail narrative">{str(item,'narrative') || 'Result details not provided'}</p>)}
    {!isResult && <p className="record-detail">{str(item,'detail','notes','dose','dosage','frequency','reaction','allergy_reaction','status','media_type','content_type') || (kind === 'visits' ? str(item,'clinician') : '') || 'Details not provided'}</p>}
    <div className="record-meta"><span><CalendarDays size={13}/>{str(item,'date','occurred_at','reported_at','diagnosed_at','onset_date','created_at','uploaded_at','visit_date') || 'Date not provided'}</span><span className="meta-dot"/><span>{str(item,'owner','organization_name','source') || (currentOwner ? owner : 'Organization')}</span>{currentOwner && <Badge tone="success" className="owned-badge">Your organization</Badge>}</div>
    {summary && <div className="summary-result"><div className="ai-warning"><BrainCircuit size={14}/> AI-generated · Non-authoritative</div><p>{summary}</p></div>}
    </div><div className="record-actions">{(isResult || isFile) && <Button variant="ghost" size="sm" className="ai-trigger" onClick={onSummarize}><BrainCircuit size={15}/> Summarize</Button>}{isFile && <Button variant="ghost" size="sm" onClick={onDownload} aria-label="Download file"><ArrowDownToLine size={17}/></Button>}{canWrite && currentOwner && hasRecordId && !isFile && <><Button variant="ghost" size="sm" onClick={onEdit} aria-label="Edit record"><Pencil size={15}/></Button><Button variant="ghost" size="sm" className="danger-icon-button" onClick={onDelete} aria-label="Soft-delete record"><Trash2 size={15}/></Button></>}</div></Card>;
}

function AiSummaryPanel({ results, files, summary, busy, onSummarize }: { results: Item[]; files: Item[]; summary: Record<string,string>; busy: string; onSummarize: (kind:'result'|'file',id:string)=>void }) {
  return <div className="ai-page"><div className="ai-intro"><div className="ai-orb"><BrainCircuit size={22}/></div><div><span className="ai-gradient-label">MEDITECH AI ASSIST</span><h3>Clinical summaries, clearly labeled.</h3><p>Summaries are non-authoritative aids. Always consult the original result or file before making a clinical decision.</p></div></div><div className="ai-disclaimer"><AlertTriangle size={16}/><span><strong>Not a substitute for clinical judgment.</strong> AI-generated content may be incomplete. Verify all details against the official source record.</span></div><div className="ai-source-list"><div className="mini-eyebrow">AVAILABLE SOURCES</div>{[...results.map((item) => ({ item, kind: 'result' as const })), ...files.map((item) => ({ item, kind: 'file' as const }))].map(({ item, kind }) => { const id = str(item,'result_id','file_id','id'); const title = str(item,'title','filename','name') || 'Clinical source'; return <Card className="ai-source-row" key={id}><span className="source-type-icon">{kind === 'result' ? <FlaskConical size={17}/> : <FileImage size={17}/>}</span><span className="source-title"><strong>{title}</strong><small>{kind === 'result' ? 'Lab or scan result' : 'Medical file'} · {str(item,'date','uploaded_at') || 'Date not provided'}</small></span>{summary[id] && <span className="summary-ready"><Badge tone="ai">Summary ready</Badge></span>}<Button variant="outline" size="sm" className="ai-trigger" disabled={busy === id} onClick={() => onSummarize(kind,id)}>{busy === id ? <Loader2 size={15} className="spin"/> : <BrainCircuit size={15}/>} {summary[id] ? 'Refresh summary' : 'Generate summary'}</Button>{summary[id] && <div className="source-summary"><div className="ai-warning"><BrainCircuit size={14}/> NON-AUTHORITATIVE SUMMARY</div><p>{summary[id]}</p></div>}</Card>;})}{!results.length && !files.length && <Card className="empty-records"><div className="empty-icon"><BrainCircuit size={20}/></div><h3>No source records to summarize</h3><p>Summaries become available when this patient has a result or file on record.</p></Card>}</div></div>;
}
