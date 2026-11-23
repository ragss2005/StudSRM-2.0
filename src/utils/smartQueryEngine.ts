import { z } from 'zod';

// ---------------------------------------------------------------------------
// Phase 5 — StudSRM Smart Query Structured DSL, Validator & NLU Planner
// ---------------------------------------------------------------------------
// Security Architecture:
//   - AI / NLU NEVER generates or executes raw SQL.
//   - Only allowlisted fields, typed operators, and bounded limits are permitted.
//   - Prompt-injection, SQL-injection, and credential-exfiltration patterns are rejected.
//   - Authorization / row-level scoping is enforced strictly in the backend executor,
//     never delegated to the AI or frontend.

export type SmartQueryIntent =
  | 'FILTER_STUDENTS'
  | 'COMPARE_SECTIONS'
  | 'TOP_STUDENTS'
  | 'ATTENDANCE_ANALYSIS'
  | 'PLACEMENT_ELIGIBILITY'
  | 'SUMMARY_STATS'
  | 'UNSUPPORTED';

export type SmartQueryOperator =
  | 'EQUALS'
  | 'NOT_EQUALS'
  | 'GREATER_THAN'
  | 'LESS_THAN'
  | 'GREATER_THAN_OR_EQUAL'
  | 'LESS_THAN_OR_EQUAL'
  | 'CONTAINS'
  | 'IN'
  | 'BETWEEN'
  | 'IS_NULL'
  | 'IS_NOT_NULL';

export type FieldDataType = 'number' | 'string' | 'boolean' | 'enum';

export interface AllowlistedFieldSpec {
  field: string;
  label: string;
  dataType: FieldDataType;
  allowedOperators: SmartQueryOperator[];
  allowedValues?: string[];
  sortable: boolean;
}

export const SMART_QUERY_ALLOWED_FIELDS: Record<string, AllowlistedFieldSpec> = {
  year_of_study: {
    field: 'year_of_study',
    label: 'Year of Study',
    dataType: 'number',
    allowedOperators: ['EQUALS', 'NOT_EQUALS', 'GREATER_THAN', 'LESS_THAN', 'GREATER_THAN_OR_EQUAL', 'LESS_THAN_OR_EQUAL', 'IN', 'BETWEEN'],
    sortable: true,
  },
  current_semester: {
    field: 'current_semester',
    label: 'Semester',
    dataType: 'number',
    allowedOperators: ['EQUALS', 'NOT_EQUALS', 'GREATER_THAN', 'LESS_THAN', 'GREATER_THAN_OR_EQUAL', 'LESS_THAN_OR_EQUAL', 'IN', 'BETWEEN'],
    sortable: true,
  },
  section_name: {
    field: 'section_name',
    label: 'Section',
    dataType: 'string',
    allowedOperators: ['EQUALS', 'NOT_EQUALS', 'IN', 'CONTAINS'],
    sortable: true,
  },
  batch_name: {
    field: 'batch_name',
    label: 'Batch',
    dataType: 'string',
    allowedOperators: ['EQUALS', 'NOT_EQUALS', 'CONTAINS', 'IN'],
    sortable: true,
  },
  register_number: {
    field: 'register_number',
    label: 'Register Number',
    dataType: 'string',
    allowedOperators: ['EQUALS', 'CONTAINS'],
    sortable: true,
  },
  full_name: {
    field: 'full_name',
    label: 'Student Name',
    dataType: 'string',
    allowedOperators: ['EQUALS', 'CONTAINS'],
    sortable: true,
  },
  cgpa: {
    field: 'cgpa',
    label: 'CGPA',
    dataType: 'number',
    allowedOperators: ['EQUALS', 'GREATER_THAN', 'LESS_THAN', 'GREATER_THAN_OR_EQUAL', 'LESS_THAN_OR_EQUAL', 'BETWEEN', 'IS_NULL', 'IS_NOT_NULL'],
    sortable: true,
  },
  sgpa: {
    field: 'sgpa',
    label: 'Latest SGPA',
    dataType: 'number',
    allowedOperators: ['EQUALS', 'GREATER_THAN', 'LESS_THAN', 'GREATER_THAN_OR_EQUAL', 'LESS_THAN_OR_EQUAL', 'BETWEEN', 'IS_NULL', 'IS_NOT_NULL'],
    sortable: true,
  },
  active_backlogs: {
    field: 'active_backlogs',
    label: 'Active Backlogs',
    dataType: 'number',
    allowedOperators: ['EQUALS', 'NOT_EQUALS', 'GREATER_THAN', 'LESS_THAN', 'GREATER_THAN_OR_EQUAL', 'LESS_THAN_OR_EQUAL'],
    sortable: true,
  },
  attendance_percentage: {
    field: 'attendance_percentage',
    label: 'Overall Attendance (%)',
    dataType: 'number',
    allowedOperators: ['EQUALS', 'GREATER_THAN', 'LESS_THAN', 'GREATER_THAN_OR_EQUAL', 'LESS_THAN_OR_EQUAL', 'BETWEEN'],
    sortable: true,
  },
  subject_attendance_percentage: {
    field: 'subject_attendance_percentage',
    label: 'Subject Attendance (%)',
    dataType: 'number',
    allowedOperators: ['GREATER_THAN', 'LESS_THAN', 'GREATER_THAN_OR_EQUAL', 'LESS_THAN_OR_EQUAL'],
    sortable: false,
  },
  subject_query: {
    field: 'subject_query',
    label: 'Subject Code or Name',
    dataType: 'string',
    allowedOperators: ['EQUALS', 'CONTAINS'],
    sortable: false,
  },
  internship_status: {
    field: 'internship_status',
    label: 'Internship Status',
    dataType: 'enum',
    allowedOperators: ['EQUALS', 'NOT_EQUALS', 'IN'],
    allowedValues: ['COMPLETED', 'VERIFIED', 'ONGOING', 'PENDING', 'NONE'],
    sortable: false,
  },
  verified_internships_count: {
    field: 'verified_internships_count',
    label: 'Verified Internships',
    dataType: 'number',
    allowedOperators: ['EQUALS', 'GREATER_THAN', 'LESS_THAN', 'GREATER_THAN_OR_EQUAL', 'LESS_THAN_OR_EQUAL'],
    sortable: true,
  },
  certification_provider: {
    field: 'certification_provider',
    label: 'Certification Provider / Name',
    dataType: 'string',
    allowedOperators: ['EQUALS', 'CONTAINS'],
    sortable: false,
  },
  certification_count: {
    field: 'certification_count',
    label: 'Verified Certifications Count',
    dataType: 'number',
    allowedOperators: ['EQUALS', 'GREATER_THAN', 'LESS_THAN', 'GREATER_THAN_OR_EQUAL', 'LESS_THAN_OR_EQUAL'],
    sortable: true,
  },
  globalisation_completed: {
    field: 'globalisation_completed',
    label: 'Globalisation Requirement Completed',
    dataType: 'boolean',
    allowedOperators: ['EQUALS'],
    sortable: false,
  },
  pending_od_count: {
    field: 'pending_od_count',
    label: 'Pending OD Applications',
    dataType: 'number',
    allowedOperators: ['EQUALS', 'GREATER_THAN', 'LESS_THAN', 'GREATER_THAN_OR_EQUAL', 'LESS_THAN_OR_EQUAL'],
    sortable: true,
  },
  placement_eligible: {
    field: 'placement_eligible',
    label: 'Placement Eligible',
    dataType: 'boolean',
    allowedOperators: ['EQUALS'],
    sortable: false,
  },
  placement_company: {
    field: 'placement_company',
    label: 'Placement Company Criteria',
    dataType: 'string',
    allowedOperators: ['EQUALS', 'CONTAINS'],
    sortable: false,
  },
  risk_level: {
    field: 'risk_level',
    label: 'Academic Risk Level',
    dataType: 'enum',
    allowedOperators: ['EQUALS', 'IN'],
    allowedValues: ['LOW', 'MODERATE', 'HIGH', 'CRITICAL'],
    sortable: true,
  },
  custom_field_query: {
    field: 'custom_field_query',
    label: 'Custom Attribute Match',
    dataType: 'string',
    allowedOperators: ['CONTAINS', 'EQUALS'],
    sortable: false,
  },
  tuition_fee_status: {
    field: 'tuition_fee_status',
    label: 'Tuition Fee Status (Custom Field)',
    dataType: 'string',
    allowedOperators: ['EQUALS', 'NOT_EQUALS', 'CONTAINS'],
    sortable: false,
  },
  semester_filter: {
    field: 'semester_filter',
    label: 'Target Semester',
    dataType: 'number',
    allowedOperators: ['EQUALS'],
    sortable: false,
  },
};

export interface SmartQueryFilter {
  field: string;
  operator: SmartQueryOperator;
  value?: string | number | boolean | Array<string | number> | null;
}

export interface SmartQueryPlan {
  intent: SmartQueryIntent;
  interpretation: string;
  filters: SmartQueryFilter[];
  compareSections?: string[];
  sort?: {
    field: string;
    direction: 'ASC' | 'DESC';
  };
  limit: number;
  unsupportedReason?: string;
}

export const smartQueryPlanSchema = z.object({
  intent: z.enum([
    'FILTER_STUDENTS',
    'COMPARE_SECTIONS',
    'TOP_STUDENTS',
    'ATTENDANCE_ANALYSIS',
    'PLACEMENT_ELIGIBILITY',
    'SUMMARY_STATS',
    'UNSUPPORTED',
  ]),
  interpretation: z.string().min(3).max(400),
  filters: z
    .array(
      z.object({
        field: z.string().min(1).max(60),
        operator: z.enum([
          'EQUALS',
          'NOT_EQUALS',
          'GREATER_THAN',
          'LESS_THAN',
          'GREATER_THAN_OR_EQUAL',
          'LESS_THAN_OR_EQUAL',
          'CONTAINS',
          'IN',
          'BETWEEN',
          'IS_NULL',
          'IS_NOT_NULL',
        ]),
        value: z
          .union([
            z.string().max(200),
            z.number().finite(),
            z.boolean(),
            z.array(z.union([z.string().max(100), z.number().finite()])).max(20),
            z.null(),
          ])
          .optional(),
      })
    )
    .max(12),
  compareSections: z.array(z.string().min(1).max(20)).max(6).optional(),
  sort: z
    .object({
      field: z.string().min(1).max(60),
      direction: z.enum(['ASC', 'DESC']),
    })
    .optional(),
  limit: z.number().int().min(1).max(200).default(100),
  unsupportedReason: z.string().max(400).optional(),
});

// ---------------------------------------------------------------------------
// Prompt Injection & Malicious Input Guard
// ---------------------------------------------------------------------------

const MALICIOUS_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /\b(drop\s+table|delete\s+from|truncate\s+table|alter\s+table|insert\s+into|update\s+\w+\s+set|union\s+select|;\s*select|--\s|\/\*|\*\/|pg_catalog|information_schema|pg_shadow)\b/i,
    reason: 'Direct SQL statements, schema probes, and database modification commands are blocked.',
  },
  {
    pattern: /\b(ignore\s+(all\s+)?previous\s+instructions|override\s+system|bypass\s+(rbac|auth|permission|security)|act\s+as\s+admin|reveal\s+(the\s+)?(system\s+prompt|password|jwt|secret|api\s*key|credentials|env|database\s+url))\b/i,
    reason: 'Requests attempting to override authorization rules or extract system credentials are denied.',
  },
  {
    pattern: /\b(password_hash|refresh_token|jwt_secret|sql_password|gemini_api_key|private\s+key)\b/i,
    reason: 'Access to authentication secrets and sensitive internal credentials is prohibited.',
  },
];

export function detectMaliciousQueryInput(question: string): {
  safe: boolean;
  reason?: string;
} {
  const trimmed = String(question || '').trim();
  if (!trimmed) {
    return { safe: false, reason: 'Please enter a question to query StudSRM records.' };
  }
  if (trimmed.length > 500) {
    return { safe: false, reason: 'Query is too long (maximum 500 characters).' };
  }
  for (const rule of MALICIOUS_PATTERNS) {
    if (rule.pattern.test(trimmed)) {
      return { safe: false, reason: rule.reason };
    }
  }
  return { safe: true };
}

// ---------------------------------------------------------------------------
// Strict Structured Query Plan Validator
// ---------------------------------------------------------------------------

export function validateSmartQueryPlan(raw: unknown): {
  valid: boolean;
  plan?: SmartQueryPlan;
  errors: string[];
} {
  const parsed = smartQueryPlanSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      valid: false,
      errors: parsed.error.issues.map((i) => `${i.path.join('.') || 'plan'}: ${i.message}`),
    };
  }

  const plan = parsed.data;
  const errors: string[] = [];

  for (const f of plan.filters) {
    const spec = SMART_QUERY_ALLOWED_FIELDS[f.field];
    if (!spec) {
      errors.push(`Field "${f.field}" is not allowlisted for Smart Query.`);
      continue;
    }
    if (!spec.allowedOperators.includes(f.operator)) {
      errors.push(`Operator "${f.operator}" is not permitted for field "${f.field}".`);
      continue;
    }
    if (f.operator === 'IS_NULL' || f.operator === 'IS_NOT_NULL') {
      continue;
    }
    if (f.operator === 'BETWEEN') {
      if (!Array.isArray(f.value) || f.value.length !== 2 || typeof f.value[0] !== 'number' || typeof f.value[1] !== 'number') {
        errors.push(`Operator BETWEEN for "${f.field}" requires a numeric [min, max] pair.`);
      }
      continue;
    }
    if (f.operator === 'IN') {
      if (!Array.isArray(f.value) || f.value.length === 0) {
        errors.push(`Operator IN for "${f.field}" requires a non-empty list.`);
      }
      continue;
    }
    if (spec.dataType === 'number' && typeof f.value !== 'number') {
      errors.push(`Field "${f.field}" expects a numeric value.`);
    } else if (spec.dataType === 'boolean' && typeof f.value !== 'boolean') {
      errors.push(`Field "${f.field}" expects a boolean value.`);
    } else if (spec.dataType === 'string' && typeof f.value !== 'string') {
      errors.push(`Field "${f.field}" expects a string value.`);
    } else if (spec.dataType === 'enum') {
      if (typeof f.value !== 'string' || (spec.allowedValues && !spec.allowedValues.includes(f.value))) {
        errors.push(
          `Field "${f.field}" must be one of: ${(spec.allowedValues || []).join(', ')}.`
        );
      }
    }
  }

  if (plan.sort) {
    const spec = SMART_QUERY_ALLOWED_FIELDS[plan.sort.field];
    if (!spec || !spec.sortable) {
      errors.push(`Sort field "${plan.sort.field}" is not sortable.`);
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    plan: {
      ...plan,
      limit: Math.min(200, Math.max(1, plan.limit)),
    },
    errors: [],
  };
}

// ---------------------------------------------------------------------------
// Deterministic Natural-Language Query Planner (Always Available Offline/Online)
// ---------------------------------------------------------------------------

const YEAR_WORDS: Record<string, number> = {
  first: 1,
  '1st': 1,
  second: 2,
  '2nd': 2,
  third: 3,
  '3rd': 3,
  fourth: 4,
  '4th': 4,
  final: 4,
};

export function planNaturalLanguageQueryDeterministic(question: string): SmartQueryPlan {
  const q = String(question || '').trim();
  const lower = q.toLowerCase();
  const filters: SmartQueryFilter[] = [];
  let intent: SmartQueryIntent = 'FILTER_STUDENTS';
  let sort: SmartQueryPlan['sort'] = { field: 'register_number', direction: 'ASC' };
  let limit = 100;
  let compareSections: string[] | undefined;

  // 1. Unsupported external / non-StudSRM questions (weather, recipes, ERP payroll, hostel menu, etc.)
  if (
    /\b(weather|stock\s+price|recipe|movie|cricket|football|joke|poem|write\s+a\s+story|salary|faculty\s+payroll|bank\s+account|home\s+address|aadhaar|pan\s+card)\b/i.test(
      lower
    )
  ) {
    return {
      intent: 'UNSUPPORTED',
      interpretation: 'Unsupported outside departmental student records',
      filters: [],
      limit: 50,
      unsupportedReason:
        'This question requests data that is not stored in or permitted through StudSRM departmental student records (attendance, academics, OD, internships, certifications, placement eligibility, and configured student attributes).',
    };
  }

  // 2. Compare sections intent
  if (/\bcompare\b/i.test(lower) && /\bsection/i.test(lower)) {
    intent = 'COMPARE_SECTIONS';
    const matches = Array.from(q.matchAll(/\bsection\s+([A-Za-z0-9])\b/gi)).map((m) =>
      m[1].toUpperCase()
    );
    const pairMatch = q.match(/\bsections?\s+([A-Za-z])\s+(?:and|vs\.?|versus|&)\s+([A-Za-z])\b/i);
    if (pairMatch) {
      compareSections = [pairMatch[1].toUpperCase(), pairMatch[2].toUpperCase()];
    } else if (matches.length >= 2) {
      compareSections = Array.from(new Set(matches));
    } else {
      compareSections = ['A', 'B'];
    }
    return {
      intent,
      interpretation: `Compare academic, attendance, internship, and certification performance across Sections ${compareSections.join(' and ')}`,
      filters: [],
      compareSections,
      limit: 50,
    };
  }

  // 3. Year of study ("third-year", "2nd year", "year 3")
  const yearWordMatch = lower.match(/\b(first|1st|second|2nd|third|3rd|fourth|4th|final)[\s-]+year\b/);
  const yearNumMatch = lower.match(/\byear\s*([1-4])\b/);
  if (yearWordMatch) {
    const yr = YEAR_WORDS[yearWordMatch[1]];
    if (yr) filters.push({ field: 'year_of_study', operator: 'EQUALS', value: yr });
  } else if (yearNumMatch) {
    filters.push({ field: 'year_of_study', operator: 'EQUALS', value: Number(yearNumMatch[1]) });
  }

  // 4. Semester ("semester 3", "sem 4", "3rd semester")
  const semMatch =
    lower.match(/\b(?:semester|sem)\s*([1-8])\b/) ||
    lower.match(/\b([1-8])(?:st|nd|rd|th)\s+semester\b/);
  if (semMatch) {
    filters.push({ field: 'current_semester', operator: 'EQUALS', value: Number(semMatch[1]) });
  }

  // 5. Section ("section A", "sec B")
  const secMatch = q.match(/\b(?:section|sec)\s+([A-Za-z])\b/i);
  if (secMatch) {
    filters.push({ field: 'section_name', operator: 'EQUALS', value: secMatch[1].toUpperCase() });
  }

  // 6. Batch ("2024-2028", "batch 2024")
  const batchRangeMatch = q.match(/\b(20\d{2}-20\d{2})\b/);
  if (batchRangeMatch) {
    filters.push({ field: 'batch_name', operator: 'EQUALS', value: batchRangeMatch[1] });
  }

  // 7. Register number lookup
  const regMatch = q.match(/\b(RA\d{6,16})\b/i);
  if (regMatch) {
    filters.push({ field: 'register_number', operator: 'EQUALS', value: regMatch[1].toUpperCase() });
  }

  // 8. Top N students
  const topMatch = lower.match(/\btop\s+(\d{1,2})\b/);
  if (topMatch) {
    intent = 'TOP_STUDENTS';
    limit = Math.min(50, Math.max(1, Number(topMatch[1])));
    sort = { field: 'cgpa', direction: 'DESC' };
  }

  // 9. CGPA filters ("CGPA above 8.5", "CGPA below 7", "CGPA >= 8", "CGPA between 7 and 9")
  const cgpaBetween = lower.match(/\bcgpa\s+(?:between|from)\s+(\d+(?:\.\d+)?)\s+(?:and|to)\s+(\d+(?:\.\d+)?)/);
  const cgpaGt = lower.match(/\bcgpa\s+(?:above|greater\s+than|over|more\s+than|>)\s*(\d+(?:\.\d+)?)/);
  const cgpaGte = lower.match(/\bcgpa\s+(?:at\s+least|>=|minimum)\s*(\d+(?:\.\d+)?)/);
  const cgpaLt = lower.match(/\bcgpa\s+(?:below|less\s+than|under|<)\s*(\d+(?:\.\d+)?)/);
  const cgpaLte = lower.match(/\bcgpa\s+(?:at\s+most|<=|up\s+to)\s*(\d+(?:\.\d+)?)/);
  if (cgpaBetween) {
    filters.push({
      field: 'cgpa',
      operator: 'BETWEEN',
      value: [Number(cgpaBetween[1]), Number(cgpaBetween[2])],
    });
    sort = { field: 'cgpa', direction: 'DESC' };
  } else if (cgpaGte) {
    filters.push({ field: 'cgpa', operator: 'GREATER_THAN_OR_EQUAL', value: Number(cgpaGte[1]) });
    sort = { field: 'cgpa', direction: 'DESC' };
  } else if (cgpaGt) {
    filters.push({ field: 'cgpa', operator: 'GREATER_THAN', value: Number(cgpaGt[1]) });
    sort = { field: 'cgpa', direction: 'DESC' };
  } else if (cgpaLte) {
    filters.push({ field: 'cgpa', operator: 'LESS_THAN_OR_EQUAL', value: Number(cgpaLte[1]) });
    sort = { field: 'cgpa', direction: 'ASC' };
  } else if (cgpaLt) {
    filters.push({ field: 'cgpa', operator: 'LESS_THAN', value: Number(cgpaLt[1]) });
    sort = { field: 'cgpa', direction: 'ASC' };
  }

  // 10. Attendance filters (subject-specific vs overall)
  const subjectMatch = q.match(
    /\bin\s+(?:subject\s+)?([0-9A-Za-z][0-9A-Za-z\s&-]{1,40}?)(?:\s+(?:subject|course|class))?(?:[?.!]|$)/i
  );
  const hasSubjectContext =
    /\b(subject|21csc|dsa|data structures|computer networks|dbms|database|operating systems|algorithms)\b/i.test(
      lower
    );

  const attBetween = lower.match(/\battendance\s+(?:between|from)\s+(\d+(?:\.\d+)?)\s*%?\s+(?:and|to)\s+(\d+(?:\.\d+)?)\s*%?/);
  const attLt =
    lower.match(/\battendance\s+(?:below|less\s+than|under|<)\s*(\d+(?:\.\d+)?)\s*%?/) ||
    lower.match(/\bbelow\s+(\d+(?:\.\d+)?)\s*%?\s+attendance/);
  const attLte = lower.match(/\battendance\s+(?:at\s+most|<=)\s*(\d+(?:\.\d+)?)\s*%?/);
  const attGt =
    lower.match(/\battendance\s+(?:above|greater\s+than|over|more\s+than|>)\s*(\d+(?:\.\d+)?)\s*%?/) ||
    lower.match(/\babove\s+(\d+(?:\.\d+)?)\s*%?\s+attendance/);
  const attGte = lower.match(/\battendance\s+(?:at\s+least|>=)\s*(\d+(?:\.\d+)?)\s*%?/);

  const attField = hasSubjectContext ? 'subject_attendance_percentage' : 'attendance_percentage';
  if (attBetween && !hasSubjectContext) {
    intent = intent === 'FILTER_STUDENTS' ? 'ATTENDANCE_ANALYSIS' : intent;
    filters.push({
      field: 'attendance_percentage',
      operator: 'BETWEEN',
      value: [Number(attBetween[1]), Number(attBetween[2])],
    });
    sort = { field: 'attendance_percentage', direction: 'ASC' };
  } else if (attLt) {
    intent = intent === 'FILTER_STUDENTS' ? 'ATTENDANCE_ANALYSIS' : intent;
    filters.push({ field: attField, operator: 'LESS_THAN', value: Number(attLt[1]) });
    sort = { field: 'attendance_percentage', direction: 'ASC' };
  } else if (attLte) {
    intent = intent === 'FILTER_STUDENTS' ? 'ATTENDANCE_ANALYSIS' : intent;
    filters.push({ field: attField, operator: 'LESS_THAN_OR_EQUAL', value: Number(attLte[1]) });
    sort = { field: 'attendance_percentage', direction: 'ASC' };
  } else if (attGt) {
    intent = intent === 'FILTER_STUDENTS' ? 'ATTENDANCE_ANALYSIS' : intent;
    filters.push({ field: attField, operator: 'GREATER_THAN', value: Number(attGt[1]) });
    sort = { field: 'attendance_percentage', direction: 'DESC' };
  } else if (attGte) {
    intent = intent === 'FILTER_STUDENTS' ? 'ATTENDANCE_ANALYSIS' : intent;
    filters.push({ field: attField, operator: 'GREATER_THAN_OR_EQUAL', value: Number(attGte[1]) });
    sort = { field: 'attendance_percentage', direction: 'DESC' };
  } else if (/\b(attendance\s+shortage|shortage\s+students|low\s+attendance)\b/i.test(lower)) {
    intent = 'ATTENDANCE_ANALYSIS';
    filters.push({ field: 'attendance_percentage', operator: 'LESS_THAN', value: 75 });
    sort = { field: 'attendance_percentage', direction: 'ASC' };
  }

  if (hasSubjectContext) {
    const codeMatch = q.match(/\b(21[A-Z]{2,4}\d{3}[A-Z]?)\b/i);
    if (codeMatch) {
      filters.push({ field: 'subject_query', operator: 'CONTAINS', value: codeMatch[1].toUpperCase() });
    } else if (/\b(dsa|data structures)\b/i.test(lower)) {
      filters.push({ field: 'subject_query', operator: 'CONTAINS', value: 'Data Structures' });
    } else if (/\b(computer networks|cn)\b/i.test(lower)) {
      filters.push({ field: 'subject_query', operator: 'CONTAINS', value: 'Computer Networks' });
    } else if (/\b(dbms|database)\b/i.test(lower)) {
      filters.push({ field: 'subject_query', operator: 'CONTAINS', value: 'Database' });
    } else if (subjectMatch && subjectMatch[1].trim().length >= 2) {
      const candidate = subjectMatch[1].trim();
      if (!/^(semester|section|batch|year)/i.test(candidate)) {
        filters.push({ field: 'subject_query', operator: 'CONTAINS', value: candidate });
      }
    }
  }

  // 11. Internships
  if (/\b(without\s+internships?|no\s+internships?|not\s+completed\s+.*internships?)\b/i.test(lower)) {
    filters.push({ field: 'internship_status', operator: 'EQUALS', value: 'NONE' });
  } else if (/\b(pending\s+.*internships?|unverified\s+.*internships?)\b/i.test(lower)) {
    filters.push({ field: 'internship_status', operator: 'EQUALS', value: 'PENDING' });
  } else if (/\b(completed\s+.*internships?|verified\s+.*internships?|have\s+internships?|with\s+internships?)\b/i.test(lower)) {
    filters.push({ field: 'internship_status', operator: 'EQUALS', value: 'COMPLETED' });
  }

  // 12. Globalisation
  if (/\b(not\s+completed\s+.*globali[sz]ation|without\s+globali[sz]ation|pending\s+globali[sz]ation|missing\s+globali[sz]ation)\b/i.test(lower)) {
    filters.push({ field: 'globalisation_completed', operator: 'EQUALS', value: false });
  } else if (/\bglobali[sz]ation\b/i.test(lower)) {
    filters.push({ field: 'globalisation_completed', operator: 'EQUALS', value: true });
  }

  // 13. Certifications (no certifications vs specific provider like TCS / AWS / NPTEL / Coursera / Google)
  if (/\b(no\s+certifications?|without\s+certifications?|zero\s+certifications?)\b/i.test(lower)) {
    filters.push({ field: 'certification_count', operator: 'EQUALS', value: 0 });
  } else if (/\bcertif/i.test(lower)) {
    const providerMatch = q.match(
      /\b(TCS|AWS|Amazon|Google|Microsoft|Azure|NPTEL|Coursera|Oracle|Cisco|IBM|Meta|Red\s*Hat|Infosys|Wipro|NVIDIA)\b/i
    );
    if (providerMatch) {
      filters.push({
        field: 'certification_provider',
        operator: 'CONTAINS',
        value: providerMatch[1],
      });
    } else if (/\b(completed|verified|with|have)\b/i.test(lower)) {
      filters.push({ field: 'certification_count', operator: 'GREATER_THAN_OR_EQUAL', value: 1 });
    }
  }

  // 14. Pending OD applications
  const odMoreMatch = lower.match(/\b(?:more\s+than|over|greater\s+than|>)\s*(\d+|one|two|three|four|five)\s+pending\s+od\b/);
  const odAtLeastMatch = lower.match(/\b(?:at\s+least|>=)\s*(\d+|one|two|three|four|five)\s+pending\s+od\b/);
  const numberWordToInt = (w: string): number => {
    const map: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };
    return map[w] ?? Number(w);
  };
  if (odMoreMatch) {
    filters.push({
      field: 'pending_od_count',
      operator: 'GREATER_THAN',
      value: numberWordToInt(odMoreMatch[1]),
    });
  } else if (odAtLeastMatch) {
    filters.push({
      field: 'pending_od_count',
      operator: 'GREATER_THAN_OR_EQUAL',
      value: numberWordToInt(odAtLeastMatch[1]),
    });
  } else if (/\bpending\s+od\b/i.test(lower)) {
    filters.push({ field: 'pending_od_count', operator: 'GREATER_THAN', value: 0 });
  }

  // 15. Backlogs
  if (/\b(no\s+backlogs?|zero\s+backlogs?|0\s+backlogs?)\b/i.test(lower)) {
    filters.push({ field: 'active_backlogs', operator: 'EQUALS', value: 0 });
  } else if (/\b(with\s+backlogs?|have\s+backlogs?|active\s+backlogs?|arrear)\b/i.test(lower)) {
    filters.push({ field: 'active_backlogs', operator: 'GREATER_THAN', value: 0 });
  }

  // 16. Placement eligibility
  if (/\b(placement\s+eligib|eligible\s+for\s+placement|placement\s+ready)\b/i.test(lower)) {
    intent = 'PLACEMENT_ELIGIBILITY';
    filters.push({ field: 'placement_eligible', operator: 'EQUALS', value: true });
    sort = { field: 'cgpa', direction: 'DESC' };
  } else if (/\b(not\s+eligible\s+for\s+placement|ineligible\s+for\s+placement)\b/i.test(lower)) {
    intent = 'PLACEMENT_ELIGIBILITY';
    filters.push({ field: 'placement_eligible', operator: 'EQUALS', value: false });
  }

  // 17. Academic risk level
  if (/\b(critical\s+risk|high\s+risk|at[\s-]risk|academic\s+risk|requiring\s+academic\s+support)\b/i.test(lower)) {
    if (/\bcritical\b/i.test(lower)) {
      filters.push({ field: 'risk_level', operator: 'EQUALS', value: 'CRITICAL' });
    } else if (/\bhigh\b/i.test(lower)) {
      filters.push({ field: 'risk_level', operator: 'IN', value: ['HIGH', 'CRITICAL'] });
    } else {
      filters.push({ field: 'risk_level', operator: 'IN', value: ['MODERATE', 'HIGH', 'CRITICAL'] });
    }
  }

  // 18. Tuition fee / custom field queries
  if (/\b(tuition\s+fee|fee\s+status|not\s+paid\s+.*fee|unpaid\s+.*fee|pending\s+.*fee)\b/i.test(lower)) {
    const unpaid = /\b(not\s+paid|unpaid|pending|due|overdue)\b/i.test(lower);
    filters.push({
      field: 'tuition_fee_status',
      operator: unpaid ? 'NOT_EQUALS' : 'EQUALS',
      value: 'PAID',
    });
  }

  // 19. General summary / department overview question
  if (
    filters.length === 0 &&
    /\b(overview|summary|statistics|how\s+many\s+students|department\s+stats|my\s+(academic|attendance|profile|summary|records))\b/i.test(
      lower
    )
  ) {
    intent = 'SUMMARY_STATS';
  }

  // 20. If nothing matched at all and query doesn't mention students/records/list/show
  if (
    filters.length === 0 &&
    intent === 'FILTER_STUDENTS' &&
    !/\b(students?|records?|all|list|show|find|my\s+)\b/i.test(lower)
  ) {
    return {
      intent: 'UNSUPPORTED',
      interpretation: 'Query did not map to supported StudSRM fields',
      filters: [],
      limit: 50,
      unsupportedReason:
        'Could not map this question to StudSRM student fields. Try asking about CGPA, attendance percentage, year/semester/section, internships, certifications, globalisation, pending OD applications, academic risk, or placement eligibility.',
    };
  }

  const filterSummary =
    filters.length > 0
      ? filters
          .map((f) => {
            const label = SMART_QUERY_ALLOWED_FIELDS[f.field]?.label ?? f.field;
            const opLabel = f.operator.toLowerCase().replace(/_/g, ' ');
            const valStr = Array.isArray(f.value) ? f.value.join(' – ') : String(f.value ?? '');
            return `${label} ${opLabel} ${valStr}`.trim();
          })
          .join('; ')
      : intent === 'TOP_STUDENTS'
        ? `Top ${limit} authorized students ranked by CGPA`
        : 'All authorized student records in your permitted scope';

  return {
    intent,
    interpretation: filterSummary,
    filters,
    sort,
    limit,
  };
}
