import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoMapColumns,
  isValidRegisterNumber,
  proposeInstitutionalEmail,
  validateImportRows,
  type ImportReferenceCatalog,
} from './importEngine';

const sampleCatalog: ImportReferenceCatalog = {
  departments: [{ id: 'dept-1', code: 'CSE', name: 'Computer Science and Engineering' }],
  programmes: [
    { id: 'prog-1', code: 'BTECH-CSE', name: 'B.Tech CSE', departmentId: 'dept-1' },
  ],
  batches: [{ id: 'batch-1', name: '2024-2028', admissionYear: 2024, programmeId: 'prog-1' }],
  sections: [
    { id: 'sec-a', name: 'A', batchId: 'batch-1', semesterNumber: 3 },
    { id: 'sec-b', name: 'B', batchId: 'batch-1', semesterNumber: 3 },
  ],
  existingRegisterNumbers: new Set(['RA2411003050201']),
  customFields: [
    {
      id: 'cf-bus',
      fieldName: 'Bus Route',
      internalKey: 'bus_route',
      fieldType: 'TEXT',
      isRequired: false,
      isActive: true,
    },
    {
      id: 'cf-hostel',
      fieldName: 'Hostel Resident',
      internalKey: 'hostel_resident',
      fieldType: 'BOOLEAN',
      isRequired: false,
      isActive: true,
    },
  ],
  defaultDepartmentId: 'dept-1',
  defaultProgrammeId: 'prog-1',
  defaultBatchId: 'batch-1',
  defaultSectionId: 'sec-a',
  defaultSemester: 3,
};

test('register number validation and proposed email convention', () => {
  assert.equal(isValidRegisterNumber('RA2411003050218'), true);
  assert.equal(isValidRegisterNumber('ra2411003050218'), true);
  assert.equal(isValidRegisterNumber('INVALID!'), false);
  assert.equal(isValidRegisterNumber('12345'), false);
  assert.equal(
    proposeInstitutionalEmail('RA2411003050218'),
    'RA2411003050218ist@gmail.com'
  );
});

test('smart column auto-mapping matches standard aliases and dynamic custom fields', () => {
  const { mapping, unmatchedHeaders } = autoMapColumns(
    ['Reg No', 'Full Name', 'Mobile', 'Class Section', 'Bus Route', 'Unknown Column'],
    sampleCatalog.customFields
  );

  assert.equal(mapping['Reg No'], 'registerNumber');
  assert.equal(mapping['Full Name'], 'fullName');
  assert.equal(mapping['Mobile'], 'phoneNumber');
  assert.equal(mapping['Class Section'], 'sectionName');
  assert.equal(mapping['Bus Route'], 'custom:bus_route');
  assert.deepEqual(unmatchedHeaders, ['Unknown Column']);
});

test('import validation detects new, existing/skipped, in-file duplicates, invalid formats, and mentor class isolation', () => {
  const { mapping } = autoMapColumns(
    ['Reg No', 'Student Name', 'Phone', 'Section', 'Semester', 'Hostel Resident'],
    sampleCatalog.customFields
  );

  const rawRows = [
    // Valid new student
    {
      'Reg No': 'RA2411003050901',
      'Student Name': 'Ananya Krishnan',
      Phone: '9876543210',
      Section: 'A',
      Semester: '3',
      'Hostel Resident': 'Yes',
    },
    // Existing student (should SKIP under SKIP policy)
    {
      'Reg No': 'RA2411003050201',
      'Student Name': 'Existing Student',
      Phone: '9876543211',
      Section: 'A',
      Semester: '3',
      'Hostel Resident': 'No',
    },
    // In-file duplicate of row 2
    {
      'Reg No': 'RA2411003050901',
      'Student Name': 'Duplicate Row',
      Phone: '9876543212',
      Section: 'A',
      Semester: '3',
      'Hostel Resident': 'No',
    },
    // Unauthorized section for mentor assigned only to Section A
    {
      'Reg No': 'RA2411003050902',
      'Student Name': 'Wrong Section Student',
      Phone: '9876543213',
      Section: 'B',
      Semester: '3',
      'Hostel Resident': 'Yes',
    },
    // Invalid semester and bad custom boolean
    {
      'Reg No': 'BAD',
      'Student Name': 'Broken Row',
      Phone: '123',
      Section: 'Z',
      Semester: '99',
      'Hostel Resident': 'Maybe',
    },
  ];

  const preview = validateImportRows(rawRows, mapping, 'SKIP', {
    ...sampleCatalog,
    allowedBatchSectionPairs: [{ batchId: 'batch-1', sectionId: 'sec-a' }],
  });

  assert.equal(preview.totalRows, 5);
  assert.equal(preview.newCount, 1);
  assert.equal(preview.existingCount, 1);
  assert.equal(preview.skippedCount, 1);
  assert.equal(preview.updatedCount, 0);
  assert.equal(preview.invalidCount, 3);
  assert.equal(preview.rows[0].action, 'CREATE');
  assert.equal(preview.rows[0].institutionalEmail, 'ra2411003050901ist@gmail.com');
  assert.equal(preview.rows[1].action, 'SKIP');
  assert.equal(preview.rows[2].errors[0].errorCode, 'DUPLICATE_IN_FILE');
  assert.equal(preview.rows[3].errors[0].errorCode, 'UNAUTHORIZED_CLASS_SCOPE');

  // Verify UPDATE conflict policy marks existing record as UPDATE
  const updatePreview = validateImportRows([rawRows[1]], mapping, 'UPDATE', sampleCatalog);
  assert.equal(updatePreview.updatedCount, 1);
  assert.equal(updatePreview.rows[0].action, 'UPDATE');
});
