export type DemoPatient = {
  id: string; patient_id: string; name: string; national_id: string; age: number; sex: string;
  blood_type: string; last_visit: string; status: string; conditions: string[];
};

const demoVisitTime = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 60 * 60 * 1000).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

export const demoPatients: DemoPatient[] = [
  { id: 'pt-2048', patient_id: 'pt-2048', name: 'Amina Rahman', national_id: 'SAMPLE-2048', age: 42, sex: 'Female', blood_type: 'O+', last_visit: demoVisitTime(3), status: 'Active', conditions: ['Type 2 diabetes', 'Hypertension'] },
  { id: 'pt-1197', patient_id: 'pt-1197', name: 'Omar Haddad', national_id: 'SAMPLE-1197', age: 58, sex: 'Male', blood_type: 'A−', last_visit: demoVisitTime(24), status: 'Active', conditions: ['Hyperlipidemia'] },
  { id: 'pt-5520', patient_id: 'pt-5520', name: 'Leila Mansour', national_id: 'SAMPLE-5520', age: 31, sex: 'Female', blood_type: 'B+', last_visit: demoVisitTime(8 * 24), status: 'Active', conditions: ['Migraine'] },
];

export const demoHistory = {
  visits: [
    { id: 'v-01', date: 'Dec 05, 2026 · 09:42', title: 'Routine follow-up', clinician: 'Dr. N. Patel', detail: 'Diabetes and blood pressure review', owner: 'Harborview Medical', current_org: true },
    { id: 'v-02', date: 'Nov 12, 2026 · 14:10', title: 'Endocrinology consult', clinician: 'Dr. S. Youssef', detail: 'Medication review and care plan', owner: 'Harborview Medical', current_org: true },
  ],
  records: [
    { id: 'r-01', kind: 'diagnosis', title: 'Type 2 diabetes mellitus', detail: 'Managed · E11.9', date: 'Aug 14, 2024', owner: 'Harborview Medical', current_org: true },
    { id: 'r-02', kind: 'condition', title: 'Essential hypertension', detail: 'Chronic · monitored', date: 'Mar 20, 2023', owner: 'Harborview Medical', current_org: true },
    { id: 'r-03', kind: 'medication', title: 'Metformin 500 mg', detail: 'Twice daily · oral', date: 'Dec 05, 2026', owner: 'Harborview Medical', current_org: true },
    { id: 'r-04', kind: 'allergy', title: 'Penicillin', detail: 'Rash · moderate', date: 'May 04, 2021', owner: 'North District Clinic', current_org: false },
  ],
  results: [
    { id: 'res-01', result_type: 'laboratory', result_kind: 'quantitative', title: 'HbA1c', measured_value: '6.8', unit: '%', reference_range: '4.0–5.6', abnormality: 'high', date: 'Dec 05, 2026', owner: 'Harborview Medical', current_org: true },
    { id: 'res-02', result_type: 'laboratory', result_kind: 'quantitative', title: 'Fasting glucose', measured_value: '108', unit: 'mg/dL', reference_range: '70–100', abnormality: 'high', date: 'Dec 05, 2026', owner: 'Harborview Medical', current_org: true },
    { id: 'res-03', result_type: 'scan', result_kind: 'narrative', title: 'Chest radiograph', narrative: 'Clear lung fields. Cardiomediastinal silhouette within normal limits.', date: 'Nov 18, 2026', owner: 'North District Clinic', current_org: false },
  ],
  files: [
    { id: 'file-01', file_id: 'file-01', filename: 'laboratory-panel-dec-2026.pdf', content_type: 'application/pdf', uploaded_at: 'Dec 05, 2026', owner: 'Harborview Medical', current_org: true },
    { id: 'file-02', file_id: 'file-02', filename: 'chest-radiograph-report.png', content_type: 'image/png', uploaded_at: 'Nov 18, 2026', owner: 'North District Clinic', current_org: false },
  ],
};

export const demoOrganizations = [
  { id: 'org-1', name: 'Harborview Medical', type: 'hospital', status: 'Active', users: 24, created: 'Aug 12, 2026' },
  { id: 'org-2', name: 'North District Clinic', type: 'clinic', status: 'Active', users: 8, created: 'Jul 03, 2026' },
  { id: 'org-3', name: 'Meridian Diagnostics', type: 'laboratory_center', status: 'Inactive', users: 12, created: 'May 19, 2026' },
];

const demoAuditTimestamp = (daysAgo: number, hour: number, minute: number) => { const value = new Date(); value.setDate(value.getDate() - daysAgo); value.setHours(hour, minute, 0, 0); return value.toISOString(); };
export const demoAudit = [
  { id: 'evt-1', actor: 'Dr. N. Patel', action: 'Viewed patient chart', target: 'PT-••••2048', created_at: demoAuditTimestamp(0, 9, 42), type: 'Access' },
  { id: 'evt-2', actor: 'Harborview Medical', action: 'Uploaded laboratory result', target: 'PT-••••2048', created_at: demoAuditTimestamp(0, 9, 38), type: 'Clinical record' },
  { id: 'evt-3', actor: 'Admin · M. Ellis', action: 'Updated organization status', target: 'Meridian Diagnostics', created_at: demoAuditTimestamp(0, 8, 16), type: 'Administration' },
  { id: 'evt-4', actor: 'Dr. S. Youssef', action: 'Downloaded patient file', target: 'PT-••••5520', created_at: demoAuditTimestamp(1, 16, 20), type: 'File access' },
];
