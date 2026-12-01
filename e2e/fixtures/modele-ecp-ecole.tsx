import { createRoot } from "react-dom/client";
import { AdminDrawer } from "../../src/components/ui/AdminDrawer";
import { AllocationModelScreen } from "../../src/modules/menu/FeeAllocationModel";
import type { SchoolAllocationModel } from "../../src/services/feeAllocationModel";
import "../../src/styles.css";

/** Page d'essai locale « Modèle ECP », écran de l'école (aucune donnée réelle, rien n'est envoyé) :
 * C.S. fictive avec maternelle, primaire et secondaire, comme la maquette. Sert aux captures 320 et 1440. */
const fc = (amount: number) => ({ fixedCdfMinor: amount * 100 });
const pct = (value: number) => ({ basisPoints: Math.round(value * 100) });
const assis = [["Hiérarchie", 40], ["PROVED", 10], ["Directions provinciales", 3]].map(([name, value], i) => ({ id: `assis${i}`, name: String(name), ...pct(Number(value)) }));
const template = {
  version: 1, name: "ECP Kinshasa 2026-2027",
  categories: [
    { id: "catmaternel", name: "Enseignement Maternel", section: "Maternelle" as const, options: [] },
    { id: "catcteb0001", name: "Cycle terminal de l'Éducation de base", section: "CTEB" as const, options: [] },
    { id: "catnormal01", name: "Enseignement normal", section: "Secondaire" as const, options: [{ name: "Pédagogie générale", aliases: [] }] },
    { id: "catcommerce", name: "Ens. Sec. Technique Social, Commercial et assimilé", section: "Secondaire" as const, options: [{ name: "Commerciale et Gestion", aliases: ["COMM & GESTION"] }] },
    { id: "catagricol1", name: "Ens. Sec. Agricole, Industriel, Arts et Métiers et assimilé", section: "Secondaire" as const, options: [{ name: "Électricité", aliases: [] }] },
  ],
  rubrics: [
    { id: "fonction001", name: "Fonctionnement", subRubrics: [] },
    { id: "ecc00000001", name: "Frais ECC", subRubrics: [{ id: "synodeprov1", name: "Synode provincial ECC / Kinshasa", ...pct(20) }, { id: "bcc00000001", name: "BCC / BCR / ECP", ...pct(25) }] },
    { id: "appui000001", name: "Appui aux besoins des enseignants", subRubrics: [{ id: "debout00001", name: "Enseignants debout", ...pct(93) }, { id: "assis000001", name: "Assis", ...pct(7), subRubrics: assis }] },
  ],
  feeTypes: [{ id: "fraisscol01", label: "Frais scolaires", allocations: [
    { rubricId: "fonction001", mode: "category" as const, byCategory: { catmaternel: fc(21000), catcteb0001: fc(35000), catnormal01: fc(50000), catcommerce: fc(58000), catagricol1: fc(75000) } },
    { rubricId: "ecc00000001", mode: "fixed" as const, ...fc(20000) },
    { rubricId: "appui000001", mode: "rest" as const },
  ] }],
  defaultAllocations: [],
};
let n = 0;
const fee = (name: string, className: string, amount: number, option = "", typeId = "fraisscol01") => ({ id: `frais${++n}`, name, label: name, amountMinor: amount * 100, draftRevision: 0, rubrics: [],
  className, classOptionKey: option ? `${className}::option::${option}` : null, typeId });
const model = { schoolId: "s", schoolYearId: "y", currency: "CDF", coordinationName: "Coordination ECP fictive", template, copy: null, active: false, lockedCount: 0, catalog: [],
  fees: [fee("Frais scolaires", "Maternelle 1", 150000), fee("Frais scolaires", "4ème Primaire", 10000, "", "default"), fee("Frais scolaires", "7ème CTEB", 200000),
    fee("Frais scolaires", "3ème Humanité", 300000, "COMM & GESTION"), fee("Frais scolaires", "4ème Humanité", 320000, "Électricité"),
    fee("Frais scolaires", "2ème Humanité", 60000, "Pédagogie générale"), fee("Frais scolaires", "2ème Humanité", 280000, "Coiffure"), fee("Frais de bulletin", "3ème Humanité", 5000, "COMM & GESTION", "default")] } as unknown as SchoolAllocationModel;

createRoot(document.getElementById("root")!).render(<AdminDrawer title="Répartition des frais" width="wide" onClose={() => {}}><AllocationModelScreen model={model} onClose={() => {}} onSaved={() => {}} /></AdminDrawer>);
