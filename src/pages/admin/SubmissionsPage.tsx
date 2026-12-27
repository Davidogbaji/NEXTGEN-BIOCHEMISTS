import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ClipboardCheck, Eye, FileSpreadsheet, FileText, ShieldAlert } from 'lucide-react';
import { getUploadedFilesFromAnswer } from '../../lib/grading';
import { invokeEdgeFunction, supabase } from '../../lib/supabase';
import type { ExamAttempt, ExamViolation, StudentAnswer, Submission } from '../../types/database';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { EmptyState, ErrorBanner, LoadingSpinner } from '../../components/ui/StateViews';

export function SubmissionsPage() {
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [inProgress, setInProgress] = useState<ExamAttempt[]>([]);
  const [scriptCountsByAttempt, setScriptCountsByAttempt] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [violationsModalAttempt, setViolationsModalAttempt] = useState<{
    attemptId: string;
    studentName: string;
    examTitle: string;
  } | null>(null);
  const [violations, setViolations] = useState<ExamViolation[]>([]);
  const [loadingViolations, setLoadingViolations] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [subRes, activeRes] = await Promise.all([
        supabase
          .from('submissions')
          .select('*, profiles!submissions_student_id_fkey(full_name, email, student_code), exams(title, total_marks), exam_attempts(id, violation_count, is_flagged, flag_reason, status)')
          .order('submitted_at', { ascending: false }),
        supabase
          .from('exam_attempts')
          .select('*, profiles(full_name, email, student_code), exams(title)')
          .eq('status', 'in_progress')
          .order('started_at', { ascending: false }),
      ]);
      if (subRes.error) throw subRes.error;
      if (activeRes.error) throw activeRes.error;

      const subs = (subRes.data as Submission[]) ?? [];
      const active = (activeRes.data as ExamAttempt[]) ?? [];
      setSubmissions(subs);
      setInProgress(active);

      const attemptIds = Array.from(
        new Set([...subs.map((s) => s.attempt_id), ...active.map((a) => a.id)]),
      );
      if (attemptIds.length > 0) {
        const { data: ansRows } = await supabase
          .from('student_answers')
          .select('attempt_id, answer_json, uploaded_file_path, uploaded_file_name, uploaded_file_mime, uploaded_file_size')
          .in('attempt_id', attemptIds);

        const counts: Record<string, number> = {};
        for (const row of (ansRows as StudentAnswer[]) ?? []) {
          if (!row.attempt_id) continue;
          const files = getUploadedFilesFromAnswer(row);
          if (files.length > 0) {
            counts[row.attempt_id] = (counts[row.attempt_id] ?? 0) + files.length;
          }
        }
        setScriptCountsByAttempt(counts);
      } else {
        setScriptCountsByAttempt({});
      }
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : 'Failed to load submissions.';
      setError(msg || 'Failed to load submissions.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openViolations = async (attemptId: string, studentName: string, examTitle: string) => {
    setViolationsModalAttempt({ attemptId, studentName, examTitle });
    setLoadingViolations(true);
    const { data, error: err } = await supabase
      .from('exam_violations')
      .select('*')
      .eq('exam_attempt_id', attemptId)
      .order('timestamp', { ascending: true });
    setLoadingViolations(false);
    if (err) {
      setError(err.message);
    } else {
      setViolations((data as ExamViolation[]) ?? []);
    }
  };

  const handleForceSubmit = async (attemptId: string) => {
    setError(null);
    try {
      await invokeEdgeFunction('submit-exam', {
        attemptId,
        submissionMode: 'timer_expired',
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to force submit attempt.');
    }
  };

  if (loading) return <LoadingSpinner label="Loading submissions..." />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Submissions & Lockdown Logs</h1>
        <p className="text-sm text-slate-500">
          Monitor live attempts, review submitted examinations, and inspect lockdown violation logs.
        </p>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadData} />}

      {inProgress.length > 0 && (
        <div className="rounded-2xl border border-blue-200 bg-blue-50/60 p-5 space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-navy-900">
            Active In-Progress Attempts ({inProgress.length})
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {inProgress.map((att) => (
              <div
                key={att.id}
                className="flex items-center justify-between rounded-xl border border-blue-200 bg-white px-4 py-3"
              >
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {att.profiles?.full_name ?? 'Student'}
                  </p>
                  <p className="text-xs text-slate-500">
                    {att.exams?.title} • Deadline: {new Date(att.server_deadline).toLocaleTimeString()}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      openViolations(
                        att.id,
                        att.profiles?.full_name ?? 'Student',
                        att.exams?.title ?? 'Exam',
                      )
                    }
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700"
                  >
                    {att.violation_count} violations
                  </button>
                  <button
                    type="button"
                    onClick={() => handleForceSubmit(att.id)}
                    className="rounded-lg bg-amber-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-amber-700"
                  >
                    Force Submit
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {submissions.length === 0 ? (
        <EmptyState
          icon={<FileSpreadsheet className="h-6 w-6" />}
          title="No submissions yet"
          description="Student submissions will appear here as soon as students submit or time expires."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Student</th>
                  <th className="px-5 py-3.5 font-semibold">Examination</th>
                  <th className="px-5 py-3.5 font-semibold">Mode</th>
                  <th className="px-5 py-3.5 font-semibold">Violations</th>
                  <th className="px-5 py-3.5 font-semibold">Scripts</th>
                  <th className="px-5 py-3.5 font-semibold">Score</th>
                  <th className="px-5 py-3.5 font-semibold">Grading</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {submissions.map((sub) => {
                  const att = sub.exam_attempts;
                  const vCount = att?.violation_count ?? 0;
                  return (
                    <tr key={sub.id} className="hover:bg-slate-50">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">{sub.profiles?.full_name}</p>
                        <p className="text-xs text-slate-500">{sub.profiles?.student_code ?? sub.profiles?.email}</p>
                      </td>
                      <td className="px-5 py-3.5 text-slate-700">{sub.exams?.title}</td>
                      <td className="px-5 py-3.5">
                        <Badge
                          variant={
                            sub.submission_mode === 'violation_limit'
                              ? 'danger'
                              : sub.submission_mode === 'timer_expired'
                                ? 'warning'
                                : 'neutral'
                          }
                        >
                          {sub.submission_mode.replace('_', ' ')}
                        </Badge>
                      </td>
                      <td className="px-5 py-3.5">
                        <button
                          type="button"
                          onClick={() =>
                            openViolations(
                              sub.attempt_id,
                              sub.profiles?.full_name ?? 'Student',
                              sub.exams?.title ?? 'Exam',
                            )
                          }
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                            att?.is_flagged || vCount > 0
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {att?.is_flagged ? (
                            <AlertTriangle className="h-3.5 w-3.5 text-red-600" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                          {vCount} log(s)
                        </button>
                      </td>
                      <td className="px-5 py-3.5">
                        {(scriptCountsByAttempt[sub.attempt_id] ?? 0) > 0 ? (
                          <Link
                            to={`/admin/grading/${sub.attempt_id}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-royal-700 hover:bg-blue-100"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            {scriptCountsByAttempt[sub.attempt_id]} file(s)
                          </Link>
                        ) : (
                          <span className="text-xs text-slate-400">None</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 font-semibold text-slate-900">
                        {sub.total_score} / {sub.exams?.total_marks ?? '—'}
                      </td>
                      <td className="px-5 py-3.5">
                        <Badge
                          variant={
                            sub.grading_status === 'graded'
                              ? 'success'
                              : sub.grading_status === 'in_review'
                                ? 'royal'
                                : 'warning'
                          }
                        >
                          {sub.grading_status.replace('_', ' ')}
                        </Badge>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <Link
                          to={`/admin/grading/${sub.attempt_id}`}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-navy-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-navy-800"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" />
                          Review / Grade
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Violations Timeline Modal */}
      <Modal
        open={Boolean(violationsModalAttempt)}
        onClose={() => setViolationsModalAttempt(null)}
        title="Security Violation Timeline"
        subtitle={`${violationsModalAttempt?.studentName} — ${violationsModalAttempt?.examTitle}`}
        maxWidthClass="max-w-xl"
      >
        {loadingViolations ? (
          <LoadingSpinner label="Fetching violation log..." />
        ) : violations.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-500">
            No security violations were recorded during this attempt.
          </div>
        ) : (
          <div className="space-y-3 max-h-80 overflow-y-auto">
            {violations.map((v) => (
              <div
                key={v.id}
                className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/50 p-3"
              >
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div className="flex-1 text-xs">
                  <div className="flex items-center justify-between font-bold text-slate-900">
                    <span className="uppercase">{v.violation_type.replace('_', ' ')}</span>
                    <span>Violation #{v.violation_count}</span>
                  </div>
                  <p className="mt-1 text-slate-700">{v.description}</p>
                  <p className="mt-1 text-slate-400">{new Date(v.timestamp).toLocaleString()}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
