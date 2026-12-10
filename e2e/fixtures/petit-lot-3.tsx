// Page d'essai locale du petit lot 3 du 11/12/2026 (données fictives, aucune base, aucun vrai serveur).
// ?ecran=entete | messages
import { createRoot } from "react-dom/client";
import { auth } from "../../src/firebase";
import { HeaderPhoneName, HeaderRotation } from "../../src/components/layout/HeaderRotation";
import { PlatformMessages } from "../../src/modules/platform/PlatformMessages";
import type { AppUser } from "../../src/types";
import "../../src/styles.css";

const ecran = new URLSearchParams(location.search).get("ecran") ?? "entete";
const superAdmin = { id: "super-essai", name: "Super ESSAI", email: "super@example.invalid", role: "super_admin", status: "active" } as AppUser;
const coordinations = [{ uid: "c1", name: "Jean KABONGO", place: "Coordination Katanga Sud" }];

const realFetch = window.fetch.bind(window);
window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.includes("/api/")) return realFetch(input, init);
  const q = new URL(url, location.href).searchParams.get("q")?.toLowerCase() ?? "";
  const recipients = coordinations.filter((item) => !q || `${item.name} ${item.place}`.toLowerCase().includes(q));
  return new Response(JSON.stringify({ role: "coordination_admin", page: 0, pageSize: 20, total: recipients.length, unit: "recipients", recipients, emptySchools: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
}) as typeof fetch;
const fakeUser = { uid: superAdmin.id, getIdToken: async () => "jeton-essai", _startProactiveRefresh: () => undefined, _stopProactiveRefresh: () => undefined, stsTokenManager: { accessToken: "jeton-essai" } };

function Fixture() {
  if (ecran === "entete") {
    const school = { name: "Complexe Scolaire Les Étoiles de Lubumbashi", motto: "Travail, Discipline, Excellence", address: "12, avenue des Écoles, Lubumbashi", phone: "+243 900 000 000" };
    return <div className="bg-[#F5F7FB]"><header className="border-b border-slate-200 bg-white py-2"><div className="flex items-center gap-3 px-4">
      <div className="h-9 w-9 shrink-0 rounded bg-slate-100" />
      <HeaderPhoneName name={school.name}><HeaderRotation items={[
        { primary: "Bonjour, Marie KABILA", secondary: "Administrateur · 2026-2027" },
        { primary: school.name, secondary: school.motto },
        { primary: school.address, secondary: school.phone },
      ]} address={school.address} /></HeaderPhoneName>
      <div className="flex shrink-0 gap-2"><span className="h-9 w-9 rounded bg-slate-100" /><span className="h-9 w-9 rounded bg-slate-100" /></div>
    </div></header></div>;
  }
  if (ecran === "messages") return <div className="bg-[#F5F7FB] p-3"><PlatformMessages user={superAdmin} section="compose" /></div>;
  return <p>Écran inconnu</p>;
}

void (async () => {
  if (auth) {
    await auth.authStateReady();
    Object.defineProperty(auth, "currentUser", { configurable: true, get: () => fakeUser });
  }
  createRoot(document.getElementById("root")!).render(<Fixture />);
})();
