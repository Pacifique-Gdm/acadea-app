// Page d'essai locale du petit lot 2 du 10/12/2026 (données fictives, aucune base, aucun vrai serveur).
// ?ecran=discipline | utilisateur | motdepasse
import { createRoot } from "react-dom/client";
import { auth } from "../../src/firebase";
import { DisciplineHistoryDrawer } from "../../src/components/discipline/DisciplineHistoryDrawer";
import { UserAccountDrawer } from "../../src/components/account/UserAccountDrawer";
import { OwnPasswordEntry } from "../../src/components/account/OwnPasswordEntry";
import type { DisciplineSanction } from "../../src/types";
import "../../src/styles.css";

const params = new URLSearchParams(location.search);
const ecran = params.get("ecran") ?? "discipline";

const sanction = (id: string, studentName: string, duration: number) => ({ id, studentName, className: "6ème Primaire", reason: "Retards répétés", sanctionType: "Exclusion temporaire", description: "",
  duration, startDate: "2026-10-12", expectedEndDate: "2026-10-15", status: "active", schoolId: "ecole-essai", schoolYearId: "annee-essai", studentId: id, createdAt: "2026-10-12T08:00:00Z" }) as unknown as DisciplineSanction;

let phone = "+243 811 000 001";
const history = [{ at: "2026-12-09T14:05:00Z", actorName: "", byOwner: true, changes: "mot de passe" }];
const realFetch = window.fetch.bind(window);
window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.includes("/api/")) return realFetch(input, init);
  const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
  const answer = (value: object, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
  const account = { id: "caissier-essai", name: "Mbuyi Kabongo", email: "caisse001@ecole-essai.app", role: "cashier", status: "active", lastLoginAt: null };
  const nameParts = { lastName: "Mbuyi", middleName: "", firstName: "Kabongo" };
  if (body.action === "user-account") return answer({ account, nameParts, phone, history });
  if (body.action === "update-user-account") { phone = String(body.phone ?? phone); return answer({ account, nameParts, phone, changes: "téléphone" }); }
  return answer({ error: "Réponse fictive absente.", code: "essai" }, 404);
}) as typeof fetch;
const fakeUser = { uid: "super-essai", getIdToken: async () => "jeton-essai", _startProactiveRefresh: () => undefined, _stopProactiveRefresh: () => undefined, stsTokenManager: { accessToken: "jeton-essai" } };

function Fixture() {
  if (ecran === "discipline") return <div className="grid gap-2 bg-[#F5F7FB] p-4"><h2 className="font-bold">Discipline — historique</h2>
    <DisciplineHistoryDrawer sanctions={[sanction("1", "KABEYA Grâce", 1), sanction("2", "ILUNGA Jean-Baptiste", 3)]} /></div>;
  if (ecran === "utilisateur") return <UserAccountDrawer userId="caissier-essai" context="Complexe Scolaire Les Étoiles" onClose={() => undefined} onSaved={() => undefined} />;
  if (ecran === "motdepasse") return <div className="p-4"><OwnPasswordEntry email="caisse001@ecole-essai.app" /></div>;
  return <p>Écran inconnu</p>;
}

void (async () => {
  if (auth) {
    await auth.authStateReady();
    Object.defineProperty(auth, "currentUser", { configurable: true, get: () => fakeUser });
  }
  createRoot(document.getElementById("root")!).render(<Fixture />);
})();
