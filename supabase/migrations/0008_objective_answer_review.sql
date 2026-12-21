-- ============================================================================
-- NEXTGEN BIOCHEMISTS Objective Answer Review RPC
-- (0008_objective_answer_review.sql)
-- Allows students (and admins) to review wrong & correct answers for
-- objective/auto-gradable questions strictly AFTER an attempt is submitted.
-- Never exposes theory rubrics or answers while an attempt is in_progress.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_attempt_objective_review(p_attempt_id UUID)
RETURNS TABLE (
  question_id UUID,
  order_index INTEGER,
  question_type TEXT,
  prompt TEXT,
  options JSONB,
  marks NUMERIC,
  student_answer JSONB,
  correct_answer JSONB,
  explanation TEXT,
  is_correct BOOLEAN,
  objective_score NUMERIC
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_attempt public.exam_attempts%ROWTYPE;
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

  -- Strictly block answer review while the attempt is still open
  IF v_attempt.status = 'in_progress' THEN
    RAISE EXCEPTION 'Objective answer review is only available after submission';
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
    COALESCE(sa.answer_json, '{}'::jsonb) AS student_answer,
    CASE
      WHEN q.question_type IN ('mcq', 'true_false') THEN
        jsonb_build_object('optionId', q.correct_answer -> 'optionId')
      WHEN q.question_type = 'multi_select' THEN
        jsonb_build_object('optionIds', COALESCE(q.correct_answer -> 'optionIds', '[]'::jsonb))
      ELSE
        jsonb_build_object(
          'acceptedAnswers', COALESCE(q.correct_answer -> 'acceptedAnswers', '[]'::jsonb),
          'caseSensitive', COALESCE(q.correct_answer -> 'caseSensitive', 'false'::jsonb)
        )
    END AS correct_answer,
    COALESCE(q.explanation, '') AS explanation,
    sa.is_objective_correct AS is_correct,
    sa.objective_score
  FROM public.exam_questions eq
  JOIN public.questions q ON q.id = eq.question_id
  LEFT JOIN ordered_ids oi ON oi.q_id = q.id
  LEFT JOIN public.student_answers sa
    ON sa.attempt_id = v_attempt.id
   AND sa.question_id = q.id
  WHERE eq.exam_id = v_attempt.exam_id
    AND (
      q.question_type IN ('mcq', 'true_false', 'fill_blank', 'multi_select')
      OR (
        q.question_type = 'short_answer'
        AND jsonb_typeof(q.correct_answer -> 'acceptedAnswers') = 'array'
        AND jsonb_array_length(q.correct_answer -> 'acceptedAnswers') > 0
      )
    )
  ORDER BY COALESCE(oi.idx, eq.order_index + 1) ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_attempt_objective_review(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_attempt_objective_review(UUID) TO authenticated;
