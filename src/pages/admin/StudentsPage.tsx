import { useEffect, useState, type FormEvent } from 'react';
import { Layers, Plus, Search, Shield, UserCheck, UserX, Users } from 'lucide-react';
import { invokeEdgeFunction, supabase } from '../../lib/supabase';
import type { ClassGroup, Profile } from '../../types/database';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { EmptyState, ErrorBanner, LoadingSpinner } from '../../components/ui/StateViews';

interface StudentRow extends Profile {
  enrolledClasses: { id: string; name: string }[];
}

export function StudentsPage() {
  const [users, setUsers] = useState<StudentRow[]>([]);
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'student' | 'admin'>('student');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create User Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newRole, setNewRole] = useState<'student' | 'admin'>('student');
  const [newClassIds, setNewClassIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  // Assign Classes Modal
  const [assignUser, setAssignUser] = useState<StudentRow | null>(null);
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [profilesRes, classesRes, enrollmentsRes] = await Promise.all([
        supabase.from('profiles').select('*').order('created_at', { ascending: false }),
        supabase.from('classes').select('*').order('name'),
        supabase.from('student_classes').select('student_id, class_id, classes(id, name)'),
      ]);

      if (profilesRes.error) throw profilesRes.error;
      if (classesRes.error) throw classesRes.error;
      if (enrollmentsRes.error) throw enrollmentsRes.error;

      const enrollMap = new Map<string, { id: string; name: string }[]>();
      for (const e of enrollmentsRes.data ?? []) {
        const cls = Array.isArray(e.classes) ? e.classes[0] : e.classes;
        if (!cls) continue;
        const list = enrollMap.get(e.student_id) ?? [];
        list.push({ id: cls.id, name: cls.name });
        enrollMap.set(e.student_id, list);
      }

      setClasses((classesRes.data as ClassGroup[]) ?? []);
      setUsers(
        ((profilesRes.data as Profile[]) ?? []).map((p) => ({
          ...p,
          enrolledClasses: enrollMap.get(p.id) ?? [],
        })),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load student directory.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await invokeEdgeFunction('admin-manage-users', {
        action: 'create_user',
        email: newEmail,
        password: newPassword,
        fullName: newFullName,
        studentCode: newCode || null,
        role: newRole,
        classIds: newRole === 'student' ? newClassIds : [],
      });
      setCreateOpen(false);
      setNewEmail('');
      setNewPassword('');
      setNewFullName('');
      setNewCode('');
      setNewClassIds([]);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create account.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (u: StudentRow) => {
    setError(null);
    try {
      await invokeEdgeFunction('admin-manage-users', {
        action: 'toggle_active',
        userId: u.id,
        isActive: !u.is_active,
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status.');
    }
  };

  const openAssignModal = (u: StudentRow) => {
    setAssignUser(u);
    setSelectedClassIds(u.enrolledClasses.map((c) => c.id));
  };

  const handleSaveClasses = async () => {
    if (!assignUser) return;
    setSaving(true);
    setError(null);
    try {
      await supabase.from('student_classes').delete().eq('student_id', assignUser.id);
      if (selectedClassIds.length > 0) {
        const { error: insErr } = await supabase.from('student_classes').insert(
          selectedClassIds.map((cid) => ({
            student_id: assignUser.id,
            class_id: cid,
          })),
        );
        if (insErr) throw insErr;
      }
      setAssignUser(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update class enrollments.');
    } finally {
      setSaving(false);
    }
  };

  const filtered = users.filter((u) => {
    if (roleFilter !== 'all' && u.role !== roleFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      u.full_name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      (u.student_code ?? '').toLowerCase().includes(q)
    );
  });

  if (loading) return <LoadingSpinner label="Loading students..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Students & Users</h1>
          <p className="text-sm text-slate-500">
            Manage student registrations, class enrollments, and tutor accounts.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-navy-800"
        >
          <Plus className="h-4 w-4" />
          Provision User
        </button>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadData} />}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, email, or student code..."
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-10 pr-4 text-sm outline-none focus:border-royal-600"
          />
        </div>
        <div className="flex items-center gap-2">
          {(['student', 'admin', 'all'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRoleFilter(r)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize ${
                roleFilter === r
                  ? 'bg-navy-900 text-white'
                  : 'border border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {r === 'all' ? 'All Users' : `${r}s`}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title="No matching users"
          description="Provision a student or tutor account, or adjust your search filters."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Name & Email</th>
                  <th className="px-5 py-3.5 font-semibold">Code</th>
                  <th className="px-5 py-3.5 font-semibold">Role</th>
                  <th className="px-5 py-3.5 font-semibold">Classes</th>
                  <th className="px-5 py-3.5 font-semibold">Status</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-slate-900">{u.full_name}</p>
                      <p className="text-xs text-slate-500">{u.email}</p>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-600">
                      {u.student_code ?? '—'}
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge variant={u.role === 'admin' ? 'navy' : 'royal'}>
                        {u.role === 'admin' && <Shield className="h-3 w-3" />}
                        {u.role === 'admin' ? 'Admin / Tutor' : 'Student'}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5">
                      {u.role === 'admin' ? (
                        <span className="text-xs text-slate-400">All classes</span>
                      ) : u.enrolledClasses.length === 0 ? (
                        <span className="text-xs text-amber-600">Unassigned</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {u.enrolledClasses.map((c) => (
                            <Badge key={c.id} variant="neutral">
                              {c.name}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge variant={u.is_active ? 'success' : 'danger'}>
                        {u.is_active ? 'Active' : 'Suspended'}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        {u.role === 'student' && (
                          <button
                            type="button"
                            onClick={() => openAssignModal(u)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <Layers className="h-3.5 w-3.5" />
                            Classes
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleToggleActive(u)}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                            u.is_active
                              ? 'border-red-200 text-red-700 hover:bg-red-50'
                              : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                          }`}
                        >
                          {u.is_active ? (
                            <>
                              <UserX className="h-3.5 w-3.5" /> Suspend
                            </>
                          ) : (
                            <>
                              <UserCheck className="h-3.5 w-3.5" /> Activate
                            </>
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Provision User Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Provision New Account"
        subtitle="Create a verified student or tutor/administrator account."
      >
        <form onSubmit={handleCreateUser} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700">Full Name</label>
            <input
              type="text"
              required
              value={newFullName}
              onChange={(e) => setNewFullName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700">Role</label>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as 'student' | 'admin')}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              >
                <option value="student">Student</option>
                <option value="admin">Administrator / Tutor</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Student Code</label>
              <input
                type="text"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="EP-2026-014"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Email</label>
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Temporary Password</label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>

          {newRole === 'student' && classes.length > 0 && (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                Enroll in Classes
              </label>
              <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 p-3">
                {classes.map((cls) => (
                  <label key={cls.id} className="flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={newClassIds.includes(cls.id)}
                      onChange={(e) => {
                        setNewClassIds((prev) =>
                          e.target.checked
                            ? [...prev, cls.id]
                            : prev.filter((id) => id !== cls.id),
                        );
                      }}
                    />
                    <span>{cls.name}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
            >
              {saving ? 'Provisioning...' : 'Create Account'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Assign Classes Modal */}
      <Modal
        open={Boolean(assignUser)}
        onClose={() => setAssignUser(null)}
        title={`Class Enrollment — ${assignUser?.full_name ?? ''}`}
        subtitle="Select which tutorial classes this student belongs to."
      >
        <div className="space-y-2 max-h-64 overflow-y-auto">
          {classes.length === 0 ? (
            <p className="text-sm text-slate-500">No classes created yet. Create a class first.</p>
          ) : (
            classes.map((c) => (
              <label
                key={c.id}
                className="flex items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm hover:bg-slate-50 cursor-pointer"
              >
                <div>
                  <span className="font-semibold text-slate-800">{c.name}</span>
                  <span className="ml-2 text-xs text-slate-400">{c.academic_year}</span>
                </div>
                <input
                  type="checkbox"
                  checked={selectedClassIds.includes(c.id)}
                  onChange={(e) => {
                    setSelectedClassIds((prev) =>
                      e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id),
                    );
                  }}
                />
              </label>
            ))
          )}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setAssignUser(null)}
            className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveClasses}
            className="rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Enrollments'}
          </button>
        </div>
      </Modal>
    </div>
  );
}
