-- ============================================================================
-- ExamPro Database Schema Migration (0001_initial_schema.sql)
-- Normalized PostgreSQL schema with UUID PKs, FKs, indexes, and triggers.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. PROFILES
-- ----------------------------------------------------------------------------
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('admin', 'student')),
  student_code TEXT UNIQUE,
  phone TEXT,
  avatar_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_profiles_role ON public.profiles(role);
CREATE INDEX idx_profiles_active ON public.profiles(is_active);

-- ----------------------------------------------------------------------------
-- 2. SUBJECTS
-- ----------------------------------------------------------------------------
CREATE TABLE public.subjects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_subjects_name ON public.subjects(name);

-- ----------------------------------------------------------------------------
-- 3. CLASSES
-- ----------------------------------------------------------------------------
CREATE TABLE public.classes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  academic_year TEXT NOT NULL DEFAULT '2026/2027',
  description TEXT DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 4. STUDENT_CLASSES (Many-to-Many enrollment)
-- ----------------------------------------------------------------------------
CREATE TABLE public.student_classes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(student_id, class_id)
);

CREATE INDEX idx_student_classes_student ON public.student_classes(student_id);
CREATE INDEX idx_student_classes_class ON public.student_classes(class_id);

-- ----------------------------------------------------------------------------
-- 5. QUESTIONS (Question Bank - Answer keys NEVER exposed to students)
-- ----------------------------------------------------------------------------
CREATE TABLE public.questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  class_id UUID REFERENCES public.classes(id) ON DELETE SET NULL,
  question_type TEXT NOT NULL CHECK (
    question_type IN (
      'mcq',
      'true_false',
      'fill_blank',
      'multi_select',
      'short_answer',
      'theory'
    )
  ),
  prompt TEXT NOT NULL,
  -- options format for mcq / multi_select: [{"id": "opt_a", "text": "..."}]
  -- options format for true_false: [{"id": "true", "text": "True"}, {"id": "false", "text": "False"}]
  options JSONB NOT NULL DEFAULT '[]'::jsonb,
  -- correct_answer format:
  -- mcq / true_false: {"optionId": "opt_a"}
  -- multi_select: {"optionIds": ["opt_a", "opt_c"]}
  -- fill_blank: {"acceptedAnswers": ["photosynthesis", "Photo synthesis"], "caseSensitive": false}
  -- short_answer / theory: {"rubric": "...", "keywords": ["..."]}
  correct_answer JSONB NOT NULL DEFAULT '{}'::jsonb,
  explanation TEXT DEFAULT '',
  marks NUMERIC(6,2) NOT NULL DEFAULT 1.00 CHECK (marks > 0),
  difficulty TEXT NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard')),
  tags TEXT[] NOT NULL DEFAULT '{}',
  allow_file_upload BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_questions_subject ON public.questions(subject_id);
CREATE INDEX idx_questions_class ON public.questions(class_id);
CREATE INDEX idx_questions_type ON public.questions(question_type);

-- ----------------------------------------------------------------------------
-- 6. EXAMS
-- ----------------------------------------------------------------------------
CREATE TABLE public.exams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  subject_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE RESTRICT,
  class_id UUID REFERENCES public.classes(id) ON DELETE SET NULL,
  description TEXT DEFAULT '',
  instructions TEXT DEFAULT '',
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0 AND duration_minutes <= 600),
  total_marks NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (total_marks >= 0),
  pass_mark NUMERIC(8,2) NOT NULL DEFAULT 50 CHECK (pass_mark >= 0),
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ NOT NULL,
  attempts_allowed INTEGER NOT NULL DEFAULT 1 CHECK (attempts_allowed >= 1 AND attempts_allowed <= 20),
  randomize_questions BOOLEAN NOT NULL DEFAULT false,
  randomize_options BOOLEAN NOT NULL DEFAULT false,
  result_publication TEXT NOT NULL DEFAULT 'manual' CHECK (
    result_publication IN ('immediate', 'manual', 'scheduled')
  ),
  results_published_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'closed', 'archived')),
  -- Strict Examination Lockdown Mode Settings
  strict_mode_enabled BOOLEAN NOT NULL DEFAULT true,
  max_violations INTEGER NOT NULL DEFAULT 3 CHECK (max_violations >= 1 AND max_violations <= 50),
  violation_action TEXT NOT NULL DEFAULT 'auto_submit' CHECK (
    violation_action IN ('auto_submit', 'flag')
  ),
  require_fullscreen BOOLEAN NOT NULL DEFAULT true,
  disable_copy_paste BOOLEAN NOT NULL DEFAULT true,
  seb_enabled BOOLEAN NOT NULL DEFAULT false,
  seb_config_key_hash TEXT,
  seb_browser_exam_key TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_exam_window CHECK (end_time > start_time)
);

CREATE INDEX idx_exams_subject ON public.exams(subject_id);
CREATE INDEX idx_exams_class ON public.exams(class_id);
CREATE INDEX idx_exams_status ON public.exams(status);
CREATE INDEX idx_exams_window ON public.exams(start_time, end_time);

-- ----------------------------------------------------------------------------
-- 7. EXAM_QUESTIONS
-- ----------------------------------------------------------------------------
CREATE TABLE public.exam_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id UUID NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE RESTRICT,
  order_index INTEGER NOT NULL DEFAULT 0,
  marks_override NUMERIC(6,2) CHECK (marks_override IS NULL OR marks_override > 0),
  UNIQUE(exam_id, question_id)
);

CREATE INDEX idx_exam_questions_exam ON public.exam_questions(exam_id, order_index);

-- ----------------------------------------------------------------------------
-- 8. EXAM_ATTEMPTS
-- ----------------------------------------------------------------------------
CREATE TABLE public.exam_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id UUID NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (
    status IN ('in_progress', 'submitted', 'auto_submitted', 'flagged', 'graded')
  ),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  server_deadline TIMESTAMPTZ NOT NULL,
  submitted_at TIMESTAMPTZ,
  question_order UUID[] NOT NULL DEFAULT '{}',
  option_orders JSONB NOT NULL DEFAULT '{}'::jsonb,
  violation_count INTEGER NOT NULL DEFAULT 0,
  is_flagged BOOLEAN NOT NULL DEFAULT false,
  flag_reason TEXT,
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(exam_id, student_id, attempt_number)
);

CREATE INDEX idx_exam_attempts_exam ON public.exam_attempts(exam_id);
CREATE INDEX idx_exam_attempts_student ON public.exam_attempts(student_id);
CREATE INDEX idx_exam_attempts_status ON public.exam_attempts(status);

-- ----------------------------------------------------------------------------
-- 9. STUDENT_ANSWERS
-- ----------------------------------------------------------------------------
CREATE TABLE public.student_answers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id UUID NOT NULL REFERENCES public.exam_attempts(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  -- answer_json:
  -- mcq / true_false: {"optionId": "opt_a"}
  -- multi_select: {"optionIds": ["opt_a", "opt_b"]}
  -- fill_blank / short_answer: {"text": "..."}
  -- theory: {"text": "..."}
  answer_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  theory_html TEXT,
  uploaded_file_path TEXT,
  uploaded_file_name TEXT,
  uploaded_file_mime TEXT,
  uploaded_file_size BIGINT,
  is_objective_correct BOOLEAN,
  objective_score NUMERIC(6,2),
  manual_score NUMERIC(6,2),
  tutor_feedback TEXT,
  graded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  graded_at TIMESTAMPTZ,
  saved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(attempt_id, question_id)
);

CREATE INDEX idx_student_answers_attempt ON public.student_answers(attempt_id);
CREATE INDEX idx_student_answers_student ON public.student_answers(student_id);

-- ----------------------------------------------------------------------------
-- 10. SUBMISSIONS
-- ----------------------------------------------------------------------------
CREATE TABLE public.submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id UUID NOT NULL UNIQUE REFERENCES public.exam_attempts(id) ON DELETE CASCADE,
  exam_id UUID NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  submission_mode TEXT NOT NULL DEFAULT 'manual' CHECK (
    submission_mode IN ('manual', 'timer_expired', 'violation_limit')
  ),
  objective_score NUMERIC(8,2) NOT NULL DEFAULT 0,
  manual_score NUMERIC(8,2) NOT NULL DEFAULT 0,
  total_score NUMERIC(8,2) NOT NULL DEFAULT 0,
  grading_status TEXT NOT NULL DEFAULT 'pending_manual' CHECK (
    grading_status IN ('pending_manual', 'in_review', 'graded')
  ),
  graded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  graded_at TIMESTAMPTZ
);

CREATE INDEX idx_submissions_exam ON public.submissions(exam_id);
CREATE INDEX idx_submissions_student ON public.submissions(student_id);
CREATE INDEX idx_submissions_grading_status ON public.submissions(grading_status);

-- ----------------------------------------------------------------------------
-- 11. RESULTS
-- ----------------------------------------------------------------------------
CREATE TABLE public.results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL UNIQUE REFERENCES public.submissions(id) ON DELETE CASCADE,
  attempt_id UUID NOT NULL UNIQUE REFERENCES public.exam_attempts(id) ON DELETE CASCADE,
  exam_id UUID NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  total_score NUMERIC(8,2) NOT NULL DEFAULT 0,
  max_score NUMERIC(8,2) NOT NULL DEFAULT 0,
  percentage NUMERIC(5,2) NOT NULL DEFAULT 0,
  grade TEXT NOT NULL DEFAULT 'F',
  passed BOOLEAN NOT NULL DEFAULT false,
  remarks TEXT DEFAULT '',
  is_published BOOLEAN NOT NULL DEFAULT false,
  published_at TIMESTAMPTZ,
  published_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_results_exam ON public.results(exam_id);
CREATE INDEX idx_results_student ON public.results(student_id);
CREATE INDEX idx_results_published ON public.results(is_published);

-- ----------------------------------------------------------------------------
-- 12. EXAM_VIOLATIONS (Strict Examination Lockdown Mode)
-- ----------------------------------------------------------------------------
CREATE TABLE public.exam_violations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_attempt_id UUID NOT NULL REFERENCES public.exam_attempts(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  violation_type TEXT NOT NULL CHECK (
    violation_type IN (
      'tab_switch',
      'page_hidden',
      'window_blur',
      'fullscreen_exit',
      'navigation_attempt',
      'context_menu',
      'copy_paste_attempt',
      'seb_mismatch',
      'other'
    )
  ),
  violation_count INTEGER NOT NULL DEFAULT 1,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT now(),
  description TEXT NOT NULL DEFAULT ''
);

CREATE INDEX idx_exam_violations_attempt ON public.exam_violations(exam_attempt_id, timestamp DESC);
CREATE INDEX idx_exam_violations_student ON public.exam_violations(student_id);

-- ----------------------------------------------------------------------------
-- 13. AUDIT_LOGS
-- ----------------------------------------------------------------------------
CREATE TABLE public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role TEXT,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_logs_actor ON public.audit_logs(actor_id);
CREATE INDEX idx_audit_logs_created ON public.audit_logs(created_at DESC);
CREATE INDEX idx_audit_logs_resource ON public.audit_logs(resource_type, resource_id);

-- ----------------------------------------------------------------------------
-- 14. INSTITUTION_SETTINGS (Centre branding & grading scale config)
-- ----------------------------------------------------------------------------
CREATE TABLE public.institution_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  centre_name TEXT NOT NULL DEFAULT 'ExamPro Tutorial Centre',
  support_email TEXT DEFAULT 'admin@exampro.edu',
  grading_scale JSONB NOT NULL DEFAULT '[
    {"grade": "A", "minPercentage": 75, "remark": "Distinction"},
    {"grade": "B", "minPercentage": 65, "remark": "Very Good"},
    {"grade": "C", "minPercentage": 50, "remark": "Credit"},
    {"grade": "D", "minPercentage": 40, "remark": "Pass"},
    {"grade": "F", "minPercentage": 0, "remark": "Fail"}
  ]'::jsonb,
  default_strict_mode BOOLEAN NOT NULL DEFAULT true,
  default_max_violations INTEGER NOT NULL DEFAULT 3,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed a single default settings row if none exists
INSERT INTO public.institution_settings (centre_name)
SELECT 'ExamPro Tutorial Centre'
WHERE NOT EXISTS (SELECT 1 FROM public.institution_settings);

-- ----------------------------------------------------------------------------
-- UPDATED_AT TRIGGER FUNCTION
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_subjects_updated_at BEFORE UPDATE ON public.subjects FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_classes_updated_at BEFORE UPDATE ON public.classes FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_questions_updated_at BEFORE UPDATE ON public.questions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_exams_updated_at BEFORE UPDATE ON public.exams FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_exam_attempts_updated_at BEFORE UPDATE ON public.exam_attempts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_results_updated_at BEFORE UPDATE ON public.results FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_institution_settings_updated_at BEFORE UPDATE ON public.institution_settings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
