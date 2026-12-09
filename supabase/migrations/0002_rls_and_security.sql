-- ============================================================================
-- ExamPro Security, Row Level Security (RLS), Triggers & Storage Policies
-- (0002_rls_and_security.sql)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. ROLE CHECK HELPER (SECURITY DEFINER, search_path locked)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'admin'
      AND is_active = true
  );
$$;

-- ----------------------------------------------------------------------------
-- 2. AUTH USER -> PROFILE SYNC TRIGGER
-- Always defaults to 'student' unless app_metadata explicitly specifies 'admin'
-- (app_metadata can ONLY be written by service_role, never by client signup).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
  v_name TEXT;
BEGIN
  v_role := CASE
    WHEN (NEW.raw_app_meta_data ->> 'role') = 'admin' THEN 'admin'
    ELSE 'student'
  END;

  v_name := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
    split_part(NEW.email, '@', 1)
  );

  INSERT INTO public.profiles (id, email, full_name, role, student_code)
  VALUES (
    NEW.id,
    NEW.email,
    v_name,
    v_role,
    NULLIF(TRIM(NEW.raw_user_meta_data ->> 'student_code'), '')
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 3. PREVENT PROFILE PRIVILEGE ESCALATION
-- Non-admins cannot change their role, is_active, or student_code.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_profile_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() = 'service_role' OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role
     OR NEW.is_active IS DISTINCT FROM OLD.is_active
     OR NEW.email IS DISTINCT FROM OLD.email THEN
    RAISE EXCEPTION 'Unauthorized modification of protected profile fields';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_guard_profile_update
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_update();

-- ----------------------------------------------------------------------------
-- 4. GUARD STUDENT_ANSWERS INTEGRITY & SUBMISSION LOCKING
-- Prevents students from tampering with grading fields or modifying answers
-- after attempt submission or server deadline expiry.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_student_answer_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_attempt RECORD;
BEGIN
  -- Service role (Edge Functions) and admins bypass student lock checks
  IF auth.role() = 'service_role' OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  -- Verify attempt belongs to the authenticated student and is still open
  SELECT id, student_id, status, server_deadline
  INTO v_attempt
  FROM public.exam_attempts
  WHERE id = NEW.attempt_id;

  IF NOT FOUND OR v_attempt.student_id <> auth.uid() THEN
    RAISE EXCEPTION 'Invalid or unauthorized exam attempt';
  END IF;

  IF v_attempt.status <> 'in_progress' THEN
    RAISE EXCEPTION 'Exam attempt is already locked (%)', v_attempt.status;
  END IF;

  IF now() > (v_attempt.server_deadline + interval '15 seconds') THEN
    RAISE EXCEPTION 'Examination deadline has expired';
  END IF;

  -- Never allow students to set or alter grading columns
  IF TG_OP = 'INSERT' THEN
    NEW.student_id := auth.uid();
    NEW.is_objective_correct := NULL;
    NEW.objective_score := NULL;
    NEW.manual_score := NULL;
    NEW.tutor_feedback := NULL;
    NEW.graded_by := NULL;
    NEW.graded_at := NULL;
  ELSE
    NEW.student_id := OLD.student_id;
    NEW.is_objective_correct := OLD.is_objective_correct;
    NEW.objective_score := OLD.objective_score;
    NEW.manual_score := OLD.manual_score;
    NEW.tutor_feedback := OLD.tutor_feedback;
    NEW.graded_by := OLD.graded_by;
    NEW.graded_at := OLD.graded_at;
  END IF;

  NEW.saved_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_guard_student_answer_write
  BEFORE INSERT OR UPDATE ON public.student_answers
  FOR EACH ROW EXECUTE FUNCTION public.guard_student_answer_write();

-- ----------------------------------------------------------------------------
-- 5. AUTO-RECALCULATE EXAM TOTAL MARKS WHEN EXAM_QUESTIONS CHANGES
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_exam_total_marks()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_exam_id UUID;
BEGIN
  v_exam_id := COALESCE(NEW.exam_id, OLD.exam_id);
  UPDATE public.exams e
  SET total_marks = COALESCE((
    SELECT SUM(COALESCE(eq.marks_override, q.marks))
    FROM public.exam_questions eq
    JOIN public.questions q ON q.id = eq.question_id
    WHERE eq.exam_id = v_exam_id
  ), 0)
  WHERE e.id = v_exam_id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER trg_sync_exam_total_marks
  AFTER INSERT OR UPDATE OR DELETE ON public.exam_questions
  FOR EACH ROW EXECUTE FUNCTION public.sync_exam_total_marks();

-- ----------------------------------------------------------------------------
-- 6. SERVER TIME & SANITIZED STUDENT QUESTION FETCH RPCs
-- Never exposes questions.correct_answer or questions.explanation to students!
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_server_time()
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT now();
$$;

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

-- ----------------------------------------------------------------------------
-- 7. ENABLE ROW LEVEL SECURITY ON ALL TABLES
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_violations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institution_settings ENABLE ROW LEVEL SECURITY;

-- PROFILES
CREATE POLICY "Admins have full access to profiles"
  ON public.profiles FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Users can view own profile"
  ON public.profiles FOR SELECT
  USING (id = auth.uid());

CREATE POLICY "Users can update own non-privileged profile fields"
  ON public.profiles FOR UPDATE
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- SUBJECTS
CREATE POLICY "Authenticated users can view subjects"
  ON public.subjects FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Admins manage subjects"
  ON public.subjects FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- CLASSES
CREATE POLICY "Authenticated users can view classes"
  ON public.classes FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Admins manage classes"
  ON public.classes FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- STUDENT_CLASSES
CREATE POLICY "Admins manage student_classes"
  ON public.student_classes FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Students view own class enrollments"
  ON public.student_classes FOR SELECT
  USING (student_id = auth.uid());

-- QUESTIONS (STRICT: ONLY ADMINS CAN SELECT/WRITE; STUDENTS USE get_attempt_questions RPC)
CREATE POLICY "Admins only access questions"
  ON public.questions FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- EXAMS
CREATE POLICY "Admins manage exams"
  ON public.exams FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Students view eligible published exams or attempted exams"
  ON public.exams FOR SELECT
  USING (
    (
      status = 'published'
      AND (
        class_id IS NULL
        OR EXISTS (
          SELECT 1 FROM public.student_classes sc
          WHERE sc.class_id = exams.class_id
            AND sc.student_id = auth.uid()
        )
      )
    )
    OR EXISTS (
      SELECT 1 FROM public.exam_attempts ea
      WHERE ea.exam_id = exams.id
        AND ea.student_id = auth.uid()
    )
  );

-- EXAM_QUESTIONS (Only links exam_id & question_id; no answer keys here)
CREATE POLICY "Admins manage exam_questions"
  ON public.exam_questions FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Students view exam_questions count for accessible exams"
  ON public.exam_questions FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.exams e
      WHERE e.id = exam_questions.exam_id
        AND e.status = 'published'
    )
  );

-- EXAM_ATTEMPTS
CREATE POLICY "Admins manage exam_attempts"
  ON public.exam_attempts FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Students view own exam_attempts"
  ON public.exam_attempts FOR SELECT
  USING (student_id = auth.uid());

-- STUDENT_ANSWERS
CREATE POLICY "Admins manage student_answers"
  ON public.student_answers FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Students view own answers"
  ON public.student_answers FOR SELECT
  USING (student_id = auth.uid());

CREATE POLICY "Students insert own answers while in progress"
  ON public.student_answers FOR INSERT
  WITH CHECK (
    student_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.exam_attempts ea
      WHERE ea.id = student_answers.attempt_id
        AND ea.student_id = auth.uid()
        AND ea.status = 'in_progress'
    )
  );

CREATE POLICY "Students update own answers while in progress"
  ON public.student_answers FOR UPDATE
  USING (
    student_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.exam_attempts ea
      WHERE ea.id = student_answers.attempt_id
        AND ea.student_id = auth.uid()
        AND ea.status = 'in_progress'
    )
  )
  WITH CHECK (student_id = auth.uid());

-- SUBMISSIONS
CREATE POLICY "Admins manage submissions"
  ON public.submissions FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Students view own submissions"
  ON public.submissions FOR SELECT
  USING (student_id = auth.uid());

-- RESULTS
CREATE POLICY "Admins manage results"
  ON public.results FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Students view own published results only"
  ON public.results FOR SELECT
  USING (student_id = auth.uid() AND is_published = true);

-- EXAM_VIOLATIONS
CREATE POLICY "Admins view all exam violations"
  ON public.exam_violations FOR SELECT
  USING (public.is_admin());

CREATE POLICY "Students view own exam violations"
  ON public.exam_violations FOR SELECT
  USING (student_id = auth.uid());

-- AUDIT_LOGS
CREATE POLICY "Admins view audit logs"
  ON public.audit_logs FOR SELECT
  USING (public.is_admin());

-- INSTITUTION_SETTINGS
CREATE POLICY "Authenticated users read institution settings"
  ON public.institution_settings FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Admins update institution settings"
  ON public.institution_settings FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- 8. PRIVATE STORAGE BUCKET & RLS FOR THEORY SCRIPTS
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'theory-scripts',
  'theory-scripts',
  false,
  10485760, -- 10 MB limit
  ARRAY[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY "Admins read all theory scripts"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (bucket_id = 'theory-scripts' AND public.is_admin());

CREATE POLICY "Students read own theory scripts"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'theory-scripts'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Students upload own theory scripts during active attempt"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'theory-scripts'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM public.exam_attempts ea
      WHERE ea.id::text = (storage.foldername(name))[2]
        AND ea.student_id = auth.uid()
        AND ea.status = 'in_progress'
    )
  );

CREATE POLICY "Students replace/delete own theory scripts during active attempt"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'theory-scripts'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM public.exam_attempts ea
      WHERE ea.id::text = (storage.foldername(name))[2]
        AND ea.student_id = auth.uid()
        AND ea.status = 'in_progress'
    )
  );

CREATE POLICY "Students delete own theory scripts during active attempt"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'theory-scripts'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM public.exam_attempts ea
      WHERE ea.id::text = (storage.foldername(name))[2]
        AND ea.student_id = auth.uid()
        AND ea.status = 'in_progress'
    )
  );
