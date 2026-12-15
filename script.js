let appData = [];
let currentTarget = null;
let isBusy = false;

function setSyncStatus(state, text) {
  const badge = document.getElementById("syncStatus");
  if (!badge) return;
  badge.className = `sync-badge sync-${state}`;
  badge.textContent = text;
}

function setModalBusy(busy, message) {
  isBusy = busy;
  const uploadLabel = document.getElementById("uploadLabel");
  const deleteBtn = document.getElementById("deleteImgBtn");
  const closeBtn = document.getElementById("closeModalBtn");
  if (uploadLabel) uploadLabel.classList.toggle("disabled", busy);
  if (deleteBtn) deleteBtn.disabled = busy;
  if (closeBtn) closeBtn.disabled = busy;
  if (busy && message) {
    document.getElementById("previewBox").innerHTML = `
      <p style="color:#0b2239; font-weight:600; margin:0;">${escapeHtml(message)}</p>
    `;
  }
}

function getDocUrl(value) {
  if (!value) return null;
  if (value.startsWith("data:image/")) return value;
  return `/api/doc?path=${encodeURIComponent(value)}`;
}

async function loadData() {
  setSyncStatus("loading", "⏳ Chargement en ligne...");
  try {
    const res = await fetch("/api/athletes", { cache: "no-store" });
    const json = await res.json();
    if (!res.ok || !Array.isArray(json.data)) {
      throw new Error(json.error || "Erreur serveur");
    }
    appData = json.data;
    setSyncStatus("ok", "☁️ Synchronisé en ligne");
  } catch (err) {
    console.error("Erreur de chargement:", err);
    setSyncStatus("error", "⚠️ Erreur de connexion");
    document.getElementById("tablesContainer").innerHTML = `
      <div class="cat-section" style="padding:20px; text-align:center;">
        <p style="color:#9b1c1c; font-weight:600; margin:0 0 10px;">
          Impossible de charger les données en ligne.
        </p>
        <button class="btn-primary" onclick="refreshFromCloud()">Réessayer</button>
      </div>
    `;
  }
}

async function refreshFromCloud() {
  await loadData();
  if (appData.length > 0) {
    renderAll();
  }
}

function renderAll() {
  const query = document.getElementById("searchInput").value.trim().toLowerCase();
  const container = document.getElementById("tablesContainer");
  container.innerHTML = "";

  let totalPlayers = 0, totalPhotos = 0, totalActes = 0;

  appData.forEach((cat, catIdx) => {
    const filtered = cat.players
      .map((p, idx) => ({ ...p, origIdx: idx }))
      .filter(p =>
        !query ||
        p.nom.toLowerCase().includes(query) ||
        cat.title.toLowerCase().includes(query) ||
        (p.telP && p.telP.includes(query)) ||
        (p.telE && p.telE.includes(query))
      );

    cat.players.forEach(p => {
      totalPlayers++;
      if (p.photoImg) totalPhotos++;
      if (p.acteImg) totalActes++;
    });

    if (filtered.length === 0 && query) return;

    const section = document.createElement("div");
    section.className = "cat-section";

    let rowsHtml = filtered.map(p => {
      const hasPhoto = Boolean(p.photoImg);
      const hasActe = Boolean(p.acteImg);
      return `
        <tr>
          <td class="center"><strong>${escapeHtml(p.num)}</strong></td>
          <td><strong>${escapeHtml(p.nom)}</strong></td>
          <td>${escapeHtml(p.dob || "")}</td>
          <td>${escapeHtml(p.telP || "")}</td>
          <td>${escapeHtml(p.telE || "")}</td>
          <td class="center">
            <span class="status-pill ${hasPhoto ? 'status-oui' : 'status-non'}"
                  onclick="openDocModal(${catIdx}, ${p.origIdx}, 'photoImg')"
                  title="Cliquer pour voir ou ajouter la photo">
              ${hasPhoto ? 'Oui (Voir)' : 'Non'}
            </span>
          </td>
          <td class="center">
            <span class="status-pill ${hasActe ? 'status-oui' : 'status-non'}"
                  onclick="openDocModal(${catIdx}, ${p.origIdx}, 'acteImg')"
                  title="Cliquer pour voir ou ajouter l'acte de naissance">
              ${hasActe ? 'Oui (Voir)' : 'Non'}
            </span>
          </td>
        </tr>
      `;
    }).join("");

    section.innerHTML = `
      <div class="cat-header">
        <h2>${escapeHtml(cat.title)} (${filtered.length} athlète${filtered.length > 1 ? 's' : ''})</h2>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th class="center" style="width:55px;">N°</th>
              <th>NOMS ET PRÉNOMS</th>
              <th>DATE DE NAISSANCE</th>
              <th>N° TÉL PARENT</th>
              <th>N° TÉL ENFANT</th>
              <th class="center">PHOTO</th>
              <th class="center">ACTE DE NAISSANCE</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
    container.appendChild(section);
  });

  document.getElementById("statsBar").innerHTML = `
    <div class="stat-item">Total inscrits : <strong>${totalPlayers}</strong></div>
    <div class="stat-item">Photos reçues : <strong>${totalPhotos} / ${totalPlayers}</strong></div>
    <div class="stat-item">Actes de naissance reçus : <strong>${totalActes} / ${totalPlayers}</strong></div>
    <div style="margin-left:auto; color:#4b5563; font-size:0.84rem;">💡 Cliquez sur <strong>Non</strong> ou <strong>Oui (Voir)</strong> dans une case pour insérer ou afficher l'image (sauvegardé en ligne).</div>
  `;
}

function openDocModal(catIdx, playerIdx, field) {
  currentTarget = { catIdx, playerIdx, field };
  const player = appData[catIdx].players[playerIdx];
  const label = field === "photoImg" ? "Photo" : "Acte de naissance";
  document.getElementById("modalTitle").textContent = `${label} — ${player.nom}`;

  const docUrl = getDocUrl(player[field]);
  const previewBox = document.getElementById("previewBox");
  const deleteBtn = document.getElementById("deleteImgBtn");

  if (docUrl) {
    previewBox.innerHTML = `<img src="${docUrl}" alt="${escapeHtml(label)} de ${escapeHtml(player.nom)}">`;
    deleteBtn.style.display = "inline-block";
  } else {
    previewBox.innerHTML = `
      <p style="color:#6b7280; margin:0 0 8px;">Aucune image enregistrée (Statut actuel : <strong>Non</strong>).</p>
      <p style="color:#4b5563; font-size:0.88rem; margin:0;">Cliquez sur le bouton ci-dessous pour sélectionner l'image depuis votre appareil.</p>
    `;
    deleteBtn.style.display = "none";
  }

  setModalBusy(false);
  document.getElementById("imageInput").value = "";
  document.getElementById("docModal").classList.add("open");
}

function closeModal() {
  if (isBusy) return;
  document.getElementById("docModal").classList.remove("open");
  currentTarget = null;
}

function compressImageToBlob(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Impossible de lire le fichier image."));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error("Le fichier sélectionné n'est pas une image valide."));
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const maxDim = 1200;
        let w = img.width, h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w > h) { h = Math.round(h * maxDim / w); w = maxDim; }
          else { w = Math.round(w * maxDim / h); h = maxDim; }
        }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob(
          (blob) => {
            if (!blob) reject(new Error("Échec de la compression de l'image."));
            else resolve(blob);
          },
          "image/jpeg",
          0.82
        );
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

async function handleImageUpload(event) {
  const file = event.target.files[0];
  if (!file || !currentTarget || isBusy) return;

  const { catIdx, playerIdx, field } = currentTarget;
  setModalBusy(true, "⏳ Compression et envoi en ligne en cours...");
  setSyncStatus("loading", "⏳ Envoi de l'image...");

  try {
    const compressedBlob = await compressImageToBlob(file);
    const form = new FormData();
    form.append("catIdx", String(catIdx));
    form.append("playerIdx", String(playerIdx));
    form.append("field", field);
    form.append("file", compressedBlob, `${field}.jpg`);

    const res = await fetch("/api/doc", {
      method: "POST",
      body: form,
    });
    const json = await res.json();
    if (!res.ok || !Array.isArray(json.data)) {
      throw new Error(json.error || "Erreur lors de l'envoi.");
    }

    appData = json.data;
    setSyncStatus("ok", "☁️ Synchronisé en ligne");
    renderAll();
    openDocModal(catIdx, playerIdx, field);
  } catch (err) {
    console.error("Erreur upload:", err);
    setSyncStatus("error", "⚠️ Échec de l'envoi");
    alert(err.message || "Impossible d'enregistrer l'image en ligne.");
    openDocModal(catIdx, playerIdx, field);
  }
}

async function removeImage() {
  if (!currentTarget || isBusy) return;
  const { catIdx, playerIdx, field } = currentTarget;

  setModalBusy(true, "⏳ Suppression en ligne en cours...");
  setSyncStatus("loading", "⏳ Suppression...");

  try {
    const res = await fetch("/api/doc", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ catIdx, playerIdx, field }),
    });
    const json = await res.json();
    if (!res.ok || !Array.isArray(json.data)) {
      throw new Error(json.error || "Erreur lors de la suppression.");
    }

    appData = json.data;
    setSyncStatus("ok", "☁️ Synchronisé en ligne");
    renderAll();
    openDocModal(catIdx, playerIdx, field);
  } catch (err) {
    console.error("Erreur suppression:", err);
    setSyncStatus("error", "⚠️ Échec suppression");
    alert(err.message || "Impossible de supprimer l'image.");
    openDocModal(catIdx, playerIdx, field);
  }
}

async function addNewPlayer() {
  const catChoice = prompt("Dans quelle catégorie ajouter le joueur ?\n1 = M-09 & M-11\n2 = M-13 & M-15\n3 = M-18", "1");
  const catIdx = parseInt(catChoice, 10) - 1;
  if (isNaN(catIdx) || catIdx < 0 || catIdx >= appData.length) return;

  const nom = prompt("Nom et Prénoms de l'athlète :");
  if (!nom || !nom.trim()) return;
  const dob = prompt("Date de naissance (ex: 12 Mai 2014) :", "") || "";
  const telP = prompt("Numéro de téléphone du parent :", "") || "";
  const telE = prompt("Numéro de téléphone de l'enfant :", "") || "";

  setSyncStatus("loading", "⏳ Enregistrement du joueur...");
  try {
    const res = await fetch("/api/athletes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "addPlayer",
        catIdx,
        nom: nom.trim(),
        dob: dob.trim(),
        telP: telP.trim(),
        telE: telE.trim(),
      }),
    });
    const json = await res.json();
    if (!res.ok || !Array.isArray(json.data)) {
      throw new Error(json.error || "Erreur lors de l'ajout.");
    }
    appData = json.data;
    setSyncStatus("ok", "☁️ Synchronisé en ligne");
    renderAll();
  } catch (err) {
    console.error("Erreur ajout joueur:", err);
    setSyncStatus("error", "⚠️ Échec enregistrement");
    alert(err.message || "Impossible d'ajouter le joueur en ligne.");
  }
}

function exportBackup() {
  const blob = new Blob([JSON.stringify(appData, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "Sauvegarde_Palmiers_VolleyBall.json";
  a.click();
  URL.revokeObjectURL(url);
}

function importBackup(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async function(e) {
    try {
      const parsed = JSON.parse(e.target.result);
      if (!Array.isArray(parsed)) {
        alert("Fichier de sauvegarde invalide.");
        return;
      }
      setSyncStatus("loading", "⏳ Restauration en ligne...");
      const res = await fetch("/api/athletes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "importBackup", data: parsed }),
      });
      const json = await res.json();
      if (!res.ok || !Array.isArray(json.data)) {
        throw new Error(json.error || "Erreur serveur");
      }
      appData = json.data;
      setSyncStatus("ok", "☁️ Synchronisé en ligne");
      renderAll();
      alert("Sauvegarde restaurée en ligne avec succès !");
    } catch (err) {
      console.error("Erreur import:", err);
      setSyncStatus("error", "⚠️ Échec restauration");
      alert(err.message || "Fichier de sauvegarde invalide.");
    } finally {
      event.target.value = "";
    }
  };
  reader.readAsText(file);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

loadData().then(() => {
  if (appData.length > 0) renderAll();
});
