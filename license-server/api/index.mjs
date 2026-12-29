import { createRequestHandler, createRuntimeFromEnv } from "../lib/app.mjs";

let cachedHandler = null;

function getHandler() {
  if (!cachedHandler) {
    const runtime = createRuntimeFromEnv();
    cachedHandler = createRequestHandler(runtime);
  }
  return cachedHandler;
}

export default async function handler(req, res) {
  try {
    const fn = getHandler();
    await fn(req, res);
  } catch (err) {
    console.error("[Vercel Handler Init Error]", err);
    res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
    res.end(
      JSON.stringify({
        error:
          "Konfigurasi server belum lengkap. Periksa Environment Variables di dashboard Vercel.",
      })
    );
  }
}
