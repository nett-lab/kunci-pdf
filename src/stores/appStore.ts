import { create } from "zustand";
import { ipc, parseAppError } from "@/lib/ipc/commands";
import type {
  AppModule,
  AppSettings,
  LicenseStatus,
  ThemePreference,
  UpdateCheckResult,
} from "@/lib/ipc/types";

export interface ToastItem {
  id: string;
  tone: "success" | "error" | "info" | "warning";
  title: string;
  description?: string;
}

export type HelpTab = "context" | "license" | "faq";

interface AppStoreState {
  activeModule: AppModule;
  settings: AppSettings | null;
  license: LicenseStatus | null;
  theme: ThemePreference;
  resolvedDark: boolean;
  toasts: ToastItem[];
  initializing: boolean;

  // Auto-update state
  updateInfo: UpdateCheckResult | null;
  updateModalOpen: boolean;
  checkingUpdates: boolean;

  // Contextual Help Drawer state
  helpOpen: boolean;
  helpTab: HelpTab;

  setActiveModule: (mod: AppModule) => void;
  initApp: () => Promise<void>;
  refreshLicense: () => Promise<void>;
  refreshSettings: () => Promise<void>;
  setTheme: (theme: ThemePreference) => Promise<void>;

  checkUpdates: (opts?: { silent?: boolean; sourceOverride?: string }) => Promise<void>;
  openUpdateModal: () => void;
  closeUpdateModal: () => void;
  skipCurrentUpdate: () => Promise<void>;

  openHelp: (tab?: HelpTab) => void;
  closeHelp: () => void;
  setHelpTab: (tab: HelpTab) => void;

  pushToast: (toast: Omit<ToastItem, "id">) => void;
  dismissToast: (id: string) => void;
}

function applyThemeToDom(pref: ThemePreference): boolean {
  const prefersDark =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  const isDark = pref === "dark" || (pref === "system" && prefersDark);
  if (typeof document !== "undefined") {
    document.documentElement.classList.toggle("dark", isDark);
  }
  return isDark;
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  activeModule: "lock",
  settings: null,
  license: null,
  theme: "system",
  resolvedDark: applyThemeToDom("system"),
  toasts: [],
  initializing: true,

  updateInfo: null,
  updateModalOpen: false,
  checkingUpdates: false,

  helpOpen: false,
  helpTab: "context",

  setActiveModule: (mod) => set({ activeModule: mod }),

  initApp: async () => {
    try {
      const [settings, license] = await Promise.all([
        ipc.getSettings(),
        ipc.getLicenseStatus(),
      ]);
      const resolvedDark = applyThemeToDom(settings.theme);
      set({
        settings,
        license,
        theme: settings.theme,
        resolvedDark,
        initializing: false,
      });

      // Silent opt-in startup update check (only if updateSource is configured & enabled)
      if (settings.autoCheckUpdates && settings.updateSource.trim()) {
        void get().checkUpdates({ silent: true });
      }
    } catch (err) {
      const e = parseAppError(err);
      set({ initializing: false });
      get().pushToast({
        tone: "error",
        title: "Gagal memuat konfigurasi awal",
        description: e.message,
      });
    }
  },

  refreshLicense: async () => {
    try {
      const license = await ipc.getLicenseStatus();
      set({ license });
    } catch {
      // ignore
    }
  },

  refreshSettings: async () => {
    try {
      const settings = await ipc.getSettings();
      const resolvedDark = applyThemeToDom(settings.theme);
      set({ settings, theme: settings.theme, resolvedDark });
    } catch {
      // ignore
    }
  },

  setTheme: async (theme) => {
    const resolvedDark = applyThemeToDom(theme);
    set({ theme, resolvedDark });
    const current = get().settings;
    if (current) {
      try {
        const updated = await ipc.updateSettings(current.cpuThreads, theme);
        set({ settings: updated });
      } catch {
        // already applied visually
      }
    }
  },

  checkUpdates: async (opts) => {
    const silent = opts?.silent ?? false;
    set({ checkingUpdates: true });
    try {
      const result = await ipc.checkForUpdates(opts?.sourceOverride ?? null, !silent);
      set({ updateInfo: result, checkingUpdates: false });
      if (result.updateAvailable) {
        set({ updateModalOpen: true });
      } else if (!silent) {
        get().pushToast({
          tone: "success",
          title: "Aplikasi sudah versi terbaru",
          description: `Anda menjalankan KunciPDF v${result.currentVersion} (terbaru: v${result.latestVersion}).`,
        });
      }
    } catch (err) {
      set({ checkingUpdates: false });
      if (!silent) {
        const e = parseAppError(err);
        get().pushToast({
          tone: "error",
          title: "Gagal memeriksa pembaruan",
          description: e.suggestion ? `${e.message} ${e.suggestion}` : e.message,
        });
      }
    }
  },

  openUpdateModal: () => set({ updateModalOpen: true }),
  closeUpdateModal: () => set({ updateModalOpen: false }),

  skipCurrentUpdate: async () => {
    const info = get().updateInfo;
    if (info?.latestVersion) {
      try {
        await ipc.skipUpdateVersion(info.latestVersion);
        await get().refreshSettings();
      } catch {
        // ignore
      }
    }
    set({ updateModalOpen: false });
  },

  openHelp: (tab = "context") => set({ helpOpen: true, helpTab: tab }),
  closeHelp: () => set({ helpOpen: false }),
  setHelpTab: (helpTab) => set({ helpTab }),

  pushToast: (toast) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...toast, id }] }));
    window.setTimeout(() => {
      get().dismissToast(id);
    }, 5200);
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
