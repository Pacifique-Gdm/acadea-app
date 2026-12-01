import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TEACHER_ROSTER_REFRESH_MS } from "./useTeacherGradingRoster";

// Lot lectures 2, étape 2 : la liste des élèves de la cotation n'est plus relue toutes les 30 s.
describe("lot lectures 2 — cotation : liste des élèves relue moins souvent", () => {
  const hook = readFileSync(new URL("./useTeacherGradingRoster.ts", import.meta.url), "utf8");
  const drawer = readFileSync(new URL("./TeacherGradingDrawer.tsx", import.meta.url), "utf8");

  it("la relecture régulière se fait toutes les 5 minutes", () => {
    expect(TEACHER_ROSTER_REFRESH_MS).toBe(5 * 60_000);
    expect(hook).not.toContain("30_000");
  });

  it("la liste est relue après l'enregistrement de la cote maximale", () => {
    expect(hook).toContain("return { roster, error, retry, reload };");
    expect(hook).toContain("loadRetryToken, reloadToken]");
    expect(drawer).toContain("reload: reloadRoster } = useTeacherGradingRoster(");
    const save = drawer.slice(drawer.indexOf("async function saveMax()"), drawer.indexOf("async function saveEntries("));
    expect(save.indexOf("reloadRoster();")).toBeGreaterThan(save.indexOf("await saveTeacherGradingConfig("));
  });

  it("la liste est toujours relue au retour sur l'écran", () => {
    expect(hook).toContain('const onVisibilityChange = () => { if (document.visibilityState === "visible") void refreshRoster(); };');
    expect(hook).toContain('document.addEventListener("visibilitychange", onVisibilityChange)');
  });
});
