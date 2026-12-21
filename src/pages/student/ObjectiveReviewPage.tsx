import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Info,
  MinusCircle,
  Play,
  XCircle,
} from 'lucide-react';
import {
  filterObjectiveReviewItems,
  resolveObjectiveReviewItem,
  summarizeObjectiveReview,
} from '../../lib/grading';
import { supabase } from '../../lib/supabase';
import type {
  ExamAttempt,
  ObjectiveReviewFilter,
  ObjectiveReviewItem,
} from '../../types/database';
import { Badge } from '../../components/ui/Badge';
import { EmptyState, ErrorBanner, LoadingSpinner } from '../../components/ui/StateViews';

const QUESTION_TYPE_LABELS: Record<string, string> = {
  mcq: 'Multiple Choice',
  true_false: 'True / False',
  multi_select: 'Multi-Select',
  fill_blank: 'Fill in the Blank',
  short_answer: 'Short Answer',
};

export function ObjectiveReviewPage() {
  const { attemptId } = useParams<{ attemptId: string }>();
  const navigate = useNavigate();

  const [attempt, setAttempt] = useState<ExamAttempt | null>(null);
  const [items, setItems] = useState<ObjectiveReviewItem[]>([]);
  const [filter, setFilter] = useState<ObjectiveReviewFilter>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReview = useCallback(async () => {
    if (!attemptId) {
      setError('Missing examination attempt ID.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const { data: attData, error: attErr } = await supabase
        .from('exam_attempts')
        .select('*, exams(title, pass_mark, total_marks, subjects(code, name))')
        .eq('id', attemptId)
        .single();

      if (attErr || !attData) {
        throw new Error(attErr?.message ?? 'Examination attempt not found.');
      }

      const loadedAttempt = attData as ExamAttempt;
      setAttempt(loadedAttempt);

      if (loadedAttempt.status === 'in_progress') {
        setItems([]);
        setLoading(false);
        return;
      }

      const { data: reviewData, error: revErr } = await supabase.rpc(
        'get_attempt_objective_review',
        { p_attempt_id: attemptId },
      );

      if (revErr) {
        throw new Error(revErr.message);
      }

      setItems(((reviewData as ObjectiveReviewItem[]) ?? []).map((row) => ({
        ...row,
        options: Array.isArray(row.options) ? row.options : [],
        student_answer: row.student_answer ?? {},
        correct_answer: row.correct_answer ?? {},
        explanation: row.explanation ?? '',
        marks: Number(row.marks ?? 0),
        objective_score:
          row.objective_score !== null && row.objective_score !== undefined
            ? Number(row.objective_score)
            : null,
      })));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load objective answer review.',
      );
    } finally {
      setLoading(false);
    }
  }, [attemptId]);

  useEffect(() => {
    void loadReview();
  }, [loadReview]);

  const summary = useMemo(() => summarizeObjectiveReview(items), [items]);
  const filteredItems = useMemo(
    () => filterObjectiveReviewItems(items, filter),
    [items, filter],
  );

  if (loading) return <LoadingSpinner label="Loading objective answer review..." />;

  if (attempt && attempt.status === 'in_progress') {
    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => navigate('/student/attempts')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-royal-600 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to My Attempts
        </button>

        <EmptyState
          icon={<ClipboardCheck className="h-6 w-6" />}
          title="Attempt still in progress"
          description="You can review your wrong and correct objective answers after submitting this examination."
          action={
            <Link
              to={`/student/attempt/${attempt.id}`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800"
            >
              <Play className="h-4 w-4" /> Resume Examination
            </Link>
          }
        />
      </div>
    );
  }

  const filterTabs: { key: ObjectiveReviewFilter; label: string; count: number }[] = [
    { key: 'all', label: 'All Objectives', count: summary.total },
    { key: 'correct', label: 'Correct', count: summary.correct },
    { key: 'wrong', label: 'Wrong', count: summary.wrong },
    { key: 'unanswered', label: 'Unanswered', count: summary.unanswered },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <button
            type="button"
            onClick={() => navigate('/student/attempts')}
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-semibold text-royal-600 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to My Attempts
          </button>
          <h1 className="text-2xl font-bold text-slate-900">
            Objective Answer Review
          </h1>
          {attempt && (
            <p className="mt-0.5 text-sm text-slate-500">
              <span className="font-medium text-slate-700">
                {attempt.exams?.subjects?.code ? `${attempt.exams.subjects.code} — ` : ''}
                {attempt.exams?.title}
              </span>{' '}
              • Attempt #{attempt.attempt_number}
              {attempt.submitted_at
                ? ` • Submitted ${new Date(attempt.submitted_at).toLocaleString()}`
                : ''}
            </p>
          )}
        </div>

        <Link
          to="/student/results"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          View Published Results
        </Link>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadReview} />}

      {!error && items.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck className="h-6 w-6" />}
          title="No objective questions to review"
          description="This examination does not contain auto-marked objective questions. Theory responses are graded manually by your tutor."
        />
      ) : (
        !error && (
          <>
            {/* Summary Cards */}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold uppercase text-emerald-700">Correct</p>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                </div>
                <p className="mt-1 text-2xl font-extrabold text-emerald-900">
                  {summary.correct}
                </p>
                <p className="text-xs text-emerald-700">
                  of {summary.total} objective question{summary.total === 1 ? '' : 's'}
                </p>
              </div>

              <div className="rounded-2xl border border-red-200 bg-red-50/70 p-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold uppercase text-red-700">Wrong</p>
                  <XCircle className="h-4 w-4 text-red-600" />
                </div>
                <p className="mt-1 text-2xl font-extrabold text-red-900">{summary.wrong}</p>
                <p className="text-xs text-red-700">answered incorrectly</p>
              </div>

              <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold uppercase text-amber-800">Unanswered</p>
                  <MinusCircle className="h-4 w-4 text-amber-600" />
                </div>
                <p className="mt-1 text-2xl font-extrabold text-amber-900">
                  {summary.unanswered}
                </p>
                <p className="text-xs text-amber-800">skipped questions</p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-bold uppercase text-slate-500">Objective Score</p>
                <p className="mt-1 text-2xl font-extrabold text-slate-900">
                  {summary.score} / {summary.maxScore}
                </p>
                <p className="text-xs font-semibold text-royal-600">
                  {summary.percentage}% accuracy
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-blue-900">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
              <p>
                This review displays <strong>objective (auto-marked) questions only</strong>.
                If your examination included essay or theory questions, those are graded
                manually by your tutor and reflected in your published result slip.
              </p>
            </div>

            {/* Filter Pills */}
            <div className="flex flex-wrap gap-2">
              {filterTabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilter(tab.key)}
                  className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                    filter === tab.key
                      ? 'bg-navy-900 text-white shadow-xs'
                      : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {tab.label} ({tab.count})
                </button>
              ))}
            </div>

            {/* Question Review List */}
            {filteredItems.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                No questions match the selected filter.
              </div>
            ) : (
              <div className="space-y-4">
                {filteredItems.map((item) => {
                  const resolved = resolveObjectiveReviewItem(item);
                  const borderAccent =
                    resolved.status === 'correct'
                      ? 'border-emerald-200'
                      : resolved.status === 'wrong'
                        ? 'border-red-200'
                        : 'border-amber-200';

                  return (
                    <div
                      key={item.question_id}
                      className={`rounded-2xl border ${borderAccent} bg-white p-5 shadow-xs space-y-4`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-lg bg-navy-900 px-2.5 py-1 text-xs font-bold text-white">
                            Q{item.order_index}
                          </span>
                          <Badge variant="royal">
                            {QUESTION_TYPE_LABELS[item.question_type] ??
                              item.question_type.replace('_', ' ')}
                          </Badge>
                          <Badge
                            variant={
                              resolved.status === 'correct'
                                ? 'success'
                                : resolved.status === 'wrong'
                                  ? 'danger'
                                  : 'warning'
                            }
                          >
                            {resolved.status === 'correct' ? (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5" /> Correct
                              </>
                            ) : resolved.status === 'wrong' ? (
                              <>
                                <XCircle className="h-3.5 w-3.5" /> Wrong
                              </>
                            ) : (
                              <>
                                <MinusCircle className="h-3.5 w-3.5" /> Unanswered
                              </>
                            )}
                          </Badge>
                        </div>

                        <Badge
                          variant={resolved.status === 'correct' ? 'success' : 'neutral'}
                        >
                          {resolved.score} / {resolved.maxMarks}{' '}
                          {resolved.maxMarks === 1 ? 'mark' : 'marks'}
                        </Badge>
                      </div>

                      <p className="text-sm font-semibold leading-relaxed text-slate-900 whitespace-pre-line">
                        {item.prompt}
                      </p>

                      {/* MCQ & True/False Options */}
                      {(item.question_type === 'mcq' ||
                        item.question_type === 'true_false') && (
                        <div className="space-y-2">
                          {item.options.map((opt, idx) => {
                            const isSelected =
                              (item.student_answer?.optionId ?? '').trim() === opt.id;
                            const isExpected =
                              (item.correct_answer?.optionId ?? '').trim() === opt.id;

                            let optionClasses =
                              'border-slate-200 bg-slate-50/60 text-slate-700';
                            let statusLabel: React.ReactNode = null;

                            if (isSelected && isExpected) {
                              optionClasses =
                                'border-emerald-400 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-300';
                              statusLabel = (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                                  <CheckCircle2 className="h-3 w-3" /> Your Answer • Correct
                                </span>
                              );
                            } else if (isSelected && !isExpected) {
                              optionClasses =
                                'border-red-400 bg-red-50 text-red-950 ring-1 ring-red-300';
                              statusLabel = (
                                <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-800">
                                  <XCircle className="h-3 w-3" /> Your Answer
                                </span>
                              );
                            } else if (!isSelected && isExpected) {
                              optionClasses =
                                'border-emerald-400 border-dashed bg-emerald-50/70 text-emerald-950';
                              statusLabel = (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                                  <CheckCircle2 className="h-3 w-3" /> Correct Answer
                                </span>
                              );
                            }

                            return (
                              <div
                                key={opt.id}
                                className={`flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between rounded-xl border px-4 py-3 text-sm ${optionClasses}`}
                              >
                                <div className="flex items-start gap-2.5">
                                  <span className="mt-0.5 text-xs font-bold uppercase opacity-60">
                                    {String.fromCharCode(65 + idx)}.
                                  </span>
                                  <span className="font-medium">{opt.text}</span>
                                </div>
                                {statusLabel && <div className="shrink-0">{statusLabel}</div>}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Multi-Select Options */}
                      {item.question_type === 'multi_select' && (
                        <div className="space-y-2">
                          <p className="text-xs font-semibold text-slate-500">
                            All correct options were required for full marks:
                          </p>
                          {item.options.map((opt, idx) => {
                            const selectedSet = new Set(
                              Array.isArray(item.student_answer?.optionIds)
                                ? item.student_answer.optionIds.map(String)
                                : [],
                            );
                            const expectedSet = new Set(
                              Array.isArray(item.correct_answer?.optionIds)
                                ? item.correct_answer.optionIds.map(String)
                                : [],
                            );
                            const isSelected = selectedSet.has(opt.id);
                            const isExpected = expectedSet.has(opt.id);

                            let optionClasses =
                              'border-slate-200 bg-slate-50/60 text-slate-700';
                            let statusLabel: React.ReactNode = null;

                            if (isSelected && isExpected) {
                              optionClasses =
                                'border-emerald-400 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-300';
                              statusLabel = (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                                  <CheckCircle2 className="h-3 w-3" /> Selected • Correct
                                </span>
                              );
                            } else if (isSelected && !isExpected) {
                              optionClasses =
                                'border-red-400 bg-red-50 text-red-950 ring-1 ring-red-300';
                              statusLabel = (
                                <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-800">
                                  <XCircle className="h-3 w-3" /> Selected • Incorrect
                                </span>
                              );
                            } else if (!isSelected && isExpected) {
                              optionClasses =
                                'border-emerald-400 border-dashed bg-emerald-50/70 text-emerald-950';
                              statusLabel = (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                                  <CheckCircle2 className="h-3 w-3" /> Missed • Correct Answer
                                </span>
                              );
                            }

                            return (
                              <div
                                key={opt.id}
                                className={`flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between rounded-xl border px-4 py-3 text-sm ${optionClasses}`}
                              >
                                <div className="flex items-start gap-2.5">
                                  <span className="mt-0.5 text-xs font-bold uppercase opacity-60">
                                    {String.fromCharCode(65 + idx)}.
                                  </span>
                                  <span className="font-medium">{opt.text}</span>
                                </div>
                                {statusLabel && <div className="shrink-0">{statusLabel}</div>}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Fill in the Blank / Auto-Graded Short Answer */}
                      {(item.question_type === 'fill_blank' ||
                        item.question_type === 'short_answer') && (
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div
                            className={`rounded-xl border p-3.5 text-sm ${
                              resolved.status === 'correct'
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                                : resolved.status === 'wrong'
                                  ? 'border-red-300 bg-red-50 text-red-950'
                                  : 'border-amber-300 bg-amber-50/70 text-amber-900'
                            }`}
                          >
                            <p className="text-[11px] font-bold uppercase tracking-wider opacity-75">
                              Your Answer
                            </p>
                            <p className="mt-1 font-semibold">
                              {resolved.isAnswered ? (
                                item.student_answer?.text
                              ) : (
                                <span className="italic font-normal">No answer submitted</span>
                              )}
                            </p>
                          </div>

                          <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3.5 text-sm text-emerald-950">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                              Accepted Correct Answer
                              {(item.correct_answer?.acceptedAnswers?.length ?? 0) > 1
                                ? 's'
                                : ''}
                            </p>
                            <p className="mt-1 font-semibold">
                              {item.correct_answer?.acceptedAnswers?.length
                                ? item.correct_answer.acceptedAnswers.join(' / ')
                                : '—'}
                            </p>
                            {item.correct_answer?.caseSensitive && (
                              <p className="mt-1 text-[11px] text-emerald-800">
                                Case-sensitive matching
                              </p>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Explanation */}
                      {item.explanation.trim().length > 0 && (
                        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 text-xs leading-relaxed text-blue-950">
                          <p className="font-bold uppercase tracking-wider text-blue-800 mb-1">
                            Explanation
                          </p>
                          <p className="whitespace-pre-line">{item.explanation}</p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )
      )}
    </div>
  );
}
