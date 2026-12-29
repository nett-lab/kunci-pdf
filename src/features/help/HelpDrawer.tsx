import React, { useEffect, useState } from "react";
import {
  X,
  BookOpen,
  KeyRound,
  HelpCircle,
  Copy,
  Check,
  Lightbulb,
  ShieldCheck,
} from "lucide-react";
import { useAppStore, type HelpTab } from "@/stores/appStore";
import {
  FAQ_ITEMS,
  LICENSE_CREATION_STEPS,
  MODULE_GUIDES,
} from "./helpContent";
import clsx from "clsx";

export const HelpDrawer: React.FC = () => {
  const open = useAppStore((s) => s.helpOpen);
  const tab = useAppStore((s) => s.helpTab);
  const activeModule = useAppStore((s) => s.activeModule);
  const closeHelp = useAppStore((s) => s.closeHelp);
  const setHelpTab = useAppStore((s) => s.setHelpTab);
  const [copiedIdx, setCopiedIdx] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeHelp();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, closeHelp]);

  if (!open) return null;

  const guide = MODULE_GUIDES[activeModule];

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(key);
      window.setTimeout(() => setCopiedIdx(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const tabs: { id: HelpTab; label: string; icon: React.ReactNode }[] = [
    {
      id: "context",
      label: "Panduan Menu Ini",
      icon: <BookOpen className="w-3.5 h-3.5" />,
    },
    {
      id: "license",
      label: "Pembuatan Lisensi",
      icon: <KeyRound className="w-3.5 h-3.5" />,
    },
    {
      id: "faq",
      label: "Solusi Masalah",
      icon: <HelpCircle className="w-3.5 h-3.5" />,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40"
      role="dialog"
      aria-modal="true"
      aria-label="Pusat Panduan KunciPDF"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeHelp();
      }}
    >
      <div className="w-full max-w-xl bg-surface border-l border-border h-full flex flex-col shadow-dialog">
        {/* Header */}
        <div className="px-5 py-4 border-b border-border flex items-start justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-base font-semibold text-ink-primary">
              Pusat Panduan KunciPDF
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Panduan operasional per fitur, pembuatan lisensi Ed25519, dan solusi kendala. (Pintasan: F1)
            </p>
          </div>
          <button
            type="button"
            onClick={closeHelp}
            aria-label="Tutup panduan"
            className="p-1.5 rounded text-ink-muted hover:text-ink-primary hover:bg-subtle"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 border-b border-border flex items-center gap-1.5 shrink-0 bg-subtle/30">
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setHelpTab(t.id)}
                className={clsx(
                  "flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors -mb-px",
                  active
                    ? "border-accent text-accent"
                    : "border-transparent text-ink-secondary hover:text-ink-primary"
                )}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {tab === "context" && (
            <>
              <div className="p-3.5 rounded-lg bg-accent-soft/50 border border-accent/20">
                <h3 className="text-sm font-semibold text-ink-primary">
                  {guide.title}
                </h3>
                <p className="text-ink-secondary mt-1 leading-relaxed">
                  {guide.summary}
                </p>
              </div>

              <div className="space-y-3">
                {guide.steps.map((st, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-lg bg-subtle/40 border border-border space-y-1"
                  >
                    <div className="font-semibold text-ink-primary">{st.title}</div>
                    <p className="text-ink-secondary leading-relaxed">{st.body}</p>
                  </div>
                ))}
              </div>

              {guide.tips.length > 0 && (
                <div className="p-3.5 rounded-lg bg-status-successSoft/60 border border-status-success/25 space-y-2">
                  <div className="flex items-center gap-1.5 font-semibold text-status-success">
                    <Lightbulb className="w-4 h-4" />
                    <span>Tips Praktis</span>
                  </div>
                  <ul className="list-disc pl-4 space-y-1.5 text-ink-secondary leading-relaxed">
                    {guide.tips.map((tip, i) => (
                      <li key={i}>{tip}</li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}

          {tab === "license" && (
            <>
              <div className="p-3.5 rounded-lg bg-accent-soft/50 border border-accent/20 flex items-start gap-2.5">
                <ShieldCheck className="w-5 h-5 text-accent shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-semibold text-ink-primary">
                    Alur Profesional Pembuatan & Penerbitan Lisensi
                  </h3>
                  <p className="text-ink-secondary mt-1 leading-relaxed">
                    KunciPDF menggunakan tanda tangan digital asimetris{" "}
                    <strong>Ed25519</strong>. Aplikasi hanya menyimpan{" "}
                    <strong>Public Key</strong>, sedangkan <strong>Private Key</strong>{" "}
                    tetap aman secara offline di komputer vendor dan diblokir oleh{" "}
                    <code className="font-mono">.gitignore</code>.
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                {LICENSE_CREATION_STEPS.map((item) => (
                  <div
                    key={item.step}
                    className="p-3.5 rounded-lg bg-subtle/40 border border-border space-y-2"
                  >
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-accent text-accent-fg font-mono text-[11px] font-bold">
                        {item.step}
                      </span>
                      <h4 className="font-semibold text-ink-primary">{item.title}</h4>
                    </div>
                    <p className="text-ink-secondary leading-relaxed">
                      {item.description}
                    </p>
                    {item.command && (
                      <div className="relative">
                        <pre className="p-2.5 pr-10 rounded bg-canvas border border-border font-mono text-[11px] text-ink-primary overflow-x-auto whitespace-pre-wrap break-all">
                          {item.command}
                        </pre>
                        <button
                          type="button"
                          onClick={() => void handleCopy(item.step, item.command!)}
                          aria-label="Salin perintah"
                          className="absolute top-1.5 right-1.5 p-1.5 rounded bg-surface border border-border text-ink-secondary hover:text-ink-primary"
                        >
                          {copiedIdx === item.step ? (
                            <Check className="w-3.5 h-3.5 text-status-success" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === "faq" && (
            <div className="space-y-3">
              {FAQ_ITEMS.map((item, i) => (
                <div
                  key={i}
                  className="p-3.5 rounded-lg bg-subtle/40 border border-border space-y-1.5"
                >
                  <div className="font-semibold text-ink-primary">{item.q}</div>
                  <p className="text-ink-secondary leading-relaxed">{item.a}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
