import { describe, expect, it } from "vitest";
import { publishedNow, publishedNowText, replacementText } from "./publishedNow";
import { CTEB_SECONDAIRE, type TimetableScope } from "./sectionTimetable";
import type { Timetable } from "./studyTypes";

// Pacifique, 30/12/2026 : avant « Publier », l'écran dit quel horaire l'école suit et ce qui sera remplacé.
const doc = (version: number, sectionId?: string, extra: Partial<Timetable> = {}) => ({ id: `${sectionId ?? "ecole"}-${version}`, version, sectionId, status: "PUBLISHED", activePublished: true, ...extra }) as Timetable;
const pair = (version: number, extra: Partial<Timetable> = {}) => ["CTEB", "Secondaire"].map((section) => doc(version, section, { sectionGroup: CTEB_SECONDAIRE, ...extra }));
const plain = (text: string) => text.replace(/\u00a0/g, " ");
const line = (items: Timetable[], scope?: TimetableScope) => plain(publishedNowText(publishedNow(items, scope), scope));
const question = (items: Timetable[], version: number, scope?: TimetableScope) => plain(replacementText(publishedNow(items, scope), version, scope));

describe("horaire suivi par l'école", () => {
  it("rien de publié : aucune ligne, même avec un brouillon, un horaire validé ou un ancien horaire", () => {
    expect(line([])).toBe("");
    expect(line([doc(1, undefined, { status: "DRAFT", activePublished: false }), doc(2, undefined, { status: "VALID", activePublished: false }), doc(3, undefined, { activePublished: false })])).toBe("");
    expect(line([doc(4, "Primaire")], CTEB_SECONDAIRE)).toBe("");
  });

  it("toute l'école : les vrais numéros", () => {
    const items = [doc(3, undefined, { activePublished: false }), doc(5), doc(7, undefined, { status: "VALID", activePublished: false })];
    expect(line(items)).toBe("L’école suit actuellement la version 5.");
    expect(question(items, 7)).toBe("L’école suit la version 5. Si vous publiez la version 7, elle la remplacera immédiatement pour toutes les classes concernées.");
  });

  it("toute l'école : dit aussi les horaires de section remplacés, avec leurs versions", () => {
    const items = [doc(5), ...pair(6), doc(8, "Primaire")];
    expect(line(items)).toBe("L’école suit actuellement la version 5 (toute l’école), la version 6 (CTEB + Secondaire) et la version 8 (Primaire).");
    expect(question(items, 9)).toContain("Si vous publiez la version 9, elle les remplacera immédiatement");
  });

  it("une section : la sienne seulement, sinon celle de toute l'école", () => {
    expect(line([doc(5), doc(8, "Primaire"), doc(9, "Maternelle")], "Primaire")).toBe("L’école suit actuellement la version 8 (Primaire).");
    expect(line([doc(5), doc(9, "Maternelle")], "Primaire")).toBe("L’école suit actuellement la version 5 (toute l’école).");
  });

  it("CTEB + Secondaire : une seule version pour les deux, ou chacune la sienne", () => {
    expect(question([...pair(5), doc(8, "Primaire")], 7, CTEB_SECONDAIRE)).toBe("L’école suit la version 5 (CTEB + Secondaire). Si vous publiez la version 7, elle la remplacera immédiatement pour toutes les classes concernées.");
    expect(line([doc(3, "CTEB"), doc(4, "Secondaire")], CTEB_SECONDAIRE)).toBe("L’école suit actuellement la version 3 (CTEB) et la version 4 (Secondaire).");
    expect(line([doc(2), doc(3, "CTEB")], CTEB_SECONDAIRE)).toBe("L’école suit actuellement la version 2 (toute l’école) et la version 3 (CTEB).");
  });
});
