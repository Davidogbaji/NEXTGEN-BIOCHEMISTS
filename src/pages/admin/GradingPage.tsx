import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Save,
  Send,
} from 'lucide-react';
import { invokeEdgeFunction, supabase } from '../../lib/supabase';
import type { Question, StudentAnswer, Submission } from '../../types/database';
import { Badge } from '../../components/ui/Badge';
import { sanitizeRichHtml } from '../../components/ui/RichTextEditor';
import { EmptyState, ErrorBanner, LoadingSpinner } from '../../components/ui/StateViews';
import {
  getUploadedFilesFromAnswer,
  isQuestionAutoGradable,
  isTheoryImageFile,
} from '../../lib/grading';

interface GradingQuestionRow {
  question: Question;
  maxMarks: number;
  answer: StudentAnswer | null;
}

export function GradingPage() {
  const { attemptId } = useParams<{ attemptId: string }>();
  const navigate = useNavigate();

  const [queue, setQueue] = useState<Submission[]>([]);
  const [queueFilter, setQueueFilter] = useState<'pending' | 'graded' | 'all'>('all');
  const [selectedSub, setSelectedSub] = useState<Submission | null>(null);
  const [items, setItems] = useState<GradingQuestionRow[]>([]);
  const [scores, setScores] = useState<Record<string, string>>({});
  const [feedbacks, setFeedbacks] = useState<Record<string, string>>({});
  const [overallRemarks, setOverallRemarks] = useState('');
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [downloadUrls, setDownloadUrls] = useState<Record<string, string>>({});
  const [signErrors, setSignErrors] = useState<Record<string, string>>({});
  const [expandedPdfPaths, setExpandedPdfPaths] = useState<Record<string, boolean>>({});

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
      const rows: GradingQuestionRow[] = [];

      // Discover scripts & generate signed URLs via admin Edge Function (uses service_role + Storage scan fallback)
      let remoteFilesByQuestion: Record<
        string,
        Array<{ path: string; name: string; mime: string; size: number }>
      > = {};
      let urlMap: Record<string, string> = {};
      let dlMap: Record<string, string> = {};
      let errMap: Record<string, string> = {};

      try {
        const scriptRes = await invokeEdgeFunction<{
          filesByQuestion: typeof remoteFilesByQuestion;
          signedUrls: Record<string, string>;
          downloadUrls: Record<string, string>;
          signErrors: Record<string, string>;
        }>('admin-get-scripts', { attemptId: targetAttemptId });

        remoteFilesByQuestion = scriptRes.filesByQuestion ?? {};
        urlMap = scriptRes.signedUrls ?? {};
        dlMap = scriptRes.downloadUrls ?? {};
        errMap = scriptRes.signErrors ?? {};
      } catch {
        // Fallback to direct client-side signing if admin-get-scripts Edge Function is not yet deployed
      }

      const filePathsNeedingClientSign: Array<{ path: string; name: string }> = [];

      for (const link of eqRes.data ?? []) {
        const q = (Array.isArray(link.questions) ? link.questions[0] : link.questions) as Question;
        if (!q) continue;
        const maxMarks = Number(link.marks_override ?? q.marks ?? 1);
        const existingAnswer = ansMap.get(q.id) ?? null;

        // Merge files discovered in Storage with files stored in student_answers
        const answerFiles = getUploadedFilesFromAnswer(existingAnswer);
        const storageFiles = remoteFilesByQuestion[q.id] ?? [];
        const mergedFiles = [...answerFiles];
        const seen = new Set(answerFiles.map((f) => f.path));
        for (const sf of storageFiles) {
          if (!seen.has(sf.path)) {
            seen.add(sf.path);
            mergedFiles.push(sf);
          }
        }

        const mergedAnswer: StudentAnswer | null =
          existingAnswer || mergedFiles.length > 0
            ? {
                ...(existingAnswer ?? {
                  question_id: q.id,
                  answer_json: {},
                  theory_html: null,
                  uploaded_file_path: mergedFiles[0]?.path ?? null,
                  uploaded_file_name: mergedFiles[0]?.name ?? null,
                  uploaded_file_mime: mergedFiles[0]?.mime ?? null,
                  uploaded_file_size: mergedFiles[0]?.size ?? null,
                  saved_at: new Date().toISOString(),
                }),
                answer_json: {
                  ...(existingAnswer?.answer_json ?? {}),
                  ...(mergedFiles.length > 0 ? { uploadedFiles: mergedFiles } : {}),
                },
              }
            : null;

        if (!isQuestionAutoGradable(q.question_type, q.correct_answer)) {
          initialScores[q.id] = String(mergedAnswer?.manual_score ?? 0);
          initialFeedbacks[q.id] = mergedAnswer?.tutor_feedback ?? '';
        }

        for (const f of mergedFiles) {
          if (!urlMap[f.path]) {
            filePathsNeedingClientSign.push({ path: f.path, name: f.name });
          }
        }

        rows.push({ question: q, maxMarks, answer: mergedAnswer });
      }

      if (filePathsNeedingClientSign.length > 0) {
        const signedResults = await Promise.allSettled(
          filePathsNeedingClientSign.map(async ({ path, name }) => {
            const [{ data: signed, error: signErr }, { data: dlSigned }] = await Promise.all([
              supabase.storage.from('theory-scripts').createSignedUrl(path, 3600),
              supabase.storage.from('theory-scripts').createSignedUrl(path, 3600, { download: name }),
            ]);
            return {
              path,
              viewUrl: signed?.signedUrl ?? null,
              dlUrl: dlSigned?.signedUrl ?? signed?.signedUrl ?? null,
              error: signErr?.message ?? null,
            };
          }),
        );
        for (const r of signedResults) {
          if (r.status === 'fulfilled') {
            if (r.value.viewUrl) {
              urlMap[r.value.path] = r.value.viewUrl;
              dlMap[r.value.path] = r.value.dlUrl ?? r.value.viewUrl;
            } else if (r.value.error) {
              errMap[r.value.path] = r.value.error;
            }
          }
        }
      }

      setItems(rows);
      setScores(initialScores);
      setFeedbacks(initialFeedbacks);
      setSignedUrls(urlMap);
      setDownloadUrls(dlMap);
      setSignErrors(errMap);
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
      const manualItems = items.filter(
        (r) => !isQuestionAutoGradable(r.question.question_type, r.question.correct_answer),
      );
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
    const filteredQueue = queue.filter((sub) => {
      if (queueFilter === 'pending') return sub.grading_status !== 'graded';
      if (queueFilter === 'graded') return sub.grading_status === 'graded';
      return true;
    });

    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Grading Queue</h1>
            <p className="text-sm text-slate-500">
              Objective questions are auto-marked on submission. Review and mark theory responses here.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['all', `All (${queue.length})`],
                ['pending', `Needs Theory Marking (${queue.filter((s) => s.grading_status !== 'graded').length})`],
                ['graded', `Auto-Graded / Final (${queue.filter((s) => s.grading_status === 'graded').length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setQueueFilter(key)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  queueFilter === key
                    ? 'bg-navy-900 text-white'
                    : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {error && <ErrorBanner message={error} onRetry={loadQueue} />}

        {filteredQueue.length === 0 ? (
          <EmptyState
            icon={<ClipboardCheck className="h-6 w-6" />}
            title="No submissions in this view"
            description="Once students submit examinations, objective questions are auto-marked and theory submissions appear here for review."
          />
        ) : (
          <div className="grid gap-4">
            {filteredQueue.map((sub) => (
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
                      {sub.grading_status === 'graded'
                        ? 'Graded'
                        : sub.grading_status === 'in_review'
                          ? 'In Review'
                          : 'Needs Theory Marking'}
                    </Badge>
                  </div>
                  <p className="text-sm text-slate-600 mt-1">
                    {sub.exams?.title} • Objective (Auto): <strong>{sub.objective_score}</strong> • Theory (Manual):{' '}
                    <strong>{sub.manual_score}</strong> • Total:{' '}
                    <strong>{sub.total_score}</strong> / {sub.exams?.total_marks}
                  </p>
                </div>
                <Link
                  to={`/admin/grading/${sub.attempt_id}`}
                  className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800"
                >
                  <ClipboardCheck className="h-4 w-4" />
                  {sub.grading_status === 'graded' ? 'View / Edit Grade' : 'Mark Theory'}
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

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
          <p className="text-xs font-bold uppercase text-emerald-700">Objective (Auto-Marked)</p>
          <p className="mt-1 text-xl font-extrabold text-emerald-900">
            {selectedSub.objective_score} marks
          </p>
          <p className="text-xs text-emerald-700">Marked automatically on submission</p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
          <p className="text-xs font-bold uppercase text-amber-800">Theory (Manual)</p>
          <p className="mt-1 text-xl font-extrabold text-amber-950">
            {selectedSub.manual_score} marks
          </p>
          <p className="text-xs text-amber-800">
            {items.filter((r) => !isQuestionAutoGradable(r.question.question_type, r.question.correct_answer)).length}{' '}
            theory question(s)
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-bold uppercase text-slate-500">Total Score</p>
          <p className="mt-1 text-xl font-extrabold text-slate-900">
            {selectedSub.total_score} / {selectedSub.exams?.total_marks ?? 0}
          </p>
          <p className="text-xs text-slate-500">Status: {selectedSub.grading_status.replace('_', ' ')}</p>
        </div>
      </div>

      <div className="space-y-4">
        {items.map((row, idx) => {
          const isObjective = isQuestionAutoGradable(
            row.question.question_type,
            row.question.correct_answer,
          );
          const ans = row.answer;
          const uploadedFiles = getUploadedFilesFromAnswer(ans);

          const resolveOptionLabel = (id?: string) => {
            if (!id) return null;
            const found = row.question.options?.find((o) => o.id === id);
            return found ? `${found.id.toUpperCase()}. ${found.text}` : id;
          };

          const correctKeyDisplay = (() => {
            if (row.question.question_type === 'mcq' || row.question.question_type === 'true_false') {
              return resolveOptionLabel(row.question.correct_answer?.optionId) ?? '—';
            }
            if (row.question.question_type === 'multi_select') {
              const ids = row.question.correct_answer?.optionIds ?? [];
              return ids.map((id) => resolveOptionLabel(id) ?? id).join(', ') || '—';
            }
            if (row.question.correct_answer?.acceptedAnswers?.length) {
              return row.question.correct_answer.acceptedAnswers.join(' | ');
            }
            return '—';
          })();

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
                    Auto-Marked: {ans?.objective_score ?? 0} / {row.maxMarks}
                  </Badge>
                ) : (
                  <Badge variant="warning">Manual Marking Required (Theory)</Badge>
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
                  <div className="space-y-1.5 text-sm">
                    <p className="text-slate-800">
                      <strong>Student Answer:</strong>{' '}
                      {ans?.answer_json?.optionId
                        ? resolveOptionLabel(ans.answer_json.optionId)
                        : ans?.answer_json?.optionIds?.length
                          ? ans.answer_json.optionIds
                              .map((id) => resolveOptionLabel(id) ?? id)
                              .join(', ')
                          : ans?.answer_json?.text
                            ? ans.answer_json.text
                            : 'No answer submitted'}
                    </p>
                    <p className="text-emerald-800">
                      <strong>Correct Answer Key:</strong> {correctKeyDisplay}
                    </p>
                  </div>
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

                    {uploadedFiles.length > 0 && (
                      <div className="space-y-3">
                        <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                          Attached Scripts &amp; Images ({uploadedFiles.length})
                        </p>
                        <div className="space-y-3">
                          {uploadedFiles.map((fileItem, fIdx) => {
                            const fileUrl = signedUrls[fileItem.path];
                            const dlUrl = downloadUrls[fileItem.path] ?? fileUrl;
                            const signErr = signErrors[fileItem.path];
                            const isImg = isTheoryImageFile(fileItem);
                            const isPdf =
                              fileItem.mime?.toLowerCase().includes('pdf') ||
                              fileItem.name.toLowerCase().endsWith('.pdf');
                            const pdfExpanded = expandedPdfPaths[fileItem.path] ?? isPdf;

                            return (
                              <div
                                key={fileItem.path}
                                className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 space-y-3"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex min-w-0 items-center gap-2.5 text-sm">
                                    {isImg ? (
                                      <ImageIcon className="h-5 w-5 shrink-0 text-royal-600" />
                                    ) : (
                                      <FileText className="h-5 w-5 shrink-0 text-royal-600" />
                                    )}
                                    <div className="min-w-0">
                                      <p className="truncate font-semibold text-slate-900">
                                        {fIdx + 1}. {fileItem.name}
                                      </p>
                                      <p className="text-xs text-slate-500">
                                        {isImg ? 'Image' : isPdf ? 'PDF Script' : 'Word Document'} •{' '}
                                        {fileItem.size
                                          ? `${(fileItem.size / 1024).toFixed(1)} KB`
                                          : 'Uploaded'}
                                      </p>
                                    </div>
                                  </div>

                                  {fileUrl ? (
                                    <div className="flex flex-wrap items-center gap-2">
                                      {isPdf && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setExpandedPdfPaths((prev) => ({
                                              ...prev,
                                              [fileItem.path]: !pdfExpanded,
                                            }))
                                          }
                                          className="rounded-lg border border-blue-300 bg-white px-3 py-1.5 text-xs font-semibold text-navy-900 hover:bg-blue-50"
                                        >
                                          {pdfExpanded ? 'Hide PDF Preview' : 'Preview PDF'}
                                        </button>
                                      )}
                                      <a
                                        href={fileUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-blue-300 bg-white px-3 py-1.5 text-xs font-semibold text-royal-700 hover:bg-blue-50"
                                      >
                                        <ExternalLink className="h-3.5 w-3.5" />
                                        {isImg ? 'Open Full Image' : 'Open in New Tab'}
                                      </a>
                                      {dlUrl && (
                                        <a
                                          href={dlUrl}
                                          download={fileItem.name}
                                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-royal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-royal-700"
                                        >
                                          <Download className="h-3.5 w-3.5" />
                                          Download
                                        </a>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700">
                                      Preview unavailable: {signErr ?? 'Signed URL could not be generated'}
                                    </span>
                                  )}
                                </div>

                                {isImg && fileUrl && (
                                  <a
                                    href={fileUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="block overflow-hidden rounded-lg border border-blue-200 bg-white"
                                  >
                                    <img
                                      src={fileUrl}
                                      alt={fileItem.name}
                                      className="max-h-72 w-full object-contain bg-slate-50"
                                    />
                                  </a>
                                )}

                                {isPdf && fileUrl && pdfExpanded && (
                                  <div className="overflow-hidden rounded-lg border border-blue-200 bg-white">
                                    <iframe
                                      src={fileUrl}
                                      title={`PDF Preview — ${fileItem.name}`}
                                      className="h-[520px] w-full"
                                    />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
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
