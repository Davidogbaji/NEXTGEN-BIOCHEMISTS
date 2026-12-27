export type UserRole = 'admin' | 'student';

export type QuestionType =
  | 'mcq'
  | 'true_false'
  | 'fill_blank'
  | 'multi_select'
  | 'short_answer'
  | 'theory';

export type ExamStatus = 'draft' | 'published' | 'closed' | 'archived';
export type ResultPublicationMode = 'immediate' | 'manual' | 'scheduled';
export type ViolationAction = 'auto_submit' | 'flag';

export type ViolationType =
  | 'tab_switch'
  | 'page_hidden'
  | 'window_blur'
  | 'fullscreen_exit'
  | 'navigation_attempt'
  | 'context_menu'
  | 'copy_paste_attempt'
  | 'seb_mismatch'
  | 'other';

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  student_code: string | null;
  phone: string | null;
  avatar_url: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Subject {
  id: string;
  code: string;
  name: string;
  description: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ClassGroup {
  id: string;
  name: string;
  academic_year: string;
  description: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface StudentClass {
  id: string;
  student_id: string;
  class_id: string;
  enrolled_at: string;
  classes?: ClassGroup;
}

export interface QuestionOption {
  id: string;
  text: string;
}

export interface CorrectAnswerPayload {
  optionId?: string;
  optionIds?: string[];
  acceptedAnswers?: string[];
  caseSensitive?: boolean;
  rubric?: string;
  keywords?: string[];
}

export interface Question {
  id: string;
  subject_id: string;
  class_id: string | null;
  question_type: QuestionType;
  prompt: string;
  options: QuestionOption[];
  correct_answer: CorrectAnswerPayload;
  explanation: string;
  marks: number;
  difficulty: 'easy' | 'medium' | 'hard';
  tags: string[];
  allow_file_upload: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  subjects?: { id: string; code: string; name: string };
  classes?: { id: string; name: string } | null;
}

/**
 * Sanitized question shape returned to students during an active exam.
 * NEVER includes correct_answer or explanation.
 */
export interface StudentQuestionDTO {
  question_id: string;
  order_index: number;
  question_type: QuestionType;
  prompt: string;
  options: QuestionOption[];
  marks: number;
  allow_file_upload: boolean;
}

/**
 * Objective question review item returned to students strictly AFTER submission
 * via the get_attempt_objective_review RPC.
 */
export interface ObjectiveReviewItem {
  question_id: string;
  order_index: number;
  question_type: QuestionType;
  prompt: string;
  options: QuestionOption[];
  marks: number;
  student_answer: StudentAnswerJson;
  correct_answer: CorrectAnswerPayload;
  explanation: string;
  is_correct: boolean | null;
  objective_score: number | null;
}

export type ObjectiveReviewStatus = 'correct' | 'wrong' | 'unanswered';
export type ObjectiveReviewFilter = 'all' | ObjectiveReviewStatus;

export interface Exam {
  id: string;
  title: string;
  subject_id: string;
  class_id: string | null;
  description: string;
  instructions: string;
  duration_minutes: number;
  total_marks: number;
  pass_mark: number;
  start_time: string;
  end_time: string;
  attempts_allowed: number;
  randomize_questions: boolean;
  randomize_options: boolean;
  result_publication: ResultPublicationMode;
  results_published_at: string | null;
  status: ExamStatus;
  strict_mode_enabled: boolean;
  max_violations: number;
  violation_action: ViolationAction;
  require_fullscreen: boolean;
  disable_copy_paste: boolean;
  seb_enabled: boolean;
  seb_config_key_hash: string | null;
  seb_browser_exam_key: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  subjects?: { id?: string; code: string; name: string };
  classes?: { id?: string; name: string } | null;
}

export interface ExamQuestionLink {
  id: string;
  exam_id: string;
  question_id: string;
  order_index: number;
  marks_override: number | null;
  questions?: Question;
}

export interface ExamAttempt {
  id: string;
  exam_id: string;
  student_id: string;
  attempt_number: number;
  status: 'in_progress' | 'submitted' | 'auto_submitted' | 'flagged' | 'graded';
  started_at: string;
  server_deadline: string;
  submitted_at: string | null;
  question_order: string[];
  option_orders: Record<string, string[]>;
  violation_count: number;
  is_flagged: boolean;
  flag_reason: string | null;
  created_at: string;
  updated_at: string;
  exams?: Exam;
  profiles?: Profile;
}

export interface UploadedTheoryFile {
  path: string;
  name: string;
  mime: string;
  size: number;
  uploaded_at?: string;
}

export interface StudentAnswerJson {
  optionId?: string;
  optionIds?: string[];
  text?: string;
  uploadedFiles?: UploadedTheoryFile[];
}

export interface StudentAnswer {
  id?: string;
  attempt_id?: string;
  question_id: string;
  student_id?: string;
  answer_json: StudentAnswerJson;
  theory_html: string | null;
  uploaded_file_path: string | null;
  uploaded_file_name: string | null;
  uploaded_file_mime: string | null;
  uploaded_file_size: number | null;
  is_objective_correct?: boolean | null;
  objective_score?: number | null;
  manual_score?: number | null;
  tutor_feedback?: string | null;
  graded_by?: string | null;
  graded_at?: string | null;
  saved_at: string;
}

export interface Submission {
  id: string;
  attempt_id: string;
  exam_id: string;
  student_id: string;
  submitted_at: string;
  submission_mode: 'manual' | 'timer_expired' | 'violation_limit';
  objective_score: number;
  manual_score: number;
  total_score: number;
  grading_status: 'pending_manual' | 'in_review' | 'graded';
  graded_by: string | null;
  graded_at: string | null;
  exams?: Exam;
  profiles?: Profile;
  exam_attempts?: ExamAttempt;
}

export interface ExamResult {
  id: string;
  submission_id: string;
  attempt_id: string;
  exam_id: string;
  student_id: string;
  total_score: number;
  max_score: number;
  percentage: number;
  grade: string;
  passed: boolean;
  remarks: string;
  is_published: boolean;
  published_at: string | null;
  published_by: string | null;
  created_at: string;
  updated_at: string;
  exams?: Exam;
  profiles?: Profile;
  submissions?: Submission;
}

export interface ExamViolation {
  id: string;
  exam_attempt_id: string;
  student_id: string;
  violation_type: ViolationType;
  violation_count: number;
  timestamp: string;
  description: string;
  profiles?: Profile;
}

export interface AuditLog {
  id: string;
  actor_id: string | null;
  actor_role: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  metadata: Record<string, unknown>;
  ip_address: string | null;
  created_at: string;
  profiles?: { full_name: string; email: string } | null;
}

export interface GradeBand {
  grade: string;
  minPercentage: number;
  remark: string;
}

export interface InstitutionSettings {
  id: string;
  centre_name: string;
  support_email: string;
  grading_scale: GradeBand[];
  default_strict_mode: boolean;
  default_max_violations: number;
  updated_at: string;
}

export interface LeaderboardEntry {
  rank: number;
  student_id: string;
  student_name: string;
  student_code: string | null;
  exams_completed: number;
  total_exams: number;
  total_score: number;
  max_score: number;
  average_percentage: number;
  best_percentage: number;
  is_current_user: boolean;
}

export interface LeaderboardExamOption {
  id: string;
  title: string;
  subject_name: string;
  subject_code: string;
  class_id: string | null;
}
