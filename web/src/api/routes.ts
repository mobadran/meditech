/**
 * Frontend API route registry.
 * Keep URL/path changes here; request and response contracts are documented in
 * docs/API_INTEGRATION.md and should be confirmed against backend OpenAPI.
 */
const segment = (value: string) => encodeURIComponent(value);
const query = (values: Record<string, string | undefined>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value) params.set(key, value);
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : '';
};

export type AuditFilters = {
  eventType?: string;
  date?: string;
};

export const apiRoutes = {
  auth: {
    organizationLogin: '/auth/organizations/login',
    adminLogin: '/auth/admin/login',
    me: '/auth/me',
    logout: '/auth/logout',
  },
  organizations: {
    dashboard: '/organizations/dashboard',
    searchPatient: (nationalId: string) => `/organizations/patients/search${query({ national_id: nationalId })}`,
    requestPatientAccess: (nationalId: string) => `/organizations/access-requests${query({ national_id: nationalId })}`,
    temporaryPatients: '/organizations/patients/temporary',
  },
  patients: {
    history: (patientId: string) => `/patients/${segment(patientId)}/history`,
    results: (patientId: string) => `/patients/${segment(patientId)}/results`,
    visits: (patientId: string) => `/patients/${segment(patientId)}/visits`,
    records: (patientId: string) => `/patients/${segment(patientId)}/records`,
    files: (patientId: string, resultId?: string) => `/patients/${segment(patientId)}/files${query({ result_id: resultId })}`,
    resultSummary: (patientId: string, resultId: string) => `/patients/${segment(patientId)}/results/${segment(resultId)}/summary`,
    fileSummary: (patientId: string, fileId: string) => `/patients/${segment(patientId)}/files/${segment(fileId)}/summary`,
  },
  records: {
    item: (kind: string, recordId: string) => `/records/${segment(kind)}/${segment(recordId)}`,
  },
  files: {
    download: (fileId: string) => `/files/${segment(fileId)}/download`,
  },
  admin: {
    organizations: '/admin/organizations',
    organization: (organizationId: string) => `/admin/organizations/${segment(organizationId)}`,
    credentials: (organizationId: string) => `/admin/organizations/${segment(organizationId)}/credentials`,
    auditEvents: (filters: AuditFilters = {}) => `/admin/audit-events${query({
      event_type: filters.eventType,
      date: filters.date,
    })}`,
  },
} as const;
