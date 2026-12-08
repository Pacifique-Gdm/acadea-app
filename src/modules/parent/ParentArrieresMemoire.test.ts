import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatFrenchDay } from "../../utils/frenchDay";

const loadStudentArrears = vi.hoisted(() => vi.fn());
vi.mock("../../services/financialTransactions", () => ({ loadStudentArrears }));
const { arrearsAreFresh, keptChildArrears, latestPaymentSignal, readChildArrears } = await import("./useChildArrears");

const read = (path: string) => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const reponse = (remaining: number) => ({ debts: [{ feeTypeId: "f", remaining }], settled: [{ feeTypeId: "g", remaining: 0 }] });

describe("Parent : arriérés gardés en mémoire pendant la session", () => {
  beforeEach(() => { loadStudentArrears.mockReset(); });

  it("une seule lecture pour plusieurs ouvertures, même pendant le premier chargement", async () => {
    loadStudentArrears.mockResolvedValue(reponse(30));
    await Promise.all([readChildArrears("a", "y", "e", "", 0), readChildArrears("a", "y", "e", "", 0)]);
    await readChildArrears("a", "y", "e", "", 0);
    expect(loadStudentArrears).toHaveBeenCalledTimes(1);
    expect(keptChildArrears("a")).toEqual(reponse(30).debts);
  });

  it("un ancien frais soldé n'est pas un arriéré : tout payé = liste vide, donc pas de cadre", async () => {
    loadStudentArrears.mockResolvedValue({ debts: [], settled: reponse(0).settled });
    await readChildArrears("h", "y", "e", "", 0);
    expect(keptChildArrears("h")).toEqual([]);
  });

  it("aucun arriéré est aussi gardé ; un autre enfant a sa propre lecture", async () => {
    loadStudentArrears.mockResolvedValue({ debts: [], settled: [] });
    await readChildArrears("b", "y", "e", "", 0);
    await readChildArrears("b", "y", "e", "", 0);
    expect(keptChildArrears("b")).toEqual([]);
    await readChildArrears("c", "y", "e2", "", 0);
    expect(loadStudentArrears).toHaveBeenCalledTimes(2);
  });

  it("relit après un nouveau paiement et après ↻, une fois chacun", async () => {
    loadStudentArrears.mockResolvedValueOnce(reponse(30)).mockResolvedValueOnce(reponse(10)).mockResolvedValueOnce(reponse(5));
    for (const [payment, refresh] of [["1", 0], ["1", 0], ["2", 0], ["2", 0], ["2", 1], ["2", 1]] as const) await readChildArrears("d", "y", "e", payment, refresh);
    expect(loadStudentArrears).toHaveBeenCalledTimes(3);
    expect(keptChildArrears("d")?.[0]?.remaining).toBe(5);
  });

  it("une réponse ancienne arrivée en retard ne remplace pas la nouvelle ; un échec n'est pas gardé", async () => {
    let late: (value: unknown) => void = () => undefined;
    loadStudentArrears.mockReturnValueOnce(new Promise((resolve) => { late = resolve; })).mockResolvedValueOnce(reponse(10));
    const first = readChildArrears("f", "y", "e", "1", 0);
    await readChildArrears("f", "y", "e", "2", 0);
    late(reponse(30));
    await first;
    expect(keptChildArrears("f")?.[0]?.remaining).toBe(10);
    loadStudentArrears.mockRejectedValueOnce(new Error("panne")).mockResolvedValueOnce(reponse(1));
    await expect(readChildArrears("g", "y", "e", "", 0)).rejects.toThrow("panne");
    await readChildArrears("g", "y", "e", "", 0);
    expect(keptChildArrears("g")?.[0]?.remaining).toBe(1);
  });

  it("seul un paiement plus récent compte : ni un message, ni une page d'anciennes notifications", () => {
    const recent = { id: "n2", createdAt: "2026-12-08T09:00:00.000Z", event: "payment_recorded" as const };
    const seen = latestPaymentSignal([recent]);
    const older = [{ id: "n1", createdAt: "2026-11-01T09:00:00.000Z", event: "payment_recorded" as const }, { id: "m", createdAt: "2026-12-09T09:00:00.000Z", event: "grades_published" as const }];
    expect(latestPaymentSignal([...older, recent])).toBe(seen);
    const entry = { debts: [], payment: seen, refresh: 0 };
    expect(arrearsAreFresh(entry, seen, 0)).toBe(true);
    expect(arrearsAreFresh(entry, latestPaymentSignal([recent, { id: "n3", createdAt: "2026-12-08T10:00:00.000Z", event: "payment_corrected" }]), 0)).toBe(false);
    expect(arrearsAreFresh(entry, seen, 1)).toBe(false);
  });
});

describe("Parent et personnel : affichage", () => {
  const parent = read("src/modules/parent/ParentPortal.tsx");

  it("pas de cadre sans arriéré, petit indicateur pendant la première lecture", () => {
    expect(parent).toContain('{(childArrears.debts.length > 0 || childArrears.error || year.status !== "active") && <div className="mb-4 min-w-0 rounded border border-amber-200');
    expect(parent).toContain('{childArrears.loading && <p role="status" className="mb-3 flex items-center gap-2 text-xs text-slate-500">');
    expect(parent).not.toContain("Aucun arriéré.");
  });

  it("dates des paiements « 29/11/2026 », sans changer de jour", () => {
    expect(formatFrenchDay("2026-11-29")).toBe("29/11/2026");
    expect(formatFrenchDay("2026-11-29T23:30:00.000Z")).toBe("29/11/2026");
    expect(formatFrenchDay("29/11/2026")).toBe("29/11/2026");
    expect(formatFrenchDay("")).toBe("");
    for (const source of [parent, read("src/components/personnel/StaffChildrenContent.tsx")]) {
      expect(source).toContain("{formatFrenchDay(payment.paidAt)}</span>");
      expect(source).not.toContain("{payment.paidAt}");
    }
  });
});
