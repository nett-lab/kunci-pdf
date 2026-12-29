import fs from "node:fs";
import path from "node:path";
import { SupabaseLicenseStore } from "./supabaseStore.mjs";

const DEFAULT_DATA = {
  licenses: [],
  logs: [],
  release: {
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
  },
};

export class LicenseStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.dir = path.dirname(filePath);
    this.backendName = "file";
    fs.mkdirSync(this.dir, { recursive: true });
    this.state = this._load();
  }

  _load() {
    if (!fs.existsSync(this.filePath)) {
      const fresh = structuredClone(DEFAULT_DATA);
      this._persist(fresh);
      return fresh;
    }
    try {
      const raw = fs.readFileSync(this.filePath, "utf8");
      const parsed = JSON.parse(raw);
      return {
        licenses: Array.isArray(parsed.licenses) ? parsed.licenses : [],
        logs: Array.isArray(parsed.logs) ? parsed.logs : [],
        release: { ...DEFAULT_DATA.release, ...(parsed.release || {}) },
      };
    } catch (err) {
      throw new Error(
        `Gagal membaca database lisensi (${this.filePath}): ${err.message}`
      );
    }
  }

  _persist(data = this.state) {
    const tmpPath = `${this.filePath}.tmp.${process.pid}`;
    const json = JSON.stringify(data, null, 2);
    fs.writeFileSync(tmpPath, json, { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmpPath, this.filePath);
  }

  async listLicenses() {
    return this.state.licenses;
  }

  async findByKey(licenseKey) {
    const norm = String(licenseKey || "").trim().toUpperCase();
    return (
      this.state.licenses.find((l) => l.licenseKey.toUpperCase() === norm) ||
      null
    );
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
    if (await this.findByKey(normKey)) {
      throw new Error(`License Key '${normKey}' sudah ada.`);
    }
    const record = {
      licenseKey: normKey,
      customer: customer.trim(),
      contact: (contact || "").trim(),
      tier: tier === "business" ? "business" : "pro",
      seats: Math.max(1, Math.min(500, Number(seats) || 1)),
      status: "active",
      createdAt: new Date().toISOString(),
      expiresAt:
        expiresAt && String(expiresAt).trim() ? String(expiresAt).trim() : null,
      note: (note || "").trim(),
      activations: [],
    };
    this.state.licenses.unshift(record);
    this._persist();
    return record;
  }

  async updateLicense(licenseKey, patch) {
    const lic = await this.findByKey(licenseKey);
    if (!lic) return null;
    if (typeof patch.customer === "string" && patch.customer.trim()) {
      lic.customer = patch.customer.trim();
    }
    if (typeof patch.contact === "string") lic.contact = patch.contact.trim();
    if (typeof patch.note === "string") lic.note = patch.note.trim();
    if (patch.status === "active" || patch.status === "revoked") {
      lic.status = patch.status;
    }
    if (patch.seats !== undefined) {
      lic.seats = Math.max(1, Math.min(500, Number(patch.seats) || 1));
    }
    if (patch.expiresAt !== undefined) {
      lic.expiresAt = patch.expiresAt ? String(patch.expiresAt).trim() : null;
    }
    this._persist();
    return lic;
  }

  async upsertActivation(licenseKey, existingId, activation) {
    const lic = await this.findByKey(licenseKey);
    if (!lic) return;
    const nowIso = new Date().toISOString();
    if (existingId) {
      const target = lic.activations.find((a) => a.id === existingId);
      if (target) {
        target.hwidDisplay = activation.hwidDisplay;
        target.hwidComponents = activation.hwidComponents;
        target.appVersion = activation.appVersion;
        target.lastSeenAt = nowIso;
        this._persist();
        return;
      }
    }
    lic.activations.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      hwidDisplay: activation.hwidDisplay,
      hwidComponents: activation.hwidComponents,
      appVersion: activation.appVersion,
      activatedAt: nowIso,
      lastSeenAt: nowIso,
    });
    this._persist();
  }

  async resetActivations(licenseKey, hwidDisplay = null) {
    const lic = await this.findByKey(licenseKey);
    if (!lic) return null;
    if (hwidDisplay) {
      lic.activations = lic.activations.filter(
        (a) => a.hwidDisplay !== hwidDisplay
      );
    } else {
      lic.activations = [];
    }
    this._persist();
    return lic;
  }

  async deleteLicense(licenseKey) {
    const norm = String(licenseKey || "").trim().toUpperCase();
    const before = this.state.licenses.length;
    this.state.licenses = this.state.licenses.filter(
      (l) => l.licenseKey.toUpperCase() !== norm
    );
    if (this.state.licenses.length !== before) {
      this._persist();
      return true;
    }
    return false;
  }

  async appendLog(entry) {
    this.state.logs.unshift({
      timestamp: new Date().toISOString(),
      ...entry,
    });
    if (this.state.logs.length > 500) {
      this.state.logs.length = 500;
    }
    this._persist();
  }

  async listLogs(limit = 80) {
    return this.state.logs.slice(0, limit);
  }

  async getRelease() {
    return this.state.release;
  }

  async updateRelease(patch) {
    this.state.release = {
      ...this.state.release,
      version: String(patch.version || this.state.release.version).trim(),
      releaseNotes: String(
        patch.releaseNotes ?? this.state.release.releaseNotes
      ),
      publishedAt: patch.publishedAt || new Date().toISOString(),
      downloadUrl: String(
        patch.downloadUrl ?? this.state.release.downloadUrl
      ).trim(),
      fileName: String(patch.fileName ?? this.state.release.fileName).trim(),
      sizeBytes:
        patch.sizeBytes !== undefined &&
        patch.sizeBytes !== "" &&
        patch.sizeBytes !== null
          ? Number(patch.sizeBytes)
          : null,
      sha256: String(patch.sha256 ?? this.state.release.sha256)
        .trim()
        .toLowerCase(),
      isInstaller: Boolean(patch.isInstaller),
      releasePageUrl: String(
        patch.releasePageUrl ?? this.state.release.releasePageUrl
      ).trim(),
    };
    this._persist();
    return this.state.release;
  }
}

export function createStore({ supabaseUrl, supabaseServiceRoleKey, dataFile }) {
  if (supabaseUrl && supabaseServiceRoleKey) {
    return new SupabaseLicenseStore({
      url: supabaseUrl,
      serviceRoleKey: supabaseServiceRoleKey,
    });
  }

  if (process.env.VERCEL) {
    throw new Error(
      "Berjalan di Vercel tetapi SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum diatur di Environment Variables Vercel."
    );
  }

  return new LicenseStore(dataFile);
}
