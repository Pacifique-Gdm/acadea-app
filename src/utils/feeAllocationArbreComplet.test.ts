// Lot « Arbre complet » (maquette v2 validée) : arbre du tableau et du PDF, PDF avec les noms du catalogue, partage d'une ligne.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MODEL_PENDING_LINE, allocationSubLines, allocationTreeView, treePercent, withCatalogNames, withModelStatus, type AllocationRow } from "./feeAllocationView";
import { CoordinationModelBanner } from "../modules/menu/CoordinationModelBanner";
import { feeAllocationPdfSections } from "./feeAllocationPdf";
import { allocationViewers, shareLineNames, shareTreeLines } from "../modules/menu/feeAllocationSharingState";
import type { AllocationShares, AllocationWorkspace } from "../services/feeAllocation";

const hex = (n: number) => String(n).padStart(16, "a");
const KIDS = ["Hiérarchie", "PROVED", "I.P.P.", "DIPROCOPE", "DIPROSERNIE", "Sous-PROVED", "Inspool secondaire", "Inspool primaire", "Sous-coordination", "Coordination nationale", "Antenne DINACOPE", "Antenne SERNIE", "Comité de suivi"];
const SHARES = [51, 10, 5, 2, 1, 4, 3, 3, 15, 2, 1, 1, 2];
const balance = { openingMinor: 0, subView: [
  { id: hex(1), name: "Enseignants debout", mode: "percent" as const, basisPoints: 9300, receivedMinor: 93000, spentMinor: 0, availableMinor: 93000 },
  { id: hex(2), name: "Enseignants assis", mode: "percent" as const, basisPoints: 700, receivedMinor: 7000, spentMinor: 0, availableMinor: 7000,
    children: KIDS.map((name, i) => ({ id: hex(100 + i), name, mode: "percent" as const, basisPoints: SHARES[i] * 100, receivedMinor: 70 * SHARES[i], spentMinor: 0, availableMinor: 70 * SHARES[i],
      ...(i === 0 ? { mergedFrom: [{ name: "Hiérarchie", basisPoints: 4000 }, { name: "Coordination provinciale", basisPoints: 1000 }, { name: "Association des parents", basisPoints: 100 }] } : {}) })) },
  { id: "UNALLOCATED", name: "Non affecté (Appui)", receivedMinor: 0, spentMinor: 0, availableMinor: 0 }] };
const financial = { receivedMinor: 100000, spentMinor: 0, availableMinor: 100000, openingMinor: 0, arrearsMinor: 0, cumulativeReceivedMinor: 100000, cumulativeSpentMinor: 0, formerMinor: 0 };
const row = (extra: Partial<AllocationRow> = {}) => ({ key: "s/y/3/r", schoolId: "s", schoolName: "École", yearName: "2026-2027", feeName: "Frais", classLabel: "Toutes", currency: "CDF",
  rubricName: "Appui aux besoins des enseignants", amountMinor: 100000, percent: 0, config: {}, stale: false, table: 1, rubricId: "r", financial: { ...financial }, ...extra }) as unknown as AllocationRow;

describe("arbre complet : lignes de l'arbre", () => {
  const lines = allocationSubLines(balance, "CDF")!;
  it("nom sans pourcentage, pourcentage à part, « regroupe : … » seulement sur la ligne regroupée", () => {
    expect(lines[0].tree).toEqual({ label: "Enseignants debout", share: "93 %" });
    expect(lines[0].name).toBe("Enseignants debout (93 %)");
    const kids = lines[1].children!;
    expect(kids.map((kid) => kid.tree!.label)).toEqual(KIDS);
    expect(kids[0].tree).toEqual({ label: "Hiérarchie", share: "51 %", merged: "Hiérarchie 40 % · Coordination provinciale 10 % · Association des parents 1 %" });
    expect(kids.slice(1).every((kid) => !kid.tree!.merged)).toBe(true);
  });
  it("vue du personnel : case « % » vide pour une ligne partagée seule (pas de « 0 % »)", () => {
    expect(treePercent(row({ rubricName: "Frais de l'ECC ↳ Coordination Communautaire ↳↳ Hiérarchie", percentLabel: "0 %" }))).toBe("");
    expect(treePercent(row({ percentLabel: "65 %" }))).toBe("65 %");
  });
  it("arbre seulement après l'activation et avec des lignes « ↳ » ; avant, rien ne change", () => {
    expect(allocationTreeView([row({ subLines: lines })])).toBe(true);
    expect(allocationTreeView([row()])).toBe(false);
    expect(allocationTreeView([row({ subLines: lines, financial: undefined })])).toBe(false);
  });
});

describe("arbre complet : PDF", () => {
  const lines = allocationSubLines(balance, "CDF")!;
  const pdf = (rows: AllocationRow[]) => feeAllocationPdfSections(rows, "Frais : Tous les frais", "École · 2026-2027").join("");
  it("colonne « % » à part, nom sans « (x %) », « Total FC », « regroupe : … » sous le nom, et les 13 lignes « ↳↳ » en entier, dans l'ordre", () => {
    const html = pdf([row({ subLines: lines.flatMap((line) => [line, ...(line.children ?? []).map((kid) => ({ ...kid, level: 3 as const, parentId: line.id }))]) })]);
    expect(html).toContain("Total (FC) : prévu");
    expect(html).not.toContain("Total CDF");
    expect(html).toMatch(/<span class="cell-inner">%<\/span>/);
    expect(html).not.toContain("(93 %)");
    expect(html).toMatch(/↳ Enseignants debout<\/span><\/td><td[^>]*><span class="cell-inner">93 %</);
    // Sous le nom (et non à côté) : le nom et le texte gris sont dans un même bloc.
    expect(html).toContain("<span class=\"cell-inner\"><span style=\"display: block\">  ↳↳ Hiérarchie<span style=\"display: block; color: #64748b; font-size: 0.85em\" data-merged-lines>regroupe : Hiérarchie 40 % · Coordination provinciale 10 % · Association des parents 1 %</span></span></span>");
    const positions = KIDS.map((name) => html.indexOf(`↳↳ ${name}<`));
    expect(positions.every((at) => at > 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(positions).toHaveLength(13);
    expect(html).not.toMatch(/[⁡⁢⁤]/);
  });
  it("sans ligne « ↳ » : pas de colonne « % », mais « Total FC » partout (correction 3 de Pacifique)", () => {
    const html = pdf([row()]);
    expect(html).toContain("Total (FC) : prévu");
    expect(html).not.toMatch(/<span class="cell-inner">%<\/span>/);
  });
  it("le PDF prend le nouveau nom d'une rubrique renommée (noms du catalogue, comme l'écran)", () => {
    const workspace = { rubricCatalog: [{ id: "r", name: "Frais de l'ECC", hidden: false }],
      ledger: { rubrics: [{ id: "r", name: "20 000 FC" }] }, forecast: { rows: [{ rubricId: "r", rubricName: "20 000 FC" }] } } as unknown as AllocationWorkspace;
    const [named] = withCatalogNames([workspace]);
    expect(named.ledger!.rubrics[0].name).toBe("Frais de l'ECC");
    expect((named.forecast!.rows[0] as { rubricName: string }).rubricName).toBe("Frais de l'ECC");
    const drawer = readFileSync(new URL("../modules/menu/FeeAllocationDrawer.tsx", import.meta.url), "utf8");
    expect(drawer).toContain("const freshRows = projectAllocations(withCatalogNames(fresh), filter);");
    expect(drawer).toContain("const named = useMemo(() => withCatalogNames(workspaces), [workspaces]);");
  });
});

describe("arbre complet : partage d'une seule ligne", () => {
  const rubric = { id: "r".repeat(32), name: "Appui", subRubrics: [{ id: hex(1), name: "Debout" }, { id: hex(2), name: "Assis", children: [{ id: hex(3), name: "Hiérarchie" }, { id: hex(4), name: "PROVED" }] }, { id: "UNALLOCATED", name: "Reste" }] };
  it("toutes les lignes dans l'ordre du tableau, avec leur nom complet ; « Reste » n'est pas partageable seul", () => {
    expect(shareTreeLines(rubric).map((line) => [line.depth, line.name])).toEqual([[1, "Debout"], [1, "Assis"], [2, "Hiérarchie"], [2, "PROVED"]]);
    expect(shareLineNames([rubric]).get(`${rubric.id}:${hex(2)}:${hex(3)}`)).toBe("Appui ↳ Assis ↳↳ Hiérarchie");
  });
  it("l'onglet « Partage répartition » liste les lignes de chaque personne, et « Tout le personnel » pour une ligne partagée à tous", () => {
    const debout = `${rubric.id}:${hex(1)}`, hierarchie = `${rubric.id}:${hex(2)}:${hex(3)}`;
    const shares: AllocationShares = { schoolId: "s", schoolYearId: "y", revision: "r", rubrics: { f: { all: true } },
      lines: { [debout]: { all: false, userIds: ["mbuyi"] }, [hierarchie]: { all: true, exceptUserIds: ["mbuyi"] } },
      staff: [{ id: "mbuyi", name: "MBUYI Jean", role: "teacher" }, { id: "nsimba", name: "NSIMBA Paul", role: "study_director" }] };
    const viewers = allocationViewers(shares, new Map([["f", "Frais de fonctionnement"], ...shareLineNames([rubric])]));
    expect(viewers.map((v) => [v.label, v.rubricIds, v.lineKeys])).toEqual([
      ["Tout le personnel", ["f"], [hierarchie]], ["MBUYI Jean", ["f"], [debout]], ["NSIMBA Paul", ["f"], [hierarchie]]]);
  });
});

describe("arbre complet : Coordination (bandeau, ligne grise, « (modèle : …) »)", () => {
  const lines = allocationSubLines(balance, "CDF")!;
  const schools = { s: { rubrics: { r: { modelName: "Appui (modèle)", subModelNames: { [hex(1)]: "Enseignants debout (modèle)" } }, p: { pendingSubs: true } } } };
  it("noms du modèle et attente des sous-rubriques, sans changer aucun montant", () => {
    const rows = [row({ subLines: lines }), row({ key: "s/y/3/p", rubricId: "p", rubricName: "20 000 FC" })];
    const marked = withModelStatus(rows, schools);
    expect(marked[0].modelName).toBe("Appui (modèle)");
    expect(marked[0].subLines![0].tree!.modelName).toBe("Enseignants debout (modèle)");
    expect(marked[1].modelPending).toBe(true);
    const money = (items: AllocationRow[]) => JSON.stringify(items.map((item) => [item.amountMinor, item.financial, item.subLines?.map((line) => [line.cumulativeReceivedMinor, line.availableMinor])]));
    expect(money(marked)).toBe(money(rows));
    expect(withModelStatus(rows, undefined)).toBe(rows);
  });
  it("PDF : ligne grise en italique sous la rubrique en attente, et « (modèle : …) »", () => {
    const html = feeAllocationPdfSections(withModelStatus([row({ subLines: lines }), row({ key: "s/y/3/p", rubricId: "p", rubricName: "20 000 FC" })], schools), "Frais", "École").join("");
    const pending = MODEL_PENDING_LINE.split("'")[0];
    expect(html).toContain(pending);
    expect(html).toContain('<td style="color: #64748b; font-style: italic" data-model-pending-pdf-row class=');
    expect(html.indexOf("20 000 FC")).toBeLessThan(html.indexOf(pending));
    expect(html).toContain("Appui aux besoins des enseignants (modèle : Appui (modèle))");
    expect(html).toContain("↳ Enseignants debout (modèle : Enseignants debout (modèle))");
    expect(html).not.toMatch(/\u206f/);
  });
  it("bandeau : version, X écoles sur Y, et les écoles qui ne l'ont pas appliqué", () => {
    const html = renderToStaticMarkup(createElement(CoordinationModelBanner, { status: { version: 1, total: 19, applied: 1, notApplied: ["INSTITUT KINGU / CBCO", "INSTITUT MFUTA", "C", "D"] } }));
    expect(html).toContain("Modèle de la coordination (version 1) appliqué par 1 école sur 19");
    expect(html).toContain("Écoles qui ne l&#x27;ont pas encore appliqué : INSTITUT KINGU / CBCO, INSTITUT MFUTA, … (2 autres).");
    expect(html).toContain("Voir la liste");
    expect(renderToStaticMarkup(createElement(CoordinationModelBanner, { status: { version: 0 } }))).toBe("");
  });
});
