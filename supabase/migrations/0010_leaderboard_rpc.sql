-- ============================================================================
-- NEXTGEN BIOCHEMISTS Leaderboard RPCs (0010_leaderboard_rpc.sql)
-- Exposes aggregated rankings ONLY from published results without leaking
-- unpublished results, emails, or private student fields.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_leaderboard_exams()
RETURNS TABLE (
  id UUID,
  title TEXT,
  subject_name TEXT,
  subject_code TEXT,
  class_id UUID
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT DISTINCT
    e.id,
    e.title,
    s.name AS subject_name,
    s.code AS subject_code,
    e.class_id
  FROM public.results r
  JOIN public.exams e ON e.id = r.exam_id
  JOIN public.subjects s ON s.id = e.subject_id
  WHERE r.is_published = true
  ORDER BY e.title ASC;
$$;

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
  WITH best_per_exam AS (
    SELECT DISTINCT ON (r.student_id, r.exam_id)
      r.student_id,
      r.exam_id,
      r.total_score,
      r.max_score,
      r.percentage
    FROM public.results r
    JOIN public.exams e ON e.id = r.exam_id
    WHERE r.is_published = true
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
    ORDER BY r.student_id, r.exam_id, r.percentage DESC, r.total_score DESC, r.published_at DESC NULLS LAST
  ),
  aggregated AS (
    SELECT
      p.id AS student_id,
      p.full_name AS student_name,
      p.student_code,
      COUNT(b.exam_id)::BIGINT AS exams_completed,
      ROUND(SUM(b.total_score), 2) AS total_score,
      ROUND(SUM(b.max_score), 2) AS max_score,
      ROUND(AVG(b.percentage), 2) AS average_percentage,
      ROUND(MAX(b.percentage), 2) AS best_percentage,
      (p.id = auth.uid()) AS is_current_user
    FROM best_per_exam b
    JOIN public.profiles p ON p.id = b.student_id
    WHERE p.is_active = true
      AND p.role = 'student'
    GROUP BY p.id, p.full_name, p.student_code
  )
  SELECT
    DENSE_RANK() OVER (
      ORDER BY a.average_percentage DESC, a.total_score DESC, a.exams_completed DESC
    ) AS rank,
    a.student_id,
    a.student_name,
    a.student_code,
    a.exams_completed,
    a.total_score,
    a.max_score,
    a.average_percentage,
    a.best_percentage,
    a.is_current_user
  FROM aggregated a
  ORDER BY rank ASC, a.student_name ASC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 50), 200));
$$;

GRANT EXECUTE ON FUNCTION public.get_leaderboard_exams() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_leaderboard(UUID, UUID, INTEGER) TO authenticated;
