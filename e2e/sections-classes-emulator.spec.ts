import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import manageTeacherGrading from "../api/manage-teacher-grading.js";
import availabilityHandler from "../api/_lib/teacherAvailabilityHandler.js";
import { fixture } from "./support/emulatorRecipe";

// 11/12/2026 (lot « sections des classes et Conseillers ») : chaque Directeur (3 rôles) et chaque Conseiller (2 rôles)
// ne voit que ses sections. Données fictives ; captures à 320 px.
// École 1 (comme C.S LUMBULA) : classes SANS champ `section` aux noms réels, « 1ère » / « 2ème » ambiguës, plus un
// arbre à 3 étages (4ème Humanité → options → sous-classes) et un arbre à 2 étages (8ème CTEB → A à D) dont seule la
// classe du haut porte la section. École 2 (comme G.S AGAPÉ) : aucun document « classes », sections dans les élèves.
const now = "2026-12-11T08:00:00.000Z";
type Row = { key: string; name: string; section: string; stored?: string; parent?: string; sub?: string; idSuffix?: string };

const SCHOOL1: Row[] = [
  { key: "amb1", name: "1ère", section: "" }, { key: "amb2", name: "2ème", section: "" },
  { key: "cteb", name: "7ème CTEB - A", section: "CTEB" }, { key: "lit", name: "1ère Littéraire", section: "Secondaire" },
  { key: "hum", name: "1ère Humanité", section: "Secondaire" }, { key: "cc", name: "1ère Coupe et Couture", section: "Secondaire" },
  { key: "mat", name: "2ème maternelle", section: "Maternelle" }, { key: "pri", name: "3ème Primaire", section: "Primaire" },
  { key: "h4", name: "4ème Humanité", section: "Secondaire", stored: "Secondaire" },
  { key: "h4lit", name: "4ème Littéraire", section: "Secondaire", parent: "h4", idSuffix: "::litteraire" },
  { key: "h4com", name: "4ème Commerciale", section: "Secondaire", parent: "h4", idSuffix: "::commerciale" },
  { key: "h4litA", name: "4ème Littéraire - A", section: "Secondaire", parent: "h4lit", idSuffix: "::a", sub: "A" },
  { key: "h4litB", name: "4ème Littéraire - B", section: "Secondaire", parent: "h4lit", idSuffix: "::b", sub: "B" },
  { key: "c8", name: "8ème CTEB", section: "CTEB", stored: "CTEB" },
  ...["A", "B", "C", "D"].map((letter) => ({ key: `c8${letter}`, name: `8ème CTEB - ${letter}`, section: "CTEB", parent: "c8", idSuffix: `::${letter.toLowerCase()}`, sub: letter })),
];
const TEACHERS1 = [
  ["t-pri", "Mwamba Primaire", "pri"], ["t-mat", "Kasongo Maternelle", "mat"], ["t-sec", "Tamufu Tamufu Raphaël", "lit"],
  ["t-cteb", "Ngoy Cteb", "cteb"], ["t-amb", "Kabongo Ambigu", "amb1"], ["t-h4", "Lukusa Humanité", "h4litA"], ["t-c8", "Mbuyi Huitième", "c8D"],
] as const;
// École 2 : classes connues seulement par les élèves (className + section enregistrée).
const SCHOOL2 = [
  { key: "m", name: "1ère A", section: "Maternelle", student: "Kalala Maternelle", teacher: "Tshala Maternelle" },
  { key: "p", name: "2ème B", section: "Primaire", student: "Kalala Primaire", teacher: "Tshala Primaire" },
  { key: "c", name: "7ème C", section: "CTEB", student: "Kalala Cteb", teacher: "Tshala Cteb" },
  { key: "s", name: "4ème Pédagogie D", section: "Secondaire", student: "Kalala Secondaire", teacher: "Tshala Secondaire" },
];
const PERIOD_LABEL: Record<string, string> = { "": "Période AMBIGUË", Maternelle: "Période MAT", Primaire: "Période PRI", CTEB: "Période CTEB", Secondaire: "Période SEC" };

const ACCOUNTS = [
  ["dirprim", "study_director", { studyFunction: "primary_director", sectionIds: ["Primaire"], section: "Primaire" }],
  ["dirmat", "study_director", { studyFunction: "nursery_director", sectionIds: ["Maternelle"], section: "Maternelle" }],
  ["dirsec", "study_director", { studyFunction: "director_of_studies", sectionIds: ["CTEB", "Secondaire"], section: "CTEB" }],
  ["dirall", "study_director", { studyFunction: "director_of_studies", sectionIds: ["Maternelle", "Primaire", "CTEB", "Secondaire"], section: "Primaire" }],
  ["pedago", "pedagogical_advisor", { sectionIds: ["CTEB", "Secondaire"], section: "CTEB" }],
  ["orient", "orientation_advisor", { sectionIds: ["CTEB", "Secondaire"], section: "CTEB" }],
] as const;

async function check(page: Page, forbidden: string[], name: string, ambiguous = true) {
  await page.setViewportSize({ width: 320, height: 760 });
  // Jamais de capture pendant un chargement : plus aucun bloc gris ni texte « Chargement ».
  const loading = page.locator('[data-testid="acadea-splash"], [data-testid="loading-skeleton"], [data-testid="block-skeleton"], [aria-busy="true"], .acadea-shimmer, .animate-pulse');
  await expect(loading, `${name} : chargement encore affiché`).toHaveCount(0, { timeout: 90_000 });
  await expect(page.getByText(/Chargement|Ouverture du/).filter({ visible: true }), `${name} : « Chargement » encore affiché`).toHaveCount(0, { timeout: 90_000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: test.info().outputPath(`${name}-320.png`), fullPage: true });
  const text = await page.locator("body").innerText();
  for (const token of forbidden) expect.soft(text.includes(token), `${name} : « ${token} » ne doit pas apparaître`).toBe(false);
  // Classes ambiguës « 1ère » / « 2ème » : jamais seules sur une ligne pour un compte limité.
  if (ambiguous) expect.soft(/(^|\n)\s*(1ère|2ème)\s*(\n|$)/.test(text), `${name} : classe ambiguë visible`).toBe(false);
}

async function bottomTab(page: Page, label: string) {
  await page.getByRole("button", { name: label, exact: true }).last().click();
}

async function openMenuDrawer(page: Page, entry: string) {
  await bottomTab(page, "Menu");
  // 14/12/2026 : Menu en familles ; on ouvre la famille de l'outil si elle est fermée.
  const family = page.locator(`[data-menu-family="${entry === "Publication des cotes" ? "pedagogie" : "ecole"}"] > button`);
  if (await family.getAttribute("aria-expanded") !== "true") await family.click();
  await page.getByRole("button", { name: entry }).first().click();
  await expect(page.getByRole("dialog").last()).toBeVisible({ timeout: 30_000 });
}

async function closeDrawer(page: Page) {
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
}

const handlers = { "/api/manage-teacher-grading": manageTeacherGrading } as never;

// L'horaire publié se lit en GET avec des paramètres : petit relais local vers le vrai code du serveur.
async function prepare(context: BrowserContext) {
  await context.route("**/api/manage-teacher-availability-request**", async (route) => {
    const url = new URL(route.request().url());
    let status = 200, body = "{}";
    await availabilityHandler({ method: "GET", headers: { authorization: route.request().headers().authorization || "" }, query: Object.fromEntries(url.searchParams) } as never, {
      set statusCode(value: number) { status = value; }, setHeader() {}, end(value: string) { body = value; },
    } as never);
    await route.fulfill({ status, contentType: "application/json", body });
  });
}

async function createAccounts(f: ReturnType<typeof fixture>) {
  for (const [key, role, extra] of ACCOUNTS) {
    const uid = `${f.tag}-${key}`;
    f.accounts[key] = { uid, email: `${uid}@example.invalid`, password: `LocalOnly-${f.tag}-${key}!` };
    await f.auth.createUser(f.accounts[key]);
    await f.auth.setCustomUserClaims(uid, { role, schoolId: f.school });
    await f.put(`users/${uid}`, { id: uid, role, schoolId: f.school, name: `Compte fictif ${key}`, email: f.accounts[key].email, status: "active", active: true, activeSchoolYearId: f.year, ...extra });
  }
}

/** Enseignants, cours, périodes et deux horaires (v5 publié, v7 validé) ; `classes` : [identifiant, section]. */
async function seedTeaching(f: ReturnType<typeof fixture>, teachers: { id: string; name: string; classId: string; section: string }[], classes: [string, string][]) {
  const base = { schoolId: f.school, schoolYearId: f.year };
  await f.put(`subjects/fr-${f.tag}`, { ...base, id: `fr-${f.tag}`, name: "Français", active: true, createdAt: now });
  for (const teacher of teachers) {
    const uid = `${f.tag}-${teacher.id}`;
    await f.put(`users/${uid}`, { id: uid, role: "teacher", schoolId: f.school, name: teacher.name, email: `${uid}@example.invalid`, status: "active", active: true });
    await f.put(`teachers/${teacher.id}-${f.tag}`, { ...base, id: `${teacher.id}-${f.tag}`, userId: uid, status: "active", active: true, createdAt: now, updatedAt: now });
    await f.put(`pedagogicalAssignments/a-${teacher.id}-${f.tag}`, { ...base, id: `a-${teacher.id}-${f.tag}`, teacherId: `${teacher.id}-${f.tag}`, subjectId: `fr-${f.tag}`, classId: teacher.classId, weeklyPeriods: 4, blockSize: 1, active: true, createdAt: now, updatedAt: now });
  }
  const periodIds: Record<string, string> = {};
  let order = 1;
  for (const [, section] of classes) {
    if (periodIds[section]) continue;
    periodIds[section] = `p-${section || "amb"}-${f.tag}`;
    const targets = classes.filter(([, s]) => s === section).map(([id]) => `${id}|monday`);
    await f.put(`schedulePeriods/${periodIds[section]}`, { ...base, id: periodIds[section], label: PERIOD_LABEL[section], startTime: `0${7 + order}:00`.slice(-5), endTime: `0${7 + order}:50`.slice(-5), order, type: "course", vacation: "morning", dayScope: "weekdays", targetPairs: targets, active: true, createdBy: "fixture", createdAt: now, updatedAt: now });
    order += 1;
  }
  for (const [version, status, published] of [[5, "PUBLISHED", true], [7, "VALID", false]] as const) {
    const scheduleId = `tt-v${version}-${f.tag}`;
    await f.put(`timetables/${scheduleId}`, { ...base, id: scheduleId, version, status, activeDraft: false, activePublished: published, persistenceState: "COMPLETE", workflowVersion: 1, createdBy: "fixture", createdAt: now, updatedAt: now, generationMetadata: { generatedAt: now, entryCount: teachers.length } });
    for (const teacher of teachers) {
      await f.put(`timetableEntries/${scheduleId}-${teacher.id}`, { ...base, id: `${scheduleId}-${teacher.id}`, scheduleId, classId: teacher.classId, teacherId: `${teacher.id}-${f.tag}`, subjectId: `fr-${f.tag}`, assignmentId: `a-${teacher.id}-${f.tag}`, periodId: periodIds[teacher.section], dayOfWeek: "monday", active: true, createdAt: now, updatedAt: now });
    }
  }
}

/** Les 5 comptes, écran par écran ; `forbidden(sections)` donne les textes interdits. */
async function visitRoles(browser: import("@playwright/test").Browser, f: ReturnType<typeof fixture>, prefix: string, forbidden: (sections: string[]) => string[], expected: { pedagoTeacher: string; orientStudent: string; directorTeachers?: Record<string, string> }, ambiguous: boolean) {
  for (const [key, role, extra] of ACCOUNTS) {
    if (role !== "study_director") continue;
    // Compte de toute l'école : il voit tout, classes ambiguës comprises.
    const wholeSchool = new Set(extra.sectionIds).size === 4;
    const tokens = wholeSchool ? [] : forbidden([...extra.sectionIds]);
    const { page, context } = await f.session(browser, key, handlers, undefined, prepare);
    try {
      page.setDefaultTimeout(60_000);
      await expect(page.getByRole("navigation", { name: "Navigation Direction des études" })).toBeVisible({ timeout: 90_000 });
      await check(page, tokens, `${prefix}-${key}-accueil`, ambiguous && !wholeSchool);
      await bottomTab(page, "Enseignants");
      await expect(page.getByText("Chargement", { exact: false }).first()).toBeHidden({ timeout: 60_000 }).catch(() => undefined);
      if (expected.directorTeachers?.[key]) await expect(page.getByText(expected.directorTeachers[key]).first()).toBeVisible({ timeout: 60_000 });
      await check(page, tokens, `${prefix}-${key}-enseignants`, ambiguous && !wholeSchool);
      await bottomTab(page, "Horaires");
      await check(page, tokens, `${prefix}-${key}-horaires`, ambiguous && !wholeSchool);
      await openMenuDrawer(page, "Publication des cotes");
      await check(page, tokens, `${prefix}-${key}-publication-cotes`, ambiguous && !wholeSchool);
      await closeDrawer(page);
      await openMenuDrawer(page, "Périodes & tranches horaires");
      // 12/12/2026 (décision de Pacifique) : plusieurs sections → un bouton qui choisit ses classes seulement ; une seule
      // section → aucun. 17/12/2026 (demande de Pacifique) : ce bouton s'appelle « Toutes les classes » dans tous les cas
      // (« Toutes mes classes » n'existe plus). La limite à ses sections reste vérifiée par check() juste après.
      const drawer = page.getByRole("dialog").last();
      const everyClass = drawer.getByRole("button", { name: "Toutes les classes", exact: true });
      const oldLabel = drawer.getByRole("button", { name: "Toutes mes classes", exact: true });
      await expect(drawer.getByRole("button", { name: "Aucune classe", exact: true })).toBeVisible({ timeout: 60_000 });
      const count = new Set(extra.sectionIds).size;
      await expect(everyClass).toHaveCount(count >= 2 ? 1 : 0);
      await expect(oldLabel).toHaveCount(0);
      if (count >= 2) await everyClass.click();
      await check(page, tokens, `${prefix}-${key}-periodes`, ambiguous && !wholeSchool);
      await closeDrawer(page);
    } finally { await context.close(); }
  }
  const advisorTokens = forbidden(["CTEB", "Secondaire"]);
  {
    const { page, context } = await f.session(browser, "pedago", handlers, undefined, prepare);
    try {
      page.setDefaultTimeout(60_000);
      await bottomTab(page, "Enseignants");
      await expect(page.getByText(expected.pedagoTeacher).first()).toBeVisible({ timeout: 60_000 });
      await expect.soft(page.getByText("0 cours", { exact: false })).toHaveCount(0);
      await check(page, advisorTokens, `${prefix}-pedago-enseignants`, ambiguous);
      await bottomTab(page, "Horaires");
      // Horaire PUBLIÉ (v5) seulement : cours de ses sections, jamais la v7 seulement validée.
      await expect(page.getByText("Version 5").first()).toBeVisible({ timeout: 90_000 });
      await expect(page.getByText(expected.pedagoTeacher).first()).toBeAttached({ timeout: 60_000 });
      await expect(page.getByText("Période CTEB").first()).toBeVisible();
      await expect(page.getByText("Période SEC").first()).toBeVisible();
      await expect(page.getByText("Version 7")).toHaveCount(0);
      await expect(page.getByText("non autorisée", { exact: false })).toHaveCount(0);
      await check(page, advisorTokens, `${prefix}-pedago-horaires`, ambiguous);
      // Même horaire, tableau poussé à droite : colonnes Classe, Matière et Enseignant visibles à 320 px.
      await page.locator("table").first().evaluate((table) => { const box = table.closest(".overflow-x-auto") ?? table.parentElement; if (box) box.scrollLeft = box.scrollWidth; });
      await page.screenshot({ path: test.info().outputPath(`${prefix}-pedago-horaires-colonnes-320.png`), fullPage: true });
      await bottomTab(page, "Accueil");
      await check(page, advisorTokens, `${prefix}-pedago-accueil`, ambiguous);
    } finally { await context.close(); }
  }
  {
    const { page, context } = await f.session(browser, "orient", handlers, undefined, prepare);
    try {
      page.setDefaultTimeout(60_000);
      await bottomTab(page, "Élèves");
      await expect(page.getByText(expected.orientStudent).first()).toBeVisible({ timeout: 60_000 });
      await check(page, advisorTokens, `${prefix}-orient-eleves`, ambiguous);
      await bottomTab(page, "Résultats");
      await check(page, advisorTokens, `${prefix}-orient-resultats`, ambiguous);
    } finally { await context.close(); }
  }
}

// PC lent : le serveur local compile les pages au premier passage ; on les charge une fois avant l'essai.
test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000);
  const context = await browser.newContext({ baseURL: process.env.ACADEA_E2E_BASE_URL || "http://127.0.0.1:4173", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 200_000 });
  await page.waitForLoadState("networkidle", { timeout: 200_000 }).catch(() => undefined);
  await context.close();
});

test("sections des classes : classes sans section et arbres à 2 et 3 étages", async ({ browser }) => {
  test.setTimeout(900_000);
  const f = fixture();
  await f.seed([]);
  const base = { schoolId: f.school, schoolYearId: f.year };
  await f.db.doc("schools/" + f.school).update({ schoolType: "Complet", educationLevels: ["Maternelle", "Primaire", "CTEB", "Secondaire"] });
  const ids: Record<string, string> = {};
  for (const row of SCHOOL1) ids[row.key] = row.parent ? `${ids[row.parent]}${row.idSuffix}` : `${row.key}-${f.tag}`;
  for (const row of SCHOOL1) {
    await f.put(`classes/${ids[row.key]}`, {
      ...base, id: ids[row.key], name: row.name, active: true, createdAt: now,
      ...(row.stored ? { section: row.stored } : {}), ...(row.parent ? { parentClassId: ids[row.parent] } : {}), ...(row.sub ? { subClassLabel: row.sub } : {}),
    });
  }
  // Élèves : dans les classes de section certaine qui n'ont pas de classe fille (les élèves portent leur section).
  for (const row of SCHOOL1) if (row.section && !SCHOOL1.some((other) => other.parent === row.key)) {
    await f.put(`students/e-${row.key}-${f.tag}`, { ...base, id: `e-${row.key}-${f.tag}`, matricule: `M-${row.key}`, nom: "Ilunga", postnom: "Ilunga", prenom: `Élève ${row.name}`, sexe: "F", className: row.name, classId: ids[row.key], section: row.section, status: "ACTIVE", birthDate: "2014-01-01", address: "", phone: "" });
  }
  const sectionOf = (key: string) => SCHOOL1.find((row) => row.key === key)?.section ?? "";
  await seedTeaching(f, TEACHERS1.map(([id, name, cls]) => ({ id, name, classId: ids[cls], section: sectionOf(cls) })), SCHOOL1.map((row) => [ids[row.key], row.section]));
  await createAccounts(f);
  const forbidden = (sections: string[]) => [
    ...SCHOOL1.filter((row) => row.section && !sections.includes(row.section)).map((row) => row.name),
    ...TEACHERS1.filter(([, , cls]) => !sections.includes(sectionOf(cls))).map(([, name]) => name),
    ...Object.entries(PERIOD_LABEL).filter(([section]) => !sections.includes(section)).map(([, label]) => label),
  ];
  try {
    await visitRoles(browser, f, "ecole1", forbidden, { pedagoTeacher: "Tamufu Tamufu Raphaël", orientStudent: "Ilunga Ilunga Élève 1ère Littéraire" }, true);
  } finally {
    await f.cleanup();
  }
});

test("sections des classes : école sans document « classes » (sections dans les élèves)", async ({ browser }) => {
  test.setTimeout(900_000);
  const f = fixture();
  await f.seed([]);
  const base = { schoolId: f.school, schoolYearId: f.year };
  await f.db.doc("schools/" + f.school).update({ schoolType: "Complet", educationLevels: ["Maternelle", "Primaire", "CTEB", "Secondaire"] });
  // Identifiant tiré du nom, comme l'application le calcule pour une classe connue seulement par ses élèves.
  const slug = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const classId = (key: string) => `${f.school}__${f.year}__${slug(SCHOOL2.find((row) => row.key === key)?.name ?? key)}`;
  for (const row of SCHOOL2) {
    const [nom, postnom] = row.student.split(" ");
    await f.put(`students/e2-${row.key}-${f.tag}`, { ...base, id: `e2-${row.key}-${f.tag}`, matricule: `M2-${row.key}`, nom, postnom, prenom: "Élève", sexe: "M", className: row.name, classId: classId(row.key), section: row.section, status: "ACTIVE", birthDate: "2014-01-01", address: "", phone: "" });
  }
  await seedTeaching(f, SCHOOL2.map((row) => ({ id: `t2-${row.key}`, name: row.teacher, classId: classId(row.key), section: row.section })), SCHOOL2.map((row) => [classId(row.key), row.section]));
  await createAccounts(f);
  const forbidden = (sections: string[]) => SCHOOL2.filter((row) => !sections.includes(row.section)).flatMap((row) => [row.name, row.student, row.teacher, PERIOD_LABEL[row.section]]);
  try {
    await visitRoles(browser, f, "ecole2", forbidden, { pedagoTeacher: "Tshala Cteb", orientStudent: "Kalala Secondaire", directorTeachers: { dirprim: "Tshala Primaire", dirmat: "Tshala Maternelle", dirsec: "Tshala Cteb" } }, false);
  } finally {
    await f.cleanup();
  }
});
