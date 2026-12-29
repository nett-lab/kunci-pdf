import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequestHandler, createRuntimeFromEnv } from "./lib/app.mjs";

export function createAppServer() {
  const runtime = createRuntimeFromEnv();
  const handler = createRequestHandler(runtime);
  return { server: http.createServer(handler), runtime };
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { server, runtime } = createAppServer();
  const port = Number(process.env.PORT || 3080);
  const host = process.env.HOST || "0.0.0.0";

  server.listen(port, host, () => {
    console.log(`KunciPDF License Server berjalan di http://${host}:${port}`);
    console.log(`Storage backend: ${runtime.store.backendName}`);
    console.log(`Domain publik:   ${runtime.publicDomain}`);
    console.log(`Aktivasi API:    ${runtime.publicDomain}/v1/activations`);
    console.log(`Portal Admin:    ${runtime.publicDomain}/admin`);
    console.log(`Public Key Hex:  ${runtime.signing.publicKeyHex}`);
  });
}
