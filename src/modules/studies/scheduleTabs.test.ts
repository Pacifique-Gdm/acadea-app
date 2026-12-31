import { describe, expect, it } from "vitest";
import { daysText, followedDays, historyOf, preparationOf, previousOf, startOf, type Shown } from "./scheduleTabs";

// Nouvel écran Horaires (31/12/2026) : ce qui va dans « En cours », « En préparation » et « Historique ».
const item = (version: number, extra: Partial<Shown> = {}) => ({ id: `v${version}`, version, status: "PUBLISHED", activeDraft: false, activePublished: false, createdBy: "d", createdAt: `2026-09-0${version}T08:00:00.000Z`, ...extra }) as Shown;
const now = item(5, { activePublished: true, effectiveFrom: "2027-01-11", replaces: ["v3"] });
const old = item(3, { publishedAt: "2026-09-07T08:00:00.000Z" }), older = item(1, { publishedAt: "2026-09-01T08:00:00.000Z" });

describe("horaire en préparation", () => {
  it("le brouillon en cours d'abord, sinon l'horaire validé plus récent que l'horaire suivi", () => {
    const valid = item(7, { status: "VALID" }), draft = item(6, { status: "DRAFT", activeDraft: true });
    expect(preparationOf([now, valid], now)?.id).toBe("v7");
    expect(preparationOf([now, valid, draft], now)?.id).toBe("v6");
    expect(preparationOf([now, item(4, { status: "VALID" }), item(2, { status: "DRAFT" })], now)).toBeUndefined();
  });
  it("jamais un horaire suivi, prévu, annulé, incomplet, ni déjà publié à une date", () => {
    const prepared = item(7, { status: "VALID" });
    expect(preparationOf([now, item(8, { status: "VALID", changeState: "scheduled", restoredFrom: ["v7"] }), prepared], now)).toBeUndefined();
    expect(preparationOf([now, item(8, { status: "DRAFT", activeDraft: true, persistenceState: "PENDING" })], now)).toBeUndefined();
    // Le changement est annulé : l'horaire préparé peut être publié à une autre date.
    expect(preparationOf([now, item(8, { status: "DRAFT", changeState: "cancelled", restoredFrom: ["v7"] }), prepared], now)?.id).toBe("v7");
  });
  it("CTEB + Secondaire : les deux documents comptent", () => {
    const prepared = item(7, { id: "c", memberIds: ["c", "s"], status: "VALID" });
    expect(preparationOf([now, prepared, item(8, { status: "VALID", changeState: "scheduled", restoredFrom: ["s"] })], now)).toBeUndefined();
  });
});

describe("jours suivis et historique", () => {
  it("un ancien horaire a servi jusqu'à la veille du suivant", () => {
    expect(startOf(now)).toBe("2027-01-11");
    expect(followedDays(old, [now, old, older])).toEqual({ from: "2026-09-07", to: "2027-01-10" });
    expect(daysText(followedDays(older, [now, old, older]))).toBe("du 01/09/2026 au 06/09/2026");
    const same = item(4, { publishedAt: "2026-09-07T10:00:00.000Z" });
    expect(daysText(followedDays(old, [now, same, old]))).toBe("le 07/09/2026");
  });
  it("le jour est celui de l'école, pas celui de Londres", () => {
    expect(startOf(item(2, { publishedAt: "2026-09-06T23:30:00.000Z" }), "Africa/Kinshasa")).toBe("2026-09-07");
  });
  it("revenir : l'horaire remplacé, sinon le dernier suivi", () => {
    expect(previousOf([now, older, old], now)?.id).toBe("v3");
    expect(previousOf([older, old, item(5, { activePublished: true })], item(5, { activePublished: true }))?.id).toBe("v3");
    expect(previousOf([now], now)).toBeUndefined();
  });
  it("du plus récent au plus ancien, sans l'horaire suivi, prévu ou en préparation ; l'original d'une copie reste montré", () => {
    const preparation = item(9, { status: "DRAFT", activeDraft: true, createdAt: "2027-01-05T08:00:00.000Z" });
    const lines = historyOf([now, preparation, older, old, item(8, { status: "VALID", changeState: "scheduled", effectiveFrom: "2027-02-01", restoredFrom: ["v7"] }), item(7, { status: "VALID" }),
      item(6, { status: "DRAFT", createdAt: "2026-12-15T08:00:00.000Z" }), item(2, { status: "DRAFT", changeState: "cancelled", createdAt: "2026-11-30T08:00:00.000Z" })], [preparation]);
    expect(lines.map((line) => [line.label, line.title])).toEqual([["Brouillon", "Mardi 15/12/2026"], ["Changement annulé", "Lundi 30/11/2026"], ["Déjà prévu", "Lundi 07/09/2026"], ["Ancien horaire", "Du 07/09/2026 au 10/01/2027"], ["Ancien horaire", "Du 01/09/2026 au 06/09/2026"]]);
    const used = historyOf([item(8, { activePublished: true, changeState: "applied", effectiveFrom: "2027-01-11", restoredFrom: ["v7"] }), item(7, { status: "VALID" })], []);
    expect(used.map((line) => [line.label, line.note])).toEqual([["Déjà utilisé", "Déjà utilisé, depuis le lundi 11/01/2027."]]);
  });
});
