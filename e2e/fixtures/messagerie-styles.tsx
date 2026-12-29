// Vraie messagerie (tiroir et contenu) avec des messages fictifs : styles « terminal », « argent » et ordinaire (29/12/2026).
import { createRoot } from "react-dom/client";
import { MessageDrawerContent } from "../../src/components/messages/MessageDrawerContent";
import { MessagingDrawerShell } from "../../src/components/messages/MessagingDrawerShell";
import type { AppNotification, AppUser, Message, School } from "../../src/types";
import "../../src/styles.css";
import "../../src/styles/textesJustifies.css";
import "../../src/styles/titres.css";
import { startCoupureMots } from "../../src/utils/coupureMots";

startCoupureMots(); // Comme le vrai site : textes justifiés.
const params = new URLSearchParams(location.search);
const { notifications, messages } = (window as unknown as { __fil: { notifications: AppNotification[]; messages: Message[] } }).__fil;
const nothing = () => undefined;

createRoot(document.getElementById("root")!).render(<MessagingDrawerShell onClose={nothing}>
  <MessageDrawerContent user={{ id: "moi", name: "Compte Fictif", role: params.get("role"), schoolId: "a" } as unknown as AppUser} data={{ users: [] }} school={{ id: "a", name: "École Fictive" } as School}
    yearData={{ auditLogs: [], messages, notifications, parents: [], students: [], users: [] }} roleLabels={{} as Record<AppUser["role"], string>}
    onOpenClassVisit={nothing} onOpenAvailabilityRequests={nothing} onOpenArrivalTime={nothing} onOpenUnregisteredStudents={nothing} onOpenPublishedGrades={nothing} />
</MessagingDrawerShell>);
