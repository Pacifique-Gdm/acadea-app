// Demande de l'utilisateur (28/11/2026) : rubrique obligatoire dans la paie (comme la dépense), sous-rubrique juste en
// dessous ; « Fonctions concernées » n'est plus saisie (anciennes données gardées) ; texte court avec « Reste ».
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { rubricSpendBlockMessage, rubricSpendCheck } from "../AllocationRubricSelect";
import { subRubricBlocks, subRubricSpendCheck, subRubricSpendError } from "../AllocationSubRubricSelect";
import { subRubricPayload } from "../../modules/menu/SubRubricsPanel";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const form = read("./PersonnelPaymentForm.tsx"), control = read("../../modules/control/ControlModule.tsx"), panel = read("../../modules/menu/SubRubricsPanel.tsx");
const sub = { id: "1111111111111111", name: "Enseignant", availableMinor: 3000, functions: ["teacher"] };
const options = { required: true, currency: "USD", rubrics: [{ id: "simple", name: "École", availableMinor: 5000 }, { id: "personnel", name: "Personnel", availableMinor: 5000, subRubrics: [sub, { id: "UNALLOCATED", name: "Reste", availableMinor: 100 }] }] };

describe("Paie : rubrique obligatoire quand la répartition est activée", () => {
  it("bloque sans rubrique et pendant la vérification, avec un message court ; rien à bloquer sans répartition", () => {
    expect(rubricSpendBlockMessage(rubricSpendCheck({ options, error: "" }, "", 100))).toBe("Choisissez la rubrique d'imputation.");
    expect(rubricSpendBlockMessage(rubricSpendCheck({ options: undefined, error: "" }, "", 100))).toBe("Vérification de la répartition en cours. Réessayez dans un instant.");
    expect(rubricSpendBlockMessage(rubricSpendCheck({ options: { required: false, rubrics: [] }, error: "" }, "", 100))).toBe("");
    expect(rubricSpendBlockMessage(rubricSpendCheck({ options, error: "" }, "simple", 100))).toBe("");
  });
  it("rubrique sans sous-rubriques : pas de 2e champ ; avec sous-rubriques : sous-rubrique obligatoire", () => {
    expect(subRubricSpendCheck({ options }, "simple", "", 100)).toEqual({ kind: "none" });
    const missing = subRubricSpendCheck({ options }, "personnel", "", 100);
    expect(subRubricBlocks(missing)).toBe(true);
    expect(subRubricSpendError(missing)).toBe("Choisissez la sous-rubrique.");
    expect(subRubricBlocks(subRubricSpendCheck({ options }, "personnel", sub.id, 100))).toBe(false);
  });
  it("le formulaire bloque l'envoi et le bouton ; la sous-rubrique est juste sous la rubrique, avant le bénéficiaire", () => {
    expect(form).toContain("if (rubricBlockMessage) { setError(rubricBlockMessage); return; }");
    expect(form).toContain("!!rubricBlockMessage || subRubricBlocks(subRubricCheck)");
    const rubric = form.indexOf("<AllocationRubricSelect "), subField = form.indexOf("<AllocationSubRubricSelect "), beneficiary = form.indexOf(">Bénéficiaire<select");
    expect(rubric).toBeGreaterThan(0);
    expect(subField).toBeGreaterThan(rubric);
    expect(beneficiary).toBeGreaterThan(subField);
    expect(form.slice(form.indexOf("/>", rubric), subField).trim()).toBe("/>");
  });
  it("la dépense reste comme avant : rubrique puis sous-rubrique juste en dessous", () => {
    expect([...control.matchAll(/<AllocationRubricSelect [^\n]*\n\s*<AllocationSubRubricSelect /g)]).toHaveLength(2);
  });
});

describe("Répartition NON activée : dépense et paie exactement comme aujourd'hui", () => {
  const off = { options: { required: false, rubrics: [] }, error: "" };
  it("aucun champ rubrique ni sous-rubrique, rien d'obligatoire, rien de bloqué", () => {
    expect(rubricSpendCheck(off, "", 100)).toEqual({ kind: "not-required" });
    expect(rubricSpendBlockMessage(rubricSpendCheck(off, "", 100))).toBe("");
    expect(subRubricSpendCheck(off, "personnel", "", 100)).toEqual({ kind: "none" });
    expect(subRubricBlocks(subRubricSpendCheck(off, "personnel", "", 100))).toBe(false);
    // Les deux champs ne s'affichent que si le serveur dit la répartition activée.
    expect(read("../AllocationRubricSelect.tsx")).toContain("if (!options.required) return null;");
    expect(read("../AllocationSubRubricSelect.tsx")).toContain("if (!state.options?.required || !rubricId) return [];");
  });
  it("dépense et paie : la rubrique n'est envoyée que si elle a été choisie", () => {
    expect(form).toContain("...(allocationRubricId ? { allocationRubricId } : {}), ...(sendSubRubric ? { allocationSubRubricId: sendSubRubric } : {})");
    expect(control).toContain("...(allocationRubricId ? { allocationRubricId } : {}), ...(sendSubRubric ? { allocationSubRubricId: sendSubRubric } : {})");
  });
});

describe("Paie : plus de pré-choix de la sous-rubrique (décision du 28/11/2026)", () => {
  it("le caissier choisit lui-même ; changer de rubrique vide la sous-rubrique", () => {
    expect(form).not.toContain("proposedSubRubricId");
    expect(form).not.toContain("proposedFor");
    expect(form).toContain('onChange={(value) => { setAllocationRubricId(value); setAllocationSubRubricId(""); }}');
  });
});

describe("Formulaire des sous-rubriques", () => {
  it("n'affiche plus « Fonctions concernées » ; texte court avec « Reste »", () => {
    expect(panel).not.toContain("<legend");
    expect(panel).not.toContain("Fonctions concernées (facultatif");
    expect(panel).not.toContain("SUB_RUBRIC_FUNCTIONS.map");
    expect(panel).toContain("Le montant fixe est converti en %. Ce qui n'est pas réparti va dans « {SUB_REST_NAME} ».");
    expect(panel).not.toContain("Non affecté ({rubric.name})");
    expect(panel).toContain('{row.id === "UNALLOCATED" ? SUB_REST_NAME : row.name}');
  });
  it("anciennes données : les fonctions déjà enregistrées sont renvoyées sans changement ; une nouvelle ligne n'en a aucune", () => {
    expect(subRubricPayload([{ id: "1111111111111111", name: "Enseignant", mode: "percent", value: "50", functions: ["teacher", "service"] }, { name: "Craies", mode: "fixed", value: "2", functions: [] }]))
      .toEqual({ subRubrics: [{ id: "1111111111111111", name: "Enseignant", mode: "percent", basisPoints: 5000, functions: ["teacher", "service"] }, { name: "Craies", mode: "fixed", fixedMinor: 200, functions: [] }] });
    expect(panel).toContain("functions: [...(sub.functions ?? [])]");
  });
});
