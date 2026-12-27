import { useCallback, useEffect, useMemo, useState } from 'react';
import { Award, Crown, Medal, Search, Sparkles, Trophy } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type {
  ClassGroup,
  LeaderboardEntry,
  LeaderboardExamOption,
} from '../types/database';
import { Badge } from '../components/ui/Badge';
import { EmptyState, ErrorBanner, LoadingSpinner } from '../components/ui/StateViews';
import { useAuth } from '../contexts/AuthContext';

export function LeaderboardPage() {
  const { role } = useAuth();
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [exams, setExams] = useState<LeaderboardExamOption[]>([]);
  const [classes, setClasses] = useState<ClassGroup[]>([]);

  const [selectedExamId, setSelectedExamId] = useState<string>('all');
  const [selectedClassId, setSelectedClassId] = useState<string>('all');
  const [search, setSearch] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadFilters = useCallback(async () => {
    const [exRes, clsRes] = await Promise.all([
      supabase.rpc('get_leaderboard_exams'),
      supabase.from('classes').select('*').order('name'),
    ]);
    if (!exRes.error && Array.isArray(exRes.data)) {
      setExams(exRes.data as LeaderboardExamOption[]);
    }
    if (!clsRes.error && Array.isArray(clsRes.data)) {
      setClasses(clsRes.data as ClassGroup[]);
    }
  }, []);

  const loadLeaderboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc('get_leaderboard', {
        p_exam_id: selectedExamId === 'all' ? null : selectedExamId,
        p_class_id: selectedClassId === 'all' ? null : selectedClassId,
        p_limit: 100,
      });

      if (rpcErr) throw rpcErr;

      const parsed = ((data as LeaderboardEntry[]) ?? []).map((row) => ({
        ...row,
        rank: Number(row.rank),
        exams_completed: Number(row.exams_completed),
        total_exams: Number(row.total_exams ?? row.exams_completed),
        total_score: Number(row.total_score),
        max_score: Number(row.max_score),
        average_percentage: Number(row.average_percentage),
        best_percentage: Number(row.best_percentage),
      }));
      setEntries(parsed);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to load leaderboard. Make sure database migration 0011_equal_marks_leaderboard.sql has been applied.',
      );
    } finally {
      setLoading(false);
    }
  }, [selectedExamId, selectedClassId]);

  useEffect(() => {
    loadFilters();
  }, [loadFilters]);

  useEffect(() => {
    loadLeaderboard();
  }, [loadLeaderboard]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) =>
        e.student_name.toLowerCase().includes(q) ||
        (e.student_code ?? '').toLowerCase().includes(q),
    );
  }, [entries, search]);

  const topThree = entries.slice(0, 3);
  const currentUserEntry = entries.find((e) => e.is_current_user);
  const equalTotalMarks = entries[0]?.max_score ?? 0;
  const totalExamsCount = entries[0]?.total_exams ?? 0;

  const podiumStyles = [
    {
      ring: 'border-amber-300 bg-gradient-to-br from-amber-50 to-white',
      badgeBg: 'bg-amber-500 text-white',
      icon: Crown,
      label: '1st Place',
    },
    {
      ring: 'border-slate-300 bg-gradient-to-br from-slate-100 to-white',
      badgeBg: 'bg-slate-500 text-white',
      icon: Medal,
      label: '2nd Place',
    },
    {
      ring: 'border-orange-300 bg-gradient-to-br from-orange-50 to-white',
      badgeBg: 'bg-orange-600 text-white',
      icon: Award,
      label: '3rd Place',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <Trophy className="h-6 w-6 text-amber-500" />
            Academic Leaderboard
          </h1>
          <p className="text-sm text-slate-500">
            {role === 'admin'
              ? 'Top-performing students ranked across published examination results.'
              : 'See how you rank against your peers across published examinations.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {entries.length > 0 && (
            <Badge variant="royal">
              {totalExamsCount} Exam(s) • Equal Max: {equalTotalMarks} Marks
            </Badge>
          )}
          <Badge variant="navy">Based on Published Results</Badge>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadLeaderboard} />}

      {/* Filter Bar */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find student by name or code..."
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-10 pr-4 text-sm outline-none focus:border-royal-600"
          />
        </div>

        <select
          aria-label="Filter by Examination"
          value={selectedExamId}
          onChange={(e) => setSelectedExamId(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm outline-none focus:border-royal-600"
        >
          <option value="all">Overall Ranking (All Published Exams)</option>
          {exams.map((ex) => (
            <option key={ex.id} value={ex.id}>
              {ex.subject_code} — {ex.title}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by Class"
          value={selectedClassId}
          onChange={(e) => setSelectedClassId(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm outline-none focus:border-royal-600"
        >
          <option value="all">All Classes / Cohorts</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <LoadingSpinner label="Calculating leaderboard rankings..." />
      ) : entries.length === 0 ? (
        <EmptyState
          icon={<Trophy className="h-6 w-6" />}
          title="No published rankings yet"
          description="The leaderboard updates automatically once examination results are graded and published."
        />
      ) : (
        <>
          {/* Current Student Position Highlight */}
          {currentUserEntry && (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-2xl border border-royal-600/30 bg-gradient-to-r from-navy-950 to-navy-800 p-5 text-white shadow-sm">
              <div className="flex items-center gap-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-royal-600 text-lg font-extrabold">
                  #{currentUserEntry.rank}
                </div>
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-blue-200">
                    <Sparkles className="h-3.5 w-3.5" /> Your Current Standing
                  </p>
                  <h2 className="text-lg font-bold">{currentUserEntry.student_name}</h2>
                </div>
              </div>
              <div className="flex flex-wrap gap-6 text-sm">
                <div>
                  <p className="text-xs text-blue-200">Overall % (Equal Marks)</p>
                  <p className="text-lg font-extrabold">{currentUserEntry.average_percentage}%</p>
                </div>
                <div>
                  <p className="text-xs text-blue-200">Total Points</p>
                  <p className="text-lg font-extrabold">
                    {currentUserEntry.total_score} / {currentUserEntry.max_score}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-blue-200">Exams Completed</p>
                  <p className="text-lg font-extrabold">
                    {currentUserEntry.exams_completed} / {currentUserEntry.total_exams}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Top 3 Podium */}
          {topThree.length > 0 && !search.trim() && (
            <div className="grid gap-4 md:grid-cols-3">
              {topThree.map((entry, idx) => {
                const style = podiumStyles[idx] ?? podiumStyles[2];
                const Icon = style.icon;
                return (
                  <div
                    key={entry.student_id}
                    className={`rounded-2xl border p-5 shadow-xs ${style.ring} ${
                      entry.is_current_user ? 'ring-2 ring-royal-600' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${style.badgeBg}`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        Rank #{entry.rank}
                      </span>
                      {entry.is_current_user && <Badge variant="royal">You</Badge>}
                    </div>

                    <div className="mt-4">
                      <h3 className="truncate text-base font-bold text-slate-900">
                        {entry.student_name}
                      </h3>
                      <p className="text-xs font-mono text-slate-500">
                        {entry.student_code ?? 'Student'}
                      </p>
                    </div>

                    <div className="mt-4 flex items-end justify-between border-t border-slate-200/70 pt-3">
                      <div>
                        <p className="text-[11px] uppercase font-semibold text-slate-500">
                          {selectedExamId === 'all' ? 'Overall %' : 'Score %'}
                        </p>
                        <p className="text-2xl font-extrabold text-navy-900">
                          {entry.average_percentage}%
                        </p>
                      </div>
                      <div className="text-right text-xs text-slate-600">
                        <p className="font-semibold">
                          {entry.total_score} / {entry.max_score} pts
                        </p>
                        <p>
                          {entry.exams_completed} / {entry.total_exams} exam(s)
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Full Rankings Table */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-100 bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-5 py-3.5 font-semibold">Rank</th>
                    <th className="px-5 py-3.5 font-semibold">Student</th>
                    <th className="px-5 py-3.5 font-semibold">Exams</th>
                    <th className="px-5 py-3.5 font-semibold">Total Marks</th>
                    <th className="px-5 py-3.5 font-semibold">Best %</th>
                    <th className="px-5 py-3.5 font-semibold">Performance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredEntries.map((entry) => (
                    <tr
                      key={entry.student_id}
                      className={
                        entry.is_current_user ? 'bg-blue-50/70 font-medium' : 'hover:bg-slate-50'
                      }
                    >
                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-flex h-7 w-7 items-center justify-center rounded-lg text-xs font-extrabold ${
                            entry.rank === 1
                              ? 'bg-amber-100 text-amber-800'
                              : entry.rank === 2
                                ? 'bg-slate-200 text-slate-800'
                                : entry.rank === 3
                                  ? 'bg-orange-100 text-orange-800'
                                  : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          #{entry.rank}
                        </span>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900">{entry.student_name}</span>
                          {entry.is_current_user && <Badge variant="royal">You</Badge>}
                        </div>
                        <p className="text-xs font-mono text-slate-500">
                          {entry.student_code ?? '—'}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-slate-700">
                        <span className="font-semibold text-slate-900">
                          {entry.exams_completed} / {entry.total_exams}
                        </span>
                        {entry.exams_completed < entry.total_exams && (
                          <span className="ml-1.5 inline-block rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 border border-amber-200">
                            {entry.total_exams - entry.exams_completed} pending
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 font-semibold text-slate-900">
                        {entry.total_score} / {entry.max_score}
                      </td>
                      <td className="px-5 py-3.5 text-slate-700">{entry.best_percentage}%</td>
                      <td className="px-5 py-3.5 min-w-[160px]">
                        <div className="flex items-center gap-2.5">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-royal-600"
                              style={{ width: `${Math.min(100, entry.average_percentage)}%` }}
                            />
                          </div>
                          <span className="w-14 text-right font-bold text-navy-900">
                            {entry.average_percentage}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
