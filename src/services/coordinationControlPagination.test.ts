import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FeeType, School, Student } from "../types";
import type { CoordinationStudentFilters } from "./coordinationStudentPagination";
const mocks = vi.hoisted(() => ({ arrears: vi.fn(), loadPage: vi.fn(), getDocs: vi.fn(), where: vi.fn((field, op, value) => ({ field, op, value })), query: vi.fn((...parts) => parts), collection: vi.fn((_db, name) => name), documentId: vi.fn(() => "id") }));
vi.mock("../firebase", () => ({ db: {} }));
vi.mock("@firebase/firestore", () => mocks);
vi.mock("./coordinationStudentPagination", () => ({ COORDINATION_STUDENT_PAGE_SIZE: 50, loadCoordinationStudentPage: mocks.loadPage }));
vi.mock("./coordinationService", () => ({ loadCoordinationStudentArrearsBatch: mocks.arrears }));
import { buildCoordinationAmountOptions, controlRowMatches, loadControlPagePayments, loadCoordinationControlHistory, loadCoordinationControlPage, type ControlRow } from "./coordinationControlPagination";
import { arrearsFilterForCriterion } from "../utils/arrearsFilter";
import { clearControlArrearsTotals } from "./controlArrearsTotals";
const filters: CoordinationStudentFilters = { schools: [{ id: "school", currency: "USD" } as School], years: [], selectedSchoolId: "", selectedYearId: "", filterSchoolId: "", search: "", status: "all", className: "", option: "", allowedSections: [] };
const student = (i: number): Student => ({ id: `s${i}`, schoolId: "school", schoolYearId: "year", className: "2ème Primaire" } as Student);
const fees: FeeType[] = [{ id: "fee", schoolId: "school", schoolYearId: "year", name: "Minerval", amount: 100 }, { id: "foreign", schoolId: "other", schoolYearId: "year", name: "Hors périmètre", amount: 999 }];
describe("Contrôle — pagination réelle et finances groupées", () => {
  beforeEach(() => { vi.clearAllMocks(); clearControlArrearsTotals(); mocks.getDocs.mockResolvedValue({ docs: [] }); });
  it("charge uniquement les autres entrées des écoles autorisées pour la catégorie demandée", async () => {
    mocks.getDocs.mockResolvedValue({ docs: [{ id: "inflow-a", data: () => ({ schoolId: "school-a", category: "Autres", categoryDetail: "Recettes scolaires" }) }] });
    const history = await loadCoordinationControlHistory(["school-a", "school-b"], false, "cashInflows");
    expect(history.cashInflows).toMatchObject([{ id: "inflow-a", schoolId: "school-a", categoryDetail: "Recettes scolaires" }]);
    expect(history.payments).toEqual([]);
    expect(history.expenses).toEqual([]);
    expect(mocks.collection).toHaveBeenCalledWith(expect.anything(), "cashInflows");
    expect(mocks.collection).not.toHaveBeenCalledWith(expect.anything(), "payments");
    expect(mocks.collection).not.toHaveBeenCalledWith(expect.anything(), "expenses");
    expect(mocks.where).toHaveBeenCalledWith("schoolId", "in", ["school-a", "school-b"]);
  });
  it("regroupe les frais d'une école comme Contrôle Admin, sans fusionner deux écoles homonymes", () => {
    const options = buildCoordinationAmountOptions([{ id: "a", name: "École A" }, { id: "b", name: "École B" }], [
      { id: "a-1", schoolId: "a", name: "Minerval", amount: 10 },
      { id: "a-2", schoolId: "a", name: "Minerval", amount: 20 },
      { id: "a-3", schoolId: "a", name: "Laboratoire", amount: 5 },
      { id: "b-1", schoolId: "b", name: "Minerval", amount: 30 },
      { id: "b-2", schoolId: "b", name: "Transport", amount: 8 },
    ] as FeeType[]);
    expect(options.filter((item) => item.label === "Minerval — École A ≥")).toHaveLength(1);
    expect(options.filter((item) => item.label === "Minerval — École B ≥")).toHaveLength(1);
    expect(options.find((item) => item.label === "Minerval — École A ≥")?.value).toBe("school:a:fee:minerval:gte");
    expect(options.find((item) => item.label === "Minerval — École B ≥")?.value).toBe("school:b:fee:minerval:gte");
    expect(options.some((item) => item.label.includes("Laboratoire — École B"))).toBe(false);
    const row = { student: { ...student(1), schoolId: "a" }, feeSummaries: [{ feeTypeId: "a-1", feeName: "Minerval", paid: 10 }, { feeTypeId: "a-2", feeName: "Minerval", paid: 20 }] } as ControlRow;
    expect(controlRowMatches(row, { comparator: "school:a:fee:minerval:gte", threshold: "30" })).toBe(true);
    expect(controlRowMatches(row, { comparator: "school:a:fee:minerval:lt", threshold: "30" })).toBe(false);
    expect(controlRowMatches(row, { comparator: "school:b:fee:minerval:gte", threshold: "0" })).toBe(false);
  });
  it("borne Tous les frais (total payé sur tous les frais, au centime) et les frais individuels à l'école du critère", () => {
    const row = (schoolId: string, paid: number): ControlRow => ({ student: { ...student(1), schoolId }, feeSummaries: [{ feeTypeId: "fee-a", feeName: "Frais A", paid }, { feeTypeId: "fee-b", feeName: "Frais B", paid: 0 }], balance: { expected: 100, paid, remaining: 100 - paid }, progress: 0 } as ControlRow);
    const a = row("school-a", 50), b = row("school-b", 50);
    const match = (value: string, threshold: string, candidate = a) => controlRowMatches(candidate, { comparator: value, threshold });
    // Total payé 50 + 0 = 50 (correction A du 16/12 : avant, chaque frais était comparé seul).
    expect(match("school:school-a:all-fees:gte", "0")).toBe(true);
    expect(match("school:school-a:all-fees:gte", "50")).toBe(true);
    expect(match("school:school-a:all-fees:gte", "50.01")).toBe(false);
    expect(match("school:school-a:all-fees:lt", "50")).toBe(false);
    expect(match("school:school-a:all-fees:lt", "50.01")).toBe(true);
    expect(match("school:school-a:all-fees:gte", "0", b)).toBe(false);
    expect(match("school:school-b:all-fees:lt", "50.01", b)).toBe(true);
    expect(match("school:school-b:all-fees:lt", "50", b)).toBe(false);
    expect(match("school:school-a:fee:fee-a:gte", "50")).toBe(true);
    expect(match("school:school-a:fee:fee-a:lt", "50")).toBe(false);
    expect(match("school:school-a:fee:fee-a:gte", "50", b)).toBe(false);
    expect(match("school:school-b:fee:fee-b:lt", "1", b)).toBe(true);
    expect(match("school:school-a:arrears:gte", "50")).toBe(true);
    expect(match("school:school-a:arrears:gte", "50", b)).toBe(false);
  });
  it("compare les seuils décimaux en centimes dans les frais regroupés", () => {
    const row = { student: student(1), feeSummaries: [
      { feeTypeId: "a", feeName: "Frais", paid: 0.1 },
      { feeTypeId: "b", feeName: "Frais", paid: 0.2 },
    ] } as ControlRow;
    expect(controlRowMatches(row, { comparator: "fee:frais:gte", threshold: "0.30" })).toBe(true);
    expect(controlRowMatches(row, { comparator: "fee:frais:lt", threshold: "0.31" })).toBe(true);
    expect(controlRowMatches(row, { comparator: "fee:frais:gte", threshold: "0.31" })).toBe(false);
  });
  it("ne lit les paiements que par lots de 30 élèves et par école/année", async () => {
    await loadControlPagePayments(Array.from({ length: 50 }, (_, i) => student(i)));
    expect(mocks.getDocs).toHaveBeenCalledTimes(2);
    expect(mocks.where).toHaveBeenCalledWith("schoolId", "==", "school");
    expect(mocks.where).toHaveBeenCalledWith("schoolYearId", "==", "year");
    expect(mocks.where.mock.calls.filter(([field]) => field === "studentId").map(([, , ids]) => ids.length)).toEqual([30, 20]);
  });
  it("50 puis 21 puis retour, sans charger les 71 élèves avant la première page", async () => {
    mocks.loadPage.mockImplementation(async (_filters, cursor) => ({ students: Array.from({ length: cursor ? 21 : 50 }, (_, i) => student(i + (cursor ? 50 : 0))), fetchedDocuments: cursor ? 21 : 50, nextCursor: cursor ? undefined : { id: "s49" } }));
    const first = await loadCoordinationControlPage(filters, fees, { comparator: "", threshold: "" });
    expect(first.rows).toHaveLength(50); expect(mocks.loadPage).toHaveBeenCalledTimes(1);
    expect(first.rows[0].balance).toEqual({ expected: 100, paid: 0, remaining: 100 });
    const second = await loadCoordinationControlPage(filters, fees, { comparator: "", threshold: "" }, first.nextCursor);
    expect(second.rows).toHaveLength(21); expect(second.nextCursor).toBeUndefined();
    expect(new Set([...first.rows, ...second.rows].map((row) => row.student.id)).size).toBe(71);
    const back = await loadCoordinationControlPage(filters, fees, { comparator: "", threshold: "" });
    expect(back.rows).toEqual(first.rows);
    expect(mocks.arrears).not.toHaveBeenCalled();
  });
  it("remplit une page filtrée au-delà de la première page source et conserve le reliquat", async () => {
    mocks.loadPage.mockImplementation(async (_filters, cursor) => {
      const offset = cursor ? Number(cursor.id) : 0;
      return { students: Array.from({ length: 50 }, (_, i) => student(offset + i)), fetchedDocuments: 50, nextCursor: offset === 100 ? undefined : { id: String(offset + 50) } };
    });
    mocks.getDocs.mockImplementation(async (parts) => ({ docs: parts.find((part: { field?: string }) => part.field === "studentId").value.filter((id: string) => Number(id.slice(1)) >= 45).map((id: string) => ({ id: `p${id}`, data: () => ({ studentId: id, feeTypeId: "fee", amount: 50 }) })) }));
    const first = await loadCoordinationControlPage(filters, fees, { comparator: "all-fees-gte", threshold: "50" });
    expect(first.rows).toHaveLength(50); expect(first.rows[0].student.id).toBe("s45"); expect(first.rows[49].student.id).toBe("s94");
    const second = await loadCoordinationControlPage(filters, fees, { comparator: "all-fees-gte", threshold: "50" }, first.nextCursor);
    expect(second.rows[0].student.id).toBe("s95"); expect(second.rows).toHaveLength(50);
    const third = await loadCoordinationControlPage(filters, fees, { comparator: "all-fees-gte", threshold: "50" }, second.nextCursor);
    expect(third.rows.map((row) => row.student.id)).toEqual(["s145", "s146", "s147", "s148", "s149"]);
    expect(third.nextCursor).toBeUndefined();
  });
  it("trouve les arriérés après les 50 premiers élèves sans N+1 et conserve le curseur", async () => {
    mocks.loadPage.mockImplementation(async (_filters, cursor) => {
      const offset = cursor ? Number(cursor.id) : 0;
      return { students: Array.from({ length: 50 }, (_, i) => student(offset + i)), fetchedDocuments: 50, nextCursor: offset === 100 ? undefined : { id: String(offset + 50) } };
    });
    mocks.arrears.mockImplementation(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { USD: Number(id.slice(1)) >= 50 ? 65 : 0, CDF: 9000 }])));
    const filter = { minimum: "65", maximum: "66" };
    const first = await loadCoordinationControlPage(filters, fees, { comparator: "", threshold: "" }, undefined, filter);
    expect(first.rows.map((row) => row.student.id)).toEqual(Array.from({ length: 50 }, (_, i) => `s${50 + i}`));
    expect(mocks.arrears).toHaveBeenCalledTimes(2);
    const next = await loadCoordinationControlPage(filters, fees, { comparator: "", threshold: "" }, first.nextCursor, filter);
    expect(next.rows).toHaveLength(50); expect(next.rows[0].student.id).toBe("s100"); expect(next.nextCursor).toBeUndefined();
    expect(mocks.arrears).toHaveBeenCalledTimes(3);
  });
  it("isole les arriérés USD et CDF par école avec les bornes exactes", async () => {
    const twoSchools = { ...filters, schools: [{ id: "school-a", currency: "USD" }, { id: "school-b", currency: "CDF" }] as School[] };
    mocks.loadPage.mockResolvedValue({ students: [{ ...student(1), schoolId: "school-a" }, { ...student(2), schoolId: "school-b" }], fetchedDocuments: 2, nextCursor: undefined });
    mocks.arrears.mockResolvedValue({ s1: { USD: 65, CDF: 9000 }, s2: { USD: 65, CDF: 9000 } });
    for (const [criterion, threshold, expected] of [
      ["school:school-a:arrears:gte", "65", "s1"],
      ["school:school-a:arrears:lt", "66", "s1"],
      ["school:school-b:arrears:gte", "9000", "s2"],
      ["school:school-b:arrears:lt", "9001", "s2"],
    ]) {
      const page = await loadCoordinationControlPage(twoSchools, [], { comparator: criterion, threshold }, undefined, arrearsFilterForCriterion(criterion, threshold));
      expect(page.rows.map((row) => row.student.id)).toEqual([expected]);
    }
    const settled = await loadCoordinationControlPage(twoSchools, [], { comparator: "school:school-a:arrears:lt", threshold: "65" }, undefined, arrearsFilterForCriterion("school:school-a:arrears:lt", "65"));
    expect(settled.rows).toEqual([]);
    // Correction A (16/12) : seulement les élèves de l'école du critère, et chaque total gardé en mémoire.
    expect(mocks.arrears).toHaveBeenCalledTimes(2);
    expect(mocks.arrears.mock.calls.map(([ids]) => ids)).toEqual([["s1"], ["s2"]]);
  });
});
