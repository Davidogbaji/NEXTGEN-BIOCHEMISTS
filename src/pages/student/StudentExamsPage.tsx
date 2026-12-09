import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpenCheck, Clock, Lock, Play } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import type { Exam, ExamAttempt } from '../../types/database';
import { Badge } from '../../components/ui/Badge';
import { EmptyState, ErrorBanner, LoadingSpinner } from '../../components/ui/StateViews';
import { useAuth } from '../../contexts/AuthContext';

export function StudentExamsPage() {
  const { profile } = useAuth();
  const [exams, setExams] = useState<Exam[]>([]);
  const [attempts, setAttempts] = useState<ExamAttempt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadExams = async () => {
    if (!profile?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [exRes, attRes] = await Promise.all([
        supabase
          .from('exams')
          .select('*, subjects(code, name), classes(name)')
          .eq('status', 'published')
          .order('start_time', { ascending: true }),
        supabase
          .from('exam_attempts')
          .select('*')
          .eq('student_id', profile.id),
      ]);
      if (exRes.error) throw exRes.error;
      if (attRes.error) throw attRes.error;
      setExams((exRes.data as Exam[]) ?? []);
      setAttempts((attRes.data as ExamAttempt[]) ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load examinations.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadExams();
  }, [profile?.id]);

  if (loading) return <LoadingSpinner label="Loading examinations..." />;

  const now = new Date();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Examinations</h1>
        <p className="text-sm text-slate-500">
          Browse available and upcoming examinations assigned to your class.
        </p>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadExams} />}

      {exams.length === 0 ? (
        <EmptyState
          icon={<BookOpenCheck className="h-6 w-6" />}
          title="No examinations available"
          description="Published examinations for your enrolled classes will appear here."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {exams.map((ex) => {
            const start = new Date(ex.start_time);
            const end = new Date(ex.end_time);
            const isOpen = start <= now && end > now;
            const isUpcoming = start > now;
            const exAttempts = attempts.filter((a) => a.exam_id === ex.id);
            const activeAttempt = exAttempts.find((a) => a.status === 'in_progress');
            const attemptsUsed = exAttempts.length;
            const canStart = isOpen && attemptsUsed < ex.attempts_allowed;

            return (
              <div
                key={ex.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={isOpen ? 'success' : isUpcoming ? 'royal' : 'neutral'}>
                      {isOpen ? 'Open Now' : isUpcoming ? 'Upcoming' : 'Window Closed'}
                    </Badge>
                    <Badge variant="navy">{ex.subjects?.name}</Badge>
                    {ex.strict_mode_enabled && (
                      <Badge variant="warning">
                        <Lock className="h-3 w-3" /> Lockdown
                      </Badge>
                    )}
                  </div>
                  <h3 className="text-lg font-bold text-slate-900">{ex.title}</h3>
                  <p className="text-sm text-slate-600">{ex.description || 'No description.'}</p>

                  <div className="grid grid-cols-2 gap-2 pt-2 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" /> {ex.duration_minutes} minutes
                    </span>
                    <span>
                      Total Marks: <strong>{ex.total_marks}</strong>
                    </span>
                    <span>
                      Attempts: {attemptsUsed} / {ex.attempts_allowed}
                    </span>
                    <span>Closes: {end.toLocaleDateString()}</span>
                  </div>
                </div>

                <div className="mt-5 border-t border-slate-100 pt-4 flex justify-end">
                  {activeAttempt ? (
                    <Link
                      to={`/student/attempt/${activeAttempt.id}`}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Resume Attempt
                    </Link>
                  ) : canStart ? (
                    <Link
                      to={`/student/exams/${ex.id}/start`}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Start Examination
                    </Link>
                  ) : (
                    <span className="text-xs font-semibold text-slate-400">
                      {isUpcoming
                        ? `Opens ${start.toLocaleString()}`
                        : attemptsUsed >= ex.attempts_allowed
                          ? 'Attempt limit reached'
                          : 'Closed'}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
