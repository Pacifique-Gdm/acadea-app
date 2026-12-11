// Page d'essai locale du petit lot Menu / en-tête du 11/12/2026 (données fictives, aucune base, aucun vrai serveur).
// ?ecran=menu : Menu de l'Administrateur (familles, Déconnexion, version) dans une zone qui défile comme l'application.
// ?ecran=entete : en-tête de l'école (adresse longue) et en-tête du Super admin (logo caché sur téléphone).
import { createRoot } from "react-dom/client";
import { Building2, CircleUserRound, GraduationCap, Wallet } from "lucide-react";
import { HeaderRotation } from "../../src/components/layout/HeaderRotation";
import { MenuFamilies, type MenuFamily } from "../../src/components/ui/MenuFamilies";
import { LogoutButton } from "../../src/components/ui/LogoutButton";
import { AcadeaLogo } from "../../src/components/ui/AcadeaLogo";
import "../../src/styles.css";

const ecran = new URLSearchParams(location.search).get("ecran") ?? "menu";
const tools = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => ({ key: `${prefix}-${index}`, title: `Outil ${prefix} ${index + 1}`, description: "Réglage d'essai.", icon: Building2, onOpen: () => undefined }));
const families = [
  { id: "ecole", title: "École et organisation", subtitle: "Réglages de l'école.", icon: Building2, colorClass: "bg-ink", tools: tools("école", 5) },
  { id: "eleves", title: "Élèves et classes", subtitle: "Inscriptions et classes.", icon: GraduationCap, colorClass: "bg-mint", tools: tools("élèves", 4) },
  { id: "argent", title: "Argent", subtitle: "Frais scolaires et caisse.", icon: Wallet, colorClass: "bg-amber-600", tools: tools("argent", 6) },
  { id: "personnel", title: "Personnel", subtitle: "Agents et paie.", icon: CircleUserRound, colorClass: "bg-blue-700", tools: tools("personnel", 4) },
  { id: "outils", title: "Outils", subtitle: "Imports et sauvegardes.", icon: Building2, colorClass: "bg-slate-500", tools: tools("outils", 3) },
  { id: "moi", title: "Mon espace", subtitle: "Ce qui vous concerne personnellement.", icon: CircleUserRound, colorClass: "bg-slate-600", tools: tools("moi", 3) },
] as unknown as MenuFamily[];

function Fixture() {
  if (ecran === "menu") {
    return <div className="flex h-screen flex-col bg-[#F5F7FB]">
      <header className="h-14 shrink-0 border-b border-slate-200 bg-white" />
      <main className="min-h-0 flex-1 overflow-y-auto px-3 pb-32 pt-4 sm:px-6">
        <section className="grid min-w-0 gap-3">
          <div><h1 className="text-xl font-bold text-ink">Menu</h1><p className="text-[13px] text-slate-500">Tous vos outils, rangés par famille.</p></div>
          <MenuFamilies families={families} footer={<div className="mt-2 border-t border-slate-200 pt-4"><LogoutButton onClick={() => undefined} /></div>} />
        </section>
      </main>
    </div>;
  }
  const school = { name: "Complexe Scolaire Les Étoiles de Lubumbashi", motto: "Travail, Discipline, Excellence", address: "12, avenue des Écoles, quartier Kenya, commune de Lubumbashi, Haut-Katanga", phone: "+243 900 000 000 · +243 811 111 111" };
  return <div className="grid gap-4 bg-[#F5F7FB] pb-4">
    <header className="border-b border-slate-200 bg-white px-3 py-2 sm:px-6"><div className="flex min-w-0 items-center gap-2 sm:gap-3">
      <div className="h-9 w-9 shrink-0 rounded bg-ink" />
      <HeaderRotation items={[
        { primary: "Bonjour, Compte secrétaire ESSAI", secondary: "Secrétaire · 2026-2027" },
        { primary: school.name, secondary: school.motto },
        { primary: school.address },
        { primary: school.phone },
      ]} />
      <div className="flex shrink-0 gap-1"><span className="h-9 w-9 rounded bg-slate-100" /><span className="h-9 w-9 rounded bg-slate-100" /></div>
    </div></header>
    <header className="border-b border-slate-200 bg-white px-3 py-3 sm:px-6"><div className="flex min-w-0 items-center gap-3">
      {/* Même bloc que l'en-tête du Super admin (PlatformModule.tsx). */}
      <div className="hidden h-10 shrink-0 sm:flex items-center lg:hidden">
        <AcadeaLogo logoUrl="" className="w-20 sm:w-28"><img src="/acadea-icon.png" alt="" className="h-10 w-10 object-contain" /></AcadeaLogo>
      </div>
      <HeaderRotation items={[
        { primary: "Bonjour, Super ESSAI", secondary: "Super admin" },
        { primary: "Plateforme Acadéa", secondary: "accueil de la plateforme, sans données des écoles" },
      ]} />
      <div className="flex shrink-0 gap-1"><span className="h-8 w-8 rounded bg-slate-100" /><span className="h-8 w-8 rounded bg-slate-100" /></div>
    </div></header>
  </div>;
}

createRoot(document.getElementById("root")!).render(<Fixture />);
