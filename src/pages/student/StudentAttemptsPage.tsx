import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardCheck, History, Play } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import type { ExamAttempt } from '../../types/database';
import { Badge } from '../../components/ui/Badge';
import { EmptyState, ErrorBanner, LoadingSpinner } from '../../components/ui/StateViews';
import { useAuth } from '../../contexts/AuthContext';

export function StudentAttemptsPage() {
  const { profile } = useAuth();
  const [attempts, setAttempts] = useState<ExamAttempt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAttempts = async () => {
    if (!profile?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('exam_attempts')
      .select('*, exams(title, duration_minutes, total_marks, subjects(name))')
      .eq('student_id', profile.id)
      .order('created_at', { ascending: false });

    if (err) setError(err.message);
    else setAttempts((data as ExamAttempt[]) ?? []);
    setLoading(false);
  };

  useEffect(() => {
    loadAttempts();
  }, [profile?.id]);

  if (loading) return <LoadingSpinner label="Loading attempt history..." />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">My Examination Attempts</h1>
        <p className="text-sm text-slate-500">
          Track active sessions, submission status, and timestamps of previous attempts.
        </p>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadAttempts} />}

      {attempts.length === 0 ? (
        <EmptyState
          icon={<History className="h-6 w-6" />}
          title="No attempts recorded"
          description="Once you begin an examination, your attempt history will appear here."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Examination</th>
                  <th className="px-5 py-3.5 font-semibold">Attempt #</th>
                  <th className="px-5 py-3.5 font-semibold">Started</th>
                  <th className="px-5 py-3.5 font-semibold">Submitted</th>
                  <th className="px-5 py-3.5 font-semibold">Status</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {attempts.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-slate-900">{a.exams?.title}</p>
                      <p className="text-xs text-slate-500">{a.exams?.subjects?.name}</p>
                    </td>
                    <td className="px-5 py-3.5 font-medium">#{a.attempt_number}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-500">
                      {new Date(a.started_at).toLocaleString()}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-500">
                      {a.submitted_at ? new Date(a.submitted_at).toLocaleString() : '—'}
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge
                        variant={
                          a.status === 'graded'
                            ? 'success'
                            : a.status === 'in_progress'
                              ? 'warning'
                              : a.status === 'auto_submitted'
                                ? 'danger'
                                : 'royal'
                        }
                      >
                        {a.status.replace('_', ' ')}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {a.status === 'in_progress' ? (
                        <Link
                          to={`/student/attempt/${a.id}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-navy-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-navy-800"
                        >
                          <Play className="h-3.5 w-3.5" /> Resume
                        </Link>
                      ) : (
                        <Link
                          to={`/student/attempts/${a.id}/review`}
                          className="inline-flex items-center gap-1 rounded-lg border border-royal-600/30 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-royal-600 hover:bg-blue-100"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" /> Review Objectives
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
