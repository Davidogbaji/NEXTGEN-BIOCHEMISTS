import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Clock, Lock, Play, ShieldCheck } from 'lucide-react';
import { formatDurationUntil, getExamScheduleState } from '../../lib/grading';
import { EdgeFunctionError, invokeEdgeFunction, supabase } from '../../lib/supabase';
import type { Exam } from '../../types/database';
import { Badge } from '../../components/ui/Badge';
import { ErrorBanner, LoadingSpinner } from '../../components/ui/StateViews';
import { useAuth } from '../../contexts/AuthContext';

export function PreExamInstructionsPage() {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();
  const { signOut } = useAuth();

  const [exam, setExam] = useState<Exam | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [acknowledged, setAcknowledged] = useState(false);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);

  useEffect(() => {
    if (!examId) return;
    let active = true;
    Promise.all([
      supabase
        .from('exams')
        .select('*, subjects(code, name), classes(name)')
        .eq('id', examId)
        .single(),
      supabase.rpc('get_server_time'),
    ]).then(([examRes, srvRes]) => {
      if (!active) return;
      if (examRes.error) setError(examRes.error.message);
      else setExam(examRes.data as Exam);
      if (typeof srvRes.data === 'string') {
        setServerOffsetMs(new Date(srvRes.data).getTime() - Date.now());
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [examId]);

  // Live 1s countdown & periodic server clock resync so exam unlocks right on time
  useEffect(() => {
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    const resync = window.setInterval(async () => {
      const { data } = await supabase.rpc('get_server_time');
      if (typeof data === 'string') {
        setServerOffsetMs(new Date(data).getTime() - Date.now());
      }
    }, 60_000);
    return () => {
      window.clearInterval(tick);
      window.clearInterval(resync);
    };
  }, []);

  const handleStartExam = async () => {
    if (!exam) return;
    const schedule = getExamScheduleState(exam.start_time, exam.end_time, serverOffsetMs, nowMs);
    if (exam.status !== 'published' || schedule.phase !== 'open') {
      setError('This examination is currently locked and cannot be started yet.');
      return;
    }

    setStarting(true);
    setError(null);
    setSessionExpired(false);
    try {
      // Request fullscreen on user click gesture if strict mode requires it
      if (exam.strict_mode_enabled && exam.require_fullscreen) {
        try {
          await document.documentElement.requestFullscreen?.();
        } catch {
          // Handled inside exam engine if browser blocks or user cancels
        }
      }

      const result = await invokeEdgeFunction<{
        attempt: { id: string };
      }>('start-exam-attempt', { examId: exam.id });

      navigate(`/student/attempt/${result.attempt.id}`, {
        replace: true,
        state: { bootstrapData: result },
      });
    } catch (err) {
      if (err instanceof EdgeFunctionError && err.status === 401) {
        setSessionExpired(true);
      }
      setError(err instanceof Error ? err.message : 'Unable to start examination.');
      setStarting(false);
    }
  };

  if (loading) return <LoadingSpinner label="Preparing examination details..." />;

  if (!exam) {
    return (
      <div className="space-y-4">
        <ErrorBanner message={error ?? 'Examination not found.'} />
        <button
          type="button"
          onClick={() => navigate('/student/exams')}
          className="text-sm font-semibold text-royal-600 hover:underline"
        >
          ← Back to Examinations
        </button>
      </div>
    );
  }

  const schedule = getExamScheduleState(exam.start_time, exam.end_time, serverOffsetMs, nowMs);
  const isLockedBeforeStart = exam.status === 'published' && schedule.phase === 'locked_before_start';
  const isClosedOrUnpublished = exam.status !== 'published' || schedule.phase === 'closed';
  const isUnlocked = exam.status === 'published' && schedule.phase === 'open';

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <button
        type="button"
        onClick={() => navigate('/student/exams')}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-royal-600 hover:underline"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to Examinations
      </button>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm space-y-6">
        <div className="space-y-2 border-b border-slate-100 pb-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="navy">{exam.subjects?.code} — {exam.subjects?.name}</Badge>
            {exam.classes?.name && <Badge variant="royal">{exam.classes.name}</Badge>}
            {isLockedBeforeStart && (
              <Badge variant="warning">
                <Lock className="h-3 w-3" /> Locked Until Scheduled Time
              </Badge>
            )}
            {exam.seb_enabled && <Badge variant="danger">Safe Exam Browser Required</Badge>}
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900">{exam.title}</h1>
          {exam.description && <p className="text-sm text-slate-600">{exam.description}</p>}
        </div>

        {isLockedBeforeStart && (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-center space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full bg-amber-200/70 px-3 py-1 text-xs font-bold uppercase tracking-wider text-amber-950">
              <Lock className="h-3.5 w-3.5" />
              Examination Locked Until Scheduled Time
            </div>
            <p className="text-sm text-amber-900">
              This examination opens on{' '}
              <strong>{new Date(exam.start_time).toLocaleString()}</strong>. It will unlock automatically when the countdown reaches zero.
            </p>
            <p className="font-mono text-2xl font-extrabold text-navy-900">
              {formatDurationUntil(schedule.secondsUntilStart)}
            </p>
          </div>
        )}

        {isClosedOrUnpublished && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-center space-y-1">
            <p className="text-sm font-bold text-red-900">Examination Window Closed</p>
            <p className="text-xs text-red-700">
              This examination is no longer accepting new attempts.
            </p>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
          <div className="rounded-xl bg-slate-50 p-3 border border-slate-200">
            <Clock className="mx-auto h-4 w-4 text-royal-600" />
            <p className="mt-1 text-lg font-bold text-slate-900">{exam.duration_minutes} mins</p>
            <p className="text-[11px] text-slate-500">Duration</p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3 border border-slate-200">
            <p className="text-lg font-bold text-slate-900">{exam.total_marks}</p>
            <p className="text-[11px] text-slate-500">Total Marks</p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3 border border-slate-200">
            <p className="text-lg font-bold text-slate-900">{exam.pass_mark}</p>
            <p className="text-[11px] text-slate-500">Pass Mark</p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3 border border-slate-200">
            <p className="text-lg font-bold text-slate-900">{exam.attempts_allowed}</p>
            <p className="text-[11px] text-slate-500">Allowed Attempts</p>
          </div>
        </div>

        <div className="space-y-2">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-700">
            Examination Instructions
          </h2>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700 whitespace-pre-line leading-relaxed">
            {exam.instructions || 'Answer all questions within the allotted time.'}
          </div>
        </div>

        {exam.strict_mode_enabled && (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 p-5 space-y-2">
            <div className="flex items-center gap-2 text-amber-900 font-bold text-sm">
              <Lock className="h-4 w-4" />
              Strict Examination Lockdown Mode Active
            </div>
            <ul className="list-disc pl-5 text-xs text-amber-900 space-y-1">
              {exam.require_fullscreen && (
                <li>Fullscreen mode will be requested when you begin. Exiting fullscreen is logged.</li>
              )}
              <li>
                Switching browser tabs, minimizing, losing window focus, or attempting to navigate away is
                recorded with timestamps.
              </li>
              {exam.disable_copy_paste && (
                <li>Right-click context menus and copy/paste shortcuts are disabled.</li>
              )}
              <li>
                Maximum allowed violations: <strong>{exam.max_violations}</strong>. Reaching this limit will{' '}
                <strong>
                  {exam.violation_action === 'auto_submit'
                    ? 'save your answers and automatically submit your examination'
                    : 'flag your attempt for tutor review'}
                </strong>
                .
              </li>
              <li>Your countdown timer is anchored to the server clock and continues running during warnings.</li>
            </ul>
          </div>
        )}

        {error && (
          <div className="space-y-2">
            <ErrorBanner message={error} />
            {sessionExpired && (
              <button
                type="button"
                onClick={async () => {
                  await signOut();
                  navigate('/login');
                }}
                className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
              >
                Sign Out &amp; Sign In Again
              </button>
            )}
          </div>
        )}

        <label
          className={`flex items-start gap-3 rounded-xl border border-slate-200 p-4 text-sm ${
            isUnlocked ? 'text-slate-700 cursor-pointer' : 'bg-slate-50 text-slate-400 cursor-not-allowed'
          }`}
        >
          <input
            type="checkbox"
            className="mt-1"
            disabled={!isUnlocked}
            checked={acknowledged}
            onChange={(e) => setAcknowledged(e.target.checked)}
          />
          <span>
            I have read the instructions and lockdown rules, and I am ready to begin my timed examination.
          </span>
        </label>

        <div className="flex items-center justify-between pt-2">
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Server-synced timer &amp; auto-save active
          </span>
          <button
            type="button"
            disabled={!isUnlocked || !acknowledged || starting}
            onClick={handleStartExam}
            className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-6 py-3 text-sm font-bold text-white shadow-sm hover:bg-navy-800 disabled:opacity-50"
          >
            {isLockedBeforeStart ? (
              <>
                <Lock className="h-4 w-4" />
                Locked Until {new Date(exam.start_time).toLocaleTimeString()}
              </>
            ) : (
              <>
                <Play className="h-4 w-4" />
                {starting ? 'Starting Session...' : 'Start Examination'}
              </>
            )}
          </button>
        </div>

        {exam.seb_enabled && (
          <div className="flex items-start gap-2 text-xs text-slate-500">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              Safe Exam Browser (SEB) is required for this assessment. Launch this URL inside SEB using the
              configuration file provided by your tutor.
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
