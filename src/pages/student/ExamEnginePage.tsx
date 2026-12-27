import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudCheck,
  FileText,
  Flag,
  Image as ImageIcon,
  Loader2,
  Lock,
  Maximize2,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useExamLockdown } from '../../hooks/useExamLockdown';
import {
  MAX_THEORY_FILES_PER_QUESTION,
  computeRemainingSeconds,
  formatCountdown,
  getTimerWarningMilestone,
  getUploadedFilesFromAnswer,
  isTheoryImageFile,
  validateTheoryUploadFile,
} from '../../lib/grading';
import { invokeEdgeFunction, supabase } from '../../lib/supabase';
import type {
  ExamAttempt,
  ExamResult,
  StudentAnswer,
  StudentQuestionDTO,
  Submission,
  UploadedTheoryFile,
  ViolationType,
} from '../../types/database';
import { Badge } from '../../components/ui/Badge';
import { ConfirmDialog, Modal } from '../../components/ui/Modal';
import { RichTextEditor } from '../../components/ui/RichTextEditor';
import { ErrorBanner, LoadingSpinner } from '../../components/ui/StateViews';

interface BootstrapPayload {
  serverTime: string;
  attempt: ExamAttempt;
  exam: {
    id: string;
    title: string;
    description: string;
    instructions: string;
    duration_minutes: number;
    total_marks: number;
    pass_mark: number;
    strict_mode_enabled: boolean;
    max_violations: number;
    violation_action: 'auto_submit' | 'flag';
    require_fullscreen: boolean;
    disable_copy_paste: boolean;
    seb_enabled: boolean;
    subject?: { name: string; code: string };
  };
  questions: StudentQuestionDTO[];
  answers: StudentAnswer[];
}

function buildTheoryStoragePath(
  ownerId: string,
  attemptId: string,
  questionId: string,
  fileName: string,
): string {
  const uniqueId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `${ownerId}/${attemptId}/${questionId}/${Date.now()}-${uniqueId}-${safeName}`;
}

export function ExamEnginePage() {
  const { attemptId } = useParams<{ attemptId: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, profile } = useAuth();

  const [data, setData] = useState<BootstrapPayload | null>(
    (location.state as { bootstrapData?: BootstrapPayload } | null)?.bootstrapData ?? null,
  );
  const [answersMap, setAnswersMap] = useState<Record<string, StudentAnswer>>({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [flaggedQuestions, setFlaggedQuestions] = useState<Set<string>>(new Set());

  const [loading, setLoading] = useState(!data);
  const [error, setError] = useState<string | null>(null);

  // Server-anchored timer state
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const warnedMilestonesRef = useRef<Set<number>>(new Set());
  const [timeWarningBanner, setTimeWarningBanner] = useState<string | null>(null);

  // Auto-save & upload states
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [filePreviewUrls, setFilePreviewUrls] = useState<Record<string, string>>({});
  const objectUrlsRef = useRef<Set<string>>(new Set());

  // Submission & lockdown states
  const [submitModalOpen, setSubmitModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedNotice, setSubmittedNotice] = useState<string | null>(null);
  const [submittedSummary, setSubmittedSummary] = useState<{
    submission: Submission | null;
    result: ExamResult | null;
  } | null>(null);

  const [violationCount, setViolationCount] = useState(0);
  const [violationDialog, setViolationDialog] = useState<{
    open: boolean;
    type: ViolationType;
    description: string;
    count: number;
    max: number;
    autoSubmitted: boolean;
  } | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));

  const saveDebounceRef = useRef<number | null>(null);
  const answersRef = useRef<Record<string, StudentAnswer>>({});
  const submittingRef = useRef(false);

  useEffect(() => {
    answersRef.current = answersMap;
  }, [answersMap]);

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  const hydrateFromPayload = useCallback((payload: BootstrapPayload) => {
    setData(payload);
    setViolationCount(payload.attempt.violation_count ?? 0);

    const serverNowMs = new Date(payload.serverTime).getTime();
    const offset = serverNowMs - Date.now();
    setServerOffsetMs(offset);
    setRemainingSeconds(computeRemainingSeconds(payload.attempt.server_deadline, offset));

    const map: Record<string, StudentAnswer> = {};
    for (const ans of payload.answers ?? []) {
      map[ans.question_id] = ans;
    }

    // Merge any newer offline localStorage drafts from accidental refresh/disconnect
    try {
      const cachedRaw = localStorage.getItem(`exampro_draft_${payload.attempt.id}`);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw) as Record<string, StudentAnswer>;
        for (const [qid, draft] of Object.entries(cached)) {
          const serverAns = map[qid];
          if (!serverAns || new Date(draft.saved_at) > new Date(serverAns.saved_at)) {
            map[qid] = draft;
          }
        }
      }
    } catch {
      // Ignore malformed cache
    }

    setAnswersMap(map);
    answersRef.current = map;

    // Fetch signed preview URLs for any previously uploaded images when resuming an attempt
    const imagePathsToSign: string[] = [];
    for (const ans of Object.values(map)) {
      for (const f of getUploadedFilesFromAnswer(ans)) {
        if (isTheoryImageFile(f)) {
          imagePathsToSign.push(f.path);
        }
      }
    }
    if (imagePathsToSign.length > 0) {
      Promise.allSettled(
        imagePathsToSign.map(async (path) => {
          const { data: signed } = await supabase.storage
            .from('theory-scripts')
            .createSignedUrl(path, 3600);
          return signed?.signedUrl ? ([path, signed.signedUrl] as const) : null;
        }),
      ).then((results) => {
        const nextPreviews: Record<string, string> = {};
        for (const r of results) {
          if (r.status === 'fulfilled' && r.value) {
            nextPreviews[r.value[0]] = r.value[1];
          }
        }
        if (Object.keys(nextPreviews).length > 0) {
          setFilePreviewUrls((prev) => ({ ...nextPreviews, ...prev }));
        }
      });
    }

    if (payload.attempt.status !== 'in_progress') {
      setSubmittedNotice('This examination attempt has already been submitted and locked.');
    }
  }, []);

  useEffect(() => {
    if (data) {
      hydrateFromPayload(data);
      return;
    }
    if (!attemptId) return;
    setLoading(true);
    invokeEdgeFunction<BootstrapPayload>('start-exam-attempt', { attemptId })
      .then((res) => {
        hydrateFromPayload(res);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load examination session.');
      })
      .finally(() => setLoading(false));
  }, [attemptId]);

  // Periodically re-sync server clock offset every 60 seconds so local clock edits cannot fool timer
  useEffect(() => {
    if (!data || data.attempt.status !== 'in_progress') return;
    const interval = window.setInterval(async () => {
      const { data: srvIso } = await supabase.rpc('get_server_time');
      if (typeof srvIso === 'string') {
        const offset = new Date(srvIso).getTime() - Date.now();
        setServerOffsetMs(offset);
      }
    }, 60_000);
    return () => window.clearInterval(interval);
  }, [data]);

  const persistAnswerToServer = useCallback(
    async (questionId: string, answer: StudentAnswer): Promise<boolean> => {
      if (!data || data.attempt.status !== 'in_progress') return false;
      setSaveStatus('saving');
      try {
        const files = getUploadedFilesFromAnswer(answer);
        const primaryFile = files[0] ?? null;
        const res = await invokeEdgeFunction<{ serverTime: string; saved: StudentAnswer }>(
          'save-answer',
          {
            attemptId: data.attempt.id,
            questionId,
            answerJson: answer.answer_json,
            theoryHtml: answer.theory_html,
            uploadedFile: primaryFile
              ? {
                  path: primaryFile.path,
                  name: primaryFile.name,
                  mime: primaryFile.mime,
                  size: primaryFile.size,
                }
              : null,
          },
        );
        setSaveStatus('saved');
        setLastSavedAt(new Date(res.serverTime).toLocaleTimeString());
        return true;
      } catch {
        setSaveStatus('error');
        return false;
      }
    },
    [data],
  );

  const flushAllDrafts = useCallback(async () => {
    if (!data) return;
    const entries = Object.entries(answersRef.current);
    await Promise.allSettled(
      entries.map(([qid, ans]) => persistAnswerToServer(qid, ans)),
    );
  }, [data, persistAnswerToServer]);

  const handleSubmitExam = useCallback(
    async (mode: 'manual' | 'timer_expired' | 'violation_limit' = 'manual') => {
      if (!data || submittingRef.current) return;
      submittingRef.current = true;
      setIsSubmitting(true);
      setSubmitModalOpen(false);
      setError(null);

      try {
        // Save all student answers before any submission (especially forced/timer submission)
        await flushAllDrafts();
        const res = await invokeEdgeFunction<{
          submission?: Submission | null;
          result?: ExamResult | null;
        }>('submit-exam', {
          attemptId: data.attempt.id,
          submissionMode: mode,
        });
        localStorage.removeItem(`exampro_draft_${data.attempt.id}`);
        if (document.fullscreenElement) {
          await document.exitFullscreen?.().catch(() => {});
        }
        setSubmittedSummary({
          submission: res.submission ?? null,
          result: res.result ?? null,
        });
        setSubmittedNotice(
          mode === 'timer_expired'
            ? 'Time expired. Your saved answers were automatically submitted.'
            : mode === 'violation_limit'
              ? 'Maximum lockdown violations reached. Your saved answers were submitted.'
              : 'Examination submitted successfully! Your responses are now locked.',
        );
      } catch (err) {
        submittingRef.current = false;
        setIsSubmitting(false);
        setError(err instanceof Error ? err.message : 'Submission failed. Please try again.');
      }
    },
    [data, flushAllDrafts],
  );

  // Countdown tick + 10 / 5 / 1 minute warnings + auto-submit on expiry
  useEffect(() => {
    if (!data || data.attempt.status !== 'in_progress' || submittedNotice) return;

    const tick = () => {
      const rem = computeRemainingSeconds(data.attempt.server_deadline, serverOffsetMs);
      setRemainingSeconds(rem);

      const milestone = getTimerWarningMilestone(rem, warnedMilestonesRef.current);
      if (milestone) {
        warnedMilestonesRef.current.add(milestone);
        const mins = milestone / 60;
        setTimeWarningBanner(
          `Time Alert: Only ${mins} minute${mins > 1 ? 's' : ''} remaining! Please review and submit your answers.`,
        );
      }

      if (rem <= 0 && !submittingRef.current) {
        handleSubmitExam('timer_expired');
      }
    };

    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [data, serverOffsetMs, submittedNotice, handleSubmitExam]);

  // Strict Examination Lockdown violation handler
  const handleViolation = useCallback(
    async (type: ViolationType, description: string) => {
      if (!data || data.attempt.status !== 'in_progress' || submittingRef.current || submittedNotice) {
        return;
      }
      try {
        // Save current answers immediately before server checks threshold
        const currentQ = data.questions[currentIndex];
        if (currentQ && answersRef.current[currentQ.question_id]) {
          await persistAnswerToServer(currentQ.question_id, answersRef.current[currentQ.question_id]);
        }

        const res = await invokeEdgeFunction<{
          violationCount: number;
          maxViolations: number;
          autoSubmitted: boolean;
        }>('log-violation', {
          attemptId: data.attempt.id,
          violationType: type,
          description,
        });

        setViolationCount(res.violationCount);
        setViolationDialog({
          open: true,
          type,
          description,
          count: res.violationCount,
          max: res.maxViolations,
          autoSubmitted: res.autoSubmitted,
        });

        if (res.autoSubmitted) {
          submittingRef.current = true;
          setIsSubmitting(true);
          localStorage.removeItem(`exampro_draft_${data.attempt.id}`);
          setSubmittedNotice(
            'Your examination has been automatically submitted because the maximum violation limit was reached.',
          );
        }
      } catch (err) {
        console.error('Failed to log violation:', err);
      }
    },
    [data, currentIndex, persistAnswerToServer, submittedNotice],
  );

  const { requestFullscreen, beginFilePicker, endFilePicker } = useExamLockdown({
    enabled: Boolean(
      data &&
        data.exam.strict_mode_enabled &&
        data.attempt.status === 'in_progress' &&
        !submittedNotice,
    ),
    requireFullscreen: Boolean(data?.exam.require_fullscreen),
    disableCopyPaste: Boolean(data?.exam.disable_copy_paste),
    isSubmitting: isSubmitting || Boolean(submittedNotice),
    onViolation: handleViolation,
    onFullscreenChanged: setIsFullscreen,
  });

  const updateAnswer = (
    questionId: string,
    updater: (prev: StudentAnswer) => StudentAnswer,
    immediate = false,
  ): Promise<boolean> => {
    if (!data || data.attempt.status !== 'in_progress' || submittedNotice) {
      return Promise.resolve(false);
    }

    const base: StudentAnswer = answersRef.current[questionId] ?? {
      question_id: questionId,
      answer_json: {},
      theory_html: null,
      uploaded_file_path: null,
      uploaded_file_name: null,
      uploaded_file_mime: null,
      uploaded_file_size: null,
      saved_at: new Date().toISOString(),
    };
    const updated = { ...updater(base), saved_at: new Date().toISOString() };
    const nextMap = { ...answersRef.current, [questionId]: updated };
    answersRef.current = nextMap;
    setAnswersMap(nextMap);

    try {
      localStorage.setItem(`exampro_draft_${data.attempt.id}`, JSON.stringify(nextMap));
    } catch {
      // Ignore storage quota errors
    }

    if (saveDebounceRef.current) {
      window.clearTimeout(saveDebounceRef.current);
      saveDebounceRef.current = null;
    }

    if (immediate) {
      return persistAnswerToServer(questionId, updated);
    }

    setSaveStatus('saving');
    saveDebounceRef.current = window.setTimeout(() => {
      const latest = answersRef.current[questionId] ?? updated;
      persistAnswerToServer(questionId, latest);
    }, 700);
    return Promise.resolve(true);
  };

  const handleTheoryFilesUpload = async (questionId: string, fileList: FileList | File[] | null) => {
    if (!data || !fileList) return;
    const selectedFiles = Array.from(fileList);
    if (selectedFiles.length === 0) {
      endFilePicker(800);
      return;
    }

    setUploadError(null);
    const existingFiles = getUploadedFilesFromAnswer(answersRef.current[questionId]);
    const remainingSlots = MAX_THEORY_FILES_PER_QUESTION - existingFiles.length;

    if (remainingSlots <= 0) {
      setUploadError(
        `Maximum of ${MAX_THEORY_FILES_PER_QUESTION} files/images reached for this question. Remove a file before adding another.`,
      );
      endFilePicker(800);
      return;
    }

    const filesToProcess = selectedFiles.slice(0, remainingSlots);
    const skippedForLimit = selectedFiles.length - filesToProcess.length;
    const validEntries: { file: File; resolvedMime: string }[] = [];
    const validationErrors: string[] = [];

    if (skippedForLimit > 0) {
      validationErrors.push(
        `Only ${remainingSlots} more file(s) could be added (max ${MAX_THEORY_FILES_PER_QUESTION} per question).`,
      );
    }

    for (const file of filesToProcess) {
      const validation = validateTheoryUploadFile(file);
      if (!validation.valid || !validation.resolvedMime) {
        validationErrors.push(`${file.name}: ${validation.error ?? 'Invalid file.'}`);
      } else {
        validEntries.push({ file, resolvedMime: validation.resolvedMime });
      }
    }

    if (validEntries.length === 0) {
      setUploadError(validationErrors.join(' '));
      endFilePicker(800);
      return;
    }

    setUploadingFile(true);
    const ownerId = user?.id ?? profile?.id ?? data.attempt.student_id;
    const newlyUploaded: UploadedTheoryFile[] = [];
    const failedUploads: string[] = [...validationErrors];
    const newPreviews: Record<string, string> = {};

    try {
      for (const { file, resolvedMime } of validEntries) {
        const path = buildTheoryStoragePath(ownerId, data.attempt.id, questionId, file.name);

        const { error: upErr } = await supabase.storage
          .from('theory-scripts')
          .upload(path, file, { contentType: resolvedMime, upsert: false });

        if (upErr) {
          failedUploads.push(`${file.name}: ${upErr.message}`);
          continue;
        }

        if (isTheoryImageFile({ name: file.name, mime: resolvedMime }) && typeof URL.createObjectURL === 'function') {
          const objUrl = URL.createObjectURL(file);
          objectUrlsRef.current.add(objUrl);
          newPreviews[path] = objUrl;
        }

        newlyUploaded.push({
          path,
          name: file.name,
          mime: resolvedMime,
          size: file.size,
          uploaded_at: new Date().toISOString(),
        });
      }

      if (Object.keys(newPreviews).length > 0) {
        setFilePreviewUrls((prev) => ({ ...prev, ...newPreviews }));
      }

      if (newlyUploaded.length > 0) {
        const savedOk = await updateAnswer(
          questionId,
          (prev) => {
            const current = getUploadedFilesFromAnswer(prev);
            const nextFiles = [...current, ...newlyUploaded];
            const primary = nextFiles[0] ?? null;
            return {
              ...prev,
              answer_json: {
                ...prev.answer_json,
                uploadedFiles: nextFiles,
              },
              uploaded_file_path: primary?.path ?? null,
              uploaded_file_name: primary?.name ?? null,
              uploaded_file_mime: primary?.mime ?? null,
              uploaded_file_size: primary?.size ?? null,
            };
          },
          true,
        );

        if (!savedOk) {
          failedUploads.push(
            'Files were uploaded to storage, but saving the answer record failed. Please check your connection and try again.',
          );
        }
      }

      if (failedUploads.length > 0) {
        setUploadError(failedUploads.join(' '));
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setUploadingFile(false);
      endFilePicker(1000);
    }
  };

  const handleRemoveTheoryFile = async (questionId: string, filePath: string) => {
    setUploadError(null);
    await supabase.storage
      .from('theory-scripts')
      .remove([filePath])
      .catch(() => {});

    setFilePreviewUrls((prev) => {
      const existingUrl = prev[filePath];
      if (existingUrl && existingUrl.startsWith('blob:')) {
        URL.revokeObjectURL(existingUrl);
        objectUrlsRef.current.delete(existingUrl);
      }
      const next = { ...prev };
      delete next[filePath];
      return next;
    });

    await updateAnswer(
      questionId,
      (prev) => {
        const nextFiles = getUploadedFilesFromAnswer(prev).filter((f) => f.path !== filePath);
        const primary = nextFiles[0] ?? null;
        return {
          ...prev,
          answer_json: {
            ...prev.answer_json,
            uploadedFiles: nextFiles,
          },
          uploaded_file_path: primary?.path ?? null,
          uploaded_file_name: primary?.name ?? null,
          uploaded_file_mime: primary?.mime ?? null,
          uploaded_file_size: primary?.size ?? null,
        };
      },
      true,
    );
  };

  const isQuestionAnswered = useCallback(
    (q: StudentQuestionDTO): boolean => {
      const a = answersMap[q.question_id];
      if (!a) return false;
      if (getUploadedFilesFromAnswer(a).length > 0) return true;
      if (a.theory_html && a.theory_html.replace(/<[^>]+>/g, '').trim().length > 0) return true;
      if (a.answer_json?.optionId) return true;
      if (a.answer_json?.optionIds && a.answer_json.optionIds.length > 0) return true;
      if (a.answer_json?.text && a.answer_json.text.trim().length > 0) return true;
      return false;
    },
    [answersMap],
  );

  const answeredCount = useMemo(
    () => (data?.questions ?? []).filter((q) => isQuestionAnswered(q)).length,
    [data?.questions, isQuestionAnswered],
  );

  if (loading) return <LoadingSpinner label="Restoring secure examination session..." />;

  if (!data) {
    return (
      <div className="mx-auto max-w-xl p-6 space-y-4">
        <ErrorBanner message={error ?? 'Failed to initialize examination.'} />
        <button
          type="button"
          onClick={() => navigate('/student')}
          className="rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white"
        >
          Return to Dashboard
        </button>
      </div>
    );
  }

  if (submittedNotice) {
    const pubResult = submittedSummary?.result?.is_published ? submittedSummary.result : null;
    const sub = submittedSummary?.submission;

    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
        <div className="max-w-lg w-full rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-lg space-y-4">
          <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-600" />
          <h1 className="text-2xl font-extrabold text-slate-900">Examination Completed</h1>
          <p className="text-sm text-slate-600 leading-relaxed">{submittedNotice}</p>

          {pubResult ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">
                Instant Auto-Marked Result
              </p>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div>
                  <p className="text-xs text-slate-500">Score</p>
                  <p className="text-lg font-extrabold text-slate-900">
                    {pubResult.total_score}/{pubResult.max_score}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Percentage</p>
                  <p className="text-lg font-extrabold text-royal-600">{pubResult.percentage}%</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Grade</p>
                  <p className="text-lg font-extrabold text-navy-900">
                    {pubResult.grade} ({pubResult.passed ? 'PASS' : 'FAIL'})
                  </p>
                </div>
              </div>
            </div>
          ) : sub?.grading_status === 'pending_manual' ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 space-y-1">
              <p className="font-bold">
                Objective Questions Auto-Marked: {sub.objective_score} marks
              </p>
              <p>
                Theory questions require manual marking by your tutor before your final result is published.
              </p>
            </div>
          ) : null}

          <div className="pt-3 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => navigate(`/student/attempts/${data.attempt.id}/review`)}
              className="rounded-xl bg-royal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-royal-700"
            >
              Review Objective Answers
            </button>
            <button
              type="button"
              onClick={() => navigate('/student/attempts')}
              className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              View My Attempts
            </button>
            <button
              type="button"
              onClick={() => navigate('/student/results')}
              className="rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-navy-800"
            >
              View Published Results
            </button>
          </div>
        </div>
      </div>
    );
  }

  const questions = data.questions;
  const currentQ = questions[currentIndex];
  const currentAnswer = currentQ ? answersMap[currentQ.question_id] : undefined;
  const isCriticalTime = (remainingSeconds ?? 9999) <= 300;

  return (
    <div
      className={`min-h-screen bg-slate-100 flex flex-col ${
        data.exam.disable_copy_paste ? 'select-none' : ''
      }`}
    >
      {/* Top Examination Bar */}
      <header className="sticky top-0 z-30 border-b border-navy-800 bg-navy-950 text-white shadow-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-base font-bold">{data.exam.title}</span>
              {data.exam.strict_mode_enabled && (
                <Badge variant="warning" className="hidden sm:inline-flex">
                  <Lock className="h-3 w-3" /> Violations: {violationCount}/{data.exam.max_violations}
                </Badge>
              )}
            </div>
            <p className="text-xs text-blue-200">
              Candidate: <strong>{profile?.full_name}</strong> ({profile?.student_code ?? profile?.email})
            </p>
          </div>

          <div className="flex items-center gap-3">
            {/* Save status */}
            <div className="hidden md:flex items-center gap-1.5 text-xs text-slate-300">
              {saveStatus === 'saving' ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-300" />
                  <span>Saving...</span>
                </>
              ) : saveStatus === 'error' ? (
                <span className="text-amber-300">Offline backup saved</span>
              ) : (
                <>
                  <CloudCheck className="h-3.5 w-3.5 text-emerald-400" />
                  <span>{lastSavedAt ? `Saved ${lastSavedAt}` : 'Auto-save ready'}</span>
                </>
              )}
            </div>

            {/* Server-Synced Countdown Timer */}
            <div
              data-testid="exam-timer"
              className={`flex items-center gap-2 rounded-xl px-4 py-2 font-mono text-base font-extrabold shadow-xs ${
                isCriticalTime
                  ? 'bg-red-600 text-white animate-pulse'
                  : 'bg-royal-600 text-white'
              }`}
            >
              <Clock className="h-4 w-4" />
              <span>{remainingSeconds !== null ? formatCountdown(remainingSeconds) : '--:--'}</span>
            </div>

            <button
              type="button"
              onClick={() => setSubmitModalOpen(true)}
              disabled={isSubmitting || uploadingFile}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Submit Examination</span>
              <span className="sm:hidden">Submit</span>
            </button>
          </div>
        </div>

        {/* 10/5/1 Minute Time Warning Banner */}
        {timeWarningBanner && (
          <div className="bg-amber-500 px-4 py-2 text-center text-xs font-bold text-slate-950 flex items-center justify-center gap-2">
            <AlertTriangle className="h-4 w-4" />
            <span>{timeWarningBanner}</span>
            <button
              type="button"
              onClick={() => setTimeWarningBanner(null)}
              className="ml-3 underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Fullscreen prompt bar if strict fullscreen required & exited */}
        {data.exam.strict_mode_enabled && data.exam.require_fullscreen && !isFullscreen && (
          <div className="bg-red-600 px-4 py-2 text-center text-xs font-semibold text-white flex items-center justify-center gap-3">
            <span>Fullscreen mode is required for this examination.</span>
            <button
              type="button"
              onClick={requestFullscreen}
              className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-red-700"
            >
              <Maximize2 className="h-3 w-3" /> Enter Fullscreen
            </button>
          </div>
        )}
      </header>

      {error && (
        <div className="mx-auto w-full max-w-7xl px-4 pt-4">
          <ErrorBanner message={error} />
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="mx-auto grid w-full max-w-7xl flex-1 gap-6 p-4 sm:p-6 lg:grid-cols-12">
        {/* Question Card */}
        <section className="lg:col-span-8 flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          {currentQ ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2.5">
                  <span className="rounded-xl bg-navy-900 px-3 py-1.5 text-xs font-bold text-white">
                    Question {currentIndex + 1} of {questions.length}
                  </span>
                  <Badge variant="royal">{currentQ.marks} marks</Badge>
                  <Badge variant="neutral">{currentQ.question_type.replace('_', ' ')}</Badge>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setFlaggedQuestions((prev) => {
                      const next = new Set(prev);
                      if (next.has(currentQ.question_id)) next.delete(currentQ.question_id);
                      else next.add(currentQ.question_id);
                      return next;
                    });
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                    flaggedQuestions.has(currentQ.question_id)
                      ? 'border-amber-300 bg-amber-50 text-amber-800'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Flag className="h-3.5 w-3.5" />
                  {flaggedQuestions.has(currentQ.question_id) ? 'Flagged for Review' : 'Flag Question'}
                </button>
              </div>

              <div className="text-base font-medium leading-relaxed text-slate-900 whitespace-pre-line">
                {currentQ.prompt}
              </div>

              {/* Answer Input by Question Type */}
              {(currentQ.question_type === 'mcq' || currentQ.question_type === 'true_false') && (
                <div className="space-y-2.5">
                  {currentQ.options.map((opt, idx) => {
                    const selected = currentAnswer?.answer_json?.optionId === opt.id;
                    return (
                      <label
                        key={opt.id}
                        className={`flex items-center gap-3.5 rounded-xl border p-4 cursor-pointer transition ${
                          selected
                            ? 'border-royal-600 bg-blue-50/70 ring-1 ring-royal-600'
                            : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="radio"
                          name={`q-${currentQ.question_id}`}
                          checked={selected}
                          onChange={() =>
                            updateAnswer(
                              currentQ.question_id,
                              (prev) => ({
                                ...prev,
                                answer_json: { optionId: opt.id },
                              }),
                              true,
                            )
                          }
                          className="h-4 w-4 text-royal-600"
                        />
                        <span className="text-xs font-bold uppercase text-slate-400">
                          {String.fromCharCode(65 + idx)}.
                        </span>
                        <span className="text-sm font-medium text-slate-800">{opt.text}</span>
                      </label>
                    );
                  })}
                </div>
              )}

              {currentQ.question_type === 'multi_select' && (
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-slate-500">Select all options that apply:</p>
                  {currentQ.options.map((opt) => {
                    const selectedIds = currentAnswer?.answer_json?.optionIds ?? [];
                    const checked = selectedIds.includes(opt.id);
                    return (
                      <label
                        key={opt.id}
                        className={`flex items-center gap-3.5 rounded-xl border p-4 cursor-pointer transition ${
                          checked
                            ? 'border-royal-600 bg-blue-50/70 ring-1 ring-royal-600'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const nextIds = e.target.checked
                              ? [...selectedIds, opt.id]
                              : selectedIds.filter((id) => id !== opt.id);
                            updateAnswer(
                              currentQ.question_id,
                              (prev) => ({
                                ...prev,
                                answer_json: { optionIds: nextIds },
                              }),
                              true,
                            );
                          }}
                          className="h-4 w-4 rounded text-royal-600"
                        />
                        <span className="text-sm font-medium text-slate-800">{opt.text}</span>
                      </label>
                    );
                  })}
                </div>
              )}

              {currentQ.question_type === 'fill_blank' && (
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-500 mb-2">
                    Your Answer
                  </label>
                  <input
                    type="text"
                    value={currentAnswer?.answer_json?.text ?? ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateAnswer(currentQ.question_id, (prev) => ({
                        ...prev,
                        answer_json: { text: val },
                      }));
                    }}
                    placeholder="Type the missing word or phrase..."
                    className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm text-slate-900 outline-none focus:border-royal-600 focus:ring-2 focus:ring-royal-600/20"
                  />
                </div>
              )}

              {currentQ.question_type === 'short_answer' && (
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-500 mb-2">
                    Short Answer Response
                  </label>
                  <textarea
                    rows={5}
                    value={currentAnswer?.answer_json?.text ?? ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateAnswer(currentQ.question_id, (prev) => ({
                        ...prev,
                        answer_json: { text: val },
                      }));
                    }}
                    placeholder="Write a concise, clear response..."
                    className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm text-slate-900 outline-none focus:border-royal-600 focus:ring-2 focus:ring-royal-600/20"
                  />
                </div>
              )}

              {currentQ.question_type === 'theory' && (
                <div className="space-y-5">
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-600 mb-2">
                      Method 1: Rich Text Answer Editor
                    </label>
                    <RichTextEditor
                      value={currentAnswer?.theory_html ?? ''}
                      disableCopyPaste={data.exam.disable_copy_paste}
                      onChange={(html) => {
                        updateAnswer(currentQ.question_id, (prev) => ({
                          ...prev,
                          theory_html: html,
                        }));
                      }}
                    />
                  </div>

                  {currentQ.allow_file_upload && (() => {
                    const uploadedFiles = getUploadedFilesFromAnswer(currentAnswer);
                    const canAddMore = uploadedFiles.length < MAX_THEORY_FILES_PER_QUESTION;

                    return (
                      <div
                        data-file-upload-zone="true"
                        className="select-auto rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 space-y-3"
                        onDragOver={(e) => {
                          e.preventDefault();
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (uploadingFile) return;
                          if (e.dataTransfer.files?.length) {
                            handleTheoryFilesUpload(currentQ.question_id, e.dataTransfer.files);
                          }
                        }}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-bold uppercase text-slate-700">
                              Method 2: Upload Written Scripts or Images (PDF, DOC, DOCX, JPG, PNG — Max 10 MB/file)
                            </p>
                            <p className="text-xs text-slate-500">
                              Use <strong>Upload PDF / Word Document</strong> on mobile phones to browse Files or Drive directly, or attach up to {MAX_THEORY_FILES_PER_QUESTION} photos.
                            </p>
                          </div>
                          {uploadedFiles.length > 0 && (
                            <Badge variant="royal">
                              {uploadedFiles.length} / {MAX_THEORY_FILES_PER_QUESTION} attached
                            </Badge>
                          )}
                        </div>

                        {uploadError && (
                          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                            {uploadError}
                          </div>
                        )}

                        {uploadedFiles.length > 0 && (
                          <div className="grid gap-2.5 sm:grid-cols-2">
                            {uploadedFiles.map((fileItem, idx) => {
                              const isImg = isTheoryImageFile(fileItem);
                              const previewUrl = filePreviewUrls[fileItem.path];
                              return (
                                <div
                                  key={fileItem.path}
                                  className="flex items-center justify-between gap-3 rounded-xl border border-blue-200 bg-white p-3"
                                >
                                  <div className="flex min-w-0 items-center gap-3">
                                    {isImg && previewUrl ? (
                                      <img
                                        src={previewUrl}
                                        alt={fileItem.name}
                                        className="h-12 w-12 shrink-0 rounded-lg border border-slate-200 object-cover"
                                      />
                                    ) : isImg ? (
                                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-royal-600">
                                        <ImageIcon className="h-5 w-5" />
                                      </div>
                                    ) : (
                                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-royal-600">
                                        <FileText className="h-5 w-5" />
                                      </div>
                                    )}
                                    <div className="min-w-0">
                                      <p className="truncate text-sm font-semibold text-slate-900">
                                        {idx + 1}. {fileItem.name}
                                      </p>
                                      <p className="text-xs text-slate-500">
                                        {isImg ? 'Image' : 'Document'} •{' '}
                                        {fileItem.size ? `${(fileItem.size / 1024).toFixed(1)} KB` : 'Uploaded'}
                                      </p>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveTheoryFile(currentQ.question_id, fileItem.path)}
                                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                                    aria-label={`Remove ${fileItem.name}`}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    <span className="hidden sm:inline">Remove</span>
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {canAddMore && (
                          <div className="grid gap-2.5 sm:grid-cols-2">
                            {/* Dedicated Document Picker (NO image/* so mobile phones open Files/Drive directly for PDF & Word) */}
                            <div
                              onTouchStart={beginFilePicker}
                              onPointerDown={beginFilePicker}
                              className="relative flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-blue-300 bg-white px-4 py-3 text-sm font-semibold text-navy-900 shadow-2xs hover:bg-blue-50/50 active:bg-blue-100/50"
                            >
                              {uploadingFile ? (
                                <>
                                  <Loader2 className="h-4 w-4 animate-spin text-royal-600" />
                                  <span>Uploading...</span>
                                </>
                              ) : (
                                <>
                                  <FileText className="h-4 w-4 shrink-0 text-royal-600" />
                                  <span>
                                    {uploadedFiles.length > 0
                                      ? `Add PDF / Word (${uploadedFiles.length}/${MAX_THEORY_FILES_PER_QUESTION})`
                                      : 'Upload PDF / Word Document'}
                                  </span>
                                </>
                              )}
                              <input
                                type="file"
                                multiple
                                accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                                disabled={uploadingFile}
                                aria-label="Upload PDF or Word Document"
                                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                                onClick={beginFilePicker}
                                onChange={(e) => {
                                  const selected = e.target.files;
                                  if (selected && selected.length > 0) {
                                    handleTheoryFilesUpload(currentQ.question_id, selected);
                                  } else {
                                    endFilePicker(800);
                                  }
                                  e.target.value = '';
                                }}
                              />
                            </div>

                            {/* Dedicated Photo / Camera Picker */}
                            <div
                              onTouchStart={beginFilePicker}
                              onPointerDown={beginFilePicker}
                              className="relative flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-royal-700 shadow-2xs hover:bg-blue-50/40 active:bg-blue-100/40"
                            >
                              {uploadingFile ? (
                                <>
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                  <span>Uploading...</span>
                                </>
                              ) : (
                                <>
                                  <ImageIcon className="h-4 w-4 shrink-0" />
                                  <span>
                                    {uploadedFiles.length > 0 ? 'Add Photos / Camera' : 'Upload Photos / Camera'}
                                  </span>
                                </>
                              )}
                              <input
                                type="file"
                                multiple
                                accept="image/*"
                                disabled={uploadingFile}
                                aria-label="Upload Photos or Camera Images"
                                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                                onClick={beginFilePicker}
                                onChange={(e) => {
                                  const selected = e.target.files;
                                  if (selected && selected.length > 0) {
                                    handleTheoryFilesUpload(currentQ.question_id, selected);
                                  } else {
                                    endFilePicker(800);
                                  }
                                  e.target.value = '';
                                }}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-slate-500">No questions available in this examination.</p>
          )}

          {/* Previous / Next Bar */}
          <div className="mt-8 flex items-center justify-between border-t border-slate-100 pt-5">
            <button
              type="button"
              disabled={currentIndex === 0}
              onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
              Previous
            </button>

            <span className="text-xs font-medium text-slate-500">
              {answeredCount} of {questions.length} answered
            </span>

            {currentIndex < questions.length - 1 ? (
              <button
                type="button"
                onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
                className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-navy-800"
              >
                Next
                <ChevronRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setSubmitModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                Review & Submit
              </button>
            )}
          </div>
        </section>

        {/* Question Navigation Panel */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Question Navigator</h2>
              <span className="text-xs font-semibold text-slate-500">
                {answeredCount}/{questions.length} Done
              </span>
            </div>

            <div className="grid grid-cols-5 sm:grid-cols-6 lg:grid-cols-5 gap-2">
              {questions.map((q, idx) => {
                const answered = isQuestionAnswered(q);
                const flagged = flaggedQuestions.has(q.question_id);
                const active = idx === currentIndex;

                return (
                  <button
                    key={q.question_id}
                    type="button"
                    onClick={() => setCurrentIndex(idx)}
                    className={`relative flex h-10 items-center justify-center rounded-xl text-xs font-bold transition ${
                      active
                        ? 'bg-navy-900 text-white ring-2 ring-royal-600 ring-offset-1'
                        : answered
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {idx + 1}
                    {flagged && (
                      <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-white" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
              <div className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded bg-navy-900" /> Current
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded bg-emerald-200 border border-emerald-400" /> Answered
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded bg-slate-200" /> Unanswered
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-full bg-amber-500" /> Flagged
              </div>
            </div>
          </div>

          {data.exam.strict_mode_enabled && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs text-slate-600 space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold text-navy-900">
                <ShieldAlert className="h-4 w-4 text-amber-600" />
                Lockdown Monitor Active
              </div>
              <p>
                Recorded violations: <strong>{violationCount}</strong> of{' '}
                <strong>{data.exam.max_violations}</strong>.
              </p>
              <p className="text-[11px] text-slate-400">
                Stay on this tab and keep fullscreen enabled until you submit.
              </p>
            </div>
          )}
        </aside>
      </div>

      {/* Submit Confirmation Dialog */}
      <ConfirmDialog
        open={submitModalOpen}
        onClose={() => setSubmitModalOpen(false)}
        onConfirm={() => handleSubmitExam('manual')}
        title="Submit Examination"
        message={`You have answered ${answeredCount} out of ${questions.length} questions. Once submitted, your answers are permanently locked and cannot be edited.`}
        confirmLabel="Submit Final Answers"
        loading={isSubmitting}
      />

      {/* Lockdown Violation Warning Dialog */}
      <Modal
        open={Boolean(violationDialog?.open)}
        onClose={() => {
          setViolationDialog(null);
          if (data.exam.require_fullscreen) requestFullscreen();
        }}
        title="Lockdown Security Warning"
        preventBackdropClose
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <div>
              <p className="font-bold uppercase text-xs">
                {violationDialog?.type.replace('_', ' ')} Detected
              </p>
              <p className="mt-1 text-xs">{violationDialog?.description}</p>
            </div>
          </div>
          <p className="text-sm text-slate-700">
            Violation count:{' '}
            <strong className="text-red-700">
              {violationDialog?.count} / {violationDialog?.max}
            </strong>
            . Your countdown timer continues running.
          </p>
          <button
            type="button"
            onClick={() => {
              setViolationDialog(null);
              if (data.exam.require_fullscreen) requestFullscreen();
            }}
            className="w-full rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-navy-800"
          >
            Acknowledge & Return to Exam
          </button>
        </div>
      </Modal>
    </div>
  );
}
