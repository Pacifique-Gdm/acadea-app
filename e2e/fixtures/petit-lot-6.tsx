// Page d'essai locale du petit lot du 11/12/2026 (données fictives, aucune base, aucun vrai serveur).
// En-tête Parent (le même que la Secrétaire) puis en-tête du Super admin, l'un sous l'autre.
import { createRoot } from "react-dom/client";
import { HeaderRotation } from "../../src/components/layout/HeaderRotation";
import "../../src/styles.css";

const school = { name: "Complexe Scolaire Les Étoiles de Lubumbashi", motto: "Travail, Discipline, Excellence", address: "12, avenue des Écoles, Lubumbashi", phone: "+243 900 000 000" };

function Row({ items, address }: { items: { primary: string; secondary: string }[]; address?: string }) {
  return <header className="border-b border-slate-200 bg-white py-2"><div className="flex min-w-0 items-center gap-2 px-3 sm:gap-3 sm:px-6">
    <div className="h-9 w-9 shrink-0 rounded bg-ink" />
    <HeaderRotation items={items} address={address} />
    <div className="flex shrink-0 gap-1"><span className="h-9 w-9 rounded bg-slate-100" /><span className="h-9 w-9 rounded bg-slate-100" /></div>
  </div></header>;
}

function Fixture() {
  return <div className="grid gap-4 bg-[#F5F7FB] pb-4">
    <Row items={[
      { primary: "Bonjour, Compte parent ESSAI", secondary: "Parent · 2026-2027" },
      { primary: school.name, secondary: school.motto },
      { primary: school.address, secondary: school.phone },
    ]} address={school.address} />
    <Row items={[
      { primary: "Bonjour, Super ESSAI", secondary: "Super admin" },
      { primary: "Plateforme Acadéa", secondary: "tableau de bord de la plateforme, sans données des écoles" },
    ]} />
  </div>;
}

createRoot(document.getElementById("root")!).render(<Fixture />);
