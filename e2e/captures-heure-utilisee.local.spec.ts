import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

// F3 (26/12/2026) : changer l'heure d'une période déjà utilisée. Page d'essai locale, composant réel, données fictives.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/heure-utilisee";
const CAS = [["publie", "ecole"], ["valide", "ecole"], ["publie", "section"]] as const;

for (const theme of ["clair", "sombre"] as const) for (const [horaire, compte] of CAS) {
  test(`heure utilisée, horaire ${horaire}, compte ${compte}, ${theme}`, async ({ page }) => {
    test.setTimeout(180_000);
    await mkdir(OUT, { recursive: true });
    for (const largeur of [320, 390, 1440]) {
      const nom = `heure-${horaire}-${compte}-${theme}-${largeur}`;
      await page.setViewportSize({ width: largeur, height: 1700 });
      await page.goto(`/e2e/fixtures/heure-utilisee.html?horaire=${horaire}&compte=${compte}&theme=${theme}`);
      await expect(page.getByText(/Nouvelle heure à la prochaine publication de l’horaire/), nom).toBeVisible({ timeout: 60_000 });
      await page.getByRole("button", { name: "Modifier", exact: true }).first().click();
      const editor = page.getByTestId("period-hour-editor");
      await expect(editor, nom).toBeVisible();
      await expect(editor.getByLabel("Début actuel"), nom).toHaveText(/07.h.30/);
      const save = editor.getByRole("button", { name: "Changer l’heure" });
      if (compte === "section") {
        await expect(editor.getByText(/commune à toute l’école/), nom).toBeVisible();
        await expect(save, nom).toBeDisabled();
      } else {
        await expect(editor.getByText(horaire === "publie" ? /L’horaire publié garde l’ancienne jusqu’à la prochaine publication/ : /devra être généré et validé de nouveau/), nom).toBeVisible();
        await save.click();
        await expect(editor.getByText("Choisissez une nouvelle heure."), nom).toBeVisible();
        await editor.getByLabel("Nouveau début").fill("07:40");
        await expect(editor.getByText("Choisissez une nouvelle heure."), nom).toHaveCount(0);
        await expect(save, nom).toBeEnabled();
      }
      // Téléphone étroit : l’heure tapée se lit en entier.
      for (const champ of ["Nouveau début", "Nouvelle fin"]) expect((await editor.getByLabel(champ).boundingBox())!.width, `${nom} ${champ}`).toBeGreaterThanOrEqual(125);
      const trop = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-testid=period-hour-editor], [data-testid=period-hour-editor] *")].filter((item) => { const box = item.getBoundingClientRect(); return box.width > 0 && !item.closest("[data-button-bar]") && (box.right > innerWidth + 1 || box.left < -1); }).length);
      expect(trop, nom).toBe(0);
      await page.waitForTimeout(300);
      await page.screenshot({ path: join(OUT, `${nom}.png`), fullPage: true });
    }
  });
}
