import { useEffect, useState } from 'react';
import { Award, CheckCircle2, EyeOff, FileSpreadsheet, FileText, Send } from 'lucide-react';
import { exportResultsToExcel, exportResultsToPdf } from '../../lib/exportUtils';
import { supabase } from '../../lib/supabase';
import type { Exam, ExamResult } from '../../types/database';
import { Badge } from '../../components/ui/Badge';
import { EmptyState, ErrorBanner, LoadingSpinner } from '../../components/ui/StateViews';
import { useAuth } from '../../contexts/AuthContext';

export function ResultsPage() {
  const { user } = useAuth();
  const [results, setResults] = useState<ExamResult[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [examFilter, setExamFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadResults = async () => {
    setLoading(true);
    setError(null);
    try {
      const [resQuery, exQuery] = await Promise.all([
        supabase
          .from('results')
          .select('*, profiles!results_student_id_fkey(full_name, email, student_code), exams(id, title, subjects(name, code))')
          .order('created_at', { ascending: false }),
        supabase.from('exams').select('id, title').order('title'),
      ]);
      if (resQuery.error) throw resQuery.error;
      if (exQuery.error) throw exQuery.error;
      setResults((resQuery.data as ExamResult[]) ?? []);
      setExams((exQuery.data as Exam[]) ?? []);
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : 'Failed to load results.';
      setError(msg || 'Failed to load results.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadResults();
  }, []);

  const togglePublish = async (r: ExamResult) => {
    const next = !r.is_published;
    const { error: err } = await supabase
      .from('results')
      .update({
        is_published: next,
        published_at: next ? new Date().toISOString() : null,
        published_by: next ? user?.id ?? null : null,
      })
      .eq('id', r.id);

    if (err) {
      setError(err.message);
    } else {
      await loadResults();
    }
  };

  const publishAllFiltered = async () => {
    const ids = filtered.filter((r) => !r.is_published).map((r) => r.id);
    if (ids.length === 0) return;
    const { error: err } = await supabase
      .from('results')
      .update({
        is_published: true,
        published_at: new Date().toISOString(),
        published_by: user?.id ?? null,
      })
      .in('id', ids);

    if (err) setError(err.message);
    else await loadResults();
  };

  const filtered = results.filter((r) => (examFilter === 'all' ? true : r.exam_id === examFilter));

  if (loading) return <LoadingSpinner label="Loading results..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Examination Results</h1>
          <p className="text-sm text-slate-500">
            Review computed scores, grades, pass/fail outcomes, publish results, and export to Excel or PDF.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => exportResultsToExcel(filtered)}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Export Excel
          </button>
          <button
            type="button"
            onClick={() => exportResultsToPdf(filtered)}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-300 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-40"
          >
            <FileText className="h-4 w-4" />
            Export PDF
          </button>
          <button
            type="button"
            onClick={publishAllFiltered}
            disabled={filtered.every((r) => r.is_published)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
            Publish All
          </button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadResults} />}

      <div className="flex items-center gap-3">
        <select
          value={examFilter}
          onChange={(e) => setExamFilter(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm"
        >
          <option value="all">All Examinations</option>
          {exams.map((ex) => (
            <option key={ex.id} value={ex.id}>
              {ex.title}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Award className="h-6 w-6" />}
          title="No results computed yet"
          description="Results are generated automatically upon submission and updated after manual grading."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Student</th>
                  <th className="px-5 py-3.5 font-semibold">Examination</th>
                  <th className="px-5 py-3.5 font-semibold">Score</th>
                  <th className="px-5 py-3.5 font-semibold">Percentage</th>
                  <th className="px-5 py-3.5 font-semibold">Grade</th>
                  <th className="px-5 py-3.5 font-semibold">Outcome</th>
                  <th className="px-5 py-3.5 font-semibold">Visibility</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-slate-900">{r.profiles?.full_name}</p>
                      <p className="text-xs text-slate-500">{r.profiles?.student_code ?? r.profiles?.email}</p>
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-slate-800">{r.exams?.title}</p>
                      <p className="text-xs text-slate-500">{r.exams?.subjects?.name}</p>
                    </td>
                    <td className="px-5 py-3.5 font-semibold text-slate-900">
                      {r.total_score} / {r.max_score}
                    </td>
                    <td className="px-5 py-3.5 font-semibold text-royal-600">{r.percentage}%</td>
                    <td className="px-5 py-3.5">
                      <Badge variant="navy">{r.grade}</Badge>
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge variant={r.passed ? 'success' : 'danger'}>
                        {r.passed ? 'PASS' : 'FAIL'}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge variant={r.is_published ? 'success' : 'neutral'}>
                        {r.is_published ? 'Published' : 'Hidden'}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => togglePublish(r)}
                        className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                          r.is_published
                            ? 'border border-slate-300 text-slate-700 hover:bg-slate-100'
                            : 'bg-emerald-600 text-white hover:bg-emerald-700'
                        }`}
                      >
                        {r.is_published ? (
                          <>
                            <EyeOff className="h-3.5 w-3.5" /> Unpublish
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5" /> Publish
                          </>
                        )}
                      </button>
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
