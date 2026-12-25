// 25/12/2026 (demande de Pacifique) : sur l'Accueil, une valeur déjà connue ne disparaît jamais.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { cleanDeviceAfterSession } from "../../services/deviceCleanup";
import { keepSchoolClasses, lastSchoolClasses } from "../../services/schoolClassesMemory";
import { SphereGrid, type SphereItem } from "./SphereGrid";
import { clearSphereMemory } from "./sphereMemory";

const show = (memory: string, item: Partial<SphereItem>) => renderToStaticMarkup(createElement(SphereGrid, { memory, items: [{ label: "Nombre de classes", tone: "vert", value: undefined, ...item }] }));

describe("mémoire des cartes de l'Accueil", () => {
  beforeEach(clearSphereMemory);

  it("chiffre connu puis relecture : le chiffre reste, sans barre grise ; le nouveau le remplace", () => {
    expect(show("ecole|e1|a1", {})).toContain("value-skeleton");
    show("ecole|e1|a1", { value: 33 });
    const pending = show("ecole|e1|a1", {});
    expect(pending).toContain('<span class="sphere-value">33</span>');
    expect(pending).not.toContain("value-skeleton");
    expect(show("ecole|e1|a1", { value: 0 })).toContain('<span class="sphere-value">0</span>');
    expect(show("ecole|e1|a1", {})).toContain('<span class="sphere-value">0</span>');
  });

  it("jamais le chiffre d'une autre école, d'une autre année ou d'un autre compte", () => {
    show("ecole|e1|a1", { value: 33 });
    for (const other of ["ecole|e2|a1", "ecole|e1|a2", "etudes|u1|e1|a1", ""]) expect(show(other, {}), other).toContain("value-skeleton");
  });

  it("lecture en échec : le chiffre connu reste ; « — » seulement si aucun n'est connu", () => {
    expect(show("k", { missing: "—" })).toContain('<span class="sphere-value">—</span>');
    show("k", { value: 12 });
    expect(show("k", { missing: "—" })).toContain('<span class="sphere-value">12</span>');
  });

  it("fin de session : chiffres et liste des classes oubliés", async () => {
    show("k", { value: 12 });
    keepSchoolClasses({ scope: "e1::a1", items: [] });
    await cleanDeviceAfterSession();
    expect(show("k", {})).toContain("value-skeleton");
    expect(lastSchoolClasses().scope).toBe("");
  });

  it("toutes les grilles de cartes disent quelle école et quelle année elles montrent", () => {
    const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => { const path = `${dir}/${name}`; return statSync(path).isDirectory() ? files(path) : /\.tsx$/.test(name) ? [path] : []; });
    let grids = 0;
    for (const path of files("src/modules")) {
      const source = readFileSync(path, "utf8");
      const uses = source.match(/<SphereGrid /g)?.length ?? 0;
      grids += uses;
      expect(source.match(/ memory=\{`/g)?.length ?? 0, path).toBe(uses);
    }
    expect(grids).toBe(8);
  });

  it("plus aucune note « dont N sans élèves » ni « avec un élève actif » sous les cartes", () => {
    for (const path of ["src/modules/dashboard/Dashboard.tsx", "src/modules/coordination/CoordinationDashboard.tsx"]) {
      expect(readFileSync(path, "utf8"), path).not.toMatch(/emptyClassesLabel\(|ACTIVE_PARENTS_DETAIL/);
    }
  });
});
