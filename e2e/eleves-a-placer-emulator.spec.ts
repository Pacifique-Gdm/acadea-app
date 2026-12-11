// Option et sous-classe obligatoires (1.72.0) : arbre à 2 étages (7ème CTEB → A, B) et à 3 étages
// (4ème Humanité → Sciences → A, B) ; refus sans sous-classe (écran + serveur) ; placement par la liste
// « Élèves à placer » ; le dû de chaque élève reste identique au centime ; captures 1440 et 320.
import { randomUUID } from "node:crypto";
import { expect, test, type BrowserContext } from "@playwright/test";
import provision from "../api/provision-school-account.js";
import manageSchool from "../api/manage-school.js";
import { feeAppliesToHistoricalStudent } from "../api/_lib/financialTransactions.js";
import { toMoneyMinor } from "../api/_lib/money.js";
import { studentForPersistence } from "../src/utils/studentYearTransition.js";
import { fixture, invoke, students } from "./support/emulatorRecipe";

test("élèves à placer : refus sans sous-classe, placement par la liste, dû inchangé au centime", async ({ browser }) => {
  test.setTimeout(240_000);
  const f = fixture(), sessions: BrowserContext[] = [];
  try {
    await f.seed(["school_admin", "secretary"]);
    const scope = { schoolId: f.school, schoolYearId: f.year, active: true };
    const cteb = f.tag + "-cteb7", level = f.tag + "-h4", sciences = `${level}::sciences`;
    await f.put("classes/" + cteb, { ...scope, id: cteb, name: "7ème CTEB", section: "CTEB" });
    for (const letter of ["A", "B"]) {
      await f.put(`classes/${cteb}-${letter}`, { ...scope, id: `${cteb}-${letter}`, name: `7ème CTEB - ${letter}`, parentClassId: cteb, subClassLabel: letter, section: "CTEB" });
      await f.put(`classes/${level}-sc-${letter}`, { ...scope, id: `${level}-sc-${letter}`, name: `4ème Humanité - Sciences - ${letter}`, parentClassId: level, classOptionKey: sciences, subClassLabel: letter, section: "Secondaire" });
    }
    await f.put("classes/" + level, { ...scope, id: level, name: "4ème Humanité", section: "Secondaire" });
    await f.put(`feeTypes/${f.tag}-fee-cteb`, { id: `${f.tag}-fee-cteb`, schoolId: f.school, schoolYearId: f.year, name: "Minerval CTEB", className: "7ème CTEB", amount: 125.35, currency: "CDF" });
    await f.put(`feeTypes/${f.tag}-fee-sc`, { id: `${f.tag}-fee-sc`, schoolId: f.school, schoolYearId: f.year, name: "Minerval Sciences", className: "4ème Humanité", classOptionKey: "4ème Humanité::option::Sciences", amount: 210.4, currency: "CDF" });
    await f.put(`feeTypes/${f.tag}-fee-all`, { id: `${f.tag}-fee-all`, schoolId: f.school, schoolYearId: f.year, name: "Assurance", amount: 15.05, currency: "CDF" });
    const pupils = [
      { key: "c1", nom: "PLACEA", classId: cteb, className: "7ème CTEB", section: "CTEB" },
      { key: "c2", nom: "PLACEB", classId: cteb, className: "7ème CTEB", section: "CTEB" },
      { key: "c3", nom: "PLACEC", classId: cteb, className: "7ème CTEB", section: "CTEB" },
      { key: "s1", nom: "PLACED", classId: level, className: "4ème Humanité", option: "Sciences", classOptionKey: sciences, section: "Secondaire" },
      { key: "o1", nom: "PLACEE", classId: level, className: "4ème Humanité", section: "Secondaire" },
    ];
    const ids: Record<string, string> = {};
    for (const [index, { key, ...pupil }] of pupils.entries()) {
      ids[key] = `${f.tag}-${key}`;
      await f.put("students/" + ids[key], studentForPersistence({ id: ids[key], schoolId: f.school, schoolYearId: f.year, matricule: `E2E-${index + 1}`,
        postnom: "Fictif", prenom: "Un", sexe: "F", status: "ACTIVE", ...pupil }));
    }
    const fees = (await f.db.collection("feeTypes").where("schoolId", "==", f.school).get()).docs.map((doc) => doc.data());
    const dueMinor = (student: Record<string, unknown>) => fees.filter((fee) => feeAppliesToHistoricalStudent(fee, student)).reduce((sum, fee) => sum + toMoneyMinor(Number(fee.amount)), 0);
    const before = Object.fromEntries(await Promise.all(Object.entries(ids).map(async ([key, id]) => [key, (await f.db.doc("students/" + id).get()).data()!])));

    // Serveur : inscription refusée sans sous-classe (arbre à 2 étages) et sans option (3 étages).
    const secretaryToken = await f.token("secretary");
    const refused = await invoke(provision, secretaryToken, { action: "save-manual-student", intent: "create", clientRequestId: randomUUID().replace(/-/g, ""),
      student: { id: `student-${randomUUID().replace(/-/g, "")}`, schoolId: f.school, schoolYearId: f.year, nom: "REFUSE", postnom: "Fictif", prenom: "Un", sexe: "M", status: "ACTIVE", classId: cteb, className: "7ème CTEB" } });
    expect(refused.status).toBe(400);
    expect(refused.payload).toMatchObject({ error: "Choisissez la sous-classe (A ou B) de la 7ème CTEB.", code: "placement-required" });
    const refusedOption = await invoke(provision, secretaryToken, { action: "save-manual-student", intent: "create", clientRequestId: randomUUID().replace(/-/g, ""),
      student: { id: `student-${randomUUID().replace(/-/g, "")}`, schoolId: f.school, schoolYearId: f.year, nom: "REFUSE", postnom: "Fictif", prenom: "Deux", sexe: "M", status: "ACTIVE", classId: level, className: "4ème Humanité", option: "Sciences", classOptionKey: sciences } });
    expect(refusedOption.payload).toMatchObject({ error: "Choisissez la sous-classe (A ou B) de la 4ème Humanité Sciences.", code: "placement-required" });
    expect((await f.db.collection("students").where("schoolId", "==", f.school).where("nom", "==", "REFUSE").get()).empty).toBe(true);

    const handlers = { "/api/provision-school-account": provision, "/api/manage-school": manageSchool };
    const admin = await f.session(browser, "school_admin", handlers); sessions.push(admin.context);
    const page = admin.page;
    await students(page);

    // Écran : la sous-classe est obligatoire dans le formulaire (3 étages : 4ème Humanité → Sciences → A, B).
    await page.getByRole("button", { name: "Ajouter un élève" }).click();
    await page.getByLabel("Nom", { exact: true }).fill("ECRAN");
    await page.getByLabel("Classe", { exact: true }).selectOption("4ème Humanité");
    await page.getByLabel("Option", { exact: true }).selectOption("Sciences");
    const subclassSelect = page.getByLabel("Sous-classe", { exact: true });
    await expect(subclassSelect).toBeVisible();
    expect(await subclassSelect.evaluate((element: HTMLSelectElement) => element.required && element.validity.valueMissing)).toBe(true);
    await page.getByRole("button", { name: "Sauver" }).click();
    await expect(subclassSelect).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("formulaire-sous-classe-obligatoire-1440.png") });
    expect((await f.db.collection("students").where("schoolId", "==", f.school).where("nom", "==", "ECRAN").get()).empty).toBe(true);
    await page.getByRole("button", { name: "Fermer le formulaire élève" }).click();

    // Liste « Élèves à placer ».
    await page.getByRole("button", { name: "Élèves à placer" }).click();
    const cteGroup = page.getByRole("region", { name: "À placer : 7ème CTEB", exact: true });
    const scGroup = page.getByRole("region", { name: "À placer : 4ème Humanité Sciences", exact: true });
    const optionGroup = page.getByRole("region", { name: "À placer : 4ème Humanité", exact: true });
    await expect(cteGroup).toContainText("7ème CTEB — 3 élèves sans sous-classe");
    await expect(scGroup).toContainText("4ème Humanité Sciences — 1 élève sans sous-classe");
    await expect(optionGroup).toContainText("4ème Humanité — 1 élève sans option");
    await expect(page.getByText("5 élèves à placer")).toBeVisible();
    await expect(page.getByText(/\d+[,.]\d{2}\s*(FC|\$)/)).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("eleves-a-placer-1440.png") });
    await page.setViewportSize({ width: 320, height: 900 });
    await page.screenshot({ path: test.info().outputPath("eleves-a-placer-320.png") });
    await page.setViewportSize({ width: 1440, height: 1000 });

    // Un élève (2 étages), par sa ligne.
    await cteGroup.getByLabel("Sous-classe de PLACEA Fictif Un").selectOption({ label: "A" });
    await cteGroup.getByRole("listitem").filter({ hasText: "PLACEA" }).getByRole("button", { name: "Placer", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("1 élève placé en 7ème CTEB A.");
    // Un groupe coché (2 étages).
    await cteGroup.getByLabel("Tout cocher").check();
    await cteGroup.getByLabel("Sous-classe pour la sélection de 7ème CTEB").selectOption({ label: "7ème CTEB B" });
    await cteGroup.getByRole("button", { name: "Placer la sélection (2)" }).click();
    await expect(page.getByRole("status")).toContainText("2 élèves placés en 7ème CTEB B.");
    await expect(cteGroup).toHaveCount(0);
    // Un élève (3 étages) dans la sous-classe de son option.
    await scGroup.getByLabel("Sous-classe de PLACED Fictif Un").selectOption({ label: "B" });
    await scGroup.getByRole("button", { name: "Placer", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("1 élève placé en 4ème Humanité Sciences B.");
    await expect(page.getByText("1 élève à placer")).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("eleves-a-placer-apres-1440.png") });

    const expected: Record<string, string | undefined> = { c1: `${cteb}-A`, c2: `${cteb}-B`, c3: `${cteb}-B`, s1: `${level}-sc-B`, o1: undefined };
    const dues: Record<string, [number, number]> = {};
    for (const [key, id] of Object.entries(ids)) {
      const after = (await f.db.doc("students/" + id).get()).data()!;
      expect(after.subClassId).toBe(expected[key]);
      expect(after.className).toBe(before[key].className);
      expect(after.option).toBe(before[key].option);
      expect(after.classId).toBe(before[key].classId);
      dues[key] = [dueMinor(before[key]), dueMinor(after)];
      expect(dues[key][1]).toBe(dues[key][0]);
    }
    expect(dues.c1).toEqual([14040, 14040]);
    expect(dues.s1).toEqual([22545, 22545]);
    await test.info().attach("dus-au-centime.json", { body: JSON.stringify(dues), contentType: "application/json" });
  } finally {
    for (const session of sessions) await session.close();
    await f.cleanup();
  }
});
