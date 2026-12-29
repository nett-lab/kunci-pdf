import React, { useEffect, useState } from "react";
import { Bookmark, Play, Trash2, Plus, HelpCircle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { StatusChip } from "@/components/ui/StatusChip";
import { useAppStore } from "@/stores/appStore";
import { useLockStore } from "@/stores/lockStore";
import { ipc, parseAppError } from "@/lib/ipc/commands";
import { formatTimestamp } from "@/lib/format";
import type { AppError, SavedPreset } from "@/lib/ipc/types";

export const PresetsView: React.FC = () => {
  const [presets, setPresets] = useState<SavedPreset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AppError | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);

  const pushToast = useAppStore((s) => s.pushToast);
  const openHelp = useAppStore((s) => s.openHelp);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const applyPreset = useLockStore((s) => s.applyPreset);
  const toPresetConfig = useLockStore((s) => s.toPresetConfig);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await ipc.listPresets();
      setPresets(list);
    } catch (err) {
      setError(parseAppError(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSaveCurrent = async () => {
    setSaving(true);
    setError(null);
    try {
      await ipc.savePreset(null, name, description, toPresetConfig());
      setCreateOpen(false);
      setName("");
      setDescription("");
      await load();
      pushToast({
        tone: "success",
        title: "Preset berhasil disimpan",
        description: "Konfigurasi Kunci PDF saat ini tersimpan tanpa password.",
      });
    } catch (err) {
      setError(parseAppError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleApply = (preset: SavedPreset) => {
    applyPreset(preset.config);
    setActiveModule("lock");
    pushToast({
      tone: "success",
      title: `Preset "${preset.name}" diterapkan`,
      description: "Pengaturan output, penamaan, dan izin PDF telah dimuat ke Kunci PDF.",
    });
  };

  const handleDelete = async (preset: SavedPreset) => {
    try {
      await ipc.deletePreset(preset.id);
      await load();
      pushToast({
        tone: "info",
        title: `Preset "${preset.name}" dihapus`,
      });
    } catch (err) {
      setError(parseAppError(err));
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <header className="px-6 py-3.5 bg-surface border-b border-border flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-base font-semibold text-ink-primary">
            Preset / Profil Konfigurasi
          </h1>
          <p className="text-xs text-ink-muted">
            Simpan pengaturan rutin bulanan (misal Slip Gaji atau Invoice). Password tidak pernah disimpan di preset.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            icon={<Plus className="w-4 h-4" />}
            onClick={() => setCreateOpen(true)}
          >
            Simpan Konfigurasi Saat Ini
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

      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        <ErrorBanner error={error} onDismiss={() => setError(null)} />

        {loading ? (
          <div className="p-8 text-center text-xs text-ink-muted">Memuat preset...</div>
        ) : presets.length === 0 ? (
          <div className="bg-surface border border-border rounded-lg p-10 text-center">
            <Bookmark className="w-10 h-10 text-ink-muted/60 mx-auto mb-2.5" />
            <p className="text-sm font-medium text-ink-primary">
              Belum ada preset tersimpan
            </p>
            <p className="text-xs text-ink-muted mt-1 max-w-md mx-auto">
              Atur folder output, aturan penamaan, dan izin PDF di menu Kunci PDF, lalu simpan sebagai preset agar tidak perlu mengatur ulang setiap bulan.
            </p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-4"
              onClick={() => setCreateOpen(true)}
            >
              Buat Preset Pertama
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {presets.map((p) => (
              <Card
                key={p.id}
                title={p.name}
                subtitle={p.description || `Diperbarui ${formatTimestamp(p.updatedAt)}`}
                actions={
                  <button
                    type="button"
                    aria-label={`Hapus preset ${p.name}`}
                    onClick={() => handleDelete(p)}
                    className="p-1.5 rounded text-ink-muted hover:text-status-danger hover:bg-status-dangerSoft"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                }
              >
                <div className="space-y-3 text-xs">
                  <div className="flex flex-wrap gap-1.5">
                    <StatusChip tone="accent">
                      {p.config.algorithm === "aes256" ? "AES-256" : "AES-128"}
                    </StatusChip>
                    <StatusChip tone="neutral">
                      Mode:{" "}
                      {p.config.passwordMode === "excel"
                        ? "Excel"
                        : p.config.passwordMode === "generated"
                          ? "Acak"
                          : "Global"}
                    </StatusChip>
                    {p.config.permissions.print === "block" && (
                      <StatusChip tone="warning">Blokir Cetak</StatusChip>
                    )}
                    {p.config.permissions.blockCopy && (
                      <StatusChip tone="warning">Blokir Salin</StatusChip>
                    )}
                    {p.config.permissions.blockEdit && (
                      <StatusChip tone="warning">Blokir Edit</StatusChip>
                    )}
                  </div>

                  <div className="space-y-1 text-ink-secondary">
                    <div className="truncate">
                      <span className="text-ink-muted">Output: </span>
                      <span className="font-mono text-[11px]">
                        {p.config.output.outputDir || "(Mengikuti folder aktif)"}
                      </span>
                    </div>
                    <div>
                      <span className="text-ink-muted">Penamaan: </span>
                      <span className="font-mono text-[11px]">
                        {p.config.output.prefix || ""}NamaFile{p.config.output.suffix || ""}.pdf
                      </span>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-border">
                    <Button
                      variant="primary"
                      size="sm"
                      className="w-full"
                      icon={<Play className="w-3.5 h-3.5" />}
                      onClick={() => handleApply(p)}
                    >
                      Gunakan Preset Ini
                    </Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      <Dialog
        open={createOpen}
        title="Simpan Konfigurasi Kunci PDF Saat Ini"
        subtitle="Menyimpan pengaturan mode, izin PDF, dan folder output dari workspace Kunci PDF."
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Batal
            </Button>
            <Button
              variant="primary"
              loading={saving}
              disabled={!name.trim()}
              onClick={handleSaveCurrent}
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
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Slip Gaji Bulanan"
              className="w-full h-9 px-3 rounded-md bg-surface border border-border-strong text-sm text-ink-primary"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink-secondary mb-1">
              Deskripsi (opsional)
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Contoh: Mode Excel, blokir cetak & salin"
              className="w-full h-9 px-3 rounded-md bg-surface border border-border-strong text-sm text-ink-primary"
            />
          </div>
        </div>
      </Dialog>
    </div>
  );
};
