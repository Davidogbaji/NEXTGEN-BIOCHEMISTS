import { corsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { HttpError, getServiceClient, requireAuth, writeAuditLog } from '../_shared/supabase.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const serviceClient = getServiceClient();
    const auth = await requireAuth(req, serviceClient);
    if (auth.role !== 'admin') {
      throw new HttpError('Administrator privileges required', 403);
    }

    const body = await req.json();
    const action = String(body?.action ?? '');

    if (action === 'create_user') {
      const email = String(body?.email ?? '').trim().toLowerCase();
      const password = String(body?.password ?? '');
      const fullName = String(body?.fullName ?? '').trim();
      const role = body?.role === 'admin' ? 'admin' : 'student';
      const studentCode = body?.studentCode ? String(body.studentCode).trim() : null;
      const classIds = Array.isArray(body?.classIds) ? (body.classIds as string[]) : [];

      if (!email || !password || !fullName) {
        throw new HttpError('email, password, and fullName are required', 400);
      }
      if (password.length < 8) {
        throw new HttpError('Password must be at least 8 characters', 400);
      }

      const { data: created, error: createErr } = await serviceClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        app_metadata: { role },
        user_metadata: { full_name: fullName, student_code: studentCode },
      });

      if (createErr || !created.user) {
        throw new HttpError(createErr?.message ?? 'Failed to create user', 400);
      }

      // Ensure profile has exact role and student_code
      await serviceClient
        .from('profiles')
        .upsert({
          id: created.user.id,
          email,
          full_name: fullName,
          role,
          student_code: studentCode,
          is_active: true,
        });

      if (role === 'student' && classIds.length > 0) {
        await serviceClient.from('student_classes').insert(
          classIds.map((cid) => ({
            student_id: created.user.id,
            class_id: cid,
          })),
        );
      }

      await writeAuditLog(serviceClient, {
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'user_created',
        resourceType: 'profile',
        resourceId: created.user.id,
        metadata: { email, role, class_count: classIds.length },
        req,
      });

      return jsonResponse({ userId: created.user.id, email, role });
    }

    if (action === 'toggle_active') {
      const targetUserId = String(body?.userId ?? '');
      const isActive = Boolean(body?.isActive);
      if (!targetUserId) throw new HttpError('userId is required', 400);
      if (targetUserId === auth.userId && !isActive) {
        throw new HttpError('You cannot deactivate your own admin account', 400);
      }

      const { error: updErr } = await serviceClient
        .from('profiles')
        .update({ is_active: isActive })
        .eq('id', targetUserId);

      if (updErr) throw updErr;

      await writeAuditLog(serviceClient, {
        actorId: auth.userId,
        actorRole: auth.role,
        action: isActive ? 'user_activated' : 'user_deactivated',
        resourceType: 'profile',
        resourceId: targetUserId,
        req,
      });

      return jsonResponse({ success: true });
    }

    throw new HttpError('Unsupported action', 400);
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, err.extra);
    }
    console.error('admin-manage-users error:', err);
    return errorResponse(err instanceof Error ? err.message : 'Internal server error', 500);
  }
});
