import React, { useEffect } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { LockWorkspace } from "@/features/lock/LockWorkspace";
import { UnlockWorkspace } from "@/features/unlock/UnlockWorkspace";
import { HistoryView } from "@/features/history/HistoryView";
import { PresetsView } from "@/features/presets/PresetsView";
import { SettingsLicenseView } from "@/features/settings/SettingsLicenseView";
import { useAppStore } from "@/stores/appStore";

export const App: React.FC = () => {
  const activeModule = useAppStore((s) => s.activeModule);
  const initApp = useAppStore((s) => s.initApp);

  useEffect(() => {
    void initApp();
  }, [initApp]);

  return (
    <AppShell>
      {activeModule === "lock" && <LockWorkspace />}
      {activeModule === "unlock" && <UnlockWorkspace />}
      {activeModule === "history" && <HistoryView />}
      {activeModule === "presets" && <PresetsView />}
      {activeModule === "settings" && <SettingsLicenseView />}
    </AppShell>
  );
};

export default App;
