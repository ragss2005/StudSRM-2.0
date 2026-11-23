import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { AppShell } from './components/AppShell';
import {
  ForgotPasswordPage,
  LoginPage,
  VerifyEmailPage,
} from './modules/auth/AuthPages';
import {
  AdminDashboard,
  FacultyDashboard,
  HodDashboard,
  MentorDashboard,
  StudentDashboard,
} from './modules/dashboards/RoleDashboards';
import { StudentDirectoryPage } from './modules/students/StudentDirectoryPage';
import { StudentProfilePage } from './modules/students/StudentProfilePage';
import { StudentImportPage } from './modules/imports/StudentImportPage';
import { CustomFieldsPage } from './modules/custom-fields/CustomFieldsPage';
import { AcademicStructurePage } from './modules/admin/AcademicStructurePage';
import { AuditLogsPage } from './modules/audit/AuditLogsPage';
import { AccountSecurityPage } from './modules/settings/AccountSecurityPage';

// Phase 2: Dynamic QR Attendance
import {
  StudentAttendanceDashboardPage,
  StudentAttendanceHistoryPage,
  StudentQrScanPage,
  StudentShortageAlertsPage,
  StudentSubjectsAttendancePage,
} from './modules/attendance/StudentAttendancePages';
import {
  FacultyAttendanceOverviewPage,
  FacultyCreateSessionPage,
  FacultyLiveSessionPage,
} from './modules/attendance/FacultyAttendancePages';
import {
  AdminAttendanceGovernancePage,
  HodAttendancePage,
  MentorAttendancePage,
} from './modules/attendance/StaffAttendancePages';

// Phase 3: Internal Marks, Semester Results, SGPA & CGPA
import {
  StudentAcademicsDashboardPage,
  StudentDiscrepanciesPage,
  StudentInternalMarksPage,
  StudentSemesterResultsPage,
} from './modules/academics/StudentAcademicsPages';
import {
  FacultyAcademicsOverviewPage,
  FacultyInternalMarksEntryPage,
  FacultyInternalMarksUploadPage,
} from './modules/academics/FacultyAcademicsPages';
import {
  AdminAcademicsGovernancePage,
  HodAcademicsPage,
  HodSemesterResultsUploadPage,
  MentorAcademicsPage,
} from './modules/academics/StaffAcademicsPages';

// Phase 4: Online Duty (OD) & Student Services
import {
  StudentOdApplyPage,
  StudentOdDashboardPage,
  StudentOdDetailPage,
} from './modules/od/StudentOdPages';
import {
  AdminOdGovernancePage,
  StaffOdQueuePage,
  StaffOdReviewDetailPage,
} from './modules/od/StaffOdPages';
import {
  StaffServicesVerificationPage,
  StudentServicesHubPage,
} from './modules/services/StudentServicesPages';

// Phase 5: AI Intelligence, Analytics, Placement, Reports, Notifications & Admin Insights
import { SmartQueryPage } from './modules/smart-query/SmartQueryPage';
import { AnalyticsHubPage } from './modules/analytics/AnalyticsHubPage';
import { PlacementReadinessPage } from './modules/placement/PlacementReadinessPage';
import {
  AdminInsightsPage,
  NotificationsCenterPage,
  ReportsCenterPage,
} from './modules/reports/ReportsAndAdminPages';

import { getDefaultDashboardPath, hasAnyRole, type RoleName } from './utils/rbac';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 20_000,
    },
  },
});

const ALL_ROLES: RoleName[] = ['STUDENT', 'FACULTY', 'MENTOR', 'HOD', 'ADMIN'];
const STAFF_ROLES: RoleName[] = ['FACULTY', 'MENTOR', 'HOD', 'ADMIN'];

function ProtectedRoute({
  children,
  allowedRoles,
}: {
  children: React.ReactNode;
  allowedRoles?: RoleName[];
}) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        Verifying session...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && !hasAnyRole(user.roles, allowedRoles)) {
    return <Navigate to={getDefaultDashboardPath(user.roles)} replace />;
  }

  return <AppShell>{children}</AppShell>;
}

function RootRedirect() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        Loading StudSRM...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={getDefaultDashboardPath(user.roles)} replace />;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<RootRedirect />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/verify-email" element={<VerifyEmailPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />

              {/* Role Dashboards */}
              <Route
                path="/student"
                element={
                  <ProtectedRoute allowedRoles={['STUDENT', 'ADMIN']}>
                    <StudentDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/faculty"
                element={
                  <ProtectedRoute allowedRoles={STAFF_ROLES}>
                    <FacultyDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mentor"
                element={
                  <ProtectedRoute allowedRoles={['MENTOR', 'ADMIN']}>
                    <MentorDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/hod"
                element={
                  <ProtectedRoute allowedRoles={['HOD', 'ADMIN']}>
                    <HodDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin"
                element={
                  <ProtectedRoute allowedRoles={['ADMIN']}>
                    <AdminDashboard />
                  </ProtectedRoute>
                }
              />

              {/* Phase 1: Core Directory, Imports, Custom Fields, Admin & Audit */}
              <Route
                path="/students"
                element={
                  <ProtectedRoute allowedRoles={STAFF_ROLES}>
                    <StudentDirectoryPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/students/:id"
                element={
                  <ProtectedRoute allowedRoles={ALL_ROLES}>
                    <StudentProfilePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/imports"
                element={
                  <ProtectedRoute allowedRoles={['ADMIN', 'MENTOR', 'HOD']}>
                    <StudentImportPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/custom-fields"
                element={
                  <ProtectedRoute allowedRoles={['ADMIN', 'MENTOR', 'HOD']}>
                    <CustomFieldsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/administration"
                element={
                  <ProtectedRoute allowedRoles={['ADMIN', 'HOD']}>
                    <AcademicStructurePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/audit-logs"
                element={
                  <ProtectedRoute allowedRoles={['ADMIN', 'HOD']}>
                    <AuditLogsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/account"
                element={
                  <ProtectedRoute allowedRoles={ALL_ROLES}>
                    <AccountSecurityPage />
                  </ProtectedRoute>
                }
              />

              {/* Phase 2: Dynamic QR Attendance */}
              <Route
                path="/student/attendance"
                element={
                  <ProtectedRoute allowedRoles={['STUDENT', 'ADMIN']}>
                    <StudentAttendanceDashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/attendance/scan"
                element={
                  <ProtectedRoute allowedRoles={['STUDENT', 'ADMIN']}>
                    <StudentQrScanPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/attendance/subjects"
                element={
                  <ProtectedRoute allowedRoles={['STUDENT', 'ADMIN']}>
                    <StudentSubjectsAttendancePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/attendance/history"
                element={
                  <ProtectedRoute allowedRoles={['STUDENT', 'ADMIN']}>
                    <StudentAttendanceHistoryPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/attendance/alerts"
                element={
                  <ProtectedRoute allowedRoles={['STUDENT', 'ADMIN']}>
                    <StudentShortageAlertsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/faculty/attendance"
                element={
                  <ProtectedRoute allowedRoles={STAFF_ROLES}>
                    <FacultyAttendanceOverviewPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/faculty/attendance/create"
                element={
                  <ProtectedRoute allowedRoles={STAFF_ROLES}>
                    <FacultyCreateSessionPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/faculty/attendance/sessions/:sessionId"
                element={
                  <ProtectedRoute allowedRoles={STAFF_ROLES}>
                    <FacultyLiveSessionPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mentor/attendance"
                element={
                  <ProtectedRoute allowedRoles={['MENTOR', 'HOD', 'ADMIN']}>
                    <MentorAttendancePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/hod/attendance"
                element={
                  <ProtectedRoute allowedRoles={['HOD', 'ADMIN']}>
                    <HodAttendancePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/attendance"
                element={
                  <ProtectedRoute allowedRoles={['ADMIN', 'HOD']}>
                    <AdminAttendanceGovernancePage />
                  </ProtectedRoute>
                }
              />

              {/* Phase 3: Internal Marks, Semester Results, SGPA & CGPA */}
              <Route
                path="/student/academics"
                element={
                  <ProtectedRoute allowedRoles={['STUDENT', 'ADMIN']}>
                    <StudentAcademicsDashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/academics/sgpa-cgpa"
                element={
                  <ProtectedRoute allowedRoles={['STUDENT', 'ADMIN']}>
                    <StudentAcademicsDashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/academics/internal-marks"
                element={
                  <ProtectedRoute allowedRoles={['STUDENT', 'ADMIN']}>
                    <StudentInternalMarksPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/academics/semester-results"
                element={
                  <ProtectedRoute allowedRoles={['STUDENT', 'ADMIN']}>
                    <StudentSemesterResultsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/academics/discrepancies"
                element={
                  <ProtectedRoute allowedRoles={['STUDENT', 'ADMIN']}>
                    <StudentDiscrepanciesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/faculty/academics"
                element={
                  <ProtectedRoute allowedRoles={STAFF_ROLES}>
                    <FacultyAcademicsOverviewPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/faculty/academics/internal-marks/entry"
                element={
                  <ProtectedRoute allowedRoles={STAFF_ROLES}>
                    <FacultyInternalMarksEntryPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/faculty/academics/internal-marks/upload"
                element={
                  <ProtectedRoute allowedRoles={STAFF_ROLES}>
                    <FacultyInternalMarksUploadPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mentor/academics"
                element={
                  <ProtectedRoute allowedRoles={['MENTOR', 'HOD', 'ADMIN']}>
                    <MentorAcademicsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/hod/academics"
                element={
                  <ProtectedRoute allowedRoles={['HOD', 'ADMIN']}>
                    <HodAcademicsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/hod/academics/semester-results/upload"
                element={
                  <ProtectedRoute allowedRoles={['HOD', 'ADMIN']}>
                    <HodSemesterResultsUploadPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/academics"
                element={
                  <ProtectedRoute allowedRoles={['ADMIN', 'HOD']}>
                    <AdminAcademicsGovernancePage />
                  </ProtectedRoute>
                }
              />

              {/* Phase 4: Online Duty (OD) & Student Services */}
              <Route
                path="/student/od"
                element={
                  <ProtectedRoute allowedRoles={['STUDENT', 'ADMIN']}>
                    <StudentOdDashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/od/apply"
                element={
                  <ProtectedRoute allowedRoles={['STUDENT', 'ADMIN']}>
                    <StudentOdApplyPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/od/:applicationId"
                element={
                  <ProtectedRoute allowedRoles={['STUDENT', 'ADMIN']}>
                    <StudentOdDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mentor/od"
                element={
                  <ProtectedRoute allowedRoles={['MENTOR', 'HOD', 'ADMIN']}>
                    <StaffOdQueuePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/faculty/od"
                element={
                  <ProtectedRoute allowedRoles={STAFF_ROLES}>
                    <StaffOdQueuePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/hod/od"
                element={
                  <ProtectedRoute allowedRoles={['HOD', 'ADMIN']}>
                    <StaffOdQueuePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/od"
                element={
                  <ProtectedRoute allowedRoles={['ADMIN', 'HOD']}>
                    <StaffOdQueuePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/od/review/:applicationId"
                element={
                  <ProtectedRoute allowedRoles={STAFF_ROLES}>
                    <StaffOdReviewDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/od/settings"
                element={
                  <ProtectedRoute allowedRoles={['ADMIN', 'HOD']}>
                    <AdminOdGovernancePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/services"
                element={
                  <ProtectedRoute allowedRoles={['STUDENT', 'ADMIN']}>
                    <StudentServicesHubPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/services/requests"
                element={
                  <ProtectedRoute allowedRoles={['STUDENT', 'ADMIN']}>
                    <StudentServicesHubPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/services/internships"
                element={
                  <ProtectedRoute allowedRoles={['STUDENT', 'ADMIN']}>
                    <StudentServicesHubPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/services/certifications"
                element={
                  <ProtectedRoute allowedRoles={['STUDENT', 'ADMIN']}>
                    <StudentServicesHubPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mentor/services"
                element={
                  <ProtectedRoute allowedRoles={['MENTOR', 'HOD', 'ADMIN']}>
                    <StaffServicesVerificationPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/hod/services"
                element={
                  <ProtectedRoute allowedRoles={['HOD', 'ADMIN']}>
                    <StaffServicesVerificationPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/student-services"
                element={
                  <ProtectedRoute allowedRoles={['ADMIN', 'HOD']}>
                    <StaffServicesVerificationPage />
                  </ProtectedRoute>
                }
              />

              {/* Phase 5: Smart Query, Analytics, Placement, Reports, Notifications & Admin Insights */}
              <Route
                path="/smart-query"
                element={
                  <ProtectedRoute allowedRoles={ALL_ROLES}>
                    <SmartQueryPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/analytics"
                element={
                  <ProtectedRoute allowedRoles={STAFF_ROLES}>
                    <AnalyticsHubPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/placement"
                element={
                  <ProtectedRoute allowedRoles={STAFF_ROLES}>
                    <PlacementReadinessPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/reports"
                element={
                  <ProtectedRoute allowedRoles={ALL_ROLES}>
                    <ReportsCenterPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/notifications"
                element={
                  <ProtectedRoute allowedRoles={ALL_ROLES}>
                    <NotificationsCenterPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/insights"
                element={
                  <ProtectedRoute allowedRoles={['HOD', 'ADMIN']}>
                    <AdminInsightsPage />
                  </ProtectedRoute>
                }
              />

              <Route path="*" element={<RootRedirect />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
