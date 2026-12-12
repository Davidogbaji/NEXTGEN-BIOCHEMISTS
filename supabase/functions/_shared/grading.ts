import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

export interface GradeBand {
  grade: string;
  minPercentage: number;
  remark: string;
}

export const DEFAULT_GRADING_SCALE: GradeBand[] = [
  { grade: 'A', minPercentage: 75, remark: 'Distinction' },
  { grade: 'B', minPercentage: 65, remark: 'Very Good' },
  { grade: 'C', minPercentage: 50, remark: 'Credit' },
  { grade: 'D', minPercentage: 40, remark: 'Pass' },
  { grade: 'F', minPercentage: 0, remark: 'Fail' },
];

export function isQuestionAutoGradable(
  questionType: string,
  correctAnswer?: Record<string, unknown> | null,
): boolean {
  if (['mcq', 'true_false', 'fill_blank', 'multi_select'].includes(questionType)) {
    return true;
  }
  if (
    questionType === 'short_answer' &&
    Array.isArray(correctAnswer?.acceptedAnswers) &&
    correctAnswer.acceptedAnswers.length > 0
  ) {
    return true;
  }
  return false;
}

export function evaluateObjectiveQuestion(
  questionType: string,
  correctAnswer: Record<string, unknown>,
  studentAnswer: Record<string, unknown>,
  maxMarks: number,
): { isCorrect: boolean; score: number } {
  if (questionType === 'mcq' || questionType === 'true_false') {
    const expected = String(correctAnswer?.optionId ?? '').trim();
    const actual = String(studentAnswer?.optionId ?? '').trim();
    const isCorrect = expected.length > 0 && expected === actual;
    return { isCorrect, score: isCorrect ? maxMarks : 0 };
  }

  if (questionType === 'multi_select') {
    const expectedArr = Array.isArray(correctAnswer?.optionIds)
      ? correctAnswer.optionIds.map((v) => String(v)).sort()
      : [];
    const actualArr = Array.isArray(studentAnswer?.optionIds)
      ? Array.from(new Set(studentAnswer.optionIds.map((v) => String(v)))).sort()
      : [];

    const isCorrect =
      expectedArr.length > 0 &&
      expectedArr.length === actualArr.length &&
      expectedArr.every((v, idx) => v === actualArr[idx]);

    return { isCorrect, score: isCorrect ? maxMarks : 0 };
  }

  if (
    questionType === 'fill_blank' ||
    (questionType === 'short_answer' &&
      Array.isArray(correctAnswer?.acceptedAnswers) &&
      correctAnswer.acceptedAnswers.length > 0)
  ) {
    const accepted = Array.isArray(correctAnswer?.acceptedAnswers)
      ? correctAnswer.acceptedAnswers.map((v) => String(v))
      : [];
    const caseSensitive = Boolean(correctAnswer?.caseSensitive);
    const rawActual = String(studentAnswer?.text ?? '').trim();
    if (!rawActual) return { isCorrect: false, score: 0 };

    const normalizedActual = caseSensitive ? rawActual : rawActual.toLowerCase();
    const isCorrect = accepted.some((ans) => {
      const t = ans.trim();
      return (caseSensitive ? t : t.toLowerCase()) === normalizedActual;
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

export async function finalizeAttemptAndGrade(
  serviceClient: SupabaseClient,
  params: {
    attemptId: string;
    submissionMode: 'manual' | 'timer_expired' | 'violation_limit';
    flagReason?: string | null;
  },
) {
  const nowIso = new Date().toISOString();

  const { data: attempt, error: attemptErr } = await serviceClient
    .from('exam_attempts')
    .select('*, exams(*)')
    .eq('id', params.attemptId)
    .single();

  if (attemptErr || !attempt) {
    throw new Error('Exam attempt not found');
  }

  // Idempotent return if already submitted
  if (attempt.status !== 'in_progress') {
    const { data: existingSub } = await serviceClient
      .from('submissions')
      .select('*')
      .eq('attempt_id', attempt.id)
      .maybeSingle();
    const { data: existingRes } = await serviceClient
      .from('results')
      .select('*')
      .eq('attempt_id', attempt.id)
      .maybeSingle();
    return { attempt, submission: existingSub, result: existingRes, alreadySubmitted: true };
  }

  const exam = attempt.exams;

  // Fetch all exam questions with their authoritative correct_answer & marks
  const { data: examQuestions, error: eqErr } = await serviceClient
    .from('exam_questions')
    .select('question_id, marks_override, questions(id, question_type, correct_answer, marks)')
    .eq('exam_id', attempt.exam_id);

  if (eqErr) throw eqErr;

  // Fetch student's saved answers
  const { data: savedAnswers, error: ansErr } = await serviceClient
    .from('student_answers')
    .select('*')
    .eq('attempt_id', attempt.id);

  if (ansErr) throw ansErr;

  const answerMap = new Map<string, Record<string, unknown>>();
  for (const row of savedAnswers ?? []) {
    answerMap.set(row.question_id, row);
  }

  let objectiveScore = 0;
  let manualScore = 0;
  let maxScore = 0;
  let requiresManualGrading = false;

  for (const eq of examQuestions ?? []) {
    const q = Array.isArray(eq.questions) ? eq.questions[0] : eq.questions;
    if (!q) continue;

    const maxMarks = Number(eq.marks_override ?? q.marks ?? 0);
    maxScore += maxMarks;

    const existingAns = answerMap.get(q.id);
    const isObjective = isQuestionAutoGradable(
      q.question_type,
      (q.correct_answer as Record<string, unknown>) ?? {},
    );

    if (isObjective) {
      const studentAnsJson = (existingAns?.answer_json as Record<string, unknown>) ?? {};
      const { isCorrect, score } = evaluateObjectiveQuestion(
        q.question_type,
        (q.correct_answer as Record<string, unknown>) ?? {},
        studentAnsJson,
        maxMarks,
      );
      objectiveScore += score;

      if (existingAns) {
        await serviceClient
          .from('student_answers')
          .update({
            is_objective_correct: isCorrect,
            objective_score: score,
            graded_at: nowIso,
          })
          .eq('id', existingAns.id);
      } else {
        // Ensure a row exists for unattempted objective questions (0 score)
        await serviceClient.from('student_answers').insert({
          attempt_id: attempt.id,
          question_id: q.id,
          student_id: attempt.student_id,
          answer_json: {},
          is_objective_correct: false,
          objective_score: 0,
          graded_at: nowIso,
        });
      }
    } else {
      requiresManualGrading = true;
      manualScore += Number(existingAns?.manual_score ?? 0);
    }
  }

  const totalScore = Number((objectiveScore + manualScore).toFixed(2));
  const effectiveMax = maxScore > 0 ? maxScore : Number(exam.total_marks || 100);
  const percentage = effectiveMax > 0 ? Number(((totalScore / effectiveMax) * 100).toFixed(2)) : 0;

  const { data: settings } = await serviceClient
    .from('institution_settings')
    .select('grading_scale')
    .limit(1)
    .maybeSingle();

  const scale = (settings?.grading_scale as GradeBand[]) ?? DEFAULT_GRADING_SCALE;
  const { grade, remark } = computeLetterGrade(percentage, scale);

  const passThreshold = Number(exam.pass_mark ?? 50);
  const passed = totalScore >= passThreshold;

  const newAttemptStatus =
    params.submissionMode === 'manual'
      ? requiresManualGrading
        ? 'submitted'
        : 'graded'
      : 'auto_submitted';

  const shouldFlag =
    params.submissionMode === 'violation_limit' || attempt.is_flagged;

  const { data: updatedAttempt, error: updAttErr } = await serviceClient
    .from('exam_attempts')
    .update({
      status: newAttemptStatus,
      submitted_at: nowIso,
      is_flagged: shouldFlag,
      flag_reason: params.flagReason ?? attempt.flag_reason,
    })
    .eq('id', attempt.id)
    .select('*')
    .single();

  if (updAttErr) throw updAttErr;

  const gradingStatus = requiresManualGrading ? 'pending_manual' : 'graded';

  const { data: submission, error: subErr } = await serviceClient
    .from('submissions')
    .upsert(
      {
        attempt_id: attempt.id,
        exam_id: attempt.exam_id,
        student_id: attempt.student_id,
        submitted_at: nowIso,
        submission_mode: params.submissionMode,
        objective_score: objectiveScore,
        manual_score: manualScore,
        total_score: totalScore,
        grading_status: gradingStatus,
        graded_at: requiresManualGrading ? null : nowIso,
      },
      { onConflict: 'attempt_id' },
    )
    .select('*')
    .single();

  if (subErr) throw subErr;

  const autoPublish =
    !requiresManualGrading && exam.result_publication === 'immediate';

  const { data: result, error: resErr } = await serviceClient
    .from('results')
    .upsert(
      {
        submission_id: submission.id,
        attempt_id: attempt.id,
        exam_id: attempt.exam_id,
        student_id: attempt.student_id,
        total_score: totalScore,
        max_score: effectiveMax,
        percentage,
        grade,
        passed,
        remarks: remark,
        is_published: autoPublish,
        published_at: autoPublish ? nowIso : null,
      },
      { onConflict: 'attempt_id' },
    )
    .select('*')
    .single();

  if (resErr) throw resErr;

  return { attempt: updatedAttempt, submission, result, alreadySubmitted: false };
}
