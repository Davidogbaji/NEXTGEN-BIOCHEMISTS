import type {
  CorrectAnswerPayload,
  GradeBand,
  QuestionType,
  StudentAnswerJson,
} from '../types/database';

export const DEFAULT_GRADING_SCALE: GradeBand[] = [
  { grade: 'A', minPercentage: 75, remark: 'Distinction' },
  { grade: 'B', minPercentage: 65, remark: 'Very Good' },
  { grade: 'C', minPercentage: 50, remark: 'Credit' },
  { grade: 'D', minPercentage: 40, remark: 'Pass' },
  { grade: 'F', minPercentage: 0, remark: 'Fail' },
];

export const OBJECTIVE_QUESTION_TYPES: ReadonlySet<QuestionType> = new Set([
  'mcq',
  'true_false',
  'fill_blank',
  'multi_select',
]);

export function isObjectiveQuestionType(type: QuestionType): boolean {
  return OBJECTIVE_QUESTION_TYPES.has(type);
}

/**
 * Determines whether a question can be auto-marked without manual tutor grading.
 * All objective types (mcq, true_false, fill_blank, multi_select) are auto-marked;
 * short_answer is auto-marked when acceptedAnswers are provided; theory always requires manual marking.
 */
export function isQuestionAutoGradable(
  type: QuestionType,
  correctAnswer?: CorrectAnswerPayload | null,
): boolean {
  if (OBJECTIVE_QUESTION_TYPES.has(type)) return true;
  if (
    type === 'short_answer' &&
    Array.isArray(correctAnswer?.acceptedAnswers) &&
    correctAnswer.acceptedAnswers.length > 0
  ) {
    return true;
  }
  return false;
}

export function evaluateObjectiveAnswer(
  questionType: QuestionType,
  correctAnswer: CorrectAnswerPayload,
  studentAnswer: StudentAnswerJson,
  maxMarks: number,
): { isCorrect: boolean; score: number } {
  if (questionType === 'mcq' || questionType === 'true_false') {
    const expected = (correctAnswer.optionId ?? '').trim();
    const actual = (studentAnswer.optionId ?? '').trim();
    const isCorrect = expected.length > 0 && expected === actual;
    return { isCorrect, score: isCorrect ? maxMarks : 0 };
  }

  if (questionType === 'multi_select') {
    const expectedArr = Array.isArray(correctAnswer.optionIds)
      ? [...correctAnswer.optionIds].map(String).sort()
      : [];
    const actualArr = Array.isArray(studentAnswer.optionIds)
      ? Array.from(new Set(studentAnswer.optionIds.map(String))).sort()
      : [];
    const isCorrect =
      expectedArr.length > 0 &&
      expectedArr.length === actualArr.length &&
      expectedArr.every((val, i) => val === actualArr[i]);
    return { isCorrect, score: isCorrect ? maxMarks : 0 };
  }

  if (
    questionType === 'fill_blank' ||
    (questionType === 'short_answer' &&
      Array.isArray(correctAnswer.acceptedAnswers) &&
      correctAnswer.acceptedAnswers.length > 0)
  ) {
    const accepted = Array.isArray(correctAnswer.acceptedAnswers)
      ? correctAnswer.acceptedAnswers
      : [];
    const caseSensitive = Boolean(correctAnswer.caseSensitive);
    const rawActual = (studentAnswer.text ?? '').trim();
    if (!rawActual) return { isCorrect: false, score: 0 };

    const normalizedActual = caseSensitive ? rawActual : rawActual.toLowerCase();
    const isCorrect = accepted.some((ans) => {
      const trimmed = ans.trim();
      return (caseSensitive ? trimmed : trimmed.toLowerCase()) === normalizedActual;
    });
    return { isCorrect, score: isCorrect ? maxMarks : 0 };
  }

  return { isCorrect: false, score: 0 };
}

export function computeLetterGrade(
  percentage: number,
  scale: GradeBand[] = DEFAULT_GRADING_SCALE,
): { grade: string; remark: string } {
  const sorted = [...scale].sort((a, b) => b.minPercentage - a.minPercentage);
  for (const band of sorted) {
    if (percentage >= band.minPercentage) {
      return { grade: band.grade, remark: band.remark };
    }
  }
  return { grade: 'F', remark: 'Fail' };
}

/**
 * Computes remaining seconds using server-anchored clock offset:
 * serverOffsetMs = serverNowMs - clientNowAtSyncMs
 * estimatedServerNowMs = currentClientNowMs + serverOffsetMs
 * Changing the local OS clock after sync or between refreshes does NOT extend the deadline.
 */
export function computeRemainingSeconds(
  serverDeadlineIso: string,
  serverOffsetMs: number,
  currentClientNowMs: number = Date.now(),
): number {
  const deadlineMs = new Date(serverDeadlineIso).getTime();
  if (!Number.isFinite(deadlineMs)) return 0;
  const estimatedServerNowMs = currentClientNowMs + serverOffsetMs;
  const diffSec = Math.floor((deadlineMs - estimatedServerNowMs) / 1000);
  return Math.max(0, diffSec);
}

export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

export type ExamSchedulePhase = 'locked_before_start' | 'open' | 'closed';

/**
 * Evaluates whether an exam is currently locked before its start time, open, or closed,
 * anchored to server time via serverOffsetMs so local device clock edits cannot unlock an exam early.
 */
export function getExamScheduleState(
  startTimeIso: string,
  endTimeIso: string,
  serverOffsetMs = 0,
  currentClientNowMs: number = Date.now(),
): {
  phase: ExamSchedulePhase;
  secondsUntilStart: number;
  secondsUntilEnd: number;
} {
  const startMs = new Date(startTimeIso).getTime();
  const endMs = new Date(endTimeIso).getTime();
  const estimatedServerNowMs = currentClientNowMs + serverOffsetMs;

  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return { phase: 'closed', secondsUntilStart: 0, secondsUntilEnd: 0 };
  }

  if (estimatedServerNowMs < startMs) {
    return {
      phase: 'locked_before_start',
      secondsUntilStart: Math.max(0, Math.ceil((startMs - estimatedServerNowMs) / 1000)),
      secondsUntilEnd: Math.max(0, Math.ceil((endMs - estimatedServerNowMs) / 1000)),
    };
  }

  if (estimatedServerNowMs < endMs) {
    return {
      phase: 'open',
      secondsUntilStart: 0,
      secondsUntilEnd: Math.max(0, Math.floor((endMs - estimatedServerNowMs) / 1000)),
    };
  }

  return { phase: 'closed', secondsUntilStart: 0, secondsUntilEnd: 0 };
}

export function formatDurationUntil(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(safe / 86400);
  const hrs = Math.floor((safe % 86400) / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) {
    return `${days}d ${pad(hrs)}h ${pad(mins)}m ${pad(secs)}s`;
  }
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

export function getTimerWarningMilestone(
  remainingSeconds: number,
  alreadyWarned: Set<number>,
): 600 | 300 | 60 | null {
  if (remainingSeconds <= 60 && remainingSeconds > 0 && !alreadyWarned.has(60)) {
    return 60;
  }
  if (remainingSeconds <= 300 && remainingSeconds > 60 && !alreadyWarned.has(300)) {
    return 300;
  }
  if (remainingSeconds <= 600 && remainingSeconds > 300 && !alreadyWarned.has(600)) {
    return 600;
  }
  return null;
}

export const ALLOWED_THEORY_EXTENSIONS = ['.pdf', '.doc', '.docx'] as const;
export const ALLOWED_THEORY_MIMES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);
export const MAX_THEORY_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export function validateTheoryUploadFile(file: {
  name: string;
  type: string;
  size: number;
}): { valid: boolean; error?: string } {
  const lowerName = file.name.toLowerCase();
  const hasValidExt = ALLOWED_THEORY_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  if (!hasValidExt) {
    return {
      valid: false,
      error: 'Only PDF (.pdf), Word 97-2003 (.doc), and Word (.docx) files are accepted.',
    };
  }

  if (file.type && !ALLOWED_THEORY_MIMES.has(file.type)) {
    return {
      valid: false,
      error: `Unsupported file MIME type (${file.type}). Upload a valid PDF or Word document.`,
    };
  }

  if (file.size <= 0) {
    return { valid: false, error: 'Selected file is empty.' };
  }

  if (file.size > MAX_THEORY_FILE_BYTES) {
    return {
      valid: false,
      error: 'File exceeds the maximum allowed size of 10 MB.',
    };
  }

  return { valid: true };
}

/**
 * Generates an XML .seb configuration plist for Safe Exam Browser integration.
 */
export function buildSebConfigXml(params: {
  examTitle: string;
  startUrl: string;
  allowFullscreen?: boolean;
}): string {
  const escapeXml = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>originatorVersion</key>
  <string>NEXTGEN BIOCHEMISTS 1.0</string>
  <key>startURL</key>
  <string>${escapeXml(params.startUrl)}</string>
  <key>sendBrowserExamKey</key>
  <true/>
  <key>browserViewMode</key>
  <integer>${params.allowFullscreen === false ? 0 : 1}</integer>
  <key>allowQuit</key>
  <false/>
  <key>enableRightMouse</key>
  <false/>
  <key>allowPrint</key>
  <false/>
  <key>allowSwitchToApplications</key>
  <false/>
  <key>examSessionClearCookiesOnEnd</key>
  <true/>
  <key>browserWindowTitleSuffix</key>
  <string> - ${escapeXml(params.examTitle)}</string>
</dict>
</plist>
`;
}
