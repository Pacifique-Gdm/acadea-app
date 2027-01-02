import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { expect, test, type Page } from "@playwright/test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { enrollmentId } from "../api/_lib/biometricSync.js";
import { readStudentAbsences, saveStudentAbsence } from "../api/_lib/studentAbsence.js";
import { readDepartures } from "../api/_lib/manualDeparture.js";
import { readStudentPresence } from "../api/_lib/studentPresence.js";

// 29/12/2026 (Pacifique) : « Absence justifiée ». Les écrans réels parlent au VRAI code du serveur, sur une base en mémoire fictive.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");
// Appareil réglé à l'heure de l'école, comme un vrai téléphone sur place : la cloche suit l'heure de l'appareil (règle commune).
test.use({ timezoneId: "Africa/Kinshasa" });
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/absence-justifiee";
const at = (day: string, time: string) => Date.parse(`${day}T${time}:00+01:00`), NOW = at("2027-01-13", "12:30");
type Row = Record<string, unknown>;

function fakeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed));
  let count = 0;
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), data: () => structuredClone(rows.get(path)) });
  const doc = (path: string) => ({ path, get: async () => snap(path) });
  const query = (name: string, filters: [string, unknown][]) => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
    limit: () => query(name, filters),
    get: async () => ({ docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap) }),
    doc: () => { const id = `auto-${++count}`; return { id, ...doc(`${name}/${id}`) }; },
  });
  const set = (ref: { path: string }, data: Row) => { rows.set(ref.path, structuredClone(data)); };
  return { rows, db: { doc, collection: (name: string) => query(name, []), runTransaction: (run: (t: unknown) => unknown) => run({ get: (ref: { get: () => unknown }) => ref.get(), set, create: set }) } };
}

const year = { schoolId: "a", schoolYearId: "y" }, CTEB = "7ème année CTEB", SECONDARY = "2ème Humanité";
const PUPILS: [string, string, string, string, string, string][] = [["ruth", "Fictif Banza", "Ruth", "F", CTEB, "p2"], ["samuel", "Fictif Kalonji", "Samuel", "M", CTEB, "p2"], ["elie", "Fictif Kazadi", "Élie", "M", CTEB, "p3"], ["daniel", "Fictif Mbuyi", "Daniel", "M", CTEB, "p3"],
  ["espoir", "Fictif Mutombo", "Espoir", "M", CTEB, "p1"], ["sarah", "Fictif Ngalula", "Sarah", "F", CTEB, "p2"], ["naomi", "Fictif Tshibola", "Naomi", "F", CTEB, "p3"], ["josue", "Fictif Mutombo", "Josué", "M", SECONDARY, "p1"], ["merveille", "Fictif Mutombo", "Merveille", "F", SECONDARY, "p1"]];
const ACCOUNTS: [string, string, string, Row][] = [["parent", "parent", "Fictif Mutombo Joseph", { parentId: "p1" }], ["parent2", "parent", "Fictif Kabedi Odette", { parentId: "p2" }], ["parent3", "parent", "Fictif Tshibola Julie", { parentId: "p3" }],
  ["dd", "discipline_director", "Kasongo Benoît", { sectionIds: ["CTEB", "Secondaire"] }], ["admin", "school_admin", "Mbala Claire", {}], ["etudes", "study_director", "Ilunga Marc", { sectionIds: ["CTEB", "Secondaire"] }], ["prof", "teacher", "Mbuyi Jeanne", {}]];
const caller = (uid: string) => ({ uid, role: ACCOUNTS.find(([id]) => id === uid)![1], schoolId: "a", name: "" });
const record = (id: string, day: string, status: string) => [`attendance/attendance__a__y__${id}__${day}`, { id: `${id}-${day}`, ...year, studentId: id, attendanceDate: day, status, source: "biometric" }] as const;
const DAYS = ["2027-01-11", "2027-01-12", "2027-01-13"];
async function seeded() {
  const students = PUPILS.map(([id, nom, prenom, sexe, className, parentId], index) => ({ id, ...year, nom, prenom, sexe, className, classId: className === CTEB ? "c" : "s", parentId, status: "ACTIVE", matricule: `EF-27-04${index}` }));
  const away: Record<string, string[]> = { elie: [DAYS[0]], daniel: DAYS.slice(0, 2), espoir: DAYS.slice(1), sarah: [DAYS[2]], naomi: DAYS.slice(0, 2) };
  const base = fakeDb({ "schools/a": { status: "active", name: "École Fictive", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y", educationLevels: ["CTEB", "Secondaire"] },
    ...Object.fromEntries(ACCOUNTS.map(([id, role, name, extra]) => [`users/${id}`, { role, name, schoolId: "a", status: "active", ...extra }])),
    ...Object.fromEntries(["p1", "p2", "p3"].map((id) => [`parents/${id}`, { schoolId: "a", studentIds: students.filter((student) => student.parentId === id).map((student) => student.id) }])),
    ...Object.fromEntries(students.map((student) => [`students/${student.id}`, student])),
    "classes/c": { ...year, name: CTEB, vacation: "morning" }, "classes/s": { ...year, name: SECONDARY, vacation: "morning" }, "teachers/t": { ...year, userId: "prof" }, "pedagogicalAssignments/aff": { ...year, teacherId: "t", classId: "c", active: true },
    "schedulePeriods/m": { ...year, startTime: "07:30", endTime: "12:30", type: "course", active: true, vacation: "morning", dayScope: "weekdays" }, "schedulePeriods/r": { ...year, startTime: "09:40", endTime: "10:00", type: "recess", active: true, vacation: "morning", dayScope: "weekdays" },
    "attendanceSettings/attendance-settings__a__y": { ...year, defaultLateAfter: "07:30" },
    ...Object.fromEntries(students.map(({ id }) => [`biometricPersonNumbers/${enrollmentId("a", "student", id)}`, { schoolId: "a", personType: "student", personId: id, firstCardAt: "2026-12-01T06:00:00.000Z" }])),
    "biometricTerminals/t": { schoolId: "a", status: "connected", lastSyncAt: "2027-01-13T11:25:00Z", firstSync: { schoolId: "a", at: "2026-12-01T06:00:00Z" } }, "biometricTerminalKeys/k": { schoolId: "a", terminalId: "t", status: "active" }, "biometricPassages/ancien": { schoolId: "a", terminalId: "t", receivedAt: "2026-12-01T06:00:00Z" },
    ...Object.fromEntries(DAYS.map((day) => [`biometricPassages/${day}`, { ...year, terminalId: "t", personType: "student", personId: "ruth", localDate: day, localTime: "07:20", receivedAt: `${day}T08:00:00Z`, outcome: "present", flags: [] }])),
    "biometricTerminalCoverage/t": { terminalId: "t", schoolId: "a", covered: [{ from: "2026-12-01T06:00:00.000Z", to: new Date(NOW).toISOString() }], unreachable: [], state: "ok", stateAt: new Date(NOW).toISOString() },
    ...Object.fromEntries(students.filter((student) => student.className === CTEB).flatMap(({ id }) => DAYS.filter((day) => !away[id]?.includes(day)).map((day) => record(id, day, id === "samuel" && day === DAYS[1] ? "late" : "present")))),
    "notifications/v": { schoolId: "a", recipientUserId: "parent2", event: "attendance_verdict", attendanceDate: "2027-01-13", verdicts: { sarah: "absent" }, createdAt: "1" } });
  let sends = 0;
  const save = (uid: string, when: number, body: Row) => saveStudentAbsence({ db: base.db, caller: caller(uid), body: { schoolId: "a", requestId: `e${++sends}`, detail: "", ...body }, nowMs: when } as never) as Promise<unknown>;
  const last = (studentId: string) => [...base.rows].filter(([key, row]) => key.startsWith("staffAttendance/") && row.studentId === studentId).at(-1)![1].id;
  await save("parent", at("2027-01-04", "18:20"), { operation: "request", studentIds: ["josue"], from: "2027-01-05", to: "2027-01-06", reason: "other", detail: "voyage" });
  await save("dd", at("2027-01-05", "06:50"), { operation: "refuse", id: last("josue"), refusal: "l'élève a des interrogations ces deux jours." });
  await save("parent", at("2027-01-07", "20:31"), { operation: "request", studentIds: ["josue"], from: "2027-01-08", to: "2027-01-08", reason: "family" });
  await save("admin", at("2027-01-08", "06:55"), { operation: "validate", id: last("josue") });
  await save("parent3", at("2027-01-10", "18:10"), { operation: "request", studentIds: ["naomi"], from: DAYS[0], to: DAYS[1], reason: "bereavement" });
  await save("dd", at("2027-01-11", "07:05"), { operation: "validate", id: last("naomi") });
  await save("dd", at("2027-01-11", "08:15"), { operation: "record", studentId: "daniel", from: DAYS[0], to: DAYS[2], reason: "sickness" });
  await save("parent", at("2027-01-12", "06:30"), { operation: "request", studentIds: ["merveille"], from: DAYS[1], to: DAYS[2], reason: "sickness" });
  await save("admin", at("2027-01-12", "07:02"), { operation: "validate", id: last("merveille") });
  await save("parent", at("2027-01-12", "06:40"), { operation: "request", studentIds: ["espoir"], from: DAYS[1], to: DAYS[2], reason: "sickness" });
  await save("parent2", at("2027-01-13", "11:55"), { operation: "request", studentIds: ["sarah"], from: DAYS[2], to: DAYS[2], reason: "medical" });
  return { ...base, students, last, save };
}
type Base = Awaited<ReturnType<typeof seeded>>;
const ACTIONS = { "student-absences": readStudentAbsences, "save-student-absence": saveStudentAbsence, "student-presence": readStudentPresence, "early-departures": readDepartures } as const;
/** Le vrai fichier est gardé ; seul l'appel au serveur est remplacé, erreurs comprises. */
async function open(page: Page, base: Base, uid: string, query: string, { width, height }: { width: number; height: number }) {
  await page.setViewportSize({ width, height });
  await page.clock.setFixedTime(new Date(NOW));
  await page.addInitScript((value) => { (window as unknown as { __donnees: unknown }).__donnees = value; }, { students: base.students, attendance: [...base.rows].filter(([key]) => key.startsWith("attendance/")).map(([, row]) => row), notifications: [...base.rows].filter(([, row]) => row.type === "student_absence" && row.recipientUserId === "parent").map(([, row]) => row).reverse() });
  await page.route((url) => url.pathname.endsWith("/src/services/provisioning.ts"), async (route) => {
    const response = await route.fetch(), body = (await response.text()).replace(/async function provisionSchoolAccount\(/, "async function provisionSchoolAccountServeur(");
    await route.fulfill({ response, body: `${body}\nasync function provisionSchoolAccount(input) { const r = await fetch("/__serveur", { method: "POST", body: JSON.stringify(input) }); const p = await r.json(); if (!r.ok) throw new Error(p.error + " Détail serveur : " + p.code); return p; }` });
  });
  await page.route((url) => url.pathname.endsWith("/src/modules/teacher/teacherGradingService.ts"), async (route) => {
    const response = await route.fetch(), body = (await response.text()).replace(/const request\s*=|function request\(/, (found) => found.replace("request", "requestServeur"));
    await route.fulfill({ response, body: `${body}\nasync function request(input) { const students = window.__donnees.students.filter((student) => student.className === "${CTEB}"); return input.action === "load-roster" ? { assignmentId: "aff", students } : { students, entries: [], configs: [], classes: [{ id: "c", name: "${CTEB}" }] }; }` });
  });
  await page.route("**/__serveur", async (route) => {
    const { action, ...body } = route.request().postDataJSON() as Row & { action: keyof typeof ACTIONS };
    try { await route.fulfill({ json: await (ACTIONS[action] as (input: never) => Promise<unknown>)({ db: base.db, caller: caller(uid), body, nowMs: NOW } as never) }); }
    catch (error) { const failure = error as { statusCode?: number; code?: string; message: string }; await route.fulfill({ status: failure.statusCode ?? 500, json: { error: failure.message, code: failure.code } }); }
  });
  await page.goto(`/e2e/fixtures/absence-justifiee.html?${query}`);
}
/** Rien ne dépasse, aucun texte coupé, textes justifiés, lignes « Demandé par » à gauche, aucun code technique. */
async function check(page: Page, name: string) {
  await mkdir(OUT, { recursive: true });
  await page.addStyleTag({ content: "*, ::before, ::after { font-family: 'Liberation Sans', Arial, sans-serif !important; }" });
  await page.waitForTimeout(250);
  // Tiroir : agrandi à tout son contenu pour une image entière.
  const size = page.viewportSize()!, full = await page.evaluate(() => { const body = [...document.querySelectorAll<HTMLElement>("[data-drawer-body]")].at(-1); return body ? body.scrollHeight - body.clientHeight : 0; });
  if (full > 0) { await page.setViewportSize({ width: size.width, height: size.height + full }); await page.waitForTimeout(150); }
  await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: true });
  const seen = await page.evaluate(() => {
    const visible = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].filter((el) => el.offsetParent && el.getBoundingClientRect().width > 0 && !el.closest("table"));
    const cut = visible("button, h1, h2, h3, article span, dt, dd").filter((el) => getComputedStyle(el).display !== "inline" && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1).map((el) => el.innerText);
    return { cut, page: document.documentElement.scrollWidth - window.innerWidth, outside: visible("[role=dialog] *, main *").filter((el) => !el.closest("[data-button-bar]") && el.getBoundingClientRect().right > window.innerWidth + 1).map((el) => el.outerHTML.slice(0, 90)),
      traces: visible("[data-absence-trace]").map((el) => getComputedStyle(el).textAlign), justified: visible("[data-absence-list] > p, [data-absence-form] p.note-titre").map((el) => getComputedStyle(el).textAlign), text: document.body.innerText };
  });
  expect(seen.page, name).toBeLessThanOrEqual(0);
  expect(seen.outside, name).toEqual([]);
  expect(seen.cut, `${name} : texte coupé`).toEqual([]);
  expect(seen.traces.filter((align) => align !== "left"), `${name} : lignes d'information à gauche`).toEqual([]);
  expect(seen.justified.filter((align) => align !== "justify"), `${name} : textes justifiés`).toEqual([]);
  expect(seen.text, `${name} : aucun code technique`).not.toMatch(/undefined|null|NaN|not-found|Détail serveur|school_admin|sickness|bereavement|\d{4}-\d{2}-\d{2}/);
  await page.setViewportSize(size);
}
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const card = (page: Page, name: string) => page.locator("[data-absence-card]").filter({ hasText: name });

for (const size of [{ width: 320, height: 720 }, { width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  const { width } = size;
  test.describe(`${width}`, () => {
    test.setTimeout(150_000);
    test("Parent : demander pour deux enfants, chevauchement, annuler", async ({ page }) => {
      const base = await seeded();
      await open(page, base, "parent", "vue=parent", size);
      await page.getByLabel("Josué").check({ timeout: 60_000 }); await page.getByLabel("Merveille").check();
      await page.getByLabel("Du", { exact: true }).fill("13012027"); await page.getByLabel("Au", { exact: true }).fill("14012027");
      await page.getByRole("combobox", { name: /^Motif/ }).selectOption({ label: "Maladie" });
      await expect(page.getByText("2 enfants choisis : 2 demandes séparées")).toBeVisible();
      await check(page, `parent-${width}-1-formulaire`);
      await button(page, "Soumettre").click();
      await expect(page.getByText("Fictif Mutombo Merveille a déjà une demande le 13/01/2027")).toBeVisible();
      await page.getByRole("combobox", { name: /^Motif/ }).selectOption({ label: "Autre" });
      await check(page, `parent-${width}-2-erreur`);
      await page.getByLabel("Préciser le motif").fill("mariage dans la famille");
      await page.getByLabel("Du", { exact: true }).fill("18012027"); await page.getByLabel("Au", { exact: true }).fill("19012027");
      await button(page, "Soumettre").click();
      await expect(page.getByText("2 demandes envoyées.")).toBeVisible();
      await card(page, "Espoir").getByRole("button", { name: "Annuler la demande" }).click();
      await check(page, `parent-${width}-3-mes-demandes`);
      await card(page, "Espoir").getByRole("button", { name: "Annuler la demande" }).click();
      await expect(card(page, "Espoir").getByText("Annulée par vous")).toBeVisible();
    });
    test("Parent : messages", async ({ page }) => {
      await open(page, await seeded(), "parent", "vue=messages", size);
      await expect(button(page, "Voir mes demandes").first()).toBeVisible({ timeout: 60_000 });
      await expect(page.getByText("12/01/2027 à 07 h 02")).toBeVisible(); // La même heure que dans « Mes demandes ».
      await expect(page.getByText("voyage")).toHaveCount(0); await expect(page.getByText("interrogations")).toHaveCount(0);
      await check(page, `parent-${width}-4-messages`);
    });
    test("Directeur de discipline : refuser, valider, annuler, enregistrer", async ({ page }) => {
      const base = await seeded();
      await open(page, base, "dd", "vue=discipline", size);
      await expect(page.locator("[data-absence-card]")).toHaveCount(2, { timeout: 60_000 });
      await expect(page.getByText("L'absence est déjà annoncée au parent.")).toBeVisible();
      await check(page, `discipline-${width}-1-en-attente`);
      await card(page, "Espoir").getByRole("button", { name: "Refuser" }).click(); await button(page, "Refuser la demande").click();
      await expect(page.getByText("Écrivez la raison du refus.")).toBeVisible();
      await check(page, `discipline-${width}-2-refus`);
      await button(page, "Retour").click();
      // L'Administrateur répond avant : la première réponse compte.
      await base.save("admin", NOW, { operation: "validate", id: base.last("espoir") });
      await card(page, "Espoir").getByRole("button", { name: "Valider" }).click();
      await expect(page.getByText("a déjà été validée par Mbala Claire, Administrateur")).toBeVisible();
      await check(page, `discipline-${width}-3-deja-repondu`);
      await page.getByRole("tab", { name: "Validées" }).click();
      await card(page, "Naomi").getByRole("button", { name: "Annuler la validation" }).click();
      await expect(page.getByText("L'élève a pointé le 13/01/2027 : il est compté présent ce jour-là.")).toBeVisible();
      await check(page, `discipline-${width}-4-validees`);
      await card(page, "Naomi").getByRole("button", { name: "Annuler la validation" }).click();
      await expect(card(page, "Naomi").getByText("Validation annulée par Kasongo Benoît")).toBeVisible();
      await page.getByRole("tab", { name: "Refusées" }).click();
      await check(page, `discipline-${width}-5-refusees`);
      await button(page, "Enregistrer une absence").click();
      await page.getByLabel("Classe").selectOption(CTEB); await page.getByLabel("Élève").selectOption({ label: "Fictif Banza Ruth" });
      await page.getByLabel("Du", { exact: true }).fill("14012027");
      await page.getByRole("combobox", { name: /^Motif/ }).selectOption({ label: "Rendez-vous médical" });
      await check(page, `discipline-${width}-6-en-personne`);
      await button(page, "Enregistrer").click();
      await expect(page.getByText("Absence enregistrée et validée. Le parent est prévenu.")).toBeVisible();
    });
    test("Administrateur, Directeur des études et Menus", async ({ page }) => {
      const base = await seeded();
      await open(page, base, "admin", "vue=admin", size);
      await expect(page.getByText("Toute l'école. La première réponse compte.")).toBeVisible({ timeout: 60_000 });
      await check(page, `administrateur-${width}`);
      const other = await page.context().newPage();
      await open(other, base, "etudes", "vue=etudes", size);
      await expect(other.getByText("Lecture seule.")).toBeVisible({ timeout: 60_000 });
      await expect(other.getByRole("button", { name: /Valider|Refuser|Annuler|Enregistrer/ })).toHaveCount(0);
      await check(other, `etudes-${width}`);
      await other.getByLabel("États").selectOption({ label: "Refusées" }); await expect(other.locator("[data-absence-card]")).toHaveCount(1);
      const menu = await page.context().newPage();
      await open(menu, base, "dd", "vue=menu", size);
      await expect(menu.locator("[data-menu-tool-badge]")).toHaveText("2", { timeout: 60_000 });
      await check(menu, `menus-${width}`);
    });
    test("Fiche de présence : à part, corrigée après la validation ; PDF sans motif", async ({ page }) => {
      const base = await seeded();
      await open(page, base, "dd", "vue=fiche", size);
      await expect(page.locator('[data-etat-jour="justified"]')).toHaveCount(4, { timeout: 60_000 });
      await button(page, "Voir les demandes").click();
      for (const name of ["Espoir", "Sarah"]) { await card(page, name).getByRole("button", { name: "Valider" }).click(); await expect(card(page, name)).toHaveCount(0); }
      await button(page, "Fermer Absences justifiées").click();
      await expect(page.locator('[data-etat-jour="justified"]')).toHaveCount(7); await expect(page.getByText("attendent votre réponse")).toHaveCount(0);
      await expect(page.locator("[data-presence-totaux] dd")).toHaveText(["13", "1", "7"]);
      await check(page, `fiche-${width}`);
      const box = page.locator("[data-attendance-class] .overflow-x-auto"), left = await page.locator("[data-nom-fige]").first().evaluate((cell) => cell.closest(".overflow-x-auto")!.getBoundingClientRect().left);
      await box.evaluate((el) => { el.scrollLeft = 260; });
      if (width < 640) { expect(Math.abs((await page.locator("[data-nom-fige]").first().boundingBox())!.x - left)).toBeLessThanOrEqual(2); await check(page, `fiche-${width}-glissee`); }
      await page.getByRole("button", { name: "PDF" }).first().click();
      await expect(page.locator("[data-pdf-download]")).toHaveAttribute("href", /^blob:/, { timeout: 90_000 });
      if (width === 1440) {
        const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await (await fetch(document.querySelector<HTMLAnchorElement>("[data-pdf-download]")!.href)).arrayBuffer())));
        const pdf = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, standardFontDataUrl: `${resolve("node_modules/pdfjs-dist/standard_fonts")}/` }).promise;
        let text = "";
        for (let number = 1; number <= pdf.numPages; number += 1) {
          const sheet = await pdf.getPage(number), viewport = sheet.getViewport({ scale: 1.5 }), canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
          text += (await sheet.getTextContent()).items.map((item) => ("str" in item ? item.str : "")).join(" ");
          await sheet.render({ canvasContext: canvas.getContext("2d") as never, viewport, canvas: canvas as never }).promise;
          await writeFile(join(OUT, `fiche-pdf-page-${number}.png`), canvas.toBuffer("image/png"));
        }
        expect(text).toContain("justifi"); expect(text).not.toMatch(/Maladie|Deuil|voyage|Motif/);
      }
      await expect(page.getByText(/Maladie|Deuil|voyage/)).toHaveCount(0);
    });
    test("Enseignant : étiquette sans motif", async ({ page }) => {
      const base = await seeded();
      await base.save("dd", NOW, { operation: "validate", id: base.last("espoir") });
      await open(page, base, "prof", "vue=prof", size);
      await expect(page.locator("[data-absence-du-jour]")).toHaveCount(1, { timeout: 60_000 });
      await expect(page.getByText(/Maladie|Motif/)).toHaveCount(0);
      await check(page, `enseignant-${width}`);
    });
  });
}
