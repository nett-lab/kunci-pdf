let state = {
  licenses: [],
  logs: [],
  release: null,
};

const alertEl = document.getElementById("global-alert");
const loginView = document.getElementById("login-view");
const dashView = document.getElementById("dashboard-view");
const logoutBtn = document.getElementById("logout-btn");

function showAlert(msg, type = "ok") {
  alertEl.textContent = msg;
  alertEl.className = `alert ${type === "danger" ? "alert-danger" : "alert-ok"}`;
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function hideAlert() {
  alertEl.className = "alert hidden";
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Permintaan gagal (HTTP ${res.status})`);
  }
  return data;
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtTime(iso) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

function renderLicenses() {
  const q = (document.getElementById("search-licenses").value || "")
    .trim()
    .toLowerCase();
  const tbody = document.getElementById("licenses-tbody");

  const filtered = state.licenses.filter((l) => {
    if (!q) return true;
    const hwids = (l.activations || []).map((a) => a.hwidDisplay).join(" ");
    return (
      l.licenseKey.toLowerCase().includes(q) ||
      l.customer.toLowerCase().includes(q) ||
      hwids.toLowerCase().includes(q)
    );
  });

  if (filtered.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="7" style="text-align:center;color:var(--muted);padding:24px;">Belum ada License Key yang cocok.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered
    .map((l) => {
      const expired = l.expiresAt && new Date(l.expiresAt).getTime() < Date.now();
      const statusChip =
        l.status !== "active"
          ? '<span class="chip chip-danger">Dicabut</span>'
          : expired
            ? '<span class="chip chip-warn">Kedaluwarsa</span>'
            : '<span class="chip chip-ok">Aktif</span>';

      const devicesHtml =
        (l.activations || []).length === 0
          ? `<span style="color:var(--muted);">0 / ${l.seats} perangkat</span>`
          : `<div><strong>${l.activations.length} / ${l.seats}</strong></div>` +
            l.activations
              .map(
                (a) =>
                  `<div class="mono" style="font-size:11px;color:var(--text-2);margin-top:2px;">${escapeHtml(a.hwidDisplay)}</div>`
              )
              .join("");

      const toggleLabel = l.status === "active" ? "Cabut" : "Aktifkan";
      const nextStatus = l.status === "active" ? "revoked" : "active";

      return `<tr>
        <td>
          <div class="mono" style="font-weight:700;">${escapeHtml(l.licenseKey)}</div>
          <button type="button" class="btn btn-secondary btn-sm" style="margin-top:4px;" data-copy="${escapeHtml(l.licenseKey)}">Salin Key</button>
        </td>
        <td>
          <div style="font-weight:600;">${escapeHtml(l.customer)}</div>
          ${l.contact ? `<div style="font-size:11px;color:var(--muted);">${escapeHtml(l.contact)}</div>` : ""}
        </td>
        <td><span class="chip chip-accent">${l.tier === "business" ? "Business" : "Pro"}</span></td>
        <td>${statusChip}</td>
        <td>${devicesHtml}</td>
        <td>${l.expiresAt ? fmtTime(l.expiresAt) : "Permanen"}</td>
        <td>
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            <button type="button" class="btn btn-secondary btn-sm" data-reset="${escapeHtml(l.licenseKey)}">Reset HWID</button>
            <button type="button" class="btn btn-secondary btn-sm" data-toggle="${escapeHtml(l.licenseKey)}" data-next="${nextStatus}">${toggleLabel}</button>
            <button type="button" class="btn btn-danger btn-sm" data-delete="${escapeHtml(l.licenseKey)}">Hapus</button>
          </div>
        </td>
      </tr>`;
    })
    .join("");
}

function renderLogs() {
  const tbody = document.getElementById("logs-tbody");
  if (state.logs.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:24px;">Belum ada log aktivitas.</td></tr>';
    return;
  }
  tbody.innerHTML = state.logs
    .map(
      (g) => `<tr>
        <td>${fmtTime(g.timestamp)}</td>
        <td><span class="chip">${escapeHtml(g.event)}</span></td>
        <td class="mono">${escapeHtml(g.licenseKey || "-")}</td>
        <td>${escapeHtml(g.hwidDisplay || g.reason || g.customer || g.version || "-")}</td>
        <td class="mono">${escapeHtml(g.ip || "-")}</td>
      </tr>`
    )
    .join("");
}

function populateReleaseForm(rel) {
  if (!rel) return;
  document.getElementById("rel-version").value = rel.version || "";
  document.getElementById("rel-filename").value = rel.fileName || "";
  document.getElementById("rel-url").value = rel.downloadUrl || "";
  document.getElementById("rel-size").value = rel.sizeBytes || "";
  document.getElementById("rel-sha256").value = rel.sha256 || "";
  document.getElementById("rel-installer").checked = Boolean(rel.isInstaller);
  document.getElementById("rel-notes").value = rel.releaseNotes || "";
}

async function loadDashboard() {
  const data = await api("/api/admin/overview");
  state.licenses = data.licenses || [];
  state.logs = data.logs || [];
  state.release = data.release || null;

  const totalDevices = state.licenses.reduce(
    (sum, l) => sum + (l.activations ? l.activations.length : 0),
    0
  );
  document.getElementById("stat-total").textContent = String(state.licenses.length);
  document.getElementById("stat-devices").textContent = String(totalDevices);
  const storageLabel =
    data.storage === "supabase" ? "Supabase Postgres" : "File JSON Lokal";
  document.getElementById("stat-pubkey").textContent =
    `[${storageLabel}] ${data.publicKeyHex || "-"}`;

  renderLicenses();
  renderLogs();
  populateReleaseForm(state.release);
}

async function init() {
  try {
    const me = await api("/api/admin/me");
    if (me.authenticated) {
      loginView.classList.add("hidden");
      dashView.classList.remove("hidden");
      logoutBtn.classList.remove("hidden");
      await loadDashboard();
    }
  } catch (err) {
    showAlert(err.message, "danger");
  }
}

// Login
document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  hideAlert();
  const pw = document.getElementById("admin-password").value;
  try {
    await api("/api/admin/login", {
      method: "POST",
      body: JSON.stringify({ password: pw }),
    });
    document.getElementById("admin-password").value = "";
    loginView.classList.add("hidden");
    dashView.classList.remove("hidden");
    logoutBtn.classList.remove("hidden");
    await loadDashboard();
  } catch (err) {
    showAlert(err.message, "danger");
  }
});

// Logout
logoutBtn.addEventListener("click", async () => {
  await api("/api/admin/logout", { method: "POST" }).catch(() => {});
  dashView.classList.add("hidden");
  logoutBtn.classList.add("hidden");
  loginView.classList.remove("hidden");
  hideAlert();
});

// Tabs
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const target = btn.getAttribute("data-tab");
    ["licenses", "offline", "release", "logs"].forEach((t) => {
      document.getElementById(`tab-${t}`).classList.toggle("hidden", t !== target);
    });
  });
});

// Tier changes default seats
document.getElementById("lic-tier").addEventListener("change", (e) => {
  const seatsEl = document.getElementById("lic-seats");
  seatsEl.value = e.target.value === "business" ? "5" : "1";
});

// Create license
document
  .getElementById("create-license-form")
  .addEventListener("submit", async (e) => {
    e.preventDefault();
    hideAlert();
    const expDate = document.getElementById("lic-expires").value;
    try {
      const res = await api("/api/admin/licenses", {
        method: "POST",
        body: JSON.stringify({
          customer: document.getElementById("lic-customer").value,
          contact: document.getElementById("lic-contact").value,
          tier: document.getElementById("lic-tier").value,
          seats: Number(document.getElementById("lic-seats").value || 1),
          expiresAt: expDate ? `${expDate}T23:59:59Z` : null,
          licenseKey: document.getElementById("lic-custom-key").value,
        }),
      });
      e.target.reset();
      document.getElementById("lic-seats").value = "1";
      await loadDashboard();
      showAlert(
        `License Key ${res.license.licenseKey} berhasil dibuat untuk ${res.license.customer}.`
      );
    } catch (err) {
      showAlert(err.message, "danger");
    }
  });

// Search & Refresh
document.getElementById("search-licenses").addEventListener("input", renderLicenses);
document.getElementById("refresh-btn").addEventListener("click", () => {
  hideAlert();
  void loadDashboard();
});

// Table actions delegation
document.getElementById("licenses-tbody").addEventListener("click", async (e) => {
  const btn = e.target.closest("button");
  if (!btn) return;
  hideAlert();

  if (btn.dataset.copy) {
    await navigator.clipboard.writeText(btn.dataset.copy).catch(() => {});
    showAlert(`License Key ${btn.dataset.copy} disalin ke clipboard.`);
    return;
  }

  try {
    if (btn.dataset.reset) {
      if (!confirm(`Reset semua perangkat (HWID) yang terikat pada ${btn.dataset.reset}?`)) {
        return;
      }
      await api("/api/admin/licenses/reset-devices", {
        method: "POST",
        body: JSON.stringify({ licenseKey: btn.dataset.reset }),
      });
      await loadDashboard();
      showAlert(`Perangkat untuk ${btn.dataset.reset} berhasil direset.`);
    } else if (btn.dataset.toggle) {
      await api("/api/admin/licenses/update", {
        method: "POST",
        body: JSON.stringify({
          licenseKey: btn.dataset.toggle,
          status: btn.dataset.next,
        }),
      });
      await loadDashboard();
      showAlert(`Status ${btn.dataset.toggle} diperbarui.`);
    } else if (btn.dataset.delete) {
      if (!confirm(`Hapus permanen License Key ${btn.dataset.delete}?`)) return;
      await api("/api/admin/licenses/delete", {
        method: "POST",
        body: JSON.stringify({ licenseKey: btn.dataset.delete }),
      });
      await loadDashboard();
      showAlert(`License Key ${btn.dataset.delete} dihapus.`);
    }
  } catch (err) {
    showAlert(err.message, "danger");
  }
});

// Offline .req file reader
document.getElementById("req-file-input").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const text = await file.text();
  document.getElementById("req-content").value = text;
});

// Offline Sign submit -> auto-download .lic
document
  .getElementById("offline-sign-form")
  .addEventListener("submit", async (e) => {
    e.preventDefault();
    hideAlert();
    const expDate = document.getElementById("off-expires").value;
    try {
      const res = await api("/api/admin/sign-offline", {
        method: "POST",
        body: JSON.stringify({
          reqContent: document.getElementById("req-content").value,
          customer: document.getElementById("off-customer").value,
          tier: document.getElementById("off-tier").value,
          licenseId: document.getElementById("off-id").value,
          expiresAt: expDate ? `${expDate}T23:59:59Z` : null,
        }),
      });

      const blob = new Blob([res.licenseToken], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = res.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      await loadDashboard();
      showAlert(`File lisensi ${res.fileName} berhasil ditandatangani dan diunduh.`);
    } catch (err) {
      showAlert(err.message, "danger");
    }
  });

// Update Release form
document.getElementById("release-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  hideAlert();
  try {
    await api("/api/admin/release", {
      method: "POST",
      body: JSON.stringify({
        version: document.getElementById("rel-version").value,
        fileName: document.getElementById("rel-filename").value,
        downloadUrl: document.getElementById("rel-url").value,
        sizeBytes: document.getElementById("rel-size").value,
        sha256: document.getElementById("rel-sha256").value,
        isInstaller: document.getElementById("rel-installer").checked,
        releaseNotes: document.getElementById("rel-notes").value,
      }),
    });
    await loadDashboard();
    showAlert("Informasi rilis /latest.json berhasil diperbarui.");
  } catch (err) {
    showAlert(err.message, "danger");
  }
});

void init();
