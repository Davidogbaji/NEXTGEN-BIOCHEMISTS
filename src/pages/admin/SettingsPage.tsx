import { useEffect, useState, type FormEvent } from 'react';
import { Save, Settings, Shield } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import type { AuditLog, InstitutionSettings } from '../../types/database';
import { ErrorBanner, LoadingSpinner } from '../../components/ui/StateViews';
import { useAuth } from '../../contexts/AuthContext';

export function SettingsPage() {
  const { user } = useAuth();
  const [settings, setSettings] = useState<InstitutionSettings | null>(null);
  const [centreName, setCentreName] = useState('Nextgen Biochemists');
  const [supportEmail, setSupportEmail] = useState('admin@nextgenbiochemists.edu');
  const [defaultStrict, setDefaultStrict] = useState(true);
  const [defaultMaxViolations, setDefaultMaxViolations] = useState('3');
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState(false);

  const loadSettings = async () => {
    setLoading(true);
    setError(null);
    try {
      const [setRes, logRes] = await Promise.all([
        supabase.from('institution_settings').select('*').limit(1).maybeSingle(),
        supabase
          .from('audit_logs')
          .select('*, profiles(full_name, email)')
          .order('created_at', { ascending: false })
          .limit(20),
      ]);
      if (setRes.error) throw setRes.error;
      if (logRes.error) throw logRes.error;

      if (setRes.data) {
        const s = setRes.data as InstitutionSettings;
        setSettings(s);
        setCentreName(s.centre_name);
        setSupportEmail(s.support_email);
        setDefaultStrict(s.default_strict_mode);
        setDefaultMaxViolations(String(s.default_max_violations));
      }
      setAuditLogs((logRes.data as AuditLog[]) ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setSavedBanner(false);
    setError(null);

    const { error: err } = await supabase
      .from('institution_settings')
      .update({
        centre_name: centreName.trim(),
        support_email: supportEmail.trim(),
        default_strict_mode: defaultStrict,
        default_max_violations: Number(defaultMaxViolations),
        updated_by: user?.id ?? null,
      })
      .eq('id', settings.id);

    setSaving(false);
    if (err) setError(err.message);
    else setSavedBanner(true);
  };

  if (loading) return <LoadingSpinner label="Loading settings..." />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Centre Settings & Audit Logs</h1>
        <p className="text-sm text-slate-500">
          Configure tutorial centre branding, default security rules, and review system audit trails.
        </p>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadSettings} />}
      {savedBanner && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
          Institution settings updated successfully.
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleSave}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Settings className="h-5 w-5 text-royal-600" />
            <h2 className="text-base font-bold text-slate-900">Institution & Security Defaults</h2>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Tutorial Centre Name</label>
            <input
              type="text"
              required
              value={centreName}
              onChange={(e) => setCentreName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Support Email</label>
            <input
              type="email"
              required
              value={supportEmail}
              onChange={(e) => setSupportEmail(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 pt-2">
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                checked={defaultStrict}
                onChange={(e) => setDefaultStrict(e.target.checked)}
              />
              Default Strict Lockdown
            </label>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Default Max Violations</label>
              <input
                type="number"
                min="1"
                max="50"
                value={defaultMaxViolations}
                onChange={(e) => setDefaultMaxViolations(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </form>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Shield className="h-5 w-5 text-navy-900" />
            <h2 className="text-base font-bold text-slate-900">Recent Security & Audit Trail</h2>
          </div>

          {auditLogs.length === 0 ? (
            <p className="text-sm text-slate-500">No audit entries recorded yet.</p>
          ) : (
            <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
              {auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs"
                >
                  <div className="flex items-center justify-between font-semibold text-slate-900">
                    <span>{log.action}</span>
                    <span className="text-slate-400">
                      {new Date(log.created_at).toLocaleString()}
                    </span>
                  </div>
                  <p className="mt-0.5 text-slate-600">
                    Actor: {log.profiles?.full_name ?? log.actor_role ?? 'System'} • Resource:{' '}
                    {log.resource_type}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
