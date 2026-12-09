import { useEffect, useState, type FormEvent } from 'react';
import { Edit2, Layers, Plus, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import type { ClassGroup } from '../../types/database';
import { ConfirmDialog, Modal } from '../../components/ui/Modal';
import { EmptyState, ErrorBanner, LoadingSpinner } from '../../components/ui/StateViews';
import { useAuth } from '../../contexts/AuthContext';

export function ClassesPage() {
  const { user } = useAuth();
  const [classes, setClasses] = useState<(ClassGroup & { studentCount: number })[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ClassGroup | null>(null);
  const [name, setName] = useState('');
  const [academicYear, setAcademicYear] = useState('2026/2027');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ClassGroup | null>(null);

  const loadClasses = async () => {
    setLoading(true);
    setError(null);
    try {
      const [clsRes, enrollRes] = await Promise.all([
        supabase.from('classes').select('*').order('name'),
        supabase.from('student_classes').select('class_id'),
      ]);
      if (clsRes.error) throw clsRes.error;
      if (enrollRes.error) throw enrollRes.error;

      const counts = new Map<string, number>();
      for (const r of enrollRes.data ?? []) {
        counts.set(r.class_id, (counts.get(r.class_id) ?? 0) + 1);
      }

      setClasses(
        ((clsRes.data as ClassGroup[]) ?? []).map((c) => ({
          ...c,
          studentCount: counts.get(c.id) ?? 0,
        })),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load classes.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadClasses();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setAcademicYear('2026/2027');
    setDescription('');
    setModalOpen(true);
  };

  const openEdit = (c: ClassGroup) => {
    setEditing(c);
    setName(c.name);
    setAcademicYear(c.academic_year);
    setDescription(c.description);
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (editing) {
        const { error: err } = await supabase
          .from('classes')
          .update({ name: name.trim(), academic_year: academicYear.trim(), description })
          .eq('id', editing.id);
        if (err) throw err;
      } else {
        const { error: err } = await supabase.from('classes').insert({
          name: name.trim(),
          academic_year: academicYear.trim(),
          description,
          created_by: user?.id ?? null,
        });
        if (err) throw err;
      }
      setModalOpen(false);
      await loadClasses();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save class.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      const { error: err } = await supabase.from('classes').delete().eq('id', deleteTarget.id);
      if (err) throw err;
      setDeleteTarget(null);
      await loadClasses();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete class.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingSpinner label="Loading classes..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Classes & Cohorts</h1>
          <p className="text-sm text-slate-500">Organize tutorial cohorts and assign examinations to classes.</p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-navy-800"
        >
          <Plus className="h-4 w-4" />
          New Class
        </button>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadClasses} />}

      {classes.length === 0 ? (
        <EmptyState
          icon={<Layers className="h-6 w-6" />}
          title="No classes configured"
          description="Create your first tutorial class or cohort to organize students and exams."
          action={
            <button
              type="button"
              onClick={openCreate}
              className="rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white"
            >
              Create Class
            </button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {classes.map((c) => (
            <div
              key={c.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">{c.name}</h3>
                    <p className="text-xs font-medium text-royal-600">{c.academic_year}</p>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                    {c.studentCount} students
                  </span>
                </div>
                <p className="mt-3 text-sm text-slate-500 line-clamp-2">
                  {c.description || 'No description provided.'}
                </p>
              </div>
              <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => openEdit(c)}
                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  <Edit2 className="h-3.5 w-3.5" /> Edit
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(c)}
                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Class' : 'Create Class'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700">Class Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. SS3 Science A"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Academic Year</label>
            <input
              type="text"
              required
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Description</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white"
            >
              {saving ? 'Saving...' : 'Save Class'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete Class"
        message={`Are you sure you want to delete "${deleteTarget?.name}"? Student enrollment links for this class will be removed.`}
        confirmLabel="Delete Class"
        variant="danger"
        loading={saving}
      />
    </div>
  );
}
