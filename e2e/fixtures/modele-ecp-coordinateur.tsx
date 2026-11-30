import { createRoot } from "react-dom/client";
import { AdminDrawer } from "../../src/components/ui/AdminDrawer";
import { AllocationTemplateEditor } from "../../src/modules/coordination/AllocationTemplateEditor";
import type { TemplateForm, TemplateFormSub } from "../../src/services/coordinationAllocationTemplate";
import "../../src/styles.css";

/** Page d'essai locale « Modèle ECP » (aucune donnée réelle) : le serveur est simulé, le brouillon est le modèle ECP
 * Kinshasa 2026-2027 de la consigne, dans une coordination fictive de 19 écoles. Sert aux captures 320 et 1440. */
let id = 0;
const sid = (prefix: string) => `${prefix}${String(++id).padStart(8, "0")}`;
const line = (name: string, percent: string, extra: Partial<TemplateFormSub> = {}): TemplateFormSub => ({ id: sid("ligne"), name, percent, ...extra });
const assis = [line("Hiérarchie", "40"), line("PROVED", "10"), line("I.P.P.", "5"), line("Coordination provinciale", "10"),
  line("Directions provinciales", "3", { merged: [{ name: "DIPROCOPE", percent: "2" }, { name: "DIPROSERNIE", percent: "1" }] }),
  line("Sous-PROVED", "4"), line("Inspool secondaire", "3"), line("Inspool primaire", "3"), line("Sous-coordination", "15"), line("Coordination nationale", "2"),
  line("Antenne DINACOPE", "1"), line("Antenne SERNIE", "1"), line("Association des parents", "1"), line("Comité de suivi", "2")];
const form: TemplateForm = {
  name: "ECP Kinshasa 2026-2027",
  categories: [
    { id: "catmaternel", name: "Enseignement Maternel", section: "Maternelle", options: [] },
    { id: "catcteb0001", name: "Cycle terminal de l'Éducation de base", section: "CTEB", options: [] },
    { id: "catnormal01", name: "Enseignement normal", section: "Secondaire", options: [{ name: "Sciences", aliases: [] }, { name: "Pédagogie générale", aliases: [] }, { name: "Littéraire", aliases: [] }] },
    { id: "catcommerce", name: "Enseignement Secondaire Technique Social, Commercial et assimilé", section: "Secondaire", options: [{ name: "Secrétariat", aliases: [] }, { name: "Hôtellerie et Restauration", aliases: [] }, { name: "Commerciale et Gestion", aliases: ["COMM & GESTION", "Comm/Gest"] }] },
    { id: "catagricol1", name: "Enseignement Secondaire Agricole, Industriel, Arts et Métiers et assimilé", section: "Secondaire", options: ["Électricité", "Mécanique générale", "Construction", "Coupe et Couture", "Agriculture générale", "Électronique"].map((name) => ({ name, aliases: [] })) },
  ],
  rubrics: [
    { id: "fonction001", name: "Fonctionnement", subRubrics: [] },
    { id: "ecc00000001", name: "Frais ECC", subRubrics: [line("Synode national / ECC", "5"), line("Coordination nationale / ECP", "5"), line("Synode provincial ECC / Kinshasa", "20"), line("Coordination urbaine des ECP", "18"),
      line("Synode / Présidence communautaire", "5"), line("BCC / BCR / ECP", "25"), line("APEP urbaine", "2"), line("Avocat-conseil", "3"), line("Frais administratifs / supervision", "12"), line("Évaluation interne", "5")] },
    { id: "appui000001", name: "Appui aux besoins des enseignants", subRubrics: [line("Enseignants debout", "93"), line("Assis", "7", { children: assis })] },
  ],
  feeTypes: [{ id: "fraisscol01", label: "Frais scolaires", percents: {}, fixed: { ecc00000001: { usd: "", cdf: "20000" } },
    category: { fonction001: { catmaternel: { usd: "", cdf: "21000" }, catcteb0001: { usd: "", cdf: "35000" }, catnormal01: { usd: "", cdf: "50000" }, catcommerce: { usd: "", cdf: "58000" }, catagricol1: { usd: "", cdf: "75000" } } },
    rest: "appui000001" }],
  defaultPercents: {},
};
const schools = { sections: ["Maternelle", "Primaire", "CTEB", "Secondaire"], schoolCount: 19, sectionSchools: { Maternelle: 6, Primaire: 14, CTEB: 17, Secondaire: 17 },
  options: [["Sciences", 9], ["Pédagogie générale", 7], ["Littéraire", 4], ["Secrétariat", 3], ["Hôtellerie et Restauration", 2], ["Commerciale et Gestion", 11], ["COMM & GESTION", 2], ["Comm/Gest", 1],
    ["Électricité", 5], ["Mécanique générale", 3], ["Construction", 2], ["Coupe et Couture", 2], ["Agriculture générale", 1], ["Électronique", 1], ["Commerciale et Informatique", 2], ["Coiffure", 1]].map(([name, count]) => ({ name, schools: count })) };

window.fetch = async (_url, init) => {
  const body = JSON.parse(String(init?.body ?? "{}"));
  const reply = body.action === "allocation-template-read"
    ? { template: null, draft: { form, updatedAt: "2026-11-29T11:20:00.000Z" }, draftRevision: 1, currencies: ["CDF"], schools }
    : { revision: 2, updatedAt: new Date().toISOString() };
  return new Response(JSON.stringify(reply), { status: 200, headers: { "Content-Type": "application/json" } });
};

createRoot(document.getElementById("root")!).render(<AdminDrawer title="Modèles de répartition" width="wide" onClose={() => {}}><AllocationTemplateEditor /></AdminDrawer>);
