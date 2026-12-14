// Option et sous-classe obligatoires (1.72.0), maquette validée le 12/12/2026.
// Arbre à 2 étages (7ème CTEB → A, B) et à 3 étages (4ème Humanité → Sciences → A, B).
// Parcours réel : rappel de l'Accueil → Menu, famille « Personnes » → « Élèves à placer » → tiroir
// (« Voir les N autres » fermé puis déplié) → confirmation sous-classe → confirmation option → Historique.
// Argent au centime :
//  (a) élève placé en sous-classe, avec un paiement cette année et un arriéré d'une année archivée :
//      frais, payé, dû et arriérés IDENTIQUES avant et après ;
//  (b) élève sans option placé dans une option : le dû augmente exactement des frais de l'option ;
//      paiements et arriérés des années passées inchangés ; un élève qui a déjà payé cette année est refusé.
// Captures 1366 et 320, toujours après la fin des chargements ; montants joints en JSON.
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import provision from "../api/provision-school-account.js";
import manageSchool from "../api/manage-school.js";
import manageFinancial from "../api/manage-financial-transaction.js";
import manageTeacherGrading from "../api/manage-teacher-grading.js";
import { feeAppliesToHistoricalStudent } from "../api/_lib/financialTransactions.js";
import { toMoneyMinor } from "../api/_lib/money.js";
import { studentForPersistence } from "../src/utils/studentYearTransition.js";
import { fixture, invoke } from "./support/emulatorRecipe";

const WIDE = { width: 1366, height: 900 };
const NARROW = { width: 320, height: 800 };

async function settled(page: Page) {
  await expect(page.getByTestId("loading-skeleton")).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator("[data-students-to-place-loading]")).toHaveCount(0);
  // Fondus et transitions finis (jamais de capture au milieu d'un fondu) ; les animations sans fin sont ignorées.
  await page.evaluate(() => Promise.race([
    Promise.all(document.getAnimations().filter((animation) => animation.effect?.getTiming().iterations !== Infinity).map((animation) => animation.finished.catch(() => undefined))),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]));
}

test("élèves à placer : rappel, Menu, tiroir, sous-classe et option, argent au centime", async ({ browser }) => {
  test.setTimeout(300_000);
  const f = fixture(), sessions: BrowserContext[] = [];
  const shot = async (page: Page, name: string) => {
    await settled(page);
    await page.setViewportSize(WIDE);
    await settled(page);
    await page.screenshot({ path: test.info().outputPath(`${name}-1366.png`) });
    await page.setViewportSize(NARROW);
    await settled(page);
    await page.screenshot({ path: test.info().outputPath(`${name}-320.png`) });
    await page.setViewportSize(WIDE);
  };
  try {
    await f.seed(["school_admin", "secretary"]);
    await f.db.doc(`schoolYears/${f.year}`).update({ startsAt: "2026-09-01" });
    const scope = { schoolId: f.school, schoolYearId: f.year, active: true };
    const cteb = f.tag + "-cteb7", level = f.tag + "-h4", sciences = `${level}::sciences`;
    await f.put("classes/" + cteb, { ...scope, id: cteb, name: "7ème CTEB", section: "CTEB" });
    await f.put("classes/" + level, { ...scope, id: level, name: "4ème Humanité", section: "Secondaire" });
    for (const letter of ["A", "B"]) {
      await f.put(`classes/${cteb}-${letter}`, { ...scope, id: `${cteb}-${letter}`, name: `7ème CTEB - ${letter}`, parentClassId: cteb, subClassLabel: letter, section: "CTEB" });
      await f.put(`classes/${level}-sc-${letter}`, { ...scope, id: `${level}-sc-${letter}`, name: `4ème Humanité - Sciences - ${letter}`, parentClassId: level, classOptionKey: sciences, subClassLabel: letter, section: "Secondaire" });
    }
    // Frais de l'année active (CDF).
    const fee = (id: string, value: Record<string, unknown>) => f.put(`feeTypes/${f.tag}-${id}`, { id: `${f.tag}-${id}`, schoolId: f.school, schoolYearId: f.year, currency: "CDF", ...value });
    await fee("fee-cteb", { name: "Minerval CTEB", className: "7ème CTEB", amount: 125.35 });
    await fee("fee-sc", { name: "Minerval Sciences", className: "4ème Humanité", classOptionKey: "4ème Humanité::option::Sciences", amount: 210.4 });
    await fee("fee-all", { name: "Assurance", amount: 15.05 });
    // Année archivée avec un arriéré : frais 80,25, payé 30,10 → reste 50,15.
    const oldYear = f.tag + "-old-year";
    await f.put("schoolYears/" + oldYear, { id: oldYear, schoolId: f.school, name: "2025-2026", status: "archived", currency: "CDF", startsAt: "2025-09-01", endsAt: "2026-07-31" });
    await fee("fee-old", { schoolYearId: oldYear, name: "Minerval 2025-2026", className: "6ème Primaire", amount: 80.25 });

    const identity = (nom: string, matricule: string) => ({ schoolId: f.school, nom, postnom: "Fictif", prenom: "Un", sexe: "F", birthDate: "2013-03-01", status: "ACTIVE", matricule });
    const ids: Record<string, string> = {};
    const pupils: Array<[string, string, Record<string, unknown>]> = [
      ["c1", "PLACEA", { classId: cteb, className: "7ème CTEB", section: "CTEB" }],
      ["c2", "PLACEB", { classId: cteb, className: "7ème CTEB", section: "CTEB" }],
      ["c3", "PLACEC", { classId: cteb, className: "7ème CTEB", section: "CTEB" }],
      ["c4", "PLACED", { classId: cteb, className: "7ème CTEB", section: "CTEB" }],
      ["c5", "PLACEE", { classId: cteb, className: "7ème CTEB", section: "CTEB" }],
      ["s1", "PLACEF", { classId: level, className: "4ème Humanité", option: "Sciences", classOptionKey: sciences, section: "Secondaire" }],
      ["o1", "PLACEG", { classId: level, className: "4ème Humanité", section: "Secondaire" }],
      ["o2", "PLACEH", { classId: level, className: "4ème Humanité", section: "Secondaire" }],
    ];
    for (const [index, [key, nom, place]] of pupils.entries()) {
      ids[key] = `${f.tag}-${key}`;
      const matricule = `E2E-${index + 1}`;
      // c1 et o1 ont une fiche dans l'année archivée (même matricule, lien annuel) et un arriéré.
      if (key === "c1" || key === "o1") {
        const oldId = `${ids[key]}-old`;
        await f.put("students/" + oldId, studentForPersistence({ id: oldId, schoolYearId: oldYear, className: "6ème Primaire", ...identity(nom, matricule) }));
        await f.put(`payments/${oldId}-pay`, { id: `${oldId}-pay`, schoolId: f.school, schoolYearId: oldYear, studentId: oldId, feeTypeId: `${f.tag}-fee-old`, amount: 30.1, currency: "CDF",
          paidAt: "2026-05-02", createdAt: "2026-05-02T09:00:00.000Z", cashierId: f.tag + "-cashier", receiptNumber: `E2E-OLD-${index}` });
      }
      await f.put("students/" + ids[key], studentForPersistence({ id: ids[key], schoolYearId: f.year, ...identity(nom, matricule), ...place,
        ...(key === "c1" || key === "o1" ? { importedFromStudentId: `${ids[key]}-old` } : {}) }));
    }
    // Paiements de cette année : c1 a payé 50,00 sur le minerval CTEB ; o2 a payé 5,00 sur l'assurance.
    await f.put(`payments/${f.tag}-pay-c1`, { id: `${f.tag}-pay-c1`, schoolId: f.school, schoolYearId: f.year, studentId: ids.c1, feeTypeId: `${f.tag}-fee-cteb`, amount: 50, currency: "CDF",
      paidAt: "2026-10-01", createdAt: "2026-10-01T09:00:00.000Z", cashierId: f.tag + "-cashier", receiptNumber: "E2E-C1" });
    await f.put(`payments/${f.tag}-pay-o2`, { id: `${f.tag}-pay-o2`, schoolId: f.school, schoolYearId: f.year, studentId: ids.o2, feeTypeId: `${f.tag}-fee-all`, amount: 5, currency: "CDF",
      paidAt: "2026-10-01", createdAt: "2026-10-01T09:00:00.000Z", cashierId: f.tag + "-cashier", receiptNumber: "E2E-O2" });

    // Argent d'un élève : frais de l'année, payé cette année, dû, et arriérés lus par le serveur (« list-arrears »).
    const adminToken = await f.token("school_admin");
    const fees = (await f.db.collection("feeTypes").where("schoolId", "==", f.school).where("schoolYearId", "==", f.year).get()).docs.map((doc) => doc.data());
    async function money(key: string) {
      const student = (await f.db.doc("students/" + ids[key]).get()).data()!;
      const feesMinor = fees.filter((item) => Number(item.amount) > 0 && feeAppliesToHistoricalStudent(item, student)).reduce((sum, item) => sum + toMoneyMinor(Number(item.amount)), 0);
      const paidMinor = (await f.db.collection("payments").where("studentId", "==", ids[key]).get()).docs.map((doc) => doc.data())
        .filter((payment) => payment.schoolYearId === f.year).reduce((sum, payment) => sum + toMoneyMinor(Number(payment.amount)), 0);
      const arrears = await invoke(manageFinancial, adminToken, { action: "list-arrears", schoolYearId: f.year, studentId: ids[key] });
      expect(arrears.status).toBe(200);
      const debts = (arrears.payload as { debts: Array<{ remaining: number }> }).debts;
      const arrearsMinor = debts.reduce((sum, debt) => sum + toMoneyMinor(Number(debt.remaining)), 0);
      return { option: student.option ?? null, subClassId: student.subClassId ?? null, className: student.className, feesMinor, paidMinor, dueMinor: feesMinor - paidMinor, arrearsMinor };
    }
    const before = { c1: await money("c1"), o1: await money("o1"), o2: await money("o2") };
    expect(before.c1).toMatchObject({ feesMinor: 14040, paidMinor: 5000, dueMinor: 9040, arrearsMinor: 5015 });
    expect(before.o1).toMatchObject({ feesMinor: 1505, paidMinor: 0, dueMinor: 1505, arrearsMinor: 5015 });

    // Serveur : inscription refusée sans sous-classe (2 étages) et sans sous-classe de l'option (3 étages).
    const secretaryToken = await f.token("secretary");
    const refused = await invoke(provision, secretaryToken, { action: "save-manual-student", intent: "create", clientRequestId: randomUUID().replace(/-/g, ""),
      student: { id: `student-${randomUUID().replace(/-/g, "")}`, schoolId: f.school, schoolYearId: f.year, nom: "REFUSE", postnom: "Fictif", prenom: "Un", sexe: "M", status: "ACTIVE", classId: cteb, className: "7ème CTEB" } });
    expect(refused.status).toBe(400);
    expect(refused.payload).toMatchObject({ error: "Choisissez la sous-classe (A ou B) de la 7ème CTEB.", code: "placement-required" });
    const refusedOption = await invoke(provision, secretaryToken, { action: "save-manual-student", intent: "create", clientRequestId: randomUUID().replace(/-/g, ""),
      student: { id: `student-${randomUUID().replace(/-/g, "")}`, schoolId: f.school, schoolYearId: f.year, nom: "REFUSE", postnom: "Fictif", prenom: "Deux", sexe: "M", status: "ACTIVE", classId: level, className: "4ème Humanité" } });
    expect(refusedOption.payload).toMatchObject({ error: "Choisissez l'option de la 4ème Humanité.", code: "placement-required" });
    expect((await f.db.collection("students").where("schoolId", "==", f.school).where("nom", "==", "REFUSE").get()).empty).toBe(true);

    const handlers = { "/api/provision-school-account": provision, "/api/manage-school": manageSchool, "/api/manage-financial-transaction": manageFinancial, "/api/manage-teacher-grading": manageTeacherGrading };
    const admin = await f.session(browser, "school_admin", handlers); sessions.push(admin.context);
    const page = admin.page;
    await page.setViewportSize(WIDE);

    // 1. Rappel de l'Accueil.
    const reminder = page.locator("[data-students-to-place-reminder]");
    await expect(reminder).toContainText("8 élèves à placer dans une sous-classe ou une option", { timeout: 40_000 });
    await shot(page, "1-accueil-rappel");

    // 2. Le rappel ouvre le Menu, famille « Personnes » dépliée, outil visible avec son nombre.
    await reminder.click();
    const tool = page.locator('[data-menu-tool="studentsToPlace"]');
    await expect(tool).toBeVisible();
    await expect(page.locator('[data-menu-family="personnes"] > button')).toHaveAttribute("aria-expanded", "true");
    await expect(tool.locator("[data-menu-tool-badge]")).toHaveText("8");
    await shot(page, "2-menu-personnes");

    // 3. Tiroir : règle en haut, 3 premiers élèves puis « Voir les 2 autres » ; déplié ensuite.
    await tool.click();
    const drawer = page.locator("[data-students-to-place]");
    await expect(drawer).toContainText("Placez vos élèves AVANT de créer les frais : les frais suivent l'option de chaque élève.");
    await expect(drawer.getByText("8 élèves à placer", { exact: true })).toBeVisible();
    const cteGroup = page.getByRole("region", { name: "À placer : 7ème CTEB", exact: true });
    const optionGroup = page.getByRole("region", { name: "À placer : 4ème Humanité", exact: true });
    await expect(cteGroup).toContainText("7ème CTEB — 5 élèves sans sous-classe");
    await expect(page.getByRole("region", { name: "À placer : 4ème Humanité Sciences", exact: true })).toContainText("1 élève sans sous-classe");
    await expect(optionGroup).toContainText("4ème Humanité — 2 élèves sans option");
    await expect(cteGroup.getByRole("listitem")).toHaveCount(3);
    await expect(cteGroup.getByRole("button", { name: "Voir les 2 autres" })).toBeVisible();
    await shot(page, "3-tiroir-ferme");
    await cteGroup.getByRole("button", { name: "Voir les 2 autres" }).click();
    await expect(cteGroup.getByRole("listitem")).toHaveCount(5);
    await shot(page, "3-tiroir-deplie");

    // 4. Sous-classe : Tout cocher (5) → 7ème CTEB - A → confirmation verte « inchangés ».
    await cteGroup.getByLabel("Tout cocher (5)").check();
    await cteGroup.getByLabel("Placer les cochés de 7ème CTEB dans").selectOption({ label: "7ème CTEB - A" });
    await cteGroup.getByRole("button", { name: "Placer (5)" }).click();
    const dialog = page.getByRole("alertdialog", { name: "Confirmer le placement" });
    await expect(dialog).toContainText("Placer 5 élèves dans 7ème CTEB - A ?");
    await expect(dialog).toContainText("Seule la sous-classe change. Frais, montant dû et arriérés : inchangés.");
    await shot(page, "4-confirmation-sous-classe");
    await dialog.getByRole("button", { name: "Confirmer" }).click();
    await expect(drawer.getByRole("status")).toContainText("5 élèves placés dans 7ème CTEB - A.");
    await expect(cteGroup).toHaveCount(0);

    // 5. Option : PLACEG (sans paiement) et PLACEH (a payé) → Sciences ; effet avant → après ; PLACEH refusé.
    await optionGroup.getByLabel("Tout cocher (2)").check();
    await optionGroup.getByLabel("Placer les cochés de 4ème Humanité dans").selectOption({ label: "Sciences" });
    await optionGroup.getByRole("button", { name: "Placer (2)" }).click();
    await expect(dialog).toContainText("Placer 1 élève dans l'option Sciences (4ème Humanité) ?");
    const effect = dialog.locator("[data-placement-fee-effects] li").filter({ hasText: "PLACEG" });
    await expect(effect).toContainText(/15,05\s*FC\s*→\s*225,45\s*FC/);
    // Rien n'est coupé : chaque ligne tient dans la fenêtre de confirmation, à 1366 comme à 320.
    for (const size of [WIDE, NARROW]) {
      await page.setViewportSize(size);
      expect(await dialog.evaluate((element) => [...element.querySelectorAll("*")].every((child) => child.scrollWidth <= child.clientWidth + 1 || getComputedStyle(child).overflowX !== "visible" || child.getBoundingClientRect().right <= element.getBoundingClientRect().right + 1))).toBe(true);
    }
    await page.setViewportSize(WIDE);
    await expect(dialog).toContainText("Paiements déjà faits et arriérés des années passées : inchangés.");
    await expect(dialog).toContainText("PLACEH Fictif Un n'est pas placé : il a déjà payé cette année, seul le caissier peut changer son option.");
    await shot(page, "5-confirmation-option");
    await dialog.getByRole("button", { name: "Confirmer" }).click();
    await expect(drawer.getByRole("status")).toContainText("1 élève placé dans l'option Sciences (4ème Humanité).");

    // Argent après, au centime.
    const after = { c1: await money("c1"), o1: await money("o1"), o2: await money("o2") };
    expect(after.c1).toMatchObject({ subClassId: `${cteb}-A`, className: "7ème CTEB", option: null });
    for (const field of ["feesMinor", "paidMinor", "dueMinor", "arrearsMinor"] as const) expect(after.c1[field]).toBe(before.c1[field]);
    expect(after.o1).toMatchObject({ option: "Sciences", className: "4ème Humanité", feesMinor: 22545, paidMinor: 0, dueMinor: 22545, arrearsMinor: 5015 });
    expect(after.o1.dueMinor - before.o1.dueMinor).toBe(21040);
    expect(after.o2).toEqual(before.o2);
    const amounts = { unite: "centimes (CDF)", sousClasse_PLACEA: { avant: before.c1, apres: after.c1 }, option_PLACEG: { avant: before.o1, apres: after.o1, fraisOption: 21040 }, refuse_PLACEH: { avant: before.o2, apres: after.o2 } };
    await writeFile(test.info().outputPath("montants-avant-apres.json"), JSON.stringify(amounts, null, 2));

    // 6. Historique : chaque placement est tracé (« Élève placé »), avec l'effet sur les frais pour l'option.
    await page.reload();
    await page.getByRole("button", { name: "Menu", exact: true }).last().click();
    await page.locator('[data-menu-family="communication"] > button').click();
    await page.locator('[data-menu-tool="history"]').click();
    await expect(page.getByText(/Élève placé/).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/Frais de l'année\s*: 15,05\s*FC → 225,45\s*FC/).first()).toBeVisible();
    await expect(page.getByText(`Élève placé — 7ème CTEB → 7ème CTEB - A`, { exact: false }).first()).toBeVisible();
    await expect(page.getByText("Références internes mises à jour")).toHaveCount(0);
    await shot(page, "6-historique");
  } finally {
    for (const session of sessions) await session.close();
    await f.cleanup();
  }
});
