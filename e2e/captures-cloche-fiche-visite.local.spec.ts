import { mkdir } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import manageTeacherGrading from "../api/manage-teacher-grading.js";
import { fixture, invoke } from "./support/emulatorRecipe";

// 28/12/2026 (chantier F5) : l'enseignant qui reçoit une fiche de visite est prévenu dans la cloche.
// Le Préfet envoie (vrai serveur, vraies règles, émulateurs) ; le bon enseignant voit UN message, le touche et la fiche s'ouvre ;
// un autre enseignant de l'école et un enseignant d'une autre école ne voient rien. Captures 320, 390 et 1440, données fictives.
const now = "2026-12-28T07:00:00.000Z";
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/cloche-fiche-visite";

async function shoot(page: Page, name: string) {
  const loading = page.locator('[data-testid="acadea-splash"], [data-testid="loading-skeleton"], [data-testid="block-skeleton"], [aria-busy="true"], .animate-pulse');
  for (const [width, height] of [[320, 720], [390, 844], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await expect(loading, `${name} : chargement encore affiché`).toHaveCount(0, { timeout: 60_000 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/f5-${name}-${width}.png` });
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), `${name} : débordement à ${width}`).toBeLessThanOrEqual(width);
  }
}

test("F5 : la cloche prévient l'enseignant concerné, une seule fois, et ouvre la fiche", async ({ browser }) => {
  test.setTimeout(600_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed([]);
  try {
    const base = { schoolId: f.school, schoolYearId: f.year };
    const classId = `c-a-${f.tag}`, subjectId = `s-a-${f.tag}`;
    await f.put(`subjects/${subjectId}`, { ...base, id: subjectId, name: "Mathématiques", active: true, createdAt: now });
    await f.put(`classes/${classId}`, { ...base, id: classId, name: "1ère Humanité Scientifique", section: "Secondaire", option: "Scientifique", active: true, createdAt: now });
    const people = [
      ["prefet", "study_director", f.school, f.year, { studyFunction: "prefect_of_studies", name: "Ilunga Mbayo Patrick" }],
      ["concerne", "teacher", f.school, f.year, { name: "Mwamba Kabongo Jean-Pierre" }],
      ["collegue", "teacher", f.school, f.year, { name: "Lukusa Ntumba Marie" }],
      ["ailleurs", "teacher", f.other, `${f.tag}-other-year`, { name: "Kasongo Ilunga Paul" }],
    ] as const;
    for (const [key, role, schoolId, schoolYearId, extra] of people) {
      const uid = `${f.tag}-${key}`;
      f.accounts[key] = { uid, email: `${uid}@example.invalid`, password: `LocalOnly-${f.tag}-${key}!` };
      await f.auth.createUser(f.accounts[key]);
      await f.auth.setCustomUserClaims(uid, { role, schoolId });
      await f.put(`users/${uid}`, { id: uid, role, ...extra, schoolId, email: f.accounts[key].email, status: "active", active: true, activeSchoolYearId: schoolYearId, sectionIds: ["Secondaire"], section: "Secondaire" });
      if (role === "teacher") await f.put(`teachers/t-${uid}`, { schoolId, schoolYearId, id: `t-${uid}`, userId: uid, status: "active", active: true, createdAt: now, updatedAt: now });
    }

    // Le Préfet envoie, puis corrige et renvoie la même fiche : un seul message en tout.
    const prefet = await f.token("prefet");
    const visit = { classId, subjectId, teacherId: `t-${f.accounts.concerne.uid}`, visitDate: "2026-12-28", strengths: "Leçon bien préparée, élèves attentifs.", improvements: "Laisser plus de temps aux élèves pour répondre.", advice: "Donner plus d'exercices au tableau.", nextVisitDate: "" };
    const sent = await invoke(manageTeacherGrading as never, prefet, { action: "class-visit-save", ...base, visit, send: true });
    expect(sent.status, JSON.stringify(sent.payload)).toBe(200);
    const visitId = (sent.payload.visit as { id: string }).id;
    expect((await invoke(manageTeacherGrading as never, prefet, { action: "class-visit-save", ...base, visitId, visit: { ...visit, advice: "Donner plus d'exercices au tableau, puis les corriger ensemble." }, send: true })).status).toBe(200);
    const notices = (await f.db.collection("notifications").where("schoolId", "==", f.school).get()).docs.map((item) => item.data());
    expect(notices.map((item) => [item.type, item.recipientUserId, item.visitId])).toEqual([["class_visit", f.accounts.concerne.uid, visitId]]);

    const handlers = { "/api/manage-teacher-grading": manageTeacherGrading } as never;
    const bell = (page: Page) => page.getByRole("button", { name: "Messagerie", exact: true });

    // Un collègue et un enseignant d'une autre école : aucun message, aucun nombre rouge.
    for (const key of ["collegue", "ailleurs"]) {
      const { page, context } = await f.session(browser, key, handlers);
      await expect(bell(page)).toBeVisible({ timeout: 60_000 });
      await bell(page).click();
      await expect(page.getByText("Aucun message ou notification à afficher.")).toBeVisible({ timeout: 60_000 });
      await expect(page.getByText("Nouvelle fiche de visite")).toHaveCount(0);
      await expect(bell(page)).toHaveText("");
      if (key === "collegue") await shoot(page, "autre-enseignant");
      await context.close();
    }

    // L'enseignant concerné.
    const { page, context } = await f.session(browser, "concerne", handlers);
    await expect(bell(page)).toHaveText("1", { timeout: 60_000 });
    await shoot(page, "accueil-nombre-rouge");
    await bell(page).click();
    await expect(page.getByText("Nouvelle fiche de visite")).toHaveCount(1, { timeout: 60_000 });
    await shoot(page, "message");
    // Toucher le message lui-même (pas le bouton) ouvre la fiche.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByText("Une fiche de visite vous a été envoyée.").click();
    const detail = page.locator("[data-teacher-visit]");
    await expect(detail).toContainText("puis les corriger ensemble", { timeout: 60_000 });
    await expect(page.getByText("Messages et notifications")).toHaveCount(0);
    await shoot(page, "fiche-ouverte");
    await expect.poll(async () => Boolean((await f.db.doc(`classVisits/${visitId}`).get()).data()?.teacherReadAt), { timeout: 30_000 }).toBe(true);
    await expect.poll(async () => (await f.db.doc(`notifications/class_visit_sent_${visitId}`).get()).data()?.read, { timeout: 30_000 }).toBe(true);

    // Retour à la liste, fermeture, puis une deuxième ouverture par le bouton du message.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Retour à mes fiches de visite" }).first().click();
    await expect(page.locator("[data-teacher-visit-card]")).toHaveCount(1);
    await expect(detail).toHaveCount(0);
    await page.getByRole("button", { name: "Fermer mes fiches de visite" }).first().click();
    await expect(bell(page)).toHaveText("");
    await bell(page).click();
    await page.getByRole("button", { name: "Ouvrir la fiche de visite" }).click();
    await expect(detail).toBeVisible({ timeout: 60_000 });
    await context.close();
  } finally {
    await f.cleanup();
  }
});
