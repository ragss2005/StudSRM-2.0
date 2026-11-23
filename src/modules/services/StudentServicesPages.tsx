import React, { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Award,
  Briefcase,
  CheckCircle2,
  Download,
  FileCheck2,
  Globe,
  Plus,
  Send,
} from 'lucide-react';
import { apiFetch, downloadAuthenticatedFile } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { hasAnyRole } from '../../utils/rbac';
import { StatusText } from '../../components/StatusText';

interface ServiceCategory {
  id: string;
  categoryName: string;
  categoryCode: string;
  description: string | null;
  isActive: boolean;
}

interface ServiceRequestItem {
  id: string;
  registerNumber?: string;
  studentName?: string;
  sectionName?: string;
  title: string;
  description: string;
  status: string;
  categoryName: string;
  reviewerRemarks: string | null;
  createdAt: string;
}

interface InternshipItem {
  id: string;
  registerNumber?: string;
  studentName?: string;
  organization: string;
  internshipTitle: string;
  internshipType: string;
  mode: string;
  startDate: string;
  endDate: string;
  duration: string;
  domain: string;
  role: string;
  verificationStatus: string;
  verificationRemarks: string | null;
}

interface CertificationItem {
  id: string;
  registerNumber?: string;
  studentName?: string;
  certificateName: string;
  issuingOrganization: string;
  category: string;
  issueDate: string;
  credentialId: string | null;
  verificationUrl: string | null;
  verificationStatus: string;
  verificationRemarks: string | null;
}

// ---------------------------------------------------------------------------
// 1. STUDENT SERVICES HUB (REQUESTS + INTERNSHIPS + CERTIFICATIONS)
// ---------------------------------------------------------------------------

export function StudentServicesHubPage() {
  const location = useLocation();
  const queryClient = useQueryClient();

  const initialTab = location.pathname.includes('internships')
    ? 'internships'
    : location.pathname.includes('certifications')
      ? 'certifications'
      : 'requests';

  const [tab, setTab] = useState<'requests' | 'internships' | 'certifications'>(initialTab);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['student-services', 'overview'],
    queryFn: () =>
      apiFetch<{
        categories: ServiceCategory[];
        metrics: {
          serviceRequestsCount?: number;
          openServiceRequests?: number;
          internshipsCount?: number;
          verifiedInternships?: number;
          certificationsCount?: number;
          verifiedCertifications?: number;
        };
        requests: ServiceRequestItem[];
        internships: InternshipItem[];
        certifications: CertificationItem[];
      }>('/student-services/overview'),
  });

  // Service Request state
  const [catId, setCatId] = useState('');
  const [reqTitle, setReqTitle] = useState('');
  const [reqDesc, setReqDesc] = useState('');

  // Internship state
  const [org, setOrg] = useState('');
  const [intTitle, setIntTitle] = useState('');
  const [intType, setIntType] = useState<'SUMMER' | 'WINTER' | 'INDUSTRIAL' | 'RESEARCH' | 'VIRTUAL'>('SUMMER');
  const [mode, setMode] = useState<'ONSITE' | 'REMOTE' | 'HYBRID'>('HYBRID');
  const [startDate, setStartDate] = useState('2026-05-15');
  const [endDate, setEndDate] = useState('2026-07-15');
  const [duration, setDuration] = useState('8 Weeks');
  const [domain, setDomain] = useState('');
  const [role, setRole] = useState('');

  // Certification state
  const [certName, setCertName] = useState('');
  const [issuer, setIssuer] = useState('');
  const [certCategory, setCertCategory] = useState<'TECHNICAL' | 'GLOBALISATION' | 'CLOUD' | 'AI_ML' | 'WORKSHOP' | 'OTHER'>('GLOBALISATION');
  const [issueDate, setIssueDate] = useState(new Date().toISOString().slice(0, 10));
  const [credentialId, setCredentialId] = useState('');
  const [verificationUrl, setVerificationUrl] = useState('');

  const createRequestMutation = useMutation({
    mutationFn: () =>
      apiFetch('/student-services/requests', {
        method: 'POST',
        body: JSON.stringify({
          serviceCategoryId: catId || data?.categories[0]?.id,
          title: reqTitle,
          description: reqDesc,
        }),
      }),
    onSuccess: () => {
      setMsg({ type: 'ok', text: 'Service request submitted for Mentor / Department review.' });
      setReqTitle('');
      setReqDesc('');
      queryClient.invalidateQueries({ queryKey: ['student-services', 'overview'] });
    },
    onError: (e: Error) => setMsg({ type: 'err', text: e.message }),
  });

  const createInternshipMutation = useMutation({
    mutationFn: () =>
      apiFetch('/student-services/internships', {
        method: 'POST',
        body: JSON.stringify({
          organization: org,
          internshipTitle: intTitle,
          internshipType: intType,
          mode,
          startDate,
          endDate,
          duration,
          domain,
          role,
        }),
      }),
    onSuccess: () => {
      setMsg({ type: 'ok', text: 'Internship record submitted for staff verification.' });
      setOrg('');
      setIntTitle('');
      setDomain('');
      setRole('');
      queryClient.invalidateQueries({ queryKey: ['student-services', 'overview'] });
    },
    onError: (e: Error) => setMsg({ type: 'err', text: e.message }),
  });

  const createCertMutation = useMutation({
    mutationFn: () =>
      apiFetch('/student-services/certifications', {
        method: 'POST',
        body: JSON.stringify({
          certificateName: certName,
          issuingOrganization: issuer,
          category: certCategory,
          issueDate,
          credentialId: credentialId || null,
          verificationUrl: verificationUrl || null,
        }),
      }),
    onSuccess: () => {
      setMsg({ type: 'ok', text: 'Certification submitted for verification.' });
      setCertName('');
      setIssuer('');
      setCredentialId('');
      setVerificationUrl('');
      queryClient.invalidateQueries({ queryKey: ['student-services', 'overview'] });
    },
    onError: (e: Error) => setMsg({ type: 'err', text: e.message }),
  });

  if (isLoading) return <div className="p-6 text-sm text-slate-500">Loading Student Services hub...</div>;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
          Student Services · Bonafide &amp; Academic Requests, Internships &amp; Globalisation Certifications
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
          Student Services Hub
        </h1>
      </div>

      {/* Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500">Service Requests</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white mt-1">
            {data?.metrics.serviceRequestsCount ?? 0}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">{data?.metrics.openServiceRequests ?? 0} open</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500">Internships Tracked</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white mt-1">
            {data?.metrics.internshipsCount ?? 0}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">{data?.metrics.verifiedInternships ?? 0} verified</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 col-span-2 lg:col-span-1">
          <p className="text-xs text-slate-500">Technical &amp; Globalisation Certifications</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white mt-1">
            {data?.metrics.certificationsCount ?? 0}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">{data?.metrics.verifiedCertifications ?? 0} verified</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800 pb-3">
        {[
          { key: 'requests', label: 'Service Requests', icon: FileCheck2 },
          { key: 'internships', label: 'Internships', icon: Briefcase },
          { key: 'certifications', label: 'Globalisation & Technical Certifications', icon: Globe },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setTab(t.key as typeof tab);
                setMsg(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                tab === t.key
                  ? 'bg-indigo-700 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {msg && (
        <div
          className={`p-3.5 rounded-xl text-xs flex items-center gap-2 border ${
            msg.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
          }`}
        >
          {msg.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{msg.text}</span>
        </div>
      )}

      {/* TAB 1: SERVICE REQUESTS */}
      {tab === 'requests' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">New Service Request</h2>
            <form
              className="mt-4 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                createRequestMutation.mutate();
              }}
            >
              <div>
                <label className="block text-xs font-medium mb-1">Service Category</label>
                <select
                  value={catId || data?.categories[0]?.id || ''}
                  onChange={(e) => setCatId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  {(data?.categories ?? []).filter((c) => c.isActive).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.categoryName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Request Subject / Title</label>
                <input
                  required
                  minLength={4}
                  value={reqTitle}
                  onChange={(e) => setReqTitle(e.target.value)}
                  placeholder="e.g. Bonafide Certificate for Internship Visa"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Details &amp; Purpose</label>
                <textarea
                  required
                  minLength={10}
                  rows={4}
                  value={reqDesc}
                  onChange={(e) => setReqDesc(e.target.value)}
                  placeholder="Provide specific details, addressing requirements, or deadline..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={createRequestMutation.isPending}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
              >
                <Send className="w-3.5 h-3.5" />
                Submit Request
              </button>
            </form>
          </section>

          <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                My Service Requests ({(data?.requests ?? []).length})
              </h2>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {(data?.requests ?? []).length === 0 ? (
                <p className="p-6 text-sm text-slate-500">No service requests submitted yet.</p>
              ) : (
                (data?.requests ?? []).map((r) => (
                  <div key={r.id} className="p-5 space-y-1.5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">{r.title}</p>
                        <p className="text-xs text-slate-500">
                          {r.categoryName} · {new Date(r.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                      <StatusText status={r.status} />
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{r.description}</p>
                    {r.reviewerRemarks && (
                      <p className="text-xs text-indigo-700 dark:text-indigo-400">
                        Reviewer Remarks: {r.reviewerRemarks}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: INTERNSHIPS */}
      {tab === 'internships' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Submit Internship Record</h2>
            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                createInternshipMutation.mutate();
              }}
            >
              <div>
                <label className="block text-xs font-medium mb-1">Organization / Company</label>
                <input
                  required
                  value={org}
                  onChange={(e) => setOrg(e.target.value)}
                  placeholder="e.g. Zoho Corporation / Microsoft Research"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Internship Title</label>
                <input
                  required
                  value={intTitle}
                  onChange={(e) => setIntTitle(e.target.value)}
                  placeholder="e.g. Cloud Engineering Summer Intern"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Type</label>
                  <select
                    value={intType}
                    onChange={(e) => setIntType(e.target.value as typeof intType)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    <option value="SUMMER">Summer</option>
                    <option value="WINTER">Winter</option>
                    <option value="INDUSTRIAL">Industrial</option>
                    <option value="RESEARCH">Research</option>
                    <option value="VIRTUAL">Virtual</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Mode</label>
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as typeof mode)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    <option value="HYBRID">Hybrid</option>
                    <option value="ONSITE">Onsite</option>
                    <option value="REMOTE">Remote</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Start Date</label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">End Date</label>
                  <input
                    type="date"
                    required
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Duration</label>
                  <input
                    required
                    value={duration}
                    onChange={(e) => setDuration(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Domain</label>
                  <input
                    required
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    placeholder="Distributed Systems"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Role</label>
                  <input
                    required
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    placeholder="SDE Intern"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={createInternshipMutation.isPending}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                Submit for Verification
              </button>
            </form>
          </section>

          <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Tracked Internships ({(data?.internships ?? []).length})
              </h2>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {(data?.internships ?? []).length === 0 ? (
                <p className="p-6 text-sm text-slate-500">No internships logged yet.</p>
              ) : (
                (data?.internships ?? []).map((i) => (
                  <div key={i.id} className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        {i.internshipTitle} — {i.organization}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {i.internshipType} · {i.mode} · {i.domain} ·{' '}
                        <span className="font-mono">
                          {i.startDate} to {i.endDate} ({i.duration})
                        </span>
                      </p>
                      {i.verificationRemarks && (
                        <p className="text-xs text-indigo-700 dark:text-indigo-400 mt-1">
                          Verification Remarks: {i.verificationRemarks}
                        </p>
                      )}
                    </div>
                    <StatusText status={i.verificationStatus} />
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: GLOBALISATION & TECHNICAL CERTIFICATIONS */}
      {tab === 'certifications' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Add Certification / Globalisation Credential
            </h2>
            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                createCertMutation.mutate();
              }}
            >
              <div>
                <label className="block text-xs font-medium mb-1">Certificate Name</label>
                <input
                  required
                  value={certName}
                  onChange={(e) => setCertName(e.target.value)}
                  placeholder="e.g. AWS Solutions Architect / Coursera Globalisation Track"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Issuing Organization</label>
                <input
                  required
                  value={issuer}
                  onChange={(e) => setIssuer(e.target.value)}
                  placeholder="e.g. Google Cloud / AWS / NPTEL / University Partner"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Category</label>
                  <select
                    value={certCategory}
                    onChange={(e) => setCertCategory(e.target.value as typeof certCategory)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    <option value="GLOBALISATION">Globalisation Certification</option>
                    <option value="TECHNICAL">Technical Certification</option>
                    <option value="CLOUD">Cloud &amp; DevOps</option>
                    <option value="AI_ML">AI &amp; Machine Learning</option>
                    <option value="WORKSHOP">Workshop / Bootcamp</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Issue Date</label>
                  <input
                    type="date"
                    required
                    value={issueDate}
                    onChange={(e) => setIssueDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Credential ID (Optional)</label>
                  <input
                    value={credentialId}
                    onChange={(e) => setCredentialId(e.target.value)}
                    placeholder="e.g. GCP-ACE-2026"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Verification URL (Optional)</label>
                  <input
                    value={verificationUrl}
                    onChange={(e) => setVerificationUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={createCertMutation.isPending}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
              >
                <Award className="w-3.5 h-3.5" />
                Submit Certification
              </button>
            </form>
          </section>

          <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Submitted Certifications ({(data?.certifications ?? []).length})
              </h2>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {(data?.certifications ?? []).length === 0 ? (
                <p className="p-6 text-sm text-slate-500">No certifications submitted yet.</p>
              ) : (
                (data?.certifications ?? []).map((c) => (
                  <div key={c.id} className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">{c.certificateName}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {c.issuingOrganization} · <span className="font-mono">{c.category}</span> · Issued{' '}
                        <span className="font-mono">{c.issueDate}</span>
                        {c.credentialId ? ` · ID: ${c.credentialId}` : ''}
                      </p>
                      {c.verificationRemarks && (
                        <p className="text-xs text-indigo-700 dark:text-indigo-400 mt-1">
                          Verification Note: {c.verificationRemarks}
                        </p>
                      )}
                    </div>
                    <StatusText status={c.verificationStatus} />
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. STAFF SERVICES VERIFICATION CONSOLE (MENTOR / HOD / ADMIN)
// ---------------------------------------------------------------------------

export function StaffServicesVerificationPage() {
  const { user } = useAuth();
  const isAdmin = Boolean(user && hasAnyRole(user.roles, ['ADMIN']));
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'requests' | 'internships' | 'certifications' | 'categories'>('requests');
  const [remarkNote, setRemarkNote] = useState('');
  const [catName, setCatName] = useState('');
  const [catCode, setCatCode] = useState('');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['student-services', 'staff-overview'],
    queryFn: () =>
      apiFetch<{
        categories: ServiceCategory[];
        metrics: {
          totalServiceRequests?: number;
          pendingServiceRequests?: number;
          totalInternships?: number;
          pendingInternships?: number;
          totalCertifications?: number;
          pendingCertifications?: number;
        };
        requests: ServiceRequestItem[];
        internships: InternshipItem[];
        certifications: CertificationItem[];
      }>('/student-services/overview'),
  });

  const reviewReqMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch(`/student-services/requests/${id}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ status, reviewerRemarks: remarkNote || `Marked ${status}` }),
      }),
    onSuccess: () => {
      setMsg({ type: 'ok', text: 'Service request status updated.' });
      setRemarkNote('');
      queryClient.invalidateQueries({ queryKey: ['student-services', 'staff-overview'] });
    },
    onError: (e: Error) => setMsg({ type: 'err', text: e.message }),
  });

  const verifyInternshipMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch(`/student-services/internships/${id}/verify`, {
        method: 'POST',
        body: JSON.stringify({ status, remarks: remarkNote || `Internship ${status}` }),
      }),
    onSuccess: () => {
      setMsg({ type: 'ok', text: 'Internship verification recorded.' });
      setRemarkNote('');
      queryClient.invalidateQueries({ queryKey: ['student-services', 'staff-overview'] });
    },
    onError: (e: Error) => setMsg({ type: 'err', text: e.message }),
  });

  const verifyCertMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch(`/student-services/certifications/${id}/verify`, {
        method: 'POST',
        body: JSON.stringify({ status, remarks: remarkNote || `Certification ${status}` }),
      }),
    onSuccess: () => {
      setMsg({ type: 'ok', text: 'Certification verification recorded.' });
      setRemarkNote('');
      queryClient.invalidateQueries({ queryKey: ['student-services', 'staff-overview'] });
    },
    onError: (e: Error) => setMsg({ type: 'err', text: e.message }),
  });

  const addCatMutation = useMutation({
    mutationFn: () =>
      apiFetch('/student-services/categories', {
        method: 'POST',
        body: JSON.stringify({ categoryName: catName, categoryCode: catCode }),
      }),
    onSuccess: () => {
      setMsg({ type: 'ok', text: `Created service category ${catName}.` });
      setCatName('');
      setCatCode('');
      queryClient.invalidateQueries({ queryKey: ['student-services', 'staff-overview'] });
    },
    onError: (e: Error) => setMsg({ type: 'err', text: e.message }),
  });

  if (isLoading) return <div className="p-6 text-sm text-slate-500">Loading Student Services verification console...</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Student Services Verification · Internships, Globalisation Certifications &amp; Requests
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            Student Services Verification Console
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() =>
              downloadAuthenticatedFile('/student-services/reports?type=internships&format=xlsx', 'studsrm-internships.xlsx')
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5" />
            Export Internships
          </button>
          <button
            type="button"
            onClick={() =>
              downloadAuthenticatedFile('/student-services/reports?type=certifications&format=xlsx', 'studsrm-certifications.xlsx')
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5" />
            Export Certifications
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500">Service Requests (Pending / Total)</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white mt-1">
            {data?.metrics.pendingServiceRequests ?? 0} / {data?.metrics.totalServiceRequests ?? 0}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500">Internships (Pending / Total)</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white mt-1">
            {data?.metrics.pendingInternships ?? 0} / {data?.metrics.totalInternships ?? 0}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 col-span-2 lg:col-span-1">
          <p className="text-xs text-slate-500">Certifications (Pending / Total)</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white mt-1">
            {data?.metrics.pendingCertifications ?? 0} / {data?.metrics.totalCertifications ?? 0}
          </p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div className="flex flex-wrap gap-1">
          {(['requests', 'internships', 'certifications', ...(isAdmin ? ['categories'] : [])] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t as typeof tab)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold capitalize ${
                tab === t
                  ? 'bg-indigo-700 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <input
          value={remarkNote}
          onChange={(e) => setRemarkNote(e.target.value)}
          placeholder="Optional verification note applied to next action..."
          className="w-full sm:w-80 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
        />
      </div>

      {msg && (
        <div
          className={`p-3 rounded-xl text-xs border ${
            msg.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
          }`}
        >
          {msg.text}
        </div>
      )}

      {tab === 'requests' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
          {(data?.requests ?? []).length === 0 ? (
            <p className="p-6 text-sm text-slate-500">No service requests in scope.</p>
          ) : (
            (data?.requests ?? []).map((r) => (
              <div key={r.id} className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {r.title} · <span className="font-mono text-xs text-slate-500">{r.registerNumber}</span> ({r.studentName})
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {r.categoryName} · {r.description}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <StatusText status={r.status} />
                  {!['COMPLETED', 'REJECTED'].includes(r.status) && (
                    <>
                      <button
                        type="button"
                        onClick={() => reviewReqMutation.mutate({ id: r.id, status: 'APPROVED' })}
                        className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => reviewReqMutation.mutate({ id: r.id, status: 'COMPLETED' })}
                        className="px-3 py-1.5 rounded-lg bg-indigo-700 text-white text-xs font-semibold"
                      >
                        Complete
                      </button>
                      <button
                        type="button"
                        onClick={() => reviewReqMutation.mutate({ id: r.id, status: 'REJECTED' })}
                        className="px-3 py-1.5 rounded-lg border border-rose-300 text-rose-700 text-xs font-semibold"
                      >
                        Reject
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </section>
      )}

      {tab === 'internships' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
          {(data?.internships ?? []).length === 0 ? (
            <p className="p-6 text-sm text-slate-500">No internships in scope.</p>
          ) : (
            (data?.internships ?? []).map((i) => (
              <div key={i.id} className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {i.internshipTitle} at {i.organization}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {i.studentName} (<span className="font-mono">{i.registerNumber}</span>) · {i.internshipType} · {i.domain} ·{' '}
                    <span className="font-mono">
                      {i.startDate} to {i.endDate}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusText status={i.verificationStatus} />
                  {i.verificationStatus !== 'VERIFIED' && (
                    <button
                      type="button"
                      onClick={() => verifyInternshipMutation.mutate({ id: i.id, status: 'VERIFIED' })}
                      className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold"
                    >
                      Verify
                    </button>
                  )}
                  {i.verificationStatus !== 'REJECTED' && (
                    <button
                      type="button"
                      onClick={() => verifyInternshipMutation.mutate({ id: i.id, status: 'REJECTED' })}
                      className="px-3 py-1.5 rounded-lg border border-rose-300 text-rose-700 text-xs font-semibold"
                    >
                      Reject
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </section>
      )}

      {tab === 'certifications' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
          {(data?.certifications ?? []).length === 0 ? (
            <p className="p-6 text-sm text-slate-500">No certifications in scope.</p>
          ) : (
            (data?.certifications ?? []).map((c) => (
              <div key={c.id} className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">{c.certificateName}</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {c.studentName} (<span className="font-mono">{c.registerNumber}</span>) · {c.issuingOrganization} ·{' '}
                    <span className="font-mono">{c.category}</span> · {c.issueDate}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusText status={c.verificationStatus} />
                  {c.verificationStatus !== 'VERIFIED' && (
                    <button
                      type="button"
                      onClick={() => verifyCertMutation.mutate({ id: c.id, status: 'VERIFIED' })}
                      className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold"
                    >
                      Verify
                    </button>
                  )}
                  {c.verificationStatus !== 'REJECTED' && (
                    <button
                      type="button"
                      onClick={() => verifyCertMutation.mutate({ id: c.id, status: 'REJECTED' })}
                      className="px-3 py-1.5 rounded-lg border border-rose-300 text-rose-700 text-xs font-semibold"
                    >
                      Reject
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </section>
      )}

      {tab === 'categories' && isAdmin && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              addCatMutation.mutate();
            }}
          >
            <input
              required
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="New Service Category Name"
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
            <input
              required
              value={catCode}
              onChange={(e) => setCatCode(e.target.value)}
              placeholder="CATEGORY_CODE"
              className="w-40 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
            />
            <button type="submit" className="px-3.5 py-2 rounded-lg bg-indigo-700 text-white text-xs font-semibold">
              Add Service Category
            </button>
          </form>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {(data?.categories ?? []).map((c) => (
              <div key={c.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs flex items-center justify-between">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white">{c.categoryName}</p>
                  <p className="font-mono text-[11px] text-slate-500">{c.categoryCode}</p>
                </div>
                <StatusText status={c.isActive ? 'ACTIVE' : 'INACTIVE'} />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
