import { beforeEach, describe, expect, it, vi } from "vitest";
import type { School, Student } from "../types";
import type { CoordinationStudentFilters } from "./coordinationStudentPagination";

// Correction A (16/12/2026) : le Contrôle de la Coordination avait la même boucle « Arriérés ≥ » :
// pour remplir une page, il parcourait les élèves de TOUTES les écoles (une lecture d'arriérés par paquet
// de 50) avec une limite de 60 par minute ; au-delà, refus 429 et relance depuis le même point.
const mocks = vi.hoisted(() => ({ arrears: vi.fn(), loadPage: vi.fn(), getDocs: vi.fn(async () => ({ docs: [] })), where: vi.fn(() => ({})), query: vi.fn(() => ({})), collection: vi.fn(() => ({})) }));
vi.mock("../firebase", () => ({ db: {} }));
vi.mock("@firebase/firestore", () => mocks);
vi.mock("./coordinationStudentPagination", () => ({ COORDINATION_STUDENT_PAGE_SIZE: 50, loadCoordinationStudentPage: mocks.loadPage }));
vi.mock("./coordinationService", () => ({ loadCoordinationStudentArrearsBatch: mocks.arrears }));
import { loadCoordinationControlPage } from "./coordinationControlPagination";
import { clearControlArrearsTotals } from "./controlArrearsTotals";
import { arrearsFilterForCriterion } from "../utils/arrearsFilter";

const schools = [{ id: "a", currency: "USD" }, { id: "b", currency: "USD" }] as School[];
const filters: CoordinationStudentFilters = { schools, years: [], selectedSchoolId: "", selectedYearId: "", filterSchoolId: "", search: "", status: "all", className: "", option: "", allowedSections: [] };
// 4 000 élèves : 2 000 de l'école A puis 2 000 de l'école B ; un seul élève de B a des arriérés ≥ 100.
const TOTAL = 4000;
const student = (i: number) => ({ id: `s${i}`, schoolId: i < 2000 ? "a" : "b", schoolYearId: "y", className: "1ère Primaire" } as Student);
const rateLimited = () => Object.assign(new Error("Trop de tentatives. Veuillez patienter quelques instants avant de réessayer."), { status: 429, retryAfter: 60 });

beforeEach(() => {
  vi.clearAllMocks(); clearControlArrearsTotals();
  mocks.loadPage.mockImplementation(async (_f, cursor?: { id: string }) => {
    const offset = cursor ? Number(cursor.id) : 0;
    const end = Math.min(TOTAL, offset + 50);
    return { students: Array.from({ length: end - offset }, (_, i) => student(offset + i)), fetchedDocuments: end - offset, nextCursor: end < TOTAL ? { id: String(end) } : undefined };
  });
});

function limitedServer(limit: number) {
  let used = 0;
  mocks.arrears.mockImplementation(async (ids: string[]) => {
    if (used >= limit) throw rateLimited();
    used += 1;
    return Object.fromEntries(ids.map((id) => [id, { USD: id === "s3999" ? 100.05 : 0, CDF: 0 }]));
  });
}

describe("Contrôle de la Coordination : filtre « Arriérés ≥ » sans boucle", () => {
  it("APRÈS : seuls les élèves de l'école du critère sont lus (40 paquets au lieu de 80), sous la limite de 60", async () => {
    limitedServer(60);
    const criterion = "school:b:arrears:gte";
    const page = await loadCoordinationControlPage(filters, [], { comparator: criterion, threshold: "100.05" }, undefined, arrearsFilterForCriterion(criterion, "100.05"));
    expect(page.rows.map((row) => row.student.id)).toEqual(["s3999"]);
    expect(mocks.arrears).toHaveBeenCalledTimes(40);
    expect(mocks.arrears.mock.calls.flatMap(([ids]) => ids).every((id: string) => Number(id.slice(1)) >= 2000)).toBe(true);
  });

  it("au centime : 100,04 ne trouve pas l'élève de 100,05 avec « ≥ », « < 100,06 » le trouve", async () => {
    limitedServer(1000);
    const gte = await loadCoordinationControlPage(filters, [], { comparator: "school:b:arrears:gte", threshold: "100.06" }, undefined, arrearsFilterForCriterion("school:b:arrears:gte", "100.06"));
    expect(gte.rows).toEqual([]);
    const lt = await loadCoordinationControlPage(filters, [], { comparator: "school:b:arrears:lt", threshold: "100.06" }, undefined, arrearsFilterForCriterion("school:b:arrears:lt", "100.06"));
    expect(lt.rows).toHaveLength(50);
    expect(lt.rows.every((row) => row.student.schoolId === "b")).toBe(true);
  });

  it("un refus « trop de demandes » : l'erreur garde son code, et la relance reprend sans redemander les élèves déjà lus", async () => {
    limitedServer(25);
    const criterion = "school:b:arrears:gte";
    const filter = arrearsFilterForCriterion(criterion, "100.05");
    vi.useFakeTimers();
    try {
      const run = loadCoordinationControlPage(filters, [], { comparator: criterion, threshold: "100.05" }, undefined, filter);
      const settled = run.then(() => "fini", (error) => error);
      await vi.runAllTimersAsync();
      // 25 paquets lus, puis 4 refus d'affilée (3 attentes du délai) : l'erreur est montrée, pas une boucle sans fin.
      expect(await settled).toMatchObject({ status: 429 });
    } finally { vi.useRealTimers(); }
    expect(mocks.arrears).toHaveBeenCalledTimes(29);
    mocks.arrears.mockClear(); limitedServer(60);
    const page = await loadCoordinationControlPage(filters, [], { comparator: criterion, threshold: "100.05" }, undefined, filter);
    expect(page.rows.map((row) => row.student.id)).toEqual(["s3999"]);
    expect(mocks.arrears).toHaveBeenCalledTimes(15); // seulement les 15 paquets restants
  });
});
