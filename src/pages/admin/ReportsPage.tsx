import { useEffect, useState } from 'react';
import { BarChart3, ShieldAlert, TrendingUp } from 'lucide-react';
import { exportResultsToExcel, exportResultsToPdf } from '../../lib/exportUtils';
import { supabase } from '../../lib/supabase';
import type { ExamResult, ExamViolation } from '../../types/database';
import { EmptyState, ErrorBanner, LoadingSpinner } from '../../components/ui/StateViews';

interface ExamSummary {
  examId: string;
  title: string;
  subject: string;
  attempts: number;
  avgPercentage: number;
  passRate: number;
}

export function ReportsPage() {
  const [results, setResults] = useState<ExamResult[]>([]);
  const [violations, setViolations] = useState<ExamViolation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReports = async () => {
    setLoading(true);
    setError(null);
    try {
      const [resQ, violQ] = await Promise.all([
        supabase
          .from('results')
          .select('*, profiles!results_student_id_fkey(full_name, email, student_code), exams(id, title, subjects(name, code))'),
        supabase.from('exam_violations').select('*'),
      ]);
      if (resQ.error) throw resQ.error;
      if (violQ.error) throw violQ.error;
      setResults((resQ.data as ExamResult[]) ?? []);
      setViolations((violQ.data as ExamViolation[]) ?? []);
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : 'Failed to load reports.';
      setError(msg || 'Failed to load reports.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReports();
  }, []);

  if (loading) return <LoadingSpinner label="Generating analytical reports..." />;

  const byExam = new Map<string, ExamResult[]>();
  for (const r of results) {
    const arr = byExam.get(r.exam_id) ?? [];
    arr.push(r);
    byExam.set(r.exam_id, arr);
  }

  const summaries: ExamSummary[] = Array.from(byExam.entries()).map(([examId, list]) => {
    const avg = list.reduce((acc, cur) => acc + Number(cur.percentage), 0) / list.length;
    const passCount = list.filter((x) => x.passed).length;
    return {
      examId,
      title: list[0]?.exams?.title ?? 'Examination',
      subject: list[0]?.exams?.subjects?.name ?? 'Subject',
      attempts: list.length,
      avgPercentage: Number(avg.toFixed(1)),
      passRate: Number(((passCount / list.length) * 100).toFixed(1)),
    };
  });

  const violationBreakdown = new Map<string, number>();
  for (const v of violations) {
    violationBreakdown.set(v.violation_type, (violationBreakdown.get(v.violation_type) ?? 0) + 1);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Performance & Security Reports</h1>
          <p className="text-sm text-slate-500">
            Cohort pass rates, average scores across examinations, and proctoring violation trends.
          </p>
        </div>
        {results.length > 0 && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => exportResultsToExcel(results, 'nextgen-biochemists-performance-report.xlsx')}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Download Excel Summary
            </button>
            <button
              type="button"
              onClick={() =>
                exportResultsToPdf(
                  results,
                  'NEXTGEN BIOCHEMISTS Performance Report',
                  'nextgen-biochemists-performance-report.pdf',
                )
              }
              className="rounded-xl bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800"
            >
              Download PDF Report
            </button>
          </div>
        )}
      </div>

      {error && <ErrorBanner message={error} onRetry={loadReports} />}

      {summaries.length === 0 ? (
        <EmptyState
          icon={<BarChart3 className="h-6 w-6" />}
          title="No analytical data yet"
          description="Once examinations are completed and graded, pass rates and analytics will appear here."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-5">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-royal-600" />
              <h2 className="text-base font-bold text-slate-900">Examination Pass Rates & Averages</h2>
            </div>
            <div className="space-y-4">
              {summaries.map((s) => (
                <div key={s.examId} className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <div>
                      <span className="font-semibold text-slate-900">{s.title}</span>
                      <span className="ml-2 text-xs text-slate-500">
                        ({s.subject} • {s.attempts} graded)
                      </span>
                    </div>
                    <span className="text-xs font-bold text-navy-900">
                      Avg: {s.avgPercentage}% | Pass: {s.passRate}%
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-royal-600"
                      style={{ width: `${Math.min(100, s.avgPercentage)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-amber-600" />
              <h2 className="text-base font-bold text-slate-900">Security Violation Breakdown</h2>
            </div>
            {violations.length === 0 ? (
              <p className="text-sm text-slate-500">Zero security violations recorded.</p>
            ) : (
              <div className="space-y-2.5">
                {Array.from(violationBreakdown.entries()).map(([type, count]) => (
                  <div
                    key={type}
                    className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-sm"
                  >
                    <span className="font-medium capitalize text-slate-700">
                      {type.replace('_', ' ')}
                    </span>
                    <span className="font-bold text-amber-700">{count}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
