import { Baby, BookOpen, CalendarDays, CheckCircle2, Menu as MenuIcon, MessageSquare } from "lucide-react";
import { InstallPwaNavButton } from "./InstallPwaNavButton";
import { MobileBottomNavigation } from "./MobileBottomNavigation";

type DisciplineTab = "status" | "attendance" | "messages" | "children" | "menu";

export function DisciplineBottomNavigation({
  activeTab,
  showInstallButton,
  onInstallPwa,
  onTab,
}: {
  activeTab: DisciplineTab;
  showInstallButton: boolean;
  onInstallPwa: () => void;
  onTab: (tab: DisciplineTab) => void;
}) {
  const tabs = [
    // Point E (22/12/2026) : « Statut » devient « Sanctions » (seul le Directeur de discipline avait cet onglet).
    { id: "status", label: "Sanctions", icon: CheckCircle2 },
    { id: "attendance", label: "Présence", icon: CalendarDays },
    { id: "messages", label: "Messages", icon: MessageSquare },
    { id: "children", label: "Enfants", icon: Baby },
    { id: "menu", label: "Menu", icon: MenuIcon },
  ] satisfies { id: DisciplineTab; label: string; icon: typeof BookOpen }[];

  return <MobileBottomNavigation ariaLabel="Navigation Discipline" items={tabs} activeId={activeTab} onSelect={onTab} maxWidthClass="max-w-2xl" trailingItem={showInstallButton ? <InstallPwaNavButton onInstall={onInstallPwa} /> : undefined} />;
}
