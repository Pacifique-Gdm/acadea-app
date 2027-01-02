// Page d'essai locale (26/12/2026) : messages du départ anticipé, tels que le parent, le Directeur de discipline et l'Administrateur les
// voient. Écran réel, messages écrits par le vrai code du serveur, données fictives. ?theme=clair|sombre
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { MessageDrawerContent } from "../../src/components/messages/MessageDrawerContent";
import type { AppNotification, AppUser, School } from "../../src/types";
import "../../src/styles.css";
import "../../src/styles/textesJustifies.css";
import "../../src/styles/titres.css";

if (new URLSearchParams(location.search).get("theme") === "sombre") { document.documentElement.classList.add("dark"); document.documentElement.style.colorScheme = "dark"; }
const { user, notifications } = (window as unknown as { __donnees: { user: AppUser; notifications: AppNotification[] } }).__donnees;
const yearData = { auditLogs: [], messages: [], notifications, parents: [], students: [], users: [] };

function Page() {
  const [opened, setOpened] = useState(false);
  return <main className="min-h-screen bg-[#f6f8fb] p-3" data-liste-ouverte={opened || undefined}>
    <MessageDrawerContent user={user} data={{ users: [] }} yearData={yearData} school={{ id: "a", name: "Complexe Scolaire Essai" } as School} notifications={notifications}
      roleLabels={{} as Record<AppUser["role"], string>} onOpenDepartures={user.role === "parent" ? undefined : () => setOpened(true)} />
  </main>;
}
createRoot(document.getElementById("root")!).render(<Page />);
