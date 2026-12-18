import { z } from 'zod';
import { HttpError } from './security.js';

export const uuidSchema = z.string().uuid();

export const credentialsSchema = z.object({
  username: z.string().min(2).max(100),
  password: z.string().min(10).max(256),
});

export const patientRegistrationSchema = credentialsSchema.extend({
  national_id: z.string().min(1).max(64),
  full_name: z.string().max(200).nullable().optional(),
});

export const temporaryPatientSchema = z.object({
  national_id: z.string().min(1).max(64),
  full_name: z.string().max(200).nullable().optional(),
});

export const organizationCreateSchema = z.object({
  name: z.string().min(1).max(200),
  type: z.string(),
  username: z.string().min(2).max(100),
  password: z.string().min(12).max(256),
});

export const organizationUpdateSchema = z.object({
  name: z.string().max(200).nullable().optional(),
  is_active: z.boolean().nullable().optional(),
});

export const profileUpdateSchema = z.object({
  full_name: z.string().max(200).nullable().optional(),
  phone: z.string().max(40).nullable().optional(),
  email: z.string().email().max(254).nullable().optional(),
  address: z.string().max(400).nullable().optional(),
});

export const accessGrantSchema = z.object({
  level: z.string(),
});

export const accessDecisionSchema = z.object({
  decision: z.string(),
  level: z.string().nullable().optional(),
});

const dateTimeSchema = z.union([z.string().datetime({ offset: true }), z.string().datetime({ local: true })])
  .transform((val) => {
    const parsed = new Date(val);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error('Invalid datetime');
    }
    return parsed;
  });

export const visitCreateSchema = z.object({
  occurred_at: dateTimeSchema,
  reason: z.string().max(500).nullable().optional(),
  notes: z.string().nullable().optional(),
});

export const clinicalRecordCreateSchema = z.object({
  kind: z.string(),
  data: z.record(z.unknown()),
});

export const resultCreateSchema = z.object({
  result_type: z.string(),
  result_kind: z.string(),
  test_name: z.string().min(1).max(300),
  reported_at: dateTimeSchema,
  measured_value: z.string().max(200).nullable().optional(),
  unit: z.string().max(80).nullable().optional(),
  reference_range: z.string().max(200).nullable().optional(),
  abnormality: z.string().max(40).nullable().optional(),
  narrative: z.string().nullable().optional(),
  visit_id: uuidSchema.nullable().optional(),
});

export const chatMessageSchema = z.object({
  content: z.string().min(1).max(12000),
});

export function parseBody(schema, body) {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    const detail = result.error.issues.map((issue) => ({
      loc: ['body', ...issue.path],
      msg: issue.message,
      type: issue.code,
    }));
    throw new HttpError(422, detail);
  }
  return result.data;
}

export function parseUuid(value, label = 'id') {
  const result = uuidSchema.safeParse(value);
  if (!result.success) {
    throw new HttpError(422, `Invalid UUID for ${label}`);
  }
  return result.data;
}

export function parseBoundedInt(raw, { defaultValue, min, max, name }) {
  if (raw === undefined || raw === null || raw === '') {
    return defaultValue;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new HttpError(422, `${name} must be an integer between ${min} and ${max}`);
  }
  return value;
}
