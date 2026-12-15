// Passage d'année 1.75.0 : défauts d'écran trouvés à la relecture de la PR 306.
import { isValidElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppData, AppUser, School, SchoolYear } from "../../types";
import type { ArchivedStudentsImportStatus } from "../../services/provisioning";
import { ArchivedStudentsImportDrawer, passageCards, pendingFinalistIds, summarize } from "./ArchivedStudentsImportDrawer";
import { PASSAGE_PDF_STUDENT_COLUMNS } from "./YearPassageConsultation";
import { pdfTable } from "../../utils/pdf";
import { subscribeToExamPendingStudents } from "../../services/schoolSubclasses";

const harness = vi.hoisted(() => ({ index: 0, values: [] as unknown[], sets: [] as Array<[number, unknown]>, request: vi.fn(), filters: [] as unknown[][] }));
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useState: (initial: unknown) => { const index = harness.index++; return [index < harness.values.length ? harness.values[index] : initial, (value: unknown) => harness.sets.push([index, value])]; },
  useRef: (initial: unknown) => ({ current: initial }),
  useEffect: () => undefined,
  useCallback: (callback: unknown) => callback,
}));
vi.mock("../../services/provisioning", () => ({ requestArchivedStudentsImport: harness.request }));
vi.mock("../../services/firestoreData", () => ({ loadFirestoreYearData: vi.fn() }));
vi.mock("../../firebase", () => ({ db: {} }));
vi.mock("@firebase/firestore", () => ({
  collection: (_db: unknown, name: string) => name, where: (...filter: unknown[]) => filter,
  query: (_collection: unknown, ...filters: unknown[][]) => { harness.filters = filters; return {}; },
  onSnapshot: (_query: unknown, next: (value: unknown) => void) => { next({ docs: [
    { id: "a", data: () => ({ status: "pending", schoolYearId: "old" }) }, { id: "b", data: () => ({ status: "passed", schoolYearId: "new" }) }] }); return () => undefined; },
}));

const pupil = (id: string, className: string, extra = {}) => ({ id, name: id, matricule: id, className, nextClassName: null, terminal: className === "4ème Humanité", ...extra });
const status = {
  status: "ready", sourceCount: 4, uniqueCount: 4, skippedCount: 1, importedCount: 0, existingCount: 0, remaining: 4, complete: false, revision: "r1", sourceYearId: "old", schoolYearId: "new", groups: [],
  roster: [pupil("PASSE", "3ème Humanité"), pupil("FINALA", "4ème Humanité"), pupil("FINI", "4ème Humanité", { terminalDecision: "completed" }), pupil("INSCRIT", "4ème Humanité", { terminalDecision: "reenrolled" })],
} as ArchivedStudentsImportStatus;

const texts = (node: ReactNode): string => Array.isArray(node) ? node.map(texts).join("") : isValidElement<{ children?: ReactNode }>(node) ? texts(node.props.children) : typeof node === "string" || typeof node === "number" ? String(node) : "";
function descendants(node: ReactNode): Array<{ type: unknown; props: Record<string, unknown> }> {
  if (Array.isArray(node)) return node.flatMap(descendants);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...descendants(node.props.children as ReactNode)];
}
/** États de l'écran, dans l'ordre : année, phrase, statut, erreur, erreur de chargement, relance, occupé, vérification, fini, décisions, gardés, redoublants, étape. */
function screen(current: ArchivedStudentsImportStatus, step: number, { finished = false, phrase = "", decisions = {} } = {}) {
  harness.index = 0;
  harness.values = ["old", phrase, current, "", false, false, false, false, finished, decisions, new Set(["FINALA"]), new Set(["PASSE"]), step];
  const year = { id: "new", schoolId: "school", name: "2027-2028", status: "active" } as SchoolYear;
  const school = { id: "school", name: "École", activeSchoolYearId: "new" } as School;
  const user = { id: "s", role: "secretary", schoolId: "school", status: "active" } as AppUser;
  return ArchivedStudentsImportDrawer({ open: true, onClose: vi.fn(), user, school, year, data: { schoolYears: [{ ...year, id: "old", name: "2026-2027", status: "archived" }, year] } as unknown as AppData, updateData: vi.fn() });
}
const click = (tree: ReactNode, label: string) => (descendants(tree).find((item) => item.type === "button" && texts(item.props.children as ReactNode) === label)!.props.onClick as () => void)();

beforeEach(() => { harness.sets = []; harness.request.mockReset(); });

describe("écran du Passage d'année", () => {
  it("A : envoie le repère de la dernière étape lue à l'enregistrement et à la confirmation", async () => {
    harness.request.mockResolvedValue({ ...status, revision: "r2" });
    click(screen(status, 2), "Continuer");
    await vi.waitFor(() => expect(harness.request).toHaveBeenCalledWith(expect.objectContaining({ mode: "save", step: 3, revision: "r1" })));
    harness.request.mockReset().mockRejectedValue(new Error("Marie Kabila a modifié les choix. Fermez et rouvrez pour voir la dernière version."));
    click(screen(status, 3, { phrase: "CONFIRMER LE PASSAGE D'ANNÉE" }), "Confirmer");
    await vi.waitFor(() => expect(harness.sets).toContainEqual([3, "Marie Kabila a modifié les choix. Fermez et rouvrez pour voir la dernière version."]));
    expect(harness.request).toHaveBeenCalledOnce();
    expect(harness.request).toHaveBeenCalledWith(expect.objectContaining({ mode: "import", revision: "r1" }));
  });

  it("C : en quittant « Classes suivantes », le serveur recalcule avec les décisions ; le repère reste celui de notre enregistrement", async () => {
    harness.request.mockImplementation(async (input: { mode: string }) => input.mode === "save" ? { startedBy: undefined, history: [], revision: "r2" } : { ...status, revision: "r3-autre-personne", classSummary: [{ label: "nouveau" }] });
    click(screen(status, 1, { decisions: { G: "open" } }), "Continuer");
    await vi.waitFor(() => expect(harness.sets).toContainEqual([12, 2]));
    expect(harness.request.mock.calls.map(([input]) => input.mode)).toEqual(["save", "inspect"]);
    expect(harness.request).toHaveBeenLastCalledWith(expect.objectContaining({ mode: "inspect", decisions: { G: "open" }, repeaterStudentIds: ["PASSE"], retainedStudentIds: ["FINALA"] }));
    const shown = harness.sets.filter(([index]) => index === 2).reduce<ArchivedStudentsImportStatus>((current, [, update]) => (update as (value: ArchivedStudentsImportStatus) => ArchivedStudentsImportStatus)(current), status);
    expect(shown).toMatchObject({ revision: "r2", classSummary: [{ label: "nouveau" }] });
  });

  it("B et G : fin de scolarité confirmée = fin de cycle ; déjà réinscrit = non réimporté ; jamais « en attente »", () => {
    expect(pendingFinalistIds(status, new Set())).toEqual(["FINALA"]);
    const cards = passageCards(status, {}, new Set(["FINALA"]), new Set(["FINI", "INSCRIT"]));
    expect(cards).toEqual({ promoted: 1, repeated: 0, pending: 1, departures: 1, undecided: 0, skipped: 1 });
    expect(Object.values(cards).reduce((sum, value) => sum + value, 0)).toBe(status.sourceCount);
    const review = summarize(status, {}, new Set(["FINALA"]), new Set(["FINI"]));
    expect(review.pending.map((item) => item.id)).toEqual(["FINALA"]);
    expect(review.departures).toEqual([expect.objectContaining({ id: "FINI", reason: "Finaliste : fin du cycle secondaire" })]);
    expect(review.repeated).toBe(0);
  });

  it("le message final cite les redoublants", () => {
    const done = { ...status, roster: undefined, complete: true, promotedCount: 2, repeatedCount: 1, examPendingCount: 2, schoolCycleExitCount: 0, skippedCount: 0 } as ArchivedStudentsImportStatus;
    expect(texts(screen(done, 3, { finished: true }))).toContain("Passage d'année terminé : 2 élèves promus, 1 redoublant, 2 élèves en attente de l'Examen d'État, 0 fin de cycle dans l'école, 0 élève non réimporté.");
  });

  it("PDF : la colonne « Matricule » garde une largeur fixe où le mot tient en entier", () => {
    const html = pdfTable(PASSAGE_PDF_STUDENT_COLUMNS, [{ id: "1", name: "Un nom vraiment très long pour un élève", matricule: "M1", className: "3ème Humanité", from: "3ème Humanité Sciences - A", outcome: "repeated", to: "3ème Humanité Sciences" }], "");
    const widths = [...html.matchAll(/<col style="width:([\d.]+)%"/g)].map((match) => Number(match[1]));
    expect(widths).toEqual([6, 25, 19, 18, 13, 19]);
  });
});

it("E : les élèves en attente sont lus pour toute l'école, toutes années, seulement s'ils attendent encore", () => {
  const received: string[][] = [];
  subscribeToExamPendingStudents("school", (items) => received.push(items.map((item) => item.id)), () => undefined);
  expect(harness.filters).toEqual([["schoolId", "==", "school"]]);
  expect(received).toEqual([["a"]]);
});
