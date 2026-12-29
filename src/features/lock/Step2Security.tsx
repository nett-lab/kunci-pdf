import React, { useEffect, useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  FileSpreadsheet,
  KeyRound,
  Shuffle,
  FolderOpen,
  Download,
  Upload,
  CheckCircle2,
  AlertTriangle,
  BookmarkPlus,
  SlidersHorizontal,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { StrengthMeter } from "@/components/ui/StrengthMeter";
import { Dialog } from "@/components/ui/Dialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { useLockStore } from "@/stores/lockStore";
import { useAppStore } from "@/stores/appStore";
import { ipc, parseAppError } from "@/lib/ipc/commands";
import { formatNumber, previewOutputName } from "@/lib/format";
import type {
  AppError,
  ConflictPolicy,
  ExcelColumnMapping,
  MatchMode,
  PasswordMode,
  PasswordStrengthResult,
  PrintRestriction,
} from "@/lib/ipc/types";
import clsx from "clsx";

interface Step2SecurityProps {
  onBack: () => void;
  onSimulate: () => void;
}

export const Step2Security: React.FC<Step2SecurityProps> = ({
  onBack,
  onSimulate,
}) => {
  const {
    files,
    passwordMode,
    excelPreview,
    matchMode,
    generatedSummary,
    algorithm,
    permissions,
    output,
    autoVerify,
    simulating,
    setPasswordMode,
    setGlobalPasswordSet,
    setExcelPreview,
    setMatchMode,
    setGeneratedSummary,
    setAlgorithm,
    setPermissions,
    setOutput,
    setAutoVerify,
    toPresetConfig,
  } = useLockStore();

  const pushToast = useAppStore((s) => s.pushToast);

  // Ephemeral local password inputs (cleared after pushing to Rust vault)
  const [globalPw, setGlobalPw] = useState("");
  const [globalPwConfirm, setGlobalPwConfirm] = useState("");
  const [ownerPw, setOwnerPw] = useState("");
  const [strength, setStrength] = useState<PasswordStrengthResult | null>(null);

  // Smart Password Builder state
  const [genLength, setGenLength] = useState(10);
  const [genSymbols, setGenSymbols] = useState(false);
  const [vaultPw, setVaultPw] = useState("");
  const [vaultStrength, setVaultStrength] = useState<PasswordStrengthResult | null>(null);
  const [generating, setGenerating] = useState(false);

  // Excel column mapping modal
  const [mappingOpen, setMappingOpen] = useState(false);
  const [colMap, setColMap] = useState<ExcelColumnMapping>({
    fileCol: 0,
    folderCol: null,
    userPwCol: 1,
    ownerPwCol: null,
  });
  const [selectedSheet, setSelectedSheet] = useState<string>("");
  const [busyExcel, setBusyExcel] = useState(false);

  // Save Preset dialog
  const [presetOpen, setPresetOpen] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [presetDesc, setPresetDesc] = useState("");
  const [savingPreset, setSavingPreset] = useState(false);

  // Advanced toggle
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  // Evaluate global password strength via Rust zxcvbn
  useEffect(() => {
    const timer = window.setTimeout(() => {
      ipc
        .evaluatePasswordStrength(globalPw)
        .then(setStrength)
        .catch(() => {});
    }, 120);
    return () => window.clearTimeout(timer);
  }, [globalPw]);

  useEffect(() => {
    if (!vaultPw) {
      setVaultStrength(null);
      return;
    }
    const timer = window.setTimeout(() => {
      ipc
        .evaluatePasswordStrength(vaultPw)
        .then(setVaultStrength)
        .catch(() => {});
    }, 120);
    return () => window.clearTimeout(timer);
  }, [vaultPw]);

  const handleGenerateTemplate = async () => {
    setError(null);
    const outPath = await save({
      title: "Simpan Template Excel KunciPDF",
      defaultPath: "Template_Password_KunciPDF.xlsx",
      filters: [{ name: "Excel Workbook", extensions: ["xlsx"] }],
    });
    if (!outPath) return;
    setBusyExcel(true);
    try {
      const count = await ipc.generateExcelTemplate(files, outPath);
      pushToast({
        tone: "success",
        title: "Template Excel berhasil dibuat",
        description: `${formatNumber(count)} nama file PDF telah diisi otomatis. Kolom password sudah diformat sebagai Teks.`,
      });
    } catch (err) {
      setError(parseAppError(err));
    } finally {
      setBusyExcel(false);
    }
  };

  const handleImportExcel = async () => {
    setError(null);
    const selected = await open({
      multiple: false,
      title: "Pilih File Excel atau CSV Pemetaan Password",
      filters: [{ name: "Excel / CSV", extensions: ["xlsx", "xls", "ods", "csv"] }],
    });
    if (!selected || Array.isArray(selected)) return;
    setBusyExcel(true);
    try {
      const preview = await ipc.importExcelMapping(selected);
      setExcelPreview(preview);
      setSelectedSheet(preview.activeSheet);
      setColMap({
        fileCol: preview.detectedFileCol ?? 0,
        folderCol: preview.detectedFolderCol,
        userPwCol: preview.detectedUserPwCol ?? 1,
        ownerPwCol: preview.detectedOwnerPwCol,
      });
      pushToast({
        tone: "success",
        title: "File Excel berhasil dibaca",
        description: `${formatNumber(preview.rowCount)} baris pemetaan dimuat aman ke memori lokal.`,
      });
    } catch (err) {
      setError(parseAppError(err));
    } finally {
      setBusyExcel(false);
    }
  };

  const handleApplyColumnMapping = async () => {
    if (!excelPreview) return;
    setBusyExcel(true);
    setError(null);
    try {
      const preview = await ipc.importExcelMapping(
        excelPreview.sourcePath,
        selectedSheet || null,
        colMap
      );
      setExcelPreview(preview);
      setMappingOpen(false);
      pushToast({
        tone: "success",
        title: "Pemetaan kolom diperbarui",
        description: `${formatNumber(preview.rowCount)} baris siap dicocokkan.`,
      });
    } catch (err) {
      setError(parseAppError(err));
    } finally {
      setBusyExcel(false);
    }
  };

  const handleGenerateRandom = async (exportVault: boolean) => {
    setError(null);
    let vaultPath: string | null = null;
    if (exportVault) {
      if (!vaultPw.trim()) {
        setError({
          code: "VAULT_PASSWORD_REQUIRED",
          message: "Masukkan password pelindung untuk Master Password Excel.",
          suggestion:
            "File Master Password berisi seluruh password PDF hasil generator, sehingga wajib dilindungi password buka.",
        });
        return;
      }
      const chosen = await save({
        title: "Simpan Master Password Excel (Terenkripsi AES-256)",
        defaultPath: "Master_Password_Vault_KunciPDF.xlsx",
        filters: [{ name: "Excel Terenkripsi", extensions: ["xlsx"] }],
      });
      if (!chosen) return;
      vaultPath = chosen;
    }

    setGenerating(true);
    try {
      const summary = await ipc.generateRandomPasswords(
        files,
        genLength,
        genSymbols,
        ownerPw.trim() || null,
        vaultPath,
        exportVault ? vaultPw : null
      );
      setGeneratedSummary(summary);
      if (exportVault) setVaultPw("");
      pushToast({
        tone: "success",
        title: `${formatNumber(summary.count)} password acak dibuat`,
        description: summary.vaultSavedPath
          ? "Master Password Excel terenkripsi AES-256 berhasil disimpan."
          : "Password acak siap digunakan untuk simulasi.",
      });
    } catch (err) {
      setError(parseAppError(err));
    } finally {
      setGenerating(false);
    }
  };

  const handlePickOutputDir = async () => {
    const dir = await open({
      directory: true,
      multiple: false,
      title: "Pilih Folder Output Penyimpanan PDF",
    });
    if (dir && !Array.isArray(dir)) {
      setOutput({ outputDir: dir });
    }
  };

  const handleSavePreset = async () => {
    setSavingPreset(true);
    try {
      await ipc.savePreset(null, presetName, presetDesc, toPresetConfig());
      setPresetOpen(false);
      setPresetName("");
      setPresetDesc("");
      pushToast({
        tone: "success",
        title: "Preset berhasil disimpan",
        description: "Konfigurasi dapat dimuat ulang kapan saja dari menu Preset / Profil.",
      });
    } catch (err) {
      setError(parseAppError(err));
    } finally {
      setSavingPreset(false);
    }
  };

  const handleProceedToSimulation = async () => {
    setError(null);
    if (!output.outputDir.trim()) {
      setError({
        code: "OUTPUT_REQUIRED",
        message: "Folder output belum dipilih.",
        suggestion: "Pilih folder tujuan penyimpanan PDF hasil enkripsi.",
      });
      return;
    }

    if (passwordMode === "global") {
      if (!globalPw) {
        setError({
          code: "EMPTY_PASSWORD",
          message: "Password buka belum diisi.",
          suggestion: "Masukkan password yang akan digunakan untuk mengunci seluruh file PDF.",
        });
        return;
      }
      if (globalPwConfirm && globalPw !== globalPwConfirm) {
        setError({
          code: "PASSWORD_MISMATCH",
          message: "Konfirmasi password tidak cocok.",
          suggestion: "Pastikan kedua kolom password identik.",
        });
        return;
      }
      try {
        await ipc.setGlobalPasswords(globalPw, ownerPw.trim() || null);
        setGlobalPasswordSet(true);
        // Memory hygiene: wipe draft from JS state once delivered to Rust zeroized vault
        setGlobalPw("");
        setGlobalPwConfirm("");
      } catch (err) {
        setError(parseAppError(err));
        return;
      }
    } else if (passwordMode === "excel") {
      if (!excelPreview) {
        setError({
          code: "EXCEL_REQUIRED",
          message: "File Excel/CSV pemetaan password belum diimpor.",
          suggestion: "Klik 'Impor Excel / CSV' atau buat template terlebih dahulu.",
        });
        return;
      }
      if (ownerPw.trim()) {
        // Store optional fallback global owner password without wiping excel entries
        await ipc.setGlobalPasswords("", ownerPw.trim()).catch(() => {});
      }
    } else if (passwordMode === "generated") {
      if (!generatedSummary) {
        setError({
          code: "GENERATOR_REQUIRED",
          message: "Password acak belum dibuat.",
          suggestion: "Klik 'Buat Password & Simpan Master Excel' terlebih dahulu.",
        });
        return;
      }
    }

    onSimulate();
  };

  const sampleName = files[0]?.fileName ?? "SlipGaji_Budi.pdf";
  const modeOptions: { id: PasswordMode; label: string; desc: string; icon: React.ReactNode }[] = [
    {
      id: "global",
      label: "Satu Password untuk Semua",
      desc: "Satu password buka diterapkan ke seluruh file PDF.",
      icon: <KeyRound className="w-4 h-4" />,
    },
    {
      id: "excel",
      label: "Dinamis dari Excel / CSV",
      desc: "Password unik per file/karyawan dari pemetaan Excel.",
      icon: <FileSpreadsheet className="w-4 h-4" />,
    },
    {
      id: "generated",
      label: "Buat Password Acak Otomatis",
      desc: "Hasilkan password kuat per file + Master Vault Excel terenkripsi.",
      icon: <Shuffle className="w-4 h-4" />,
    },
  ];

  return (
    <div className="flex flex-col h-full min-h-0 gap-4">
      <div className="flex-1 overflow-y-auto pr-1 space-y-4">
        <ErrorBanner error={error} onDismiss={() => setError(null)} />

        {/* Password mode selector */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {modeOptions.map((opt) => {
            const active = passwordMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPasswordMode(opt.id)}
                className={clsx(
                  "text-left p-3.5 rounded-lg border transition-colors",
                  active
                    ? "bg-accent-soft/70 border-accent text-ink-primary"
                    : "bg-surface border-border hover:border-border-strong text-ink-secondary"
                )}
              >
                <div className="flex items-center gap-2 font-semibold text-sm text-ink-primary">
                  <span className={active ? "text-accent" : "text-ink-muted"}>
                    {opt.icon}
                  </span>
                  <span>{opt.label}</span>
                </div>
                <p className="text-xs text-ink-secondary mt-1">{opt.desc}</p>
              </button>
            );
          })}
        </div>

        {/* Two-column main settings */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Left: Password config per mode */}
          {passwordMode === "global" && (
            <Card
              title="Password Buka Dokumen (User Password)"
              subtitle="Password yang harus dimasukkan penerima saat membuka PDF."
            >
              <div className="space-y-3.5">
                <div>
                  <label
                    htmlFor="global-pw"
                    className="block text-xs font-medium text-ink-secondary mb-1.5"
                  >
                    Password Buka
                  </label>
                  <PasswordInput
                    id="global-pw"
                    value={globalPw}
                    onChange={setGlobalPw}
                    placeholder="Masukkan password (minimal 8 karakter)"
                  />
                </div>
                <StrengthMeter strength={strength} />
                <div>
                  <label
                    htmlFor="global-pw-confirm"
                    className="block text-xs font-medium text-ink-secondary mb-1.5"
                  >
                    Ulangi Password Buka (opsional)
                  </label>
                  <PasswordInput
                    id="global-pw-confirm"
                    value={globalPwConfirm}
                    onChange={setGlobalPwConfirm}
                    placeholder="Ketik ulang untuk memastikan tidak salah ketik"
                  />
                  {globalPwConfirm && globalPw !== globalPwConfirm && (
                    <p className="text-xs text-status-danger mt-1">
                      Konfirmasi password belum cocok.
                    </p>
                  )}
                </div>
              </div>
            </Card>
          )}

          {passwordMode === "excel" && (
            <Card
              title="Pemetaan Password dari Excel / CSV"
              subtitle="Buat template otomatis dari daftar PDF, isi di Excel, lalu impor kembali."
            >
              <div className="space-y-3.5">
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    icon={<Download className="w-4 h-4" />}
                    loading={busyExcel}
                    onClick={handleGenerateTemplate}
                  >
                    Buat Template Excel
                  </Button>
                  <Button
                    variant="primary"
                    icon={<Upload className="w-4 h-4" />}
                    loading={busyExcel}
                    onClick={handleImportExcel}
                  >
                    Impor Excel / CSV
                  </Button>
                </div>

                {excelPreview ? (
                  <div className="p-3 rounded-md bg-subtle/60 border border-border space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-semibold text-ink-primary min-w-0">
                        <CheckCircle2 className="w-4 h-4 text-status-success shrink-0" />
                        <span className="truncate">{excelPreview.fileName}</span>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        icon={<SlidersHorizontal className="w-3.5 h-3.5" />}
                        onClick={() => setMappingOpen(true)}
                      >
                        Atur Kolom
                      </Button>
                    </div>
                    <div className="text-ink-secondary">
                      Sheet aktif: <strong>{excelPreview.activeSheet}</strong> •{" "}
                      <strong>{formatNumber(excelPreview.rowCount)}</strong> baris dimuat
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-muted">
                      <span>
                        File:{" "}
                        <strong className="text-ink-primary">
                          {excelPreview.columns[excelPreview.detectedFileCol ?? 0]?.header ?? "-"}
                        </strong>
                      </span>
                      <span>
                        Password Buka:{" "}
                        <strong className="text-ink-primary">
                          {excelPreview.columns[excelPreview.detectedUserPwCol ?? 1]?.header ?? "-"}
                        </strong>
                      </span>
                      {excelPreview.detectedOwnerPwCol !== null && (
                        <span>
                          Password Izin:{" "}
                          <strong className="text-ink-primary">
                            {excelPreview.columns[excelPreview.detectedOwnerPwCol]?.header}
                          </strong>
                        </span>
                      )}
                    </div>
                    {excelPreview.warnings.length > 0 && (
                      <div className="pt-1.5 border-t border-border space-y-1">
                        {excelPreview.warnings.map((w, i) => (
                          <div
                            key={i}
                            className="flex items-start gap-1.5 text-status-warning"
                          >
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{w}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-ink-muted">
                    Mendukung format .xlsx, .xls, .ods, dan .csv (pemisah koma atau titik koma).
                    Isi password hanya disimpan di memori Rust dan tidak dikirim ke mana pun.
                  </p>
                )}

                <div>
                  <span className="block text-xs font-medium text-ink-secondary mb-1.5">
                    Mode Pencocokan Nama File
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: "exact", label: "Tepat (Exact)" },
                        { id: "prefix", label: "Awalan (Prefix)" },
                        { id: "keyword", label: "Kata Kunci" },
                      ] as { id: MatchMode; label: string }[]
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMatchMode(m.id)}
                        className={clsx(
                          "h-8 px-2 rounded-md border text-xs font-medium transition-colors",
                          matchMode === m.id
                            ? "bg-accent-soft border-accent text-accent"
                            : "bg-surface border-border-strong text-ink-secondary hover:bg-subtle"
                        )}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </Card>
          )}

          {passwordMode === "generated" && (
            <Card
              title="Smart Password Builder"
              subtitle="Buat password acak unik untuk setiap file PDF dan ekspor Master Vault Excel terenkripsi."
            >
              <div className="space-y-3.5">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-ink-secondary mb-1">
                      Panjang Password ({genLength} karakter)
                    </label>
                    <input
                      type="range"
                      min={6}
                      max={24}
                      value={genLength}
                      onChange={(e) => setGenLength(Number(e.target.value))}
                      className="w-full accent-accent"
                    />
                  </div>
                  <div className="flex items-end pb-1">
                    <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer">
                      <input
                        type="checkbox"
                        checked={genSymbols}
                        onChange={(e) => setGenSymbols(e.target.checked)}
                        className="w-4 h-4 rounded border-border-strong text-accent"
                      />
                      <span>Sertakan simbol (!@#$)</span>
                    </label>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="vault-pw"
                    className="block text-xs font-medium text-ink-secondary mb-1"
                  >
                    Password Pelindung File Master Excel
                  </label>
                  <PasswordInput
                    id="vault-pw"
                    value={vaultPw}
                    onChange={setVaultPw}
                    placeholder="Password untuk membuka Master_Password_Vault.xlsx"
                  />
                  {vaultStrength && (
                    <div className="mt-2">
                      <StrengthMeter strength={vaultStrength} />
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="primary"
                    icon={<Download className="w-4 h-4" />}
                    loading={generating}
                    onClick={() => handleGenerateRandom(true)}
                  >
                    Buat Password & Simpan Master Excel
                  </Button>
                </div>

                {generatedSummary && (
                  <div className="p-2.5 rounded-md bg-status-successSoft border border-status-success/25 text-xs text-status-success flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      {formatNumber(generatedSummary.count)} password acak ({generatedSummary.length} karakter) siap digunakan.
                    </span>
                  </div>
                )}
              </div>
            </Card>
          )}

          {/* Right: PDF Permissions */}
          <Card
            title="Kontrol Hak Akses PDF (Owner Password)"
            subtitle="Batasi tindakan penerima setelah file PDF dibuka."
          >
            <div className="space-y-3.5">
              <div>
                <span className="block text-xs font-medium text-ink-secondary mb-1.5">
                  Izin Cetak (Print)
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "allow", label: "Izinkan Cetak" },
                      { id: "low_res", label: "Resolusi Rendah" },
                      { id: "block", label: "Blokir Cetak" },
                    ] as { id: PrintRestriction; label: string }[]
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPermissions({ print: p.id })}
                      className={clsx(
                        "h-8 px-2 rounded-md border text-xs font-medium transition-colors",
                        permissions.print === p.id
                          ? "bg-accent-soft border-accent text-accent"
                          : "bg-surface border-border-strong text-ink-secondary hover:bg-subtle"
                      )}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <label className="flex items-center gap-2.5 text-xs text-ink-primary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={permissions.blockCopy}
                    onChange={(e) => setPermissions({ blockCopy: e.target.checked })}
                    className="w-4 h-4 rounded border-border-strong text-accent"
                  />
                  <span>Blokir salin teks dan gambar (Copy)</span>
                </label>

                <label className="flex items-center gap-2.5 text-xs text-ink-primary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={permissions.blockEdit}
                    onChange={(e) => setPermissions({ blockEdit: e.target.checked })}
                    className="w-4 h-4 rounded border-border-strong text-accent"
                  />
                  <span>Blokir edit, anotasi, pengisian formulir, dan ekstraksi halaman</span>
                </label>
              </div>

              <div className="pt-1">
                <label
                  htmlFor="owner-pw"
                  className="block text-xs font-medium text-ink-secondary mb-1"
                >
                  Password Izin / Owner Password (opsional)
                </label>
                <PasswordInput
                  id="owner-pw"
                  value={ownerPw}
                  onChange={setOwnerPw}
                  placeholder="Kosongkan untuk dibuat acak otomatis saat pembatasan aktif"
                />
                <p className="text-[11px] text-ink-muted mt-1">
                  Catatan: pembatasan izin PDF dipatuhi oleh pembaca standar seperti Adobe Reader dan Edge.
                </p>
              </div>
            </div>
          </Card>
        </div>

        {/* Output Settings */}
        <Card
          title="Pengaturan Folder Output & Penamaan File"
          subtitle="File hasil selalu disimpan di lokasi terpisah agar file asli tetap aman."
          actions={
            <Button
              variant="ghost"
              size="sm"
              icon={<BookmarkPlus className="w-3.5 h-3.5" />}
              onClick={() => setPresetOpen(true)}
            >
              Simpan Preset
            </Button>
          }
        >
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={output.outputDir}
                onChange={(e) => setOutput({ outputDir: e.target.value })}
                placeholder="Pilih folder output..."
                className="flex-1 h-9 px-3 rounded-md bg-surface border border-border-strong text-sm text-ink-primary placeholder:text-ink-muted focus:border-accent focus:outline-none"
              />
              <Button
                variant="secondary"
                icon={<FolderOpen className="w-4 h-4" />}
                onClick={handlePickOutputDir}
              >
                Pilih Folder Output
              </Button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">
                  Awalan Nama (Prefix)
                </label>
                <input
                  type="text"
                  value={output.prefix}
                  onChange={(e) => setOutput({ prefix: e.target.value })}
                  placeholder="contoh: 2026_"
                  className="w-full h-9 px-3 rounded-md bg-surface border border-border-strong text-sm text-ink-primary focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">
                  Akhiran Nama (Suffix)
                </label>
                <input
                  type="text"
                  value={output.suffix}
                  onChange={(e) => setOutput({ suffix: e.target.value })}
                  placeholder="contoh: _LOCKED"
                  className="w-full h-9 px-3 rounded-md bg-surface border border-border-strong text-sm text-ink-primary focus:border-accent focus:outline-none"
                />
              </div>
              <div className="p-2.5 rounded-md bg-subtle/60 border border-border text-xs">
                <div className="text-[11px] text-ink-muted">Pratinjau nama file output:</div>
                <div className="font-mono text-ink-primary truncate mt-0.5">
                  {previewOutputName(sampleName, output.prefix, output.suffix)}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-border">
              <label className="inline-flex items-center gap-2 text-xs text-ink-primary cursor-pointer">
                <input
                  type="checkbox"
                  checked={output.preserveSubfolders}
                  onChange={(e) => setOutput({ preserveSubfolders: e.target.checked })}
                  className="w-4 h-4 rounded border-border-strong text-accent"
                />
                <span>Pertahankan struktur subfolder asli di folder output</span>
              </label>

              <div className="flex items-center gap-2 text-xs">
                <span className="text-ink-secondary font-medium">Jika file sudah ada:</span>
                {(
                  [
                    { id: "auto_rename", label: "Beri Nomor" },
                    { id: "skip", label: "Lewati" },
                    { id: "overwrite", label: "Timpa" },
                  ] as { id: ConflictPolicy; label: string }[]
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setOutput({ conflictPolicy: c.id })}
                    className={clsx(
                      "h-7 px-2.5 rounded border text-xs font-medium transition-colors",
                      output.conflictPolicy === c.id
                        ? "bg-accent-soft border-accent text-accent"
                        : "bg-surface border-border-strong text-ink-secondary hover:bg-subtle"
                    )}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </Card>

        {/* Advanced options */}
        <div className="bg-surface border border-border rounded-lg">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-semibold text-ink-secondary hover:text-ink-primary"
          >
            <span>Opsi Lanjutan (Standar Enkripsi & Verifikasi Otomatis)</span>
            {showAdvanced ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </button>
          {showAdvanced && (
            <div className="px-4 pb-4 pt-2 border-t border-border flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="flex items-center gap-3">
                <span className="text-ink-secondary font-medium">Algoritma Enkripsi:</span>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="alg"
                    checked={algorithm === "aes256"}
                    onChange={() => setAlgorithm("aes256")}
                  />
                  <span className="font-medium text-ink-primary">
                    AES-256 (Standar Korporasi, Direkomendasikan)
                  </span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="alg"
                    checked={algorithm === "aes128"}
                    onChange={() => setAlgorithm("aes128")}
                  />
                  <span className="text-ink-secondary">AES-128 (Kompatibilitas Lawas)</span>
                </label>
              </div>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoVerify}
                  onChange={(e) => setAutoVerify(e.target.checked)}
                  className="w-4 h-4 rounded border-border-strong text-accent"
                />
                <span className="text-ink-primary">
                  Auto-Verify: uji buka setiap file hasil enkripsi sebelum disimpan
                </span>
              </label>
            </div>
          )}
        </div>
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between pt-2 border-t border-border shrink-0">
        <Button variant="secondary" onClick={onBack}>
          Kembali
        </Button>
        <Button
          variant="primary"
          size="lg"
          loading={simulating}
          onClick={handleProceedToSimulation}
        >
          Jalankan Simulasi (Dry-Run)
        </Button>
      </div>

      {/* Excel Column Mapping Dialog */}
      <Dialog
        open={mappingOpen && !!excelPreview}
        title="Atur Pemetaan Kolom Excel"
        subtitle="Sesuaikan sheet dan kolom jika nama header Excel Anda berbeda dari template standar."
        onClose={() => setMappingOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setMappingOpen(false)}>
              Batal
            </Button>
            <Button
              variant="primary"
              loading={busyExcel}
              onClick={handleApplyColumnMapping}
            >
              Terapkan Pemetaan
            </Button>
          </>
        }
      >
        {excelPreview && (
          <div className="space-y-3.5 text-xs">
            {excelPreview.sheetNames.length > 1 && (
              <div>
                <label className="block font-medium text-ink-secondary mb-1">
                  Pilih Worksheet
                </label>
                <select
                  value={selectedSheet}
                  onChange={(e) => setSelectedSheet(e.target.value)}
                  className="w-full h-9 px-3 rounded-md bg-surface border border-border-strong text-sm text-ink-primary"
                >
                  {excelPreview.sheetNames.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block font-medium text-ink-secondary mb-1">
                Kolom Nama File PDF (Wajib)
              </label>
              <select
                value={colMap.fileCol}
                onChange={(e) =>
                  setColMap((m) => ({ ...m, fileCol: Number(e.target.value) }))
                }
                className="w-full h-9 px-3 rounded-md bg-surface border border-border-strong text-sm text-ink-primary"
              >
                {excelPreview.columns.map((c) => (
                  <option key={c.index} value={c.index}>
                    {c.header} (Kolom {c.index + 1})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-ink-secondary mb-1">
                Kolom Password Buka (Wajib)
              </label>
              <select
                value={colMap.userPwCol}
                onChange={(e) =>
                  setColMap((m) => ({ ...m, userPwCol: Number(e.target.value) }))
                }
                className="w-full h-9 px-3 rounded-md bg-surface border border-border-strong text-sm text-ink-primary"
              >
                {excelPreview.columns.map((c) => (
                  <option key={c.index} value={c.index}>
                    {c.header} (Kolom {c.index + 1})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-ink-secondary mb-1">
                Kolom Folder Asal (Opsional)
              </label>
              <select
                value={colMap.folderCol === null ? "" : colMap.folderCol}
                onChange={(e) =>
                  setColMap((m) => ({
                    ...m,
                    folderCol: e.target.value === "" ? null : Number(e.target.value),
                  }))
                }
                className="w-full h-9 px-3 rounded-md bg-surface border border-border-strong text-sm text-ink-primary"
              >
                <option value="">Tidak digunakan</option>
                {excelPreview.columns.map((c) => (
                  <option key={c.index} value={c.index}>
                    {c.header} (Kolom {c.index + 1})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-ink-secondary mb-1">
                Kolom Password Izin / Owner (Opsional)
              </label>
              <select
                value={colMap.ownerPwCol === null ? "" : colMap.ownerPwCol}
                onChange={(e) =>
                  setColMap((m) => ({
                    ...m,
                    ownerPwCol: e.target.value === "" ? null : Number(e.target.value),
                  }))
                }
                className="w-full h-9 px-3 rounded-md bg-surface border border-border-strong text-sm text-ink-primary"
              >
                <option value="">Tidak digunakan</option>
                {excelPreview.columns.map((c) => (
                  <option key={c.index} value={c.index}>
                    {c.header} (Kolom {c.index + 1})
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </Dialog>

      {/* Save Preset Dialog */}
      <Dialog
        open={presetOpen}
        title="Simpan sebagai Preset / Profil"
        subtitle="Menyimpan pengaturan output, izin PDF, dan mode pencocokan (password tidak pernah disimpan)."
        onClose={() => setPresetOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPresetOpen(false)}>
              Batal
            </Button>
            <Button
              variant="primary"
              loading={savingPreset}
              disabled={!presetName.trim()}
              onClick={handleSavePreset}
            >
              Simpan Preset
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-ink-secondary mb-1">
              Nama Preset
            </label>
            <input
              type="text"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder="Contoh: Slip Gaji Bulanan HRD"
              className="w-full h-9 px-3 rounded-md bg-surface border border-border-strong text-sm text-ink-primary"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink-secondary mb-1">
              Catatan (opsional)
            </label>
            <input
              type="text"
              value={presetDesc}
              onChange={(e) => setPresetDesc(e.target.value)}
              placeholder="Contoh: Blokir cetak dan salin, akhiran _LOCKED"
              className="w-full h-9 px-3 rounded-md bg-surface border border-border-strong text-sm text-ink-primary"
            />
          </div>
        </div>
      </Dialog>
    </div>
  );
};
