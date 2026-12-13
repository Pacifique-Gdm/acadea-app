// 11/12/2026 (compléments de Pacifique) : la section se transmet à tous les étages d'une classe.
// Secondaire = 3 étages (niveau → options « ::litteraire » → sous-classes « - A ») ; CTEB = 2 étages (classe → A–D).
// Une option dont le parent n'est pas enregistré reste rattachée par son identifiant (partie avant « :: »).
// École sans document « classes » : la section enregistrée des élèves décide.
import { describe, expect, it } from "vitest";
import { createClassSectionResolver, resolveClassSectionWithLookup, sectionInScope } from "./classSection.js";

const H = "s__y__4eme-humanite";
const humanite = [
  { id: H, name: "4ème Humanité", section: "Secondaire" },
  { id: `${H}::litteraire`, name: "Littéraire", parentClassId: H },
  { id: `${H}::commerciale`, name: "Commerciale", parentClassId: H },
  { id: `${H}::litteraire::a`, name: "Littéraire - A", parentClassId: `${H}::litteraire`, subClassLabel: "A" },
  { id: `${H}::litteraire::b`, name: "Littéraire - B", parentClassId: `${H}::litteraire`, subClassLabel: "B" },
];
const C = "s__y__7eme-cteb";
const cteb = [{ id: C, name: "7ème CTEB", section: "CTEB" }, ...["A", "B", "C", "D"].map((l) => ({ id: `${C}::${l.toLowerCase()}`, name: `7ème CTEB - ${l}`, parentClassId: C, subClassLabel: l }))];

describe("arbre des classes", () => {
  it("3 étages : la section du niveau passe aux options et aux sous-classes", () => {
    const section = createClassSectionResolver({ classes: humanite });
    for (const item of humanite) expect(section(item)).toBe("Secondaire");
  });
  it("2 étages : la section passe aux sous-classes A à D", () => {
    const section = createClassSectionResolver({ classes: cteb });
    for (const item of cteb) expect(section(item)).toBe("CTEB");
  });
  it("le filtre prend la classe et tous ses descendants, ni plus ni moins", () => {
    const section = createClassSectionResolver({ classes: [...humanite, ...cteb] });
    const visible = (scope: string[]) => [...humanite, ...cteb].filter((item) => sectionInScope(scope, section(item))).map((item) => item.id);
    expect(visible(["CTEB"])).toEqual(cteb.map((item) => item.id));
    expect(visible(["Secondaire"])).toEqual(humanite.map((item) => item.id));
    expect(visible(["Primaire"])).toEqual([]);
  });
  it("option dont le parent n'est pas enregistré : rattachée par son identifiant", () => {
    const section = createClassSectionResolver({ classes: [{ id: `${H}::scientifique`, name: "Scientifique" }, { id: "s__y__2eme::a", name: "2ème - A" }] });
    expect(section(`${H}::scientifique`)).toBe("Secondaire");
    expect(section("s__y__2eme::a")).toBeUndefined();
  });
  it("école sans document « classes » : section des élèves, Maternelle comprise", () => {
    const students = [
      { className: "1ère", classId: "agape__1ere", section: "Maternelle" },
      { className: "1ère", classId: "agape__1ere", section: "Maternelle" },
      { className: "3ème A", classId: "agape__3eme-a", section: "Primaire" },
      { className: "Mixte", classId: "agape__mixte", section: "Primaire" },
      { className: "Mixte", classId: "agape__mixte", section: "CTEB" },
    ];
    const section = createClassSectionResolver({ students });
    expect(section("agape__1ere")).toBe("Maternelle");
    expect(section({ name: "3ème A" })).toBe("Primaire");
    expect(section("agape__mixte")).toBeUndefined();
  });
  it("serveur : lecture des ascendantes une par une", async () => {
    const byId = new Map(humanite.map((item) => [item.id, item]));
    await expect(resolveClassSectionWithLookup(humanite[3], async (id) => byId.get(id))).resolves.toBe("Secondaire");
    await expect(resolveClassSectionWithLookup({ id: `${H}::latin`, name: "Latin-Philo" }, async () => undefined)).resolves.toBe("Secondaire");
  });
});
