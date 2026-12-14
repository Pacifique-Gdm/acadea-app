import { describe, expect, it, vi } from "vitest";

vi.mock("../../services/auth", () => ({ getCurrentFirebaseIdToken: async () => "jeton" }));
vi.mock("../../config/apiUrl", () => ({ resolveApiUrl: (path: string) => path }));

import { SERVER_MESSAGES } from "../../utils/userFacingError";
import { loadPrefectDashboard } from "./prefectDashboard";
import { loadPrefectDiscipline } from "./prefectDiscipline";
import { loadPrefectPayments } from "./prefectPayments";
import { loadPrefectStaff } from "./prefectStaff";

// 14/12/2026 : « Personnel de mes sections indisponible » apparaissait quand le serveur ne renvoyait pas
// de vraie réponse (serveur non branché dans l'essai, page d'erreur de l'hébergeur). Message commun à la place.
const pageHebergeur = vi.fn(async () => new Response("<html>An error occurred</html>", { status: 504 })) as unknown as typeof fetch;

describe("blocs du Préfet : serveur non joint = message commun, jamais « … indisponible »", () => {
  it.each([
    ["Personnel de mes sections", () => loadPrefectStaff("u1", "s", "y", { today: "2026-12-14", fetcher: pageHebergeur })],
    ["Tableau de pilotage", () => loadPrefectDashboard("u1", "s", "y", { today: "2026-12-14", fetcher: pageHebergeur })],
    ["Discipline", () => loadPrefectDiscipline("u1", "s", "y", { fetcher: pageHebergeur })],
    ["Situation des paiements", () => loadPrefectPayments("u1", "s", "y", { fetcher: pageHebergeur })],
  ])("%s", async (_nom, charger) => {
    await expect(charger()).rejects.toThrow(SERVER_MESSAGES.unreachable);
  });
});
