import crypto from "node:crypto";
import fs from "node:fs";

// RFC 8410 PKCS#8 DER header for a 32-byte raw Ed25519 private key seed
const ED25519_PKCS8_PREFIX = Buffer.from(
  "302e020100300506032b657004220420",
  "hex"
);

// RFC 8410 SPKI DER header for a 32-byte raw Ed25519 public key
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

function decodeHex32(raw) {
  const clean = raw
    .replace(/^\uFEFF/, "")
    .replace(/\s+/g, "")
    .trim();
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) {
    throw new Error(
      `Kunci privat Ed25519 harus berupa 64 karakter hex (32 byte), ditemukan ${clean.length} karakter.`
    );
  }
  return Buffer.from(clean, "hex");
}

export function loadSigningKey({ keyHex, keyPath }) {
  let rawHex = keyHex?.trim();
  if (!rawHex && keyPath) {
    if (!fs.existsSync(keyPath)) {
      throw new Error(`File kunci privat tidak ditemukan: ${keyPath}`);
    }
    rawHex = fs.readFileSync(keyPath, "utf8");
  }
  if (!rawHex) {
    throw new Error(
      "Kunci privat Ed25519 belum dikonfigurasi. Atur VENDOR_PRIVATE_KEY_HEX atau VENDOR_PRIVATE_KEY_PATH di .env."
    );
  }

  const seed = decodeHex32(rawHex);
  const pkcs8Der = Buffer.concat([ED25519_PKCS8_PREFIX, seed]);
  const privateKey = crypto.createPrivateKey({
    key: pkcs8Der,
    format: "der",
    type: "pkcs8",
  });
  const publicKey = crypto.createPublicKey(privateKey);
  const spkiDer = publicKey.export({ format: "der", type: "spki" });
  const rawPub = spkiDer.subarray(spkiDer.length - 32);

  return {
    privateKey,
    publicKey,
    publicKeyHex: rawPub.toString("hex"),
  };
}

export function base64UrlEncode(buf) {
  return Buffer.from(buf)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

/**
 * Sign a LicensePayload into the exact `.lic` token format expected by KunciPDF:
 * `base64url(payload_json).base64url(ed25519_sig)`
 */
export function signLicensePayload(payload, privateKey) {
  const jsonBuf = Buffer.from(JSON.stringify(payload), "utf8");
  const sigBuf = crypto.sign(null, jsonBuf, privateKey);
  return `${base64UrlEncode(jsonBuf)}.${base64UrlEncode(sigBuf)}`;
}

/**
 * Verify a `.lic` token against a 32-byte raw public key hex (used in tests/health checks).
 */
export function verifyLicenseTokenWithPubHex(token, pubHex) {
  const [payloadB64, sigB64] = String(token).trim().split(".");
  if (!payloadB64 || !sigB64) return null;
  const payloadBuf = Buffer.from(
    payloadB64.replace(/-/g, "+").replace(/_/g, "/"),
    "base64"
  );
  const sigBuf = Buffer.from(
    sigB64.replace(/-/g, "+").replace(/_/g, "/"),
    "base64"
  );
  const rawPub = decodeHex32(pubHex);
  const pubKey = crypto.createPublicKey({
    key: Buffer.concat([ED25519_SPKI_PREFIX, rawPub]),
    format: "der",
    type: "spki",
  });
  const ok = crypto.verify(null, payloadBuf, pubKey, sigBuf);
  if (!ok) return null;
  return JSON.parse(payloadBuf.toString("utf8"));
}

/**
 * 2-of-3 hardware component matching identical to Rust `hwid_matches`.
 */
export function hwidMatches(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length < 3 || b.length < 3) {
    return false;
  }
  let hits = 0;
  for (let i = 0; i < 3; i += 1) {
    if (a[i] === b[i]) hits += 1;
  }
  return hits >= 2;
}

/**
 * Generate a readable, high-entropy License Key:
 * e.g. `KPDF-PRO-7H4K-9M2P-X5Q8`
 */
const KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateLicenseKey(tier) {
  const prefix = tier === "business" ? "KPDF-BIZ" : "KPDF-PRO";
  const group = () => {
    const bytes = crypto.randomBytes(4);
    let out = "";
    for (let i = 0; i < 4; i += 1) {
      out += KEY_ALPHABET[bytes[i] % KEY_ALPHABET.length];
    }
    return out;
  };
  return `${prefix}-${group()}-${group()}-${group()}`;
}
