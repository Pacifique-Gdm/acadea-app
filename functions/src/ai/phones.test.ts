import { describe, expect, it } from "vitest";
import { sanitizeAiText, whitelistDocumentContext } from "./sanitize.js";

const masked = (value: string) => sanitizeAiText(value).sanitized;

describe("téléphones masqués, montants et dates gardés", () => {
  it.each([
    "1 250 000 FC", "1.250.000 FC", "12 500 000 FC", "1 250 000 000 FC", "+12 500 000 FC", "243 810 000 000 FC", "185,50 $", "250 000 FC", "810 000 000",
    "08-12-2026", "08/12/2026", "08.12.2026", "08 12 2026", "2026-12-08", "le 08-12-2026 10 h 30", "le 01.12.2026 18 élèves", "du 08-12-2026 au 18-12-2026",
    "2026-2027", "Année scolaire 2026 - 2027", "N° 045/EFLP/2026", "de 07 h 30 à 12 h 30",
    "Appeler avant le 18-12-2026", "Contacter les familles pour 12 500 000 FC", "Appeler les parents de l'année 2026-2027",
  ])("laisse « %s » intact", (value) => expect(masked(value)).toBe(value));

  it.each([
    "+243 999 123 456", "+243810000000", "+243 (0) 810 000 000", "00243 810 000 000", "243 810 000 000", "0810000000", "0810 000 000", "081 000 00 00", "08 10 00 00 00", "+33 6 12 34 56 78",
  ])("masque %s", (value) => expect(masked(`Le bureau répond au ${value} le 12 décembre.`)).toBe("Le bureau répond au [TÉLÉPHONE] le 12 décembre."));

  it("masque un numéro sans 0 seulement s'il est annoncé, et tous les numéros d'une liste", () => {
    expect(masked("Tél. : 810 000 000")).toBe("Tél. : [TÉLÉPHONE]");
    expect(masked("Appelez le 81 000 00 00")).toBe("Appelez le [TÉLÉPHONE]");
    expect(masked("0810000000/0820000000 et 0990000000 0970000000")).not.toMatch(/\d/);
  });

  it("sépare téléphone, montant et date dans une même phrase", () => {
    expect(masked("Payer 2 450 000 FC avant le 20-12-2026, question au 0810 000 000.")).toBe("Payer 2 450 000 FC avant le 20-12-2026, question au [TÉLÉPHONE].");
  });

  it("envoie la vraie année scolaire", () => {
    expect(whitelistDocumentContext({ academicYearName: "2026-2027", date: "2026-12-08" })).toEqual({ academicYearName: "2026-2027", date: "2026-12-08" });
  });
});
