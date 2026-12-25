// Passage d'année 1.74.0 : essai complet au centime sur émulateurs (données fictives seulement).
// Année 2026-2027 (qui se termine) → 2027-2028 (active).
//  - REDOUB (3ème Humanité Sciences - A) redouble : frais de SA classe (150,20), jamais ceux de la 4ème Humanité.
//  - PASSE (3ème Humanité Sciences - A) passe en 4ème Humanité Sciences (80,25), classe parent sans sous-classe.
//  - CTEB8 (8ème CTEB) passe en 1ère Humanité sans option : « Élèves à placer ».
//  - FINALA et FINALB (4ème Humanité Sciences) : « En attente de l'Examen d'État » ; aucune fiche ni aucun frais en 2027-2028.
//    FINALA : arriéré 50,15 (80,25 − 30,10) ; 20,00 payés pendant l'attente par « Paiement anciens élèves » ;
//    « Reprend l'année » → arriéré 30,15 (jamais 50,15 ni 10,15) et frais 2027-2028 dès l'activation.
//    FINALB : « Réussi : fin de scolarité ».
// L'ancienne année reste intacte. Captures 1366 et 320 après la fin des chargements ; montants joints en JSON.
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import provision from "../api/provision-school-account.js";
import manageSchool from "../api/manage-school.js";
import manageFinancial from "../api/manage-financial-transaction.js";
import manageTeacherGrading from "../api/manage-teacher-grading.js";
import { feeAppliesToHistoricalStudent } from "../api/_lib/financialTransactions.js";
import { examPendingId } from "../api/_lib/archivedStudentsImport.js";
import { toMoneyMinor } from "../api/_lib/money.js";
import { readCashBalance } from "../api/_lib/cashBalance.js";
import { calculateArrearsForecast, linkHistoricalRecords } from "../api/_lib/feeAllocationArrearsForecast.js";
import { operationLine, studentLine, summaryView, type Counters } from "../functions/src/summaries/summaryMath";
import type { School, Student } from "../src/types";
import { buildCoordinationDashboardStats } from "../src/utils/coordinationDashboardStats";
import { getClassSection } from "../src/utils/studentClasses";
import { studentForPersistence } from "../src/utils/studentYearTransition.js";
import { renderPdfPages } from "../scripts/pdfPagesToPng.mjs";
import { fixture, invoke, students as openStudents } from "./support/emulatorRecipe";

const WIDE = { width: 1366, height: 900 };
const NARROW = { width: 320, height: 800 };

async function settled(page: Page) {
  await expect(page.getByTestId("loading-skeleton")).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator("[data-students-to-place-loading]")).toHaveCount(0);
  await page.evaluate(() => Promise.race([
    Promise.all(document.getAnimations().filter((animation) => animation.effect?.getTiming().iterations !== Infinity).map((animation) => animation.finished.catch(() => undefined))),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]));
}

async function openMenuTool(page: Page, search: string, key: string) {
  await page.getByRole("button", { name: "Menu", exact: true }).last().click();
  await page.getByLabel("Rechercher un outil").fill(search);
  await page.locator(`[data-menu-tool="${key}"]`).click();
}

test("passage d'année : redoublant, attente de l'Examen d'État, arriéré compté une fois, au centime", async ({ browser }) => {
  test.setTimeout(480_000);
  const f = fixture(), sessions: BrowserContext[] = [];
  const shot = async (page: Page, name: string, focus?: Locator) => {
    await settled(page);
    await page.setViewportSize(WIDE);
    await settled(page);
    if (focus) await focus.scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath(`${name}-1366.png`) });
    await page.setViewportSize(NARROW);
    await settled(page);
    if (focus) await focus.scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath(`${name}-320.png`) });
    // 1.75.0 : rien ne déborde à 320 (ni la page, ni le tiroir).
    expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll("[data-drawer-panel], [role=dialog]")]
      .every((element) => element.scrollWidth <= element.clientWidth + 1)), `${name} : débordement à 320`).toBe(true);
    await page.setViewportSize(WIDE);
  };
  try {
    await f.seed(["school_admin", "secretary", "cashier"]);
    const oldYear = f.year, newYear = f.tag + "-new";
    await f.db.doc(`schoolYears/${oldYear}`).update({ startsAt: "2026-09-01", endsAt: "2027-07-31" });
    const scope = { schoolId: f.school, schoolYearId: oldYear, active: true };
    const h3 = f.tag + "-h3", h4 = f.tag + "-h4", c8 = f.tag + "-c8", h1 = f.tag + "-h1";
    await f.put("classes/" + h3, { ...scope, id: h3, name: "3ème Humanité", section: "Secondaire" });
    await f.put(`classes/${h3}-sc-A`, { ...scope, id: `${h3}-sc-A`, name: "3ème Humanité - Sciences - A", parentClassId: h3, classOptionKey: `${h3}::sciences`, option: "Sciences", subClassLabel: "A", section: "Secondaire" });
    await f.put("classes/" + h4, { ...scope, id: h4, name: "4ème Humanité", section: "Secondaire" });
    await f.put(`classes/${h4}-sc-A`, { ...scope, id: `${h4}-sc-A`, name: "4ème Humanité - Sciences - A", parentClassId: h4, classOptionKey: `${h4}::sciences`, option: "Sciences", subClassLabel: "A", section: "Secondaire" });
    await f.put("classes/" + c8, { ...scope, id: c8, name: "8ème CTEB", section: "CTEB" });
    await f.put("classes/" + h1, { ...scope, id: h1, name: "1ère Humanité", section: "Secondaire" });
    // Frais 2026-2027 (CDF) ; le passage les reconduit en 2027-2028.
    const fee = (id: string, value: Record<string, unknown>) => f.put(`feeTypes/${f.tag}-${id}`, { id: `${f.tag}-${id}`, schoolId: f.school, schoolYearId: oldYear, currency: "CDF", ...value });
    await fee("h3", { name: "Minerval 3ème Sciences", className: "3ème Humanité", classOptionKey: "3ème Humanité::option::Sciences", amount: 150.2 });
    await fee("h4", { name: "Minerval 4ème Sciences", className: "4ème Humanité", classOptionKey: "4ème Humanité::option::Sciences", amount: 80.25 });
    await fee("c8", { name: "Minerval 8ème CTEB", className: "8ème CTEB", amount: 60.1 });

    const identity = (nom: string, matricule: string) => ({ schoolId: f.school, schoolYearId: oldYear, nom, postnom: "Fictif", prenom: "Un", sexe: "F", birthDate: "2008-03-01", status: "ACTIVE", matricule });
    const sciences = (classId: string, className: string) => ({ classId, className, option: "Sciences", classOptionKey: `${classId}::sciences`, subClassId: `${classId}-sc-A`, subClassLabel: "A", section: "Secondaire" });
    const ids: Record<string, string> = {};
    const pupils: Array<[string, Record<string, unknown>]> = [
      ["FINALA", sciences(h4, "4ème Humanité")], ["FINALB", sciences(h4, "4ème Humanité")],
      ["REDOUB", sciences(h3, "3ème Humanité")], ["PASSE", sciences(h3, "3ème Humanité")],
      ["CTEB8", { classId: c8, className: "8ème CTEB", section: "CTEB" }],
    ];
    for (const [index, [nom, place]] of pupils.entries()) {
      ids[nom] = `${f.tag}-${nom.toLowerCase()}`;
      await f.put("students/" + ids[nom], studentForPersistence({ id: ids[nom], ...identity(nom, `E2E-PA-${index + 1}`), ...place }));
    }
    // FINALA a payé 30,10 sur 80,25 en 2026-2027 : il reste 50,15.
    await f.put(`payments/${f.tag}-pay-finala`, { id: `${f.tag}-pay-finala`, schoolId: f.school, schoolYearId: oldYear, studentId: ids.FINALA, feeTypeId: `${f.tag}-h4`, amount: 30.1, currency: "CDF",
      paidAt: "2027-05-02", createdAt: "2027-05-02T09:00:00.000Z", cashierId: f.tag + "-cashier", receiptNumber: "E2E-PA-OLD" });

    // 2026-2027 se termine (archivée) ; 2027-2028 devient l'année active.
    await f.put("schoolYears/" + newYear, { id: newYear, schoolId: f.school, name: "2027-2028", status: "active", currency: "CDF", startsAt: "2027-09-01", endsAt: "2028-07-31" });
    await f.db.doc(`schoolYears/${oldYear}`).update({ status: "archived" });
    await f.db.doc(`schools/${f.school}`).update({ activeSchoolYearId: newYear });
    for (const role of ["school_admin", "secretary", "cashier"]) await f.db.doc(`users/${f.tag}-${role}`).update({ activeSchoolYearId: newYear });

    // Photo de l'ancienne année AVANT le passage (frais, classes, paiements, fiches).
    const oldYearRows = async () => {
      const rows: Record<string, unknown> = {};
      for (const collection of ["feeTypes", "classes", "payments", "students"]) {
        for (const document of (await f.db.collection(collection).where("schoolId", "==", f.school).where("schoolYearId", "==", oldYear).get()).docs) rows[`${collection}/${document.id}`] = document.data();
      }
      return rows;
    };
    const oldBefore = await oldYearRows();

    const adminToken = await f.token("school_admin"), cashierToken = await f.token("cashier");
    const newYearStudents = async () => (await f.db.collection("students").where("schoolId", "==", f.school).where("schoolYearId", "==", newYear).get()).docs.map((document) => ({ ...document.data(), id: document.id }) as Record<string, unknown> & { id: string });
    /** Frais 2027-2028 d'une fiche, payé cette année, et arriérés lus par le serveur (« list-arrears »). */
    async function money(studentId: string) {
      const student = (await f.db.doc("students/" + studentId).get()).data()!;
      const fees = (await f.db.collection("feeTypes").where("schoolId", "==", f.school).where("schoolYearId", "==", newYear).get()).docs.map((document) => document.data());
      const feesMinor = fees.filter((item) => Number(item.amount) > 0 && feeAppliesToHistoricalStudent(item, student)).reduce((sum, item) => sum + toMoneyMinor(Number(item.amount)), 0);
      const paidMinor = (await f.db.collection("payments").where("studentId", "==", studentId).get()).docs.map((document) => document.data())
        .filter((payment) => payment.schoolYearId === newYear).reduce((sum, payment) => sum + toMoneyMinor(Number(payment.amount)), 0);
      const arrears = await invoke(manageFinancial, adminToken, { action: "list-arrears", schoolYearId: newYear, studentId });
      expect(arrears.status).toBe(200);
      const arrearsMinor = (arrears.payload as { debts: Array<{ remaining: number }> }).debts.reduce((sum, debt) => sum + toMoneyMinor(Number(debt.remaining)), 0);
      return { className: student.className, option: student.option ?? null, subClassId: student.subClassId ?? null, feesMinor, paidMinor, arrearsMinor };
    }
    /** Dettes d'un ancien élève (« Paiement anciens élèves ») : status HTTP et total restant. */
    async function formerDebts(studentId: string) {
      const result = await invoke(manageFinancial, cashierToken, { action: "list-former-debts", schoolYearId: newYear, formerStudentId: studentId });
      const debts = result.status === 200 ? (result.payload as { debts: Array<{ remaining: number; schoolYearId: string }> }).debts : [];
      return { status: result.status, remainingMinor: debts.reduce((sum, debt) => sum + toMoneyMinor(Number(debt.remaining)), 0), years: [...new Set(debts.map((debt) => debt.schoolYearId))] };
    }

    /** Caisse, rapport et Accueil, résumés du lot A et Répartition : mêmes calculs que les écrans, en centimes. */
    async function schoolMoney() {
      type Row = Record<string, unknown> & { id: string };
      const rows = async (collection: string) => (await f.db.collection(collection).where("schoolId", "==", f.school).get()).docs.map((document) => ({ ...document.data(), id: document.id }) as Row);
      const [students, feeTypes, payments, expenses, cashInflows, schoolYears] = await Promise.all(["students", "feeTypes", "payments", "expenses", "cashInflows", "schoolYears"].map(rows));
      const cash = async (schoolYearId: string) => (await readCashBalance({ db: f.db, schoolId: f.school, schoolYearId, currency: "CDF", yearCurrency: "CDF" })).availableCents as number;
      const school = { ...(await f.db.doc(`schools/${f.school}`).get()).data(), id: f.school } as unknown as School;
      const model = { students, feeTypes, payments, expenses, cashInflows, personnel: [], schoolYears } as unknown as Parameters<typeof buildCoordinationDashboardStats>[1];
      const stats = buildCoordinationDashboardStats([school], model, {});
      const report = stats.financialGroups.find((group) => group.currency === "CDF")!;
      // Résumés du lot A : une ligne par élève (et par élève qui a un paiement), puis la somme de l'école.
      const year: Counters = {}, names: Record<string, string> = {}, days: Counters[] = [];
      const studentIds = new Set([...students.map((item) => item.id), ...payments.map((item) => String(item.studentId))]);
      const lines = [...studentIds].map((studentId) => studentLine({ schoolId: f.school, schoolYearId: newYear, studentId, student: students.find((item) => item.id === studentId), feeTypes, payments }));
      lines.push(...expenses.map((item) => operationLine("expense", item, f.school, newYear)), ...cashInflows.map((item) => operationLine("cashInflow", item, f.school, newYear)));
      for (const line of lines) {
        for (const [name, value] of Object.entries(line.c)) year[name] = (year[name] ?? 0) + value;
        days.push(...Object.values(line.d));
        Object.assign(names, line.names);
      }
      const summary = summaryView([{ schoolId: f.school, currency: "CDF", year, days, names }], { sectionOf: (className) => getClassSection(className as Student["className"]), section: undefined, dateFilterActive: false });
      const summaryGroup = summary.financialGroups.find((group) => group.currency === "CDF")!;
      // Répartition : arriérés prévus au début de l'année, pour les élèves ACTIFS de la nouvelle année seulement.
      const past = (items: Row[]) => items.filter((item) => item.schoolYearId === oldYear);
      const active = students.filter((item) => item.schoolYearId === newYear && item.status === "ACTIVE");
      const forecast = calculateArrearsForecast({ activeYearId: newYear, linkedRecords: linkHistoricalRecords(active, past(students)),
        years: [{ year: { id: oldYear, name: "2026-2027" }, fees: past(feeTypes), payments: past(payments), configs: [], versions: [] }] }) as Array<{ amountMinor: number }>;
      return {
        caisse2027: await cash(newYear), caisse2026: await cash(oldYear),
        effectif: stats.totalStudents, effectifResume: summary.totalStudents,
        rapport: { prevu: toMoneyMinor(report.expected), encaisse: toMoneyMinor(report.paid), anciensEleves: toMoneyMinor(report.formerPaid), reste: toMoneyMinor(report.remaining) },
        resumeLotA: { prevu: toMoneyMinor(summaryGroup.expected), encaisse: toMoneyMinor(summaryGroup.paid), anciensEleves: toMoneyMinor(summaryGroup.formerPaid), reste: toMoneyMinor(summaryGroup.remaining) },
        repartitionArrieresPrevus: forecast.reduce((sum, row) => sum + row.amountMinor, 0),
      };
    }

    const handlers = { "/api/provision-school-account": provision, "/api/manage-school": manageSchool, "/api/manage-financial-transaction": manageFinancial, "/api/manage-teacher-grading": manageTeacherGrading };
    const admin = await f.session(browser, "school_admin", handlers); sessions.push(admin.context);
    const page = admin.page;
    page.setDefaultTimeout(40_000);
    await page.setViewportSize(WIDE);

    // 1. Passage d'année par l'écran de l'Administrateur : redoublant coché, attente, résumé par classe, confirmation.
    await openMenuTool(page, "Passage", "yearPassage");
    const drawer = page.getByRole("dialog").filter({ hasText: "Faire le passage" });
    await drawer.getByLabel("Année qui se termine").selectOption({ label: "2026-2027" });
    await expect(drawer.getByRole("checkbox", { name: /REDOUB/ })).toBeVisible({ timeout: 60_000 });
    await drawer.getByRole("checkbox", { name: /REDOUB/ }).check();
    await expect(drawer.getByRole("checkbox", { name: /FINALA/ })).toBeVisible();
    await expect(drawer).toContainText("En attente de l'Examen d'État");
    // 1.75.0 : carte « Redoublants » ; somme des cartes = élèves disponibles.
    const cards = drawer.getByLabel("Répartition des élèves disponibles");
    await expect(cards).toContainText("1redoublant");
    const cardSum = async () => (await cards.locator("strong").allInnerTexts()).reduce((total, value) => total + Number(value), 0);
    const available = Number((await drawer.locator("[data-available-count]").innerText()).trim());
    expect(await cardSum()).toBe(available);
    await expect(drawer.getByLabel("Données annuelles reconduites")).toContainText("types de frais à reprendre");
    await drawer.locator(":scope > div.overflow-y-auto").evaluate((element) => { element.scrollTop = 0; });
    await shot(page, "0-passage-haut-du-tiroir");
    await shot(page, "1-passage-redoublants", drawer.getByRole("checkbox", { name: /REDOUB/ }));
    await drawer.getByRole("button", { name: "Continuer" }).click();
    await expect(drawer).toContainText("4ème Humanité : en attente des résultats de l'Examen d'État (2)");
    await shot(page, "2-passage-classes-suivantes", drawer.getByRole("button", { name: "Continuer" }));
    await drawer.getByRole("button", { name: "Continuer" }).click();
    const summary = drawer.getByLabel("Résumé par classe", { exact: true });
    await expect(summary).toContainText("3ème Humanité Sciences - A : 1 passe → 4ème Humanité Sciences");
    await expect(summary).toContainText("1 redouble");
    await expect(summary).toContainText("4ème Humanité Sciences - A : 2 en attente de l'Examen d'État");
    await expect(summary).toContainText("8ème CTEB : 1 passe en 1ère Humanité, à placer dans une option");
    await expect(drawer.getByLabel("Résumé avant confirmation")).toContainText("0 élève archivé (quitte l'école)");
    await expect(drawer.getByLabel("Résumé avant confirmation")).toContainText("1 redoublant reste dans sa classe, son option et sa sous-classe");
    expect(await cardSum()).toBe(available);
    await shot(page, "3-passage-resume-par-classe", summary);
    await drawer.getByRole("button", { name: "Continuer" }).click();
    await drawer.getByPlaceholder("CONFIRMER LE PASSAGE D'ANNÉE").fill("CONFIRMER LE PASSAGE D'ANNÉE");
    await shot(page, "3b-passage-confirmation", drawer.getByRole("button", { name: "Confirmer le passage d'année" }));
    // 1.75.0 : pendant que l'Administrateur est sur la confirmation, le Secrétaire coche aussi PASSE comme redoublant.
    // L'écran en retard est refusé et RIEN n'est écrit ; le Secrétaire remet ses choix, l'Administrateur rouvre et confirme.
    const secretaryToken = await f.token("secretary");
    const passageRequest = { action: "import-archived-students", schoolId: f.school, schoolYearId: newYear, sourceYearId: oldYear };
    const secretarySaves = async (repeaterStudentIds: string[]) => {
      const read = await invoke(provision, secretaryToken, { ...passageRequest, mode: "inspect" });
      expect(read.status).toBe(200);
      const saved = await invoke(provision, secretaryToken, { ...passageRequest, mode: "save", step: 3, decisions: {}, repeaterStudentIds, retainedStudentIds: [ids.FINALA, ids.FINALB], revision: (read.payload as { revision: string }).revision });
      expect(saved.status).toBe(200);
    };
    await secretarySaves([ids.REDOUB, ids.PASSE]);
    await drawer.getByRole("button", { name: "Confirmer le passage d'année" }).click();
    await expect(drawer).toContainText("a modifié les choix. Fermez et rouvrez pour voir la dernière version.", { timeout: 60_000 });
    await shot(page, "3c-passage-refuse-choix-modifies", drawer.getByText("a modifié les choix", { exact: false }).first());
    expect(await newYearStudents()).toEqual([]);
    expect(await oldYearRows()).toEqual(oldBefore);
    const passageJobs = (await f.db.collection("archivedStudentImports").where("schoolId", "==", f.school).get()).docs.map((document) => document.data());
    expect(passageJobs.map((job) => [job.status, [...job.repeaterStudentIds].sort()])).toEqual([["draft", [ids.REDOUB, ids.PASSE].sort()]]);
    await secretarySaves([ids.REDOUB]);
    // La phrase tapée est encore là : la croix demande d'abord « Abandonner la saisie ? ».
    await page.getByRole("button", { name: "Fermer le passage d'année" }).click();
    await page.getByRole("alertdialog", { name: "Abandonner la saisie ?" }).getByRole("button", { name: "Abandonner" }).click();
    await expect(drawer).toHaveCount(0);
    await openMenuTool(page, "Passage", "yearPassage");
    await drawer.getByLabel("Année qui se termine").selectOption({ label: "2026-2027" });
    await drawer.getByRole("button", { name: "Reprendre ce passage" }).click({ timeout: 60_000 });
    await expect(cards).toContainText("1redoublant");
    await drawer.getByPlaceholder("CONFIRMER LE PASSAGE D'ANNÉE").fill("CONFIRMER LE PASSAGE D'ANNÉE");
    await drawer.getByRole("button", { name: "Confirmer le passage d'année" }).click();
    await expect(drawer).toContainText("Passage d'année terminé : 2 élèves promus, 1 redoublant, 2 élèves en attente de l'Examen d'État", { timeout: 90_000 });
    await expect(drawer).toContainText("2 élèves en attente de l'Examen d'État");
    expect(await cardSum()).toBe(available);
    await expect(drawer).toContainText("0 fin de cycle dans l'école");
    await shot(page, "4-passage-termine", drawer.getByText("Passage d'année terminé").first());
    // Ajout : jamais le mot « parti » à l'écran (« Répartition » n'est pas visé).
    await expect(drawer).not.toContainText(/\bpartis?\b/i);

    // 2. Consultation en lecture seule (Administrateur) : résumé, filtre « En attente », recherche, PDF.
    await drawer.getByRole("tab", { name: "Consulter" }).click();
    await expect(drawer.getByLabel("Qui et quand")).toContainText("Confirmé par");
    const consultTable = drawer.getByLabel("Résumé par classe de la consultation");
    await expect(consultTable.getByRole("row").filter({ hasText: "4ème Humanité Sciences - A" })).toContainText("2");
    await shot(page, "5-consultation-admin");
    // À 320, la barre de défilement du tableau reste visible et mène à la colonne « En attente ».
    await page.setViewportSize(NARROW);
    await settled(page);
    await expect(drawer.locator("[data-year-passage-table]").getByRole("scrollbar")).toBeVisible();
    await page.setViewportSize(WIDE);
    await drawer.getByLabel("Filtrer par sort").selectOption({ label: "En attente" });
    await expect(drawer.getByLabel("Élèves du passage")).toContainText("Élèves (2)");
    await expect(drawer.getByLabel("Élèves du passage")).toContainText("En attente de l'Examen d'État");
    await drawer.getByLabel("Filtrer par sort").selectOption({ label: "Quittent" });
    await expect(drawer.getByLabel("Élèves du passage")).toContainText("Élèves (0)");
    await drawer.getByLabel("Filtrer par sort").selectOption({ label: "Tous" });
    await drawer.getByLabel("Rechercher un élève du passage").fill("redoub");
    await expect(drawer.getByLabel("Élèves du passage")).toContainText("Élèves (1)");
    await expect(drawer.getByLabel("Élèves du passage")).toContainText("Redouble");
    await expect(drawer.getByLabel("Élèves du passage")).toContainText("3ème Humanité Sciences");
    await shot(page, "6-consultation-recherche", drawer.getByLabel("Élèves du passage"));
    await drawer.getByLabel("Rechercher un élève du passage").fill("");
    // Ajout : dans la consultation, les 2 élèves en attente ne sont jamais « partis » ni « quittent l'école ».
    await expect(drawer).not.toContainText(/\bpartis?\b/i);
    for (const nom of ["FINALA", "FINALB"]) {
      const row = drawer.getByLabel("Élèves du passage").getByRole("listitem").filter({ hasText: nom });
      await expect(row).toContainText("En attente de l'Examen d'État");
      await expect(row).not.toContainText(/quitt/i);
    }
    await page.evaluate(() => {
      const original = URL.createObjectURL;
      URL.createObjectURL = function (blob) {
        if (blob instanceof Blob && blob.type === "application/pdf") void blob.arrayBuffer().then((buffer) => {
          let binary = "";
          for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
          (window as unknown as { __pdfBytes: string }).__pdfBytes = btoa(binary);
        });
        return original(blob);
      };
    });
    await drawer.getByRole("button", { name: "PDF", exact: true }).click();
    await expect(page.locator("iframe[data-pdf-frame]")).toBeVisible({ timeout: 30_000 });
    await page.waitForFunction(() => !!(window as unknown as { __pdfBytes?: string }).__pdfBytes, null, { timeout: 60_000 });
    const pdfBytes = Buffer.from(await page.evaluate(() => (window as unknown as { __pdfBytes: string }).__pdfBytes), "base64");
    expect(pdfBytes.subarray(0, 5).toString()).toBe("%PDF-");
    expect(await renderPdfPages(browser, pdfBytes, test.info().outputPath("7-consultation-pdf-pages.png"))).toBeGreaterThan(0);
    await shot(page, "7-consultation-pdf");
    await page.locator("button[data-pdf-close]").click();
    await page.getByRole("button", { name: "Fermer le passage d'année" }).click();

    // 3. Pendant l'attente : aucune fiche 2027-2028 pour FINALA et FINALB, donc aucun frais ni effectif.
    const during = await newYearStudents();
    expect(during.map((item) => String(item.nom)).sort()).toEqual(["CTEB8", "PASSE", "REDOUB"]);
    const pendingA = examPendingId(f.school, newYear, ids.FINALA), pendingB = examPendingId(f.school, newYear, ids.FINALB);
    expect((await f.db.doc(`examPendingStudents/${pendingA}`).get()).data()).toMatchObject({ status: "pending", sourceStudentId: ids.FINALA, className: "4ème Humanité", option: "Sciences" });
    expect((await f.db.doc(`students/${ids.FINALA}`).get()).data()).toMatchObject({ status: "TRANSFERRED", exitReasonDetails: "En attente des résultats de l'Examen d'État" });
    const byName = Object.fromEntries(during.map((item) => [String(item.nom), item.id]));
    const redoub = await money(byName.REDOUB), passe = await money(byName.PASSE), cteb8 = await money(byName.CTEB8);
    // Redoublant : frais de SA classe (3ème Humanité Sciences, 150,20) ; arriéré 2026-2027 de la même classe : 150,20.
    expect(redoub).toMatchObject({ className: "3ème Humanité", option: "Sciences", feesMinor: 15020, paidMinor: 0, arrearsMinor: 15020 });
    expect(redoub.subClassId).not.toBeNull();
    expect(passe).toMatchObject({ className: "4ème Humanité", option: "Sciences", subClassId: null, feesMinor: 8025, arrearsMinor: 15020 });
    expect(cteb8).toMatchObject({ className: "1ère Humanité", option: null, feesMinor: 0, arrearsMinor: 6010 });
    const pendingDebtsBefore = await formerDebts(ids.FINALA);
    expect(pendingDebtsBefore).toMatchObject({ status: 200, remainingMinor: 5015, years: [oldYear] });
    // 20,00 payés pendant l'attente par « Paiement anciens élèves » (caisse 2027-2028, dette 2026-2027).
    const paid = await invoke(manageFinancial, cashierToken, { action: "create-payment", schoolYearId: newYear, formerStudentId: ids.FINALA, feeTypeId: `${f.tag}-h4`, debtSchoolYearId: oldYear, amount: 20, clientRequestId: `pa${randomUUID().replace(/-/g, "")}` });
    expect(paid.status).toBe(200);
    const pendingDebtsAfter = await formerDebts(ids.FINALA);
    expect(pendingDebtsAfter).toMatchObject({ status: 200, remainingMinor: 3015 });

    // Pendant l'attente : caisse 20,00 (une fois), frais 2027-2028 = REDOUB 150,20 + PASSE 80,25, effectif 3 (ni FINALA ni FINALB).
    const moneyDuring = await schoolMoney();
    const duringTotals = { prevu: 15020 + 8025 + 2000, encaisse: 2000, anciensEleves: 2000, reste: 15020 + 8025 };
    expect(moneyDuring).toEqual({ caisse2027: 2000, caisse2026: 3010, effectif: 3, effectifResume: 3,
      rapport: duringTotals, resumeLotA: duringTotals, repartitionArrieresPrevus: 15020 + 15020 + 6010 });

    // Élève en attente absent des listes de classe de 2027-2028.
    await openStudents(page);
    await expect(page.getByRole("row").filter({ hasText: "PASSE" })).toHaveCount(1, { timeout: 30_000 });
    await expect(page.getByRole("row").filter({ hasText: "FINALA" })).toHaveCount(0);
    await expect(page.getByRole("row").filter({ hasText: "FINALB" })).toHaveCount(0);
    await shot(page, "8-liste-eleves-sans-attente");

    // 4. « Élèves à placer » : groupe « En attente de l'Examen d'État » compté dans le badge.
    await page.getByRole("button", { name: "Menu", exact: true }).last().click();
    await page.getByLabel("Rechercher un outil").fill("placer");
    const tool = page.locator('[data-menu-tool="studentsToPlace"]');
    await tool.click();
    const toPlace = page.locator("[data-students-to-place]");
    const examGroup = page.locator("[data-exam-pending]");
    // Lecture des élèves en attente : jamais de message d'erreur (règle examPendingStudents).
    await expect(toPlace.getByText("Lecture des élèves en attente de l'Examen d'État impossible", { exact: false })).toHaveCount(0);
    await expect(examGroup).toBeVisible({ timeout: 30_000 });
    // PASSE (sans sous-classe), CTEB8 (sans option), FINALA et FINALB (en attente) : 4.
    await expect(toPlace.getByText("4 élèves à placer", { exact: true })).toBeVisible();
    await expect(examGroup).toContainText("En attente de l'Examen d'État — 2 élèves");
    await expect(page.getByRole("region", { name: "À placer : 1ère Humanité", exact: true })).toContainText("1 élève sans option");
    await shot(page, "9-eleves-a-placer-attente");
    // Ajout : groupe en attente jamais « parti » ni « quitte l'école ».
    await expect(examGroup).not.toContainText(/\bpartis?\b|quitt/i);
    await examGroup.getByRole("listitem").filter({ hasText: "FINALA" }).getByRole("button", { name: "Reprend l'année" }).click();
    const decision = page.getByRole("alertdialog", { name: "Confirmer la décision de l'Examen d'État" });
    await expect(decision).toContainText("FINALA Fictif Un reprend l'année en 4ème Humanité Sciences ?");
    await expect(decision).toContainText("Les frais de cette année s'appliquent dès maintenant.");
    await shot(page, "10-confirmation-reprend");
    await decision.getByRole("button", { name: "Confirmer" }).click();
    await expect(toPlace.getByRole("status")).toContainText("FINALA Fictif Un reprend l'année en 4ème Humanité Sciences.");
    await examGroup.getByRole("listitem").filter({ hasText: "FINALB" }).getByRole("button", { name: "Réussi : fin de scolarité" }).click();
    await expect(decision).toContainText("FINALB Fictif Un : réussi, fin de scolarité ?");
    await shot(page, "11-confirmation-reussi");
    await decision.getByRole("button", { name: "Confirmer" }).click();
    await expect(toPlace.getByRole("status")).toContainText("FINALB Fictif Un : réussi, fin de scolarité.");
    await expect(examGroup).toHaveCount(0);
    await shot(page, "12-eleves-a-placer-apres");

    // 5. Après « Reprend l'année » : fiche ACTIVE 2027-2028, frais dès l'activation, arriéré 30,15 compté une seule fois.
    const after = await newYearStudents();
    const finalA = after.find((item) => item.nom === "FINALA")!;
    expect(finalA).toMatchObject({ status: "ACTIVE", importedFromStudentId: ids.FINALA, className: "4ème Humanité", option: "Sciences" });
    expect(after.some((item) => item.nom === "FINALB")).toBe(false);
    const finalAMoney = await money(finalA.id);
    expect(finalAMoney).toMatchObject({ feesMinor: 8025, paidMinor: 0, arrearsMinor: 3015, subClassId: null });
    // Plus payable comme ancien élève (sinon l'arriéré serait compté deux fois).
    expect((await formerDebts(ids.FINALA)).status).toBe(409);
    // Ajout : « Reprend l'année » une 2e fois (Administrateur puis Secrétaire) = refus 409 ; aucune 2e fiche, aucun frais ni arriéré en plus.
    for (const token of [adminToken, secretaryToken]) {
      const again = await invoke(provision, token, { action: "resolve-exam-pending", schoolId: f.school, pendingId: pendingA, decision: "resume" });
      expect(again.status).toBe(409);
    }
    const afterDouble = await newYearStudents();
    expect(afterDouble).toHaveLength(after.length);
    expect(afterDouble.filter((item) => item.nom === "FINALA")).toHaveLength(1);
    expect(await money(finalA.id)).toEqual(finalAMoney);
    // Total des arriérés de l'école (lot) : FINALA une seule fois, 30,15.
    const batch = await invoke(manageFinancial, adminToken, { action: "list-arrears-batch", schoolYearId: newYear, studentIds: after.map((item) => item.id) });
    expect(batch.status).toBe(200);
    const totals = (batch.payload as { totals: Record<string, { CDF: number }> }).totals;
    expect(toMoneyMinor(totals[finalA.id].CDF)).toBe(3015);
    expect(Object.values(totals).reduce((sum, total) => sum + toMoneyMinor(total.CDF), 0)).toBe(3015 + 15020 + 15020 + 6010);
    // Caisse, rapport, résumés du lot A : les 20,00 payés pendant l'attente restent comptés UNE fois ; seuls les frais de FINALA (80,25) s'ajoutent.
    // Répartition : la dette de FINALA au début de l'année (50,15) apparaît une seule fois ; moins les 20,00 encaissés, il reste 30,15.
    const moneyAfter = await schoolMoney();
    const afterTotals = { prevu: 15020 + 8025 + 8025 + 2000, encaisse: 2000, anciensEleves: 2000, reste: 15020 + 8025 + 8025 };
    expect(moneyAfter).toEqual({ caisse2027: 2000, caisse2026: 3010, effectif: 4, effectifResume: 4,
      rapport: afterTotals, resumeLotA: afterTotals, repartitionArrieresPrevus: 15020 + 15020 + 6010 + 5015 });
    // FINALB : fin de scolarité, arriéré 80,25 toujours payable par « Paiement anciens élèves ».
    expect((await f.db.doc(`students/${ids.FINALB}`).get()).data()).toMatchObject({ status: "TRANSFERRED", exitReason: "Fin de scolarité" });
    expect(await formerDebts(ids.FINALB)).toMatchObject({ status: 200, remainingMinor: 8025 });
    expect((await f.db.doc(`examPendingStudents/${pendingB}`).get()).data()).toMatchObject({ status: "passed" });

    // 6. Ancienne année intacte : seules différences permises, le paiement de 20,00 et la décision posée sur les fiches.
    const oldAfter = await oldYearRows();
    const newPayments = Object.keys(oldAfter).filter((path) => !(path in oldBefore));
    expect(newPayments).toHaveLength(1);
    expect(oldAfter[newPayments[0]]).toMatchObject({ studentId: ids.FINALA, schoolYearId: oldYear, collectionSchoolYearId: newYear, amount: 20, formerStudent: true });
    for (const [path, before] of Object.entries(oldBefore)) {
      const current = { ...(oldAfter[path] as Record<string, unknown>) };
      if (path === `students/${ids.FINALA}`) delete current.terminalDecision;
      if (path === `students/${ids.FINALB}`) {
        expect(current).toMatchObject({ status: "TRANSFERRED", exitReason: "Fin de scolarité", terminalDecision: { type: "completed" } });
        continue;
      }
      expect(current, path).toEqual(before);
    }

    // 7. Consultation par le Secrétaire (lecture seule).
    const secretary = await f.session(browser, "secretary", handlers); sessions.push(secretary.context);
    secretary.page.setDefaultTimeout(40_000);
    await secretary.page.setViewportSize(WIDE);
    await openMenuTool(secretary.page, "Passage", "archivedImport");
    const secretaryDrawer = secretary.page.getByRole("dialog").filter({ hasText: "Faire le passage" });
    await secretaryDrawer.getByRole("tab", { name: "Consulter" }).click();
    await expect(secretaryDrawer.getByLabel("Qui et quand")).toContainText("Confirmé par");
    await expect(secretaryDrawer.getByLabel("Élèves du passage")).toContainText("Élèves (5)");
    await shot(secretary.page, "13-consultation-secretaire");

    const amounts = {
      unite: "centimes (CDF)",
      redoublant_REDOUB: redoub, passe_PASSE: passe, ctebVersHumanite_CTEB8: cteb8,
      attente_FINALA: { arriereAvantPaiement: pendingDebtsBefore.remainingMinor, payePendantAttente: 2000, arriereApresPaiement: pendingDebtsAfter.remainingMinor, apresReprendLAnnee: finalAMoney },
      reussi_FINALB: { arrierePayableAncienEleve: 8025 },
      ecole_pendantAttente: moneyDuring, ecole_apresDecisions: moneyAfter,
    };
    await writeFile(test.info().outputPath("montants-passage-annee.json"), JSON.stringify(amounts, null, 2));
  } finally {
    for (const session of sessions) await session.close();
    await f.cleanup();
  }
});

// Ajout (1.75.0) : captures et vérifications des corrections B, C et E de la relecture.
//  - B : FINALC, fin de scolarité DÉJÀ confirmée dans l'année archivée → « fin de cycle », case « redoublant » bloquée, jamais en attente.
//  - C : 1ère Humanité sans 2ème Humanité, choix « Ouvrir la classe suivante » → le résumé par classe dit « 2 passent », jamais « quittent ».
//  - E : FINALD en attente depuis 2027-2028 ; en 2028-2029, le Secrétaire le voit encore et « Reprend l'année » crée sa fiche dans 2028-2029.
test("passage d'année : finaliste déjà sorti, classe suivante ouverte, attente d'une année passée", async ({ browser }) => {
  test.setTimeout(360_000);
  const f = fixture(), sessions: BrowserContext[] = [];
  const shot = async (page: Page, name: string, focus?: Locator) => {
    for (const dark of [false, true]) {
      await page.evaluate((on) => document.documentElement.classList.toggle("dark", on), dark);
      for (const size of [WIDE, NARROW]) {
        await page.setViewportSize(size);
        await settled(page);
        if (focus) await focus.scrollIntoViewIfNeeded();
        await page.screenshot({ path: test.info().outputPath(`${name}${dark ? "-sombre" : ""}-${size.width}.png`) });
        expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll("[data-drawer-panel], [role=dialog]")]
          .every((element) => element.scrollWidth <= element.clientWidth + 1)), `${name} : débordement à ${size.width}`).toBe(true);
        expect(await equalRows(page), `${name} : rangée avec un trou ou des parts inégales à ${size.width}`).toEqual([]);
      }
    }
    await page.evaluate(() => document.documentElement.classList.remove("dark"));
    await page.setViewportSize(WIDE);
  };
  /** 1.75.0 : chaque rangée de cartes ou de boutons occupe toute la largeur, parts égales, aucun texte coupé. */
  const equalRows = (page: Page) => page.evaluate(() => {
    const faults: string[] = [];
    /** Largeur qu'il faut à un bouton pour montrer son texte entier. */
    const needed = (node: Element) => {
      const range = document.createRange(); range.selectNodeContents(node);
      const style = getComputedStyle(node);
      return range.getBoundingClientRect().width + [style.paddingLeft, style.paddingRight, style.borderLeftWidth, style.borderRightWidth].reduce((sum, value) => sum + parseFloat(value), 0);
    };
    const rows = [...document.querySelectorAll<HTMLElement>(":is([data-drawer-panel], [role=dialog]) :is(.equal-row, [data-exam-pending-actions], [role=tablist])")].filter((row) => row.offsetParent !== null);
    for (const row of rows) {
      const box = row.getBoundingClientRect(), label = row.getAttribute("aria-label") ?? row.className;
      const lines = new Map<number, DOMRect[]>();
      for (const child of [...row.children] as HTMLElement[]) {
        const rect = child.getBoundingClientRect();
        lines.set(Math.round(rect.top), [...(lines.get(Math.round(rect.top)) ?? []), rect]);
        if (child.scrollWidth > child.clientWidth + 1) faults.push(`${label} : texte coupé`);
      }
      for (const line of lines.values()) {
        const left = Math.min(...line.map((rect) => rect.left)), right = Math.max(...line.map((rect) => rect.right));
        if (left - box.left > 6 || box.right - right > 6) faults.push(`${label} : trou (${Math.round(left - box.left)} / ${Math.round(box.right - right)} px)`);
        // Barre de boutons au téléphone (décision de Pacifique, 24/12/2026) : parts égales dès que le texte le plus long tient
        // dans sa part ; sinon chaque bouton garde son texte entier. Toutes les autres rangées : parts égales, sans exception.
        const share = line.reduce((sum, rect) => sum + rect.width, 0) / line.length;
        const tooLong = window.innerWidth < 640 && row.matches("[data-button-bar]") && Math.max(...[...row.children].map(needed)) > share + 1;
        if (!tooLong && Math.max(...line.map((rect) => rect.width)) - Math.min(...line.map((rect) => rect.width)) > 2) faults.push(`${label} : parts inégales`);
      }
      if (row.matches("[data-button-bar]") && window.innerWidth < 640) {
        if (lines.size > 1) faults.push(`${label} : plusieurs lignes`);
        for (const child of [...row.children]) {
          const range = document.createRange(); range.selectNodeContents(child);
          if (range.getBoundingClientRect().height > 1.6 * parseFloat(getComputedStyle(child).lineHeight)) faults.push(`${label} : texte sur deux lignes`);
        }
      }
    }
    return faults;
  });
  try {
    await f.seed(["school_admin", "secretary"]);
    const oldYear = f.year, newYear = f.tag + "-new", thirdYear = f.tag + "-third";
    await f.db.doc(`schoolYears/${oldYear}`).update({ startsAt: "2026-09-01", endsAt: "2027-07-31" });
    const scope = { schoolId: f.school, schoolYearId: oldYear, active: true };
    const h1 = f.tag + "-h1", h4 = f.tag + "-h4";
    for (const [id, name] of [[h1, "1ère Humanité"], [h4, "4ème Humanité"]]) {
      await f.put("classes/" + id, { ...scope, id, name, section: "Secondaire" });
      await f.put(`classes/${id}-sc-A`, { ...scope, id: `${id}-sc-A`, name: `${name} - Sciences - A`, parentClassId: id, classOptionKey: `${id}::sciences`, option: "Sciences", subClassLabel: "A", section: "Secondaire" });
    }
    const sciences = (classId: string, className: string) => ({ classId, className, option: "Sciences", classOptionKey: `${classId}::sciences`, subClassId: `${classId}-sc-A`, subClassLabel: "A", section: "Secondaire" });
    const ids: Record<string, string> = {};
    const pupils: Array<[string, Record<string, unknown>]> = [
      ["FINALC", { ...sciences(h4, "4ème Humanité"), terminalDecision: { type: "completed", decidedBy: f.tag + "-school_admin", decidedAt: "2027-07-01T09:00:00.000Z", sourceSchoolYearId: oldYear } }],
      ["FINALD", sciences(h4, "4ème Humanité")],
      ["HUMA1", sciences(h1, "1ère Humanité")], ["HUMA2", sciences(h1, "1ère Humanité")],
    ];
    for (const [index, [nom, place]] of pupils.entries()) {
      ids[nom] = `${f.tag}-${nom.toLowerCase()}`;
      await f.put("students/" + ids[nom], studentForPersistence({ id: ids[nom], schoolId: f.school, schoolYearId: oldYear, nom, postnom: "Fictif", prenom: "Deux", sexe: "M", birthDate: "2008-03-01", status: "ACTIVE", matricule: `E2E-PB-${index + 1}`, ...place }));
    }
    const activate = async (yearId: string, name: string, startsAt: string, endsAt: string, previous: string) => {
      await f.put("schoolYears/" + yearId, { id: yearId, schoolId: f.school, name, status: "active", currency: "CDF", startsAt, endsAt });
      await f.db.doc(`schoolYears/${previous}`).update({ status: "archived" });
      await f.db.doc(`schools/${f.school}`).update({ activeSchoolYearId: yearId });
      for (const role of ["school_admin", "secretary"]) await f.db.doc(`users/${f.tag}-${role}`).update({ activeSchoolYearId: yearId });
    };
    await activate(newYear, "2027-2028", "2027-09-01", "2028-07-31", oldYear);

    const handlers = { "/api/provision-school-account": provision, "/api/manage-school": manageSchool, "/api/manage-financial-transaction": manageFinancial, "/api/manage-teacher-grading": manageTeacherGrading };
    const admin = await f.session(browser, "school_admin", handlers); sessions.push(admin.context);
    const page = admin.page;
    page.setDefaultTimeout(40_000);
    await page.setViewportSize(WIDE);
    await openMenuTool(page, "Passage", "yearPassage");
    const drawer = page.getByRole("dialog").filter({ hasText: "Faire le passage" });
    await drawer.getByLabel("Année qui se termine").selectOption({ label: "2026-2027" });

    // B : case bloquée, « Fin de scolarité déjà confirmée », compté en fin de cycle, jamais en attente.
    const finalC = drawer.getByRole("checkbox", { name: /FINALC/ });
    await expect(finalC).toBeVisible({ timeout: 60_000 });
    await expect(finalC).toBeDisabled();
    await expect(finalC).not.toBeChecked();
    await expect(drawer.locator("label").filter({ hasText: "FINALC" })).toContainText("Fin de scolarité déjà confirmée");
    const cards = drawer.getByLabel("Répartition des élèves disponibles");
    await expect(cards).toContainText("1fin de cycle dans l'école");
    await expect(cards).toContainText("1en attente de l'Examen d'État");
    // Ajout : sans choix pour la 1ère Humanité, la carte ET la liste disent « à confirmer », jamais « Passe en ».
    await expect(cards.locator("[data-card-undecided]")).toContainText("2à confirmer : choisir la suite de la classe");
    await expect(cards).toContainText("0promu");
    for (const nom of ["HUMA1", "HUMA2"]) {
      const line = drawer.locator("label").filter({ hasText: nom });
      await expect(line).toContainText("À confirmer : 2ème Humanité n'est pas organisée, choisir la suite de la classe à l'étape 2");
      await expect(line).not.toContainText("Passe en");
    }
    await drawer.locator(":scope > div.overflow-y-auto").evaluate((element) => { element.scrollTop = 0; });
    await shot(page, "F-haut-du-tiroir-cartes-etapes");
    await shot(page, "B-finaliste-deja-sorti", finalC);

    // C : classe suivante absente → « Ouvrir la classe suivante » ; le résumé par classe le compte comme passant.
    await drawer.getByRole("button", { name: "Continuer" }).click();
    const group = drawer.getByRole("group").filter({ hasText: "1ère Humanité" });
    await expect(group).toContainText("classe suivante non organisée");
    await group.getByRole("radio", { name: /Ouvrir la classe suivante/ }).check();
    // Ajout : après « Ouvrir », les cartes comptent les 2 élèves en promus, plus rien « à confirmer ».
    await expect(cards).toContainText("2promus");
    await expect(cards.locator("[data-card-undecided]")).toHaveCount(0);
    await shot(page, "C-ouvrir-classe-suivante", group);
    await drawer.getByRole("button", { name: "Continuer" }).click();
    const summary = drawer.getByLabel("Résumé par classe", { exact: true });
    await expect(summary).toContainText(/1ère Humanité Sciences - A : 2 passent → 2ème Humanité/);
    await expect(summary).toContainText("(classe suivante ouverte)");
    await expect(summary.locator("li, p, div").filter({ hasText: "1ère Humanité" }).last()).not.toContainText(/quitt/i);
    await expect(summary).toContainText("4ème Humanité Sciences - A : 1 en attente de l'Examen d'État");
    await expect(drawer).not.toContainText(/\bpartis?\b/i);
    await shot(page, "C-resume-par-classe-juste", summary);
    await drawer.getByRole("button", { name: "Continuer" }).click();
    await drawer.getByPlaceholder("CONFIRMER LE PASSAGE D'ANNÉE").fill("CONFIRMER LE PASSAGE D'ANNÉE");
    await drawer.getByRole("button", { name: "Confirmer le passage d'année" }).click();
    await expect(drawer).toContainText("Passage d'année terminé : 2 élèves promus, 0 redoublant, 1 élève en attente de l'Examen d'État", { timeout: 90_000 });
    await page.getByRole("button", { name: "Fermer le passage d'année" }).click();

    // B (base) : FINALC n'a aucune attente ; il reste « Fin de scolarité ». C (base) : 2 fiches actives en 2ème Humanité.
    expect((await f.db.doc(`examPendingStudents/${examPendingId(f.school, newYear, ids.FINALC)}`).get()).exists).toBe(false);
    const second = (await f.db.collection("students").where("schoolId", "==", f.school).where("schoolYearId", "==", newYear).get()).docs.map((document) => document.data());
    expect(second.map((item) => [item.nom, item.className, item.status]).sort()).toEqual([["HUMA1", "2ème Humanité", "ACTIVE"], ["HUMA2", "2ème Humanité", "ACTIVE"]]);

    // E : personne ne décide en 2027-2028 ; l'école passe en 2028-2029 (4ème Humanité organisée).
    await activate(thirdYear, "2028-2029", "2028-09-01", "2029-07-31", newYear);
    await f.put(`classes/${thirdYear}-h4`, { schoolId: f.school, schoolYearId: thirdYear, active: true, id: `${thirdYear}-h4`, name: "4ème Humanité", section: "Secondaire" });
    await f.put(`classes/${thirdYear}-h4-sc-A`, { schoolId: f.school, schoolYearId: thirdYear, active: true, id: `${thirdYear}-h4-sc-A`, name: "4ème Humanité - Sciences - A", parentClassId: `${thirdYear}-h4`, classOptionKey: `${thirdYear}-h4::sciences`, option: "Sciences", subClassLabel: "A", section: "Secondaire" });
    const secretary = await f.session(browser, "secretary", handlers); sessions.push(secretary.context);
    const spage = secretary.page;
    spage.setDefaultTimeout(40_000);
    await spage.setViewportSize(WIDE);
    await openMenuTool(spage, "placer", "studentsToPlace");
    const examGroup = spage.locator("[data-exam-pending]");
    await expect(examGroup).toBeVisible({ timeout: 30_000 });
    await expect(examGroup).toContainText("En attente de l'Examen d'État — 1 élève");
    await expect(examGroup).toContainText("FINALD");
    await expect(examGroup).not.toContainText(/FINALC|\bpartis?\b|quitt/i);
    await shot(spage, "E-attente-annee-passee", examGroup);
    await examGroup.getByRole("listitem").filter({ hasText: "FINALD" }).getByRole("button", { name: "Reprend l'année" }).click();
    const decision = spage.getByRole("alertdialog", { name: "Confirmer la décision de l'Examen d'État" });
    await expect(decision).toContainText("FINALD Fictif Deux reprend l'année en 4ème Humanité Sciences ?");
    await shot(spage, "E-confirmation-reprend", decision.getByRole("button", { name: "Confirmer" }));
    await decision.getByRole("button", { name: "Confirmer" }).click();
    await expect(spage.locator("[data-students-to-place]").getByRole("status")).toContainText("FINALD Fictif Deux reprend l'année en 4ème Humanité Sciences.");
    await expect(examGroup).toHaveCount(0);
    const third = (await f.db.collection("students").where("schoolId", "==", f.school).where("schoolYearId", "==", thirdYear).get()).docs.map((document) => document.data());
    expect(third.map((item) => [item.nom, item.className, item.option, item.status])).toEqual([["FINALD", "4ème Humanité", "Sciences", "ACTIVE"]]);
    expect((await f.db.collection("students").where("schoolId", "==", f.school).where("schoolYearId", "==", newYear).where("nom", "==", "FINALD").get()).size).toBe(0);
  } finally {
    for (const session of sessions) await session.close();
    await f.cleanup();
  }
});
