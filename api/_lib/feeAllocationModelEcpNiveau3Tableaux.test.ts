// « Modèle ECP » (30/11/2026) — version 3, maquette validée par Pacifique : lignes « ↳↳ » (sous-sous-rubriques) dans les
// tableaux 1, 2, 3 et le PDF ; la part de l'ouverture et « Répartir le Reste » descendent au 3e niveau. Exemples chiffrés
// validés : ouverture 123 456,78 → Assis 8 641,97 → 3 456,78 / 864,19 / 259,25 / Reste 4 061,75 ; Reste 12 345,67 →
// Assis 864,19 → 345,67 / 86,41 / 25,92 / Reste 406,19. Les anciennes données (sans 3e niveau) gardent les mêmes chiffres.
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { completeAllocationFixture } from "./feeAllocationLifecycle.test.js";
import { manageFeeAllocationLifecycle } from "./feeAllocationLifecycle.js";
import { manageFeeAllocationRubrics } from "./feeAllocationRubrics.js";
import { executeFinancialOperation } from "./financialTransactions.js";
import { reconcileFixture } from "./feeAllocationTestHelpers.js";
import { buildAllocationWorkspace } from "./feeAllocationPhase2.js";
import { SUB_REST_PHRASE, SUB_RUBRICS_PHRASE, childAmountShares, subRestShares } from "./feeAllocationSubRubrics.js";
import { CHILD_LINES_LEGEND, buildAllocationTables, projectAllocations, type AllocationRow, type AllocationSubLine } from "../../src/utils/feeAllocationView";
import { feeAllocationPdfSections } from "../../src/utils/feeAllocationPdf";
import type { AllocationWorkspace } from "../../src/services/feeAllocation";

const admin = { uid: "admin", role: "school_admin", schoolId: "school" }, cashier = { uid: "cashier", role: "cashier", schoolId: "school" };
const at = "2026-11-13T10:00:00.000Z", rubricId = "a".repeat(32);
let sequence = 0;
afterEach(() => { vi.useRealTimers(); });

const children = [{ id: "4".repeat(16), name: "Hiérarchie", mode: "percent" as const, basisPoints: 4000 }, { id: "5".repeat(16), name: "PROVED", mode: "percent" as const, basisPoints: 1000 },
  { id: "6".repeat(16), name: "Directions provinciales", mode: "percent" as const, basisPoints: 300 }];

describe("3e niveau : exemples chiffrés validés", () => {
  it("ouverture : Assis 8 641,97 → Hiérarchie 3 456,78, PROVED 864,19, Directions 259,25, Reste (Assis) 4 061,75", () => {
    const lines = childAmountShares(children, 864197, undefined, "assis");
    expect(lines.map((line) => line.amountMinor)).toEqual([345678, 86419, 25925]);
    expect(864197 - lines.reduce((n, line) => n + line.amountMinor, 0)).toBe(406175);
  });
  it("« Répartir le Reste » : 12 345,67 → Assis 864,19 → 345,67 / 86,41 / 25,92, Reste (Assis) 406,19", () => {
    const [assis] = subRestShares([{ id: "1".repeat(16), name: "Assis", mode: "percent", basisPoints: 700, children }], 1234567, undefined);
    expect(assis.amountMinor).toBe(86419);
    expect(assis.children.map((line: { amountMinor: number }) => line.amountMinor)).toEqual([34567, 8641, 2592]);
    expect(86419 - assis.children.reduce((n: number, line: { amountMinor: number }) => n + line.amountMinor, 0)).toBe(40619);
    // Sans 3e niveau : exactement la même ligne qu'avant (aucune clé « children »).
    expect(subRestShares([{ id: "1".repeat(16), name: "Assis", mode: "percent", basisPoints: 700 }], 1234567, undefined)).toEqual([{ subRubricId: "1".repeat(16), name: "Assis", amountMinor: 86419 }]);
  });
  it("montant fixe : converti en % avec le prévu, jamais plus que le montant reçu", () => {
    const planned = { planned: { 1: new Map([["assis", 1000]]), 2: new Map() }, childPlanned: { 1: new Map([["f".repeat(16), 250]]), 2: new Map() } };
    const lines = childAmountShares([{ id: "f".repeat(16), name: "Fixe", mode: "fixed", fixedMinor: 100 }, ...children.slice(0, 1)], 999, planned, "assis");
    expect(lines.map((line) => line.amountMinor)).toEqual([249, 399]);
    expect(childAmountShares(children, 0, undefined, "assis").every((line) => line.amountMinor === 0)).toBe(true);
  });
});

/** École d'essai (fictive) : ouverture de 25 $, un paiement avant les sous-rubriques (il reste dans « Reste »), puis un
 * élève normal, un cas social, une dépense sur Assis et « Répartir le Reste » — avec ou sans 3e niveau sous « Assis ». */
async function school(withChildren: boolean) {
  const db = completeAllocationFixture();
  const lifecycle = (action: string, extra = {}) => manageFeeAllocationLifecycle({ db, caller: admin, now: at, body: { action, requestId: `niveau3-tab-${++sequence}-request`, ...extra } });
  await lifecycle("publish-configuration", { versionId: "version" });
  db.records.set("payments/old", { schoolId: "school", schoolYearId: "year", currency: "USD", amount: 25, createdAt: "2026-11-01", provenance: "financial-api", clientRequestIdHash: "proof" });
  await reconcileFixture(db, admin, at);
  const opening = await lifecycle("prepare-opening", { cashCountMinor: 2500, lines: [{ rubricId, amountMinor: 2500 }], confirmation: "RAPPROCHER LA CAISSE" });
  await lifecycle("approve-opening", { openingId: opening.openingId, confirmation: "APPROUVER LE RAPPROCHEMENT" });
  await lifecycle("activate", { openingId: opening.openingId, confirmation: "ACTIVER LA REPARTITION FICTIVE" });
  db.records.set("feeAllocationRubricCatalogs/school__year", { schoolId: "school", schoolYearId: "year" });
  db.records.set(`feeAllocationRubrics/${rubricId}`, { id: rubricId, schoolId: "school", schoolYearId: "year", name: "Appui", hidden: false });
  const pay = (studentId: string, amount: number, key: string) => executeFinancialOperation({ db, caller: cashier, now: "2026-11-13T11:00:00.000Z",
    body: { action: "create-payment", schoolYearId: "year", studentId, feeTypeId: "fee", amount, clientRequestId: key } });
  await pay("student", 10, "niveau3-tab-before-0001");
  const subRubrics = [{ name: "Enseignants debout", mode: "percent", basisPoints: 9300, functions: [] },
    { name: "Assis", mode: "percent", basisPoints: 700, functions: [], ...(withChildren ? { children: children.map((child) => ({ name: child.name, mode: child.mode, basisPoints: child.basisPoints })) } : {}) }];
  const { rubric } = await manageFeeAllocationRubrics({ db, caller: admin, now: at, body: { action: "save-sub-rubrics", rubricId, confirmation: SUB_RUBRICS_PHRASE, requestId: `niveau3-tab-${++sequence}-request`, subRubrics } });
  await pay("student", 30, "niveau3-tab-normal-0001");
  db.records.set("students/social", { ...structuredClone(db.records.get("students/student")), id: "social", financialSupport: { d: { id: "d", schoolYearId: "year", lines: { fee: { reductionMinor: 5000 } } } } });
  await pay("social", 25, "niveau3-tab-social-0001");
  await executeFinancialOperation({ db, caller: cashier, now: "2026-11-13T12:00:00.000Z", body: { action: "create-expense", schoolYearId: "year", amount: 0.5, category: "Fournitures", description: "Achat",
    beneficiary: "Fournisseur", paymentMethod: "Espèces", clientRequestId: "niveau3-tab-expense-0001", allocationRubricId: rubricId,
    allocationSubRubricId: withChildren ? `${rubric.subRubrics[1].id}/${rubric.subRubrics[1].children[0].id}` : rubric.subRubrics[1].id } });
  delete db.records.get("students/social").financialSupport;
  const redistributed = await manageFeeAllocationRubrics({ db, caller: admin, now: "2026-11-13T12:10:00.000Z", body: { action: "redistribute-sub-rest", rubricId, confirmation: SUB_REST_PHRASE, requestId: `niveau3-tab-${++sequence}-request` } });
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-11-13T12:30:00.000Z"));
  try {
    const workspace = await buildAllocationWorkspace({ db, caller: admin, school: db.records.get("schools/school"), schoolId: "school", body: {}, retryPending: false }) as unknown as AllocationWorkspace;
    const rows = projectAllocations([workspace], { kind: "fee", value: "", from: "", to: "" });
    return { workspace, rows, tables: buildAllocationTables(rows), redistributed, assisId: rubric.subRubrics[1].id as string };
  } finally { vi.useRealTimers(); }
}

const FIELDS = ["plannedMinor", "receivedMinor", "openingMinor", "cumulativeReceivedMinor", "cumulativeSpentMinor", "availableMinor"] as const;
const mine = (rows: AllocationRow[]) => rows.filter((row) => row.rubricId === rubricId);
/** Lignes « ↳ » sans leur identifiant ni les informations du 3e niveau, pour comparer avec/sans 3e niveau. */
const subOnly = (lines: AllocationSubLine[] | undefined) => (lines ?? []).filter((line) => line.level !== 3).map((line) => {
  const copy: Partial<AllocationSubLine> = { ...line };
  for (const key of ["id", "children", "restName", "plannedDetail"] as const) delete copy[key];
  return copy;
});

describe("3e niveau : tableaux 1, 2, 3 et PDF de bout en bout", () => {
  it("dans chaque tableau et chaque colonne, les lignes « ↳↳ » (Reste compris) font exactement leur ligne « ↳ » ; aucun trou", async () => {
    const { tables } = await school(true);
    const checked: string[] = [];
    for (const [name, rows] of [["1", tables.one], ["2", tables.two], ["3", tables.three]] as const) for (const row of mine(rows)) {
      const lines = row.subLines ?? [];
      const assis = lines.find((line) => line.name.startsWith("Assis"))!;
      const kids = lines.filter((line) => line.level === 3 && line.parentId === assis.id);
      // Ordre de la maquette : Assis, puis ses 3 lignes « ↳↳ », puis « Reste (Assis) ».
      expect(kids.map((line) => line.name)).toEqual(["Hiérarchie (40 %)", "PROVED (10 %)", "Directions provinciales (3 %)", "Reste (Assis)"]);
      expect(lines.indexOf(kids[0])).toBe(lines.indexOf(assis) + 1);
      for (const field of FIELDS) {
        if (assis[field] === null || assis[field] === undefined) { expect(kids.every((line) => line[field] === null || line[field] === undefined), `${name}/${field}`).toBe(true); continue; }
        expect(kids.reduce((n, line) => n + (line[field] ?? 0), 0), `tableau ${name}, ${field}`).toBe(assis[field]);
        checked.push(`${name}/${field}`);
      }
      // Les lignes « ↳ » (sans les « ↳↳ ») font toujours la rubrique : le 3e niveau n'est pas compté deux fois.
      for (const field of ["openingMinor", "cumulativeReceivedMinor", "cumulativeSpentMinor", "availableMinor"] as const) {
        expect(lines.filter((line) => line.level !== 3).reduce((n, line) => n + (line[field] ?? 0), 0), `tableau ${name}, rubrique ${field}`).toBe(row.financial![field]);
      }
    }
    expect(checked.length).toBeGreaterThanOrEqual(15);
  });

  it("ouverture et « Répartir le Reste » descendent au 3e niveau (arrondi vers le bas, le reste dans « Reste (Assis) »)", async () => {
    const { tables, redistributed, assisId } = await school(true);
    const three = mine(tables.three)[0].subLines!;
    const assis = three.find((line) => line.name.startsWith("Assis"))!, kids = three.filter((line) => line.level === 3);
    expect(assis.openingMinor).toBeGreaterThan(0);
    expect(kids.slice(0, 3).map((line) => line.openingMinor)).toEqual(childAmountShares(children, assis.openingMinor!, undefined, "x").map((line) => line.amountMinor));
    const line = redistributed.redistributed.lines.find((item: { subRubricId: string }) => item.subRubricId === assisId);
    expect(line.amountMinor).toBeGreaterThan(0);
    expect(line.children.map((child: { amountMinor: number }) => child.amountMinor)).toEqual(childAmountShares(children, line.amountMinor, undefined, "x").map((child) => child.amountMinor).filter((value) => value > 0));
    // La dépense de 0,50 $ sur Hiérarchie est dans la ligne « ↳↳ Hiérarchie » du tableau 3.
    expect(kids[0].cumulativeSpentMinor).toBe(50);
    // Les paiements reçus après la création descendent aussi : chaque « ↳↳ » a sa part (pas tout dans « Reste »).
    expect(kids.slice(0, 3).every((line) => line.cumulativeReceivedMinor > 0)).toBe(true);
    expect(kids[0].cumulativeReceivedMinor).toBeGreaterThan(kids[1].cumulativeReceivedMinor);
  });

  it("anciennes données (sans 3e niveau) : mêmes totaux, mêmes lignes « ↳ » au centime ; PDF identique pour les totaux", async () => {
    const before = await school(false), after = await school(true);
    expect(before.rows.flatMap((row) => row.subLines ?? []).some((line) => line.level === 3)).toBe(false);
    for (const key of ["one", "two", "three"] as const) {
      expect(mine(after.tables[key]).map((row) => row.financial), key).toEqual(mine(before.tables[key]).map((row) => row.financial));
      expect(mine(after.tables[key]).map((row) => subOnly(row.subLines)), key).toEqual(mine(before.tables[key]).map((row) => subOnly(row.subLines)));
    }
    const pdf = (rows: AllocationRow[]) => feeAllocationPdfSections(rows, "Frais : Tous les frais", "École · 2026-2027").join("");
    const old = pdf(before.rows), now = pdf(after.rows);
    expect(now.match(/Total USD : prévu[^<]*/g)).toEqual(old.match(/Total USD : prévu[^<]*/g));
    expect(old).not.toContain("↳↳");
    expect(old).not.toContain(CHILD_LINES_LEGEND);
    // PDF : lignes « ↳↳ » décalées et légende, seulement quand le 3e niveau existe.
    expect(now).toMatch(/\u00a0\u00a0↳↳ Hiérarchie<\/span><\/td><td[^>]*><span class="cell-inner">40 %</);
    expect(now).toContain("↳↳ Reste (Assis)");
    expect(now).toContain(CHILD_LINES_LEGEND);
  });

  it("PDF (maquette) : lignes « ↳↳ » sur fond bleuté, plus petites, « ↳↳ Reste » en italique ; sans 3e niveau, aucun style ajouté", async () => {
    const before = await school(false), after = await school(true);
    const pdf = (rows: AllocationRow[]) => feeAllocationPdfSections(rows, "Frais : Tous les frais", "École · 2026-2027").join("");
    const now = pdf(after.rows), old = pdf(before.rows);
    const styled = [...now.matchAll(/<tr>((?:(?!<\/tr>)[\s\S])*)<\/tr>/g)].map((match) => match[1]).filter((row) => row.includes("data-child-rubric-pdf-row"));
    // 3 tableaux × 4 lignes « ↳↳ » (Hiérarchie, PROVED, Directions, Reste) ; toutes les cellules de la ligne ont le style.
    expect(styled).toHaveLength(12);
    for (const row of styled) expect(row.match(/<td /g)!.length).toBe(row.match(/data-child-rubric-pdf-row/g)!.length);
    expect(styled.filter((row) => row.includes("font-style: italic")).every((row) => row.includes("↳↳ Reste (Assis)"))).toBe(true);
    expect(styled.filter((row) => row.includes("font-style: italic"))).toHaveLength(3);
    // Les marques invisibles ne restent jamais dans le PDF ; les lignes « ↳ » et les rubriques ne changent pas.
    expect(now).not.toMatch(/[\u2062\u2064]/);
    expect(old).not.toContain("data-child-rubric-pdf-row");
    expect(old).not.toMatch(/[\u2062\u2064]/);
  });

  it("drawer et détail : lignes « ↳↳ » plus à droite, légende à part, titre « ↳↳ » ; les lignes lues par les anciens tests restent", () => {
    const drawer = readFileSync(new URL("../../src/modules/menu/FeeAllocationDrawer.tsx", import.meta.url), "utf8");
    expect(drawer).toContain('{sub.level === 3 && <td className="border-b border-l-[3px] border-l-indigo-300 p-2 pl-10"><TreeArrowName text="↳↳" /> {treeLabel(sub, rows)}{mergedNote(sub, rows)}</td>}');
    expect(drawer).toContain('<td className="border-b p-2 pl-6"><TreeArrowName text="↳" /> {treeLabel(sub, rows)}{mergedNote(sub, rows)}</td>');
    expect(drawer).toContain("[&>td:nth-child(2)]:hidden");
    expect(drawer).toContain("data-child-lines-legend><TreeArrowName text={CHILD_LINES_LEGEND} /></p>}");
    // Tableau 3 sur ordinateur (1440 px) : plus de largeur minimale, colonnes resserrées, tout est visible.
    expect(drawer).toContain("xl:min-w-0 xl:text-xs");
    const detail = readFileSync(new URL("../../src/modules/menu/SubRubricDetail.tsx", import.meta.url), "utf8");
    expect(detail).toContain("data-child-rubric-detail");
    expect(detail).toContain("data-redistribute-child");
  });
});
