import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileText,
  Users,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { Badge } from '../../components/ui/Badge';
import { ErrorBanner, LoadingSpinner } from '../../components/ui/StateViews';

interface DashboardStats {
  totalStudents: number;
  totalSubjects: number;
  totalExams: number;
  activeExams: number;
  pendingGrading: number;
  completedExams: number;
}

interface RecentActivityItem {
  id: string;
  studentName: string;
  examTitle: string;
  submittedAt: string;
  submissionMode: string;
  gradingStatus: string;
  totalScore: number;
  violationCount: number;
  isFlagged: boolean;
}

export function AdminDashboard() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [recentSubmissions, setRecentSubmissions] = useState<RecentActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = async () => {
    setLoading(true);
    setError(null);
    try {
      const nowIso = new Date().toISOString();
      const [
        studentsRes,
        subjectsRes,
        totalExamsRes,
        activeExamsRes,
        completedExamsRes,
        pendingGradingRes,
        recentSubsRes,
      ] = await Promise.all([
        supabase
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .eq('role', 'student'),
        supabase.from('subjects').select('id', { count: 'exact', head: true }),
        supabase.from('exams').select('id', { count: 'exact', head: true }),
        supabase
          .from('exams')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'published')
          .lte('start_time', nowIso)
          .gte('end_time', nowIso),
        supabase
          .from('exams')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'closed'),
        supabase
          .from('submissions')
          .select('id', { count: 'exact', head: true })
          .in('grading_status', ['pending_manual', 'in_review']),
        supabase
          .from('submissions')
          .select(
            'id, submitted_at, submission_mode, grading_status, total_score, profiles!submissions_student_id_fkey(full_name), exams(title), exam_attempts(violation_count, is_flagged)',
          )
          .order('submitted_at', { ascending: false })
          .limit(8),
      ]);

      const firstError =
        studentsRes.error ||
        subjectsRes.error ||
        totalExamsRes.error ||
        activeExamsRes.error ||
        completedExamsRes.error ||
        pendingGradingRes.error ||
        recentSubsRes.error;

      if (firstError) throw firstError;

      setStats({
        totalStudents: studentsRes.count ?? 0,
        totalSubjects: subjectsRes.count ?? 0,
        totalExams: totalExamsRes.count ?? 0,
        activeExams: activeExamsRes.count ?? 0,
        pendingGrading: pendingGradingRes.count ?? 0,
        completedExams: completedExamsRes.count ?? 0,
      });

      const mapped: RecentActivityItem[] = (recentSubsRes.data ?? []).map((row) => {
        const prof = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
        const ex = Array.isArray(row.exams) ? row.exams[0] : row.exams;
        const att = Array.isArray(row.exam_attempts) ? row.exam_attempts[0] : row.exam_attempts;
        return {
          id: row.id,
          studentName: (prof as { full_name?: string } | null)?.full_name ?? 'Student',
          examTitle: (ex as { title?: string } | null)?.title ?? 'Examination',
          submittedAt: row.submitted_at,
          submissionMode: row.submission_mode,
          gradingStatus: row.grading_status,
          totalScore: Number(row.total_score ?? 0),
          violationCount: Number((att as { violation_count?: number } | null)?.violation_count ?? 0),
          isFlagged: Boolean((att as { is_flagged?: boolean } | null)?.is_flagged ?? false),
        };
      });
      setRecentSubmissions(mapped);
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : 'Failed to load dashboard metrics.';
      setError(msg || 'Failed to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  if (loading) return <LoadingSpinner label="Loading examination metrics..." />;

  const kpis = [
    {
      label: 'Total Students',
      value: stats?.totalStudents ?? 0,
      icon: Users,
      tone: 'bg-blue-50 text-royal-600',
      to: '/admin/students',
    },
    {
      label: 'Total Subjects',
      value: stats?.totalSubjects ?? 0,
      icon: BookOpen,
      tone: 'bg-indigo-50 text-navy-700',
      to: '/admin/subjects',
    },
    {
      label: 'Total Examinations',
      value: stats?.totalExams ?? 0,
      icon: FileText,
      tone: 'bg-slate-100 text-slate-700',
      to: '/admin/examinations',
    },
    {
      label: 'Active Examinations',
      value: stats?.activeExams ?? 0,
      icon: Activity,
      tone: 'bg-emerald-50 text-emerald-600',
      to: '/admin/examinations',
    },
    {
      label: 'Pending Grading',
      value: stats?.pendingGrading ?? 0,
      icon: ClipboardCheck,
      tone: 'bg-amber-50 text-amber-600',
      to: '/admin/grading',
    },
    {
      label: 'Completed Examinations',
      value: stats?.completedExams ?? 0,
      icon: CheckCircle2,
      tone: 'bg-blue-50 text-navy-900',
      to: '/admin/results',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Administrator Dashboard</h1>
          <p className="text-sm text-slate-500">
            Overview of students, examinations, grading queue, and recent activities.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/admin/questions"
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            + Add Question
          </Link>
          <Link
            to="/admin/examinations"
            className="rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800"
          >
            + New Examination
          </Link>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadDashboard} />}

      {/* KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Link
              key={kpi.label}
              to={kpi.to}
              className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-royal-600/40 hover:shadow-md"
            >
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {kpi.label}
                  </p>
                  <p className="mt-2 text-3xl font-extrabold text-slate-900">{kpi.value}</p>
                </div>
                <div className={`flex h-12 w-12 items-center justify-center rounded-xl ${kpi.tone}`}>
                  <Icon className="h-6 w-6" />
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      {/* Recent Examination Activities */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-2">
            <Clock className="h-5 w-5 text-royal-600" />
            <h2 className="text-base font-bold text-slate-900">Recent Examination Activities</h2>
          </div>
          <Link to="/admin/submissions" className="text-xs font-semibold text-royal-600 hover:underline">
            View all submissions →
          </Link>
        </div>

        {recentSubmissions.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-500">
            No examination submissions recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-6 py-3 font-semibold">Student</th>
                  <th className="px-6 py-3 font-semibold">Examination</th>
                  <th className="px-6 py-3 font-semibold">Mode</th>
                  <th className="px-6 py-3 font-semibold">Security</th>
                  <th className="px-6 py-3 font-semibold">Status</th>
                  <th className="px-6 py-3 font-semibold">Submitted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentSubmissions.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/80">
                    <td className="px-6 py-3.5 font-medium text-slate-900">{item.studentName}</td>
                    <td className="px-6 py-3.5 text-slate-700">{item.examTitle}</td>
                    <td className="px-6 py-3.5">
                      <Badge
                        variant={
                          item.submissionMode === 'violation_limit'
                            ? 'danger'
                            : item.submissionMode === 'timer_expired'
                              ? 'warning'
                              : 'neutral'
                        }
                      >
                        {item.submissionMode.replace('_', ' ')}
                      </Badge>
                    </td>
                    <td className="px-6 py-3.5">
                      {item.isFlagged || item.violationCount > 0 ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          {item.violationCount} violation(s)
                        </span>
                      ) : (
                        <span className="text-xs text-emerald-700 font-medium">Clean</span>
                      )}
                    </td>
                    <td className="px-6 py-3.5">
                      <Badge
                        variant={
                          item.gradingStatus === 'graded'
                            ? 'success'
                            : item.gradingStatus === 'in_review'
                              ? 'royal'
                              : 'warning'
                        }
                      >
                        {item.gradingStatus.replace('_', ' ')}
                      </Badge>
                    </td>
                    <td className="px-6 py-3.5 text-xs text-slate-500">
                      {new Date(item.submittedAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
