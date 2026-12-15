import { get, put } from '@vercel/blob';
import { metric } from '@vercel/functions';
import {
  isValidDocPath,
  isValidField,
  updateAthletes,
  deleteDocIfBlob,
} from './_lib/storage.js';

const ALLOWED_TYPES = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);

const MAX_BYTES = 4 * 1024 * 1024; // 4 MB (under 4.5 MB Vercel Function limit)

function jsonResponse(body, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function GET(request) {
  const startedAt = performance.now();
  try {
    const url = new URL(request.url);
    const pathname = url.searchParams.get('path') || '';

    if (!isValidDocPath(pathname)) {
      return new Response('Invalid document path', { status: 400 });
    }

    const result = await get(pathname, { access: 'private' });
    if (!result || result.statusCode !== 200 || !result.stream) {
      metric('documents.fetched', 1, { outcome: 'not_found' });
      return new Response('Not found', { status: 404 });
    }

    metric('documents.fetched', 1, { outcome: 'success' });
    return new Response(result.stream, {
      status: 200,
      headers: {
        'Content-Type': result.blob.contentType || 'image/jpeg',
        'Cache-Control': 'private, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    console.error('GET /api/doc failed:', err);
    metric('documents.fetched', 1, { outcome: 'error' });
    return new Response('Failed to load document', { status: 500 });
  } finally {
    metric('documents.fetch_duration_ms', performance.now() - startedAt);
  }
}

export async function POST(request) {
  const startedAt = performance.now();
  let field = 'unknown';
  let uploadedPath = null;

  try {
    const form = await request.formData();
    const catIdx = Number(form.get('catIdx'));
    const playerIdx = Number(form.get('playerIdx'));
    field = String(form.get('field') || '');
    const file = form.get('file');

    if (
      !Number.isInteger(catIdx) ||
      catIdx < 0 ||
      !Number.isInteger(playerIdx) ||
      playerIdx < 0 ||
      !isValidField(field)
    ) {
      metric('documents.uploaded', 1, { field, outcome: 'invalid' });
      return jsonResponse({ error: 'Paramètres invalides.' }, 400);
    }

    if (!file || typeof file.arrayBuffer !== 'function') {
      metric('documents.uploaded', 1, { field, outcome: 'invalid' });
      return jsonResponse({ error: 'Fichier image manquant.' }, 400);
    }

    const ext = ALLOWED_TYPES.get(file.type);
    if (!ext) {
      metric('documents.uploaded', 1, { field, outcome: 'invalid' });
      return jsonResponse(
        { error: 'Format non supporté. Utilisez une image JPG, PNG ou WebP.' },
        400
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_BYTES) {
      metric('documents.uploaded', 1, { field, outcome: 'invalid' });
      return jsonResponse({ error: 'Image trop volumineuse (max 4 Mo).' }, 400);
    }

    const pathname = `docs/c${catIdx}-p${playerIdx}-${field}-${Date.now()}.${ext}`;
    await put(pathname, buffer, {
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: file.type,
    });
    uploadedPath = pathname;

    const { data, meta } = await updateAthletes((draft) => {
      const player = draft[catIdx]?.players?.[playerIdx];
      if (!player) {
        throw new Error('PLAYER_NOT_FOUND');
      }
      const previousPath = player[field];
      player[field] = pathname;
      return { previousPath };
    });

    uploadedPath = null; // Successfully committed to athletes.json

    if (meta?.previousPath && meta.previousPath !== pathname) {
      await deleteDocIfBlob(meta.previousPath);
    }

    metric('documents.uploaded', 1, { field, outcome: 'success' });
    return jsonResponse({ data, path: pathname });
  } catch (err) {
    if (uploadedPath) {
      await deleteDocIfBlob(uploadedPath);
    }
    if (err?.message === 'PLAYER_NOT_FOUND') {
      metric('documents.uploaded', 1, { field, outcome: 'not_found' });
      return jsonResponse({ error: 'Athlète introuvable.' }, 404);
    }
    console.error('POST /api/doc failed:', err);
    metric('documents.uploaded', 1, { field, outcome: 'error' });
    return jsonResponse({ error: "Impossible d'enregistrer l'image en ligne." }, 500);
  } finally {
    metric('documents.upload_duration_ms', performance.now() - startedAt, { field });
  }
}

export async function DELETE(request) {
  const startedAt = performance.now();
  let field = 'unknown';

  try {
    const body = await request.json();
    const catIdx = Number(body?.catIdx);
    const playerIdx = Number(body?.playerIdx);
    field = String(body?.field || '');

    if (
      !Number.isInteger(catIdx) ||
      catIdx < 0 ||
      !Number.isInteger(playerIdx) ||
      playerIdx < 0 ||
      !isValidField(field)
    ) {
      metric('documents.deleted', 1, { field, outcome: 'invalid' });
      return jsonResponse({ error: 'Paramètres invalides.' }, 400);
    }

    const { data, meta } = await updateAthletes((draft) => {
      const player = draft[catIdx]?.players?.[playerIdx];
      if (!player) {
        throw new Error('PLAYER_NOT_FOUND');
      }
      const previousPath = player[field];
      player[field] = null;
      return { previousPath };
    });

    if (meta?.previousPath) {
      await deleteDocIfBlob(meta.previousPath);
    }

    metric('documents.deleted', 1, { field, outcome: 'success' });
    return jsonResponse({ data });
  } catch (err) {
    if (err?.message === 'PLAYER_NOT_FOUND') {
      metric('documents.deleted', 1, { field, outcome: 'not_found' });
      return jsonResponse({ error: 'Athlète introuvable.' }, 404);
    }
    console.error('DELETE /api/doc failed:', err);
    metric('documents.deleted', 1, { field, outcome: 'error' });
    return jsonResponse({ error: "Impossible de supprimer l'image." }, 500);
  } finally {
    metric('documents.delete_duration_ms', performance.now() - startedAt, { field });
  }
}
