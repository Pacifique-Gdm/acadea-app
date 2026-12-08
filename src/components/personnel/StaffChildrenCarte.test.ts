import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { publishStaffSchoolYears, readStaffSchoolYears, staffChildSupportLabel, subscribeStaffSchoolYears } from "../../services/staffChildren";

// Demande de Pacifique (8/12/2026) : « Mes enfants » du personnel a la même carte que le module Parent.
const read = (path: string) => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const staff = read("src/components/personnel/StaffChildrenContent.tsx");
const parent = read("src/modules/parent/ParentPortal.tsx");

describe("« Mes enfants » du personnel : même carte que le Parent", () => {
  it("photo à gauche du nom, aux mêmes tailles", () => {
    for (const part of [
      '<div className="flex min-w-0 items-center gap-3 sm:gap-4">',
      '<div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded bg-slate-100 text-xl font-bold text-ink sm:h-20 sm:w-20">',
      "text-sm font-bold leading-tight text-ink",
    ]) for (const source of [staff, parent]) expect(source).toContain(part);
  });

  it("une seule bande, remplie au pourcentage, avec le texte dedans", () => {
    const band = "className={`relative mt-4 overflow-hidden rounded px-2 py-1 text-xs font-semibold ${childProgressLabelTone(progress)}`} data-child-progress={progress}>";
    for (const source of [staff, parent]) {
      expect(source).toContain(band);
      expect(source).toContain("style={{ clipPath: `inset(0 ${100 - progress}% 0 0)` }}>{formatPercentFr(progress)} payé</div>");
    }
    expect(staff).not.toContain("style={{ width: `${progress}%` }}");
  });

  it("aucun frais : une ligne grise à la place de la bande et des cartes ; détail à partir de deux types", () => {
    const none = staff.indexOf('{summaries.length === 0 && <p className="mt-4 text-sm text-slate-500">Aucun frais défini pour cette classe.</p>}');
    const some = staff.indexOf("{summaries.length > 0 && <>");
    const several = staff.indexOf("{summaries.length > 1 && <div");
    const order = [none, some, staff.indexOf("data-child-progress"), staff.indexOf('label="Total frais"'), several, staff.indexOf("Progression par type de frais"), staff.indexOf("        </>}\n"), staff.indexOf("Historique des paiements")];
    expect(order.every((position, i) => position > (order[i - 1] ?? 0))).toBe(true);
  });

  it("petite barre sous chaque type de frais, comme le Parent ; pleine quand il n'y a rien à payer", () => {
    for (const source of [staff, parent]) {
      expect(source).toContain('<div className="mt-2 h-2 overflow-hidden rounded bg-slate-100">');
      expect(source).toContain("style={{ width: `${summaryProgress}%` }}");
    }
    expect(staff).toContain("Math.round((summary.paid / summary.expected) * 100)) : 100;");
  });

  it("« classe | année », avec l'année déjà chargée par l'application", () => {
    expect(staff).toContain("{formatStudentClassName(student)}{yearName && ` | ${yearName}`}</p>");
    expect(staff).toContain("schoolYears.find((year) => year.id === data?.schoolYearId)?.name");
    expect(read("src/App.tsx")).toContain("useEffect(() => { publishStaffSchoolYears(data.schoolYears); }, [data.schoolYears]);");
    const listener = vi.fn(), years = [{ id: "y", name: "2026-2027" }];
    const stop = subscribeStaffSchoolYears(listener);
    publishStaffSchoolYears(years);
    publishStaffSchoolYears(years);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(readStaffSchoolYears()).toBe(years);
    stop();
  });

  it("« rien à payer » seulement si aucun frais de l'enfant n'est à payer", () => {
    for (const decision of [{ nature: "full", lines: { a: { value: 100 } } }, { nature: "percent", lines: { a: { value: 100 } } }]) {
      expect(staffChildSupportLabel(decision, false)).toBe("Prise en charge : rien à payer");
      expect(staffChildSupportLabel(decision, true)).toBe("Prise en charge : réduction accordée");
    }
    expect(staffChildSupportLabel({ nature: "percent", lines: { a: { value: 50 } } }, true)).toBe("Prise en charge : la moitié");
    expect(staff).toContain("{staffChildSupportLabel(decision, totals.expected > 0)}");
  });

  it("les calculs ne changent pas", () => {
    expect(staff).toContain("const progress = totals.expected > 0 ? Math.min(100, Math.round((totals.paid / totals.expected) * 100)) : 100;");
  });
});
