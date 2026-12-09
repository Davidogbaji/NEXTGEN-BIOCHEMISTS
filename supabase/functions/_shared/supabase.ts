import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

export interface AuthContext {
  userId: string;
  email: string;
  role: 'admin' | 'student';
  fullName: string;
  isActive: boolean;
}

export function getServiceClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function requireAuth(req: Request, serviceClient: SupabaseClient): Promise<AuthContext> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new HttpError('Missing or invalid Authorization header', 401);
  }
  const token = authHeader.replace('Bearer ', '').trim();

  const { data: userData, error: userErr } = await serviceClient.auth.getUser(token);
  if (userErr || !userData?.user) {
    throw new HttpError(userErr?.message || 'Invalid or expired session', 401);
  }

  let { data: profile, error: profErr } = await serviceClient
    .from('profiles')
    .select('id, email, role, full_name, is_active')
    .eq('id', userData.user.id)
    .maybeSingle();

  if (profErr) {
    throw new HttpError(`Failed to load user profile: ${profErr.message}`, 500);
  }

  if (!profile) {
    const appRole = userData.user.app_metadata?.role === 'admin' ? 'admin' : 'student';
    const fallbackName =
      String(userData.user.user_metadata?.full_name ?? '').trim() ||
      (userData.user.email ? userData.user.email.split('@')[0] : 'Student');
    const rawCode = String(userData.user.user_metadata?.student_code ?? '').trim();

    const { data: created, error: createErr } = await serviceClient
      .from('profiles')
      .upsert(
        {
          id: userData.user.id,
          email: userData.user.email ?? `${userData.user.id}@nextgenbiochemists.local`,
          full_name: fallbackName,
          role: appRole,
          student_code: rawCode || null,
          is_active: true,
        },
        { onConflict: 'id' },
      )
      .select('id, email, role, full_name, is_active')
      .single();

    if (createErr || !created) {
      throw new HttpError(
        createErr?.message ? `User profile not ready: ${createErr.message}` : 'User profile not found',
        403,
      );
    }
    profile = created;
  }

  if (!profile.is_active) {
    throw new HttpError('Account is deactivated. Contact administrator.', 403);
  }

  return {
    userId: profile.id,
    email: profile.email,
    role: profile.role as 'admin' | 'student',
    fullName: profile.full_name,
    isActive: profile.is_active,
  };
}

export async function writeAuditLog(
  serviceClient: SupabaseClient,
  params: {
    actorId: string | null;
    actorRole: string | null;
    action: string;
    resourceType: string;
    resourceId?: string | null;
    metadata?: Record<string, unknown>;
    req?: Request;
  },
) {
  const ipAddress =
    params.req?.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    params.req?.headers.get('cf-connecting-ip') ??
    null;

  await serviceClient.from('audit_logs').insert({
    actor_id: params.actorId,
    actor_role: params.actorRole,
    action: params.action,
    resource_type: params.resourceType,
    resource_id: params.resourceId ?? null,
    metadata: params.metadata ?? {},
    ip_address: ipAddress,
  });
}

export class HttpError extends Error {
  status: number;
  extra?: Record<string, unknown>;
  constructor(message: string, status = 400, extra?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
