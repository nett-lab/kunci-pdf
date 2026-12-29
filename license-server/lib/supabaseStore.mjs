/**
 * Zero-dependency Supabase PostgREST client for Vercel Serverless Functions.
 * Uses server-side SUPABASE_SERVICE_ROLE_KEY only (never exposed to browser).
 */

const DEFAULT_RELEASE = {
  version: "1.0.0",
  releaseNotes:
    "Rilis perdana KunciPDF v1.0.0 (Enkripsi PDF Massal Lokal AES-256).",
  publishedAt: new Date().toISOString(),
  downloadUrl: "",
  fileName: "KunciPDF_1.0.0_x64-setup.exe",
  sizeBytes: null,
  sha256: "",
  isInstaller: true,
  releasePageUrl: "https://pdf.idasyari.web.id",
};

function mapLicenseRow(row, activations = []) {
  return {
    licenseKey: row.license_key,
    customer: row.customer,
    contact: row.contact || "",
    tier: row.tier === "business" ? "business" : "pro",
    seats: Number(row.seats) || 1,
    status: row.status === "revoked" ? "revoked" : "active",
    createdAt: row.created_at,
    expiresAt: row.expires_at || null,
    note: row.note || "",
    activations: activations.map((a) => ({
      id: a.id,
      hwidDisplay: a.hwid_display,
      hwidComponents: Array.isArray(a.hwid_components) ? a.hwid_components : [],
      activatedAt: a.activated_at,
      lastSeenAt: a.last_seen_at,
      appVersion: a.app_version || "unknown",
    })),
  };
}

function mapReleaseRow(row) {
  if (!row) return { ...DEFAULT_RELEASE };
  return {
    version: row.version || "1.0.0",
    releaseNotes: row.release_notes || "",
    publishedAt: row.published_at || new Date().toISOString(),
    downloadUrl: row.download_url || "",
    fileName: row.file_name || "KunciPDF_1.0.0_x64-setup.exe",
    sizeBytes:
      row.size_bytes !== null && row.size_bytes !== undefined
        ? Number(row.size_bytes)
        : null,
    sha256: row.sha256 || "",
    isInstaller: Boolean(row.is_installer),
    releasePageUrl: row.release_page_url || "https://pdf.idasyari.web.id",
  };
}

function mapLogRow(row) {
  return {
    id: row.id,
    timestamp: row.timestamp,
    event: row.event,
    licenseKey: row.license_key || null,
    customer: row.customer || null,
    hwidDisplay: row.hwid_display || null,
    reason: row.reason || null,
    appVersion: row.app_version || null,
    ip: row.ip || null,
  };
}

export class SupabaseLicenseStore {
  constructor({ url, serviceRoleKey }) {
    if (!url || !serviceRoleKey) {
      throw new Error(
        "SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib diisi untuk mode Supabase."
      );
    }
    this.restBase = `${url.replace(/\/$/, "")}/rest/v1`;
    this.serviceRoleKey = serviceRoleKey.trim();
    this.backendName = "supabase";
  }

  async _req(pathWithQuery, { method = "GET", body, prefer } = {}) {
    const headers = {
      apikey: this.serviceRoleKey,
      Authorization: `Bearer ${this.serviceRoleKey}`,
      Accept: "application/json",
    };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (prefer) {
      headers.Prefer = prefer;
    }

    const res = await fetch(`${this.restBase}/${pathWithQuery}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const text = await res.text();
    let parsed = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }

    if (!res.ok) {
      const detail =
        typeof parsed === "object" && parsed !== null
          ? parsed.message || parsed.hint || JSON.stringify(parsed)
          : String(parsed || res.statusText);
      const err = new Error(`Supabase error (HTTP ${res.status}): ${detail}`);
      err.status = res.status;
      err.code = parsed?.code;
      throw err;
    }

    return parsed;
  }

  async listLicenses() {
    const [licRows, actRows] = await Promise.all([
      this._req("kuncipdf_licenses?select=*&order=created_at.desc"),
      this._req("kuncipdf_activations?select=*&order=activated_at.asc"),
    ]);

    const byKey = new Map();
    for (const a of actRows || []) {
      const list = byKey.get(a.license_key) || [];
      list.push(a);
      byKey.set(a.license_key, list);
    }

    return (licRows || []).map((row) =>
      mapLicenseRow(row, byKey.get(row.license_key) || [])
    );
  }

  async findByKey(licenseKey) {
    const norm = String(licenseKey || "").trim().toUpperCase();
    if (!norm) return null;
    const encoded = encodeURIComponent(norm);
    const [licRows, actRows] = await Promise.all([
      this._req(`kuncipdf_licenses?license_key=eq.${encoded}&select=*&limit=1`),
      this._req(
        `kuncipdf_activations?license_key=eq.${encoded}&select=*&order=activated_at.asc`
      ),
    ]);
    if (!licRows || licRows.length === 0) return null;
    return mapLicenseRow(licRows[0], actRows || []);
  }

  async createLicense({
    licenseKey,
    customer,
    contact,
    tier,
    seats,
    expiresAt,
    note,
  }) {
    const normKey = licenseKey.trim().toUpperCase();
    const payload = {
      license_key: normKey,
      customer: customer.trim(),
      contact: (contact || "").trim(),
      tier: tier === "business" ? "business" : "pro",
      seats: Math.max(1, Math.min(500, Number(seats) || 1)),
      status: "active",
      expires_at:
        expiresAt && String(expiresAt).trim() ? String(expiresAt).trim() : null,
      note: (note || "").trim(),
      updated_at: new Date().toISOString(),
    };

    try {
      const rows = await this._req("kuncipdf_licenses", {
        method: "POST",
        body: payload,
        prefer: "return=representation",
      });
      return mapLicenseRow(rows[0], []);
    } catch (err) {
      if (err.status === 409 || err.code === "23505") {
        throw new Error(`License Key '${normKey}' sudah ada.`);
      }
      throw err;
    }
  }

  async updateLicense(licenseKey, patch) {
    const norm = String(licenseKey || "").trim().toUpperCase();
    const updates = { updated_at: new Date().toISOString() };
    if (typeof patch.customer === "string" && patch.customer.trim()) {
      updates.customer = patch.customer.trim();
    }
    if (typeof patch.contact === "string") updates.contact = patch.contact.trim();
    if (typeof patch.note === "string") updates.note = patch.note.trim();
    if (patch.status === "active" || patch.status === "revoked") {
      updates.status = patch.status;
    }
    if (patch.seats !== undefined) {
      updates.seats = Math.max(1, Math.min(500, Number(patch.seats) || 1));
    }
    if (patch.expiresAt !== undefined) {
      updates.expires_at = patch.expiresAt ? String(patch.expiresAt).trim() : null;
    }

    const encoded = encodeURIComponent(norm);
    const rows = await this._req(`kuncipdf_licenses?license_key=eq.${encoded}`, {
      method: "PATCH",
      body: updates,
      prefer: "return=representation",
    });
    if (!rows || rows.length === 0) return null;
    return this.findByKey(norm);
  }

  async upsertActivation(licenseKey, existingId, activation) {
    const norm = String(licenseKey || "").trim().toUpperCase();
    const nowIso = new Date().toISOString();

    if (existingId) {
      await this._req(`kuncipdf_activations?id=eq.${encodeURIComponent(existingId)}`, {
        method: "PATCH",
        body: {
          hwid_display: activation.hwidDisplay,
          hwid_components: activation.hwidComponents,
          app_version: activation.appVersion,
          last_seen_at: nowIso,
        },
      });
    } else {
      await this._req("kuncipdf_activations", {
        method: "POST",
        body: {
          license_key: norm,
          hwid_display: activation.hwidDisplay,
          hwid_components: activation.hwidComponents,
          app_version: activation.appVersion,
          activated_at: nowIso,
          last_seen_at: nowIso,
        },
      });
    }
  }

  async resetActivations(licenseKey, hwidDisplay = null) {
    const norm = String(licenseKey || "").trim().toUpperCase();
    const existing = await this.findByKey(norm);
    if (!existing) return null;

    let query = `kuncipdf_activations?license_key=eq.${encodeURIComponent(norm)}`;
    if (hwidDisplay) {
      query += `&hwid_display=eq.${encodeURIComponent(hwidDisplay)}`;
    }
    await this._req(query, { method: "DELETE" });
    return this.findByKey(norm);
  }

  async deleteLicense(licenseKey) {
    const norm = String(licenseKey || "").trim().toUpperCase();
    const rows = await this._req(
      `kuncipdf_licenses?license_key=eq.${encodeURIComponent(norm)}`,
      {
        method: "DELETE",
        prefer: "return=representation",
      }
    );
    return Array.isArray(rows) && rows.length > 0;
  }

  async appendLog(entry) {
    try {
      await this._req("kuncipdf_logs", {
        method: "POST",
        body: {
          timestamp: new Date().toISOString(),
          event: entry.event || "unknown",
          license_key: entry.licenseKey || null,
          customer: entry.customer || null,
          hwid_display: entry.hwidDisplay || null,
          reason: entry.reason || null,
          app_version: entry.appVersion || null,
          ip: entry.ip || null,
        },
      });
    } catch (err) {
      // Never block an activation response if audit log insert transiently fails
      console.error("[Supabase appendLog warning]", err.message);
    }
  }

  async listLogs(limit = 80) {
    const rows = await this._req(
      `kuncipdf_logs?select=*&order=timestamp.desc&limit=${Math.min(500, Number(limit) || 80)}`
    );
    return (rows || []).map(mapLogRow);
  }

  async getRelease() {
    const rows = await this._req("kuncipdf_release?id=eq.1&select=*&limit=1");
    return mapReleaseRow(rows && rows[0]);
  }

  async updateRelease(patch) {
    const current = await this.getRelease();
    const body = {
      id: 1,
      version: String(patch.version || current.version).trim(),
      release_notes: String(patch.releaseNotes ?? current.releaseNotes),
      published_at: patch.publishedAt || new Date().toISOString(),
      download_url: String(patch.downloadUrl ?? current.downloadUrl).trim(),
      file_name: String(patch.fileName ?? current.fileName).trim(),
      size_bytes:
        patch.sizeBytes !== undefined &&
        patch.sizeBytes !== "" &&
        patch.sizeBytes !== null
          ? Number(patch.sizeBytes)
          : null,
      sha256: String(patch.sha256 ?? current.sha256).trim().toLowerCase(),
      is_installer: Boolean(patch.isInstaller),
      release_page_url: String(
        patch.releasePageUrl ?? current.releasePageUrl
      ).trim(),
    };

    const rows = await this._req("kuncipdf_release?on_conflict=id", {
      method: "POST",
      body,
      prefer: "resolution=merge-duplicates,return=representation",
    });
    return mapReleaseRow(rows && rows[0]);
  }
}
