import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createAvailabilityRequest, listAvailabilityRequests, reviewAvailabilityRequest } from "../api/_lib/teacherAvailabilityRequests.js";

// 25/12/2026 (Pacifique) : indisponibilité « Chaque semaine » ou « Une seule date ». Les écrans réels parlent au VRAI code du
// serveur, sur une base en mémoire fictive.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/indisponibilite";
type Row = Record<string, unknown>;
const TUESDAY = (() => { const day = new Date(Date.now() + 7 * 86_400_000); while (day.getUTCDay() !== 2) day.setUTCDate(day.getUTCDate() + 1); return day.toISOString().slice(0, 10); })();
const later = (days: number) => new Date(Date.parse(`${TUESDAY}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const french = (date: string) => date.split("-").reverse().join("/");

function fakeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed));
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/")[1], data: () => rows.get(path) });
  const query = (name: string, filters: [string, unknown][]): Row => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
    get: async () => ({ docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap) }),
    doc: (id: string) => ({ path: `${name}/${id}`, get: async () => snap(`${name}/${id}`) }),
  });
  const set = (ref: { path: string }, data: Row) => { rows.set(ref.path, data); };
  const transaction = { get: (target: { get: () => unknown }) => target.get(), set, create: set, update: (ref: { path: string }, data: Row) => set(ref, { ...rows.get(ref.path), ...data }) };
  return { rows, collection: (name: string) => query(name, []), runTransaction: (run: (t: unknown) => unknown) => run(transaction) };
}
const year = { schoolId: "s", schoolYearId: "y" };
const teacher = { uid: "u", role: "teacher", schoolId: "s" }, director = { uid: "d", role: "study_director", schoolId: "s" };
const demand = (id: string, extra: Row) => ({ id, ...year, teacherId: "t", userId: "u", createdBy: "u", requestType: "TIME_RANGE", startTime: "10:00", endTime: "12:00", recurrence: "SINGLE_DATE", reason: "Rendez-vous médical", status: "PENDING", createdAt: new Date().toISOString(), ...extra });
async function seeded() {
  const db = fakeDb({
    "schools/s": { timeZone: "Africa/Kinshasa", educationLevels: ["Primaire"] }, "schoolYears/y": { id: "y", schoolId: "s", status: "active" },
    "teachers/t": { ...year, userId: "u", status: "active" }, "users/u": { schoolId: "s", role: "teacher", name: "Kabeya Mwamba Luc", sectionIds: ["Primaire"] }, "users/d": { schoolId: "s", role: "study_director", name: "Kasongo Marie", sectionIds: ["Primaire"] },
  });
  const add = async (request: Row, action?: string, reviewComment = "") => {
    await createAvailabilityRequest({ db, caller: teacher, request } as never);
    if (action) await reviewAvailabilityRequest({ db, caller: director, requestId: request.id, action, reviewComment } as never);
  };
  await add(demand("valide", { requestedDate: TUESDAY }), "APPROVE");
  const wholeDay: Row = demand("semaine", { requestedDate: later(6), recurrence: "WEEKLY", requestType: "FULL_DAY", reason: "Cours à l’université" });
  delete wholeDay.startTime; delete wholeDay.endTime;
  await add(wholeDay, "APPROVE");
  await add(demand("refus", { requestedDate: later(1), startTime: "08:00", endTime: "09:00" }), "REJECT", "Examen ce jour-là.");
  await add(demand("attente", { requestedDate: later(7) }));
  await add(demand("attente-semaine", { requestedDate: later(14), recurrence: "WEEKLY", reason: "Cours à l’université" }));
  return db;
}
/** Les vrais fichiers sont gardés ; seuls le jeton de connexion et l'écoute de la base sont remplacés. */
async function connect(page: Page, db: ReturnType<typeof fakeDb>) {
  const patch = (file: string, change: (body: string) => string) => page.route((url) => url.pathname.endsWith(file), async (route) => { const response = await route.fetch(); await route.fulfill({ response, body: change(await response.text()) }); });
  const token = (body: string) => body.replace(/await getCurrentFirebaseIdToken\(\)/g, '"essai"').replace(/if \(!db \|\|/g, "if (");
  await patch("/src/services/teacherAvailabilityRequests.ts", token);
  await patch("/src/modules/teacher/teacherAvailabilityRequestService.ts", (body) => `${token(body).replace("function subscribeToOwnAvailabilityRequests(", "function subscribeServeur(")}
export function subscribeToOwnAvailabilityRequests(input) { let on = true; const read = async () => { const list = await (await fetch("/__demandes")).json(); if (on) { input.onData(list); setTimeout(read, 300); } }; void read(); return () => { on = false; }; }`);
  await page.route("**/__demandes", (route) => route.fulfill({ json: [...db.rows].filter(([key]) => key.startsWith("teacherAvailabilityRequests/")).map(([, value]) => value).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))) }));
  await page.route("**/api/manage-teacher-availability-request**", async (route) => {
    try {
      if (route.request().method() === "GET") return await route.fulfill({ json: { requests: await listAvailabilityRequests({ db, caller: director, schoolYearId: "y" } as never) } });
      const body = route.request().postDataJSON() as Row;
      const request = body.action === "CREATE" ? await createAvailabilityRequest({ db, caller: teacher, request: body.request } as never) : await reviewAvailabilityRequest({ db, caller: director, ...body } as never);
      return await route.fulfill({ json: { request } });
    } catch (error) { const failure = error as { status?: number; message: string }; return await route.fulfill({ status: failure.status ?? 500, json: { error: failure.message } }); }
  });
}
/** Avec la police plus large de GitHub, les deux choix peuvent ne pas tenir au téléphone : la barre commune défile alors (règle maison)
 * et n'est pas mesurée. Avec la police d'Android, ils tiennent à égalité (mesuré le 25/12/2026, à 320 et 390).
 * Rien ne dépasse, les paires de boutons sont 50/50 sur une ligne, aucun code technique. */
async function check(page: Page, name: string) {
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
  const seen = await page.evaluate(() => {
    const visible = [...document.querySelectorAll<HTMLElement>("[role=dialog] *")].filter((el) => el.offsetParent && el.getBoundingClientRect().width > 0);
    const pairs = [...document.querySelectorAll("[data-button-bar]:not([role=radiogroup][data-more*=t])")].map((bar) => [...bar.children].map((el) => el.getBoundingClientRect())).filter((items) => items.length === 2);
    return { page: document.documentElement.scrollWidth - window.innerWidth, outside: visible.filter((el) => !el.closest("[role=radiogroup][data-more*=t]")).filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1 || (el.matches("[role=radio]") && el.scrollWidth > el.clientWidth)).map((el) => el.outerHTML.slice(0, 90)),
      pairs: pairs.map(([left, right]) => ({ width: Math.abs(left!.width - right!.width), row: Math.abs(left!.top - right!.top), height: Math.abs(left!.height - right!.height) })), text: document.body.innerText };
  });
  expect(seen.page, name).toBeLessThanOrEqual(0);
  expect(seen.outside, name).toEqual([]);
  for (const pair of seen.pairs) for (const gap of [pair.width, pair.row, pair.height]) expect(gap, `${name} : boutons 50/50 sur une ligne`).toBeLessThanOrEqual(2);
  expect(seen.text, `${name} : aucun code technique`).not.toMatch(/undefined|null|NaN|WEEKLY|SINGLE_DATE|PENDING|APPROVED|FULL_DAY|study_director|\d{4}-\d{2}-\d{2}/);
}
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

for (const [width, height] of [[320, 720], [390, 844], [1440, 900]] as const) for (const theme of width === 390 ? ["clair"] as const : ["clair", "sombre"] as const) {
  test(`Enseignant, ${width}, ${theme}`, async ({ page }) => {
    test.setTimeout(90_000);
    await mkdir(OUT, { recursive: true });
    const db = await seeded(), name = `enseignant-${width}-${theme}`;
    await page.setViewportSize({ width, height });
    await connect(page, db);
    await page.goto(`/e2e/fixtures/indisponibilite.html?ecran=enseignant&theme=${theme}`);
    await expect(page.locator("[data-availability-request]")).toHaveCount(5, { timeout: 60_000 });
    await expect(page.getByText("Vous n’êtes pas attendu à : 10:00, 6e A et 11:00, 5e B. Vos autres cours restent normaux.")).toBeVisible();
    await expect(page.getByText(/^Validée par Kasongo Marie, Directeur des études, le /).first()).toBeAttached();
    await expect(page.getByText("Réponse : Examen ce jour-là.")).toBeAttached();
    await check(page, `${name}-1-demandes`);
    await page.locator('[data-availability-request="REJECTED"]').scrollIntoViewIfNeeded();
    await check(page, `${name}-2-demandes-suite`);
    await button(page, "Nouvelle demande").click();
    await button(page, "Envoyer").click();
    await expect(page.getByText("Choisissez « Chaque semaine » ou « Une seule date ».")).toBeVisible();
    await page.getByRole("radio", { name: "Chaque semaine" }).click();
    await page.getByLabel("Date", { exact: true }).fill(later(21));
    await expect(page.getByText("Chaque mardi, journée complète. Sert à construire l’horaire ; l’horaire publié ne change pas.")).toBeVisible();
    await check(page, `${name}-3-chaque-semaine`);
    await page.getByRole("radio", { name: "Une seule date" }).click();
    await page.getByLabel("Type d’indisponibilité").selectOption("TIME_RANGE");
    await page.getByLabel("Heure de début").fill("10:00");
    await page.getByLabel("Heure de fin").fill("12:00");
    await page.getByLabel("Motif").fill("Mariage de ma sœur");
    await expect(page.getByText(/^Si la demande est validée, vous n’êtes pas attendu à 2 cours : 10:00, 6e A et 11:00, 5e B\./)).toBeVisible();
    await check(page, `${name}-4-une-seule-date`);
    await button(page, "Envoyer").scrollIntoViewIfNeeded();
    await check(page, `${name}-5-envoyer`);
    await button(page, "Envoyer").click();
    await expect(page.locator("[data-availability-request]")).toHaveCount(6);
    expect([...db.rows.values()].find((row) => row.reason === "Mariage de ma sœur")).toMatchObject({ recurrence: "SINGLE_DATE", requestedDate: later(21), startTime: "10:00", endTime: "12:00", status: "PENDING" });
  });
  test(`Directeur des études, ${width}, ${theme}`, async ({ page }) => {
    test.setTimeout(90_000);
    await mkdir(OUT, { recursive: true });
    const db = await seeded(), name = `etudes-${width}-${theme}`;
    page.on("dialog", (dialog) => void dialog.accept());
    await page.setViewportSize({ width, height });
    await connect(page, db);
    await page.goto(`/e2e/fixtures/indisponibilite.html?ecran=etudes&theme=${theme}`);
    const cards = page.locator("[data-availability-request]");
    await expect(cards).toHaveCount(2, { timeout: 60_000 });
    // Les cours touchés se voient sans ouvrir la carte.
    await expect(page.getByText("2 classes à remplacer ce jour-là")).toBeVisible();
    await expect(cards.filter({ hasText: "Une seule date" }).getByText("10:00 · 6e A")).toBeVisible();
    await check(page, `${name}-0-cartes`);
    await cards.filter({ hasText: "Chaque semaine" }).getByRole("button").first().click();
    await expect(page.getByText(/^Attention : 2 cours sont déjà placés à ces heures\./)).toBeVisible();
    await button(page, "Valider").click();
    await expect(page.getByText("Impossible de valider : 2 cours sont placés à ces heures (6e A à 10 h, 5e B à 11 h). Déplacez-les d’abord dans l’horaire, ou refusez la demande.")).toBeVisible();
    expect(db.rows.get("teacherAvailabilityRequests/attente-semaine")).toMatchObject({ status: "PENDING" });
    await check(page, `${name}-1-chaque-semaine`);
    await cards.filter({ hasText: "Une seule date" }).getByRole("button").first().click();
    await button(page, "Refuser").click();
    await expect(page.getByText(/motif du refus est obligatoire/)).toBeVisible();
    await check(page, `${name}-2-une-seule-date`);
    const weeklyBefore = [...db.rows.keys()].filter((key) => key.startsWith("teacherAvailabilities/")).length;
    await button(page, "Valider").click();
    await expect(cards).toHaveCount(1);
    expect(db.rows.get("teacherAvailabilityRequests/attente")).toMatchObject({ status: "APPROVED", reviewedByName: "Kasongo Marie" });
    expect([...db.rows.keys()].filter((key) => key.startsWith("teacherAvailabilities/"))).toHaveLength(weeklyBefore);
    await page.getByLabel("Demandes à afficher").selectOption({ label: "Validées" });
    await expect(page.getByText(`Une seule date · mardi ${french(later(7))}`)).toBeVisible();
    await expect(page.getByText(/^Validée par Kasongo Marie, Directeur des études, le /).first()).toBeVisible();
    await check(page, `${name}-3-validees`);
  });
}
