import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  generateLicenseKey,
  hwidMatches,
  loadSigningKey,
  signLicensePayload,
} from "./crypto.mjs";
import { createStore } from "./store.mjs";
import { AdminAuth, RateLimiter } from "./auth.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT_DIR, "public");

export function loadDotEnv(envFilePath = path.join(ROOT_DIR, ".env")) {
  if (!fs.existsSync(envFilePath)) return;
  const lines = fs.readFileSync(envFilePath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

function clientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) {
    return fwd.split(",")[0].trim();
  }
  return req.socket?.remoteAddress || "unknown";
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    ...extraHeaders,
  });
  res.end(body);
}

function sendFile(res, filePath, contentType) {
  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }
  const content = fs.readFileSync(filePath);
  res.writeHead(200, {
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Content-Security-Policy":
      "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
  });
  res.end(content);
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  // Vercel Node runtime may pre-parse req.body
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === "object" && !Buffer.isBuffer(req.body)) {
      return Promise.resolve(req.body);
    }
    if (typeof req.body === "string") {
      try {
        return Promise.resolve(req.body.trim() ? JSON.parse(req.body) : {});
      } catch {
        return Promise.reject(new Error("INVALID_JSON"));
      }
    }
  }

  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("BODY_TOO_LARGE"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8").trim();
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error("INVALID_JSON"));
      }
    });
    req.on("error", reject);
  });
}

export function createRuntimeFromEnv() {
  loadDotEnv();

  const publicDomain =
    process.env.PUBLIC_DOMAIN || "https://pdf.idasyari.web.id";
  const dataFile =
    process.env.DATA_FILE || path.join(ROOT_DIR, "data", "licenses.json");

  const signing = loadSigningKey({
    keyHex: process.env.VENDOR_PRIVATE_KEY_HEX,
    keyPath: process.env.VENDOR_PRIVATE_KEY_PATH,
  });

  const store = createStore({
    supabaseUrl: process.env.SUPABASE_URL,
    supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    dataFile,
  });

  const auth = new AdminAuth({
    adminPassword: process.env.ADMIN_PASSWORD,
    sessionSecret: process.env.SESSION_SECRET,
    secureCookies:
      process.env.COOKIE_SECURE !== "false" &&
      (Boolean(process.env.VERCEL) || publicDomain.startsWith("https://")),
  });

  const activationLimiter = new RateLimiter({ windowMs: 60_000, max: 20 });
  const loginLimiter = new RateLimiter({ windowMs: 15 * 60_000, max: 10 });

  return {
    publicDomain,
    signing,
    store,
    auth,
    activationLimiter,
    loginLimiter,
  };
}

export function createRequestHandler(runtime) {
  const {
    publicDomain,
    signing,
    store,
    auth,
    activationLimiter,
    loginLimiter,
  } = runtime;

  function requireAdmin(req, res) {
    if (!auth.isAuthenticated(req)) {
      sendJson(res, 401, {
        error: "Sesi admin tidak valid atau sudah berakhir.",
      });
      return false;
    }
    return true;
  }

  async function handlePublicActivation(req, res) {
    const ip = clientIp(req);
    if (!activationLimiter.allow(ip)) {
      return sendJson(res, 429, {
        code: "RATE_LIMITED",
        error: "Terlalu banyak percobaan aktivasi. Tunggu 1 menit lalu coba lagi.",
      });
    }

    let body;
    try {
      body = await readJsonBody(req, 16 * 1024);
    } catch {
      return sendJson(res, 400, {
        code: "BAD_REQUEST",
        error: "Format permintaan JSON tidak valid.",
      });
    }

    const licenseKey = String(body.licenseKey || "").trim().toUpperCase();
    const hwidDisplay = String(body.hwidDisplay || "").trim();
    const hwidComponents = body.hwidComponents;
    const appVersion = String(body.appVersion || "unknown").slice(0, 32);

    if (
      !licenseKey ||
      !Array.isArray(hwidComponents) ||
      hwidComponents.length !== 3 ||
      !hwidComponents.every((c) => typeof c === "string" && c.length >= 16)
    ) {
      return sendJson(res, 400, {
        code: "INVALID_PAYLOAD",
        error: "License Key atau data HWID perangkat tidak lengkap.",
      });
    }

    const lic = await store.findByKey(licenseKey);
    if (!lic) {
      await store.appendLog({
        event: "activate_rejected",
        licenseKey,
        hwidDisplay,
        ip,
        reason: "KEY_NOT_FOUND",
      });
      return sendJson(res, 404, {
        code: "LICENSE_NOT_FOUND",
        error:
          "License Key tidak ditemukan. Periksa kembali penulisan kode lisensi Anda.",
      });
    }

    if (lic.status !== "active") {
      await store.appendLog({
        event: "activate_rejected",
        licenseKey,
        hwidDisplay,
        ip,
        reason: "KEY_REVOKED",
      });
      return sendJson(res, 403, {
        code: "LICENSE_REVOKED",
        error:
          "License Key ini telah dinonaktifkan. Hubungi administrator lisensi.",
      });
    }

    if (lic.expiresAt && new Date(lic.expiresAt).getTime() < Date.now()) {
      await store.appendLog({
        event: "activate_rejected",
        licenseKey,
        hwidDisplay,
        ip,
        reason: "KEY_EXPIRED",
      });
      return sendJson(res, 403, {
        code: "LICENSE_EXPIRED",
        error: "Masa berlaku License Key ini telah berakhir.",
      });
    }

    const existing = lic.activations.find((a) =>
      hwidMatches(a.hwidComponents, hwidComponents)
    );

    if (!existing && lic.activations.length >= lic.seats) {
      await store.appendLog({
        event: "activate_rejected",
        licenseKey,
        hwidDisplay,
        ip,
        reason: "SEAT_LIMIT_REACHED",
      });
      return sendJson(res, 409, {
        code: "SEAT_LIMIT_REACHED",
        error: `Kuota perangkat untuk License Key ini sudah penuh (${lic.activations.length}/${lic.seats} perangkat). Hubungi admin untuk reset perangkat lama.`,
      });
    }

    await store.upsertActivation(lic.licenseKey, existing?.id || null, {
      hwidDisplay: hwidDisplay || existing?.hwidDisplay || "UNKNOWN-HWID",
      hwidComponents,
      appVersion,
    });

    const nowIso = new Date().toISOString();
    const payload = {
      licenseId: lic.licenseKey,
      customer: lic.customer,
      tier: lic.tier,
      hwidComponents,
      issuedAt: nowIso,
      expiresAt: lic.expiresAt,
      seats: lic.seats,
    };

    const licenseToken = signLicensePayload(payload, signing.privateKey);
    const seatsUsed = existing
      ? lic.activations.length
      : lic.activations.length + 1;

    await store.appendLog({
      event: existing ? "reactivated" : "activated",
      licenseKey: lic.licenseKey,
      customer: lic.customer,
      hwidDisplay,
      appVersion,
      ip,
    });

    return sendJson(res, 200, {
      licenseToken,
      customer: lic.customer,
      tier: lic.tier,
      seatsUsed,
      seatsMax: lic.seats,
    });
  }

  return async function handleRequest(req, res) {
    const url = new URL(req.url || "/", "http://localhost");
    const pathname = url.pathname;
    const method = req.method || "GET";

    try {
      // Static public pages & assets (used in local/Docker mode; Vercel serves public/ directly via CDN)
      if (method === "GET" && pathname === "/") {
        return sendFile(
          res,
          path.join(PUBLIC_DIR, "index.html"),
          "text/html; charset=utf-8"
        );
      }
      if (
        method === "GET" &&
        (pathname === "/admin" || pathname === "/admin/")
      ) {
        return sendFile(
          res,
          path.join(PUBLIC_DIR, "admin.html"),
          "text/html; charset=utf-8"
        );
      }
      if (method === "GET" && pathname === "/styles.css") {
        return sendFile(
          res,
          path.join(PUBLIC_DIR, "styles.css"),
          "text/css; charset=utf-8"
        );
      }
      if (method === "GET" && pathname === "/admin.js") {
        return sendFile(
          res,
          path.join(PUBLIC_DIR, "admin.js"),
          "application/javascript; charset=utf-8"
        );
      }
      if (method === "GET" && pathname === "/site.js") {
        return sendFile(
          res,
          path.join(PUBLIC_DIR, "site.js"),
          "application/javascript; charset=utf-8"
        );
      }

      // Public API endpoints
      if (method === "GET" && pathname === "/v1/health") {
        return sendJson(res, 200, {
          status: "ok",
          service: "KunciPDF License & Release Server",
          domain: publicDomain,
          storage: store.backendName,
          publicKeyHex: signing.publicKeyHex,
        });
      }

      if (method === "GET" && pathname === "/latest.json") {
        const rel = await store.getRelease();
        return sendJson(res, 200, rel, {
          "Cache-Control": "public, max-age=120",
        });
      }

      if (method === "POST" && pathname === "/v1/activations") {
        return await handlePublicActivation(req, res);
      }

      // Admin auth endpoints
      if (method === "GET" && pathname === "/api/admin/me") {
        return sendJson(res, 200, {
          authenticated: auth.isAuthenticated(req),
          domain: publicDomain,
          storage: store.backendName,
          publicKeyHex: signing.publicKeyHex,
        });
      }

      if (method === "POST" && pathname === "/api/admin/login") {
        const ip = clientIp(req);
        if (!loginLimiter.allow(ip)) {
          return sendJson(res, 429, {
            error:
              "Terlalu banyak percobaan login gagal. Coba lagi dalam 15 menit.",
          });
        }
        const body = await readJsonBody(req);
        if (!auth.verifyPassword(body.password)) {
          await store.appendLog({ event: "admin_login_failed", ip });
          return sendJson(res, 401, { error: "Password admin salah." });
        }
        await store.appendLog({ event: "admin_login_ok", ip });
        return sendJson(
          res,
          200,
          { ok: true },
          { "Set-Cookie": auth.issueSessionCookie() }
        );
      }

      if (method === "POST" && pathname === "/api/admin/logout") {
        return sendJson(
          res,
          200,
          { ok: true },
          { "Set-Cookie": auth.clearSessionCookie() }
        );
      }

      // Protected Admin CRUD endpoints
      if (pathname.startsWith("/api/admin/")) {
        if (!requireAdmin(req, res)) return;

        if (method === "GET" && pathname === "/api/admin/overview") {
          const [licenses, logs, release] = await Promise.all([
            store.listLicenses(),
            store.listLogs(80),
            store.getRelease(),
          ]);
          return sendJson(res, 200, {
            licenses,
            logs,
            release,
            storage: store.backendName,
            publicKeyHex: signing.publicKeyHex,
            activationEndpoint: `${publicDomain.replace(/\/$/, "")}/v1/activations`,
          });
        }

        if (method === "POST" && pathname === "/api/admin/licenses") {
          const body = await readJsonBody(req);
          if (!body.customer || !String(body.customer).trim()) {
            return sendJson(res, 400, {
              error: "Nama pelanggan wajib diisi.",
            });
          }
          const tier = body.tier === "business" ? "business" : "pro";
          const key =
            body.licenseKey && String(body.licenseKey).trim()
              ? String(body.licenseKey).trim().toUpperCase()
              : generateLicenseKey(tier);
          try {
            const created = await store.createLicense({
              licenseKey: key,
              customer: String(body.customer),
              contact: body.contact,
              tier,
              seats: body.seats ?? (tier === "business" ? 5 : 1),
              expiresAt: body.expiresAt || null,
              note: body.note,
            });
            await store.appendLog({
              event: "license_created",
              licenseKey: created.licenseKey,
              customer: created.customer,
            });
            return sendJson(res, 201, { license: created });
          } catch (err) {
            return sendJson(res, 409, { error: err.message });
          }
        }

        if (method === "POST" && pathname === "/api/admin/licenses/update") {
          const body = await readJsonBody(req);
          const updated = await store.updateLicense(body.licenseKey, body);
          if (!updated) {
            return sendJson(res, 404, { error: "Lisensi tidak ditemukan." });
          }
          await store.appendLog({
            event: "license_updated",
            licenseKey: updated.licenseKey,
            reason: updated.status,
          });
          return sendJson(res, 200, { license: updated });
        }

        if (
          method === "POST" &&
          pathname === "/api/admin/licenses/reset-devices"
        ) {
          const body = await readJsonBody(req);
          const updated = await store.resetActivations(
            body.licenseKey,
            body.hwidDisplay || null
          );
          if (!updated) {
            return sendJson(res, 404, { error: "Lisensi tidak ditemukan." });
          }
          await store.appendLog({
            event: "devices_reset",
            licenseKey: updated.licenseKey,
            hwidDisplay: body.hwidDisplay || "ALL",
          });
          return sendJson(res, 200, { license: updated });
        }

        if (method === "POST" && pathname === "/api/admin/licenses/delete") {
          const body = await readJsonBody(req);
          const ok = await store.deleteLicense(body.licenseKey);
          if (!ok) {
            return sendJson(res, 404, { error: "Lisensi tidak ditemukan." });
          }
          await store.appendLog({
            event: "license_deleted",
            licenseKey: body.licenseKey,
          });
          return sendJson(res, 200, { ok: true });
        }

        // Offline `.req` signing directly from Admin Portal
        if (method === "POST" && pathname === "/api/admin/sign-offline") {
          const body = await readJsonBody(req, 32 * 1024);
          let reqJson;
          try {
            reqJson =
              typeof body.reqContent === "string"
                ? JSON.parse(body.reqContent.replace(/^\uFEFF/, ""))
                : body.reqContent;
          } catch {
            return sendJson(res, 400, {
              error: "Isi file .req bukan JSON yang valid.",
            });
          }

          if (
            !reqJson ||
            !Array.isArray(reqJson.hwidComponents) ||
            reqJson.hwidComponents.length !== 3
          ) {
            return sendJson(res, 400, {
              error: "File .req tidak memiliki 3 komponen HWID yang valid.",
            });
          }

          const customer = String(body.customer || "").trim();
          if (!customer) {
            return sendJson(res, 400, {
              error: "Nama pelanggan wajib diisi.",
            });
          }
          const tier = body.tier === "business" ? "business" : "pro";
          const licenseId =
            String(body.licenseId || "").trim().toUpperCase() ||
            generateLicenseKey(tier);
          const expiresAt =
            body.expiresAt && String(body.expiresAt).trim()
              ? String(body.expiresAt).trim()
              : null;

          const payload = {
            licenseId,
            customer,
            tier,
            hwidComponents: reqJson.hwidComponents,
            issuedAt: new Date().toISOString(),
            expiresAt,
            seats: tier === "business" ? 5 : 1,
          };

          const licenseToken = signLicensePayload(payload, signing.privateKey);
          await store.appendLog({
            event: "offline_signed",
            licenseKey: licenseId,
            customer,
            hwidDisplay: reqJson.hwidDisplay || "-",
          });

          const fileName = `KunciPDF_${reqJson.hwidDisplay || licenseId}.lic`;
          return sendJson(res, 200, {
            licenseToken,
            fileName,
            licenseId,
          });
        }

        if (method === "POST" && pathname === "/api/admin/release") {
          const body = await readJsonBody(req);
          const updated = await store.updateRelease(body);
          await store.appendLog({
            event: "release_updated",
            appVersion: updated.version,
          });
          return sendJson(res, 200, { release: updated });
        }
      }

      return sendJson(res, 404, { error: "Endpoint tidak ditemukan." });
    } catch (err) {
      console.error("[KunciPDF Server Error]", err);
      return sendJson(res, 500, {
        error: "Terjadi kesalahan internal pada server.",
      });
    }
  };
}
