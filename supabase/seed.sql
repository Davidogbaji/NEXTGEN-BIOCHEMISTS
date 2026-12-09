-- ============================================================================
-- ExamPro Sample Seed Data (supabase/seed.sql)
-- Run after creating your initial Admin user or safely as reference seed data.
-- ============================================================================

INSERT INTO public.subjects (id, code, name, description)
VALUES
  ('11111111-1111-4111-8111-111111111101', 'MTH-101', 'Mathematics', 'Algebra, Calculus, Trigonometry, and Statistics'),
  ('11111111-1111-4111-8111-111111111102', 'PHY-101', 'Physics', 'Mechanics, Waves, Electricity, and Modern Physics'),
  ('11111111-1111-4111-8111-111111111103', 'ENG-101', 'English Language', 'Comprehension, Lexis & Structure, and Essay Writing'),
  ('11111111-1111-4111-8111-111111111104', 'CSC-101', 'Computer Science', 'Algorithms, Data Structures, and Database Systems')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.classes (id, name, academic_year, description)
VALUES
  ('22222222-2222-4222-8222-222222222201', 'SS3 Science A', '2026/2027', 'Senior Secondary 3 Science Tutorial Cohort A'),
  ('22222222-2222-4222-8222-222222222202', 'JAMB Intensive', '2026/2027', 'UTME / JAMB Intensive Prep Cohort')
ON CONFLICT (name) DO NOTHING;

-- Sample Questions covering all 6 supported question types
INSERT INTO public.questions (id, subject_id, class_id, question_type, prompt, options, correct_answer, explanation, marks, difficulty, allow_file_upload)
VALUES
  (
    '33333333-3333-4333-8333-333333333301',
    '11111111-1111-4111-8111-111111111101',
    '22222222-2222-4222-8222-222222222201',
    'mcq',
    'What is the derivative of f(x) = 3x² + 4x - 7 with respect to x?',
    '[{"id":"a","text":"6x + 4"},{"id":"b","text":"3x + 4"},{"id":"c","text":"6x² + 4"},{"id":"d","text":"6x - 7"}]'::jsonb,
    '{"optionId":"a"}'::jsonb,
    'By the power rule, d/dx(3x²) = 6x and d/dx(4x) = 4.',
    2.00,
    'easy',
    false
  ),
  (
    '33333333-3333-4333-8333-333333333302',
    '11111111-1111-4111-8111-111111111102',
    '22222222-2222-4222-8222-222222222201',
    'true_false',
    'An object moving in a circle at constant speed has zero acceleration.',
    '[{"id":"true","text":"True"},{"id":"false","text":"False"}]'::jsonb,
    '{"optionId":"false"}'::jsonb,
    'Direction changes continuously, creating centripetal acceleration.',
    2.00,
    'easy',
    false
  ),
  (
    '33333333-3333-4333-8333-333333333303',
    '11111111-1111-4111-8111-111111111104',
    '22222222-2222-4222-8222-222222222201',
    'fill_blank',
    'The SQL command used to retrieve rows from a relational database table is ______.',
    '[]'::jsonb,
    '{"acceptedAnswers":["SELECT"],"caseSensitive":false}'::jsonb,
    'SELECT queries rows from database tables.',
    2.00,
    'easy',
    false
  ),
  (
    '33333333-3333-4333-8333-333333333304',
    '11111111-1111-4111-8111-111111111104',
    '22222222-2222-4222-8222-222222222201',
    'multi_select',
    'Which of the following are valid HTTP request methods? (Select all that apply)',
    '[{"id":"a","text":"GET"},{"id":"b","text":"PUSH"},{"id":"c","text":"POST"},{"id":"d","text":"DELETE"}]'::jsonb,
    '{"optionIds":["a","c","d"]}'::jsonb,
    'GET, POST, and DELETE are standard HTTP methods; PUSH is not.',
    3.00,
    'medium',
    false
  ),
  (
    '33333333-3333-4333-8333-333333333305',
    '11111111-1111-4111-8111-111111111102',
    '22222222-2222-4222-8222-222222222201',
    'short_answer',
    'State Newton''s Second Law of Motion and write its mathematical formula.',
    '[]'::jsonb,
    '{"rubric":"Award 2 marks for stating force equals rate of change of momentum (or F = ma) and 1 mark for defining symbols."}'::jsonb,
    'F = ma, where F is net force, m is mass, and a is acceleration.',
    3.00,
    'medium',
    false
  ),
  (
    '33333333-3333-4333-8333-333333333306',
    '11111111-1111-4111-8111-111111111101',
    '22222222-2222-4222-8222-222222222201',
    'theory',
    'Derive the quadratic formula x = (-b ± √(b² - 4ac)) / (2a) from ax² + bx + c = 0 by completing the square. You may type your steps or upload a scanned PDF/Word script.',
    '[]'::jsonb,
    '{"rubric":"10 marks: divide by a (2m), isolate constant (2m), complete square (3m), take square root and simplify (3m)."}'::jsonb,
    'Complete the square step-by-step.',
    10.00,
    'hard',
    true
  )
ON CONFLICT (id) DO NOTHING;
