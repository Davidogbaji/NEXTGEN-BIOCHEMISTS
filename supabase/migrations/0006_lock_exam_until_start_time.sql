-- ============================================================================
-- NEXTGEN BIOCHEMISTS Exam Time-Lock Guard (0006_lock_exam_until_start_time.sql)
-- Reinforces server-side locking so get_attempt_questions cannot return
-- questions to students before the exam's scheduled start_time.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_attempt_questions(p_attempt_id UUID)
RETURNS TABLE (
  question_id UUID,
  order_index INTEGER,
  question_type TEXT,
  prompt TEXT,
  options JSONB,
  marks NUMERIC,
  allow_file_upload BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_attempt public.exam_attempts%ROWTYPE;
  v_exam_start TIMESTAMPTZ;
BEGIN
  SELECT * INTO v_attempt
  FROM public.exam_attempts
  WHERE id = p_attempt_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attempt not found';
  END IF;

  IF NOT (public.is_admin() OR v_attempt.student_id = auth.uid()) THEN
    RAISE EXCEPTION 'Access denied';
  END IF;

  IF NOT public.is_admin() THEN
    SELECT e.start_time INTO v_exam_start
    FROM public.exams e
    WHERE e.id = v_attempt.exam_id;

    IF v_exam_start IS NOT NULL AND now() < v_exam_start THEN
      RAISE EXCEPTION 'Examination is locked until its scheduled start time';
    END IF;
  END IF;

  RETURN QUERY
  WITH ordered_ids AS (
    SELECT u.q_id, u.ord::INTEGER AS idx
    FROM unnest(v_attempt.question_order) WITH ORDINALITY AS u(q_id, ord)
  )
  SELECT
    q.id AS question_id,
    COALESCE(oi.idx, eq.order_index + 1) AS order_index,
    q.question_type,
    q.prompt,
    CASE
      WHEN jsonb_typeof(v_attempt.option_orders -> q.id::text) = 'array' THEN (
        SELECT COALESCE(jsonb_agg(opt_obj ORDER BY ord_idx), '[]'::jsonb)
        FROM jsonb_array_elements_text(v_attempt.option_orders -> q.id::text) WITH ORDINALITY AS o(opt_id, ord_idx)
        JOIN LATERAL (
          SELECT jsonb_build_object('id', elem ->> 'id', 'text', elem ->> 'text') AS opt_obj
          FROM jsonb_array_elements(q.options) AS elem
          WHERE elem ->> 'id' = o.opt_id
          LIMIT 1
        ) matched ON true
      )
      ELSE (
        SELECT COALESCE(
          jsonb_agg(jsonb_build_object('id', elem ->> 'id', 'text', elem ->> 'text')),
          '[]'::jsonb
        )
        FROM jsonb_array_elements(q.options) AS elem
      )
    END AS options,
    COALESCE(eq.marks_override, q.marks) AS marks,
    q.allow_file_upload
  FROM public.exam_questions eq
  JOIN public.questions q ON q.id = eq.question_id
  LEFT JOIN ordered_ids oi ON oi.q_id = q.id
  WHERE eq.exam_id = v_attempt.exam_id
  ORDER BY COALESCE(oi.idx, eq.order_index + 1) ASC;
END;
$$;
