import { corsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { finalizeAttemptAndGrade } from '../_shared/grading.ts';
import { HttpError, getServiceClient, requireAuth, writeAuditLog } from '../_shared/supabase.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const serviceClient = getServiceClient();
    const auth = await requireAuth(req, serviceClient);
    const body = await req.json();

    const attemptId = body?.attemptId as string | undefined;
    const requestedMode = (body?.submissionMode as string | undefined) ?? 'manual';

    if (!attemptId) {
      throw new HttpError('attemptId is required', 400);
    }

    const { data: attempt, error: attErr } = await serviceClient
      .from('exam_attempts')
      .select('id, student_id, server_deadline, status')
      .eq('id', attemptId)
      .single();

    if (attErr || !attempt) {
      throw new HttpError('Attempt not found', 404);
    }
    if (auth.role !== 'admin' && attempt.student_id !== auth.userId) {
      throw new HttpError('Unauthorized attempt submission', 403);
    }

    const now = new Date();
    const deadline = new Date(attempt.server_deadline);
    const effectiveMode: 'manual' | 'timer_expired' | 'violation_limit' =
      requestedMode === 'violation_limit'
        ? 'violation_limit'
        : now > deadline || requestedMode === 'timer_expired'
          ? 'timer_expired'
          : 'manual';

    const finalized = await finalizeAttemptAndGrade(serviceClient, {
      attemptId: attempt.id,
      submissionMode: effectiveMode,
    });

    if (!finalized.alreadySubmitted) {
      await writeAuditLog(serviceClient, {
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'exam_submitted',
        resourceType: 'exam_attempt',
        resourceId: attempt.id,
        metadata: {
          submission_mode: effectiveMode,
          objective_score: finalized.submission?.objective_score,
          grading_status: finalized.submission?.grading_status,
        },
        req,
      });
    }

    return jsonResponse({
      serverTime: now.toISOString(),
      ...finalized,
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, err.extra);
    }
    console.error('submit-exam error:', err);
    return errorResponse(err instanceof Error ? err.message : 'Internal server error', 500);
  }
});
