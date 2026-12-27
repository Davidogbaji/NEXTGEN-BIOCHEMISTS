import { corsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { HttpError, getServiceClient, requireAuth } from '../_shared/supabase.ts';

interface DiscoveredFile {
  path: string;
  name: string;
  mime: string;
  size: number;
  questionId: string;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const serviceClient = getServiceClient();
    const auth = await requireAuth(req, serviceClient);

    if (auth.role !== 'admin') {
      throw new HttpError('Only administrators/tutors can inspect submission scripts', 403);
    }

    const body = await req.json();
    const attemptId = body?.attemptId as string | undefined;
    if (!attemptId) {
      throw new HttpError('attemptId is required', 400);
    }

    const { data: attempt, error: attErr } = await serviceClient
      .from('exam_attempts')
      .select('id, student_id, exam_id')
      .eq('id', attemptId)
      .single();

    if (attErr || !attempt) {
      throw new HttpError('Exam attempt not found', 404);
    }

    const { data: answers, error: ansErr } = await serviceClient
      .from('student_answers')
      .select('question_id, answer_json, uploaded_file_path, uploaded_file_name, uploaded_file_mime, uploaded_file_size')
      .eq('attempt_id', attemptId);

    if (ansErr) throw ansErr;

    const filesByQuestion: Record<string, DiscoveredFile[]> = {};
    const seenPaths = new Set<string>();

    const addFile = (questionId: string, file: Omit<DiscoveredFile, 'questionId'>) => {
      if (!file.path || seenPaths.has(file.path)) return;
      seenPaths.add(file.path);
      if (!filesByQuestion[questionId]) filesByQuestion[questionId] = [];
      filesByQuestion[questionId].push({ ...file, questionId });
    };

    for (const ans of answers ?? []) {
      const jsonFiles = (ans.answer_json as { uploadedFiles?: Array<Record<string, unknown>> } | null)
        ?.uploadedFiles;
      if (Array.isArray(jsonFiles)) {
        for (const f of jsonFiles) {
          const p = String(f?.path ?? '');
          const n = String(f?.name ?? '');
          if (p && n) {
            addFile(ans.question_id, {
              path: p,
              name: n,
              mime: String(f?.mime ?? ''),
              size: Number(f?.size ?? 0),
            });
          }
        }
      }
      if (ans.uploaded_file_path && ans.uploaded_file_name) {
        addFile(ans.question_id, {
          path: ans.uploaded_file_path,
          name: ans.uploaded_file_name,
          mime: ans.uploaded_file_mime ?? '',
          size: Number(ans.uploaded_file_size ?? 0),
        });
      }
    }

    // Also inspect Storage directly under <student_id>/<attemptId>/<questionId>/
    // so files uploaded to Storage are still visible even if answer metadata lagged.
    const attemptPrefix = `${attempt.student_id}/${attemptId}`;
    const { data: qFolders } = await serviceClient.storage
      .from('theory-scripts')
      .list(attemptPrefix, { limit: 100 });

    for (const folder of qFolders ?? []) {
      if (!folder.name || folder.id !== null) continue;
      const qId = folder.name;
      const qPrefix = `${attemptPrefix}/${qId}`;
      const { data: objects } = await serviceClient.storage
        .from('theory-scripts')
        .list(qPrefix, { limit: 100 });

      for (const obj of objects ?? []) {
        if (!obj.name || obj.id === null) continue;
        const fullPath = `${qPrefix}/${obj.name}`;
        // Strip "<timestamp>-<uuid>-" prefix if present for cleaner display name
        const cleanName = obj.name.replace(/^\d+-[a-zA-Z0-9]{8}-/, '').replace(/^\d+-/, '');
        const meta = obj.metadata as { mimetype?: string; size?: number } | null;
        addFile(qId, {
          path: fullPath,
          name: cleanName || obj.name,
          mime: String(meta?.mimetype ?? ''),
          size: Number(meta?.size ?? 0),
        });
      }
    }

    const signedUrls: Record<string, string> = {};
    const downloadUrls: Record<string, string> = {};
    const signErrors: Record<string, string> = {};

    const allFiles = Object.values(filesByQuestion).flat();
    await Promise.allSettled(
      allFiles.map(async (f) => {
        const [{ data: viewData, error: viewErr }, { data: dlData }] = await Promise.all([
          serviceClient.storage.from('theory-scripts').createSignedUrl(f.path, 3600),
          serviceClient.storage
            .from('theory-scripts')
            .createSignedUrl(f.path, 3600, { download: f.name }),
        ]);

        if (viewErr || !viewData?.signedUrl) {
          signErrors[f.path] = viewErr?.message ?? 'Could not generate signed URL';
        } else {
          signedUrls[f.path] = viewData.signedUrl;
          downloadUrls[f.path] = dlData?.signedUrl ?? viewData.signedUrl;
        }
      }),
    );

    return jsonResponse({
      filesByQuestion,
      signedUrls,
      downloadUrls,
      signErrors,
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, err.extra);
    }
    console.error('admin-get-scripts error:', err);
    return errorResponse(err instanceof Error ? err.message : 'Internal server error', 500);
  }
});
