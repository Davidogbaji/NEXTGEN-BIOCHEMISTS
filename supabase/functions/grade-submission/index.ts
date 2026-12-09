import { corsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { DEFAULT_GRADING_SCALE, computeLetterGrade, type GradeBand } from '../_shared/grading.ts';
import { HttpError, getServiceClient, requireAuth, writeAuditLog } from '../_shared/supabase.ts';

interface QuestionGradeInput {
  questionId: string;
  manualScore: number;
  tutorFeedback?: string;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const serviceClient = getServiceClient();
    const auth = await requireAuth(req, serviceClient);

    if (auth.role !== 'admin') {
      throw new HttpError('Only administrators/tutors can grade submissions', 403);
    }

    const body = await req.json();
    const attemptId = body?.attemptId as string | undefined;
    const grades = (body?.grades as QuestionGradeInput[]) ?? [];
    const finalize = Boolean(body?.finalize);
    const publishResult = Boolean(body?.publishResult);
    const overallRemarks = typeof body?.remarks === 'string' ? body.remarks : undefined;

    if (!attemptId) {
      throw new HttpError('attemptId is required', 400);
    }

    const { data: attempt, error: attErr } = await serviceClient
      .from('exam_attempts')
      .select('*, exams(*)')
      .eq('id', attemptId)
      .single();

    if (attErr || !attempt) {
      throw new HttpError('Attempt not found', 404);
    }
    if (attempt.status === 'in_progress') {
      throw new HttpError('Cannot grade an in-progress attempt before submission', 409);
    }

    const exam = attempt.exams;

    // Fetch exam questions to enforce max marks per question
    const { data: eqRows, error: eqErr } = await serviceClient
      .from('exam_questions')
      .select('question_id, marks_override, questions(id, question_type, marks)')
      .eq('exam_id', attempt.exam_id);

    if (eqErr) throw eqErr;

    const maxMarksMap = new Map<string, number>();
    let totalMaxMarks = 0;

    for (const eq of eqRows ?? []) {
      const q = Array.isArray(eq.questions) ? eq.questions[0] : eq.questions;
      if (!q) continue;
      const m = Number(eq.marks_override ?? q.marks ?? 0);
      maxMarksMap.set(q.id, m);
      totalMaxMarks += m;
    }

    const nowIso = new Date().toISOString();

    for (const item of grades) {
      const maxAllowed = maxMarksMap.get(item.questionId);
      if (maxAllowed === undefined) {
        throw new HttpError(`Question ${item.questionId} does not belong to this exam`, 400);
      }

      const score = Number(item.manualScore);
      if (!Number.isFinite(score) || score < 0 || score > maxAllowed) {
        throw new HttpError(
          `Score for question ${item.questionId} must be between 0 and ${maxAllowed}`,
          400,
        );
      }

      const { data: existingAns } = await serviceClient
        .from('student_answers')
        .select('id')
        .eq('attempt_id', attemptId)
        .eq('question_id', item.questionId)
        .maybeSingle();

      if (existingAns) {
        await serviceClient
          .from('student_answers')
          .update({
            manual_score: score,
            tutor_feedback: item.tutorFeedback ?? '',
            graded_by: auth.userId,
            graded_at: nowIso,
          })
          .eq('id', existingAns.id);
      } else {
        await serviceClient.from('student_answers').insert({
          attempt_id: attemptId,
          question_id: item.questionId,
          student_id: attempt.student_id,
          answer_json: {},
          manual_score: score,
          tutor_feedback: item.tutorFeedback ?? '',
          graded_by: auth.userId,
          graded_at: nowIso,
        });
      }
    }

    // Recompute totals from all student_answers on this attempt
    const { data: allAnswers, error: ansErr } = await serviceClient
      .from('student_answers')
      .select('objective_score, manual_score')
      .eq('attempt_id', attemptId);

    if (ansErr) throw ansErr;

    let objectiveScore = 0;
    let manualScore = 0;
    for (const a of allAnswers ?? []) {
      objectiveScore += Number(a.objective_score ?? 0);
      manualScore += Number(a.manual_score ?? 0);
    }

    const totalScore = Number((objectiveScore + manualScore).toFixed(2));
    const effectiveMax = totalMaxMarks > 0 ? totalMaxMarks : Number(exam.total_marks || 100);
    const percentage = effectiveMax > 0 ? Number(((totalScore / effectiveMax) * 100).toFixed(2)) : 0;

    const { data: settings } = await serviceClient
      .from('institution_settings')
      .select('grading_scale')
      .limit(1)
      .maybeSingle();

    const scale = (settings?.grading_scale as GradeBand[]) ?? DEFAULT_GRADING_SCALE;
    const { grade, remark } = computeLetterGrade(percentage, scale);
    const passed = totalScore >= Number(exam.pass_mark ?? 50);

    const newGradingStatus = finalize ? 'graded' : 'in_review';

    const { data: submission, error: subErr } = await serviceClient
      .from('submissions')
      .update({
        objective_score: objectiveScore,
        manual_score: manualScore,
        total_score: totalScore,
        grading_status: newGradingStatus,
        graded_by: auth.userId,
        graded_at: finalize ? nowIso : null,
      })
      .eq('attempt_id', attemptId)
      .select('*')
      .single();

    if (subErr) throw subErr;

    if (finalize) {
      await serviceClient
        .from('exam_attempts')
        .update({ status: 'graded' })
        .eq('id', attemptId);
    }

    const { data: result, error: resErr } = await serviceClient
      .from('results')
      .upsert(
        {
          submission_id: submission.id,
          attempt_id: attemptId,
          exam_id: attempt.exam_id,
          student_id: attempt.student_id,
          total_score: totalScore,
          max_score: effectiveMax,
          percentage,
          grade,
          passed,
          remarks: overallRemarks ?? remark,
          is_published: publishResult,
          published_at: publishResult ? nowIso : null,
          published_by: publishResult ? auth.userId : null,
        },
        { onConflict: 'attempt_id' },
      )
      .select('*')
      .single();

    if (resErr) throw resErr;

    await writeAuditLog(serviceClient, {
      actorId: auth.userId,
      actorRole: auth.role,
      action: finalize ? 'submission_graded' : 'submission_grading_saved',
      resourceType: 'submission',
      resourceId: submission.id,
      metadata: {
        attempt_id: attemptId,
        total_score: totalScore,
        percentage,
        published: publishResult,
      },
      req,
    });

    return jsonResponse({
      submission,
      result,
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, err.extra);
    }
    console.error('grade-submission error:', err);
    return errorResponse(err instanceof Error ? err.message : 'Internal server error', 500);
  }
});
