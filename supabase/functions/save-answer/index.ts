import { corsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { finalizeAttemptAndGrade } from '../_shared/grading.ts';
import { HttpError, getServiceClient, requireAuth } from '../_shared/supabase.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const serviceClient = getServiceClient();
    const auth = await requireAuth(req, serviceClient);
    const body = await req.json();

    const attemptId = body?.attemptId as string | undefined;
    const questionId = body?.questionId as string | undefined;

    if (!attemptId || !questionId) {
      throw new HttpError('attemptId and questionId are required', 400);
    }

    const { data: attempt, error: attErr } = await serviceClient
      .from('exam_attempts')
      .select('id, exam_id, student_id, status, server_deadline')
      .eq('id', attemptId)
      .single();

    if (attErr || !attempt) {
      throw new HttpError('Attempt not found', 404);
    }
    if (attempt.student_id !== auth.userId) {
      throw new HttpError('Unauthorized attempt access', 403);
    }
    if (attempt.status !== 'in_progress') {
      throw new HttpError('Attempt is already locked and submitted', 409, { locked: true });
    }

    const now = new Date();
    const deadline = new Date(attempt.server_deadline);
    // Strict server-side deadline enforcement (5s network transit grace)
    if (now.getTime() > deadline.getTime() + 5000) {
      const finalized = await finalizeAttemptAndGrade(serviceClient, {
        attemptId: attempt.id,
        submissionMode: 'timer_expired',
      });
      return jsonResponse(
        {
          expired: true,
          message: 'Deadline expired; examination automatically submitted.',
          ...finalized,
        },
        409,
      );
    }

    // Validate that question belongs to this exam
    const { data: eqLink } = await serviceClient
      .from('exam_questions')
      .select('id')
      .eq('exam_id', attempt.exam_id)
      .eq('question_id', questionId)
      .maybeSingle();

    if (!eqLink) {
      throw new HttpError('Question does not belong to this examination', 400);
    }

    const nowIso = now.toISOString();

    const incomingAnswerJson =
      body?.answerJson && typeof body.answerJson === 'object'
        ? { ...(body.answerJson as Record<string, unknown>) }
        : {};

    // Preserve previously saved uploadedFiles if this save request didn't explicitly modify files
    if (body?.uploadedFile === undefined && !Array.isArray(incomingAnswerJson.uploadedFiles)) {
      const { data: prevAns } = await serviceClient
        .from('student_answers')
        .select('answer_json')
        .eq('attempt_id', attempt.id)
        .eq('question_id', questionId)
        .maybeSingle();

      const prevFiles = (prevAns?.answer_json as { uploadedFiles?: unknown[] } | null)?.uploadedFiles;
      if (Array.isArray(prevFiles) && prevFiles.length > 0) {
        incomingAnswerJson.uploadedFiles = prevFiles;
      }
    }

    const payload: Record<string, unknown> = {
      attempt_id: attempt.id,
      question_id: questionId,
      student_id: auth.userId,
      answer_json: incomingAnswerJson,
      theory_html: typeof body?.theoryHtml === 'string' ? body.theoryHtml : null,
      saved_at: nowIso,
    };

    if (body?.uploadedFile !== undefined) {
      if (body.uploadedFile === null) {
        payload.uploaded_file_path = null;
        payload.uploaded_file_name = null;
        payload.uploaded_file_mime = null;
        payload.uploaded_file_size = null;
      } else {
        payload.uploaded_file_path = String(body.uploadedFile.path ?? '');
        payload.uploaded_file_name = String(body.uploadedFile.name ?? '');
        payload.uploaded_file_mime = String(body.uploadedFile.mime ?? '');
        payload.uploaded_file_size = Number(body.uploadedFile.size ?? 0);
      }
    }

    const { data: saved, error: saveErr } = await serviceClient
      .from('student_answers')
      .upsert(payload, { onConflict: 'attempt_id,question_id' })
      .select('question_id, answer_json, theory_html, uploaded_file_path, uploaded_file_name, uploaded_file_mime, uploaded_file_size, saved_at')
      .single();

    if (saveErr) throw saveErr;

    return jsonResponse({
      serverTime: nowIso,
      saved,
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, err.extra);
    }
    console.error('save-answer error:', err);
    return errorResponse(err instanceof Error ? err.message : 'Internal server error', 500);
  }
});
