import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckSquare,
  Download,
  Edit2,
  FileText,
  Lock,
  PlayCircle,
  Plus,
  ShieldAlert,
  Trash2,
  XCircle,
} from 'lucide-react';
import { buildSebConfigXml, isQuestionAutoGradable } from '../../lib/grading';
import { supabase } from '../../lib/supabase';
import type {
  ClassGroup,
  Exam,
  ExamQuestionLink,
  ExamStatus,
  Question,
  ResultPublicationMode,
  Subject,
  ViolationAction,
} from '../../types/database';
import { Badge } from '../../components/ui/Badge';
import { ConfirmDialog, Modal } from '../../components/ui/Modal';
import { EmptyState, ErrorBanner, LoadingSpinner } from '../../components/ui/StateViews';
import { useAuth } from '../../contexts/AuthContext';

function toLocalInputValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ExaminationsPage() {
  const { user } = useAuth();
  const [exams, setExams] = useState<Exam[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [allQuestions, setAllQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Exam | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Exam | null>(null);

  // Question Builder Modal
  const [builderExam, setBuilderExam] = useState<Exam | null>(null);
  const [assignedLinks, setAssignedLinks] = useState<ExamQuestionLink[]>([]);
  const [selectedAddIds, setSelectedAddIds] = useState<Set<string>>(new Set());
  const [builderSearch, setBuilderSearch] = useState('');
  const [builderSubjectFilter, setBuilderSubjectFilter] = useState('all');

  // Form fields
  const [title, setTitle] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [classId, setClassId] = useState('');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState(
    'Read all instructions carefully. Do not switch tabs or exit fullscreen mode during the examination.',
  );
  const [durationMinutes, setDurationMinutes] = useState('60');
  const [passMark, setPassMark] = useState('50');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [attemptsAllowed, setAttemptsAllowed] = useState('1');
  const [randomizeQuestions, setRandomizeQuestions] = useState(true);
  const [randomizeOptions, setRandomizeOptions] = useState(true);
  const [resultPublication, setResultPublication] = useState<ResultPublicationMode>('immediate');
  const [status, setStatus] = useState<ExamStatus>('draft');

  // Strict Lockdown Security Settings
  const [strictModeEnabled, setStrictModeEnabled] = useState(true);
  const [maxViolations, setMaxViolations] = useState('3');
  const [violationAction, setViolationAction] = useState<ViolationAction>('auto_submit');
  const [requireFullscreen, setRequireFullscreen] = useState(true);
  const [disableCopyPaste, setDisableCopyPaste] = useState(true);
  const [sebEnabled, setSebEnabled] = useState(false);
  const [sebConfigKeyHash, setSebConfigKeyHash] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [exRes, subRes, clsRes, qRes] = await Promise.all([
        supabase
          .from('exams')
          .select('*, subjects(id, code, name), classes(id, name)')
          .order('created_at', { ascending: false }),
        supabase.from('subjects').select('*').order('name'),
        supabase.from('classes').select('*').order('name'),
        supabase.from('questions').select('*, subjects(id, code, name)').order('created_at', { ascending: false }),
      ]);
      if (exRes.error) throw exRes.error;
      if (subRes.error) throw subRes.error;
      if (clsRes.error) throw clsRes.error;
      if (qRes.error) throw qRes.error;

      setExams((exRes.data as Exam[]) ?? []);
      setSubjects((subRes.data as Subject[]) ?? []);
      setClasses((clsRes.data as ClassGroup[]) ?? []);
      setAllQuestions((qRes.data as Question[]) ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load examinations.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreate = () => {
    const now = new Date();
    const inSevenDays = new Date(now.getTime() + 7 * 24 * 60 * 60_000);
    setEditing(null);
    setTitle('');
    setSubjectId(subjects[0]?.id ?? '');
    setClassId('');
    setDescription('');
    setInstructions(
      'Read each question carefully. Ensure a stable internet connection. Your answers are saved automatically.',
    );
    setDurationMinutes('60');
    setPassMark('50');
    setStartTime(toLocalInputValue(now.toISOString()));
    setEndTime(toLocalInputValue(inSevenDays.toISOString()));
    setAttemptsAllowed('1');
    setRandomizeQuestions(true);
    setRandomizeOptions(true);
    setResultPublication('immediate');
    setStatus('draft');
    setStrictModeEnabled(true);
    setMaxViolations('3');
    setViolationAction('auto_submit');
    setRequireFullscreen(true);
    setDisableCopyPaste(true);
    setSebEnabled(false);
    setSebConfigKeyHash('');
    setModalOpen(true);
  };

  const openEdit = (ex: Exam) => {
    setEditing(ex);
    setTitle(ex.title);
    setSubjectId(ex.subject_id);
    setClassId(ex.class_id ?? '');
    setDescription(ex.description);
    setInstructions(ex.instructions);
    setDurationMinutes(String(ex.duration_minutes));
    setPassMark(String(ex.pass_mark));
    setStartTime(toLocalInputValue(ex.start_time));
    setEndTime(toLocalInputValue(ex.end_time));
    setAttemptsAllowed(String(ex.attempts_allowed));
    setRandomizeQuestions(ex.randomize_questions);
    setRandomizeOptions(ex.randomize_options);
    setResultPublication(ex.result_publication);
    setStatus(ex.status);
    setStrictModeEnabled(ex.strict_mode_enabled);
    setMaxViolations(String(ex.max_violations));
    setViolationAction(ex.violation_action);
    setRequireFullscreen(ex.require_fullscreen);
    setDisableCopyPaste(ex.disable_copy_paste);
    setSebEnabled(ex.seb_enabled);
    setSebConfigKeyHash(ex.seb_config_key_hash ?? '');
    setModalOpen(true);
  };

  const handleSaveExam = async (e: FormEvent) => {
    e.preventDefault();
    if (!subjectId) {
      setError('Please create a Subject before creating an examination.');
      return;
    }
    const startIso = new Date(startTime).toISOString();
    const endIso = new Date(endTime).toISOString();
    if (new Date(endIso) <= new Date(startIso)) {
      setError('End date/time must be strictly after Start date/time.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const payload = {
        title: title.trim(),
        subject_id: subjectId,
        class_id: classId || null,
        description: description.trim(),
        instructions: instructions.trim(),
        duration_minutes: Number(durationMinutes),
        pass_mark: Number(passMark),
        start_time: startIso,
        end_time: endIso,
        attempts_allowed: Number(attemptsAllowed),
        randomize_questions: randomizeQuestions,
        randomize_options: randomizeOptions,
        result_publication: resultPublication,
        status,
        strict_mode_enabled: strictModeEnabled,
        max_violations: Number(maxViolations),
        violation_action: violationAction,
        require_fullscreen: requireFullscreen,
        disable_copy_paste: disableCopyPaste,
        seb_enabled: sebEnabled,
        seb_config_key_hash: sebConfigKeyHash.trim() || null,
      };

      if (editing) {
        const { error: err } = await supabase.from('exams').update(payload).eq('id', editing.id);
        if (err) throw err;
      } else {
        const { error: err } = await supabase
          .from('exams')
          .insert({ ...payload, created_by: user?.id ?? null });
        if (err) throw err;
      }

      setModalOpen(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save examination.');
    } finally {
      setSaving(false);
    }
  };

  const updateExamStatus = async (ex: Exam, nextStatus: ExamStatus) => {
    setError(null);
    const { error: err } = await supabase
      .from('exams')
      .update({ status: nextStatus })
      .eq('id', ex.id);
    if (err) {
      setError(err.message);
    } else {
      await loadData();
    }
  };

  const handleDeleteExam = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    const { error: err } = await supabase.from('exams').delete().eq('id', deleteTarget.id);
    setSaving(false);
    if (err) {
      setError(err.message);
    } else {
      setDeleteTarget(null);
      await loadData();
    }
  };

  const openQuestionBuilder = async (ex: Exam) => {
    setBuilderExam(ex);
    setBuilderSearch('');
    setBuilderSubjectFilter(ex.subject_id || 'all');
    const { data, error: err } = await supabase
      .from('exam_questions')
      .select('*, questions(*, subjects(id, code, name))')
      .eq('exam_id', ex.id)
      .order('order_index', { ascending: true });

    if (err) {
      setError(err.message);
      return;
    }
    const links = (data as ExamQuestionLink[]) ?? [];
    setAssignedLinks(links);
    setSelectedAddIds(new Set(links.map((l) => l.question_id)));
  };

  const handleSaveQuestionLinks = async () => {
    if (!builderExam) return;
    setSaving(true);
    setError(null);
    try {
      await supabase.from('exam_questions').delete().eq('exam_id', builderExam.id);
      const ids = Array.from(selectedAddIds);
      if (ids.length > 0) {
        const { error: insErr } = await supabase.from('exam_questions').insert(
          ids.map((qid, index) => ({
            exam_id: builderExam.id,
            question_id: qid,
            order_index: index,
          })),
        );
        if (insErr) throw insErr;
      }
      setBuilderExam(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update exam questions.');
    } finally {
      setSaving(false);
    }
  };

  const downloadSebFile = (ex: Exam) => {
    const startUrl = `${window.location.origin}/student/exams/${ex.id}/start`;
    const xml = buildSebConfigXml({ examTitle: ex.title, startUrl });
    const blob = new Blob([xml], { type: 'application/seb' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${ex.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.seb`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) return <LoadingSpinner label="Loading examinations..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Examinations</h1>
          <p className="text-sm text-slate-500">
            Configure assessments, assign questions, manage strict lockdown settings, and publish exams.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-navy-800"
        >
          <Plus className="h-4 w-4" />
          Create Examination
        </button>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadData} />}

      {exams.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-6 w-6" />}
          title="No examinations created"
          description="Create your first examination, attach questions from the Question Bank, and publish it for your students."
          action={
            <button
              type="button"
              onClick={openCreate}
              className="rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white"
            >
              Create Examination
            </button>
          }
        />
      ) : (
        <div className="grid gap-4">
          {exams.map((ex) => {
            const nowMs = Date.now();
            const startMs = new Date(ex.start_time).getTime();
            const endMs = new Date(ex.end_time).getTime();
            const isTimeLocked = ex.status === 'published' && nowMs < startMs;
            const isLive = ex.status === 'published' && nowMs >= startMs && nowMs < endMs;

            return (
              <div
                key={ex.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-bold text-slate-900">{ex.title}</h3>
                      <Badge
                        variant={
                          ex.status === 'published'
                            ? 'success'
                            : ex.status === 'closed'
                              ? 'danger'
                              : 'warning'
                        }
                      >
                        {ex.status.toUpperCase()}
                      </Badge>
                      {isTimeLocked && (
                        <Badge variant="royal">
                          <Lock className="h-3 w-3" /> Locked Until Exam Time
                        </Badge>
                      )}
                      {isLive && <Badge variant="success">Unlocked &amp; Live</Badge>}
                      {ex.strict_mode_enabled && (
                        <Badge variant="navy">
                          <Lock className="h-3 w-3" /> Lockdown ({ex.max_violations} max)
                        </Badge>
                      )}
                      {ex.seb_enabled && <Badge variant="royal">SEB Required</Badge>}
                    </div>

                  <p className="text-sm text-slate-600">{ex.description || 'No description.'}</p>

                  <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500">
                    <span>
                      <strong>Subject:</strong> {ex.subjects?.name}
                    </span>
                    <span>
                      <strong>Class:</strong> {ex.classes?.name ?? 'All Enrolled'}
                    </span>
                    <span>
                      <strong>Duration:</strong> {ex.duration_minutes} mins
                    </span>
                    <span>
                      <strong>Total Marks:</strong> {ex.total_marks} (Pass: {ex.pass_mark})
                    </span>
                    <span>
                      <strong>Window:</strong> {new Date(ex.start_time).toLocaleString()} —{' '}
                      {new Date(ex.end_time).toLocaleString()}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openQuestionBuilder(ex)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                  >
                    <CheckSquare className="h-3.5 w-3.5" />
                    Questions
                  </button>

                  {ex.seb_enabled && (
                    <button
                      type="button"
                      onClick={() => downloadSebFile(ex)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      .seb Config
                    </button>
                  )}

                  {ex.status !== 'published' && (
                    <button
                      type="button"
                      onClick={() => updateExamStatus(ex, 'published')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <PlayCircle className="h-3.5 w-3.5" />
                      Publish
                    </button>
                  )}

                  {ex.status === 'published' && (
                    <button
                      type="button"
                      onClick={() => updateExamStatus(ex, 'closed')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Close
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => openEdit(ex)}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Edit2 className="h-3.5 w-3.5 inline mr-1" /> Edit
                  </button>

                  <button
                    type="button"
                    onClick={() => setDeleteTarget(ex)}
                    className="rounded-xl border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5 inline mr-1" /> Delete
                  </button>
                </div>
              </div>
            </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Exam Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Examination' : 'Create Examination'}
        subtitle="Configure general details, scheduling, randomization, and strict lockdown security."
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSaveExam} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700">Examination Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. First Term Mathematics Mock Examination"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Subject</label>
              <select
                required
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Target Class</label>
              <select
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">All Students (Open)</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Duration (Minutes)</label>
              <input
                type="number"
                min="1"
                max="600"
                required
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Pass Mark (Score)</label>
              <input
                type="number"
                step="0.5"
                min="0"
                required
                value={passMark}
                onChange={(e) => setPassMark(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Start Date &amp; Time (Unlock Time)</label>
              <input
                type="datetime-local"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Students stay locked out until this exact time (server clock enforced).
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">End Date & Time</label>
              <input
                type="datetime-local"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Attempts Allowed</label>
              <input
                type="number"
                min="1"
                max="20"
                required
                value={attemptsAllowed}
                onChange={(e) => setAttemptsAllowed(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Result Publication</label>
              <select
                value={resultPublication}
                onChange={(e) => setResultPublication(e.target.value as ResultPublicationMode)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="immediate">Immediate (Auto-publish objective exams; hold if theory included)</option>
                <option value="manual">Manual Tutor Release</option>
                <option value="scheduled">Scheduled Release</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Description</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Student Instructions</label>
              <textarea
                rows={2}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-6 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
            <label className="flex items-center gap-2 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={randomizeQuestions}
                onChange={(e) => setRandomizeQuestions(e.target.checked)}
              />
              Randomize Questions
            </label>
            <label className="flex items-center gap-2 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={randomizeOptions}
                onChange={(e) => setRandomizeOptions(e.target.checked)}
              />
              Randomize Answer Options
            </label>
            <div className="flex items-center gap-2 ml-auto">
              <span className="text-xs font-semibold text-slate-600">Status:</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ExamStatus)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold"
              >
                <option value="draft">Draft</option>
                <option value="published">Published</option>
                <option value="closed">Closed</option>
                <option value="archived">Archived</option>
              </select>
            </div>
          </div>

          {/* Examination Security Settings Panel */}
          <div className="rounded-2xl border border-navy-900/20 bg-navy-900/[0.03] p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-5 w-5 text-navy-900" />
                <div>
                  <h4 className="text-sm font-bold text-navy-950">
                    Examination Security & Strict Lockdown Settings
                  </h4>
                  <p className="text-xs text-slate-500">
                    Browser-level monitoring, violation logging, and optional Safe Exam Browser enforcement.
                  </p>
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm font-semibold text-navy-900">
                <input
                  type="checkbox"
                  checked={strictModeEnabled}
                  onChange={(e) => setStrictModeEnabled(e.target.checked)}
                />
                Enable Strict Mode
              </label>
            </div>

            {strictModeEnabled && (
              <div className="grid gap-4 sm:grid-cols-2 pt-2 border-t border-slate-200">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Maximum Allowed Violations
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="50"
                    value={maxViolations}
                    onChange={(e) => setMaxViolations(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Action When Limit Reached
                  </label>
                  <select
                    value={violationAction}
                    onChange={(e) => setViolationAction(e.target.value as ViolationAction)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="auto_submit">Save & Auto-Submit Examination</option>
                    <option value="flag">Flag Attempt for Tutor Review</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={requireFullscreen}
                    onChange={(e) => setRequireFullscreen(e.target.checked)}
                  />
                  Enforce Fullscreen Exam Mode
                </label>
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={disableCopyPaste}
                    onChange={(e) => setDisableCopyPaste(e.target.checked)}
                  />
                  Disable Right-Click & Copy/Paste
                </label>
              </div>
            )}

            <div className="border-t border-slate-200 pt-3 space-y-2">
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={sebEnabled}
                  onChange={(e) => setSebEnabled(e.target.checked)}
                />
                Require Safe Exam Browser (SEB) Integration
              </label>
              {sebEnabled && (
                <div>
                  <label className="block text-xs font-medium text-slate-600">
                    SEB Config Key Hash (optional SHA-256 verification)
                  </label>
                  <input
                    type="text"
                    value={sebConfigKeyHash}
                    onChange={(e) => setSebConfigKeyHash(e.target.value)}
                    placeholder="Leave blank to verify SEB User-Agent + RequestHash header"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono"
                  />
                </div>
              )}
              <p className="text-[11px] text-slate-500">
                Note: Standard web browsers detect tab switches, focus loss, and fullscreen exits via browser APIs,
                but cannot OS-lock the device without Safe Exam Browser (SEB).
              </p>
            </div>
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
              className="rounded-xl bg-navy-900 px-5 py-2 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Examination'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Assign Questions Modal */}
      <Modal
        open={Boolean(builderExam)}
        onClose={() => setBuilderExam(null)}
        title={`Exam Questions — ${builderExam?.title ?? ''}`}
        subtitle={`Select questions from the Question Bank. Currently selected: ${selectedAddIds.size} (auto-updates total marks).`}
        maxWidthClass="max-w-3xl"
      >
        {(() => {
          const filteredBuilderQuestions = allQuestions.filter((q) => {
            if (builderSubjectFilter !== 'all' && q.subject_id !== builderSubjectFilter) return false;
            const s = builderSearch.trim().toLowerCase();
            if (s && !q.prompt.toLowerCase().includes(s)) return false;
            return true;
          });
          return (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={builderSearch}
                  onChange={(e) => setBuilderSearch(e.target.value)}
                  placeholder="Filter questions..."
                  className="flex-1 min-w-[180px] rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
                />
                <select
                  value={builderSubjectFilter}
                  onChange={(e) => setBuilderSubjectFilter(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
                >
                  <option value="all">All Subjects</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} — {s.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAddIds((prev) => {
                      const next = new Set(prev);
                      for (const q of filteredBuilderQuestions) next.add(q.id);
                      return next;
                    });
                  }}
                  className="rounded-lg border border-royal-600/30 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-royal-600 hover:bg-blue-100"
                >
                  Select All ({filteredBuilderQuestions.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAddIds((prev) => {
                      const next = new Set(prev);
                      for (const q of filteredBuilderQuestions) next.delete(q.id);
                      return next;
                    });
                  }}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Clear Shown
                </button>
              </div>

              <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                {filteredBuilderQuestions.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    No matching questions found in Question Bank.
                  </p>
                ) : (
                  filteredBuilderQuestions.map((q) => {
                    const checked = selectedAddIds.has(q.id);
                    const existingLink = assignedLinks.find((l) => l.question_id === q.id);
                    const autoGradable = isQuestionAutoGradable(q.question_type, q.correct_answer);
                    return (
                      <label
                        key={q.id}
                        className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer transition ${
                          checked ? 'border-royal-600 bg-blue-50/40' : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="mt-1"
                          checked={checked}
                          onChange={(e) => {
                            setSelectedAddIds((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(q.id);
                              else next.delete(q.id);
                              return next;
                            });
                          }}
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 mb-1">
                            <Badge variant="navy">{q.question_type.replace('_', ' ')}</Badge>
                            <Badge variant={autoGradable ? 'success' : 'warning'}>
                              {autoGradable ? 'Auto-Marked' : 'Theory (Manual)'}
                            </Badge>
                            <Badge variant="royal">{q.subjects?.name ?? 'Subject'}</Badge>
                            <span className="text-xs font-semibold text-slate-600">
                              {existingLink?.marks_override ?? q.marks} marks
                            </span>
                          </div>
                          <p className="text-sm text-slate-800 line-clamp-2">{q.prompt}</p>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>
            </div>
          );
        })()}
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setBuilderExam(null)}
            className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveQuestionLinks}
            className="rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
          >
            {saving ? 'Updating...' : `Save (${selectedAddIds.size} Questions)`}
          </button>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteExam}
        title="Delete Examination"
        message={`Delete "${deleteTarget?.title}"? All attempts, submissions, and results associated with this examination will also be deleted.`}
        confirmLabel="Delete Examination"
        variant="danger"
        loading={saving}
      />
    </div>
  );
}
