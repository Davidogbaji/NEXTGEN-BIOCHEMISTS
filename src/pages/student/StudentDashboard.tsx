import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, BookOpenCheck, Calendar, Clock, History, Lock, Play, Trophy } from 'lucide-react';
import { formatDurationUntil, getExamScheduleState } from '../../lib/grading';
import { supabase } from '../../lib/supabase';
import type { Exam, ExamAttempt, ExamResult } from '../../types/database';
import { Badge } from '../../components/ui/Badge';
import { ErrorBanner, LoadingSpinner } from '../../components/ui/StateViews';
import { useAuth } from '../../contexts/AuthContext';

export function StudentDashboard() {
  const { profile } = useAuth();
  const [exams, setExams] = useState<Exam[]>([]);
  const [attempts, setAttempts] = useState<ExamAttempt[]>([]);
  const [results, setResults] = useState<ExamResult[]>([]);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    if (!profile?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [exRes, attRes, resRes, srvRes] = await Promise.all([
        supabase
          .from('exams')
          .select('*, subjects(code, name), classes(name)')
          .eq('status', 'published')
          .order('start_time', { ascending: true }),
        supabase
          .from('exam_attempts')
          .select('*, exams(title)')
          .eq('student_id', profile.id)
          .order('created_at', { ascending: false }),
        supabase
          .from('results')
          .select('*, exams(title, subjects(name))')
          .eq('student_id', profile.id)
          .eq('is_published', true)
          .order('published_at', { ascending: false }),
        supabase.rpc('get_server_time'),
      ]);

      if (exRes.error) throw exRes.error;
      if (attRes.error) throw attRes.error;
      if (resRes.error) throw resRes.error;
      if (typeof srvRes.data === 'string') {
        setServerOffsetMs(new Date(srvRes.data).getTime() - Date.now());
      }

      setExams((exRes.data as Exam[]) ?? []);
      setAttempts((attRes.data as ExamAttempt[]) ?? []);
      setResults((resRes.data as ExamResult[]) ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load student dashboard.');
    } finally {
      setLoading(false);
    }
  }, [profile?.id]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, []);

  if (loading) return <LoadingSpinner label="Loading your examinations..." />;

  const availableExams = exams.filter(
    (e) => getExamScheduleState(e.start_time, e.end_time, serverOffsetMs, nowMs).phase === 'open',
  );
  const upcomingExams = exams.filter(
    (e) =>
      getExamScheduleState(e.start_time, e.end_time, serverOffsetMs, nowMs).phase ===
      'locked_before_start',
  );
  const activeAttempt = attempts.find((a) => a.status === 'in_progress');

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Welcome back, {profile?.full_name ?? 'Student'}
          </h1>
          <p className="text-sm text-slate-500">
            View active assessments, resume in-progress sessions, and check published results.
          </p>
        </div>
        <Link
          to="/student/leaderboard"
          className="inline-flex items-center gap-2 self-start rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-100"
        >
          <Trophy className="h-4 w-4 text-amber-600" />
          View Leaderboard
        </Link>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadDashboard} />}

      {activeAttempt && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-2xl border border-amber-300 bg-amber-50 p-5">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-amber-800">
              Active Examination In Progress
            </p>
            <h3 className="mt-1 text-base font-bold text-slate-900">
              {activeAttempt.exams?.title ?? 'Ongoing Exam'}
            </h3>
            <p className="text-xs text-slate-600">
              Server deadline: {new Date(activeAttempt.server_deadline).toLocaleString()}
            </p>
          </div>
          <Link
            to={`/student/attempt/${activeAttempt.id}`}
            className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-navy-800"
          >
            <Play className="h-4 w-4" />
            Resume Examination
          </Link>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-500">Available Now</span>
            <BookOpenCheck className="h-5 w-5 text-emerald-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-slate-900">{availableExams.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-500">Upcoming Exams</span>
            <Calendar className="h-5 w-5 text-royal-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-slate-900">{upcomingExams.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-500">Total Attempts</span>
            <History className="h-5 w-5 text-navy-900" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-slate-900">{attempts.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-500">Published Results</span>
            <Award className="h-5 w-5 text-amber-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-slate-900">{results.length}</p>
        </div>
      </div>

      {/* Available Examinations */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Available Examinations</h2>
            <Link to="/student/exams" className="text-xs font-semibold text-royal-600 hover:underline">
              View all →
            </Link>
          </div>
          {availableExams.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              No examinations are currently open for taking.
            </p>
          ) : (
            <div className="space-y-3">
              {availableExams.map((ex) => (
                <div
                  key={ex.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-4 hover:border-royal-600/40"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-slate-900">{ex.title}</h3>
                      {ex.strict_mode_enabled && (
                        <Badge variant="navy">
                          <Lock className="h-3 w-3" /> Strict
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-500 flex items-center gap-3">
                      <span>{ex.subjects?.name}</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" /> {ex.duration_minutes}m
                      </span>
                      <span>{ex.total_marks} marks</span>
                    </p>
                  </div>
                  <Link
                    to={`/student/exams/${ex.id}/start`}
                    className="shrink-0 rounded-xl bg-royal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-royal-700"
                  >
                    Open Exam
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Upcoming & Recent Results */}
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
            <h2 className="text-base font-bold text-slate-900">Upcoming Examinations</h2>
            {upcomingExams.length === 0 ? (
              <p className="py-4 text-center text-sm text-slate-500">No upcoming scheduled exams.</p>
            ) : (
              upcomingExams.map((ex) => {
                const sched = getExamScheduleState(ex.start_time, ex.end_time, serverOffsetMs, nowMs);
                return (
                  <div
                    key={ex.id}
                    className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3 text-sm"
                  >
                    <div>
                      <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                        <Lock className="h-3.5 w-3.5 text-amber-700" />
                        {ex.title}
                      </p>
                      <p className="text-xs text-slate-600">
                        Locked until {new Date(ex.start_time).toLocaleString()}
                      </p>
                    </div>
                    <Badge variant="warning">
                      Unlocks in {formatDurationUntil(sched.secondsUntilStart)}
                    </Badge>
                  </div>
                );
              })
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Recent Published Results</h2>
              <Link to="/student/results" className="text-xs font-semibold text-royal-600 hover:underline">
                View all →
              </Link>
            </div>
            {results.length === 0 ? (
              <p className="py-4 text-center text-sm text-slate-500">No results published yet.</p>
            ) : (
              results.slice(0, 4).map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between rounded-xl border border-slate-100 px-4 py-3 text-sm"
                >
                  <div>
                    <p className="font-semibold text-slate-900">{r.exams?.title}</p>
                    <p className="text-xs text-slate-500">
                      {r.total_score} / {r.max_score} ({r.percentage}%)
                    </p>
                  </div>
                  <Badge variant={r.passed ? 'success' : 'danger'}>
                    Grade {r.grade} • {r.passed ? 'PASS' : 'FAIL'}
                  </Badge>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
