// Super admin : « Passages des terminaux » et « Terminaux et appareils » (oui de Pacifique, 22/12/2026).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlatformPassagesScreen, PlatformTerminalsScreen, passagesBreakdown, readAtText, resultBreakdownText, shiftDate, terminalReasonText } from "./PlatformTerminalScreens";
import type { PlatformPassages, PlatformTerminalRow } from "../../services/provisioning";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const platform = read("./PlatformModule.tsx");

function allSources(dir: URL): Array<[string, string]> {
  return readdirSync(dir).flatMap((name) => {
    const url = new URL(`${name}${statSync(new URL(name, dir)).isDirectory() ? "/" : ""}`, dir);
    if (statSync(url).isDirectory()) return allSources(url);
    return /\.(tsx?|jsx?)$/.test(name) && !/\.test\./.test(name) ? [[url.pathname, readFileSync(url, "utf8")] as [string, string]] : [];
  });
}

describe("entrées du Menu : Super admin seulement", () => {
  it("les deux entrées et les deux tiroirs exigent le rôle super_admin", () => {
    expect(platform).toContain('{user.role === "super_admin" && <PlatformMenuTool icon={Fingerprint} title="Passages des terminaux"');
    expect(platform).toContain('{user.role === "super_admin" && <PlatformMenuTool icon={Activity} title="Terminaux et appareils"');
    expect(platform).toContain('{platformMenuDrawer === "terminal-passages" && user.role === "super_admin" && (');
    expect(platform).toContain('{platformMenuDrawer === "terminal-health" && user.role === "super_admin" && (');
    expect(platform.match(/<PlatformPassagesScreen /g)).toHaveLength(1);
    expect(platform.match(/<PlatformTerminalsScreen /g)).toHaveLength(1);
  });

  it("aucun autre écran (école, secrétaire, discipline, caisse, parent, enseignant) n'utilise ces écrans ni ces lectures", () => {
    const users = allSources(new URL("../../", import.meta.url))
      .filter(([, source]) => /PlatformTerminalScreens|requestPlatformPassages|requestPlatformTerminals|platform-biometric-/.test(source))
      .map(([path]) => path.replace(/^.*\/src\//, "src/"));
    expect(users.sort()).toEqual(["src/modules/platform/PlatformModule.tsx", "src/modules/platform/PlatformTerminalScreens.tsx", "src/services/provisioning.ts"]);
  });
});

const passages: PlatformPassages = {
  date: "2026-12-22", schoolId: null, limit: 500, truncated: true,
  passages: [
    { schoolId: "school-a", schoolName: "École Fictive A", number: "CS1A0001", localDate: "2026-12-22", localTime: "07:10", occurredAt: "2026-12-22T06:10:00.000Z", verification: "fingerprint", result: "received" },
    { schoolId: "school-a", schoolName: "École Fictive A", number: "CS1A0001", localDate: "2026-12-22", localTime: "15:40", occurredAt: "2026-12-22T14:40:00.000Z", verification: "card", result: "received" },
    { schoolId: "school-b", schoolName: "École Fictive B", number: "999", localDate: "2026-12-22", localTime: "07:20", occurredAt: "2026-12-22T05:20:00.000Z", verification: "card", result: "unknown_number" },
    { schoolId: "school-b", schoolName: "École Fictive B", number: "PER000002", localDate: "2026-12-22", localTime: "06:55", occurredAt: "2026-12-22T04:55:00.000Z", verification: "fingerprint", result: "to_check" },
  ],
};
const row = (extra: Partial<PlatformTerminalRow>): PlatformTerminalRow => ({
  schoolId: "school-a", schoolName: "École Fictive A", terminalId: "term-a", terminalName: "Entrée", deviceId: "pc", deviceName: "PC", lastReceivedAt: "2026-12-22T08:50:00.000Z",
  passagesToday: 3, clockOffsetSeconds: 4, timeZone: "Africa/Kinshasa", lastKeyRefusedAt: null, syncVersion: null, status: "green", reasons: [], ...extra,
});

describe("écrans", () => {
  it("passages : tous les passages (le 1er comme les suivants), matricule, résultat, plafond affiché ; aucun bouton Actualiser", () => {
    const html = renderToStaticMarkup(createElement(PlatformPassagesScreen, { schools: [{ id: "school-a", name: "École Fictive A" }], refreshToken: 0, initial: passages }));
    expect(html.match(/CS1A0001/g)?.length).toBe(4); // 2 passages × (liste téléphone + tableau)
    for (const text of ["07:10:00", "15:40:00", "Reçu", "Numéro inconnu", "À vérifier", "Empreinte", "Carte", "22/12/2026 : 4 passages · 2 reçus · 1 numéro inconnu · 1 à vérifier · 2 écoles", "seuls les 500 plus récents", "Jour d&#x27;avant", "Jour d&#x27;après", "Toutes les écoles"]) expect(html).toContain(text);
    expect(html).not.toMatch(/Actualiser/);
  });

  it("29/12/2026 : écoles de fuseaux différents : fuseau écrit à côté de l'heure et ordre expliqué ; rien si tout est à la même heure", () => {
    const draw = (rows: PlatformPassages["passages"]) => renderToStaticMarkup(createElement(PlatformPassagesScreen, { schools: [], refreshToken: 0, initial: { ...passages, passages: rows } }));
    const mixed = draw(passages.passages);
    expect(mixed).toContain("La liste suit l&#x27;ordre réel des passages.");
    expect(mixed.match(/>UTC\+1</g)).toHaveLength(4); // 2 passages × (liste téléphone + tableau)
    expect(mixed.match(/>UTC\+2</g)).toHaveLength(4);
    expect(draw(passages.passages.slice(0, 2))).not.toMatch(/UTC|ordre réel/);
  });

  it("terminaux : couleurs, raisons en français, version de Sync « — » ; aucun bouton Actualiser", () => {
    const rows = [
      row({ schoolName: "École Fictive B", terminalName: "Portail", status: "red", reasons: ["key_refused", "nothing_7_days"], lastKeyRefusedAt: "2026-12-21T06:00:00.000Z", timeZone: "Africa/Lubumbashi", passagesToday: 0 }),
      row({ deviceId: "0a1b2c3d4e5f", deviceName: "Portable", status: "red", reasons: ["not_read_1_day", "clock", "unreachable", "password_refused"], lastReceivedAt: "2026-12-20T06:00:00.000Z" }),
      row({}),
    ];
    const html = renderToStaticMarkup(createElement(PlatformTerminalsScreen, { refreshToken: 0, initialRows: rows }));
    for (const text of ["Problème", "Tout va bien", "2 en rouge", "1 en vert", "Terminal injoignable", "Mot de passe du terminal refusé", "Clé refusée le\u00a021/12/2026", "Rien reçu depuis 7 jours", "Rien reçu depuis plus de 24 heures", "Écart d&#x27;horloge à vérifier", "Entrée · Portable", "Portail · PC", "Lubumbashi (UTC+2)", "Kinshasa (UTC+1)", "Version de Sync"]) expect(html).toContain(text);
    expect(html).not.toMatch(/orange|À surveiller/i);
    expect(html.match(/>—</g)?.length).toBeGreaterThanOrEqual(6);
    expect(html).not.toMatch(/Actualiser/);
  });

  it("23/12/2026 : même détail sur les deux écrans, heure de lecture, passages d'un terminal hors service signalés", () => {
    const html = renderToStaticMarkup(createElement(PlatformPassagesScreen, { schools: [], refreshToken: 0, initial: { ...passages, truncated: false, readAt: "2026-12-23T13:13:00.000Z", outOfServicePassages: 2 } }));
    expect(html).toContain("Dont 2 passages d&#x27;un terminal désactivé, remplacé ou supprimé : ils ne sont pas comptés dans « Terminaux et appareils ».");
    expect(readAtText("2026-12-23T13:13:00.000Z")).toMatch(/^Chiffres lus le\s23\/12\/2026 à\s14\sh\s13 \(heure de Kinshasa\)\. La flèche ronde de l'en-tête les relit\.$/);
    expect(html).toContain(readAtText("2026-12-23T13:13:00.000Z").replace("'", "&#x27;"));
    const plain = renderToStaticMarkup(createElement(PlatformPassagesScreen, { schools: [], refreshToken: 0, initial: passages }));
    expect(plain).not.toContain("terminal désactivé");
    const terminals = renderToStaticMarkup(createElement(PlatformTerminalsScreen, { refreshToken: 0, initialCheckedAt: "2026-12-23T13:10:00.000Z", initialRows: [
      row({ passagesToday: 9, passagesTodayByResult: { received: 5, unknownNumber: 4, toCheck: 0 } }),
      row({ terminalId: "term-b", deviceId: "pc-b", passagesToday: 3, passagesTodayByResult: { received: 3, unknownNumber: 0, toCheck: 0 } }),
    ] }));
    expect(terminals).toContain(readAtText("2026-12-23T13:10:00.000Z").replace("'", "&#x27;"));
    expect(terminals.match(/5 reçus · 4 numéros inconnus/g)).toHaveLength(2); // liste téléphone + tableau
    expect(terminals).not.toContain("3 reçus"); // détail inutile quand tout est reçu
  });

  it("détail par résultat", () => {
    expect(resultBreakdownText({ received: 7, unknownNumber: 2, toCheck: 0 })).toBe("7 reçus · 2 numéros inconnus");
    expect(resultBreakdownText({ received: 1, unknownNumber: 1, toCheck: 1 })).toBe("1 reçu · 1 numéro inconnu · 1 à vérifier");
    expect(resultBreakdownText({ received: 0, unknownNumber: 0, toCheck: 0 })).toBe("");
    expect(passagesBreakdown(passages.passages)).toEqual({ received: 2, unknownNumber: 1, toCheck: 1 });
  });

  it("textes et dates", () => {
    expect(shiftDate("2026-12-01", -1)).toBe("2026-11-30");
    expect(shiftDate("2026-12-31", 1)).toBe("2027-01-01");
    expect(terminalReasonText("no_key", row({}))).toBe("Aucune clé active");
    expect(terminalReasonText("time_zone", row({}))).toBe("Fuseau du terminal différent de celui de l'école");
  });
});
