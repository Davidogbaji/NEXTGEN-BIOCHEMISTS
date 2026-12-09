import { createClient } from '@supabase/supabase-js';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();

function isValidHttpUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

const hasPlaceholder =
  !rawUrl ||
  !rawAnonKey ||
  rawUrl.includes('your-project-ref') ||
  rawAnonKey.includes('your-supabase-anon-key');

export const supabaseConfigError: string | null = !rawUrl || !rawAnonKey
  ? 'Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in .env.'
  : rawUrl.includes('your-project-ref') || rawAnonKey.includes('your-supabase-anon-key')
    ? 'Supabase placeholder credentials are still set in .env.'
    : !isValidHttpUrl(rawUrl)
      ? `Invalid VITE_SUPABASE_URL ("${rawUrl}"). It must be an https:// URL like https://<project-ref>.supabase.co (not a publishable key).`
      : null;

export const isSupabaseConfigured = Boolean(!hasPlaceholder && isValidHttpUrl(rawUrl));

const safeUrl = isValidHttpUrl(rawUrl) ? rawUrl : 'https://placeholder.supabase.co';
const safeAnonKey = rawAnonKey || 'placeholder-anon-key';

export const supabase = createClient(safeUrl, safeAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

export class EdgeFunctionError extends Error {
  status: number;
  data?: Record<string, unknown>;
  constructor(message: string, status = 400, data?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function getValidAccessToken(forceRefresh = false): Promise<string | null> {
  if (forceRefresh) {
    const { data, error } = await supabase.auth.refreshSession();
    if (error || !data.session?.access_token) {
      return null;
    }
    return data.session.access_token;
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();

  const expiresAtMs = (session?.expires_at ?? 0) * 1000;
  if (!session?.access_token || (expiresAtMs > 0 && expiresAtMs - Date.now() < 30_000)) {
    const { data, error } = await supabase.auth.refreshSession();
    if (!error && data.session?.access_token) {
      return data.session.access_token;
    }
  }

  return session?.access_token ?? null;
}

export async function invokeEdgeFunction<TResponse>(
  functionName: string,
  payload: Record<string, unknown>,
): Promise<TResponse> {
  const baseUrl = safeUrl.replace(/\/+$/, '');
  const callOnce = async (accessToken: string) => {
    const res = await fetch(`${baseUrl}/functions/v1/${functionName}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
        apikey: safeAnonKey,
      },
      body: JSON.stringify(payload),
    });

    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsed = { error: text || 'Unexpected response from server' };
    }
    return { res, parsed };
  };

  let token = await getValidAccessToken(false);
  if (!token) {
    throw new EdgeFunctionError('Authentication session expired. Please sign out and sign in again.', 401);
  }

  let { res, parsed } = await callOnce(token);

  if (res.status === 401) {
    const refreshed = await getValidAccessToken(true);
    if (refreshed) {
      token = refreshed;
      ({ res, parsed } = await callOnce(token));
    }
  }

  if (!res.ok) {
    throw new EdgeFunctionError(
      String(parsed.error || parsed.message || `Request failed with status ${res.status}`),
      res.status,
      parsed,
    );
  }

  return parsed as TResponse;
}
