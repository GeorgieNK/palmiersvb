let appData = [];
let currentTarget = null;
let currentProfile = null; // { catIdx, playerIdx, mode: 'view' | 'edit' }
let selectedCategory = "all";
let selectedStatus = "all"; // 'all' | 'ok' | 'incomplet' | 'en_attente'
let isBusy = false;

function getDossierInfo(player) {
  const hasPhoto = Boolean(player?.photoImg);
  const hasActe = Boolean(player?.acteImg);
  if (hasPhoto && hasActe) {
    return { key: "ok", label: "✅ OK", detail: "Complet (Photo + Acte)" };
  }
  if (hasPhoto || hasActe) {
    const missing = hasPhoto ? "Acte de naissance" : "Photo";
    return { key: "incomplet", label: "⚠️ Incomplet", detail: `Manque : ${missing}` };
  }
  return { key: "en_attente", label: "⏳ En attente", detail: "Aucun document fourni" };
}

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
      <p style="color:#092344; font-weight:600; margin:0;">${escapeHtml(message)}</p>
    `;
  }
}

function getDocUrl(value) {
  if (!value) return null;
  if (value.startsWith("data:image/")) return value;
  return `/api/doc?path=${encodeURIComponent(value)}`;
}

function getInitials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function estimateAge(dobStr) {
  if (!dobStr) return null;
  const yearMatch = String(dobStr).match(/\b(19|20)\d{2}\b/);
  if (!yearMatch) return null;
  const birthYear = parseInt(yearMatch[0], 10);
  const currentYear = new Date().getFullYear();
  const age = currentYear - birthYear;
  return age >= 2 && age <= 45 ? age : null;
}

function handleBackdropClick(event, modalId) {
  if (event.target.id !== modalId) return;
  if (modalId === "docModal") closeModal();
  else if (modalId === "playerModal") closePlayerModal();
  else if (modalId === "addPlayerModal") closeAddPlayerModal();
}

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || isBusy) return;
  if (document.getElementById("docModal").classList.contains("open")) {
    closeModal();
  } else if (document.getElementById("playerModal").classList.contains("open")) {
    closePlayerModal();
  } else if (document.getElementById("addPlayerModal").classList.contains("open")) {
    closeAddPlayerModal();
  }
});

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
      <div class="cat-section" style="padding:24px; text-align:center;">
        <p style="color:#c0392b; font-weight:600; margin:0 0 12px;">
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

function selectCategory(catId) {
  selectedCategory = catId;
  renderAll();
}

function selectStatus(status, allowToggle = false) {
  if (allowToggle && selectedStatus === status && status !== "all") {
    selectedStatus = "all";
  } else {
    selectedStatus = status;
  }
  renderAll();
}

function renderStatusTabs(counts) {
  const el = document.getElementById("statusTabs");
  if (!el) return;
  el.innerHTML = `
    <button class="status-tab ${selectedStatus === "all" ? "active" : ""}" onclick="selectStatus('all')">
      Tous (${counts.total})
    </button>
    <button class="status-tab tab-ok ${selectedStatus === "ok" ? "active" : ""}" onclick="selectStatus('ok')">
      ✅ OK (${counts.ok})
    </button>
    <button class="status-tab tab-incomplet ${selectedStatus === "incomplet" ? "active" : ""}" onclick="selectStatus('incomplet')">
      ⚠️ Incomplets (${counts.incomplet})
    </button>
    <button class="status-tab tab-attente ${selectedStatus === "en_attente" ? "active" : ""}" onclick="selectStatus('en_attente')">
      ⏳ En attente (${counts.enAttente})
    </button>
  `;
}

function renderCategoryTabs() {
  const tabsEl = document.getElementById("catTabs");
  if (!tabsEl) return;

  const totalCount = appData.reduce((sum, c) => sum + c.players.length, 0);
  let html = `
    <button class="cat-tab ${selectedCategory === "all" ? "active" : ""}" onclick="selectCategory('all')">
      Toutes (${totalCount})
    </button>
  `;
  appData.forEach((cat) => {
    html += `
      <button class="cat-tab ${selectedCategory === cat.id ? "active" : ""}" onclick="selectCategory('${escapeHtml(cat.id)}')">
        ${escapeHtml(cat.title.replace(/^Catégories?\s+/i, ""))} (${cat.players.length})
      </button>
    `;
  });
  tabsEl.innerHTML = html;
}

function renderAll() {
  renderCategoryTabs();

  const query = document.getElementById("searchInput").value.trim().toLowerCase();
  const container = document.getElementById("tablesContainer");
  container.innerHTML = "";

  let totalPlayers = 0, totalPhotos = 0, totalActes = 0;
  let totalOk = 0, totalIncomplet = 0, totalEnAttente = 0;
  const scopedCounts = { total: 0, ok: 0, incomplet: 0, enAttente: 0 };

  appData.forEach((cat) => {
    const inSelectedCat = selectedCategory === "all" || cat.id === selectedCategory;
    cat.players.forEach((p) => {
      totalPlayers++;
      if (p.photoImg) totalPhotos++;
      if (p.acteImg) totalActes++;
      const status = getDossierInfo(p).key;
      if (status === "ok") totalOk++;
      else if (status === "incomplet") totalIncomplet++;
      else totalEnAttente++;

      if (inSelectedCat) {
        scopedCounts.total++;
        if (status === "ok") scopedCounts.ok++;
        else if (status === "incomplet") scopedCounts.incomplet++;
        else scopedCounts.enAttente++;
      }
    });
  });

  renderStatusTabs(scopedCounts);

  let visibleSections = 0;
  const hasFilter = Boolean(query) || selectedStatus !== "all";

  appData.forEach((cat, catIdx) => {
    if (selectedCategory !== "all" && cat.id !== selectedCategory) return;

    const filtered = cat.players
      .map((p, idx) => ({ ...p, origIdx: idx }))
      .filter((p) => {
        if (selectedStatus !== "all" && getDossierInfo(p).key !== selectedStatus) {
          return false;
        }
        return (
          !query ||
          p.nom.toLowerCase().includes(query) ||
          cat.title.toLowerCase().includes(query) ||
          (p.dob && p.dob.toLowerCase().includes(query)) ||
          (p.telP && p.telP.includes(query)) ||
          (p.telE && p.telE.includes(query))
        );
      });

    if (filtered.length === 0 && hasFilter) return;
    visibleSections++;

    const section = document.createElement("div");
    section.className = "cat-section";

    let rowsHtml = filtered.map((p) => {
      const hasPhoto = Boolean(p.photoImg);
      const hasActe = Boolean(p.acteImg);
      const dossier = getDossierInfo(p);
      const photoUrl = getDocUrl(p.photoImg);
      const avatarContent = photoUrl
        ? `<img src="${photoUrl}" alt="" loading="lazy">`
        : escapeHtml(getInitials(p.nom));

      return `
        <tr>
          <td class="center"><span class="num-badge">${escapeHtml(p.num)}</span></td>
          <td>
            <button type="button" class="player-name-btn"
                    onclick="openPlayerModal(${catIdx}, ${p.origIdx}, 'view')"
                    title="Cliquer pour afficher la fiche de ${escapeHtml(p.nom)}">
              <span class="mini-avatar">${avatarContent}</span>
              <span class="player-name-text">${escapeHtml(p.nom)}</span>
            </button>
          </td>
          <td>${p.dob ? escapeHtml(p.dob) : '<span class="muted-cell">—</span>'}</td>
          <td>${p.telP ? escapeHtml(p.telP) : '<span class="muted-cell">—</span>'}</td>
          <td>${p.telE ? escapeHtml(p.telE) : '<span class="muted-cell">—</span>'}</td>
          <td class="center">
            <span class="status-pill ${hasPhoto ? "status-oui" : "status-non"}"
                  onclick="openDocModal(${catIdx}, ${p.origIdx}, 'photoImg')"
                  title="Cliquer pour voir ou ajouter la photo">
              ${hasPhoto ? "✓ Oui" : "Non"}
            </span>
          </td>
          <td class="center">
            <span class="status-pill ${hasActe ? "status-oui" : "status-non"}"
                  onclick="openDocModal(${catIdx}, ${p.origIdx}, 'acteImg')"
                  title="Cliquer pour voir ou ajouter l'acte de naissance">
              ${hasActe ? "✓ Oui" : "Non"}
            </span>
          </td>
          <td class="center">
            <span class="dossier-pill dossier-${dossier.key}"
                  onclick="openPlayerModal(${catIdx}, ${p.origIdx}, 'view')"
                  title="${escapeHtml(dossier.detail)}">
              ${dossier.label}
            </span>
          </td>
          <td class="center actions-col">
            <div class="row-actions">
              <button type="button" class="icon-btn"
                      onclick="openPlayerModal(${catIdx}, ${p.origIdx}, 'edit')"
                      title="Modifier ${escapeHtml(p.nom)}" aria-label="Modifier">✏️</button>
              <button type="button" class="icon-btn icon-danger"
                      onclick="confirmDeletePlayer(${catIdx}, ${p.origIdx})"
                      title="Supprimer ${escapeHtml(p.nom)}" aria-label="Supprimer">🗑️</button>
            </div>
          </td>
        </tr>
      `;
    }).join("");

    if (!rowsHtml) {
      rowsHtml = `<tr><td colspan="9" class="center muted-cell" style="padding:20px;">Aucun athlète dans cette catégorie.</td></tr>`;
    }

    section.innerHTML = `
      <div class="cat-header">
        <h2>
          <span>🏐 ${escapeHtml(cat.title)}</span>
          <span class="cat-count">${filtered.length} athlète${filtered.length > 1 ? "s" : ""}</span>
        </h2>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th class="center" style="width:56px;">N°</th>
              <th>NOMS ET PRÉNOMS</th>
              <th>DATE DE NAISSANCE</th>
              <th>N° TÉL PARENT</th>
              <th>N° TÉL ENFANT</th>
              <th class="center">PHOTO</th>
              <th class="center">ACTE DE NAISSANCE</th>
              <th class="center">STATUT</th>
              <th class="center actions-col" style="width:94px;">ACTIONS</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
    container.appendChild(section);
  });

  if (visibleSections === 0 && hasFilter) {
    const statusLabels = {
      ok: "Complets (OK)",
      incomplet: "Incomplets",
      en_attente: "En attente",
    };
    const msg = query
      ? `Aucun athlète trouvé pour « ${escapeHtml(query)} »${selectedStatus !== "all" ? ` dans « ${statusLabels[selectedStatus]} »` : ""}.`
      : `Aucun athlète dans la catégorie « ${statusLabels[selectedStatus]} » pour le moment.`;

    container.innerHTML = `
      <div class="cat-section" style="padding:28px; text-align:center;">
        <p style="margin:0 0 12px; color:#4b5e77; font-weight:600;">${msg}</p>
        ${selectedStatus !== "all" ? `<button class="btn-outline" onclick="selectStatus('all')">Afficher tous les athlètes</button>` : ""}
      </div>
    `;
  }

  const okPct = totalPlayers ? Math.round((totalOk / totalPlayers) * 100) : 0;
  const incompletPct = totalPlayers ? Math.round((totalIncomplet / totalPlayers) * 100) : 0;
  const attentePct = totalPlayers ? Math.round((totalEnAttente / totalPlayers) * 100) : 0;

  document.getElementById("statsBar").innerHTML = `
    <button type="button" class="stat-card stat-blue ${selectedStatus === "all" ? "stat-active" : ""}" onclick="selectStatus('all')">
      <div class="stat-top">
        <span class="stat-label">Total inscrits</span>
        <span class="stat-icon">🏐</span>
      </div>
      <div class="stat-value">${totalPlayers}</div>
      <div class="stat-sub">📷 ${totalPhotos} photo${totalPhotos > 1 ? "s" : ""} • 📄 ${totalActes} acte${totalActes > 1 ? "s" : ""}</div>
      <div class="progress-track"><div class="progress-fill" style="width:100%;"></div></div>
    </button>
    <button type="button" class="stat-card stat-palm ${selectedStatus === "ok" ? "stat-active" : ""}" onclick="selectStatus('ok', true)">
      <div class="stat-top">
        <span class="stat-label">Complets (OK)</span>
        <span class="stat-icon">✅</span>
      </div>
      <div class="stat-value">${totalOk} <span class="stat-sub">/ ${totalPlayers} (${okPct}%)</span></div>
      <div class="stat-sub">Photo + Acte fournis</div>
      <div class="progress-track"><div class="progress-fill" style="width:${okPct}%;"></div></div>
    </button>
    <button type="button" class="stat-card stat-gold ${selectedStatus === "incomplet" ? "stat-active" : ""}" onclick="selectStatus('incomplet', true)">
      <div class="stat-top">
        <span class="stat-label">Incomplets</span>
        <span class="stat-icon">⚠️</span>
      </div>
      <div class="stat-value">${totalIncomplet} <span class="stat-sub">/ ${totalPlayers} (${incompletPct}%)</span></div>
      <div class="stat-sub">Photo ou Acte manquant</div>
      <div class="progress-track"><div class="progress-fill" style="width:${incompletPct}%;"></div></div>
    </button>
    <button type="button" class="stat-card stat-red ${selectedStatus === "en_attente" ? "stat-active" : ""}" onclick="selectStatus('en_attente', true)">
      <div class="stat-top">
        <span class="stat-label">En attente</span>
        <span class="stat-icon">⏳</span>
      </div>
      <div class="stat-value">${totalEnAttente} <span class="stat-sub">/ ${totalPlayers} (${attentePct}%)</span></div>
      <div class="stat-sub">Aucun document fourni</div>
      <div class="progress-track"><div class="progress-fill" style="width:${attentePct}%;"></div></div>
    </button>
  `;
}

/* ==================== FICHE ATHLÈTE (VIEW / EDIT / DELETE) ==================== */
function openPlayerModal(catIdx, playerIdx, mode = "view") {
  const cat = appData[catIdx];
  const player = cat?.players?.[playerIdx];
  if (!player) return;

  currentProfile = { catIdx, playerIdx, mode };
  renderPlayerModal();
  document.getElementById("playerModal").classList.add("open");
}

function closePlayerModal() {
  if (isBusy) return;
  document.getElementById("playerModal").classList.remove("open");
  currentProfile = null;
}

function renderPlayerModal() {
  if (!currentProfile) return;
  const { catIdx, playerIdx, mode } = currentProfile;
  const cat = appData[catIdx];
  const player = cat?.players?.[playerIdx];
  if (!player) {
    closePlayerModal();
    return;
  }

  const titleEl = document.getElementById("playerModalTitle");
  const bodyEl = document.getElementById("playerModalBody");
  const photoUrl = getDocUrl(player.photoImg);
  const acteUrl = getDocUrl(player.acteImg);

  if (mode === "edit") {
    titleEl.textContent = `✏️ Modifier — ${player.nom}`;
    const catOptions = appData.map((c, idx) =>
      `<option value="${idx}" ${idx === catIdx ? "selected" : ""}>${escapeHtml(c.title)}</option>`
    ).join("");

    bodyEl.innerHTML = `
      <form id="editPlayerForm" onsubmit="submitEditPlayer(event)">
        <div class="form-grid">
          <div class="form-group full">
            <label for="editNom">Nom et Prénoms *</label>
            <input type="text" id="editNom" value="${escapeHtml(player.nom)}" required>
          </div>
          <div class="form-group full">
            <label for="editCatIdx">Catégorie *</label>
            <select id="editCatIdx" required>${catOptions}</select>
          </div>
          <div class="form-group full">
            <label for="editDob">Date de naissance</label>
            <input type="text" id="editDob" value="${escapeHtml(player.dob || "")}" placeholder="Ex: 12 Mai 2014">
          </div>
          <div class="form-group">
            <label for="editTelP">N° Téléphone Parent</label>
            <input type="tel" id="editTelP" value="${escapeHtml(player.telP || "")}" placeholder="Ex: 699000000">
          </div>
          <div class="form-group">
            <label for="editTelE">N° Téléphone Enfant</label>
            <input type="tel" id="editTelE" value="${escapeHtml(player.telE || "")}" placeholder="Ex: 677000000">
          </div>
        </div>
        <div class="modal-actions form-actions">
          <button type="submit" class="btn-gold" id="editPlayerSubmitBtn">💾 Enregistrer les modifications</button>
          <button type="button" class="btn-outline" onclick="openPlayerModal(${catIdx}, ${playerIdx}, 'view')">Annuler</button>
        </div>
      </form>
    `;
    setTimeout(() => {
      const input = document.getElementById("editNom");
      if (input) input.focus();
    }, 30);
    return;
  }

  // Mode affichage (Fiche complète)
  titleEl.textContent = `Fiche Athlète`;
  const age = estimateAge(player.dob);
  const dossier = getDossierInfo(player);
  const avatarHtml = photoUrl
    ? `<img src="${photoUrl}" alt="Photo de ${escapeHtml(player.nom)}">`
    : escapeHtml(getInitials(player.nom));

  const formatPhone = (tel) =>
    tel
      ? `<a href="tel:${escapeHtml(tel.replace(/\s+/g, ""))}">📞 ${escapeHtml(tel)}</a>`
      : '<span class="muted-cell">Non renseigné</span>';

  bodyEl.innerHTML = `
    <div class="profile-hero">
      <div class="profile-avatar" onclick="openDocFromProfile(${catIdx}, ${playerIdx}, 'photoImg')" title="Cliquer pour voir ou modifier la photo">
        ${avatarHtml}
      </div>
      <div class="profile-identity">
        <h4>${escapeHtml(player.nom)}</h4>
        <div class="profile-badges">
          <span class="profile-tag tag-cat">${escapeHtml(cat.title)}</span>
          <span class="profile-tag tag-num">N° ${escapeHtml(player.num)}</span>
          ${age ? `<span class="profile-tag tag-age">~${age} ans</span>` : ""}
        </div>
      </div>
    </div>

    <div class="info-grid">
      <div class="info-box">
        <div class="info-box-label">Date de naissance</div>
        <div class="info-box-value">${player.dob ? escapeHtml(player.dob) : '<span class="muted-cell">Non renseignée</span>'}</div>
      </div>
      <div class="info-box">
        <div class="info-box-label">Statut du dossier</div>
        <div class="info-box-value">${dossier.label} — <span style="font-weight:500; color:#4b5e77;">${escapeHtml(dossier.detail)}</span></div>
      </div>
      <div class="info-box">
        <div class="info-box-label">Téléphone Parent</div>
        <div class="info-box-value">${formatPhone(player.telP)}</div>
      </div>
      <div class="info-box">
        <div class="info-box-label">Téléphone Enfant</div>
        <div class="info-box-value">${formatPhone(player.telE)}</div>
      </div>
    </div>

    <div class="docs-grid">
      <div class="doc-card">
        <div class="doc-card-title">📷 Photo de l'athlète</div>
        <div class="doc-thumb" onclick="openDocFromProfile(${catIdx}, ${playerIdx}, 'photoImg')">
          ${photoUrl ? `<img src="${photoUrl}" alt="Photo">` : "Aucune photo — Cliquer pour ajouter"}
        </div>
        <button type="button" class="btn-outline" style="width:100%;" onclick="openDocFromProfile(${catIdx}, ${playerIdx}, 'photoImg')">
          ${photoUrl ? "Voir / Remplacer" : "+ Ajouter la photo"}
        </button>
      </div>
      <div class="doc-card">
        <div class="doc-card-title">📄 Acte de naissance</div>
        <div class="doc-thumb" onclick="openDocFromProfile(${catIdx}, ${playerIdx}, 'acteImg')">
          ${acteUrl ? `<img src="${acteUrl}" alt="Acte de naissance">` : "Aucun acte — Cliquer pour ajouter"}
        </div>
        <button type="button" class="btn-outline" style="width:100%;" onclick="openDocFromProfile(${catIdx}, ${playerIdx}, 'acteImg')">
          ${acteUrl ? "Voir / Remplacer" : "+ Ajouter l'acte"}
        </button>
      </div>
    </div>

    <div class="modal-actions profile-actions">
      <div class="profile-actions-left">
        <button type="button" class="btn-gold" onclick="openPlayerModal(${catIdx}, ${playerIdx}, 'edit')">✏️ Modifier</button>
        <button type="button" class="btn-soft-danger" onclick="confirmDeletePlayer(${catIdx}, ${playerIdx})">🗑️ Supprimer</button>
      </div>
      <button type="button" class="btn-outline" onclick="closePlayerModal()">Fermer</button>
    </div>
  `;
}

function openDocFromProfile(catIdx, playerIdx, field) {
  openDocModal(catIdx, playerIdx, field);
}

async function submitEditPlayer(event) {
  event.preventDefault();
  if (!currentProfile || isBusy) return;

  const { catIdx, playerIdx } = currentProfile;
  const nom = document.getElementById("editNom").value.trim();
  const newCatIdx = parseInt(document.getElementById("editCatIdx").value, 10);
  const dob = document.getElementById("editDob").value.trim();
  const telP = document.getElementById("editTelP").value.trim();
  const telE = document.getElementById("editTelE").value.trim();

  if (!nom) {
    alert("Le nom de l'athlète est obligatoire.");
    return;
  }

  const submitBtn = document.getElementById("editPlayerSubmitBtn");
  isBusy = true;
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "⏳ Enregistrement...";
  }
  setSyncStatus("loading", "⏳ Modification en ligne...");

  try {
    const res = await fetch("/api/athletes", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ catIdx, playerIdx, newCatIdx, nom, dob, telP, telE }),
    });
    const json = await res.json();
    if (!res.ok || !Array.isArray(json.data)) {
      throw new Error(json.error || "Erreur lors de la modification.");
    }

    appData = json.data;
    setSyncStatus("ok", "☁️ Synchronisé en ligne");
    isBusy = false;
    renderAll();
    openPlayerModal(json.catIdx ?? catIdx, json.playerIdx ?? playerIdx, "view");
  } catch (err) {
    console.error("Erreur modification:", err);
    isBusy = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "💾 Enregistrer les modifications";
    }
    setSyncStatus("error", "⚠️ Échec modification");
    alert(err.message || "Impossible de modifier l'athlète en ligne.");
  }
}

async function confirmDeletePlayer(catIdx, playerIdx) {
  if (isBusy) return;
  const player = appData[catIdx]?.players?.[playerIdx];
  if (!player) return;

  const ok = confirm(
    `Supprimer définitivement « ${player.nom} » ainsi que sa photo et son acte de naissance ?\n\nCette action est irréversible.`
  );
  if (!ok) return;

  isBusy = true;
  setSyncStatus("loading", "⏳ Suppression en ligne...");

  try {
    const res = await fetch("/api/athletes", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ catIdx, playerIdx }),
    });
    const json = await res.json();
    if (!res.ok || !Array.isArray(json.data)) {
      throw new Error(json.error || "Erreur lors de la suppression.");
    }

    appData = json.data;
    isBusy = false;
    setSyncStatus("ok", "☁️ Synchronisé en ligne");
    closePlayerModal();
    renderAll();
  } catch (err) {
    console.error("Erreur suppression joueur:", err);
    isBusy = false;
    setSyncStatus("error", "⚠️ Échec suppression");
    alert(err.message || "Impossible de supprimer l'athlète.");
  }
}

/* ==================== AJOUTER UN JOUEUR (MODAL) ==================== */
function openAddPlayerModal() {
  const select = document.getElementById("addCatIdx");
  select.innerHTML = appData.map((cat, idx) =>
    `<option value="${idx}" ${selectedCategory === cat.id ? "selected" : ""}>${escapeHtml(cat.title)}</option>`
  ).join("");
  document.getElementById("addPlayerForm").reset();
  if (selectedCategory !== "all") {
    const idx = appData.findIndex((c) => c.id === selectedCategory);
    if (idx >= 0) select.value = String(idx);
  }
  document.getElementById("addPlayerModal").classList.add("open");
  setTimeout(() => document.getElementById("addNom").focus(), 30);
}

function closeAddPlayerModal() {
  if (isBusy) return;
  document.getElementById("addPlayerModal").classList.remove("open");
}

async function submitAddPlayer(event) {
  event.preventDefault();
  if (isBusy) return;

  const catIdx = parseInt(document.getElementById("addCatIdx").value, 10);
  const nom = document.getElementById("addNom").value.trim();
  const dob = document.getElementById("addDob").value.trim();
  const telP = document.getElementById("addTelP").value.trim();
  const telE = document.getElementById("addTelE").value.trim();

  if (isNaN(catIdx) || !nom) return;

  const submitBtn = document.getElementById("addPlayerSubmitBtn");
  isBusy = true;
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "⏳ Enregistrement...";
  }
  setSyncStatus("loading", "⏳ Enregistrement du joueur...");

  try {
    const res = await fetch("/api/athletes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "addPlayer", catIdx, nom, dob, telP, telE }),
    });
    const json = await res.json();
    if (!res.ok || !Array.isArray(json.data)) {
      throw new Error(json.error || "Erreur lors de l'ajout.");
    }
    appData = json.data;
    isBusy = false;
    setSyncStatus("ok", "☁️ Synchronisé en ligne");
    closeAddPlayerModal();
    renderAll();
  } catch (err) {
    console.error("Erreur ajout joueur:", err);
    isBusy = false;
    setSyncStatus("error", "⚠️ Échec enregistrement");
    alert(err.message || "Impossible d'ajouter le joueur en ligne.");
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Enregistrer l'athlète";
    }
  }
}

/* ==================== MODAL DOCUMENT (PHOTO / ACTE) ==================== */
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
    deleteBtn.style.display = "inline-flex";
  } else {
    previewBox.innerHTML = `
      <p style="color:#4b5e77; margin:0 0 8px;">Aucune image enregistrée (Statut actuel : <strong>Non</strong>).</p>
      <p style="color:#7b8da6; font-size:0.86rem; margin:0;">Cliquez sur le bouton ci-dessous pour sélectionner l'image depuis votre appareil.</p>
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
    if (currentProfile && document.getElementById("playerModal").classList.contains("open")) {
      renderPlayerModal();
    }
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
    if (currentProfile && document.getElementById("playerModal").classList.contains("open")) {
      renderPlayerModal();
    }
    openDocModal(catIdx, playerIdx, field);
  } catch (err) {
    console.error("Erreur suppression:", err);
    setSyncStatus("error", "⚠️ Échec suppression");
    alert(err.message || "Impossible de supprimer l'image.");
    openDocModal(catIdx, playerIdx, field);
  }
}

/* ==================== BACKUP / IMPORT ==================== */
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
