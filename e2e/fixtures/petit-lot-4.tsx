// Page d'essai locale du petit lot 4 du 11/12/2026 (données fictives dans le stockage du navigateur d'essai, aucun serveur).
// ?operations=0 | 1 ; window.abandonner() abandonne l'opération en conflit (passage de 1 à 0).
import { createRoot } from "react-dom/client";
import { OfflineQueuePanel } from "../../src/components/offline/OfflineQueuePanel";
import { abandonFailedOfflineOperation, inspectOfflineOperations, queueOfflineOperation, transitionOfflineOperation } from "../../src/services/offlineQueue";
import "../../src/styles.css";

const scope = { userId: "enseignant-essai", schoolId: "ecole-essai", schoolYearId: "annee-essai" };
const wanted = Number(new URLSearchParams(location.search).get("operations") ?? "0");

void (async () => {
  const { operations } = await inspectOfflineOperations(scope);
  for (const item of operations) if (item.status === "CONFLICT" || item.status === "REJECTED") await abandonFailedOfflineOperation(scope, item.id, "ABANDONNER LE BROUILLON");
  if (wanted >= 1) {
    const operation = await queueOfflineOperation(scope, "attendance", { studentId: "eleve-essai", present: true });
    await transitionOfflineOperation(scope, operation.id, "SYNCING");
    await transitionOfflineOperation(scope, operation.id, "CONFLICT", "Présence déjà enregistrée sur le serveur.");
  }
  (window as unknown as { abandonner: () => Promise<void> }).abandonner = async () => {
    const { operations: current } = await inspectOfflineOperations(scope);
    for (const item of current) if (item.status === "CONFLICT") await abandonFailedOfflineOperation(scope, item.id, "ABANDONNER LE BROUILLON");
    window.dispatchEvent(new Event("acadea:offline-operation-queued"));
  };
  createRoot(document.getElementById("root")!).render(<div className="min-h-screen bg-[#F5F7FB] p-4"><h1 className="text-lg font-bold">Page d'essai — opérations hors connexion</h1>
    <OfflineQueuePanel scope={scope} role="teacher" autoSync={false} /></div>);
})();
