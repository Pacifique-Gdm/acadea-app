// Page d'essai locale (24/12/2026) : la barre commune (ButtonBar) avec des listes, des dates et des menus qui s'ouvrent.
// Composants réels, données fictives, aucune base ni serveur. ?theme=clair|sombre
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Copy, Download } from "lucide-react";
import { PaidAmountDropdown } from "../../src/components/PaidAmountDropdown";
import { ButtonBar } from "../../src/components/ui/ButtonBar";
import { MultiSelectDropdown } from "../../src/components/ui/MultiSelectDropdown";
import "../../src/styles.css";

if (new URLSearchParams(location.search).get("theme") === "sombre") { document.documentElement.classList.add("dark"); document.documentElement.style.colorScheme = "dark"; }

const classes = ["Classes", "1ère année primaire", "6ème Humanité Commerciale et Gestion - A"];
const montants = [["all", "Montant payé"], ["lt", "Montant payé inférieur au montant demandé"], ["gte", "Montant payé supérieur ou égal"]].map(([value, label]) => ({ value, label }));

function Liste({ nom, choix }: { nom: string; choix: string[] }) {
  return <select className="input" aria-label={nom} defaultValue={choix[0]}>{choix.map((item) => <option key={item}>{item}</option>)}</select>;
}
const Pdf = () => <button type="button" className="pdf-export-button"><Download className="h-4 w-4" /> PDF</button>;

function Page() {
  const [montant, setMontant] = useState("all");
  const [roles, setRoles] = useState<string[]>([]);
  return <main className="grid gap-4 bg-[#f6f8fb] p-3 dark:bg-slate-900">
    <input className="input" placeholder="Rechercher nom ou matricule" aria-label="Recherche seule sur sa ligne" />
    <ButtonBar className="grid grid-cols-4 gap-2" data-essai="listes"><Liste nom="Statut" choix={["Tous (194)", "Actifs"]} /><Liste nom="Sections" choix={["Sections", "Secondaire"]} /><Liste nom="Classes" choix={classes} /><Liste nom="Options" choix={["Options", "Scientifique"]} /><Pdf /></ButtonBar>
    <ButtonBar className="flex gap-2" data-essai="dates"><input type="date" className="input" aria-label="Début" defaultValue="2026-12-01" /><input type="date" className="input" aria-label="Fin" defaultValue="2026-12-24" /><Liste nom="Filtre" choix={["Aujourd’hui", "Cette semaine"]} /><Pdf /></ButtonBar>
    <ButtonBar className="grid grid-cols-4 gap-2" data-essai="menus"><Liste nom="Classe" choix={classes} /><PaidAmountDropdown value={montant} onChange={setMontant} options={montants} /><input className="input" placeholder="Filtre" aria-label="Montant" /><button type="button" className="secondary-button">Avertissement</button><button type="button" className="secondary-button">Historique</button><Pdf /></ButtonBar>
    <ButtonBar className="grid gap-2" data-essai="libelles"><label className="grid gap-1 text-sm">Du<input type="date" className="input" defaultValue="2026-12-01" /></label><label className="grid gap-1 text-sm">Au<input type="date" className="input" defaultValue="2026-12-24" /></label><MultiSelectDropdown label="Rôles" options={["Secrétaire", "Enseignant", "Directeur de discipline"].map((label) => ({ value: label, label }))} values={roles} onChange={setRoles} /></ButtonBar>
    <ButtonBar className="grid grid-cols-2 gap-2" data-essai="deux"><button type="button" className="secondary-button">Annuler</button><button type="button" className="primary-button">Enregistrer</button></ButtonBar>
    <div style={{ width: "11rem" }} data-carte><ButtonBar className="grid grid-cols-2 gap-2" data-essai="etroite"><button type="button" className="primary-button justify-center"><Copy className="h-4 w-4 shrink-0" /> Copier la clé</button><button type="button" className="secondary-button justify-center">J'ai fini</button></ButtonBar></div>
    <div className="h-[420px]" />
  </main>;
}

createRoot(document.getElementById("root")!).render(<Page />);
