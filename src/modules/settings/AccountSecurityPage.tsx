import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { apiFetch } from '../../services/api';
import { validatePasswordStrength } from '../../utils/rbac';
import { StatusText } from '../../components/StatusText';

export function AccountSecurityPage() {
  const { user } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const strength = validatePasswordStrength(newPassword);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setError(null);
    if (newPassword !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }
    if (!strength.valid) {
      setError(strength.errors.join(' '));
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setMessage(res.message);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Account &amp; Security Settings
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Manage your institutional credentials, role entitlements, and active session protection.
        </p>
      </div>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex items-center gap-2 text-slate-900 dark:text-white">
          <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          <h2 className="text-sm font-semibold">Identity &amp; Session Posture</h2>
        </div>
        <dl className="grid sm:grid-cols-2 gap-4 mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 text-sm">
          <div>
            <dt className="text-xs text-slate-500">Institutional Email</dt>
            <dd className="font-mono text-slate-900 dark:text-slate-100 mt-0.5">{user?.email}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Assigned Roles</dt>
            <dd className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
              {user?.roles.join(' · ')}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Account Status</dt>
            <dd className="mt-0.5">
              <StatusText status={user?.accountStatus} />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Session Storage Strategy</dt>
            <dd className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              In-memory JWT access token + HttpOnly rotating refresh cookie
            </dd>
          </div>
        </dl>
      </section>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Change Password</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Passwords are hashed server-side using scrypt and require uppercase, lowercase, digit, and
          symbol characters.
        </p>

        {message && (
          <div className="mt-4 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-900 dark:text-emerald-200">
            {message}
          </div>
        )}
        {error && (
          <div className="mt-4 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs text-rose-800 dark:text-rose-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4 max-w-md">
          <div>
            <label htmlFor="cur-pw" className="block text-xs font-semibold mb-1">
              Current Password
            </label>
            <input
              id="cur-pw"
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label htmlFor="new-pw" className="block text-xs font-semibold mb-1">
              New Password
            </label>
            <input
              id="new-pw"
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label htmlFor="cnf-pw" className="block text-xs font-semibold mb-1">
              Confirm New Password
            </label>
            <input
              id="cnf-pw"
              type="password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
          >
            {busy ? 'Updating...' : 'Update Password'}
          </button>
        </form>
      </section>
    </div>
  );
}
