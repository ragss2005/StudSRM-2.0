export type StandardImportField =
  | 'registerNumber'
  | 'fullName'
  | 'universityStudentId'
  | 'institutionalEmail'
  | 'personalEmail'
  | 'phoneNumber'
  | 'alternatePhone'
  | 'departmentCode'
  | 'programmeCode'
  | 'batchName'
  | 'admissionYear'
  | 'currentSemester'
  | 'sectionName'
  | 'dateOfBirth'
  | 'gender';

export interface CustomFieldDefinitionLite {
  id: string;
  fieldName: string;
  internalKey: string;
  fieldType: 'TEXT' | 'NUMBER' | 'DATE' | 'BOOLEAN' | 'DROPDOWN' | 'EMAIL' | 'PHONE';
  isRequired: boolean;
  dropdownOptions?: string[];
  isActive: boolean;
}

export type ConflictPolicy = 'SKIP' | 'UPDATE';

export type RowAction = 'CREATE' | 'UPDATE' | 'SKIP' | 'REJECT';

export interface ImportValidationError {
  rowNumber: number;
  fieldName: string;
  errorCode: string;
  errorMessage: string;
}

export interface ValidatedStudentRow {
  rowNumber: number;
  action: RowAction;
  registerNumber: string;
  fullName: string;
  universityStudentId?: string;
  institutionalEmail: string;
  personalEmail?: string;
  phoneNumber?: string;
  alternatePhone?: string;
  departmentId?: string;
  departmentCode?: string;
  programmeId?: string;
  programmeCode?: string;
  batchId?: string;
  batchName?: string;
  sectionId?: string;
  sectionName?: string;
  admissionYear: number;
  currentSemester: number;
  dateOfBirth?: string;
  gender?: string;
  customValues: Record<string, string>;
  errors: ImportValidationError[];
}

export interface ImportPreviewResult {
  totalRows: number;
  newCount: number;
  existingCount: number;
  updatedCount: number;
  skippedCount: number;
  invalidCount: number;
  rows: ValidatedStudentRow[];
  errors: ImportValidationError[];
}

export const STANDARD_FIELD_LABELS: Record<StandardImportField, string> = {
  registerNumber: 'Register Number',
  fullName: 'Student Name',
  universityStudentId: 'Student ID',
  institutionalEmail: 'Institutional Email',
  personalEmail: 'Personal Email',
  phoneNumber: 'Phone Number',
  alternatePhone: 'Alternate Phone',
  departmentCode: 'Department',
  programmeCode: 'Programme',
  batchName: 'Batch',
  admissionYear: 'Admission Year',
  currentSemester: 'Semester',
  sectionName: 'Section',
  dateOfBirth: 'Date of Birth',
  gender: 'Gender',
};

const FIELD_ALIASES: Record<StandardImportField, string[]> = {
  registerNumber: [
    'register number',
    'reg no',
    'regno',
    'reg number',
    'registration number',
    'registration no',
    'register_number',
    'reg_no',
    'roll no',
    'roll number',
  ],
  fullName: ['student name', 'full name', 'name', 'student_name', 'full_name', 'candidate name'],
  universityStudentId: [
    'student id',
    'university student id',
    'university_student_id',
    'student_id',
    'erp id',
    'id number',
  ],
  institutionalEmail: [
    'institutional email',
    'email',
    'official email',
    'institutional_email',
    'college email',
    'srm email',
    'login email',
  ],
  personalEmail: ['personal email', 'personal_email', 'secondary email', 'alt email'],
  phoneNumber: [
    'phone number',
    'phone',
    'mobile',
    'mobile number',
    'contact number',
    'contact',
    'phone_number',
    'student phone',
  ],
  alternatePhone: [
    'alternate phone',
    'alternate_phone',
    'alt phone',
    'parent phone',
    'guardian phone',
  ],
  departmentCode: ['department', 'dept', 'department code', 'department_code', 'branch'],
  programmeCode: ['programme', 'program', 'programme code', 'programme_code', 'degree', 'course'],
  batchName: ['batch', 'batch name', 'batch_name', 'academic batch'],
  admissionYear: ['admission year', 'admission_year', 'admitted year', 'join year', 'year'],
  currentSemester: ['semester', 'current semester', 'sem', 'current_semester'],
  sectionName: ['section', 'class section', 'section name', 'sec', 'section_name'],
  dateOfBirth: ['date of birth', 'dob', 'date_of_birth', 'birth date'],
  gender: ['gender', 'sex'],
};

export function normalizeHeader(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[_\-./]+/g, ' ')
    .replace(/\s+/g, ' ');
}

export function normalizeRegisterNumber(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export function isValidRegisterNumber(regNo: string): boolean {
  const normalized = normalizeRegisterNumber(regNo);
  // Institutional register numbers (e.g., RA2411003050218) must be 8-20 uppercase alphanumeric characters with digits
  return /^[A-Z]{2,4}[0-9]{6,16}$/.test(normalized);
}

export function proposeInstitutionalEmail(registerNumber: string): string {
  return `${normalizeRegisterNumber(registerNumber)}ist@gmail.com`;
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

export function isValidPhone(phone: string): boolean {
  const digits = phone.replace(/[\s\-()+]/g, '');
  return /^\d{10,15}$/.test(digits);
}

export function autoMapColumns(
  headers: string[],
  customFields: CustomFieldDefinitionLite[] = []
): {
  mapping: Record<string, string>;
  unmatchedHeaders: string[];
} {
  const mapping: Record<string, string> = {};
  const usedTargets = new Set<string>();
  const unmatchedHeaders: string[] = [];

  for (const header of headers) {
    const norm = normalizeHeader(header);
    if (!norm) continue;

    let matchedTarget: string | null = null;

    // 1. Check standard field aliases
    for (const [fieldKey, aliases] of Object.entries(FIELD_ALIASES)) {
      if (usedTargets.has(fieldKey)) continue;
      if (aliases.includes(norm) || normalizeHeader(fieldKey) === norm) {
        matchedTarget = fieldKey;
        break;
      }
    }

    // 2. Check custom fields by name or internal key
    if (!matchedTarget) {
      for (const cf of customFields) {
        if (!cf.isActive) continue;
        const target = `custom:${cf.internalKey}`;
        if (usedTargets.has(target)) continue;
        if (
          normalizeHeader(cf.fieldName) === norm ||
          normalizeHeader(cf.internalKey) === norm
        ) {
          matchedTarget = target;
          break;
        }
      }
    }

    if (matchedTarget) {
      mapping[header] = matchedTarget;
      usedTargets.add(matchedTarget);
    } else {
      unmatchedHeaders.push(header);
    }
  }

  return { mapping, unmatchedHeaders };
}

export function validateCustomFieldValue(
  field: CustomFieldDefinitionLite,
  rawValue: string | undefined
): string | null {
  const value = (rawValue ?? '').trim();
  if (!value) {
    return field.isRequired ? `${field.fieldName} is required.` : null;
  }

  switch (field.fieldType) {
    case 'NUMBER':
      if (Number.isNaN(Number(value))) {
        return `${field.fieldName} must be a valid number.`;
      }
      return null;
    case 'DATE':
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) {
        return `${field.fieldName} must be a valid date (YYYY-MM-DD).`;
      }
      return null;
    case 'BOOLEAN':
      if (!['true', 'false', 'yes', 'no', '1', '0'].includes(value.toLowerCase())) {
        return `${field.fieldName} must be Yes/No or True/False.`;
      }
      return null;
    case 'EMAIL':
      if (!isValidEmail(value)) {
        return `${field.fieldName} must be a valid email address.`;
      }
      return null;
    case 'PHONE':
      if (!isValidPhone(value)) {
        return `${field.fieldName} must be a valid phone number.`;
      }
      return null;
    case 'DROPDOWN': {
      const options = field.dropdownOptions ?? [];
      if (
        options.length > 0 &&
        !options.some((opt) => opt.toLowerCase() === value.toLowerCase())
      ) {
        return `${field.fieldName} must be one of: ${options.join(', ')}.`;
      }
      return null;
    }
    case 'TEXT':
    default:
      return null;
  }
}

export interface ImportReferenceCatalog {
  departments: Array<{ id: string; code: string; name: string }>;
  programmes: Array<{ id: string; code: string; name: string; departmentId: string }>;
  batches: Array<{ id: string; name: string; admissionYear: number; programmeId: string }>;
  sections: Array<{ id: string; name: string; batchId: string; semesterNumber?: number }>;
  existingRegisterNumbers: Set<string>;
  customFields: CustomFieldDefinitionLite[];
  defaultDepartmentId?: string;
  defaultProgrammeId?: string;
  defaultBatchId?: string;
  defaultSectionId?: string;
  defaultSemester?: number;
  allowedBatchSectionPairs?: Array<{ batchId: string; sectionId: string }> | null;
}

export function validateImportRows(
  rawRows: Array<Record<string, unknown>>,
  columnMapping: Record<string, string>,
  conflictPolicy: ConflictPolicy,
  catalog: ImportReferenceCatalog
): ImportPreviewResult {
  const seenRegNos = new Map<string, number>();
  const rows: ValidatedStudentRow[] = [];
  const allErrors: ImportValidationError[] = [];

  let newCount = 0;
  let existingCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  let invalidCount = 0;

  // Build reverse lookup: targetField -> sourceHeader
  const targetToHeader = new Map<string, string>();
  for (const [header, target] of Object.entries(columnMapping)) {
    if (target && target !== '__ignore__') {
      targetToHeader.set(target, header);
    }
  }

  const getCell = (row: Record<string, unknown>, target: string): string => {
    const header = targetToHeader.get(target);
    if (!header) return '';
    const v = row[header];
    if (v === null || v === undefined) return '';
    return String(v).trim();
  };

  for (let i = 0; i < rawRows.length; i++) {
    const rowNumber = i + 2; // 1-indexed header at row 1, data starts at row 2
    const raw = rawRows[i];
    const rowErrors: ImportValidationError[] = [];

    const rawRegNo = getCell(raw, 'registerNumber');
    const regNo = normalizeRegisterNumber(rawRegNo);
    const fullName = getCell(raw, 'fullName');
    const universityStudentId = getCell(raw, 'universityStudentId') || undefined;
    const rawEmail = getCell(raw, 'institutionalEmail');
    const personalEmail = getCell(raw, 'personalEmail') || undefined;
    const phoneNumber = getCell(raw, 'phoneNumber') || undefined;
    const alternatePhone = getCell(raw, 'alternatePhone') || undefined;
    const rawDept = getCell(raw, 'departmentCode');
    const rawProg = getCell(raw, 'programmeCode');
    const rawBatch = getCell(raw, 'batchName');
    const rawSection = getCell(raw, 'sectionName');
    const rawSem = getCell(raw, 'currentSemester');
    const rawAdmYear = getCell(raw, 'admissionYear');
    const dateOfBirth = getCell(raw, 'dateOfBirth') || undefined;
    const gender = getCell(raw, 'gender') || undefined;

    // 1. Register number validation
    if (!regNo) {
      rowErrors.push({
        rowNumber,
        fieldName: 'Register Number',
        errorCode: 'MISSING_REGISTER_NUMBER',
        errorMessage: 'Missing register number.',
      });
    } else if (!isValidRegisterNumber(regNo)) {
      rowErrors.push({
        rowNumber,
        fieldName: 'Register Number',
        errorCode: 'INVALID_REGISTER_NUMBER',
        errorMessage: `Invalid register number format (${rawRegNo}). Expected format like RA2411003050218.`,
      });
    } else if (seenRegNos.has(regNo)) {
      rowErrors.push({
        rowNumber,
        fieldName: 'Register Number',
        errorCode: 'DUPLICATE_IN_FILE',
        errorMessage: `Duplicate register number ${regNo} in file (first seen on row ${seenRegNos.get(regNo)}).`,
      });
    } else {
      seenRegNos.set(regNo, rowNumber);
    }

    // 2. Full name
    if (!fullName || fullName.length < 2) {
      rowErrors.push({
        rowNumber,
        fieldName: 'Student Name',
        errorCode: 'MISSING_NAME',
        errorMessage: 'Student full name is required.',
      });
    }

    // 3. Emails
    const institutionalEmail = rawEmail
      ? rawEmail.trim().toLowerCase()
      : regNo && isValidRegisterNumber(regNo)
      ? proposeInstitutionalEmail(regNo).toLowerCase()
      : '';

    if (!institutionalEmail || !isValidEmail(institutionalEmail)) {
      rowErrors.push({
        rowNumber,
        fieldName: 'Institutional Email',
        errorCode: 'INVALID_EMAIL',
        errorMessage: `Invalid institutional email (${rawEmail || 'empty'}).`,
      });
    }

    if (personalEmail && !isValidEmail(personalEmail)) {
      rowErrors.push({
        rowNumber,
        fieldName: 'Personal Email',
        errorCode: 'INVALID_PERSONAL_EMAIL',
        errorMessage: `Invalid personal email (${personalEmail}).`,
      });
    }

    // 4. Phones
    if (phoneNumber && !isValidPhone(phoneNumber)) {
      rowErrors.push({
        rowNumber,
        fieldName: 'Phone Number',
        errorCode: 'INVALID_PHONE',
        errorMessage: `Invalid phone number (${phoneNumber}). Expected 10-15 digits.`,
      });
    }
    if (alternatePhone && !isValidPhone(alternatePhone)) {
      rowErrors.push({
        rowNumber,
        fieldName: 'Alternate Phone',
        errorCode: 'INVALID_ALT_PHONE',
        errorMessage: `Invalid alternate phone number (${alternatePhone}).`,
      });
    }

    // 5. Department resolution
    const matchedDept = rawDept
      ? catalog.departments.find(
          (d) =>
            d.code.toLowerCase() === rawDept.toLowerCase() ||
            d.name.toLowerCase() === rawDept.toLowerCase()
        )
      : catalog.departments.find((d) => d.id === catalog.defaultDepartmentId) ??
        catalog.departments[0];

    if (!matchedDept) {
      rowErrors.push({
        rowNumber,
        fieldName: 'Department',
        errorCode: 'UNKNOWN_DEPARTMENT',
        errorMessage: `Unknown department "${rawDept}".`,
      });
    }

    // 6. Programme resolution
    const matchedProg = rawProg
      ? catalog.programmes.find(
          (p) =>
            p.code.toLowerCase() === rawProg.toLowerCase() ||
            p.name.toLowerCase() === rawProg.toLowerCase()
        )
      : catalog.programmes.find((p) => p.id === catalog.defaultProgrammeId) ??
        catalog.programmes.find((p) => !matchedDept || p.departmentId === matchedDept.id);

    if (!matchedProg) {
      rowErrors.push({
        rowNumber,
        fieldName: 'Programme',
        errorCode: 'UNKNOWN_PROGRAMME',
        errorMessage: `Unknown programme "${rawProg}".`,
      });
    }

    // 7. Batch resolution
    const matchedBatch = rawBatch
      ? catalog.batches.find((b) => b.name.toLowerCase() === rawBatch.toLowerCase())
      : catalog.batches.find((b) => b.id === catalog.defaultBatchId);

    if (!matchedBatch) {
      rowErrors.push({
        rowNumber,
        fieldName: 'Batch',
        errorCode: 'INVALID_BATCH',
        errorMessage: rawBatch
          ? `Unknown batch "${rawBatch}".`
          : 'Batch is required when not pre-selected.',
      });
    }

    // 8. Section resolution
    const matchedSection = rawSection
      ? catalog.sections.find(
          (s) =>
            (!matchedBatch || s.batchId === matchedBatch.id) &&
            s.name.toLowerCase() === rawSection.toLowerCase()
        )
      : catalog.sections.find((s) => s.id === catalog.defaultSectionId);

    if (!matchedSection) {
      rowErrors.push({
        rowNumber,
        fieldName: 'Section',
        errorCode: 'UNKNOWN_SECTION',
        errorMessage: rawSection
          ? `Unknown section "${rawSection}" for selected batch.`
          : 'Section is required when not pre-selected.',
      });
    }

    // 9. Mentor class-level scope enforcement
    if (
      matchedBatch &&
      matchedSection &&
      catalog.allowedBatchSectionPairs &&
      !catalog.allowedBatchSectionPairs.some(
        (pair) => pair.batchId === matchedBatch.id && pair.sectionId === matchedSection.id
      )
    ) {
      rowErrors.push({
        rowNumber,
        fieldName: 'Section',
        errorCode: 'UNAUTHORIZED_CLASS_SCOPE',
        errorMessage: `You are not authorized to import students into ${matchedBatch.name} / Section ${matchedSection.name}.`,
      });
    }

    // 10. Semester & Admission Year
    const currentSemester = rawSem
      ? Number.parseInt(rawSem, 10)
      : matchedSection?.semesterNumber ?? catalog.defaultSemester ?? 1;

    if (!Number.isInteger(currentSemester) || currentSemester < 1 || currentSemester > 12) {
      rowErrors.push({
        rowNumber,
        fieldName: 'Semester',
        errorCode: 'INVALID_SEMESTER',
        errorMessage: `Invalid semester value "${rawSem}". Must be between 1 and 12.`,
      });
    }

    const admissionYear = rawAdmYear
      ? Number.parseInt(rawAdmYear, 10)
      : matchedBatch?.admissionYear ?? new Date().getFullYear();

    if (!Number.isInteger(admissionYear) || admissionYear < 2000 || admissionYear > 2100) {
      rowErrors.push({
        rowNumber,
        fieldName: 'Admission Year',
        errorCode: 'INVALID_ADMISSION_YEAR',
        errorMessage: `Invalid admission year "${rawAdmYear}".`,
      });
    }

    // 11. Custom fields validation
    const customValues: Record<string, string> = {};
    for (const cf of catalog.customFields) {
      if (!cf.isActive) continue;
      const targetKey = `custom:${cf.internalKey}`;
      const val = getCell(raw, targetKey);
      const cfError = validateCustomFieldValue(cf, val);
      if (cfError) {
        rowErrors.push({
          rowNumber,
          fieldName: cf.fieldName,
          errorCode: 'INVALID_CUSTOM_FIELD',
          errorMessage: cfError,
        });
      } else if (val) {
        customValues[cf.id] = val;
      }
    }

    // 12. Determine row action
    let action: RowAction;
    if (rowErrors.length > 0) {
      action = 'REJECT';
      invalidCount += 1;
      allErrors.push(...rowErrors);
    } else if (catalog.existingRegisterNumbers.has(regNo)) {
      existingCount += 1;
      if (conflictPolicy === 'UPDATE') {
        action = 'UPDATE';
        updatedCount += 1;
      } else {
        action = 'SKIP';
        skippedCount += 1;
      }
    } else {
      action = 'CREATE';
      newCount += 1;
    }

    rows.push({
      rowNumber,
      action,
      registerNumber: regNo,
      fullName,
      universityStudentId,
      institutionalEmail,
      personalEmail,
      phoneNumber,
      alternatePhone,
      departmentId: matchedDept?.id,
      departmentCode: matchedDept?.code,
      programmeId: matchedProg?.id,
      programmeCode: matchedProg?.code,
      batchId: matchedBatch?.id,
      batchName: matchedBatch?.name,
      sectionId: matchedSection?.id,
      sectionName: matchedSection?.name,
      admissionYear,
      currentSemester,
      dateOfBirth,
      gender,
      customValues,
      errors: rowErrors,
    });
  }

  return {
    totalRows: rawRows.length,
    newCount,
    existingCount,
    updatedCount,
    skippedCount,
    invalidCount,
    rows,
    errors: allErrors,
  };
}
