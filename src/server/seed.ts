import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  academicCalculationSnapshots,
  academicDiscrepancyRequests,
  academicPolicies,
  academicRecordAuditLogs,
  attendanceAuditLogs,
  attendanceEnrollmentSnapshots,
  attendancePolicies,
  attendanceRecords,
  auditLogs,
  batches,
  changeRequests,
  classSessions,
  departments,
  faculty,
  facultyAssignments,
  gradeScales,
  internalAssessments,
  internalMarks,
  mentorAssignments,
  notifications,
  odApplicationSubjects,
  odApplications,
  odApprovalHistory,
  odApprovalSteps,
  odAttendanceLinks,
  odCategories,
  odPolicies,
  placementEligibilityCriteria,
  programmes,
  roles,
  scorecardPolicies,
  sections,
  semesterResults,
  semesters,
  studentCertifications,
  studentCustomFields,
  studentCustomFieldValues,
  studentInternships,
  studentServiceCategories,
  studentServiceRequests,
  students,
  systemSettings,
  userRoles,
  users,
  verificationTokens,
} from '../db/schema.ts';
import { generateOpaqueToken, hashPassword, sha256Hex } from './crypto.ts';

let seedPromise: Promise<void> | null = null;
let seeded = false;

export function ensureSeedData(): Promise<void> {
  if (seeded) return Promise.resolve();
  if (!seedPromise) {
    seedPromise = runSeed()
      .then(() => {
        seeded = true;
      })
      .catch((err) => {
        seedPromise = null;
        console.error('Database seed failed:', err);
        throw err;
      });
  }
  return seedPromise;
}

async function runSeed(): Promise<void> {
  const existingRoles = await db.select().from(roles);
  if (existingRoles.length >= 5) {
    await ensurePhase2AttendanceSeed();
    await ensurePhase3AcademicsSeed();
    await ensurePhase4OdServicesSeed();
    await ensurePhase5SeedData();
    return;
  }

  const roleDefs = [
    { roleName: 'ADMIN', description: 'Platform-level administrator with full governance access.' },
    { roleName: 'HOD', description: 'Head of Department overseeing CSE analytics, quality, and approvals.' },
    { roleName: 'MENTOR', description: 'Class mentor responsible for assigned section student data and imports.' },
    { roleName: 'FACULTY', description: 'Department faculty viewing assigned academic groups and authorized students.' },
    { roleName: 'STUDENT', description: 'Enrolled student accessing personal identity and academic portal.' },
  ];

  const roleMap = new Map<string, string>();
  for (const rd of roleDefs) {
    const [inserted] = await db
      .insert(roles)
      .values(rd)
      .onConflictDoUpdate({
        target: roles.roleName,
        set: { description: rd.description },
      })
      .returning();
    roleMap.set(inserted.roleName, inserted.id);
  }

  // Ensure initial CSE Department
  const [cseDept] = await db
    .insert(departments)
    .values({
      departmentCode: 'CSE',
      departmentName: 'Computer Science and Engineering',
      institutionName: 'SRM Institute of Science and Technology',
      status: 'ACTIVE',
    })
    .onConflictDoUpdate({
      target: departments.departmentCode,
      set: { departmentName: 'Computer Science and Engineering' },
    })
    .returning();

  const [btechCse] = await db
    .insert(programmes)
    .values({
      programmeCode: 'BTECH-CSE',
      programmeName: 'B.Tech Computer Science and Engineering',
      departmentId: cseDept.id,
      durationSemesters: 8,
      status: 'ACTIVE',
    })
    .onConflictDoUpdate({
      target: programmes.programmeCode,
      set: { programmeName: 'B.Tech Computer Science and Engineering' },
    })
    .returning();

  const [btechCseAi] = await db
    .insert(programmes)
    .values({
      programmeCode: 'BTECH-CSE-AIML',
      programmeName: 'B.Tech CSE (Artificial Intelligence & Machine Learning)',
      departmentId: cseDept.id,
      durationSemesters: 8,
      status: 'ACTIVE',
    })
    .onConflictDoUpdate({
      target: programmes.programmeCode,
      set: { programmeName: 'B.Tech CSE (Artificial Intelligence & Machine Learning)' },
    })
    .returning();

  const [batch2024] = await db
    .insert(batches)
    .values({
      batchName: '2024-2028',
      admissionYear: 2024,
      graduationYear: 2028,
      programmeId: btechCse.id,
      status: 'ACTIVE',
    })
    .onConflictDoUpdate({
      target: batches.batchName,
      set: { status: 'ACTIVE' },
    })
    .returning();

  const [batch2023] = await db
    .insert(batches)
    .values({
      batchName: '2023-2027',
      admissionYear: 2023,
      graduationYear: 2027,
      programmeId: btechCse.id,
      status: 'ACTIVE',
    })
    .onConflictDoUpdate({
      target: batches.batchName,
      set: { status: 'ACTIVE' },
    })
    .returning();

  const [sem3] = await db
    .insert(semesters)
    .values({
      semesterNumber: 3,
      academicYear: '2025-2026',
      batchId: batch2024.id,
      startDate: '2025-07-15',
      endDate: '2025-12-05',
      status: 'ACTIVE',
    })
    .onConflictDoUpdate({
      target: [semesters.batchId, semesters.semesterNumber],
      set: { status: 'ACTIVE' },
    })
    .returning();

  const [sem5] = await db
    .insert(semesters)
    .values({
      semesterNumber: 5,
      academicYear: '2025-2026',
      batchId: batch2023.id,
      startDate: '2025-07-15',
      endDate: '2025-12-05',
      status: 'ACTIVE',
    })
    .onConflictDoUpdate({
      target: [semesters.batchId, semesters.semesterNumber],
      set: { status: 'ACTIVE' },
    })
    .returning();

  const upsertSection = async (name: string, batchId: string, semesterId: string) => {
    const [sec] = await db
      .insert(sections)
      .values({
        sectionName: name,
        batchId,
        semesterId,
        departmentId: cseDept.id,
        status: 'ACTIVE',
      })
      .onConflictDoUpdate({
        target: [sections.batchId, sections.semesterId, sections.sectionName],
        set: { status: 'ACTIVE' },
      })
      .returning();
    return sec;
  };

  const sec24A = await upsertSection('A', batch2024.id, sem3.id);
  const sec24B = await upsertSection('B', batch2024.id, sem3.id);
  const sec24C = await upsertSection('C', batch2024.id, sem3.id);
  const sec23A = await upsertSection('A', batch2023.id, sem5.id);
  const sec23B = await upsertSection('B', batch2023.id, sem5.id);

  // Skip seeding demo accounts in strict production unless explicitly enabled
  if (process.env.NODE_ENV === 'production' && process.env.ENABLE_DEMO_SEED !== 'true') {
    return;
  }

  const demoPassword = process.env.DEMO_ACCOUNT_PASSWORD || 'StudSRM@2026';
  const defaultHash = hashPassword(demoPassword);

  const upsertUser = async (
    email: string,
    roleNames: string[],
    opts?: { status?: string; verified?: boolean; setPassword?: boolean }
  ) => {
    const normalized = email.toLowerCase();
    const status = opts?.status ?? 'ACTIVE';
    const verified = opts?.verified ?? true;
    const setPass = opts?.setPassword ?? true;

    const [u] = await db
      .insert(users)
      .values({
        email: normalized,
        passwordHash: setPass ? defaultHash : null,
        emailVerified: verified,
        accountStatus: status,
      })
      .onConflictDoUpdate({
        target: users.email,
        set: { updatedAt: new Date() },
      })
      .returning();

    for (const rn of roleNames) {
      const rId = roleMap.get(rn);
      if (rId) {
        await db
          .insert(userRoles)
          .values({ userId: u.id, roleId: rId })
          .onConflictDoNothing();
      }
    }
    return u;
  };

  // Core institutional role accounts
  const adminUser = await upsertUser('admin.cse@studsrm.edu', ['ADMIN']);
  await upsertUser('raghunath.n2005@gmail.com', ['ADMIN']); // Links owner's Google Sign-In directly as Admin
  const hodUser = await upsertUser('hod.cse@studsrm.edu', ['HOD', 'FACULTY']);
  const mentorUser = await upsertUser('mentor.cse@studsrm.edu', ['MENTOR', 'FACULTY']);
  const mentor2User = await upsertUser('mentor.b.cse@studsrm.edu', ['MENTOR', 'FACULTY']);
  const facultyUser = await upsertUser('faculty.cse@studsrm.edu', ['FACULTY']);

  const upsertFaculty = async (data: {
    userId: string;
    employeeId: string;
    fullName: string;
    institutionalEmail: string;
    phoneNumber: string;
    designation: string;
  }) => {
    const [f] = await db
      .insert(faculty)
      .values({
        ...data,
        departmentId: cseDept.id,
        employmentStatus: 'ACTIVE',
      })
      .onConflictDoUpdate({
        target: faculty.employeeId,
        set: { fullName: data.fullName, designation: data.designation },
      })
      .returning();
    return f;
  };

  const hodFaculty = await upsertFaculty({
    userId: hodUser.id,
    employeeId: 'CSE-FAC-001',
    fullName: 'Dr. Kavitha Ramanathan',
    institutionalEmail: 'hod.cse@studsrm.edu',
    phoneNumber: '+91 98401 11001',
    designation: 'Professor & Head of Department',
  });

  const mentorFaculty = await upsertFaculty({
    userId: mentorUser.id,
    employeeId: 'CSE-FAC-014',
    fullName: 'Dr. Aravind Subramanian',
    institutionalEmail: 'mentor.cse@studsrm.edu',
    phoneNumber: '+91 98401 11014',
    designation: 'Associate Professor',
  });

  const mentor2Faculty = await upsertFaculty({
    userId: mentor2User.id,
    employeeId: 'CSE-FAC-019',
    fullName: 'Dr. Priya Natarajan',
    institutionalEmail: 'mentor.b.cse@studsrm.edu',
    phoneNumber: '+91 98401 11019',
    designation: 'Associate Professor',
  });

  const regularFaculty = await upsertFaculty({
    userId: facultyUser.id,
    employeeId: 'CSE-FAC-027',
    fullName: 'Prof. Meenakshi Sundaram',
    institutionalEmail: 'faculty.cse@studsrm.edu',
    phoneNumber: '+91 98401 11027',
    designation: 'Assistant Professor',
  });

  // Mentor Assignments (idempotent check)
  const existingMA = await db.select().from(mentorAssignments);
  if (existingMA.length === 0) {
    await db.insert(mentorAssignments).values([
      {
        mentorId: mentorFaculty.id,
        batchId: batch2024.id,
        sectionId: sec24A.id,
        academicYear: '2025-2026',
        semesterId: sem3.id,
        assignedBy: adminUser.id,
        status: 'ACTIVE',
      },
      {
        mentorId: mentorFaculty.id,
        batchId: batch2023.id,
        sectionId: sec23A.id,
        academicYear: '2025-2026',
        semesterId: sem5.id,
        assignedBy: adminUser.id,
        status: 'ACTIVE',
      },
      {
        mentorId: mentor2Faculty.id,
        batchId: batch2024.id,
        sectionId: sec24B.id,
        academicYear: '2025-2026',
        semesterId: sem3.id,
        assignedBy: adminUser.id,
        status: 'ACTIVE',
      },
    ]);
  }

  // Faculty Assignments
  const existingFA = await db.select().from(facultyAssignments);
  if (existingFA.length === 0) {
    await db.insert(facultyAssignments).values([
      {
        facultyId: regularFaculty.id,
        departmentId: cseDept.id,
        batchId: batch2024.id,
        sectionId: sec24A.id,
        semesterId: sem3.id,
        subjectCode: '21CSC201J',
        subjectName: 'Data Structures and Algorithms',
        academicYear: '2025-2026',
        assignedBy: adminUser.id,
        status: 'ACTIVE',
      },
      {
        facultyId: regularFaculty.id,
        departmentId: cseDept.id,
        batchId: batch2024.id,
        sectionId: sec24B.id,
        semesterId: sem3.id,
        subjectCode: '21CSC201J',
        subjectName: 'Data Structures and Algorithms',
        academicYear: '2025-2026',
        assignedBy: adminUser.id,
        status: 'ACTIVE',
      },
      {
        facultyId: hodFaculty.id,
        departmentId: cseDept.id,
        batchId: batch2023.id,
        sectionId: sec23A.id,
        semesterId: sem5.id,
        subjectCode: '21CSC302J',
        subjectName: 'Distributed Systems Architecture',
        academicYear: '2025-2026',
        assignedBy: adminUser.id,
        status: 'ACTIVE',
      },
    ]);
  }

  // Custom Fields
  const customFieldDefs = [
    {
      fieldName: 'Bus Route',
      internalKey: 'bus_route',
      fieldType: 'TEXT',
      description: 'University shuttle route number for day scholars.',
      isRequired: false,
      visibility: 'ALL_AUTHORIZED',
      applicableDepartmentId: cseDept.id,
      createdBy: adminUser.id,
    },
    {
      fieldName: 'Hostel Resident',
      internalKey: 'hostel_resident',
      fieldType: 'BOOLEAN',
      description: 'Indicates whether the student resides in campus hostel.',
      isRequired: false,
      defaultValue: 'No',
      visibility: 'ALL_AUTHORIZED',
      applicableDepartmentId: cseDept.id,
      createdBy: adminUser.id,
    },
    {
      fieldName: 'Scholarship Category',
      internalKey: 'scholarship_category',
      fieldType: 'DROPDOWN',
      description: 'Active institutional or government scholarship classification.',
      isRequired: false,
      dropdownOptionsJson: ['None', 'Merit', 'Founder Scholarship', 'Sports', 'Need-Based'],
      visibility: 'MENTOR_AND_ABOVE',
      applicableDepartmentId: cseDept.id,
      createdBy: adminUser.id,
    },
    {
      fieldName: 'Placement Eligible',
      internalKey: 'placement_eligible',
      fieldType: 'BOOLEAN',
      description: 'Campus placement registration eligibility flag.',
      isRequired: false,
      defaultValue: 'Yes',
      visibility: 'ALL_AUTHORIZED',
      applicableDepartmentId: cseDept.id,
      createdBy: adminUser.id,
    },
    {
      fieldName: 'Emergency Contact',
      internalKey: 'emergency_contact',
      fieldType: 'PHONE',
      description: 'Primary parent or guardian emergency contact phone.',
      isRequired: false,
      visibility: 'ALL_AUTHORIZED',
      applicableDepartmentId: cseDept.id,
      createdBy: adminUser.id,
    },
  ];

  const cfMap = new Map<string, string>();
  for (const cf of customFieldDefs) {
    const [inserted] = await db
      .insert(studentCustomFields)
      .values(cf)
      .onConflictDoUpdate({
        target: studentCustomFields.internalKey,
        set: { fieldName: cf.fieldName },
      })
      .returning();
    cfMap.set(inserted.internalKey, inserted.id);
  }

  // Seed Students across batches and sections
  const studentSeeds = [
    {
      registerNumber: 'RA2411003050218',
      universityStudentId: 'SRM-24-0218',
      fullName: 'Raghunath Narayanan',
      personalEmail: 'raghunath.personal@gmail.com',
      phoneNumber: '+91 98402 50218',
      alternatePhone: '+91 98402 50200',
      dateOfBirth: '2006-04-14',
      gender: 'Male',
      programmeId: btechCse.id,
      batchId: batch2024.id,
      sectionId: sec24A.id,
      currentSemester: 3,
      admissionYear: 2024,
      accountStatus: 'ACTIVE',
      verified: true,
      custom: { bus_route: 'Route 14 — Velachery', hostel_resident: 'No', scholarship_category: 'Merit', placement_eligible: 'Yes', emergency_contact: '+91 98402 50200' },
    },
    {
      registerNumber: 'RA2411003050219',
      universityStudentId: 'SRM-24-0219',
      fullName: 'Ananya Krishnan',
      personalEmail: 'ananya.k24@gmail.com',
      phoneNumber: '+91 98402 50219',
      dateOfBirth: '2006-08-22',
      gender: 'Female',
      programmeId: btechCse.id,
      batchId: batch2024.id,
      sectionId: sec24A.id,
      currentSemester: 3,
      admissionYear: 2024,
      accountStatus: 'ACTIVE',
      verified: true,
      custom: { bus_route: 'N/A', hostel_resident: 'Yes', scholarship_category: 'Founder Scholarship', placement_eligible: 'Yes' },
    },
    {
      registerNumber: 'RA2411003050220',
      universityStudentId: 'SRM-24-0220',
      fullName: 'Siddharth Venkatesh',
      personalEmail: 'sid.venkat@gmail.com',
      phoneNumber: '+91 98402 50220',
      dateOfBirth: '2006-01-19',
      gender: 'Male',
      programmeId: btechCse.id,
      batchId: batch2024.id,
      sectionId: sec24A.id,
      currentSemester: 3,
      admissionYear: 2024,
      accountStatus: 'PENDING_VERIFICATION',
      verified: false,
      custom: { bus_route: 'Route 08 — Tambaram', hostel_resident: 'No', scholarship_category: 'None', placement_eligible: 'Yes' },
    },
    {
      registerNumber: 'RA2411003050221',
      universityStudentId: 'SRM-24-0221',
      fullName: 'Divya Bharathi S',
      personalEmail: 'divya.bharathi@gmail.com',
      phoneNumber: '+91 98402 50221',
      dateOfBirth: '2006-11-03',
      gender: 'Female',
      programmeId: btechCse.id,
      batchId: batch2024.id,
      sectionId: sec24A.id,
      currentSemester: 3,
      admissionYear: 2024,
      accountStatus: 'ACTIVE',
      verified: true,
      custom: { hostel_resident: 'Yes', scholarship_category: 'Merit', placement_eligible: 'Yes' },
    },
    {
      registerNumber: 'RA2411003050222',
      universityStudentId: 'SRM-24-0222',
      fullName: 'Karthik Rajendran',
      personalEmail: '',
      phoneNumber: '',
      dateOfBirth: '2006-06-30',
      gender: 'Male',
      programmeId: btechCse.id,
      batchId: batch2024.id,
      sectionId: sec24A.id,
      currentSemester: 3,
      admissionYear: 2024,
      accountStatus: 'PENDING_VERIFICATION',
      verified: false,
      custom: { hostel_resident: 'Yes', scholarship_category: 'None' },
    },
    {
      registerNumber: 'RA2411003050241',
      universityStudentId: 'SRM-24-0241',
      fullName: 'Meera Balasubramanian',
      personalEmail: 'meera.bala@gmail.com',
      phoneNumber: '+91 98402 50241',
      dateOfBirth: '2006-03-11',
      gender: 'Female',
      programmeId: btechCse.id,
      batchId: batch2024.id,
      sectionId: sec24B.id,
      currentSemester: 3,
      admissionYear: 2024,
      accountStatus: 'ACTIVE',
      verified: true,
      custom: { bus_route: 'Route 21 — Adyar', hostel_resident: 'No', scholarship_category: 'Merit' },
    },
    {
      registerNumber: 'RA2411003050242',
      universityStudentId: 'SRM-24-0242',
      fullName: 'Pranav Deshmukh',
      personalEmail: 'pranav.d@gmail.com',
      phoneNumber: '+91 98402 50242',
      dateOfBirth: '2006-09-07',
      gender: 'Male',
      programmeId: btechCse.id,
      batchId: batch2024.id,
      sectionId: sec24B.id,
      currentSemester: 3,
      admissionYear: 2024,
      accountStatus: 'ACTIVE',
      verified: true,
      custom: { hostel_resident: 'Yes', scholarship_category: 'Sports' },
    },
    {
      registerNumber: 'RA2411003050265',
      universityStudentId: 'SRM-24-0265',
      fullName: 'Ishita Banerjee',
      personalEmail: 'ishita.b@gmail.com',
      phoneNumber: '+91 98402 50265',
      dateOfBirth: '2006-05-25',
      gender: 'Female',
      programmeId: btechCseAi.id,
      batchId: batch2024.id,
      sectionId: sec24C.id,
      currentSemester: 3,
      admissionYear: 2024,
      accountStatus: 'PENDING_VERIFICATION',
      verified: false,
      custom: { hostel_resident: 'Yes', scholarship_category: 'None' },
    },
    {
      registerNumber: 'RA2311003050104',
      universityStudentId: 'SRM-23-0104',
      fullName: 'Vikramaditya Menon',
      personalEmail: 'vikram.menon@gmail.com',
      phoneNumber: '+91 98403 50104',
      dateOfBirth: '2005-02-18',
      gender: 'Male',
      programmeId: btechCse.id,
      batchId: batch2023.id,
      sectionId: sec23A.id,
      currentSemester: 5,
      admissionYear: 2023,
      accountStatus: 'ACTIVE',
      verified: true,
      custom: { hostel_resident: 'No', bus_route: 'Route 03 — Guindy', placement_eligible: 'Yes' },
    },
    {
      registerNumber: 'RA2311003050105',
      universityStudentId: 'SRM-23-0105',
      fullName: 'Niharika Sharma',
      personalEmail: 'niharika.s@gmail.com',
      phoneNumber: '+91 98403 50105',
      dateOfBirth: '2005-07-09',
      gender: 'Female',
      programmeId: btechCse.id,
      batchId: batch2023.id,
      sectionId: sec23A.id,
      currentSemester: 5,
      admissionYear: 2023,
      accountStatus: 'ACTIVE',
      verified: true,
      custom: { hostel_resident: 'Yes', scholarship_category: 'Merit', placement_eligible: 'Yes' },
    },
    {
      registerNumber: 'RA2311003050132',
      universityStudentId: 'SRM-23-0132',
      fullName: 'Aditya Kulkarni',
      personalEmail: 'aditya.k@gmail.com',
      phoneNumber: '+91 98403 50132',
      dateOfBirth: '2005-12-01',
      gender: 'Male',
      programmeId: btechCse.id,
      batchId: batch2023.id,
      sectionId: sec23B.id,
      currentSemester: 5,
      admissionYear: 2023,
      accountStatus: 'ACTIVE',
      verified: true,
      custom: { hostel_resident: 'Yes', placement_eligible: 'Yes' },
    },
  ];

  let firstStudentId: string | null = null;
  let firstStudentUserId: string | null = null;

  for (const s of studentSeeds) {
    const instEmail = `${s.registerNumber.toLowerCase()}ist@gmail.com`;
    const u = await upsertUser(instEmail, ['STUDENT'], {
      status: s.accountStatus,
      verified: s.verified,
      setPassword: s.verified,
    });

    const [insertedStudent] = await db
      .insert(students)
      .values({
        userId: u.id,
        registerNumber: s.registerNumber,
        universityStudentId: s.universityStudentId,
        fullName: s.fullName,
        institutionalEmail: instEmail,
        personalEmail: s.personalEmail || null,
        phoneNumber: s.phoneNumber || null,
        alternatePhone: s.alternatePhone || null,
        dateOfBirth: s.dateOfBirth,
        gender: s.gender,
        departmentId: cseDept.id,
        programmeId: s.programmeId,
        batchId: s.batchId,
        sectionId: s.sectionId,
        currentSemester: s.currentSemester,
        admissionYear: s.admissionYear,
        enrollmentStatus: 'ACTIVE',
      })
      .onConflictDoUpdate({
        target: students.registerNumber,
        set: { fullName: s.fullName },
      })
      .returning();

    if (!firstStudentId) {
      firstStudentId = insertedStudent.id;
      firstStudentUserId = u.id;
    }

    // Create dev verification token for pending accounts
    if (!s.verified) {
      const existingTok = await db
        .select()
        .from(verificationTokens)
        .where(eq(verificationTokens.userId, u.id));
      if (existingTok.length === 0) {
        const plain = generateOpaqueToken(16);
        await db.insert(verificationTokens).values({
          userId: u.id,
          tokenType: 'EMAIL_VERIFICATION',
          tokenHash: sha256Hex(plain),
          devPlainToken: plain,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        });
      }
    }

    // Seed custom field values
    for (const [k, v] of Object.entries(s.custom)) {
      const fId = cfMap.get(k);
      if (fId && v) {
        await db
          .insert(studentCustomFieldValues)
          .values({
            studentId: insertedStudent.id,
            fieldId: fId,
            valueText: v,
            updatedBy: mentorUser.id,
          })
          .onConflictDoNothing();
      }
    }
  }

  // System settings
  const defaultSettings = [
    {
      settingKey: 'institution_name',
      settingValue: 'SRM Institute of Science and Technology',
      category: 'GENERAL',
      description: 'Primary institution display name across StudSRM.',
    },
    {
      settingKey: 'student_email_pattern',
      settingValue: '{REGISTER_NUMBER}ist@gmail.com',
      category: 'IDENTITY',
      description: 'Proposed institutional email pattern used during student provisioning.',
    },
    {
      settingKey: 'default_import_conflict_policy',
      settingValue: 'SKIP',
      category: 'IMPORTS',
      description: 'Safe default behavior when an imported register number already exists.',
    },
    {
      settingKey: 'max_upload_file_size_mb',
      settingValue: '5',
      category: 'IMPORTS',
      description: 'Maximum spreadsheet file size accepted by the Excel/CSV import engine.',
    },
    {
      settingKey: 'require_email_verification',
      settingValue: 'true',
      category: 'SECURITY',
      description: 'Enforce email verification before newly provisioned student accounts become ACTIVE.',
    },
  ];

  for (const st of defaultSettings) {
    await db
      .insert(systemSettings)
      .values({ ...st, updatedBy: adminUser.id })
      .onConflictDoNothing();
  }

  // Initial notifications
  const existingNotifs = await db.select().from(notifications);
  if (existingNotifs.length === 0 && firstStudentUserId) {
    await db.insert(notifications).values([
      {
        userId: firstStudentUserId,
        title: 'Academic Identity Verified',
        message: 'Your CSE Semester 3 profile (RA2411003050218) is active for Academic Year 2025-2026.',
        category: 'IDENTITY',
      },
      {
        userId: firstStudentUserId,
        title: 'Phase 2 Modules Scheduled',
        message: 'QR Attendance, Internal Marks, and OD Applications will connect automatically in upcoming phases.',
        category: 'ANNOUNCEMENT',
      },
      {
        userId: mentorUser.id,
        title: '2 Student Accounts Pending Verification',
        message: 'Section A (2024-2028) has 2 provisioned student accounts awaiting email verification.',
        category: 'DATA_QUALITY',
      },
      {
        userId: hodUser.id,
        title: 'Department Change Request Pending Review',
        message: 'Mentor Dr. Aravind Subramanian submitted a section transfer request for review.',
        category: 'APPROVAL',
      },
    ]);
  }

  // Initial Change Request for HOD approval workflow
  const existingCR = await db.select().from(changeRequests);
  if (existingCR.length === 0 && firstStudentId) {
    await db.insert(changeRequests).values({
      requestedBy: mentorUser.id,
      requestType: 'PROTECTED_IDENTITY_UPDATE',
      entityType: 'STUDENT',
      entityId: firstStudentId,
      payloadJson: {
        field: 'universityStudentId',
        currentValue: 'SRM-24-0218',
        proposedValue: 'SRM-24-CSE-0218',
      },
      reason: 'Aligning legacy ERP reference ID with updated CSE department numbering scheme.',
      status: 'PENDING',
    });
  }

  // Initial Audit Log entry
  const existingAudit = await db.select().from(auditLogs);
  if (existingAudit.length === 0) {
    await db.insert(auditLogs).values([
      {
        actorUserId: adminUser.id,
        actorEmail: adminUser.email,
        actorRole: 'ADMIN',
        action: 'ACADEMIC_STRUCTURE_INITIALIZED',
        entityType: 'DEPARTMENT',
        entityId: cseDept.id,
        newValuesJson: { departmentCode: 'CSE', batches: ['2024-2028', '2023-2027'] },
        reason: 'Initial StudSRM Phase 1 department bootstrap.',
      },
      {
        actorUserId: adminUser.id,
        actorEmail: adminUser.email,
        actorRole: 'ADMIN',
        action: 'MENTOR_ASSIGNED',
        entityType: 'MENTOR_ASSIGNMENT',
        entityId: mentorFaculty.id,
        newValuesJson: { mentor: 'Dr. Aravind Subramanian', sections: ['2024-2028 A', '2023-2027 A'] },
        reason: 'Academic Year 2025-2026 class mentorship allocation.',
      },
    ]);
  }

  await ensurePhase2AttendanceSeed();
  await ensurePhase3AcademicsSeed();
  await ensurePhase4OdServicesSeed();
  await ensurePhase5SeedData();
}

async function ensurePhase2AttendanceSeed(): Promise<void> {
  const [cseDept] = await db
    .select()
    .from(departments)
    .where(eq(departments.departmentCode, 'CSE'));
  if (!cseDept) return;

  const [existingPolicy] = await db
    .select()
    .from(attendancePolicies)
    .where(eq(attendancePolicies.departmentId, cseDept.id));

  if (!existingPolicy) {
    const [adminUser] = await db
      .select()
      .from(users)
      .where(eq(users.email, 'admin.cse@studsrm.edu'));

    await db.insert(attendancePolicies).values({
      departmentId: cseDept.id,
      minimumAttendancePercentage: 75,
      warningThresholdPercentage: 80,
      qrRotationSeconds: Number(process.env.QR_ROTATION_INTERVAL_SECONDS || 20),
      qrTokenValiditySeconds: Number(process.env.QR_TOKEN_VALIDITY_SECONDS || 25),
      defaultAttendanceWindowMinutes: Number(process.env.ATTENDANCE_DEFAULT_WINDOW_MINUTES || 5),
      lateAttendanceEnabled: true,
      lateThresholdMinutes: 10,
      mentorCorrectionEnabled: true,
      studentCorrectionRequestEnabled: true,
      geofencingEnabled: false,
      geofenceRadiusMeters: 150,
      odAttendancePolicy: 'COUNT_AS_PRESENT',
      excusedAttendancePolicy: 'EXCLUDE_FROM_DENOMINATOR',
      updatedBy: adminUser?.id ?? null,
    });
  }

  // Skip demo sessions in strict production unless enabled
  if (process.env.NODE_ENV === 'production' && process.env.ENABLE_DEMO_SEED !== 'true') {
    return;
  }

  const existingSessions = await db.select({ id: classSessions.id }).from(classSessions).limit(1);
  if (existingSessions.length > 0) return;

  // Ensure mentor faculty also teaches Computer Networks for Section A so multi-subject charts are populated
  const [batch2024] = await db.select().from(batches).where(eq(batches.batchName, '2024-2028'));
  if (!batch2024) return;
  const secRows = await db.select().from(sections).where(eq(sections.batchId, batch2024.id));
  const sec24A = secRows.find((s) => s.sectionName === 'A');
  if (!sec24A) return;

  const [mentorFac] = await db
    .select()
    .from(faculty)
    .where(eq(faculty.institutionalEmail, 'mentor.cse@studsrm.edu'));
  const [regFac] = await db
    .select()
    .from(faculty)
    .where(eq(faculty.institutionalEmail, 'faculty.cse@studsrm.edu'));
  const [adminUser] = await db
    .select()
    .from(users)
    .where(eq(users.email, 'admin.cse@studsrm.edu'));

  if (!mentorFac || !regFac) return;

  const existingFAs = await db.select().from(facultyAssignments);
  let cnAssign = existingFAs.find(
    (f) => f.subjectCode === '21CSC202J' && f.sectionId === sec24A.id
  );
  if (!cnAssign) {
    [cnAssign] = await db
      .insert(facultyAssignments)
      .values({
        facultyId: mentorFac.id,
        departmentId: cseDept.id,
        batchId: batch2024.id,
        sectionId: sec24A.id,
        semesterId: sec24A.semesterId,
        subjectCode: '21CSC202J',
        subjectName: 'Computer Networks',
        academicYear: '2025-2026',
        assignedBy: adminUser?.id ?? null,
        status: 'ACTIVE',
      })
      .returning();
  }

  let dbAssign = existingFAs.find(
    (f) => f.subjectCode === '21CSC203T' && f.sectionId === sec24A.id
  );
  if (!dbAssign) {
    [dbAssign] = await db
      .insert(facultyAssignments)
      .values({
        facultyId: regFac.id,
        departmentId: cseDept.id,
        batchId: batch2024.id,
        sectionId: sec24A.id,
        semesterId: sec24A.semesterId,
        subjectCode: '21CSC203T',
        subjectName: 'Database Management Systems',
        academicYear: '2025-2026',
        assignedBy: adminUser?.id ?? null,
        status: 'ACTIVE',
      })
      .returning();
  }

  const dsaAssign = existingFAs.find(
    (f) => f.subjectCode === '21CSC201J' && f.sectionId === sec24A.id
  );

  const secAStudents = await db
    .select()
    .from(students)
    .where(eq(students.sectionId, sec24A.id));
  if (secAStudents.length === 0) return;

  // Seed 6 realistic closed historical sessions across 3 subjects for Section A (2024-2028)
  const seedSessionsSpec = [
    {
      assign: dsaAssign,
      facultyId: regFac.id,
      subjectCode: '21CSC201J',
      subjectName: 'Data Structures and Algorithms',
      sessionDate: '2026-10-14',
      startTime: '09:00',
      absentRegs: ['RA2411003050220', 'RA2411003050222'],
    },
    {
      assign: dsaAssign,
      facultyId: regFac.id,
      subjectCode: '21CSC201J',
      subjectName: 'Data Structures and Algorithms',
      sessionDate: '2026-10-21',
      startTime: '09:00',
      absentRegs: ['RA2411003050222'],
    },
    {
      assign: cnAssign,
      facultyId: mentorFac.id,
      subjectCode: '21CSC202J',
      subjectName: 'Computer Networks',
      sessionDate: '2026-10-28',
      startTime: '11:00',
      absentRegs: ['RA2411003050220', 'RA2411003050222'],
    },
    {
      assign: cnAssign,
      facultyId: mentorFac.id,
      subjectCode: '21CSC202J',
      subjectName: 'Computer Networks',
      sessionDate: '2026-11-05',
      startTime: '11:00',
      absentRegs: ['RA2411003050222'],
    },
    {
      assign: dbAssign,
      facultyId: regFac.id,
      subjectCode: '21CSC203T',
      subjectName: 'Database Management Systems',
      sessionDate: '2026-11-12',
      startTime: '14:00',
      absentRegs: ['RA2411003050218', 'RA2411003050220'],
    },
    {
      assign: dsaAssign,
      facultyId: regFac.id,
      subjectCode: '21CSC201J',
      subjectName: 'Data Structures and Algorithms',
      sessionDate: '2026-11-19',
      startTime: '09:00',
      absentRegs: ['RA2411003050220', 'RA2411003050222'],
    },
  ];

  for (const spec of seedSessionsSpec) {
    const startDt = new Date(`${spec.sessionDate}T${spec.startTime}:00Z`);
    const closeDt = new Date(startDt.getTime() + 50 * 60 * 1000);
    const [sess] = await db
      .insert(classSessions)
      .values({
        academicYear: '2025-2026',
        semesterId: sec24A.semesterId,
        departmentId: cseDept.id,
        programmeId: batch2024.programmeId,
        batchId: batch2024.id,
        sectionId: sec24A.id,
        facultyAssignmentId: spec.assign?.id ?? null,
        subjectCode: spec.subjectCode,
        subjectName: spec.subjectName,
        facultyId: spec.facultyId,
        sessionDate: spec.sessionDate,
        startTime: spec.startTime,
        expectedDurationMinutes: 50,
        attendanceWindowMinutes: 5,
        status: 'CLOSED',
        description: 'Regular classroom lecture session',
        startedAt: startDt,
        closedAt: closeDt,
      })
      .returning();

    await db.insert(attendanceEnrollmentSnapshots).values(
      secAStudents.map((st) => ({
        sessionId: sess.id,
        studentId: st.id,
        eligibilityStatus: 'ELIGIBLE',
      }))
    );

    const insertedRecords = await db
      .insert(attendanceRecords)
      .values(
        secAStudents.map((st) => {
          const isAbsent = spec.absentRegs.includes(st.registerNumber);
          return {
            sessionId: sess.id,
            studentId: st.id,
            status: isAbsent ? 'ABSENT' : 'PRESENT',
            attendanceSource: isAbsent ? 'MANUAL' : 'QR_SCAN',
            markedAt: new Date(startDt.getTime() + 120_000),
            markedBy: isAbsent ? regFac.userId : st.userId,
          };
        })
      )
      .returning();

    // Add one audited manual correction entry on the latest session
    if (spec.sessionDate === '2026-11-19' && insertedRecords.length > 0 && regFac.userId) {
      const targetRec = insertedRecords[0];
      await db.insert(attendanceAuditLogs).values({
        attendanceRecordId: targetRec.id,
        sessionId: sess.id,
        studentId: targetRec.studentId,
        action: 'STATUS_CORRECTION',
        previousStatus: 'ABSENT',
        newStatus: 'PRESENT',
        reason: 'Verified classroom presence after student phone camera permission issue.',
        performedBy: regFac.userId,
        performedByEmail: regFac.institutionalEmail,
        performedByRole: 'FACULTY',
      });
    }
  }
}

async function ensurePhase3AcademicsSeed(): Promise<void> {
  const [cseDept] = await db.select().from(departments).where(eq(departments.departmentCode, 'CSE'));
  if (!cseDept) return;

  const [adminUser] = await db.select().from(users).where(eq(users.email, 'admin.cse@studsrm.edu'));
  const [hodUser] = await db.select().from(users).where(eq(users.email, 'hod.cse@studsrm.edu'));
  const [regFac] = await db.select().from(faculty).where(eq(faculty.institutionalEmail, 'faculty.cse@studsrm.edu'));
  const [mentorFac] = await db.select().from(faculty).where(eq(faculty.institutionalEmail, 'mentor.cse@studsrm.edu'));

  // 1. Academic Calculation Policy
  const [existingPolicy] = await db
    .select()
    .from(academicPolicies)
    .where(eq(academicPolicies.departmentId, cseDept.id));
  if (!existingPolicy) {
    await db.insert(academicPolicies).values({
      departmentId: cseDept.id,
      regulationCode: 'SRM-BTECH-R2021',
      isConfigured: true,
      sgpaEnabled: true,
      cgpaEnabled: true,
      cgpaMethod: 'DIRECT_COURSE_WEIGHTED',
      failedSubjectPolicy: 'INCLUDE_IN_DENOMINATOR',
      repeatSubjectPolicy: 'LATEST_ATTEMPT',
      absentInternalPolicy: 'TREAT_AS_ZERO',
      roundingDecimals: 2,
      calculationVersion: 1,
      internalMarksApprovalRequired: true,
      internalMarksAllowPostPubCorrection: true,
      semesterResultsApprovalRequired: true,
      semesterResultsAllowPostPubCorrection: true,
      mentorInternalCorrectionEnabled: false,
      studentDiscrepancyEnabled: true,
      lowInternalThresholdPct: 50,
      lowCgpaThreshold: 6.5,
      sgpaDropAlertDelta: 0.75,
      failCountHighRisk: 2,
      updatedBy: adminUser?.id ?? null,
    });
  }

  // 2. Grade Scales (SRM B.Tech R2021 O..F)
  const [btechCse] = await db.select().from(programmes).where(eq(programmes.programmeCode, 'BTECH-CSE'));
  if (btechCse) {
    const existingScales = await db
      .select()
      .from(gradeScales)
      .where(eq(gradeScales.programmeId, btechCse.id));
    if (existingScales.length === 0) {
      await db.insert(gradeScales).values([
        { programmeId: btechCse.id, academicRegulation: 'SRM-BTECH-R2021', gradeCode: 'O', gradeName: 'Outstanding', minimumScore: 91, maximumScore: 100, gradePoint: 10, isPass: true },
        { programmeId: btechCse.id, academicRegulation: 'SRM-BTECH-R2021', gradeCode: 'A+', gradeName: 'Excellent', minimumScore: 81, maximumScore: 90, gradePoint: 9, isPass: true },
        { programmeId: btechCse.id, academicRegulation: 'SRM-BTECH-R2021', gradeCode: 'A', gradeName: 'Very Good', minimumScore: 71, maximumScore: 80, gradePoint: 8, isPass: true },
        { programmeId: btechCse.id, academicRegulation: 'SRM-BTECH-R2021', gradeCode: 'B+', gradeName: 'Good', minimumScore: 61, maximumScore: 70, gradePoint: 7, isPass: true },
        { programmeId: btechCse.id, academicRegulation: 'SRM-BTECH-R2021', gradeCode: 'B', gradeName: 'Above Average', minimumScore: 56, maximumScore: 60, gradePoint: 6, isPass: true },
        { programmeId: btechCse.id, academicRegulation: 'SRM-BTECH-R2021', gradeCode: 'C', gradeName: 'Average', minimumScore: 50, maximumScore: 55, gradePoint: 5, isPass: true },
        { programmeId: btechCse.id, academicRegulation: 'SRM-BTECH-R2021', gradeCode: 'F', gradeName: 'Fail', minimumScore: 0, maximumScore: 49, gradePoint: 0, isPass: false },
        { programmeId: btechCse.id, academicRegulation: 'SRM-BTECH-R2021', gradeCode: 'AB', gradeName: 'Absent', minimumScore: null, maximumScore: null, gradePoint: 0, isPass: false },
      ]);
    }
  }

  if (process.env.NODE_ENV === 'production' && process.env.ENABLE_DEMO_SEED !== 'true') {
    return;
  }

  const existingAssess = await db.select({ id: internalAssessments.id }).from(internalAssessments).limit(1);
  if (existingAssess.length > 0) return;

  const [batch2024] = await db.select().from(batches).where(eq(batches.batchName, '2024-2028'));
  if (!batch2024) return;
  const secRows = await db.select().from(sections).where(eq(sections.batchId, batch2024.id));
  const sec24A = secRows.find((s) => s.sectionName === 'A');
  if (!sec24A) return;

  // Ensure Semesters 1 and 2 exist for Batch 2024-2028 so multi-semester SGPA/CGPA trend renders authentically
  const existingSems = await db.select().from(semesters).where(eq(semesters.batchId, batch2024.id));
  let sem1 = existingSems.find((s) => s.semesterNumber === 1);
  if (!sem1) {
    [sem1] = await db
      .insert(semesters)
      .values({
        batchId: batch2024.id,
        semesterNumber: 1,
        academicYear: '2024-2025',
        startDate: '2024-07-15',
        endDate: '2024-12-10',
        status: 'COMPLETED',
      })
      .returning();
  }
  let sem2 = existingSems.find((s) => s.semesterNumber === 2);
  if (!sem2) {
    [sem2] = await db
      .insert(semesters)
      .values({
        batchId: batch2024.id,
        semesterNumber: 2,
        academicYear: '2024-2025',
        startDate: '2025-01-08',
        endDate: '2025-05-25',
        status: 'COMPLETED',
      })
      .returning();
  }

  const secAStudents = await db.select().from(students).where(eq(students.sectionId, sec24A.id));
  if (secAStudents.length === 0) return;

  // 3. Seed Internal Assessments (CLA-1, CLA-2, Task 1 for DSA, CN, DBMS; including 1 SUBMITTED awaiting HOD review)
  const assessSpecs = [
    { subjectCode: '21CSC201J', subjectName: 'Data Structures and Algorithms', assessmentCode: 'CLA-1', assessmentName: 'Continuous Learning Assessment 1', assessmentType: 'CLA', maxMarks: 50, weightage: 20, status: 'PUBLISHED', creator: regFac?.userId ?? adminUser?.id },
    { subjectCode: '21CSC201J', subjectName: 'Data Structures and Algorithms', assessmentCode: 'CLA-2', assessmentName: 'Continuous Learning Assessment 2', assessmentType: 'CLA', maxMarks: 50, weightage: 20, status: 'PUBLISHED', creator: regFac?.userId ?? adminUser?.id },
    { subjectCode: '21CSC201J', subjectName: 'Data Structures and Algorithms', assessmentCode: 'TASK-1', assessmentName: 'Algorithm Design Lab Task 1', assessmentType: 'TASK', maxMarks: 20, weightage: 10, status: 'SUBMITTED', creator: regFac?.userId ?? adminUser?.id },
    { subjectCode: '21CSC202J', subjectName: 'Computer Networks', assessmentCode: 'CLA-1', assessmentName: 'Continuous Learning Assessment 1', assessmentType: 'CLA', maxMarks: 50, weightage: 20, status: 'PUBLISHED', creator: mentorFac?.userId ?? adminUser?.id },
    { subjectCode: '21CSC203T', subjectName: 'Database Management Systems', assessmentCode: 'CLA-1', assessmentName: 'Continuous Learning Assessment 1', assessmentType: 'CLA', maxMarks: 50, weightage: 20, status: 'PUBLISHED', creator: regFac?.userId ?? adminUser?.id },
  ];

  const createdAssessments = [];
  for (const sp of assessSpecs) {
    const [a] = await db
      .insert(internalAssessments)
      .values({
        departmentId: cseDept.id,
        programmeId: batch2024.programmeId,
        batchId: batch2024.id,
        semesterId: sec24A.semesterId,
        sectionId: sec24A.id,
        academicYear: '2025-2026',
        subjectCode: sp.subjectCode,
        subjectName: sp.subjectName,
        assessmentCode: sp.assessmentCode,
        assessmentName: sp.assessmentName,
        assessmentType: sp.assessmentType,
        maxMarks: sp.maxMarks,
        weightage: sp.weightage,
        assessmentDate: '2026-10-18',
        publicationStatus: sp.status,
        reviewedBy: sp.status === 'PUBLISHED' ? hodUser?.id ?? null : null,
        reviewedAt: sp.status === 'PUBLISHED' ? new Date() : null,
        publishedAt: sp.status === 'PUBLISHED' ? new Date() : null,
        createdBy: sp.creator ?? null,
      })
      .returning();
    createdAssessments.push(a);

    // Seed marks per student
    for (const st of secAStudents) {
      let score: number | null = 42;
      let status: 'MARKED' | 'ABSENT' | 'NOT_ENTERED' = 'MARKED';

      if (st.registerNumber === 'RA2411003050218') score = sp.maxMarks === 50 ? 45 : 18;
      else if (st.registerNumber === 'RA2411003050219') score = sp.maxMarks === 50 ? 47 : 19;
      else if (st.registerNumber === 'RA2411003050220') score = sp.maxMarks === 50 ? 34 : 13;
      else if (st.registerNumber === 'RA2411003050221') score = sp.maxMarks === 50 ? 41 : 17;
      else if (st.registerNumber === 'RA2411003050222') {
        if (sp.subjectCode === '21CSC202J') {
          status = 'ABSENT';
          score = null;
        } else {
          score = sp.maxMarks === 50 ? 21 : 8;
        }
      }

      const norm = status === 'MARKED' && score !== null ? Math.round(((score / sp.maxMarks) * sp.weightage) * 100) / 100 : status === 'ABSENT' ? 0 : null;
      await db.insert(internalMarks).values({
        studentId: st.id,
        assessmentId: a.id,
        subjectCode: sp.subjectCode,
        obtainedMarks: score,
        normalizedScore: norm,
        status,
        enteredBy: sp.creator ?? null,
        updatedBy: sp.creator ?? null,
      });
    }
  }

  // 4. Seed Official Semester 1 & Semester 2 Results for Section A students
  const sem1Courses = [
    { code: '21MAB101T', name: 'Calculus and Linear Algebra', credits: 4 },
    { code: '21CSS101J', name: 'Programming for Problem Solving', credits: 4 },
    { code: '21PYB102J', name: 'Semiconductor Physics', credits: 4 },
    { code: '21LEH101T', name: 'Communicative English', credits: 3 },
  ];
  const sem2Courses = [
    { code: '21MAB102T', name: 'Advanced Calculus and Complex Analysis', credits: 4 },
    { code: '21CSC101T', name: 'Object Oriented Design and Programming', credits: 4 },
    { code: '21EES101T', name: 'Electrical and Electronics Engineering', credits: 4 },
    { code: '21MES102L', name: 'Engineering Graphics and Design', credits: 3 },
  ];

  const gradeProfiles: Record<string, { sem1: Array<[string, number]>; sem2: Array<[string, number]> }> = {
    RA2411003050218: { sem1: [['O', 10], ['O', 10], ['A+', 9], ['A+', 9]], sem2: [['A+', 9], ['O', 10], ['A+', 9], ['O', 10]] },
    RA2411003050219: { sem1: [['O', 10], ['O', 10], ['O', 10], ['A+', 9]], sem2: [['O', 10], ['O', 10], ['A+', 9], ['O', 10]] },
    RA2411003050220: { sem1: [['A', 8], ['B+', 7], ['B', 6], ['A', 8]], sem2: [['B+', 7], ['B', 6], ['C', 5], ['B+', 7]] },
    RA2411003050221: { sem1: [['A+', 9], ['A', 8], ['A+', 9], ['A', 8]], sem2: [['A+', 9], ['A+', 9], ['A', 8], ['A+', 9]] },
    RA2411003050222: { sem1: [['B', 6], ['C', 5], ['F', 0], ['B', 6]], sem2: [['C', 5], ['F', 0], ['C', 5], ['B', 6]] },
  };

  for (const st of secAStudents) {
    const prof = gradeProfiles[st.registerNumber] || gradeProfiles.RA2411003050221;
    // Sem 1
    for (let i = 0; i < sem1Courses.length; i++) {
      const c = sem1Courses[i];
      const [g, gp] = prof.sem1[i];
      await db.insert(semesterResults).values({
        studentId: st.id,
        departmentId: cseDept.id,
        programmeId: st.programmeId,
        batchId: batch2024.id,
        sectionId: sec24A.id,
        semesterId: sem1.id,
        academicYear: '2024-2025',
        examinationSession: 'NOV-DEC 2024',
        subjectCode: c.code,
        subjectName: c.name,
        subjectCategory: 'CORE',
        credits: c.credits,
        grade: g,
        gradePoint: gp,
        resultStatus: g === 'F' ? 'FAIL' : 'PASS',
        sourceType: 'OFFICIAL_IMPORT',
        publicationStatus: 'PUBLISHED',
        officialSgpa: st.registerNumber === 'RA2411003050218' ? 9.53 : null,
        isLatestVersion: true,
        version: 1,
        importedBy: hodUser?.id ?? adminUser?.id ?? null,
        publishedAt: new Date('2025-01-20T10:00:00Z'),
      });
    }
    // Sem 2
    for (let i = 0; i < sem2Courses.length; i++) {
      const c = sem2Courses[i];
      const [g, gp] = prof.sem2[i];
      await db.insert(semesterResults).values({
        studentId: st.id,
        departmentId: cseDept.id,
        programmeId: st.programmeId,
        batchId: batch2024.id,
        sectionId: sec24A.id,
        semesterId: sem2.id,
        academicYear: '2024-2025',
        examinationSession: 'APR-MAY 2025',
        subjectCode: c.code,
        subjectName: c.name,
        subjectCategory: 'CORE',
        credits: c.credits,
        grade: g,
        gradePoint: gp,
        resultStatus: g === 'F' ? 'FAIL' : 'PASS',
        sourceType: 'OFFICIAL_IMPORT',
        publicationStatus: 'PUBLISHED',
        officialSgpa: st.registerNumber === 'RA2411003050218' ? 9.47 : null,
        officialCgpa: st.registerNumber === 'RA2411003050218' ? 9.5 : null,
        isLatestVersion: true,
        version: 1,
        importedBy: hodUser?.id ?? adminUser?.id ?? null,
        publishedAt: new Date('2025-06-15T10:00:00Z'),
      });
    }
  }

  // 5. Seed Calculation Snapshots + 1 Discrepancy Request + Audit entry
  const raghu = secAStudents.find((s) => s.registerNumber === 'RA2411003050218');
  if (raghu) {
    await db.insert(academicCalculationSnapshots).values([
      {
        studentId: raghu.id,
        academicYear: '2024-2025',
        semesterId: sem1.id,
        calculationType: 'SGPA',
        calculatedValue: 9.53,
        officialValue: 9.53,
        totalCredits: 15,
        earnedCredits: 15,
        isProvisional: false,
        calculationVersion: 1,
        gradingPolicyVersion: 'SRM-BTECH-R2021',
        source: 'STUDSRM_CALCULATED',
        calculatedBy: hodUser?.id ?? null,
      },
      {
        studentId: raghu.id,
        academicYear: '2024-2025',
        semesterId: null,
        calculationType: 'CGPA',
        calculatedValue: 9.5,
        officialValue: 9.5,
        totalCredits: 30,
        earnedCredits: 30,
        isProvisional: false,
        calculationVersion: 1,
        gradingPolicyVersion: 'SRM-BTECH-R2021',
        source: 'STUDSRM_CALCULATED',
        calculatedBy: hodUser?.id ?? null,
      },
    ]);

    if (createdAssessments[0]) {
      await db.insert(academicDiscrepancyRequests).values({
        studentId: raghu.id,
        academicYear: '2025-2026',
        semesterId: sec24A.semesterId,
        subjectCode: '21CSC201J',
        subjectName: 'Data Structures and Algorithms',
        assessmentId: createdAssessments[0].id,
        requestType: 'INTERNAL_MARK',
        description: 'Question 4b dynamic programming proof carries 2 bonus marks approved during answer script review; requesting mark verification.',
        status: 'SUBMITTED',
      });
    }

    await db.insert(academicRecordAuditLogs).values({
      recordType: 'SEMESTER_RESULT',
      recordId: raghu.id,
      studentId: raghu.id,
      action: 'PUBLISH_OFFICIAL_RESULTS',
      newValue: { semesters: [1, 2], regulation: 'SRM-BTECH-R2021' },
      reason: 'Published verified official semester results for CSE Batch 2024-2028 Section A.',
      performedBy: hodUser?.id ?? adminUser?.id ?? null,
      performedByEmail: hodUser?.email ?? 'hod.cse@studsrm.edu',
      performedByRole: 'HOD',
    });
  }
}

async function ensurePhase4OdServicesSeed(): Promise<void> {
  const [cseDept] = await db.select().from(departments).where(eq(departments.departmentCode, 'CSE'));
  if (!cseDept) return;

  const [adminUser] = await db.select().from(users).where(eq(users.email, 'admin.cse@studsrm.edu'));
  const [hodUser] = await db.select().from(users).where(eq(users.email, 'hod.cse@studsrm.edu'));
  const [mentorUser] = await db.select().from(users).where(eq(users.email, 'mentor.cse@studsrm.edu'));

  // 1. OD Policy
  const [existingOdPol] = await db.select().from(odPolicies).where(eq(odPolicies.departmentId, cseDept.id));
  if (!existingOdPol) {
    await db.insert(odPolicies).values({
      departmentId: cseDept.id,
      minimumAttendancePercentage: 75,
      mentorReviewRequired: true,
      hodReviewRequired: true,
      finalApprovalRequired: true,
      finalApproverRole: 'ADMIN',
      exceptionWorkflowEnabled: true,
      odAttendancePolicy: 'RECORD_OD_STATUS',
      maxApplicationDays: 7,
      advanceNoticeDays: 0,
      allowPastDateRequests: false,
      partialDayEnabled: true,
      allowOverlappingApplications: false,
      requireSupportingDocument: false,
      approvalReminderHours: 24,
      policyVersion: 1,
      updatedBy: adminUser?.id ?? null,
    });
  }

  // 2. OD Categories (10 standard institutional categories)
  const odCatSeeds = [
    { categoryCode: 'HACKATHON', categoryName: 'Hackathon', description: 'National or inter-college coding and product hackathons', requiresDocument: true },
    { categoryCode: 'WORKSHOP', categoryName: 'Workshop', description: 'Hands-on technical or domain workshops', requiresDocument: false },
    { categoryCode: 'SEMINAR', categoryName: 'Seminar', description: 'Invited industry seminars and symposiums', requiresDocument: false },
    { categoryCode: 'CONFERENCE', categoryName: 'Conference', description: 'IEEE / ACM / peer-reviewed technical conferences', requiresDocument: true },
    { categoryCode: 'PAPER_PRESENTATION', categoryName: 'Paper Presentation', description: 'Research paper or poster presentation', requiresDocument: true },
    { categoryCode: 'TECH_COMPETITION', categoryName: 'Technical Competition', description: 'ICPC, CTF, robotics, or competitive coding', requiresDocument: true },
    { categoryCode: 'SPORTS_EVENT', categoryName: 'Sports Event', description: 'University-represented athletics and sports meets', requiresDocument: true },
    { categoryCode: 'CULTURAL_EVENT', categoryName: 'Cultural Event', description: 'Official university cultural representation', requiresDocument: false },
    { categoryCode: 'PLACEMENT_DRIVE', categoryName: 'Placement Drive', description: 'Authorized campus placement or pre-placement drives', requiresDocument: false },
    { categoryCode: 'UNIVERSITY_REP', categoryName: 'University Representation', description: 'Official SRM IST delegation or NCC/NSS camp', requiresDocument: true },
  ];

  const catMap = new Map<string, string>();
  for (const c of odCatSeeds) {
    const [inserted] = await db
      .insert(odCategories)
      .values(c)
      .onConflictDoUpdate({ target: odCategories.categoryCode, set: { categoryName: c.categoryName } })
      .returning();
    catMap.set(inserted.categoryCode, inserted.id);
  }

  // 3. Student Service Categories (8 standard categories)
  const svcCatSeeds = [
    { categoryCode: 'BONAFIDE', categoryName: 'Bonafide Certificate', description: 'Official bonafide student enrollment certificate' },
    { categoryCode: 'NOC_INTERNSHIP', categoryName: 'Internship NOC', description: 'No Objection Certificate for external industry or research internship' },
    { categoryCode: 'LOR_REQUEST', categoryName: 'Letter of Recommendation', description: 'Faculty or HOD academic recommendation letter' },
    { categoryCode: 'TRANSCRIPT_COPY', categoryName: 'Provisional Transcript Verification', description: 'Department verification of semester grade sheets' },
    { categoryCode: 'GLOBALISATION_CREDIT', categoryName: 'Globalisation Certificate Credit', description: 'International exchange, MOOC, or global certification recognition' },
    { categoryCode: 'FEE_RECEIPT', categoryName: 'Fee Structure / Scholarship Letter', description: 'Official department endorsement for bank or scholarship renewal' },
    { categoryCode: 'LAB_ACCESS', categoryName: 'Extended Lab / GPU Compute Access', description: 'After-hours research laboratory or workstation allocation' },
    { categoryCode: 'GENERAL_ACADEMIC', categoryName: 'General Academic Request', description: 'Other structured student support inquiries' },
  ];

  const svcCatMap = new Map<string, string>();
  for (const sc of svcCatSeeds) {
    const [inserted] = await db
      .insert(studentServiceCategories)
      .values(sc)
      .onConflictDoUpdate({ target: studentServiceCategories.categoryCode, set: { categoryName: sc.categoryName } })
      .returning();
    svcCatMap.set(inserted.categoryCode, inserted.id);
  }

  if (process.env.NODE_ENV === 'production' && process.env.ENABLE_DEMO_SEED !== 'true') {
    return;
  }

  const existingOdApps = await db.select({ id: odApplications.id }).from(odApplications).limit(1);
  if (existingOdApps.length > 0) return;

  const [batch2024] = await db.select().from(batches).where(eq(batches.batchName, '2024-2028'));
  if (!batch2024) return;
  const secRows = await db.select().from(sections).where(eq(sections.batchId, batch2024.id));
  const sec24A = secRows.find((s) => s.sectionName === 'A');
  if (!sec24A) return;

  const secAStudents = await db.select().from(students).where(eq(students.sectionId, sec24A.id));
  const raghu = secAStudents.find((s) => s.registerNumber === 'RA2411003050218');
  const ananya = secAStudents.find((s) => s.registerNumber === 'RA2411003050219');
  const siddharth = secAStudents.find((s) => s.registerNumber === 'RA2411003050220');

  if (!raghu || !ananya || !siddharth) return;

  // Seed 3 realistic OD applications across stages (APPROVED + PENDING_HOD + PENDING_MENTOR Exception)
  const [appApproved] = await db
    .insert(odApplications)
    .values({
      studentId: ananya.id,
      departmentId: cseDept.id,
      batchId: batch2024.id,
      sectionId: sec24A.id,
      semesterId: sec24A.semesterId,
      academicYear: '2025-2026',
      odCategoryId: catMap.get('CONFERENCE') ?? null,
      odTitle: 'IEEE TENCON Student Paper Presentation',
      eventName: 'IEEE Region 10 Conference (TENCON)',
      organizer: 'IEEE Madras Section & IIT Madras',
      eventLocation: 'IC&SR Auditorium, IIT Madras',
      startDate: '2026-11-12',
      endDate: '2026-11-12',
      reason: 'Presenting accepted peer-reviewed paper on distributed graph indexing.',
      affectedSubjectsJson: ['21CSC203T'],
      eligibilityStatus: 'ELIGIBLE',
      isExceptionRequest: false,
      workflowStatus: 'APPROVED',
      assignedMentorUserId: mentorUser?.id ?? null,
      currentApproverRole: null,
      reconciliationStatus: 'RECONCILED',
      finalizedAt: new Date(),
    })
    .returning();

  await db.insert(odApplicationSubjects).values([
    { odApplicationId: appApproved.id, subjectCode: '21CSC201J', subjectName: 'Data Structures and Algorithms', attendancePercentage: 100, requiredPercentage: 75, eligibilityStatus: 'ELIGIBLE', totalClasses: 3, attendedClasses: 3 },
    { odApplicationId: appApproved.id, subjectCode: '21CSC202J', subjectName: 'Computer Networks', attendancePercentage: 100, requiredPercentage: 75, eligibilityStatus: 'ELIGIBLE', totalClasses: 2, attendedClasses: 2 },
    { odApplicationId: appApproved.id, subjectCode: '21CSC203T', subjectName: 'Database Management Systems', attendancePercentage: 100, requiredPercentage: 75, eligibilityStatus: 'ELIGIBLE', totalClasses: 1, attendedClasses: 1 },
  ]);

  await db.insert(odApprovalSteps).values([
    { odApplicationId: appApproved.id, stepType: 'MENTOR', stepOrder: 1, assignedTo: mentorUser?.id ?? null, assignedRole: 'MENTOR', status: 'APPROVED', remarks: 'Verified IEEE acceptance letter and 100% subject attendance.', decidedBy: mentorUser?.id ?? null, decisionAt: new Date() },
    { odApplicationId: appApproved.id, stepType: 'HOD', stepOrder: 2, assignedTo: hodUser?.id ?? null, assignedRole: 'HOD', status: 'APPROVED', remarks: 'Approved for department research representation.', decidedBy: hodUser?.id ?? null, decisionAt: new Date() },
    { odApplicationId: appApproved.id, stepType: 'FINAL', stepOrder: 3, assignedTo: adminUser?.id ?? null, assignedRole: 'ADMIN', status: 'APPROVED', remarks: 'Final institutional sanction granted.', decidedBy: adminUser?.id ?? null, decisionAt: new Date() },
  ]);

  await db.insert(odApprovalHistory).values([
    { odApplicationId: appApproved.id, action: 'SUBMITTED', newStatus: 'PENDING_MENTOR', remarks: 'Submitted with verified subject-wise attendance eligibility.', performedBy: ananya.userId, performedByEmail: ananya.institutionalEmail, performedByRole: 'STUDENT' },
    { odApplicationId: appApproved.id, action: 'MENTOR_APPROVED', previousStatus: 'PENDING_MENTOR', newStatus: 'PENDING_HOD', remarks: 'Verified IEEE acceptance letter.', performedBy: mentorUser?.id ?? null, performedByEmail: 'mentor.cse@studsrm.edu', performedByRole: 'MENTOR' },
    { odApplicationId: appApproved.id, action: 'HOD_APPROVED', previousStatus: 'PENDING_HOD', newStatus: 'PENDING_FINAL_APPROVAL', remarks: 'Endorsed by CSE HOD.', performedBy: hodUser?.id ?? null, performedByEmail: 'hod.cse@studsrm.edu', performedByRole: 'HOD' },
    { odApplicationId: appApproved.id, action: 'FINAL_APPROVED', previousStatus: 'PENDING_FINAL_APPROVAL', newStatus: 'APPROVED', remarks: 'Final sanction granted and linked with Phase 2 attendance.', performedBy: adminUser?.id ?? null, performedByEmail: 'admin.cse@studsrm.edu', performedByRole: 'ADMIN' },
  ]);

  // Link approved OD with matching Nov 12 session if present
  const [nov12Session] = await db.select().from(classSessions).where(and(eq(classSessions.sectionId, sec24A.id), eq(classSessions.sessionDate, '2026-11-12')));
  if (nov12Session) {
    const [rec] = await db
      .select()
      .from(attendanceRecords)
      .where(and(eq(attendanceRecords.sessionId, nov12Session.id), eq(attendanceRecords.studentId, ananya.id)));
    await db.insert(odAttendanceLinks).values({
      odApplicationId: appApproved.id,
      attendanceRecordId: rec?.id ?? null,
      sessionId: nov12Session.id,
      studentId: ananya.id,
      appliedPolicy: 'RECORD_OD_STATUS',
      previousStatus: rec?.status ?? null,
      newStatus: rec?.status === 'PRESENT' ? 'PRESENT' : 'OD',
    });
  }

  // Application 2: PENDING_HOD for Raghunath
  const [appPendingHod] = await db
    .insert(odApplications)
    .values({
      studentId: raghu.id,
      departmentId: cseDept.id,
      batchId: batch2024.id,
      sectionId: sec24A.id,
      semesterId: sec24A.semesterId,
      academicYear: '2025-2026',
      odCategoryId: catMap.get('HACKATHON') ?? null,
      odTitle: 'Smart India Hackathon National Finale',
      eventName: 'Smart India Hackathon 2026 — Software Edition',
      organizer: 'Ministry of Education Innovation Cell (AICTE)',
      eventLocation: 'NIT Trichy Nodal Center',
      startDate: '2026-12-04',
      endDate: '2026-12-05',
      reason: 'Shortlisted team lead representing SRM IST CSE in the 36-hour national software hackathon finale.',
      affectedSubjectsJson: ['21CSC201J', '21CSC202J', '21CSC203T'],
      eligibilityStatus: 'EXCEPTION_REQUIRED',
      isExceptionRequest: true,
      exceptionJustification: '21CSC203T has only 1 session conducted so far (missed due to medical visit); all other subjects are 100%.',
      workflowStatus: 'PENDING_HOD',
      assignedMentorUserId: mentorUser?.id ?? null,
      currentApproverRole: 'HOD',
    })
    .returning();

  await db.insert(odApplicationSubjects).values([
    { odApplicationId: appPendingHod.id, subjectCode: '21CSC201J', subjectName: 'Data Structures and Algorithms', attendancePercentage: 100, requiredPercentage: 75, eligibilityStatus: 'ELIGIBLE', totalClasses: 3, attendedClasses: 3 },
    { odApplicationId: appPendingHod.id, subjectCode: '21CSC202J', subjectName: 'Computer Networks', attendancePercentage: 100, requiredPercentage: 75, eligibilityStatus: 'ELIGIBLE', totalClasses: 2, attendedClasses: 2 },
    { odApplicationId: appPendingHod.id, subjectCode: '21CSC203T', subjectName: 'Database Management Systems', attendancePercentage: 0, requiredPercentage: 75, eligibilityStatus: 'BELOW_THRESHOLD', totalClasses: 1, attendedClasses: 0 },
  ]);

  await db.insert(odApprovalSteps).values([
    { odApplicationId: appPendingHod.id, stepType: 'MENTOR', stepOrder: 1, assignedTo: mentorUser?.id ?? null, assignedRole: 'MENTOR', status: 'APPROVED', remarks: 'SIH National Finalist team; strong CGPA (9.50) and 100% in DSA/CN. Recommended for HOD approval.', decidedBy: mentorUser?.id ?? null, decisionAt: new Date() },
    { odApplicationId: appPendingHod.id, stepType: 'HOD', stepOrder: 2, assignedTo: hodUser?.id ?? null, assignedRole: 'HOD', status: 'PENDING' },
    { odApplicationId: appPendingHod.id, stepType: 'FINAL', stepOrder: 3, assignedTo: adminUser?.id ?? null, assignedRole: 'ADMIN', status: 'PENDING' },
  ]);

  await db.insert(odApprovalHistory).values([
    { odApplicationId: appPendingHod.id, action: 'SUBMITTED', newStatus: 'PENDING_MENTOR', remarks: 'Submitted SIH National Finale OD via Mentor Exception Route.', performedBy: raghu.userId, performedByEmail: raghu.institutionalEmail, performedByRole: 'STUDENT' },
    { odApplicationId: appPendingHod.id, action: 'MENTOR_APPROVED', previousStatus: 'PENDING_MENTOR', newStatus: 'PENDING_HOD', remarks: 'Recommended for HOD endorsement — SIH Finalist with 9.50 CGPA.', performedBy: mentorUser?.id ?? null, performedByEmail: 'mentor.cse@studsrm.edu', performedByRole: 'MENTOR' },
  ]);

  // Application 3: PENDING_MENTOR Exception for Siddharth
  const [appPendingMentor] = await db
    .insert(odApplications)
    .values({
      studentId: siddharth.id,
      departmentId: cseDept.id,
      batchId: batch2024.id,
      sectionId: sec24A.id,
      semesterId: sec24A.semesterId,
      academicYear: '2025-2026',
      odCategoryId: catMap.get('WORKSHOP') ?? null,
      odTitle: 'Cloud Native Security Workshop',
      eventName: 'CNCF Chennai Student Cloud Security Day',
      organizer: 'CNCF Chennai Chapter',
      eventLocation: 'Tidel Park Auditorium, Chennai',
      startDate: '2026-12-10',
      endDate: '2026-12-10',
      startTime: '09:30',
      endTime: '16:30',
      reason: 'Selected among top 40 student participants for hands-on Kubernetes security workshop.',
      affectedSubjectsJson: ['21CSC201J', '21CSC202J'],
      eligibilityStatus: 'EXCEPTION_REQUIRED',
      isExceptionRequest: true,
      exceptionJustification: 'Attendance dipped below 75% due to viral fever last month; requesting mentor exception review.',
      workflowStatus: 'PENDING_MENTOR',
      assignedMentorUserId: mentorUser?.id ?? null,
      currentApproverRole: 'MENTOR',
    })
    .returning();

  await db.insert(odApplicationSubjects).values([
    { odApplicationId: appPendingMentor.id, subjectCode: '21CSC201J', subjectName: 'Data Structures and Algorithms', attendancePercentage: 33.3, requiredPercentage: 75, eligibilityStatus: 'BELOW_THRESHOLD', totalClasses: 3, attendedClasses: 1 },
    { odApplicationId: appPendingMentor.id, subjectCode: '21CSC202J', subjectName: 'Computer Networks', attendancePercentage: 50, requiredPercentage: 75, eligibilityStatus: 'BELOW_THRESHOLD', totalClasses: 2, attendedClasses: 1 },
    { odApplicationId: appPendingMentor.id, subjectCode: '21CSC203T', subjectName: 'Database Management Systems', attendancePercentage: 0, requiredPercentage: 75, eligibilityStatus: 'BELOW_THRESHOLD', totalClasses: 1, attendedClasses: 0 },
  ]);

  await db.insert(odApprovalSteps).values([
    { odApplicationId: appPendingMentor.id, stepType: 'MENTOR', stepOrder: 1, assignedTo: mentorUser?.id ?? null, assignedRole: 'MENTOR', status: 'PENDING' },
    { odApplicationId: appPendingMentor.id, stepType: 'HOD', stepOrder: 2, assignedTo: hodUser?.id ?? null, assignedRole: 'HOD', status: 'PENDING' },
    { odApplicationId: appPendingMentor.id, stepType: 'FINAL', stepOrder: 3, assignedTo: adminUser?.id ?? null, assignedRole: 'ADMIN', status: 'PENDING' },
  ]);

  await db.insert(odApprovalHistory).values([
    { odApplicationId: appPendingMentor.id, action: 'SUBMITTED', newStatus: 'PENDING_MENTOR', remarks: 'Submitted via Mentor Exception Route (below 75% in 21CSC201J, 21CSC202J, 21CSC203T).', performedBy: siddharth.userId, performedByEmail: siddharth.institutionalEmail, performedByRole: 'STUDENT' },
  ]);

  // 4. Seed Student Services: Internships, Certifications (including Globalisation Certificate), and Service Requests
  await db.insert(studentInternships).values([
    {
      studentId: raghu.id,
      departmentId: cseDept.id,
      organization: 'Zoho Corporation',
      internshipTitle: 'Backend Systems Engineering Summer Intern',
      internshipType: 'SUMMER',
      mode: 'ONSITE',
      startDate: '2026-05-15',
      endDate: '2026-07-15',
      duration: '8 Weeks',
      domain: 'Distributed Systems & Java/PostgreSQL',
      role: 'Software Engineering Intern',
      supervisorName: 'Senthil Kumar R',
      description: 'Built high-throughput telemetry ingestion pipeline and query index tuning.',
      verificationStatus: 'VERIFIED',
      verificationRemarks: 'Offer letter and completion certificate verified by CSE Mentor.',
      verifiedBy: mentorUser?.id ?? null,
      verifiedAt: new Date(),
    },
    {
      studentId: ananya.id,
      departmentId: cseDept.id,
      organization: 'IIT Madras Robert Bosch Centre (RBCDSAI)',
      internshipTitle: 'Graph Neural Networks Research Intern',
      internshipType: 'RESEARCH',
      mode: 'HYBRID',
      startDate: '2026-05-20',
      endDate: '2026-07-25',
      duration: '10 Weeks',
      domain: 'Applied Machine Learning',
      role: 'Undergraduate Research Intern',
      supervisorName: 'Dr. Balaraman R',
      verificationStatus: 'SUBMITTED',
    },
  ]);

  await db.insert(studentCertifications).values([
    {
      studentId: raghu.id,
      departmentId: cseDept.id,
      certificateName: 'Globalisation Certificate — International Cloud Architecture Exchange',
      issuingOrganization: 'SRM Office of International Relations & NUS Singapore',
      category: 'GLOBALISATION',
      issueDate: '2026-08-12',
      credentialId: 'SRM-GLB-2026-0218',
      verificationUrl: 'https://verify.srmist.edu.in/glb/2026-0218',
      description: 'Completed 4-week international summer immersion program on distributed cloud infrastructure.',
      verificationStatus: 'VERIFIED',
      verificationRemarks: 'Verified against International Relations roster.',
      verifiedBy: hodUser?.id ?? null,
      verifiedAt: new Date(),
    },
    {
      studentId: raghu.id,
      departmentId: cseDept.id,
      certificateName: 'AWS Certified Solutions Architect — Associate',
      issuingOrganization: 'Amazon Web Services',
      category: 'CLOUD',
      issueDate: '2026-09-28',
      expiryDate: '2029-09-28',
      credentialId: 'AWS-SAA-C03-88241',
      verificationStatus: 'PENDING_VERIFICATION',
    },
    {
      studentId: ananya.id,
      departmentId: cseDept.id,
      certificateName: 'Deep Learning Specialization',
      issuingOrganization: 'DeepLearning.AI (Coursera)',
      category: 'AI_ML',
      issueDate: '2026-07-10',
      credentialId: 'DLAI-993102',
      verificationStatus: 'VERIFIED',
      verifiedBy: mentorUser?.id ?? null,
      verifiedAt: new Date(),
    },
  ]);

  const nocCatId = svcCatMap.get('NOC_INTERNSHIP');
  const bonafideCatId = svcCatMap.get('BONAFIDE');
  if (nocCatId && bonafideCatId) {
    await db.insert(studentServiceRequests).values([
      {
        studentId: raghu.id,
        departmentId: cseDept.id,
        serviceCategoryId: nocCatId,
        title: 'NOC for Winter Research Internship',
        description: 'Requesting department No Objection Certificate for winter industrial research project with TCS Research Chennai.',
        status: 'UNDER_REVIEW',
        reviewerRemarks: 'Forwarded to CSE HOD office for signature.',
      },
      {
        studentId: ananya.id,
        departmentId: cseDept.id,
        serviceCategoryId: bonafideCatId,
        title: 'Bonafide Certificate for IEEE Travel Grant',
        description: 'Official bonafide certificate confirming Semester 3 B.Tech CSE enrollment for IEEE student travel reimbursement.',
        status: 'COMPLETED',
        reviewerRemarks: 'Signed bonafide issued and ready for collection at CSE Dept Office.',
        completedAt: new Date(),
      },
    ]);
  }
}

async function ensurePhase5SeedData(): Promise<void> {
  const [cseDept] = await db
    .select()
    .from(departments)
    .where(eq(departments.departmentCode, 'CSE'));
  if (!cseDept) return;

  const [adminUser] = await db
    .select()
    .from(users)
    .where(eq(users.email, 'admin.cse@studsrm.edu'));

  // 1. Default CSE Student Development Scorecard Policy
  const [existingScorecard] = await db
    .select()
    .from(scorecardPolicies)
    .where(eq(scorecardPolicies.departmentId, cseDept.id));

  if (!existingScorecard) {
    await db.insert(scorecardPolicies).values({
      departmentId: cseDept.id,
      academicWeight: 40,
      attendanceWeight: 20,
      internshipWeight: 20,
      certificationWeight: 20,
      requiredCertificationsCount: 2,
      requiredInternshipsCount: 1,
      updatedBy: adminUser?.id ?? null,
    });
  }

  // 2. Department-Configured Placement Eligibility Criteria
  const existingCriteria = await db
    .select({ id: placementEligibilityCriteria.id })
    .from(placementEligibilityCriteria)
    .limit(1);

  if (existingCriteria.length === 0) {
    await db.insert(placementEligibilityCriteria).values([
      {
        departmentId: cseDept.id,
        companyName: 'CSE Standard Super-Dream Tier',
        roleTitle: 'Software Development Engineer',
        minimumCgpa: 7.5,
        maximumActiveBacklogs: 0,
        minimumAttendance: 75,
        requiredCertifications: [],
        requiredInternship: false,
        requiredGlobalisation: false,
        eligibleBatches: ['2024-2028', '2023-2027'],
        notes: 'Standard CSE department benchmark for product engineering campus drives.',
        isActive: true,
        createdBy: adminUser?.id ?? null,
        updatedBy: adminUser?.id ?? null,
      },
      {
        departmentId: cseDept.id,
        companyName: 'Core Cloud & AI Engineering Track',
        roleTitle: 'Associate Cloud / ML Engineer',
        minimumCgpa: 8.0,
        maximumActiveBacklogs: 0,
        minimumAttendance: 75,
        requiredCertifications: ['CLOUD'],
        requiredInternship: true,
        requiredGlobalisation: false,
        eligibleBatches: ['2024-2028', '2023-2027'],
        notes: 'Requires verified industrial/research internship and cloud/AI specialization credentials.',
        isActive: true,
        createdBy: adminUser?.id ?? null,
        updatedBy: adminUser?.id ?? null,
      },
    ]);
  }
}


