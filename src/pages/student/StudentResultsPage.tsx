import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, ClipboardCheck, Download } from 'lucide-react';
import { exportSingleResultSlipPdf } from '../../lib/exportUtils';
import { supabase } from '../../lib/supabase';
import type { ExamResult } from '../../types/database';
import { Badge } from '../../components/ui/Badge';
import { EmptyState, ErrorBanner, LoadingSpinner } from '../../components/ui/StateViews';
import { useAuth } from '../../contexts/AuthContext';

export function StudentResultsPage() {
  const { profile } = useAuth();
  const [results, setResults] = useState<ExamResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadResults = async () => {
    if (!profile?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('results')
      .select('*, profiles!results_student_id_fkey(full_name, email, student_code), exams(title, pass_mark, subjects(name, code))')
      .eq('student_id', profile.id)
      .eq('is_published', true)
      .order('published_at', { ascending: false });

    if (err) setError(err.message);
    else setResults((data as ExamResult[]) ?? []);
    setLoading(false);
  };

  useEffect(() => {
    loadResults();
  }, [profile?.id]);

  if (loading) return <LoadingSpinner label="Loading published results..." />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Published Results</h1>
        <p className="text-sm text-slate-500">
          View your official grades, tutor remarks, and download PDF result slips.
        </p>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadResults} />}

      {results.length === 0 ? (
        <EmptyState
          icon={<Award className="h-6 w-6" />}
          title="No published results yet"
          description="Results will appear here once your tutor completes grading and publishes them."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {results.map((r) => (
            <div
              key={r.id}
              className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-royal-600">
                    {r.exams?.subjects?.code} — {r.exams?.subjects?.name}
                  </p>
                  <h3 className="text-lg font-bold text-slate-900">{r.exams?.title}</h3>
                </div>
                <Badge variant={r.passed ? 'success' : 'danger'}>
                  {r.passed ? 'PASSED' : 'FAILED'}
                </Badge>
              </div>

              <div className="grid grid-cols-3 gap-3 rounded-xl bg-slate-50 p-3.5 text-center border border-slate-100">
                <div>
                  <p className="text-xs text-slate-500">Score</p>
                  <p className="text-base font-extrabold text-slate-900">
                    {r.total_score}/{r.max_score}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Percentage</p>
                  <p className="text-base font-extrabold text-royal-600">{r.percentage}%</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Grade</p>
                  <p className="text-base font-extrabold text-navy-900">{r.grade}</p>
                </div>
              </div>

              {r.remarks && (
                <p className="text-xs text-slate-600">
                  <strong>Remarks:</strong> {r.remarks}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <span className="text-xs text-slate-400">
                  Published {r.published_at ? new Date(r.published_at).toLocaleDateString() : ''}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to={`/student/attempts/${r.attempt_id}/review`}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-royal-600/30 bg-blue-50 px-3 py-2 text-xs font-semibold text-royal-600 hover:bg-blue-100"
                  >
                    <ClipboardCheck className="h-3.5 w-3.5" />
                    Review Objectives
                  </Link>
                  <button
                    type="button"
                    onClick={() => exportSingleResultSlipPdf(r)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy-800"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Result Slip (PDF)
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
