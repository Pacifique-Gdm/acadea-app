import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { classesWithoutTitular, missingTitularsTitle, type TitularData } from "./missingTitulars";

const data = (extra: object = {}) => ({
  classes: [{ id: "sec", name: "3ème Scientifique", section: "Secondaire" }, { id: "pri", name: "5ème Primaire", section: "Primaire" }, { id: "sans-fiche", name: "4ème Littéraire", section: "Secondaire" }],
  sourceClasses: [{ id: "sec", name: "3ème Scientifique", section: "Secondaire" }, { id: "pri", name: "5ème Primaire", section: "Primaire" }, { id: "autre", name: "1ère Primaire", section: "Primaire" }],
  teachers: [{ id: "t1", status: "active" }, { id: "t2", status: "active" }],
  assignments: [{ classId: "sec", teacherId: "t1", active: true }, { classId: "pri", teacherId: "t2", active: true }],
  titulars: [], ...extra,
}) as unknown as TitularData;

describe("carte « X classes sans titulaire »", () => {
  it("compte seulement les classes du compte, avec la règle du serveur", () => {
    // « autre » n'est pas dans les sections du compte ; « pri » a un enseignant unique ; « sans-fiche » n'est pas enregistrée.
    expect(classesWithoutTitular(data())).toEqual([{ id: "sec", name: "3ème Scientifique", section: "Secondaire" }]);
  });
  it("disparaît quand la classe a un titulaire actif, revient s'il ne l'est plus", () => {
    const titulars = [{ classId: "sec", teacherId: "t1", active: true }];
    expect(classesWithoutTitular(data({ titulars }))).toEqual([]);
    expect(classesWithoutTitular(data({ titulars, teachers: [{ id: "t1", status: "inactive" }, { id: "t2", status: "active" }] }))).toHaveLength(1);
  });
  it("une classe divisée en sous-classes n'apparaît pas, ses sous-classes oui (lot 2, 16/12/2026)", () => {
    // Cas réel : « 8ème CTEB », tous les élèves en A et B ; la liste du portail rajoute la classe parent à partir des élèves.
    const parent = { id: "8c", name: "8ème CTEB", section: "CTEB" };
    const subA = { id: "8c-a", name: "8ème CTEB A", section: "CTEB", parentClassId: "8c", subClassLabel: "A" };
    const subB = { id: "8c-b", name: "8ème CTEB B", section: "CTEB", parentClassId: "8c", subClassLabel: "B" };
    const titulars = [{ classId: "8c-a", teacherId: "t1", active: true }];
    const result = classesWithoutTitular(data({ classes: [parent, subA, subB], sourceClasses: [parent, subA, subB], titulars, assignments: [] }));
    expect(result.map((item) => item.id)).toEqual(["8c-b"]);
    // Sous-classes absentes de la liste du portail mais enregistrées : la classe parent reste écartée.
    expect(classesWithoutTitular(data({ classes: [parent], sourceClasses: [parent, subA, subB], titulars, assignments: [] }))).toEqual([]);
  });
  it("titre", () => { expect(missingTitularsTitle(1)).toBe("1 classe sans titulaire"); expect(missingTitularsTitle(21)).toBe("21 classes sans titulaire"); });
  it("sur l'Accueil du Directeur et du Préfet, avec l'écran de désignation déjà en place", () => {
    const portal = readFileSync(new URL("./StudyDirectorPortal.tsx", import.meta.url), "utf8");
    const card = readFileSync(new URL("./MissingTitularsCard.tsx", import.meta.url), "utf8");
    expect(portal).toContain('{activeTab === "dashboard" && <section className="grid gap-4"><ClassesWithoutTeacherCard schoolId={school.id} refreshToken={refreshToken} /><MissingTitularsCard');
    expect(card).toContain("<TitularChoice");
    expect(card).toContain("data.titularsReady ?");
  });
});
