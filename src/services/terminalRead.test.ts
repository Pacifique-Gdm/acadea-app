// 29/12/2026 (Pacifique) : lire d'abord, rien d'alarmant avant la fin de la lecture ; tri des passages du plus récent au plus ancien.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newestFirst, passageClock } from "../modules/biometrics/presenceDesk";
import { ERROR_MESSAGES, SERVER_MESSAGES } from "../utils/userFacingError";
import type { BiometricPassageRow } from "./provisioning";
import { readTerminal, TERMINAL_RETRY_MS } from "./terminalRead";

const code = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const online = (value: boolean) => vi.stubGlobal("navigator", { onLine: value });

describe("lecture de l'état du terminal", () => {
  beforeEach(() => { vi.useFakeTimers(); online(true); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const outcome = async (read: () => Promise<unknown>) => {
    const result = readTerminal(read).then((value) => ({ value, message: "" }), (error: Error) => ({ value: undefined, message: error.message }));
    await vi.runAllTimersAsync();
    return result;
  };

  it("un échec court n'est jamais annoncé : la nouvelle tentative donne la bonne réponse", async () => {
    const read = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValue("lu");
    expect(await outcome(read)).toEqual({ value: "lu", message: "" });
    expect(read).toHaveBeenCalledTimes(2);
  });
  it("aucune annonce avant la dernière nouvelle tentative", async () => {
    let told = false;
    const reading = readTerminal(() => Promise.reject(new TypeError("Failed to fetch"))).catch(() => { told = true; });
    await vi.advanceTimersByTimeAsync(TERMINAL_RETRY_MS.reduce((sum, wait) => sum + wait, 0) - 1);
    expect(told).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await reading;
    expect(told).toBe(true);
  });
  it("« Pas d'Internet » seulement si l'appareil n'a pas Internet ; sinon la vraie cause, sans parler d'Internet", async () => {
    const failures = [new TypeError("Failed to fetch"), Object.assign(new Error("Firebase: Error (auth/network-request-failed)."), { code: "auth/network-request-failed" }), new Error("Connexion indisponible. L'opération n'a pas été confirmée par le serveur.")];
    for (const failure of failures) {
      online(true);
      expect((await outcome(() => Promise.reject(failure))).message).toBe(SERVER_MESSAGES.unreachable);
      online(false);
      expect((await outcome(() => Promise.reject(failure))).message).toBe(ERROR_MESSAGES.network);
    }
    expect(SERVER_MESSAGES.unreachable).not.toMatch(/internet/i);
  });
  it("accès refusé ou session expirée : dit tout de suite ; un message clair d'Acadéa reste tel quel", async () => {
    const refused = vi.fn().mockRejectedValue(Object.assign(new Error("Missing or insufficient permissions"), { code: "permission-denied" }));
    await outcome(refused);
    expect(refused).toHaveBeenCalledTimes(1);
    expect((await outcome(() => Promise.reject(new Error("Lecture réservée au super administrateur.")))).message).toBe("Lecture réservée au super administrateur.");
  });
  it("tous les écrans du terminal passent par cette lecture", () => {
    for (const [path, count] of [["components/discipline/DisciplineAttendanceDrawer.tsx", 2], ["modules/biometrics/StaffAttendanceSheet.tsx", 1], ["modules/biometrics/PresenceDeskPage.tsx", 1], ["modules/platform/PlatformTerminalScreens.tsx", 2]] as const) {
      expect(code(path).match(/readTerminal\(/g), path).toHaveLength(count);
    }
  });
});

describe("passages : du plus récent au plus ancien", () => {
  const passage = (id: string, extra: Partial<BiometricPassageRow>) => ({ id, localDate: "2026-12-29", localTime: "07:10", occurredAt: "2026-12-29T06:10:05.000Z", clockDriftSeconds: 0, resolution: null, ...extra }) as BiometricPassageRow;
  it("heure exacte à la seconde ; heure corrigée seulement une fois acceptée", () => {
    expect(passageClock(passage("a", {}))).toBe("07:10:05");
    const wrong = { localTime: "09:00", occurredAt: "2026-12-29T08:00:10.000Z", clockDriftSeconds: 3625, correctedLocalTime: "07:59" };
    expect(passageClock(passage("b", wrong))).toBe("09:00:10");
    expect(passageClock(passage("b", { ...wrong, resolution: { action: "accepted", acceptedLocalTime: "07:59" } as BiometricPassageRow["resolution"] }))).toBe("07:59:45");
  });
  it("jour, puis heure montrée ; même seconde : dernier arrivé en haut", () => {
    const rows = [passage("hier", { localDate: "2026-12-28", localTime: "15:00" }), passage("egal-1", {}), passage("egal-2", {}), passage("apres", { occurredAt: "2026-12-29T06:10:06.000Z" })];
    expect(newestFirst(rows).map((row) => row.id)).toEqual(["apres", "egal-2", "egal-1", "hier"]);
  });
});

it("exception « à gauche » : dans la règle commune, jamais écran par écran", () => {
  const css = code("styles/textesJustifies.css");
  expect(css).toMatch(/\[data-texte-gauche\], \[data-texte-gauche\] \*\n?\r?\n?\) \{ text-align: justify;/);
  expect(css).toContain("[data-coupe]:not(.acadea-pdf *, [data-texte-gauche], [data-texte-gauche] *) {");
  expect(code("components/discipline/DisciplineAttendanceDrawer.tsx")).toContain("data-texte-gauche>Source enregistrée");
});
