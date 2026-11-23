import React, { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Briefcase,
  Building2,
  CalendarCheck,
  ChevronRight,
  ClipboardCheck,
  FileBarChart2,
  FileSpreadsheet,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  ScrollText,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { apiFetch } from '../services/api';
import type { NotificationItem } from '../types/studsrm';
import { hasAnyRole, type RoleName } from '../utils/rbac';

interface NavItem {
  label: string;
  to: string;
  matchPrefixes?: string[];
  icon: React.ComponentType<{ className?: string }>;
  roles: RoleName[];
  section: 'Overview' | 'Intelligence' | 'Academics' | 'OD & Services' | 'Administration';
}

function buildNavItems(roles: RoleName[]): NavItem[] {
  const isAdmin = hasAnyRole(roles, ['ADMIN']);
  const isHod = hasAnyRole(roles, ['HOD']);
  const isMentor = hasAnyRole(roles, ['MENTOR']);
  const isFaculty = hasAnyRole(roles, ['FACULTY']);
  const isStudent = hasAnyRole(roles, ['STUDENT']) && !isAdmin && !isHod && !isMentor && !isFaculty;

  const items: NavItem[] = [];

  // Overview
  if (isAdmin) {
    items.push({ label: 'Admin Overview', to: '/admin', icon: LayoutDashboard, roles: ['ADMIN'], section: 'Overview' });
  } else if (isHod) {
    items.push({ label: 'HOD Overview', to: '/hod', icon: LayoutDashboard, roles: ['HOD'], section: 'Overview' });
  } else if (isMentor) {
    items.push({ label: 'Mentor Workspace', to: '/mentor', icon: LayoutDashboard, roles: ['MENTOR'], section: 'Overview' });
  } else if (isFaculty) {
    items.push({ label: 'Faculty Overview', to: '/faculty', icon: LayoutDashboard, roles: ['FACULTY'], section: 'Overview' });
  } else {
    items.push({ label: 'Student Portal', to: '/student', icon: GraduationCap, roles: ['STUDENT'], section: 'Overview' });
  }

  // Intelligence & Reports (Phase 5)
  items.push({
    label: 'Smart Query',
    to: '/smart-query',
    icon: Sparkles,
    roles: ['STUDENT', 'FACULTY', 'MENTOR', 'HOD', 'ADMIN'],
    section: 'Intelligence',
  });
  if (!isStudent) {
    items.push(
      {
        label: 'Analytics',
        to: '/analytics',
        icon: BarChart3,
        roles: ['FACULTY', 'MENTOR', 'HOD', 'ADMIN'],
        section: 'Intelligence',
      },
      {
        label: 'Placement Insights',
        to: '/placement',
        icon: Briefcase,
        roles: ['FACULTY', 'MENTOR', 'HOD', 'ADMIN'],
        section: 'Intelligence',
      }
    );
  }
  items.push({
    label: 'Reports',
    to: '/reports',
    icon: FileBarChart2,
    roles: ['STUDENT', 'FACULTY', 'MENTOR', 'HOD', 'ADMIN'],
    section: 'Intelligence',
  });

  // Academics & Attendance (Phases 2 & 3)
  if (isStudent) {
    items.push(
      {
        label: 'Attendance',
        to: '/student/attendance',
        matchPrefixes: ['/student/attendance'],
        icon: CalendarCheck,
        roles: ['STUDENT'],
        section: 'Academics',
      },
      {
        label: 'Academics & CGPA',
        to: '/student/academics',
        matchPrefixes: ['/student/academics'],
        icon: BookOpen,
        roles: ['STUDENT'],
        section: 'Academics',
      }
    );
  } else {
    const attendancePath = isAdmin
      ? '/admin/attendance'
      : isHod
        ? '/hod/attendance'
        : isMentor
          ? '/mentor/attendance'
          : '/faculty/attendance';
    const academicsPath = isAdmin
      ? '/admin/academics'
      : isHod
        ? '/hod/academics'
        : isMentor
          ? '/mentor/academics'
          : '/faculty/academics';

    items.push(
      {
        label: 'Attendance',
        to: attendancePath,
        matchPrefixes: ['/admin/attendance', '/hod/attendance', '/mentor/attendance', '/faculty/attendance'],
        icon: CalendarCheck,
        roles: ['FACULTY', 'MENTOR', 'HOD', 'ADMIN'],
        section: 'Academics',
      },
      {
        label: 'Academics & Marks',
        to: academicsPath,
        matchPrefixes: ['/admin/academics', '/hod/academics', '/mentor/academics', '/faculty/academics'],
        icon: BookOpen,
        roles: ['FACULTY', 'MENTOR', 'HOD', 'ADMIN'],
        section: 'Academics',
      }
    );
  }

  // OD & Services (Phase 4)
  if (isStudent) {
    items.push(
      {
        label: 'Online Duty (OD)',
        to: '/student/od',
        matchPrefixes: ['/student/od'],
        icon: ClipboardCheck,
        roles: ['STUDENT'],
        section: 'OD & Services',
      },
      {
        label: 'Services & Portfolio',
        to: '/student/services',
        matchPrefixes: ['/student/services'],
        icon: Award,
        roles: ['STUDENT'],
        section: 'OD & Services',
      }
    );
  } else {
    const odPath = isAdmin ? '/admin/od' : isHod ? '/hod/od' : isMentor ? '/mentor/od' : '/faculty/od';
    items.push({
      label: 'OD Management',
      to: odPath,
      matchPrefixes: ['/admin/od', '/hod/od', '/mentor/od', '/faculty/od', '/od/review'],
      icon: ClipboardCheck,
      roles: ['FACULTY', 'MENTOR', 'HOD', 'ADMIN'],
      section: 'OD & Services',
    });

    if (isAdmin || isHod || isMentor) {
      const svcPath = isAdmin ? '/admin/student-services' : isHod ? '/hod/services' : '/mentor/services';
      items.push({
        label: 'Student Services',
        to: svcPath,
        matchPrefixes: ['/admin/student-services', '/hod/services', '/mentor/services'],
        icon: Award,
        roles: ['MENTOR', 'HOD', 'ADMIN'],
        section: 'OD & Services',
      });
    }
  }

  // Administration & Core Directory (Phase 1 + Phase 5 Admin Insights)
  if (!isStudent) {
    items.push({
      label: 'Students',
      to: '/students',
      matchPrefixes: ['/students'],
      icon: Users,
      roles: ['FACULTY', 'MENTOR', 'HOD', 'ADMIN'],
      section: 'Administration',
    });
  }
  if (isAdmin || isHod || isMentor) {
    items.push(
      {
        label: 'Imports',
        to: '/imports',
        icon: FileSpreadsheet,
        roles: ['MENTOR', 'HOD', 'ADMIN'],
        section: 'Administration',
      },
      {
        label: 'Custom Fields',
        to: '/custom-fields',
        icon: SlidersHorizontal,
        roles: ['MENTOR', 'HOD', 'ADMIN'],
        section: 'Administration',
      }
    );
  }
  if (isAdmin || isHod) {
    items.push(
      {
        label: 'Admin Insights',
        to: '/admin/insights',
        icon: Activity,
        roles: ['HOD', 'ADMIN'],
        section: 'Administration',
      },
      {
        label: 'Academic Structure',
        to: '/administration',
        icon: Building2,
        roles: ['HOD', 'ADMIN'],
        section: 'Administration',
      },
      {
        label: 'Audit Logs',
        to: '/audit-logs',
        icon: ScrollText,
        roles: ['HOD', 'ADMIN'],
        section: 'Administration',
      }
    );
  }

  items.push({
    label: 'Notifications',
    to: '/notifications',
    icon: Bell,
    roles: ['STUDENT', 'FACULTY', 'MENTOR', 'HOD', 'ADMIN'],
    section: 'Administration',
  });

  return items;
}

const ROUTE_TITLES: Record<string, string> = {
  '/admin': 'Admin Overview',
  '/hod': 'HOD Department Overview',
  '/mentor': 'Mentor Workspace',
  '/faculty': 'Faculty Overview',
  '/student': 'Student Portal',
  '/students': 'Student Directory',
  '/imports': 'Excel & CSV Import Engine',
  '/custom-fields': 'Dynamic Custom Fields',
  '/administration': 'Academic Structure & Governance',
  '/audit-logs': 'Audit Trail',
  '/account': 'Account Security',
  '/smart-query': 'AI Smart Query Assistant',
  '/analytics': 'Department Analytics Hub',
  '/placement': 'Placement Readiness & Eligibility',
  '/reports': 'Automated Reports Center',
  '/notifications': 'Notifications & Smart Alerts',
  '/admin/insights': 'Admin Insights & System Health',
  '/student/attendance': 'My Attendance',
  '/student/attendance/scan': 'Scan Attendance QR',
  '/student/attendance/subjects': 'Subject-Wise Attendance',
  '/student/attendance/history': 'Attendance History',
  '/student/attendance/alerts': 'Shortage Alerts',
  '/faculty/attendance': 'Faculty Attendance Sessions',
  '/faculty/attendance/create': 'Start Attendance Session',
  '/mentor/attendance': 'Mentor Attendance Overview',
  '/hod/attendance': 'HOD Attendance Analytics',
  '/admin/attendance': 'Attendance Governance & Policy',
  '/student/academics': 'Academic Performance',
  '/student/academics/sgpa-cgpa': 'SGPA & CGPA Analytics',
  '/student/academics/internal-marks': 'Internal Marks',
  '/student/academics/semester-results': 'Semester Results',
  '/student/academics/discrepancies': 'Mark Discrepancy Requests',
  '/faculty/academics': 'Faculty Academics & Marks',
  '/faculty/academics/internal-marks/entry': 'Manual Internal Marks Entry',
  '/faculty/academics/internal-marks/upload': 'Upload Internal Marks Sheet',
  '/mentor/academics': 'Mentor Academic Monitoring',
  '/hod/academics': 'HOD Academic Oversight',
  '/hod/academics/semester-results/upload': 'Upload Semester Results',
  '/admin/academics': 'Academic Governance & Grade Scales',
  '/student/od': 'Online Duty (OD) Portal',
  '/student/od/apply': 'Apply for Online Duty (OD)',
  '/mentor/od': 'Mentor OD Review Queue',
  '/faculty/od': 'Faculty OD Awareness',
  '/hod/od': 'HOD OD Approval Queue',
  '/admin/od': 'Admin OD Oversight',
  '/admin/od/settings': 'OD Policy & Category Settings',
  '/student/services': 'Student Services & Portfolio',
  '/student/services/requests': 'Department Service Requests',
  '/student/services/internships': 'Internship Records',
  '/student/services/certifications': 'Certifications & Globalisation',
  '/mentor/services': 'Mentor Services & Credential Verification',
  '/hod/services': 'HOD Services & Credential Verification',
  '/admin/student-services': 'Student Services Governance',
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const { data: notifData } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiFetch<{ items: NotificationItem[] }>('/notifications'),
    enabled: Boolean(user),
  });

  const notifications = notifData?.items ?? [];
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const groupedNav = useMemo(() => {
    if (!user) return [];
    const items = buildNavItems(user.roles);
    const order: NavItem['section'][] = [
      'Overview',
      'Intelligence',
      'Academics',
      'OD & Services',
      'Administration',
    ];
    return order
      .map((sec) => ({
        section: sec,
        items: items.filter((i) => i.section === sec),
      }))
      .filter((g) => g.items.length > 0);
  }, [user]);

  const homePath = groupedNav[0]?.items[0]?.to || '/';

  const currentBreadcrumb = useMemo(() => {
    if (ROUTE_TITLES[location.pathname]) return ROUTE_TITLES[location.pathname];
    if (location.pathname.startsWith('/students/')) return 'Student Profile';
    if (location.pathname.startsWith('/faculty/attendance/sessions/')) return 'Live Attendance Session';
    if (location.pathname.startsWith('/student/od/')) return 'OD Application Detail';
    if (location.pathname.startsWith('/od/review/')) return 'OD Review & Decision';
    return 'Workspace';
  }, [location.pathname]);

  const handleMarkRead = async (id: string) => {
    await apiFetch(`/notifications/${id}/read`, { method: 'PATCH' });
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  const handleMarkAllRead = async () => {
    await apiFetch('/notifications/read-all', { method: 'PATCH' });
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const primaryAction = useMemo(() => {
    if (!user) return null;
    if (hasAnyRole(user.roles, ['ADMIN', 'HOD', 'MENTOR'])) {
      return { label: 'Ask Smart Query', to: '/smart-query' };
    }
    if (hasAnyRole(user.roles, ['FACULTY'])) {
      return { label: 'Start QR Session', to: '/faculty/attendance/create' };
    }
    return { label: 'Scan Attendance QR', to: '/student/attendance/scan' };
  }, [user]);

  const isNavActive = (item: NavItem) => {
    if (location.pathname === item.to) return true;
    if (item.matchPrefixes) {
      return item.matchPrefixes.some((p) => location.pathname === p || location.pathname.startsWith(`${p}/`));
    }
    return false;
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      <div className="h-16 px-6 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
        <Link
          to={homePath}
          className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap"
          onClick={() => setMobileOpen(false)}
        >
          StudSRM
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-2 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800/80">
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
          CSE Department · {user?.primaryRole}
        </p>
        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate mt-0.5">
          {user?.fullName || user?.email}
        </p>
        <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
          {user?.email}
        </p>
      </div>

      <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {groupedNav.map((group) => (
          <div key={group.section}>
            <p className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {group.section}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = isNavActive(item);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1">
        <Link
          to="/account"
          onClick={() => setMobileOpen(false)}
          className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 transition-colors"
        >
          <Settings className="w-4 h-4 shrink-0" />
          <span>Settings</span>
        </Link>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-slate-600 hover:bg-rose-50 hover:text-rose-700 dark:text-slate-300 dark:hover:bg-rose-500/10 dark:hover:text-rose-400 transition-colors"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Sign out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <div className="relative w-72 max-w-[85vw] h-full z-10">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm min-w-0">
              <span className="text-slate-500 dark:text-slate-400 hidden sm:inline whitespace-nowrap">
                CSE Department
              </span>
              <ChevronRight className="w-4 h-4 text-slate-400 hidden sm:inline shrink-0" />
              <span className="font-semibold text-slate-900 dark:text-white truncate">
                {currentBreadcrumb}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {primaryAction && (
              <Link
                to={primaryAction.to}
                className="hidden sm:inline-flex items-center px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white transition-colors whitespace-nowrap shrink-0"
              >
                {primaryAction.label}
              </Link>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                aria-label={`Notifications (${unreadCount} unread)`}
                className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-indigo-600 text-white text-[10px] font-mono font-semibold flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg z-40">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Notifications
                    </h2>
                    <div className="flex items-center gap-3">
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={handleMarkAllRead}
                          className="text-xs font-medium text-indigo-700 dark:text-indigo-400 hover:underline"
                        >
                          Mark all read
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        aria-label="Close notifications"
                        className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {notifications.length === 0 ? (
                      <p className="p-4 text-sm text-slate-500 dark:text-slate-400">
                        No notifications right now.
                      </p>
                    ) : (
                      notifications.slice(0, 8).map((n) => (
                        <div
                          key={n.id}
                          className={`p-4 text-sm ${
                            n.isRead ? 'opacity-70' : 'bg-indigo-50/40 dark:bg-indigo-500/5'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-medium text-slate-900 dark:text-slate-100">
                              {n.title}
                            </p>
                            {!n.isRead && (
                              <button
                                type="button"
                                onClick={() => handleMarkRead(n.id)}
                                className="text-xs font-medium text-indigo-700 dark:text-indigo-400 hover:underline whitespace-nowrap"
                              >
                                Mark read
                              </button>
                            )}
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                            {n.message}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 text-right">
                    <Link
                      to="/notifications"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline"
                    >
                      View all notifications
                    </Link>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
