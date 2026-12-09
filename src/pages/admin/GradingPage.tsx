import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileText,
  Save,
  Send,
} from 'lucide-react';
import { invokeEdgeFunction, supabase } from '../../lib/supabase';
import type { Question, StudentAnswer, Submission } from '../../types/database';
import { Badge } from '../../components/ui/Badge';
import { sanitizeRichHtml } from '../../components/ui/RichTextEditor';
import { EmptyState, ErrorBanner, LoadingSpinner } from '../../components/ui/StateViews';
import { isObjectiveQuestionType } from '../../lib/grading';

interface GradingQuestionRow {
  question: Question;
  maxMarks: number;
  answer: StudentAnswer | null;
}

export function GradingPage() {
  const { attemptId } = useParams<{ attemptId: string }>();
  const navigate = useNavigate();

  const [queue, setQueue] = useState<Submission[]>([]);
  const [selectedSub, setSelectedSub] = useState<Submission | null>(null);
  const [items, setItems] = useState<GradingQuestionRow[]>([]);
  const [scores, setScores] = useState<Record<string, string>>({});
  const [feedbacks, setFeedbacks] = useState<Record<string, string>>({});
  const [overallRemarks, setOverallRemarks] = useState('');
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadQueue = async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('submissions')
      .select('*, profiles!submissions_student_id_fkey(full_name, email, student_code), exams(id, title, total_marks, pass_mark)')
      .order('submitted_at', { ascending: false });

    if (err) {
      setError(err.message);
    } else {
      setQueue((data as Submission[]) ?? []);
    }
    setLoading(false);
  };

  const loadAttemptDetails = async (targetAttemptId: string) => {
    setLoading(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const { data: sub, error: subErr } = await supabase
        .from('submissions')
        .select('*, profiles!submissions_student_id_fkey(full_name, email, student_code), exams(id, title, total_marks, pass_mark)')
        .eq('attempt_id', targetAttemptId)
        .single();

      if (subErr || !sub) throw subErr ?? new Error('Submission not found');
      setSelectedSub(sub as Submission);

      const [eqRes, ansRes, resRes] = await Promise.all([
        supabase
          .from('exam_questions')
          .select('question_id, order_index, marks_override, questions(*)')
          .eq('exam_id', sub.exam_id)
          .order('order_index', { ascending: true }),
        supabase.from('student_answers').select('*').eq('attempt_id', targetAttemptId),
        supabase.from('results').select('remarks').eq('attempt_id', targetAttemptId).maybeSingle(),
      ]);

      if (eqRes.error) throw eqRes.error;
      if (ansRes.error) throw ansRes.error;

      const ansMap = new Map<string, StudentAnswer>();
      for (const a of (ansRes.data as StudentAnswer[]) ?? []) {
        ansMap.set(a.question_id, a);
      }

      const initialScores: Record<string, string> = {};
      const initialFeedbacks: Record<string, string> = {};
      const urlMap: Record<string, string> = {};
      const rows: GradingQuestionRow[] = [];

      for (const link of eqRes.data ?? []) {
        const q = (Array.isArray(link.questions) ? link.questions[0] : link.questions) as Question;
        if (!q) continue;
        const maxMarks = Number(link.marks_override ?? q.marks ?? 1);
        const answer = ansMap.get(q.id) ?? null;

        if (!isObjectiveQuestionType(q.question_type)) {
          initialScores[q.id] = String(answer?.manual_score ?? 0);
          initialFeedbacks[q.id] = answer?.tutor_feedback ?? '';
        }

        if (answer?.uploaded_file_path) {
          const { data: signed } = await supabase.storage
            .from('theory-scripts')
            .createSignedUrl(answer.uploaded_file_path, 3600);
          if (signed?.signedUrl) {
            urlMap[q.id] = signed.signedUrl;
          }
        }

        rows.push({ question: q, maxMarks, answer });
      }

      setItems(rows);
      setScores(initialScores);
      setFeedbacks(initialFeedbacks);
      setSignedUrls(urlMap);
      setOverallRemarks(resRes.data?.remarks ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load submission for grading.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (attemptId) {
      loadAttemptDetails(attemptId);
    } else {
      setSelectedSub(null);
      loadQueue();
    }
  }, [attemptId]);

  const handleSaveGrades = async (finalize: boolean, publishResult: boolean) => {
    if (!attemptId) return;
    setSaving(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const manualItems = items.filter((r) => !isObjectiveQuestionType(r.question.question_type));
      const payloadGrades = manualItems.map((r) => {
        const val = Number(scores[r.question.id] ?? 0);
        if (!Number.isFinite(val) || val < 0 || val > r.maxMarks) {
          throw new Error(`Invalid mark for question: must be between 0 and ${r.maxMarks}`);
        }
        return {
          questionId: r.question.id,
          manualScore: val,
          tutorFeedback: feedbacks[r.question.id] ?? '',
        };
      });

      await invokeEdgeFunction('grade-submission', {
        attemptId,
        grades: payloadGrades,
        finalize,
        publishResult,
        remarks: overallRemarks,
      });

      setSuccessMsg(
        publishResult
          ? 'Grading finalized and result published to student!'
          : finalize
            ? 'Grading finalized! You can publish the result from the Results page.'
            : 'Grading progress saved.',
      );
      await loadAttemptDetails(attemptId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save grades.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingSpinner label="Loading grading workspace..." />;

  // List view when no attemptId selected
  if (!attemptId || !selectedSub) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Manual Grading Queue</h1>
          <p className="text-sm text-slate-500">
            Review subjective and theory responses, preview uploaded scripts, award marks, and publish results.
          </p>
        </div>

        {error && <ErrorBanner message={error} onRetry={loadQueue} />}

        {queue.length === 0 ? (
          <EmptyState
            icon={<ClipboardCheck className="h-6 w-6" />}
            title="No submissions to grade"
            description="Once students submit examinations, they will appear here for review and grading."
          />
        ) : (
          <div className="grid gap-4">
            {queue.map((sub) => (
              <div
                key={sub.id}
                className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-slate-900">
                      {sub.profiles?.full_name}
                    </h3>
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
                  </div>
                  <p className="text-sm text-slate-600 mt-1">
                    {sub.exams?.title} • Objective: {sub.objective_score} • Manual: {sub.manual_score} • Total:{' '}
                    <strong>{sub.total_score}</strong> / {sub.exams?.total_marks}
                  </p>
                </div>
                <Link
                  to={`/admin/grading/${sub.attempt_id}`}
                  className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800"
                >
                  <ClipboardCheck className="h-4 w-4" />
                  {sub.grading_status === 'graded' ? 'Edit Grade' : 'Grade Submission'}
                </Link>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <button
            type="button"
            onClick={() => navigate('/admin/grading')}
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-semibold text-royal-600 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Grading Queue
          </button>
          <h1 className="text-2xl font-bold text-slate-900">
            Grading: {selectedSub.profiles?.full_name}
          </h1>
          <p className="text-sm text-slate-500">
            {selectedSub.exams?.title} • Submitted{' '}
            {new Date(selectedSub.submitted_at).toLocaleString()}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSaveGrades(false, false)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            Save Progress
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSaveGrades(true, false)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" />
            Finalize Grade
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSaveGrades(true, true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            Finalize & Publish
          </button>
        </div>
      </div>

      {error && <ErrorBanner message={error} />}
      {successMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
          {successMsg}
        </div>
      )}

      <div className="space-y-4">
        {items.map((row, idx) => {
          const isObjective = isObjectiveQuestionType(row.question.question_type);
          const ans = row.answer;
          const fileUrl = signedUrls[row.question.id];

          return (
            <div
              key={row.question.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded-lg bg-navy-900 px-2.5 py-1 text-xs font-bold text-white">
                    Q{idx + 1}
                  </span>
                  <Badge variant="royal">{row.question.question_type.replace('_', ' ')}</Badge>
                  <Badge variant="neutral">{row.maxMarks} marks max</Badge>
                </div>

                {isObjective ? (
                  <Badge variant={ans?.is_objective_correct ? 'success' : 'danger'}>
                    Auto-Graded: {ans?.objective_score ?? 0} / {row.maxMarks}
                  </Badge>
                ) : (
                  <Badge variant="warning">Manual Grading Required</Badge>
                )}
              </div>

              <p className="text-sm font-semibold text-slate-900 whitespace-pre-line">
                {row.question.prompt}
              </p>

              {/* Student Answer Display */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Student Response
                </p>

                {isObjective ? (
                  <p className="text-sm text-slate-800">
                    {ans?.answer_json?.optionId
                      ? `Selected option: ${ans.answer_json.optionId}`
                      : ans?.answer_json?.optionIds?.length
                        ? `Selected options: ${ans.answer_json.optionIds.join(', ')}`
                        : ans?.answer_json?.text
                          ? ans.answer_json.text
                          : 'No answer submitted'}
                  </p>
                ) : (
                  <>
                    {ans?.theory_html ? (
                      <div
                        className="prose-theory rounded-lg bg-white p-3 border border-slate-200 text-sm"
                        dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(ans.theory_html) }}
                      />
                    ) : ans?.answer_json?.text ? (
                      <p className="whitespace-pre-wrap rounded-lg bg-white p-3 border border-slate-200 text-sm text-slate-800">
                        {ans.answer_json.text}
                      </p>
                    ) : (
                      <p className="text-sm italic text-slate-400">No typed response provided.</p>
                    )}

                    {ans?.uploaded_file_name && (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3">
                        <div className="flex items-center gap-2.5 text-sm">
                          <FileText className="h-5 w-5 text-royal-600" />
                          <div>
                            <p className="font-semibold text-slate-900">{ans.uploaded_file_name}</p>
                            <p className="text-xs text-slate-500">
                              {ans.uploaded_file_size
                                ? `${(ans.uploaded_file_size / 1024).toFixed(1)} KB`
                                : 'Uploaded script'}
                            </p>
                          </div>
                        </div>
                        {fileUrl && (
                          <a
                            href={fileUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg bg-royal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-royal-700"
                          >
                            <Download className="h-3.5 w-3.5" />
                            View / Download Script
                          </a>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>

              {!isObjective && (
                <div className="grid gap-4 sm:grid-cols-4 pt-2 border-t border-slate-100">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Marks Awarded (0 – {row.maxMarks})
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max={row.maxMarks}
                      value={scores[row.question.id] ?? '0'}
                      onChange={(e) =>
                        setScores((prev) => ({ ...prev, [row.question.id]: e.target.value }))
                      }
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-navy-900"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-semibold text-slate-700">
                      Tutor Feedback (Optional)
                    </label>
                    <input
                      type="text"
                      value={feedbacks[row.question.id] ?? ''}
                      onChange={(e) =>
                        setFeedbacks((prev) => ({ ...prev, [row.question.id]: e.target.value }))
                      }
                      placeholder="Provide constructive feedback on the student's solution..."
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <label className="block text-sm font-bold text-slate-900">
          Overall Result Remarks (Optional)
        </label>
        <input
          type="text"
          value={overallRemarks}
          onChange={(e) => setOverallRemarks(e.target.value)}
          placeholder="e.g. Strong analytical steps in Q6. Keep it up!"
          className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm"
        />
      </div>
    </div>
  );
}
