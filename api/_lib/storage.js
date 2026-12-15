import { get, put, del } from '@vercel/blob';
import { createDefaultData } from './default-data.js';

export const DATA_PATH = 'data/athletes.json';

export function isValidDocPath(pathname) {
  return (
    typeof pathname === 'string' &&
    pathname.startsWith('docs/') &&
    !pathname.includes('..') &&
    /^docs\/[a-zA-Z0-9._/-]+$/.test(pathname)
  );
}

export function isValidField(field) {
  return field === 'photoImg' || field === 'acteImg';
}

export async function loadAthletes() {
  const result = await get(DATA_PATH, {
    access: 'private',
    useCache: false,
  });

  if (!result || result.statusCode !== 200 || !result.stream) {
    const initial = createDefaultData();
    const saved = await put(DATA_PATH, JSON.stringify(initial), {
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json',
    });
    return { data: initial, etag: saved.etag };
  }

  const data = await new Response(result.stream).json();
  return { data, etag: result.blob.etag };
}

export async function saveAthletes(data, etag) {
  const options = {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json',
  };
  if (etag) {
    options.ifMatch = etag;
  }
  return put(DATA_PATH, JSON.stringify(data), options);
}

export async function updateAthletes(mutator) {
  const first = await loadAthletes();
  const meta = await mutator(first.data);
  try {
    await saveAthletes(first.data, first.etag);
    return { data: first.data, meta };
  } catch (err) {
    // Handle concurrent write conflict (ETag mismatch) by reloading latest state once
    if (err?.name === 'BlobPreconditionFailedError') {
      const latest = await loadAthletes();
      const latestMeta = await mutator(latest.data);
      await saveAthletes(latest.data, latest.etag);
      return { data: latest.data, meta: latestMeta };
    }
    throw err;
  }
}

export async function deleteDocIfBlob(pathname) {
  if (!isValidDocPath(pathname)) return;
  try {
    await del(pathname);
  } catch (err) {
    console.error('Failed to delete previous blob:', pathname, err);
  }
}
