import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const portal = readFileSync(new URL("./StudyDirectorPortal.tsx", import.meta.url), "utf8");
const calendar = readFileSync(new URL("./SchoolCalendarDrawer.tsx", import.meta.url), "utf8");
const published = readFileSync(new URL("./PublishedTimetableReadOnly.tsx", import.meta.url), "utf8");

describe("positionnement des contrôles Direction des études", () => {
  // 14/12/2026 : Menu en familles. L'Assistant IA reste en haut du Menu ; Salaire / Prime est le premier outil de « Mon espace ».
  it("garde l'Assistant IA en haut du Menu et Salaire / Prime premier dans « Mon espace »", () => {
    const common = readFileSync(new URL("../menu/RoleMenuFamilies.tsx", import.meta.url), "utf8");
    expect(portal).toContain("top={<><StudyAiAssistant");
    expect(portal).toContain("myOwnSpaceFamily({ user, school, staffChildren: true })");
    const ownSpace = common.indexOf("export function myOwnSpaceFamily");
    const payroll = common.indexOf('key: "ownPayroll", title: "Salaire / Prime"', ownSpace);
    expect(ownSpace).toBeGreaterThan(-1);
    expect(payroll).toBeGreaterThan(ownSpace);
    expect(common.indexOf("key: \"", ownSpace)).toBe(payroll);
  });
  it("garde le formulaire d'événement auprès du déclencheur et Annuler avant Ajouter", () => {
    const block = calendar.indexOf('<section className="grid gap-2 rounded border p-3">', calendar.indexOf('>Importer un calendrier scolaire</h3>'));
    const trigger = calendar.indexOf('>Ajouter un événement</button>', block);
    const form = calendar.indexOf('{editing && <div className="grid gap-2">', trigger);
    expect(block).toBeGreaterThan(0);
    expect(trigger).toBeGreaterThan(block);
    expect(form).toBeGreaterThan(trigger);
    expect(calendar.indexOf('>Annuler</button><button', form)).toBeGreaterThan(form);
    expect(calendar.slice(trigger - 110, trigger)).toContain("w-full min-w-0 justify-center");
  });
  it("place une unique barre native dans le pied fixe du drawer", () => {
    expect(published).toContain("setValue(next); setError(\"\"); setLoading(false)");
    expect(published).toContain('footer={<div ref={setFooterNode}');
    expect(published).toContain('createPortal(<div ref={footerScrollRef}');
    expect(published).toContain('className="scrollbar-thin w-full overflow-x-scroll overflow-y-hidden"');
    expect(published).toContain('aria-label="Faire défiler le tableau horizontalement"');
    expect(published).toContain('className="scrollbar-hidden w-full max-w-full overflow-x-auto"');
    expect(published).not.toContain('type="range"');
  });
});
