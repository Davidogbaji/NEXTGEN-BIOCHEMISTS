import { corsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { HttpError, getServiceClient, requireAuth, writeAuditLog } from '../_shared/supabase.ts';

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const serviceClient = getServiceClient();
    const auth = await requireAuth(req, serviceClient);
    const body = await req.json();
    const examId = body?.examId as string | undefined;
    const resumeAttemptId = body?.attemptId as string | undefined;

    if (!examId && !resumeAttemptId) {
      throw new HttpError('examId or attemptId is required', 400);
    }

    const serverNow = new Date();

    // Resume existing attempt if attemptId provided or an in_progress attempt exists
    let targetExamId = examId;
    if (resumeAttemptId) {
      const { data: existing, error: exErr } = await serviceClient
        .from('exam_attempts')
        .select('*')
        .eq('id', resumeAttemptId)
        .eq('student_id', auth.userId)
        .single();

      if (exErr || !existing) {
        throw new HttpError('Exam attempt not found', 404);
      }
      targetExamId = existing.exam_id;
    }

    const { data: exam, error: examErr } = await serviceClient
      .from('exams')
      .select('*, subjects(name, code), classes(name)')
      .eq('id', targetExamId)
      .single();

    if (examErr || !exam) {
      throw new HttpError('Examination not found', 404);
    }

    // Check enrollment if exam is assigned to a specific class
    if (auth.role !== 'admin' && exam.class_id) {
      const { data: enrollment } = await serviceClient
        .from('student_classes')
        .select('id')
        .eq('student_id', auth.userId)
        .eq('class_id', exam.class_id)
        .maybeSingle();

      if (!enrollment) {
        throw new HttpError('You are not enrolled in the class for this examination', 403);
      }
    }

    // Safe Exam Browser validation if enabled on exam
    if (exam.seb_enabled && auth.role !== 'admin') {
      const sebConfigKey = req.headers.get('x-safeexambrowser-configkeyhash');
      const sebRequestHash = req.headers.get('x-safeexambrowser-requesthash');
      const userAgent = req.headers.get('user-agent') ?? '';

      const isSebUa = userAgent.includes('SEB/');
      const keyMatches =
        !exam.seb_config_key_hash ||
        (sebConfigKey && sebConfigKey.toLowerCase() === exam.seb_config_key_hash.toLowerCase());

      if (!isSebUa || !keyMatches || (!sebConfigKey && !sebRequestHash)) {
        throw new HttpError(
          'This examination requires Safe Exam Browser (SEB) with the authorized exam configuration.',
          403,
          { sebRequired: true },
        );
      }
    }

    // Strict server-side time-lock: never allow students into an exam before start_time
    const startTime = new Date(exam.start_time);
    const endTime = new Date(exam.end_time);
    if (auth.role !== 'admin' && serverNow < startTime) {
      throw new HttpError(
        `This examination is locked until ${startTime.toISOString()}`,
        403,
        {
          lockedUntilStart: true,
          startTime: exam.start_time,
          serverTime: serverNow.toISOString(),
        },
      );
    }

    // Look for existing in_progress attempt for this exam
    const { data: activeAttempt } = await serviceClient
      .from('exam_attempts')
      .select('*')
      .eq('exam_id', exam.id)
      .eq('student_id', auth.userId)
      .eq('status', 'in_progress')
      .order('attempt_number', { ascending: false })
      .limit(1)
      .maybeSingle();

    let attempt = activeAttempt;

    if (!attempt) {
      if (exam.status !== 'published') {
        throw new HttpError('This examination is not currently published', 403);
      }
      if (serverNow < startTime) {
        throw new HttpError('This examination has not started yet', 403, {
          lockedUntilStart: true,
          startTime: exam.start_time,
          serverTime: serverNow.toISOString(),
        });
      }
      if (serverNow >= endTime) {
        throw new HttpError('This examination window has already closed', 403);
      }

      const { count: pastCount } = await serviceClient
        .from('exam_attempts')
        .select('id', { count: 'exact', head: true })
        .eq('exam_id', exam.id)
        .eq('student_id', auth.userId);

      const attemptsUsed = pastCount ?? 0;
      if (attemptsUsed >= exam.attempts_allowed) {
        throw new HttpError('You have used all allowed attempts for this examination', 403);
      }

      // Fetch exam questions to build deterministic/randomized order for this attempt
      const { data: eqRows, error: eqErr } = await serviceClient
        .from('exam_questions')
        .select('question_id, order_index, questions(id, question_type, options)')
        .eq('exam_id', exam.id)
        .order('order_index', { ascending: true });

      if (eqErr) throw eqErr;
      if (!eqRows || eqRows.length === 0) {
        throw new HttpError('This examination has no questions configured yet', 400);
      }

      const baseQuestionIds = eqRows.map((r) => r.question_id);
      const questionOrder = exam.randomize_questions
        ? shuffleArray(baseQuestionIds)
        : baseQuestionIds;

      const optionOrders: Record<string, string[]> = {};
      if (exam.randomize_options) {
        for (const r of eqRows) {
          const q = Array.isArray(r.questions) ? r.questions[0] : r.questions;
          if (q && (q.question_type === 'mcq' || q.question_type === 'multi_select') && Array.isArray(q.options)) {
            const optIds = q.options.map((o: { id: string }) => o.id);
            optionOrders[q.id] = shuffleArray(optIds);
          }
        }
      }

      const durationDeadline = new Date(serverNow.getTime() + exam.duration_minutes * 60_000);
      const serverDeadline = durationDeadline < endTime ? durationDeadline : endTime;

      const { data: createdAttempt, error: createErr } = await serviceClient
        .from('exam_attempts')
        .insert({
          exam_id: exam.id,
          student_id: auth.userId,
          attempt_number: attemptsUsed + 1,
          status: 'in_progress',
          started_at: serverNow.toISOString(),
          server_deadline: serverDeadline.toISOString(),
          question_order: questionOrder,
          option_orders: optionOrders,
          ip_address: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
          user_agent: req.headers.get('user-agent') ?? null,
        })
        .select('*')
        .single();

      if (createErr || !createdAttempt) {
        throw createErr ?? new Error('Failed to start exam attempt');
      }

      attempt = createdAttempt;

      await writeAuditLog(serviceClient, {
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'exam_attempt_started',
        resourceType: 'exam_attempt',
        resourceId: attempt.id,
        metadata: { exam_id: exam.id, attempt_number: attempt.attempt_number },
        req,
      });
    }

    // Fetch sanitized questions (NEVER exposes correct_answer!)
    const { data: eqFull, error: eqFullErr } = await serviceClient
      .from('exam_questions')
      .select('question_id, order_index, marks_override, questions(id, question_type, prompt, options, marks, allow_file_upload)')
      .eq('exam_id', exam.id);

    if (eqFullErr) throw eqFullErr;

    const qById = new Map<string, Record<string, unknown>>();
    for (const row of eqFull ?? []) {
      const q = Array.isArray(row.questions) ? row.questions[0] : row.questions;
      if (!q) continue;
      const sanitizedOptions = Array.isArray(q.options)
        ? q.options.map((o: { id: string; text: string }) => ({ id: o.id, text: o.text }))
        : [];
      const orderList = (attempt.option_orders as Record<string, string[]>)?.[q.id];
      const orderedOptions = Array.isArray(orderList)
        ? orderList
            .map((oid) => sanitizedOptions.find((o) => o.id === oid))
            .filter(Boolean)
        : sanitizedOptions;

      qById.set(q.id, {
        question_id: q.id,
        question_type: q.question_type,
        prompt: q.prompt,
        options: orderedOptions,
        marks: Number(row.marks_override ?? q.marks ?? 1),
        allow_file_upload: Boolean(q.allow_file_upload),
      });
    }

    const orderedQuestions = (attempt.question_order as string[])
      .map((qid, idx) => {
        const item = qById.get(qid);
        return item ? { ...item, order_index: idx + 1 } : null;
      })
      .filter(Boolean);

    // Existing saved answers for state restoration after refresh
    const { data: savedAnswers } = await serviceClient
      .from('student_answers')
      .select('question_id, answer_json, theory_html, uploaded_file_path, uploaded_file_name, uploaded_file_mime, uploaded_file_size, saved_at')
      .eq('attempt_id', attempt.id);

    return jsonResponse({
      serverTime: new Date().toISOString(),
      attempt,
      exam: {
        id: exam.id,
        title: exam.title,
        description: exam.description,
        instructions: exam.instructions,
        duration_minutes: exam.duration_minutes,
        total_marks: exam.total_marks,
        pass_mark: exam.pass_mark,
        strict_mode_enabled: exam.strict_mode_enabled,
        max_violations: exam.max_violations,
        violation_action: exam.violation_action,
        require_fullscreen: exam.require_fullscreen,
        disable_copy_paste: exam.disable_copy_paste,
        seb_enabled: exam.seb_enabled,
        subject: exam.subjects,
        class_info: exam.classes,
      },
      questions: orderedQuestions,
      answers: savedAnswers ?? [],
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, err.extra);
    }
    console.error('start-exam-attempt error:', err);
    return errorResponse(err instanceof Error ? err.message : 'Internal server error', 500);
  }
});
