import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { Payment, Student } from "../types";

// Fausse base : fiches d'élèves et paiements ; une fiche absente fait refuser la lecture groupée,
// comme les règles (qui lisent resource.data.schoolId) le font pour un numéro qui n'existe plus.
const store = vi.hoisted(() => ({ students: new Map<string, Record<string, unknown>>(), payments: [] as Record<string, unknown>[] }));
const mocks = vi.hoisted(() => ({
  where: vi.fn((field: unknown, op: unknown, value: unknown) => ({ field, op, value })),
  query: vi.fn((name: string, ...constraints: { field: unknown; op: unknown; value: unknown }[]) => ({ name, constraints })),
  collection: vi.fn((_db: unknown, name: string) => name),
  documentId: vi.fn(() => "__id__"),
  doc: vi.fn((_db: unknown, name: string, id: string) => ({ name, id })),
  getDocs: vi.fn(async (q: { name: string; constraints: { field: unknown; op: unknown; value: unknown }[] }) => {
    if (q.name === "payments") {
      const schools = q.constraints.find((item) => item.field === "schoolId")?.value as string[];
      return { docs: store.payments.filter((payment) => schools.includes(payment.schoolId as string)).map((payment) => ({ id: payment.id, data: () => payment })) };
    }
    if (q.name === "students") {
      const ids = q.constraints.find((item) => item.field === "__id__")?.value as string[];
      if (ids.some((id) => !store.students.has(id))) throw Object.assign(new Error("Missing or insufficient permissions."), { code: "permission-denied" });
      return { docs: ids.map((id) => ({ id, data: () => store.students.get(id) })) };
    }
    return { docs: [] };
  }),
  getDoc: vi.fn(async (ref: { id: string }) => {
    if (!store.students.has(ref.id)) throw Object.assign(new Error("Missing or insufficient permissions."), { code: "permission-denied" });
    return { id: ref.id, exists: () => true, data: () => store.students.get(ref.id) };
  }),
}));
vi.mock("../firebase", () => ({ db: {} }));
vi.mock("@firebase/firestore", () => mocks);
vi.mock("./coordinationStudentPagination", () => ({ COORDINATION_STUDENT_PAGE_SIZE: 50, loadCoordinationStudentPage: vi.fn() }));
vi.mock("./coordinationService", () => ({ loadCoordinationStudentArrearsBatch: vi.fn() }));
import { loadCoordinationControlHistory } from "./coordinationControlPagination";
import { controlHistoryStudentLabel, findHistoryPaymentStudent } from "../utils/controlHistoryStudent";

const label = (payment: Payment, students: Student[]) => controlHistoryStudentLabel(payment, findHistoryPaymentStudent(payment, new Map(students.map((student) => [student.id, student]))));

describe("Historique du Contrôle — paiements des anciens élèves", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    store.students.clear();
    store.students.set("eleve-actif", { schoolId: "ecole-a", schoolYearId: "annee-2", nom: "MBALA", prenom: "Jean", status: "ACTIVE" });
    store.students.set("eleve-archive", { schoolId: "ecole-a", schoolYearId: "annee-1", nom: "KABONGO", prenom: "Marie", status: "ARCHIVED" });
    store.payments = [
      { id: "p-actif", schoolId: "ecole-a", studentId: "eleve-actif", amount: 10, paidAt: "2026-12-01" },
      { id: "p-ancien", schoolId: "ecole-a", studentId: "eleve-archive", formerStudent: true, formerStudentId: "eleve-archive", collectionSchoolYearId: "annee-2", amount: 25, paidAt: "2026-12-02" },
    ];
  });

  it("affiche un paiement d'ancien élève avec « Ancien élève » et le nom lu sur sa fiche archivée", async () => {
    const history = await loadCoordinationControlHistory(["ecole-a"], false, "payments");
    const former = history.payments.find((payment) => payment.id === "p-ancien")!;
    expect(label(former, history.students)).toBe("Ancien élève : KABONGO Marie");
    expect(label(history.payments.find((payment) => payment.id === "p-actif")!, history.students)).toBe("MBALA Jean");
  });

  it("affiche quand même l'historique si la fiche d'un élève a été supprimée : seul ce nom manque", async () => {
    store.payments.push(
      { id: "p-disparu", schoolId: "ecole-a", studentId: "eleve-supprime", amount: 5, paidAt: "2026-12-03" },
      { id: "p-ancien-disparu", schoolId: "ecole-a", studentId: "ancien-supprime", formerStudent: true, formerStudentId: "ancien-supprime", amount: 7, paidAt: "2026-12-04" },
    );
    const history = await loadCoordinationControlHistory(["ecole-a"], false, "payments");
    expect(history.payments).toHaveLength(4);
    const byId = (id: string) => history.payments.find((payment) => payment.id === id)!;
    expect(label(byId("p-actif"), history.students)).toBe("MBALA Jean");
    expect(label(byId("p-ancien"), history.students)).toBe("Ancien élève : KABONGO Marie");
    expect(label(byId("p-disparu"), history.students)).toBe("Élève non retrouvé");
    expect(label(byId("p-ancien-disparu"), history.students)).toBe("Ancien élève");
    // L'erreur d'origine est gardée dans la console au lieu d'être perdue.
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("lecture groupée des élèves"), expect.objectContaining({ code: "permission-denied" }));
  });

  it("écran et PDF de la Coordination utilisent le même libellé, et l'école ne cache plus ces paiements", () => {
    const coordination = readFileSync("src/modules/coordination/CoordinationControl.tsx", "utf8");
    expect(coordination.match(/controlHistoryStudentLabel\(payment, student\)/g)).toHaveLength(2);
    expect(coordination).not.toContain("Élève non retrouvé");
    expect(coordination).toMatch(/console\.error\("Historique du contrôle : chargement impossible\.", cause\)/);
    const school = readFileSync("src/modules/control/ControlModule.tsx", "utf8");
    expect(school).toContain("controlHistoryStudentLabel(payment, student)");
    expect(school).not.toContain("return student && fee ? { payment, student, fee } : null;");
  });
});
