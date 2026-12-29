import React, { useEffect } from "react";
import { Sidebar } from "./Sidebar";
import { ToastContainer } from "@/components/ui/ToastContainer";
import { UpdateDialog } from "@/features/update/UpdateDialog";
import { HelpDrawer } from "@/features/help/HelpDrawer";
import { useAppStore } from "@/stores/appStore";

interface AppShellProps {
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({ children }) => {
  const openHelp = useAppStore((s) => s.openHelp);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F1") {
        e.preventDefault();
        openHelp("context");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openHelp]);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-canvas text-ink-primary">
      <Sidebar />
      <main className="flex-1 min-w-0 flex flex-col overflow-hidden">
        {children}
      </main>
      <ToastContainer />
      <UpdateDialog />
      <HelpDrawer />
    </div>
  );
};
