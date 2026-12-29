import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { verifyLicenseTokenWithPubHex } from "../lib/crypto.mjs";
import { SupabaseLicenseStore } from "../lib/supabaseStore.mjs";

// =========================================================================
// PART 1: Full HTTP API + Auth + Activation + Offline Signing (Local Store)
// =========================================================================
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kpdf-server-test-"));
const seedHex = crypto.randomBytes(32).toString("hex");
const dataFile = path.join(tmpDir, "licenses.json");

process.env.VENDOR_PRIVATE_KEY_HEX = seedHex;
process.env.ADMIN_PASSWORD = "TestAdminPassword#2026";
process.env.SESSION_SECRET = "test-session-secret-0123456789abcdef";
process.env.COOKIE_SECURE = "false";
process.env.DATA_FILE = dataFile;
process.env.PUBLIC_DOMAIN = "https://pdf.idasyari.web.id";
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

const { createAppServer } = await import("../server.mjs");
const { server } = createAppServer();
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;

try {
  const home = await fetch(`${base}/`);
  assert.equal(home.status, 200);
  assert.ok((await home.text()).includes("KunciPDF"));

  const healthRes = await fetch(`${base}/v1/health`);
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.status, "ok");
  assert.equal(health.storage, "file");
  assert.equal(health.publicKeyHex.length, 64);

  assert.equal((await fetch(`${base}/api/admin/overview`)).status, 401);

  const badLogin = await fetch(`${base}/api/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: "wrong" }),
  });
  assert.equal(badLogin.status, 401);

  const goodLogin = await fetch(`${base}/api/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: "TestAdminPassword#2026" }),
  });
  assert.equal(goodLogin.status, 200);
  const cookieHeader = goodLogin.headers.get("set-cookie").split(";")[0];

  const createRes = await fetch(`${base}/api/admin/licenses`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({
      customer: "PT Uji Aktivasi",
      tier: "pro",
      seats: 1,
    }),
  });
  assert.equal(createRes.status, 201);
  const { license } = await createRes.json();

  const hw1 = [
    "11111111111111111111111111111111",
    "22222222222222222222222222222222",
    "33333333333333333333333333333333",
  ];
  const act1 = await fetch(`${base}/v1/activations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      licenseKey: license.licenseKey,
      hwidDisplay: "KPDF-DEV1-0001-0001",
      hwidComponents: hw1,
      appVersion: "1.0.0",
    }),
  });
  assert.equal(act1.status, 200);
  const act1Json = await act1.json();
  const decoded = verifyLicenseTokenWithPubHex(
    act1Json.licenseToken,
    health.publicKeyHex
  );
  assert.ok(decoded);
  assert.equal(decoded.customer, "PT Uji Aktivasi");

  // 2-of-3 tolerance re-activation
  const act1Again = await fetch(`${base}/v1/activations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      licenseKey: license.licenseKey,
      hwidDisplay: "KPDF-DEV1-0001-0001",
      hwidComponents: [hw1[0], hw1[1], "99999999999999999999999999999999"],
      appVersion: "1.0.0",
    }),
  });
  assert.equal(act1Again.status, 200);

  // Seat limit enforced
  const hw2 = [
    "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
    "CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC",
  ];
  const act2Blocked = await fetch(`${base}/v1/activations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      licenseKey: license.licenseKey,
      hwidDisplay: "KPDF-DEV2-0002-0002",
      hwidComponents: hw2,
      appVersion: "1.0.0",
    }),
  });
  assert.equal(act2Blocked.status, 409);

  // Reset devices -> Device 2 succeeds
  assert.equal(
    (
      await fetch(`${base}/api/admin/licenses/reset-devices`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookieHeader },
        body: JSON.stringify({ licenseKey: license.licenseKey }),
      })
    ).status,
    200
  );

  assert.equal(
    (
      await fetch(`${base}/v1/activations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          licenseKey: license.licenseKey,
          hwidDisplay: "KPDF-DEV2-0002-0002",
          hwidComponents: hw2,
          appVersion: "1.0.0",
        }),
      })
    ).status,
    200
  );

  // Offline signing
  const offRes = await fetch(`${base}/api/admin/sign-offline`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({
      reqContent: JSON.stringify({
        app: "KunciPDF",
        hwidDisplay: "KPDF-OFF1-0000-0000",
        hwidComponents: hw2,
      }),
      customer: "PT Air-Gapped",
      tier: "business",
    }),
  });
  assert.equal(offRes.status, 200);
  const offJson = await offRes.json();
  assert.equal(
    verifyLicenseTokenWithPubHex(offJson.licenseToken, health.publicKeyHex)
      .customer,
    "PT Air-Gapped"
  );
  console.log("PART 1 PASSED: Full HTTP API + Auth + Activation + Offline Signing");
} finally {
  server.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

// =========================================================================
// PART 2: SupabaseLicenseStore against in-process PostgREST server
// =========================================================================
const db = {
  kuncipdf_licenses: [],
  kuncipdf_activations: [],
  kuncipdf_logs: [],
  kuncipdf_release: [
    {
      id: 1,
      version: "1.0.0",
      release_notes: "Initial",
      published_at: new Date().toISOString(),
      download_url: "",
      file_name: "kuncipdf.exe",
      size_bytes: null,
      sha256: "",
      is_installer: false,
      release_page_url: "https://pdf.idasyari.web.id",
    },
  ],
};
let nextActId = 1;
let nextLogId = 1;

const mockPostgrest = http.createServer((req, res) => {
  assert.equal(req.headers.apikey, "test-service-role-secret");
  assert.equal(req.headers.authorization, "Bearer test-service-role-secret");

  const u = new URL(req.url, "http://localhost");
  const table = u.pathname.replace(/^\/rest\/v1\//, "");
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const raw = Buffer.concat(chunks).toString("utf8");
    const body = raw ? JSON.parse(raw) : null;

    const filterEq = (rows) => {
      let out = [...rows];
      for (const [k, v] of u.searchParams.entries()) {
        if (v.startsWith("eq.")) {
          const val = v.slice(3);
          out = out.filter((r) => String(r[k]) === val);
        }
      }
      return out;
    };

    res.setHeader("Content-Type", "application/json");
    if (req.method === "GET") {
      res.writeHead(200);
      return res.end(JSON.stringify(filterEq(db[table] || [])));
    }
    if (req.method === "POST") {
      if (table === "kuncipdf_licenses") {
        if (db[table].some((r) => r.license_key === body.license_key)) {
          res.writeHead(409);
          return res.end(JSON.stringify({ code: "23505", message: "duplicate" }));
        }
        const row = { ...body, created_at: new Date().toISOString() };
        db[table].push(row);
        res.writeHead(201);
        return res.end(JSON.stringify([row]));
      }
      if (table === "kuncipdf_activations") {
        const row = { id: nextActId++, ...body };
        db[table].push(row);
        res.writeHead(201);
        return res.end(JSON.stringify([row]));
      }
      if (table === "kuncipdf_logs") {
        const row = { id: nextLogId++, ...body };
        db[table].push(row);
        res.writeHead(201);
        return res.end(JSON.stringify([row]));
      }
      if (table === "kuncipdf_release") {
        db[table][0] = { ...db[table][0], ...body };
        res.writeHead(200);
        return res.end(JSON.stringify([db[table][0]]));
      }
    }
    if (req.method === "PATCH") {
      const matched = filterEq(db[table] || []);
      for (const row of matched) Object.assign(row, body);
      res.writeHead(200);
      return res.end(JSON.stringify(matched));
    }
    if (req.method === "DELETE") {
      const matched = filterEq(db[table] || []);
      db[table] = db[table].filter((r) => !matched.includes(r));
      res.writeHead(200);
      return res.end(JSON.stringify(matched));
    }
    res.writeHead(404);
    res.end("{}");
  });
});

await new Promise((resolve) => mockPostgrest.listen(0, "127.0.0.1", resolve));
const pgPort = mockPostgrest.address().port;

try {
  const sb = new SupabaseLicenseStore({
    url: `http://127.0.0.1:${pgPort}`,
    serviceRoleKey: "test-service-role-secret",
  });

  const created = await sb.createLicense({
    licenseKey: "KPDF-PRO-SUPA-0001",
    customer: "PT Supabase Aman",
    tier: "pro",
    seats: 2,
  });
  assert.equal(created.licenseKey, "KPDF-PRO-SUPA-0001");

  await sb.upsertActivation("KPDF-PRO-SUPA-0001", null, {
    hwidDisplay: "KPDF-1111-2222-3333",
    hwidComponents: ["A", "B", "C"],
    appVersion: "1.0.0",
  });
  const loaded = await sb.findByKey("KPDF-PRO-SUPA-0001");
  assert.equal(loaded.activations.length, 1);

  await sb.upsertActivation("KPDF-PRO-SUPA-0001", loaded.activations[0].id, {
    hwidDisplay: "KPDF-1111-2222-3333",
    hwidComponents: ["A", "B", "D"],
    appVersion: "1.0.1",
  });
  const reloaded = await sb.findByKey("KPDF-PRO-SUPA-0001");
  assert.equal(reloaded.activations.length, 1);
  assert.equal(reloaded.activations[0].appVersion, "1.0.1");

  await sb.resetActivations("KPDF-PRO-SUPA-0001");
  assert.equal((await sb.findByKey("KPDF-PRO-SUPA-0001")).activations.length, 0);

  const rel = await sb.updateRelease({
    version: "1.1.0",
    downloadUrl: "https://pdf.idasyari.web.id/downloads/kuncipdf.exe",
    isInstaller: false,
  });
  assert.equal(rel.version, "1.1.0");

  await sb.appendLog({ event: "activated", licenseKey: "KPDF-PRO-SUPA-0001" });
  assert.equal((await sb.listLogs(10)).length, 1);

  assert.equal(await sb.deleteLicense("KPDF-PRO-SUPA-0001"), true);
  assert.equal(await sb.findByKey("KPDF-PRO-SUPA-0001"), null);

  console.log("PART 2 PASSED: SupabaseLicenseStore REST CRUD + Activations + Release + Logs");
} finally {
  mockPostgrest.close();
}
