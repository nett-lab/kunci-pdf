async function loadSiteInfo() {
  const verEl = document.getElementById("release-version");
  const notesEl = document.getElementById("release-notes");
  const metaEl = document.getElementById("release-meta");
  const dlBtn = document.getElementById("download-btn");
  const statusEl = document.getElementById("server-status");

  try {
    const [relRes, healthRes] = await Promise.all([
      fetch("/latest.json"),
      fetch("/v1/health"),
    ]);

    if (relRes.ok) {
      const rel = await relRes.json();
      verEl.textContent = `v${rel.version || "1.0.0"}`;
      notesEl.textContent =
        rel.releaseNotes || "Rilis stabil KunciPDF untuk Windows 64-bit.";
      const parts = [];
      if (rel.fileName) parts.push(`File: ${rel.fileName}`);
      if (rel.sizeBytes) {
        const mb = (rel.sizeBytes / (1024 * 1024)).toFixed(2);
        parts.push(`Ukuran: ${mb} MB`);
      }
      metaEl.textContent = parts.join(" • ");

      if (rel.downloadUrl) {
        dlBtn.href = rel.downloadUrl;
        dlBtn.textContent = `Unduh KunciPDF v${rel.version} (.exe)`;
      } else {
        dlBtn.href = "https://github.com/nett-lab/kunci-pdf/releases/latest";
        dlBtn.target = "_blank";
        dlBtn.rel = "noopener noreferrer";
        dlBtn.textContent = `Unduh KunciPDF v${rel.version} (GitHub Releases)`;
      }
    }

    if (healthRes.ok) {
      statusEl.textContent = "Aktif (Siap menerima aktivasi Ed25519)";
    } else {
      statusEl.textContent = "Gangguan sementara";
    }
  } catch {
    verEl.textContent = "v1.0.0";
    notesEl.textContent = "Tidak dapat memuat info rilis saat ini.";
    statusEl.textContent = "Tidak dapat memeriksa status";
  }
}

void loadSiteInfo();
