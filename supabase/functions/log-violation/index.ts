import { corsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { finalizeAttemptAndGrade } from '../_shared/grading.ts';
import { HttpError, getServiceClient, requireAuth, writeAuditLog } from '../_shared/supabase.ts';

const ALLOWED_VIOLATIONS = new Set([
  'tab_switch',
  'page_hidden',
  'window_blur',
  'fullscreen_exit',
  'navigation_attempt',
  'context_menu',
  'copy_paste_attempt',
  'seb_mismatch',
  'other',
]);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const serviceClient = getServiceClient();
    const auth = await requireAuth(req, serviceClient);
    const body = await req.json();

    const attemptId = body?.attemptId as string | undefined;
    const violationType = String(body?.violationType ?? 'other');
    const description = String(body?.description ?? '').slice(0, 500);

    if (!attemptId) {
      throw new HttpError('attemptId is required', 400);
    }
    if (!ALLOWED_VIOLATIONS.has(violationType)) {
      throw new HttpError('Invalid violation_type', 400);
    }

    const { data: attempt, error: attErr } = await serviceClient
      .from('exam_attempts')
      .select('*, exams(strict_mode_enabled, max_violations, violation_action)')
      .eq('id', attemptId)
      .single();

    if (attErr || !attempt) {
      throw new HttpError('Attempt not found', 404);
    }
    if (attempt.student_id !== auth.userId) {
      throw new HttpError('Unauthorized attempt access', 403);
    }

    if (attempt.status !== 'in_progress') {
      return jsonResponse({
        alreadyLocked: true,
        violationCount: attempt.violation_count,
        autoSubmitted: false,
      });
    }

    const examConfig = Array.isArray(attempt.exams) ? attempt.exams[0] : attempt.exams;
    const newCount = Number(attempt.violation_count ?? 0) + 1;
    const nowIso = new Date().toISOString();

    const { error: insErr } = await serviceClient.from('exam_violations').insert({
      exam_attempt_id: attempt.id,
      student_id: auth.userId,
      violation_type: violationType,
      violation_count: newCount,
      timestamp: nowIso,
      description,
    });

    if (insErr) throw insErr;

    const maxViolations = Number(examConfig?.max_violations ?? 3);
    const strictEnabled = Boolean(examConfig?.strict_mode_enabled ?? true);
    const violationAction = String(examConfig?.violation_action ?? 'auto_submit');
    const limitReached = strictEnabled && newCount >= maxViolations;

    const { error: updErr } = await serviceClient
      .from('exam_attempts')
      .update({
        violation_count: newCount,
        is_flagged: limitReached ? true : attempt.is_flagged,
        flag_reason: limitReached
          ? `Reached violation limit (${newCount}/${maxViolations}): ${violationType}`
          : attempt.flag_reason,
      })
      .eq('id', attempt.id);

    if (updErr) throw updErr;

    await writeAuditLog(serviceClient, {
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'exam_violation_recorded',
      resourceType: 'exam_attempt',
      resourceId: attempt.id,
      metadata: { violation_type: violationType, violation_count: newCount, max_violations: maxViolations },
      req,
    });

    let autoSubmitted = false;
    let submissionResult = null;

    if (limitReached && violationAction === 'auto_submit') {
      submissionResult = await finalizeAttemptAndGrade(serviceClient, {
        attemptId: attempt.id,
        submissionMode: 'violation_limit',
        flagReason: `Auto-submitted after reaching ${newCount}/${maxViolations} violations (${violationType})`,
      });
      autoSubmitted = true;

      await writeAuditLog(serviceClient, {
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'exam_auto_submitted_violation_limit',
        resourceType: 'exam_attempt',
        resourceId: attempt.id,
        metadata: { violation_count: newCount, max_violations: maxViolations },
        req,
      });
    }

    return jsonResponse({
      serverTime: nowIso,
      violationCount: newCount,
      maxViolations,
      limitReached,
      flagged: limitReached,
      autoSubmitted,
      submission: submissionResult?.submission ?? null,
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, err.extra);
    }
    console.error('log-violation error:', err);
    return errorResponse(err instanceof Error ? err.message : 'Internal server error', 500);
  }
});
