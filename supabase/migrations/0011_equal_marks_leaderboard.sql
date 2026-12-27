-- ============================================================================
-- NEXTGEN BIOCHEMISTS Equal-Marks Leaderboard RPC (0011_equal_marks_leaderboard.sql)
-- Ranks all students over the SAME common total marks across all published
-- exams in scope (e.g. 425.5 across 4 exams), even if a student has only
-- completed 1 exam so far while others are pending.
-- ============================================================================

DROP FUNCTION IF EXISTS public.get_leaderboard(UUID, UUID, INTEGER);

CREATE OR REPLACE FUNCTION public.get_leaderboard(
  p_exam_id UUID DEFAULT NULL,
  p_class_id UUID DEFAULT NULL,
  p_limit INTEGER DEFAULT 50
)
RETURNS TABLE (
  rank BIGINT,
  student_id UUID,
  student_name TEXT,
  student_code TEXT,
  exams_completed BIGINT,
  total_exams BIGINT,
  total_score NUMERIC,
  max_score NUMERIC,
  average_percentage NUMERIC,
  best_percentage NUMERIC,
  is_current_user BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH scoped_results AS (
    SELECT
      r.student_id,
      r.exam_id,
      r.total_score,
      r.max_score,
      r.percentage,
      r.published_at,
      e.total_marks AS exam_total_marks
    FROM public.results r
    JOIN public.exams e ON e.id = r.exam_id
    JOIN public.profiles p ON p.id = r.student_id
    WHERE r.is_published = true
      AND p.is_active = true
      AND p.role = 'student'
      AND (p_exam_id IS NULL OR r.exam_id = p_exam_id)
      AND (
        p_class_id IS NULL
        OR e.class_id = p_class_id
        OR EXISTS (
          SELECT 1
          FROM public.student_classes sc
          WHERE sc.student_id = r.student_id
            AND sc.class_id = p_class_id
        )
      )
  ),
  exam_totals AS (
    SELECT
      sr.exam_id,
      COALESCE(NULLIF(MAX(sr.max_score), 0), MAX(sr.exam_total_marks), 0) AS exam_max_score
    FROM scoped_results sr
    GROUP BY sr.exam_id
  ),
  common_denominator AS (
    SELECT
      COUNT(*)::BIGINT AS total_exams,
      ROUND(COALESCE(SUM(et.exam_max_score), 0), 2) AS common_max_score
    FROM exam_totals et
  ),
  best_per_exam AS (
    SELECT DISTINCT ON (sr.student_id, sr.exam_id)
      sr.student_id,
      sr.exam_id,
      sr.total_score,
      sr.percentage
    FROM scoped_results sr
    ORDER BY sr.student_id, sr.exam_id, sr.percentage DESC, sr.total_score DESC, sr.published_at DESC NULLS LAST
  ),
  aggregated AS (
    SELECT
      p.id AS student_id,
      p.full_name AS student_name,
      p.student_code,
      COUNT(b.exam_id)::BIGINT AS exams_completed,
      cd.total_exams,
      ROUND(SUM(b.total_score), 2) AS total_score,
      cd.common_max_score AS max_score,
      CASE
        WHEN cd.common_max_score > 0
          THEN ROUND((SUM(b.total_score) / cd.common_max_score) * 100, 2)
        ELSE 0
      END AS average_percentage,
      ROUND(MAX(b.percentage), 2) AS best_percentage,
      (p.id = auth.uid()) AS is_current_user
    FROM best_per_exam b
    JOIN public.profiles p ON p.id = b.student_id
    CROSS JOIN common_denominator cd
    GROUP BY p.id, p.full_name, p.student_code, cd.total_exams, cd.common_max_score
  )
  SELECT
    DENSE_RANK() OVER (
      ORDER BY a.average_percentage DESC, a.total_score DESC, a.exams_completed DESC
    ) AS rank,
    a.student_id,
    a.student_name,
    a.student_code,
    a.exams_completed,
    a.total_exams,
    a.total_score,
    a.max_score,
    a.average_percentage,
    a.best_percentage,
    a.is_current_user
  FROM aggregated a
  ORDER BY rank ASC, a.student_name ASC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 50), 200));
$$;

GRANT EXECUTE ON FUNCTION public.get_leaderboard(UUID, UUID, INTEGER) TO authenticated;
