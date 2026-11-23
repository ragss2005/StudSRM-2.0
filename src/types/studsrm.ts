import type { RoleName } from '../utils/rbac';

export interface AuthUser {
  userId: string;
  email: string;
  accountStatus: string;
  emailVerified: boolean;
  roles: RoleName[];
  primaryRole: RoleName;
  studentId?: string | null;
  facultyId?: string | null;
  departmentId?: string | null;
  fullName?: string;
  mentorAssignedSections?: Array<{ batchId: string; sectionId: string }>;
  facultyAssignedSections?: Array<{ batchId: string; sectionId: string }>;
}

export interface StudentRecord {
  id: string;
  userId: string | null;
  registerNumber: string;
  universityStudentId: string | null;
  fullName: string;
  institutionalEmail: string;
  personalEmail: string | null;
  phoneNumber: string | null;
  alternatePhone: string | null;
  dateOfBirth: string | null;
  gender: string | null;
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  programmeId: string;
  programmeCode: string;
  programmeName: string;
  batchId: string;
  batchName: string;
  sectionId: string;
  sectionName: string;
  currentSemester: number;
  admissionYear: number;
  enrollmentStatus: string;
  profilePhotoUrl: string | null;
  accountStatus: string | null;
  emailVerified: boolean | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DepartmentItem {
  id: string;
  departmentCode: string;
  departmentName: string;
  institutionName: string;
  status: string;
}

export interface ProgrammeItem {
  id: string;
  programmeCode: string;
  programmeName: string;
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  durationSemesters: number;
  status: string;
}

export interface BatchItem {
  id: string;
  batchName: string;
  admissionYear: number;
  graduationYear: number;
  programmeId: string;
  programmeCode: string;
  programmeName: string;
  status: string;
}

export interface SemesterItem {
  id: string;
  semesterNumber: number;
  academicYear: string;
  batchId: string;
  batchName: string;
  startDate: string;
  endDate: string;
  status: string;
}

export interface SectionItem {
  id: string;
  sectionName: string;
  batchId: string;
  batchName: string;
  semesterId: string;
  semesterNumber: number;
  academicYear: string;
  departmentId: string;
  departmentCode: string;
  status: string;
}

export interface FacultyItem {
  id: string;
  userId: string | null;
  employeeId: string;
  fullName: string;
  institutionalEmail: string;
  phoneNumber: string | null;
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  designation: string;
  employmentStatus: string;
  accountStatus: string | null;
}

export interface CustomFieldItem {
  id: string;
  fieldName: string;
  internalKey: string;
  fieldType: 'TEXT' | 'NUMBER' | 'DATE' | 'BOOLEAN' | 'DROPDOWN' | 'EMAIL' | 'PHONE';
  description: string | null;
  isRequired: boolean;
  defaultValue: string | null;
  dropdownOptions: string[];
  visibility: string;
  isActive: boolean;
  usageCount: number;
}

export interface AuditLogItem {
  id: string;
  actorUserId: string | null;
  actorEmail: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string | null;
  oldValuesJson: Record<string, unknown> | null;
  newValuesJson: Record<string, unknown> | null;
  reason: string | null;
  ipAddress: string | null;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  category: string;
  isRead: boolean;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
  actionUrl?: string | null;
  createdAt: string;
}
