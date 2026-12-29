import React from "react";
import clsx from "clsx";
import {
  Lock,
  Unlock,
  History,
  Bookmark,
  Settings,
  Sun,
  Moon,
  ShieldCheck,
  HelpCircle,
  Download,
} from "lucide-react";
import { useAppStore } from "@/stores/appStore";
import type { AppModule } from "@/lib/ipc/types";

interface NavItem {
  id: AppModule;
  label: string;
  icon: React.FC<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: "lock", label: "Kunci PDF", icon: Lock },
  { id: "unlock", label: "Buka Kunci", icon: Unlock },
  { id: "history", label: "Riwayat & Audit", icon: History },
  { id: "presets", label: "Preset / Profil", icon: Bookmark },
  { id: "settings", label: "Pengaturan & Lisensi", icon: Settings },
];

export const Sidebar: React.FC = () => {
  const activeModule = useAppStore((s) => s.activeModule);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const license = useAppStore((s) => s.license);
  const resolvedDark = useAppStore((s) => s.resolvedDark);
  const setTheme = useAppStore((s) => s.setTheme);
  const openHelp = useAppStore((s) => s.openHelp);
  const updateInfo = useAppStore((s) => s.updateInfo);
  const openUpdateModal = useAppStore((s) => s.openUpdateModal);

  const tierLabel = !license
    ? "Memuat..."
    : license.tier === "business"
      ? "Lisensi Business"
      : license.tier === "pro"
        ? "Lisensi Pro"
        : "Mode Trial";

  const tierSub = !license
    ? ""
    : license.entitlements.maxFilesPerBatch
      ? `Maks. ${license.entitlements.maxFilesPerBatch} file/proses`
      : "Tanpa batas file";

  return (
    <aside
      aria-label="Navigasi utama"
      className="w-16 xl:w-60 shrink-0 bg-surface border-r border-border flex flex-col justify-between select-none"
    >
      <div>
        {/* Brand header */}
        <div className="h-14 px-3 xl:px-4 flex items-center gap-3 border-b border-border">
          <div
            className="w-8 h-8 rounded-lg bg-accent flex items-center justify-center shrink-0 shadow-sm"
            aria-hidden="true"
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5 text-white" fill="none">
              <rect
                x="5"
                y="11"
                width="14"
                height="9"
                rx="2"
                fill="currentColor"
              />
              <path
                d="M8.5 11V7.5a3.5 3.5 0 0 1 7 0V11"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <circle cx="12" cy="15.2" r="1.35" fill="rgb(var(--accent))" />
            </svg>
          </div>
          <div className="hidden xl:block min-w-0">
            <div className="text-sm font-semibold tracking-tight text-ink-primary leading-tight">
              KunciPDF
            </div>
            <div className="text-[11px] text-ink-muted leading-tight">
              AES-256 Lokal Offline
            </div>
          </div>
        </div>

        {/* Navigation links */}
        <nav className="p-2 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                onClick={() => setActiveModule(item.id)}
                aria-current={active ? "page" : undefined}
                className={clsx(
                  "w-full flex items-center gap-3 h-10 px-2.5 xl:px-3 rounded-md text-sm font-medium transition-colors relative",
                  active
                    ? "bg-accent-soft text-accent"
                    : "text-ink-secondary hover:bg-subtle hover:text-ink-primary"
                )}
              >
                {active && (
                  <span
                    className="absolute left-0 top-2 bottom-2 w-1 rounded-r bg-accent"
                    aria-hidden="true"
                  />
                )}
                <Icon className="w-4 h-4 shrink-0 mx-auto xl:mx-0" />
                <span className="hidden xl:inline truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom status, update badge, help & theme quick switch */}
      <div className="p-2.5 xl:p-3 border-t border-border space-y-1.5">
        {updateInfo?.updateAvailable && (
          <button
            type="button"
            onClick={openUpdateModal}
            title={`Pembaruan v${updateInfo.latestVersion} tersedia`}
            className="w-full flex items-center justify-center xl:justify-start gap-2 h-8 px-2.5 rounded-md bg-accent text-accent-fg hover:bg-accent-hover text-xs font-medium transition-colors"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden xl:inline truncate">
              Update v{updateInfo.latestVersion} Tersedia
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveModule("settings")}
          title={`${tierLabel} (${tierSub})`}
          className="w-full flex items-center gap-2.5 p-2 rounded-md bg-subtle/80 hover:bg-subtle border border-border text-left transition-colors"
        >
          <ShieldCheck
            className={clsx(
              "w-4 h-4 shrink-0 mx-auto xl:mx-0",
              license?.active ? "text-status-success" : "text-status-warning"
            )}
          />
          <div className="hidden xl:block min-w-0 flex-1">
            <div className="text-xs font-semibold text-ink-primary truncate">
              {tierLabel}
            </div>
            <div className="text-[11px] text-ink-muted truncate">{tierSub}</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => openHelp("context")}
          title="Panduan Fitur & Lisensi (F1)"
          className="w-full flex items-center justify-center xl:justify-start gap-2.5 h-8 px-2.5 rounded-md text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink-primary transition-colors"
        >
          <HelpCircle className="w-4 h-4 shrink-0" />
          <span className="hidden xl:inline">Panduan & Bantuan</span>
        </button>

        <button
          type="button"
          onClick={() => setTheme(resolvedDark ? "light" : "dark")}
          title={resolvedDark ? "Beralih ke Mode Terang" : "Beralih ke Mode Gelap"}
          className="w-full flex items-center justify-center xl:justify-start gap-2.5 h-8 px-2.5 rounded-md text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink-primary transition-colors"
        >
          {resolvedDark ? (
            <Sun className="w-4 h-4 shrink-0" />
          ) : (
            <Moon className="w-4 h-4 shrink-0" />
          )}
          <span className="hidden xl:inline">
            {resolvedDark ? "Mode Terang" : "Mode Gelap"}
          </span>
        </button>
      </div>
    </aside>
  );
};
