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

export async function saveAthletes(data) {
  return put(DATA_PATH, JSON.stringify(data), {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json',
  });
}

export async function updateAthletes(mutator) {
  const { data } = await loadAthletes();
  const meta = await mutator(data);
  await saveAthletes(data);
  return { data, meta };
}

export async function deleteDocIfBlob(pathname) {
  if (!isValidDocPath(pathname)) return;
  try {
    await del(pathname);
  } catch (err) {
    console.error('Failed to delete previous blob:', pathname, err);
  }
}
