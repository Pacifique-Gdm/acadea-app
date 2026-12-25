import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

// 24/12/2026 (Pacifique) : « pas de terminal connecté = aucune absence » (élèves et personnel), puis école connectée :
// absences à partir du jour du premier envoi. Page d'essai locale, composants réels, réponses du serveur fictives.
// ACADEA_CAPTURES_ETAPE=avant : photographie seulement (ancien code), sans vérification.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/presence-sans-terminal";
const AVANT = process.env.ACADEA_CAPTURES_ETAPE === "avant";
const MESSAGE = "La présence par terminal n'est pas encore active dans votre école. Elle s'activera automatiquement dès que votre terminal enverra son premier passage.";
const people = ["Mbuyi Jean", "Lukusa Marie", "Kalala Paul"].map((name, index) => ({ personType: "teacher", personId: `p${index}`, name, role: "teacher", gender: index === 1 ? "F" : "M", terminalNumber: `PER00000${index + 1}` }));
const ETATS = { "non-connectee": { connected: false, since: null }, connectee: { connected: true, since: "2026-12-22" } } as const;

for (const etat of AVANT ? ["non-connectee"] as const : ["non-connectee", "connectee"] as const) for (const theme of ["clair", "sombre"] as const) {
  test(`présences, école ${etat}, ${theme}`, async ({ page }) => {
    test.setTimeout(240_000);
    await mkdir(OUT, { recursive: true });
    // Jeudi 24/12/2026, 10 h : lundi, mardi et mercredi sont des jours de cours passés.
    await page.clock.setFixedTime(new Date("2026-12-24T09:00:00Z"));
    const connection = ETATS[etat];
    const overview = { scope: "teachers", numbers: [], teachers: [], people, passages: [], pending: [], terminals: [], timeZone: "Africa/Kinshasa", connection,
      // Règles définitives (25/12/2026) : l'état de chacun vient du serveur.
      presence: { terminal: null, states: people.map((person) => ({ personId: person.personId, state: etat === "connectee" ? "absent" : "waiting", time: null, passageId: null, lateAfter: null, hours: null })) } };
    const presence = { connection, timeZone: "Africa/Kinshasa", today: "2026-12-24", lastSyncAt: null, groups: [{ students: ["e0", "e1", "e2", "e3"], days: Object.fromEntries(["2026-12-21", "2026-12-22", "2026-12-23"].map((date) => [date, "absent"])) }] };
    // Le vrai fichier est gardé (d'autres écrans en utilisent le reste) ; seules ces deux réponses du serveur sont fictives.
    await page.route((url) => url.pathname.endsWith("/src/services/provisioning.ts"), async (route) => {
      const response = await route.fetch();
      const body = (await response.text())
        .replace(/export (async )?function requestBiometricOverview\b/, "$1function requestBiometricOverviewServeur")
        .replace(/export (async )?function requestStudentPresence\b/, "$1function requestStudentPresenceServeur")
        .replace(/export (async )?function requestBiometricConnection\b/, "$1function requestBiometricConnectionServeur");
      await route.fulfill({ response, body: `${body}\nexport const requestBiometricConnection = async () => (${JSON.stringify(connection)}); export const requestStudentPresence = async () => (${JSON.stringify(presence)}); export const requestBiometricOverview = async () => (${JSON.stringify(overview)});` });
    });
    for (const ecran of ["eleves", "personnel"] as const) for (const largeur of [320, 360, 390, 430, 1440]) {
      await page.setViewportSize({ width: largeur, height: largeur >= 1024 ? 900 : 780 });
      await page.goto(`/e2e/fixtures/presence-sans-terminal.html?ecran=${ecran}&theme=${theme}`);
      await page.waitForSelector(ecran === "eleves" ? "[data-attendance-class]" : "[data-staff-attendance-sheet]", { timeout: 60_000 });
      await page.waitForTimeout(400);
      const nom = `${ecran}-${etat}-${theme}-${largeur}`;
      await page.screenshot({ path: join(OUT, `${nom}.png`), fullPage: true });
      if (AVANT) continue;
      const absents = await page.getByText(/^Absente?s?$/).filter({ visible: true }).count();
      if (etat === "non-connectee") {
        await expect(page.getByText(MESSAGE), nom).toBeVisible();
        expect(absents, nom).toBe(0);
      } else {
        await expect(page.getByText(MESSAGE), nom).toHaveCount(0);
        expect(absents, nom).toBeGreaterThan(0);
        // Élèves : mardi 22 et mercredi 23 seulement, 4 élèves ; jamais lundi 21, avant le premier envoi.
        if (ecran === "eleves") expect(await page.locator("[data-absent-jour-passe]").count(), nom).toBe(8);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), nom).toBeLessThanOrEqual(0);
    }
  });
}
