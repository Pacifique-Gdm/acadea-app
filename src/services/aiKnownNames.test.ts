import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, ParentProfile, Student } from "../types";

const { getDocs } = vi.hoisted(() => ({ getDocs: vi.fn() }));
vi.mock("../firebase", () => ({ db: {}, app: {}, auth: {}, firebaseConfig: {} }));
vi.mock("firebase/firestore", async (original) => ({ ...(await original<typeof import("firebase/firestore")>()), getDocs, collection: (_db: unknown, name: string) => name, query: (...parts: unknown[]) => parts, where: (...parts: unknown[]) => parts }));
const { namesInTexts, secretaryAiKnownNames } = await import("./aiKnownNames");
const { aiErrorMessage } = await import("./secretaryAi");

// Personnes inventées.
const user = { id: "compte", role: "secretary" } as AppUser;
const people = { students: [{ nom: "ILUNGA", postnom: "Exemple", prenom: "Tshala" }, { nom: "MWAMBA", postnom: "", prenom: "Élie" }] as Student[], parents: [{ fullName: "Ngalula Essai" }, {}] as ParentProfile[] };
const answer = (names: string[], fromCache = false) => ({ empty: !names.length, metadata: { fromCache }, docs: names.map((fullName) => ({ data: () => ({ fullName }) })) });

describe("noms transmis pour être cachés à l'IA", () => {
  beforeEach(() => getDocs.mockReset());

  it("ne garde que les personnes citées, sans tenir compte des accents ni des majuscules", () => {
    expect(namesInTexts(["MWAMBA Élie", "ILUNGA Tshala", "ILUNGA Tshala"], ["l’absence d’elie", "d’ilunga"])).toEqual(["MWAMBA Élie", "ILUNGA Tshala"]);
    expect(namesInTexts(["MWAMBA Élie"], ["Réunion du lundi"])).toEqual([]);
  });

  it("lit les enseignants une seule fois, dans l'école et l'année ouvertes", async () => {
    getDocs.mockResolvedValue(answer(["Mbuyi Modèle", "Autre Personne"]));
    const ask = () => secretaryAiKnownNames(user, "ecole", "annee", people, ["Tshala et Mbuyi, avec Ngalula"]);
    expect(await ask()).toEqual({ students: ["ILUNGA Exemple Tshala"], teachers: ["Mbuyi Modèle"], parents: ["Ngalula Essai"] });
    await ask();
    expect(getDocs).toHaveBeenCalledTimes(1);
    expect(getDocs.mock.calls[0]![0]).toEqual(["teachers", ["schoolId", "==", "ecole"], ["schoolYearId", "==", "annee"]]);
  });

  it("n'envoie rien si la lecture échoue, puis permet de réessayer", async () => {
    const ask = () => secretaryAiKnownNames(user, "ecole", "autre-annee", people, ["Mbuyi"]);
    getDocs.mockRejectedValueOnce(new Error("offline"));
    const failure = await ask().catch((error: unknown) => error);
    expect(aiErrorMessage(failure)).toBe("Les noms à cacher n’ont pas pu être chargés. Rien n’a été envoyé à l’IA.");
    getDocs.mockResolvedValueOnce(answer([], true));
    await expect(ask()).rejects.toThrow("Rien n’a été envoyé");
    getDocs.mockResolvedValueOnce(answer(["Mbuyi Modèle"]));
    expect((await ask()).teachers).toEqual(["Mbuyi Modèle"]);
  });
});
