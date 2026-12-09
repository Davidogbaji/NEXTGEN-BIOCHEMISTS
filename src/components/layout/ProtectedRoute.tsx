import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import type { UserRole } from '../../types/database';
import { LoadingSpinner } from '../ui/StateViews';

export function ProtectedRoute({
  allowedRoles,
  children,
}: {
  allowedRoles?: UserRole[];
  children: ReactNode;
}) {
  const { user, profile, role, loading, configured, profileError, refreshProfile, signOut } =
    useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <LoadingSpinner label="Verifying your NEXTGEN BIOCHEMISTS session..." />
      </div>
    );
  }

  if (!configured) {
    return <Navigate to="/login" replace />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!profile) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
        <div className="max-w-lg w-full rounded-2xl border border-amber-200 bg-white p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2.5 text-amber-700">
            <AlertTriangle className="h-6 w-6 shrink-0" />
            <h2 className="text-lg font-bold text-slate-900">User Profile Not Ready</h2>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            You are signed in as <strong>{user.email}</strong>, but your profile record in{' '}
            <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">public.profiles</code>{' '}
            could not be loaded.
          </p>
          {profileError && (
            <p className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-mono text-red-700">
              {profileError}
            </p>
          )}
          <p className="text-xs text-slate-500 leading-relaxed">
            Make sure you have executed{' '}
            <code className="font-mono">0001_initial_schema.sql</code>,{' '}
            <code className="font-mono">0002_rls_and_security.sql</code>, and{' '}
            <code className="font-mono">0003_profile_backfill_and_grants.sql</code> in your Supabase SQL Editor.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <button
              type="button"
              onClick={() => refreshProfile()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800"
            >
              <RefreshCw className="h-4 w-4" />
              Retry Profile Load
            </button>
            <button
              type="button"
              onClick={() => signOut()}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!profile.is_active) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
        <div className="max-w-md rounded-2xl border border-red-200 bg-white p-6 text-center shadow-sm">
          <h2 className="text-lg font-bold text-red-700">Account Suspended</h2>
          <p className="mt-2 text-sm text-slate-600">
            Your account has been deactivated by an administrator. Please contact Nextgen Biochemists.
          </p>
          <button
            type="button"
            onClick={() => signOut()}
            className="mt-5 rounded-lg bg-navy-900 px-4 py-2 text-sm font-semibold text-white"
          >
            Return to Login
          </button>
        </div>
      </div>
    );
  }

  if (allowedRoles && role && !allowedRoles.includes(role)) {
    return <Navigate to={role === 'admin' ? '/admin' : '/student'} replace />;
  }

  return <>{children}</>;
}
