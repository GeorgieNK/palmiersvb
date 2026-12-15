import { put } from '@vercel/blob';
import { metric } from '@vercel/functions';
import {
  loadAthletes,
  saveAthletes,
  updateAthletes,
  isValidDocPath,
  deleteDocIfBlob,
} from './_lib/storage.js';

function renumberCategory(cat) {
  cat.players.forEach((p, i) => {
    p.num = String(i + 1);
  });
}

function jsonResponse(body, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

async function migrateDataUrlToBlob(value, catId, playerIdx, field) {
  if (typeof value !== 'string') return null;
  if (isValidDocPath(value)) return value;

  const match = value.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;

  const contentType = match[1];
  const ext = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
  const buffer = Buffer.from(match[2], 'base64');
  const safeCat = String(catId || 'cat').replace(/[^a-zA-Z0-9_-]/g, '');
  const pathname = `docs/${safeCat}-${playerIdx}-${field}-${Date.now()}.${ext}`;

  await put(pathname, buffer, {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType,
  });

  return pathname;
}

export async function GET() {
  const startedAt = performance.now();
  try {
    const { data } = await loadAthletes();
    metric('athletes.loaded', 1, { outcome: 'success' });
    return jsonResponse({ data });
  } catch (err) {
    console.error('GET /api/athletes failed:', err);
    metric('athletes.loaded', 1, { outcome: 'error' });
    return jsonResponse({ error: 'Impossible de charger les données en ligne.' }, 500);
  } finally {
    metric('athletes.load_duration_ms', performance.now() - startedAt);
  }
}

export async function POST(request) {
  const startedAt = performance.now();
  let action = 'unknown';

  try {
    const body = await request.json();
    action = typeof body?.action === 'string' ? body.action : 'unknown';

    if (action === 'addPlayer') {
      const catIdx = Number(body.catIdx);
      const nom = typeof body.nom === 'string' ? body.nom.trim() : '';
      const dob = typeof body.dob === 'string' ? body.dob.trim() : '';
      const telP = typeof body.telP === 'string' ? body.telP.trim() : '';
      const telE = typeof body.telE === 'string' ? body.telE.trim() : '';

      if (!Number.isInteger(catIdx) || catIdx < 0 || !nom) {
        metric('athletes.mutated', 1, { action, outcome: 'invalid' });
        return jsonResponse({ error: 'Catégorie ou nom invalide.' }, 400);
      }

      const { data } = await updateAthletes((draft) => {
        if (catIdx >= draft.length) {
          throw new Error('INVALID_CATEGORY');
        }
        const nextNum = String(draft[catIdx].players.length + 1);
        draft[catIdx].players.push({
          num: nextNum,
          nom,
          dob,
          telP,
          telE,
          photoImg: null,
          acteImg: null,
        });
      });

      metric('athletes.mutated', 1, { action, outcome: 'success' });
      return jsonResponse({ data });
    }

    if (action === 'importBackup') {
      const incoming = body?.data;
      if (!Array.isArray(incoming) || incoming.length === 0) {
        metric('athletes.mutated', 1, { action, outcome: 'invalid' });
        return jsonResponse({ error: 'Fichier de sauvegarde invalide.' }, 400);
      }

      const sanitized = [];
      for (const cat of incoming) {
        if (!cat || typeof cat.title !== 'string' || !Array.isArray(cat.players)) {
          metric('athletes.mutated', 1, { action, outcome: 'invalid' });
          return jsonResponse({ error: 'Structure de sauvegarde invalide.' }, 400);
        }
        const catId = typeof cat.id === 'string' ? cat.id : `cat-${sanitized.length + 1}`;
        const players = [];
        for (let idx = 0; idx < cat.players.length; idx++) {
          const p = cat.players[idx] || {};
          const photoImg = await migrateDataUrlToBlob(p.photoImg, catId, idx, 'photoImg');
          const acteImg = await migrateDataUrlToBlob(p.acteImg, catId, idx, 'acteImg');
          players.push({
            num: String(p.num ?? idx + 1),
            nom: String(p.nom ?? '').trim(),
            dob: String(p.dob ?? '').trim(),
            telP: String(p.telP ?? '').trim(),
            telE: String(p.telE ?? '').trim(),
            photoImg,
            acteImg,
          });
        }
        sanitized.push({ id: catId, title: cat.title, players });
      }

      await saveAthletes(sanitized);
      metric('athletes.mutated', 1, { action, outcome: 'success' });
      return jsonResponse({ data: sanitized });
    }

    metric('athletes.mutated', 1, { action, outcome: 'invalid' });
    return jsonResponse({ error: 'Action non reconnue.' }, 400);
  } catch (err) {
    if (err?.message === 'INVALID_CATEGORY') {
      metric('athletes.mutated', 1, { action, outcome: 'invalid' });
      return jsonResponse({ error: 'Catégorie introuvable.' }, 400);
    }
    console.error('POST /api/athletes failed:', err);
    metric('athletes.mutated', 1, { action, outcome: 'error' });
    return jsonResponse({ error: 'Erreur lors de la sauvegarde en ligne.' }, 500);
  } finally {
    metric('athletes.mutate_duration_ms', performance.now() - startedAt, { action });
  }
}

export async function PATCH(request) {
  const startedAt = performance.now();
  const action = 'updatePlayer';

  try {
    const body = await request.json();
    const catIdx = Number(body?.catIdx);
    const playerIdx = Number(body?.playerIdx);
    const newCatIdx = body?.newCatIdx !== undefined ? Number(body.newCatIdx) : catIdx;
    const nom = typeof body?.nom === 'string' ? body.nom.trim() : '';
    const dob = typeof body?.dob === 'string' ? body.dob.trim() : '';
    const telP = typeof body?.telP === 'string' ? body.telP.trim() : '';
    const telE = typeof body?.telE === 'string' ? body.telE.trim() : '';

    if (
      !Number.isInteger(catIdx) ||
      catIdx < 0 ||
      !Number.isInteger(playerIdx) ||
      playerIdx < 0 ||
      !Number.isInteger(newCatIdx) ||
      newCatIdx < 0 ||
      !nom
    ) {
      metric('athletes.mutated', 1, { action, outcome: 'invalid' });
      return jsonResponse({ error: 'Données invalides (le nom est requis).' }, 400);
    }

    const { data, meta } = await updateAthletes((draft) => {
      if (catIdx >= draft.length || newCatIdx >= draft.length) {
        throw new Error('INVALID_CATEGORY');
      }
      const player = draft[catIdx]?.players?.[playerIdx];
      if (!player) {
        throw new Error('PLAYER_NOT_FOUND');
      }

      player.nom = nom;
      player.dob = dob;
      player.telP = telP;
      player.telE = telE;

      if (newCatIdx !== catIdx) {
        const [moved] = draft[catIdx].players.splice(playerIdx, 1);
        draft[newCatIdx].players.push(moved);
        renumberCategory(draft[catIdx]);
        renumberCategory(draft[newCatIdx]);
        return {
          catIdx: newCatIdx,
          playerIdx: draft[newCatIdx].players.length - 1,
        };
      }

      return { catIdx, playerIdx };
    });

    metric('athletes.mutated', 1, { action, outcome: 'success' });
    return jsonResponse({ data, catIdx: meta.catIdx, playerIdx: meta.playerIdx });
  } catch (err) {
    if (err?.message === 'INVALID_CATEGORY') {
      metric('athletes.mutated', 1, { action, outcome: 'invalid' });
      return jsonResponse({ error: 'Catégorie introuvable.' }, 400);
    }
    if (err?.message === 'PLAYER_NOT_FOUND') {
      metric('athletes.mutated', 1, { action, outcome: 'not_found' });
      return jsonResponse({ error: 'Athlète introuvable.' }, 404);
    }
    console.error('PATCH /api/athletes failed:', err);
    metric('athletes.mutated', 1, { action, outcome: 'error' });
    return jsonResponse({ error: 'Erreur lors de la modification en ligne.' }, 500);
  } finally {
    metric('athletes.mutate_duration_ms', performance.now() - startedAt, { action });
  }
}

export async function DELETE(request) {
  const startedAt = performance.now();
  const action = 'deletePlayer';

  try {
    const body = await request.json();
    const catIdx = Number(body?.catIdx);
    const playerIdx = Number(body?.playerIdx);

    if (
      !Number.isInteger(catIdx) ||
      catIdx < 0 ||
      !Number.isInteger(playerIdx) ||
      playerIdx < 0
    ) {
      metric('athletes.mutated', 1, { action, outcome: 'invalid' });
      return jsonResponse({ error: 'Paramètres invalides.' }, 400);
    }

    const { data, meta } = await updateAthletes((draft) => {
      const cat = draft[catIdx];
      const player = cat?.players?.[playerIdx];
      if (!player) {
        throw new Error('PLAYER_NOT_FOUND');
      }
      const [removed] = cat.players.splice(playerIdx, 1);
      renumberCategory(cat);
      return { photoImg: removed.photoImg, acteImg: removed.acteImg };
    });

    if (meta?.photoImg) await deleteDocIfBlob(meta.photoImg);
    if (meta?.acteImg) await deleteDocIfBlob(meta.acteImg);

    metric('athletes.mutated', 1, { action, outcome: 'success' });
    return jsonResponse({ data });
  } catch (err) {
    if (err?.message === 'PLAYER_NOT_FOUND') {
      metric('athletes.mutated', 1, { action, outcome: 'not_found' });
      return jsonResponse({ error: 'Athlète introuvable.' }, 404);
    }
    console.error('DELETE /api/athletes failed:', err);
    metric('athletes.mutated', 1, { action, outcome: 'error' });
    return jsonResponse({ error: 'Erreur lors de la suppression en ligne.' }, 500);
  } finally {
    metric('athletes.mutate_duration_ms', performance.now() - startedAt, { action });
  }
}
