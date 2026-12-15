// Petit lot « Boutons Actualiser » (1.53.5) : plus aucun bouton « Actualiser » dans les sections et les drawers ;
// la flèche ronde de l'en-tête (école, Coordination, Plateforme) recharge les mêmes données.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const justifications = read("./AllocationJustifications.tsx");
const coordinationMenu = read("../modules/coordination/CoordinationMenu.tsx");
const coordinationPortal = read("../modules/coordination/CoordinationPortal.tsx");
const control = read("../modules/control/ControlModule.tsx");
const messages = read("../modules/platform/PlatformMessages.tsx");
const platform = read("../modules/platform/PlatformModule.tsx");
const header = read("./layout/Header.tsx");

describe("Boutons « Actualiser » retirés : la flèche de l'en-tête recharge", () => {
  it("justifications : plus de bouton, relecture au signal de l'en-tête de l'école ou du portail Coordination", () => {
    expect(justifications).not.toContain("Actualiser la liste</button>");
    expect(justifications).toContain("useSyncExternalStore(subscribeStaffChildrenRefresh, readStaffChildrenRefresh, readStaffChildrenRefresh)");
    expect(justifications).toContain("useEffect(() => { void refresh(); }, [headerRefresh, refreshToken]);");
    expect(coordinationMenu).toContain("<AllocationJustifications key={drawerSchoolId} refreshToken={refreshToken}");
  });

  it("solde de caisse : plus de bouton, la flèche relit le solde et le disponible des rubriques", () => {
    expect(control).not.toContain(">Actualiser le solde</button>");
    expect(control).toContain("useSyncExternalStore(subscribeStaffChildrenRefresh, readStaffChildrenRefresh, readStaffChildrenRefresh)");
    expect(control).toContain("}, [cashierControlDrawer, expenseCurrency, expenseEditTarget, headerRefresh, isArchivedContext, school.id, user.role, year.id]);");
    expect(control).toContain("reloadExpenseSpend();");
  });

  it("Plateforme : plus de bouton dans « Nouveau message » ni dans le drawer d'une école", () => {
    expect(messages).not.toContain(">Actualiser la liste</button>");
    expect(messages).toContain("const refreshToken = useSyncExternalStore(subscribeStaffChildrenRefresh, readStaffChildrenRefresh, readStaffChildrenRefresh);");
    expect(platform).toContain("requestStaffChildrenRefresh(); // même signal que la flèche de l'école");
    expect(platform).not.toContain("data-school-drawer-refresh");
    expect(platform).not.toContain(`title="Actualiser les données de l'école"`);
    expect(platform).toContain("schoolDrawerCache.current.clear();");
  });

  it("les flèches rondes des en-têtes restent (école, Coordination, Plateforme)", () => {
    expect(header).toContain("<RefreshArrow onRefresh={refreshHeaderData}");
    expect(header).toContain("requestStaffChildrenRefresh();");
    expect(coordinationPortal).toContain("<RefreshArrow onRefresh={refreshCoordination}");
    expect(platform).toContain("<RefreshArrow onRefresh={() => { setHeaderRefreshToken((value) => value + 1); onRefresh?.(); }}");
  });
});
