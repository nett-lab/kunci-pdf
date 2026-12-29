import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const isWin = process.platform === "win32";
const pathSep = isWin ? ";" : ":";
const cargoExe = isWin ? "cargo.exe" : "cargo";

function findCargoDir(currentPath) {
  const dirs = (currentPath || "").split(pathSep).filter(Boolean);
  for (const dir of dirs) {
    if (fs.existsSync(path.join(dir, cargoExe))) {
      return dir;
    }
  }
  const defaultCargoBin = path.join(os.homedir(), ".cargo", "bin");
  if (fs.existsSync(path.join(defaultCargoBin, cargoExe))) {
    return defaultCargoBin;
  }
  return null;
}

const env = { ...process.env };
const pathKey =
  Object.keys(env).find((k) => k.toLowerCase() === "path") || "PATH";
const currentPath = env[pathKey] || "";

const cargoDir = findCargoDir(currentPath);
if (!cargoDir) {
  console.error(
    "[KunciPDF] Rust/Cargo tidak ditemukan di PATH maupun di ~/.cargo/bin.\n" +
      "Instal Rust terlebih dahulu dari https://rustup.rs lalu coba ulangi perintah ini."
  );
  process.exit(1);
}

const pathParts = currentPath.split(pathSep).filter(Boolean);
if (!pathParts.some((p) => p.toLowerCase() === cargoDir.toLowerCase())) {
  env[pathKey] = `${cargoDir}${pathSep}${currentPath}`;
}

const tauriCliEntry = path.resolve(
  "node_modules",
  "@tauri-apps",
  "cli",
  "tauri.js"
);

if (!fs.existsSync(tauriCliEntry)) {
  console.error(
    "[KunciPDF] @tauri-apps/cli belum terinstal. Jalankan 'npm install' terlebih dahulu."
  );
  process.exit(1);
}

const args = [tauriCliEntry, ...process.argv.slice(2)];
const child = spawn(process.execPath, args, {
  stdio: "inherit",
  env,
  shell: false,
});

child.on("exit", (code) => {
  process.exit(code ?? 1);
});
