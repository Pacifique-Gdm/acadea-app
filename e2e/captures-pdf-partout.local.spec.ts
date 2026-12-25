import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import manageSchool from "../api/manage-school.js";
import provision from "../api/provision-school-account.js";
import { fixture, type Handler } from "./support/emulatorRecipe";

// « PDF » à la place de « Imprimer » (oui de Pacifique, 25/12/2026) : Parents / Tuteurs, fiche médicale, tableau
// d'homogénéité d'âge (Secrétaire) et Personnels (Administrateur). 320, 390 et 1440 px ; émulateurs, données fictives.
const OUT = process.env.ACADEA_CAPTURES_DIR || "test-results/captures";
const now = "2026-12-25T07:00:00.000Z";
const mesures: { ecran: string; largeur: number; texte: string; entier: boolean }[] = [];

async function shoot(page: Page, box: Locator, name: string) {
  const button = box.locator("button:has(.pdf-word-tous)").locator("visible=true").first();
  for (const [width, height] of [[320, 720], [390, 844], [1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(500);
    await button.scrollIntoViewIfNeeded();
    const word = button.locator(".pdf-word-tous");
    await expect.soft(word, `${name} à ${width}`).toBeVisible();
    await expect.soft(box, `${name} à ${width} : plus de « Imprimer »`).not.toContainText("Imprimer");
    const entier = await button.evaluate((el) => { const r = el.getBoundingClientRect(), w = el.querySelector(".pdf-word-tous")!.getBoundingClientRect(); return w.width > 0 && w.left >= r.left - 0.5 && w.right <= r.right + 0.5; });
    expect.soft(entier, `${name} à ${width} : « PDF » entier dans son bouton`).toBe(true);
    mesures.push({ ecran: name, largeur: width, texte: (await word.innerText()).trim(), entier });
    await page.screenshot({ path: `${OUT}/pdf-${name}-${width}.png` });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function openTool(page: Page, family: RegExp, tool: RegExp, dialog: string) {
  await page.getByRole("button", { name: "Menu", exact: true }).locator("visible=true").last().click();
  const entry = page.getByRole("button", { name: tool }).locator("visible=true").first();
  if (!await entry.isVisible().catch(() => false)) await page.getByRole("button", { name: family }).locator("visible=true").first().click();
  await entry.click();
  const box = page.getByRole("dialog", { name: dialog, exact: true });
  await expect(box).toBeVisible();
  return box;
}

test("« PDF » écrit partout à la place de « Imprimer »", async ({ browser }) => {
  test.setTimeout(420_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed(["secretary", "school_admin"]);
  const base = { schoolId: f.school, schoolYearId: f.year }, id = `${f.tag}-eleve`, parentId = `${f.tag}-parent`, classId = `${f.tag}-classe`;
  await f.put(`classes/${classId}`, { ...base, id: classId, name: "1ère Humanité", section: "Secondaire", option: "Sciences", active: true, createdAt: now });
  await f.put(`students/${id}`, { ...base, id, parentId, matricule: "ESSAI-1", nom: "Eleve", postnom: "Fictif", prenom: "Essai", sexe: "F", birthDate: "2012-04-05", className: "1ère Humanité", classId,
    option: "Sciences", section: "Secondaire", status: "ACTIVE", searchArchived: false, sortName: "eleve fictif essai", createdAt: now });
  await f.put(`parents/${parentId}`, { ...base, id: parentId, fullName: "Parent Fictif", lastName: "Parent", firstName: "Fictif", phone: "+243000000000", email: "parent@example.invalid", studentIds: [id], status: "active", active: true, createdAt: now });
  await f.put(`studentMedicalRecords/${id}`, { ...base, id, studentId: id, bloodGroup: "O", allergies: "", createdAt: now, updatedAt: now });
  const handlers: Record<string, Handler> = { "/api/manage-school": manageSchool as Handler, "/api/provision-school-account": provision as Handler };
  try {
    const secretary = await f.session(browser, "secretary", handlers);
    try {
      const page = secretary.page;
      const parents = await openTool(page, /^Personnes/, /^Parents \/ Tuteurs/, "Parents / Tuteurs");
      await expect(parents.getByText("Parent Fictif").first()).toBeVisible();
      await shoot(page, parents, "parents-tuteurs");
      await page.reload();
      const list = await openTool(page, /^Personnes|^Santé|^Élèves/, /^Fiches médicales/, "Fiches médicales");
      await list.getByPlaceholder("Rechercher un élève").fill("Eleve");
      await list.locator("[data-medical-student-row] button").first().click();
      await shoot(page, page.getByRole("dialog", { name: /^Fiche médicale ·/ }), "fiche-medicale");
      await page.reload();
      await shoot(page, await openTool(page, /^Pédagogie|^Élèves|^Personnes/, /homogénéité d’âge/, "Tableau d’homogénéité d’âge"), "homogeneite-age");
    } finally { await secretary.context.close(); }
    const admin = await f.session(browser, "school_admin", handlers);
    try { await shoot(admin.page, await openTool(admin.page, /^Personnes/, /^Personnels/, "Personnels"), "personnels"); }
    finally { await admin.context.close(); }
    expect(mesures.map((item) => item.texte)).toEqual(Array(12).fill("PDF"));
  } finally {
    await writeFile(`${OUT}/pdf-mesures.json`, JSON.stringify(mesures, null, 1));
    await f.cleanup();
  }
});
