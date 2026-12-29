import React, { useEffect, useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  Cpu,
  Sun,
  Moon,
  Monitor,
  KeyRound,
  Copy,
  Check,
  Download,
  Upload,
  ShieldCheck,
  FolderOpen,
  Trash2,
  HelpCircle,
  RefreshCw,
  BookOpen,
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { StatusChip } from "@/components/ui/StatusChip";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { useAppStore } from "@/stores/appStore";
import { ipc, parseAppError } from "@/lib/ipc/commands";
import { formatTimestamp } from "@/lib/format";
import type { AppError, ThemePreference } from "@/lib/ipc/types";
import clsx from "clsx";

export const SettingsLicenseView: React.FC = () => {
  const settings = useAppStore((s) => s.settings);
  const license = useAppStore((s) => s.license);
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const refreshSettings = useAppStore((s) => s.refreshSettings);
  const refreshLicense = useAppStore((s) => s.refreshLicense);
  const pushToast = useAppStore((s) => s.pushToast);
  const openHelp = useAppStore((s) => s.openHelp);
  const checkUpdates = useAppStore((s) => s.checkUpdates);
  const checkingUpdates = useAppStore((s) => s.checkingUpdates);
  const updateInfo = useAppStore((s) => s.updateInfo);
  const openUpdateModal = useAppStore((s) => s.openUpdateModal);

  const [threads, setThreads] = useState(settings?.cpuThreads ?? 4);
  const [savingPerf, setSavingPerf] = useState(false);

  const [updateSource, setUpdateSource] = useState(settings?.updateSource ?? "");
  const [autoCheckUpdates, setAutoCheckUpdates] = useState(
    settings?.autoCheckUpdates ?? true
  );
  const [savingUpdateCfg, setSavingUpdateCfg] = useState(false);

  const [licenseKey, setLicenseKey] = useState("");
  const [endpointUrl, setEndpointUrl] = useState("");
  const [showEndpoint, setShowEndpoint] = useState(false);
  const [activating, setActivating] = useState(false);
  const [copiedHwid, setCopiedHwid] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  useEffect(() => {
    if (settings) {
      setThreads(settings.cpuThreads);
      setUpdateSource(settings.updateSource);
      setAutoCheckUpdates(settings.autoCheckUpdates);
    }
  }, [settings]);

  const handleSaveThreads = async () => {
    setSavingPerf(true);
    setError(null);
    try {
      await ipc.updateSettings(threads, theme);
      await refreshSettings();
      pushToast({
        tone: "success",
        title: "Pengaturan performa disimpan",
        description: `KunciPDF akan menggunakan maksimal ${threads} thread CPU saat memproses batch.`,
      });
    } catch (err) {
      setError(parseAppError(err));
    } finally {
      setSavingPerf(false);
    }
  };

  const handleSaveUpdateConfig = async () => {
    setSavingUpdateCfg(true);
    setError(null);
    try {
      await ipc.updateUpdaterSettings(updateSource.trim(), autoCheckUpdates);
      await refreshSettings();
      pushToast({
        tone: "success",
        title: "Pengaturan pembaruan disimpan",
        description: updateSource.trim()
          ? `Sumber pembaruan: ${updateSource.trim()}`
          : "Sumber pembaruan dikosongkan (aplikasi 100% offline tanpa cek update).",
      });
    } catch (err) {
      setError(parseAppError(err));
    } finally {
      setSavingUpdateCfg(false);
    }
  };

  const handleManualCheckUpdate = async () => {
    setError(null);
    if (updateSource.trim() !== (settings?.updateSource ?? "")) {
      await ipc.updateUpdaterSettings(updateSource.trim(), autoCheckUpdates).catch(() => {});
      await refreshSettings();
    }
    await checkUpdates({ silent: false, sourceOverride: updateSource.trim() });
  };

  const handleCopyHwid = async () => {
    if (!license?.hwidDisplay) return;
    try {
      await navigator.clipboard.writeText(license.hwidDisplay);
      setCopiedHwid(true);
      window.setTimeout(() => setCopiedHwid(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleActivateOnline = async () => {
    setError(null);
    if (!licenseKey.trim()) {
      setError({
        code: "KEY_EMPTY",
        message: "Masukkan License Key terlebih dahulu.",
        suggestion: "Masukkan License Key resmi beserta URL server aktivasi perusahaan.",
      });
      return;
    }
    setActivating(true);
    try {
      await ipc.activateLicenseOnline(
        licenseKey.trim(),
        endpointUrl.trim() || null
      );
      await refreshLicense();
      setLicenseKey("");
      pushToast({
        tone: "success",
        title: "Aktivasi lisensi berhasil",
        description:
          "Lisensi terikat ke perangkat ini dan disimpan terenkripsi via Windows DPAPI.",
      });
    } catch (err) {
      setError(parseAppError(err));
    } finally {
      setActivating(false);
    }
  };

  const handleExportReq = async () => {
    setError(null);
    const outPath = await save({
      title: "Simpan File Permintaan Aktivasi Offline (.req)",
      defaultPath: `KunciPDF_Request_${license?.hwidDisplay ?? "HWID"}.req`,
      filters: [{ name: "KunciPDF Request File", extensions: ["req"] }],
    });
    if (!outPath) return;
    try {
      const hwid = await ipc.exportLicenseRequest(outPath);
      pushToast({
        tone: "success",
        title: "File .req berhasil dibuat",
        description: `HWID ${hwid} diekspor. Kirim file ini ke penyedia lisensi untuk mendapatkan file .lic.`,
      });
    } catch (err) {
      setError(parseAppError(err));
    }
  };

  const handleImportLic = async () => {
    setError(null);
    const selected = await open({
      multiple: false,
      title: "Pilih File Lisensi KunciPDF (.lic)",
      filters: [{ name: "KunciPDF License File", extensions: ["lic"] }],
    });
    if (!selected || Array.isArray(selected)) return;
    setActivating(true);
    try {
      await ipc.importLicenseFile(selected);
      await refreshLicense();
      pushToast({
        tone: "success",
        title: "Aktivasi offline berhasil",
        description:
          "Tanda tangan Ed25519 terverifikasi dan lisensi aktif secara permanen di perangkat ini.",
      });
    } catch (err) {
      setError(parseAppError(err));
    } finally {
      setActivating(false);
    }
  };

  const handleDeactivate = async () => {
    setError(null);
    try {
      await ipc.deactivateLicense();
      await refreshLicense();
      pushToast({
        tone: "info",
        title: "Lisensi dilepas dari perangkat ini",
        description: "Aplikasi kembali ke Mode Trial (maks. 20 file per proses).",
      });
    } catch (err) {
      setError(parseAppError(err));
    }
  };

  const themeOptions: { id: ThemePreference; label: string; icon: React.ReactNode }[] = [
    { id: "system", label: "Ikuti Windows", icon: <Monitor className="w-4 h-4" /> },
    { id: "light", label: "Mode Terang", icon: <Sun className="w-4 h-4" /> },
    { id: "dark", label: "Mode Gelap", icon: <Moon className="w-4 h-4" /> },
  ];

  return (
    <div className="flex flex-col h-full min-h-0">
      <header className="px-6 py-3.5 bg-surface border-b border-border flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-base font-semibold text-ink-primary">
            Pengaturan, Pembaruan & Lisensi
          </h1>
          <p className="text-xs text-ink-muted">
            Atur performa multi-threading, tema tampilan, pembaruan aplikasi (.exe), dan aktivasi lisensi perangkat.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            icon={<BookOpen className="w-3.5 h-3.5" />}
            onClick={() => openHelp("license")}
          >
            Panduan Pembuatan Lisensi
          </Button>
          <Button
            variant="ghost"
            size="sm"
            icon={<HelpCircle className="w-4 h-4" />}
            onClick={() => openHelp("context")}
          >
            Panduan
          </Button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-5 space-y-4 max-w-5xl">
        <ErrorBanner error={error} onDismiss={() => setError(null)} />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Performance & Storage */}
          <Card
            title="Performa & Penyimpanan Lokal"
            subtitle="KunciPDF memproses seluruh dokumen 100% lokal tanpa telemetri."
          >
            <div className="space-y-4 text-xs">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-medium text-ink-primary flex items-center gap-1.5">
                    <Cpu className="w-4 h-4 text-accent" />
                    Batas Thread CPU Paralel
                  </span>
                  <span className="font-semibold tabular-nums text-accent">
                    {threads} / {settings?.maxCpuThreads ?? 4} thread
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={settings?.maxCpuThreads ?? 8}
                  value={threads}
                  onChange={(e) => setThreads(Number(e.target.value))}
                  className="w-full accent-accent"
                />
                <p className="text-ink-muted mt-1">
                  Nilai lebih tinggi mempercepat enkripsi ribuan file. Kurangi jika ingin komputer tetap ringan untuk pekerjaan lain.
                </p>
                <div className="mt-2.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={savingPerf}
                    onClick={handleSaveThreads}
                  >
                    Simpan Batas Thread
                  </Button>
                </div>
              </div>

              <div className="pt-3 border-t border-border space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-ink-secondary font-medium">Folder Data Lokal</span>
                  <StatusChip tone="neutral">
                    {settings?.isPortable ? "Mode Portable" : "Mode Terinstal"}
                  </StatusChip>
                </div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 px-2.5 py-1.5 rounded bg-subtle text-[11px] truncate text-ink-primary">
                    {settings?.dataDir ?? "-"}
                  </code>
                  {settings?.dataDir && (
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={<FolderOpen className="w-3.5 h-3.5" />}
                      onClick={() => void ipc.openFolderInExplorer(settings.dataDir)}
                    >
                      Buka
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </Card>

          {/* Theme */}
          <Card
            title="Tampilan & Tema"
            subtitle="Pilih tema yang nyaman untuk lingkungan kerja Anda."
          >
            <div className="grid grid-cols-3 gap-2.5">
              {themeOptions.map((opt) => {
                const active = theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void setTheme(opt.id)}
                    className={clsx(
                      "flex flex-col items-center justify-center gap-2 p-4 rounded-lg border text-xs font-medium transition-colors",
                      active
                        ? "bg-accent-soft border-accent text-accent"
                        : "bg-surface border-border-strong text-ink-secondary hover:bg-subtle"
                    )}
                  >
                    {opt.icon}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-ink-muted mt-4">
              Semua elemen warna pada Mode Terang dan Mode Gelap memenuhi standar kontras WCAG AA agar nyaman dibaca pada layar laptop 13 inci hingga monitor lebar.
            </p>
          </Card>
        </div>

        {/* Auto-Update Card */}
        <Card
          title="Pembaruan Aplikasi Otomatis (.exe)"
          subtitle="Unduh file .exe terbaru dari GitHub Releases atau manifest HTTPS dan timpa secara aman tanpa menghapus database atau lisensi."
          actions={
            <StatusChip tone="accent">
              Versi Aktif: v{settings?.appVersion ?? "1.0.0"}
            </StatusChip>
          }
        >
          <div className="space-y-3.5 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-2.5 items-end">
              <div>
                <label
                  htmlFor="update-source"
                  className="block font-medium text-ink-secondary mb-1"
                >
                  Repositori GitHub (format <code className="font-mono">owner/repo</code>) atau URL Manifest JSON
                </label>
                <input
                  id="update-source"
                  type="text"
                  value={updateSource}
                  onChange={(e) => setUpdateSource(e.target.value)}
                  placeholder="Default: nett-lab/kunci-pdf (atau https://pdf.idasyari.web.id/latest.json)"
                  className="w-full h-9 px-3 rounded-md bg-surface border border-border-strong font-mono text-xs text-ink-primary focus:border-accent focus:outline-none"
                />
              </div>
              <Button
                variant="secondary"
                loading={savingUpdateCfg}
                onClick={handleSaveUpdateConfig}
              >
                Simpan Sumber
              </Button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-ink-primary cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoCheckUpdates}
                  onChange={(e) => setAutoCheckUpdates(e.target.checked)}
                  className="w-4 h-4 rounded border-border-strong text-accent"
                />
                <span>Periksa pembaruan otomatis saat aplikasi dibuka (jika sumber diisi)</span>
              </label>

              <div className="flex items-center gap-2">
                {updateInfo?.updateAvailable && (
                  <Button
                    variant="primary"
                    size="sm"
                    icon={<Download className="w-3.5 h-3.5" />}
                    onClick={openUpdateModal}
                  >
                    Pasang v{updateInfo.latestVersion}
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<RefreshCw className="w-3.5 h-3.5" />}
                  loading={checkingUpdates}
                  onClick={handleManualCheckUpdate}
                >
                  Periksa Pembaruan Sekarang
                </Button>
              </div>
            </div>

            <p className="text-[11px] text-ink-muted">
              Kosongkan kolom sumber pembaruan jika komputer harus beroperasi 100% air-gapped tanpa permintaan jaringan sama sekali. File .exe baru diverifikasi header PE & checksum SHA-256 sebelum menggantikan binary lama.
            </p>
          </div>
        </Card>

        {/* License Status & Activation */}
        <Card
          title="Status Lisensi & Aktivasi Perangkat"
          subtitle="Lisensi terikat pada Hardware ID (HWID) komputer ini dan diverifikasi dengan tanda tangan digital Ed25519 (Public Key only)."
          actions={
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                icon={<BookOpen className="w-3.5 h-3.5" />}
                onClick={() => openHelp("license")}
              >
                Cara Buat Lisensi
              </Button>
              {license?.active && (
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Trash2 className="w-3.5 h-3.5" />}
                  onClick={handleDeactivate}
                >
                  Lepas Lisensi
                </Button>
              )}
            </div>
          }
        >
          <div className="space-y-5">
            {/* Current Status Summary */}
            <div className="p-4 rounded-lg bg-subtle/60 border border-border flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <ShieldCheck
                  className={clsx(
                    "w-6 h-6 shrink-0 mt-0.5",
                    license?.active ? "text-status-success" : "text-status-warning"
                  )}
                />
                <div className="text-xs space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-ink-primary">
                      {license?.tier === "business"
                        ? "KunciPDF Business"
                        : license?.tier === "pro"
                          ? "KunciPDF Pro"
                          : "Mode Trial (Gratis)"}
                    </span>
                    <StatusChip tone={license?.active ? "ready" : "warning"}>
                      {license?.active ? "Aktif" : "Maks. 20 File / Proses"}
                    </StatusChip>
                  </div>
                  <p className="text-ink-secondary">{license?.statusMessage}</p>
                  {license?.active && (
                    <p className="text-ink-muted">
                      ID Lisensi: <span className="font-mono">{license.licenseId}</span>
                      {license.issuedAt && ` • Terbit: ${formatTimestamp(license.issuedAt)}`}
                      {license.expiresAt
                        ? ` • Berlaku s/d: ${formatTimestamp(license.expiresAt)}`
                        : " • Lisensi Permanen"}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 bg-surface px-3 py-2 rounded-md border border-border">
                <div className="text-right">
                  <div className="text-[10px] uppercase tracking-wider text-ink-muted">
                    Hardware ID (HWID)
                  </div>
                  <div className="font-mono text-xs font-semibold text-ink-primary">
                    {license?.hwidDisplay ?? "-"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyHwid}
                  aria-label="Salin Hardware ID"
                  className="p-1.5 rounded hover:bg-subtle text-ink-secondary hover:text-ink-primary"
                >
                  {copiedHwid ? (
                    <Check className="w-4 h-4 text-status-success" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Activation methods */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Online Activation */}
              <div className="p-4 rounded-lg border border-border space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
                  <KeyRound className="w-4 h-4 text-accent" />
                  <span>Aktivasi Online (Instan)</span>
                </div>
                <p className="text-xs text-ink-secondary">
                  Terhubung ke server resmi <code className="font-mono">pdf.idasyari.web.id</code> melalui HTTPS. Hanya mengirim License Key dan hash HWID saat tombol ditekan; tidak ada data dokumen yang dikirim.
                </p>
                <input
                  type="text"
                  value={licenseKey}
                  onChange={(e) => setLicenseKey(e.target.value)}
                  placeholder="Contoh: KPDF-PRO-XXXX-XXXX-XXXX"
                  className="w-full h-9 px-3 rounded-md bg-surface border border-border-strong font-mono text-xs text-ink-primary focus:border-accent focus:outline-none"
                />

                <div>
                  <button
                    type="button"
                    onClick={() => setShowEndpoint((v) => !v)}
                    className="text-[11px] text-accent hover:underline"
                  >
                    {showEndpoint
                      ? "Sembunyikan URL server aktivasi kustom"
                      : "Ubah URL server aktivasi (default: pdf.idasyari.web.id)"}
                  </button>
                  {showEndpoint && (
                    <input
                      type="url"
                      value={endpointUrl}
                      onChange={(e) => setEndpointUrl(e.target.value)}
                      placeholder="https://pdf.idasyari.web.id/v1/activations"
                      className="mt-1.5 w-full h-8 px-2.5 rounded-md bg-surface border border-border-strong text-xs text-ink-primary"
                    />
                  )}
                </div>

                <Button
                  variant="primary"
                  loading={activating}
                  onClick={handleActivateOnline}
                >
                  Aktifkan Online
                </Button>
              </div>

              {/* Offline Air-Gapped Activation */}
              <div className="p-4 rounded-lg border border-border space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
                  <ShieldCheck className="w-4 h-4 text-accent" />
                  <span>Aktivasi Offline (Air-Gapped, Direkomendasikan)</span>
                </div>
                <p className="text-xs text-ink-secondary">
                  Bekerja 100% tanpa internet. Ekspor file permintaan{" "}
                  <code className="font-mono">.req</code>, tanda tangani di komputer vendor dengan{" "}
                  <code className="font-mono">license-signer</code>, lalu impor file{" "}
                  <code className="font-mono">.lic</code>.
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    variant="secondary"
                    icon={<Download className="w-4 h-4" />}
                    onClick={handleExportReq}
                  >
                    1. Ekspor File .req (HWID)
                  </Button>
                  <Button
                    variant="primary"
                    icon={<Upload className="w-4 h-4" />}
                    loading={activating}
                    onClick={handleImportLic}
                  >
                    2. Impor File .lic
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
};
