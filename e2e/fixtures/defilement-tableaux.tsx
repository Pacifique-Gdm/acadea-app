// Page d'essai locale (25/12/2026) : les tableaux qui défilent de côté. Composants réels, données fictives, aucune base ni serveur.
// ?scene=horaire|simple|accueil|seul|groupe & theme=clair|sombre. L'essai remplace le service de l'horaire publié par des lignes fictives.
import { useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ReliefTable } from "../../src/modules/dashboard/AccueilRelief";
import { StickyScrollGroup, StickyScrollTable } from "../../src/modules/menu/StickyScrollTable";
import { PublishedTimetableDrawerEntry } from "../../src/modules/studies/PublishedTimetableReadOnly";
import type { AppUser, School, SchoolYear } from "../../src/types";
import "../../src/styles.css";

const query = new URLSearchParams(location.search);
if (query.get("theme") === "sombre") { document.documentElement.classList.add("dark"); document.documentElement.style.colorScheme = "dark"; }
const scene = query.get("scene") ?? "horaire";
const school = { id: "ecole-essai", name: "Complexe Scolaire Essai" } as unknown as School;
const year = { id: "annee-essai", name: "2026-2027" } as unknown as SchoolYear;
const user = { id: "admin-essai", role: "school_admin", schoolId: "ecole-essai", active: true } as unknown as AppUser;
const classes = ["1ère Commerciale et Gestion", "2ème Humanité Pédagogie générale", "7ème CTEB", "3ème Mécanique"];
const noms = ["Kabeya Ilunga Béatrice", "Mwamba Ngalula Jean", "Tshibangu Kalala Grâce", "Mbuyi Kasongo Paul"];

/** Tableau fictif : l'essai peut ajouter une ligne plus longue (« données qui changent »). */
function Tableau({ prefixe = "" }: { prefixe?: string }) {
  const [plus, setPlus] = useState(false), [tour, setTour] = useState(0);
  useEffect(() => {
    const ajouter = () => setPlus(true), redessiner = () => setTour((value) => value + 1);
    window.addEventListener("essai-ligne", ajouter); window.addEventListener("essai-redessiner", redessiner);
    return () => { window.removeEventListener("essai-ligne", ajouter); window.removeEventListener("essai-redessiner", redessiner); };
  }, []);
  const lignes = Array.from({ length: 24 }, (_, index) => [String(index + 1), noms[index % 4], classes[index % 4], index % 2 ? "Masculin" : "Féminin", `${(index + 1) * 125},00 $`, `${(index + 1) * 350000},00 FC`]);
  if (plus) lignes.push(["25", "Lukusa Mutombo Banza Kapinga Merveille", "4ème Humanité Commerciale et Gestion administrative", "Féminin", "1250000,00 $", "3500000000,00 FC"]);
  return <table className="w-full text-left text-sm" style={{ minWidth: innerWidth < 1000 ? 980 : 1900 }} data-tour={tour}><thead><tr className="border-b">{["N°", "Nom", "Classe", "Sexe", "Payé", "Reste"].map((titre) => <th key={titre} className="px-3 py-3">{prefixe}{titre}</th>)}</tr></thead>
    <tbody>{lignes.map((ligne) => <tr key={ligne[0]} className="border-t">{ligne.map((valeur, index) => <td key={index} className={`px-3 py-3 ${index > 3 ? "whitespace-nowrap" : ""}`}>{valeur}</td>)}</tr>)}</tbody></table>;
}

const cadre = (contenu: ReactNode) => <main className="grid h-screen min-w-0 content-start gap-4 overflow-y-auto bg-[#f6f8fb] p-3">{contenu}</main>;
const scenes: Record<string, () => ReactNode> = {
  horaire: () => cadre(<PublishedTimetableDrawerEntry user={user} school={school} year={year} />),
  simple: () => cadre(<ReliefTable simple><div className="overflow-x-auto rounded border bg-white"><Tableau /></div></ReliefTable>),
  accueil: () => cadre(<ReliefTable><div className="mt-3 overflow-x-auto"><Tableau /></div></ReliefTable>),
  seul: () => cadre(<StickyScrollTable><Tableau /></StickyScrollTable>),
  groupe: () => cadre(<StickyScrollGroup>{["", "Total ", "Cumul "].map((prefixe) => <StickyScrollTable key={prefixe}><Tableau prefixe={prefixe} /></StickyScrollTable>)}</StickyScrollGroup>),
};
createRoot(document.getElementById("root")!).render(scenes[scene]());
