import crypto from "node:crypto";

const SESSION_COOKIE = "kpdf_admin_sess";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export class AdminAuth {
  constructor({ adminPassword, sessionSecret, secureCookies = true }) {
    if (!adminPassword || adminPassword.length < 10) {
      throw new Error(
        "ADMIN_PASSWORD wajib diisi minimal 10 karakter di environment/.env."
      );
    }
    this.adminPasswordBuf = Buffer.from(adminPassword, "utf8");
    this.secret = sessionSecret
      ? Buffer.from(sessionSecret, "utf8")
      : crypto.randomBytes(32);
    this.secureCookies = secureCookies;
  }

  verifyPassword(candidate) {
    if (typeof candidate !== "string") return false;
    const candHash = crypto.createHash("sha256").update(candidate, "utf8").digest();
    const expectedHash = crypto
      .createHash("sha256")
      .update(this.adminPasswordBuf)
      .digest();
    return crypto.timingSafeEqual(candHash, expectedHash);
  }

  issueSessionCookie() {
    const payload = Buffer.from(
      JSON.stringify({
        exp: Date.now() + SESSION_TTL_MS,
        nonce: crypto.randomBytes(12).toString("hex"),
      }),
      "utf8"
    ).toString("base64url");

    const sig = crypto
      .createHmac("sha256", this.secret)
      .update(payload)
      .digest("base64url");

    const flags = [
      `${SESSION_COOKIE}=${payload}.${sig}`,
      "Path=/",
      "HttpOnly",
      "SameSite=Strict",
      `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    ];
    if (this.secureCookies) flags.push("Secure");
    return flags.join("; ");
  }

  clearSessionCookie() {
    const flags = [
      `${SESSION_COOKIE}=`,
      "Path=/",
      "HttpOnly",
      "SameSite=Strict",
      "Max-Age=0",
    ];
    if (this.secureCookies) flags.push("Secure");
    return flags.join("; ");
  }

  isAuthenticated(req) {
    const rawCookie = req.headers.cookie || "";
    const parts = rawCookie.split(";").map((s) => s.trim());
    const found = parts.find((p) => p.startsWith(`${SESSION_COOKIE}=`));
    if (!found) return false;

    const token = found.slice(SESSION_COOKIE.length + 1);
    const [payload, sig] = token.split(".");
    if (!payload || !sig) return false;

    const expectedSig = crypto
      .createHmac("sha256", this.secret)
      .update(payload)
      .digest("base64url");

    const a = Buffer.from(sig, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return false;
    }

    try {
      const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
      return typeof parsed.exp === "number" && parsed.exp > Date.now();
    } catch {
      return false;
    }
  }
}

export class RateLimiter {
  constructor({ windowMs = 60_000, max = 30 }) {
    this.windowMs = windowMs;
    this.max = max;
    this.buckets = new Map();
  }

  allow(key) {
    const now = Date.now();
    const bucket = this.buckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      this.buckets.set(key, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    bucket.count += 1;
    return bucket.count <= this.max;
  }
}
