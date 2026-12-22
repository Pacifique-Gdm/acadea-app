import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { isEmulatorSharedModuleRequest } from "./emulatorRequestRouting";

export const origin = process.env.ACADEA_E2E_BASE_URL === "http://127.0.0.1:4187" ? "http://127.0.0.1:4187" : "http://127.0.0.1:4173";
export function guard() {
  if (process.env.ACADEA_E2E_LOCAL_EMULATORS !== "YES" || process.env.VITE_FIREBASE_PROJECT_ID !== "demo-acadea"
    || process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099"
    || process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080"
    || process.env.FIREBASE_STORAGE_EMULATOR_HOST !== "127.0.0.1:9199"
    || process.env.ACADEA_E2E_BASE_URL !== origin
    || process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    throw new Error("Recette exclusivement locale demo-acadea, sans identifiants distants.");
  }
}
export type Handler = (req: unknown, res: unknown) => Promise<unknown>;
export async function invoke(handler: Handler, authorization: string, body: unknown, method = "POST") {
  let status = 200, payload: Record<string, unknown> = {};
  await handler({ method, headers: { authorization }, body }, {
    set statusCode(value: number) { status = value; },
    status(value: number) { status = value; return this; },
    setHeader() {},
    end(value: string) { payload = JSON.parse(value); },
    json(value: Record<string, unknown>) { payload = value; return this; },
  });
  return { status, payload };
}
const SECTION_ACCESS_ROLES = ["teacher", "study_director", "discipline_director", "pedagogical_advisor", "orientation_advisor"];
export function fixture() {
  guard();
  const tag = "e2e-recipe-" + randomUUID().slice(0, 8);
  const app = initializeApp({ projectId: "demo-acadea", storageBucket: "demo-acadea.firebasestorage.app" });
  const db = getFirestore(app), auth = getAuth(app);
  const school = tag + "-school", other = tag + "-other", year = tag + "-year";
  const accounts: Record<string, { uid: string; email: string; password: string }> = {};
  const paths: string[] = [];
  async function put(path: string, value: Record<string, unknown>) {
    guard();
    expect((await db.doc(path).get()).exists).toBe(false);
    paths.push(path);
    await db.doc(path).create({ ...value, fixtureId: tag });
  }
  async function seed(roles: string[]) {
    for (const id of [school, other]) {
      await put("schools/" + id, { id, name: id === school ? "École recette locale" : "École témoin locale",
        status: "active", currency: "CDF", activeSchoolYearId: id === school ? year : tag + "-other-year",
        schoolOptions: ["Sciences", "Littéraire"], schoolType: "Secondaire uniquement", educationLevels: ["Secondaire"],
        subscriptionStatus: "active", subscriptionPlan: "premium", createdAt: new Date().toISOString() });
      const y = id === school ? year : tag + "-other-year";
      await put("schoolYears/" + y, { id: y, schoolId: id, name: "2026-2027", status: "active", currency: "CDF",
        startsAt: "2026-09-01", endsAt: "2027-07-31" });
    }
    for (const role of roles) {
      const uid = tag + "-" + role;
      accounts[role] = { uid, email: uid + "@example.invalid", password: "LocalOnly-" + randomUUID() + "!" };
      await auth.createUser(accounts[role]);
      await auth.setCustomUserClaims(uid, { role, ...(role === "super_admin" ? {} : { schoolId: school }) });
      await put("users/" + uid, { id: uid, role, schoolId: role === "super_admin" ? "" : school, name: "Compte fictif " + role,
        email: accounts[role].email, status: "active", active: true, activeSchoolYearId: year,
        // 13/12/2026 (accord de Pacifique) : un rôle à sections a au moins une section ; l'école d'essai est
        // « Secondaire uniquement », donc cette section = toute l'école (accès identique à avant).
        ...(SECTION_ACCESS_ROLES.includes(role) ? { sectionIds: ["Secondaire"], section: "Secondaire" } : {}) });
    }
  }
  async function token(role: string) {
    guard();
    const { email, password } = accounts[role];
    const response = await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=local-only", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    if (!response.ok) throw new Error("Connexion émulateur refusée : " + response.status);
    return "Bearer " + (await response.json()).idToken;
  }
  async function session(browser: Browser, role: string, handlers: Record<string, Handler>, transport = { dropNextWriteResponse: false }, prepareContext?: (context: BrowserContext) => Promise<void>) {
    const context = await browser.newContext({ baseURL: origin, viewport: { width: 1440, height: 1000 }, serviceWorkers: "block" });
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (!["127.0.0.1", "localhost"].includes(url.hostname)) return route.abort("blockedbyclient");
      // Vite serves shared frontend calculation modules from /api/_lib/.
      // These GET script loads are not API calls; intercepting them as handlers
      // returns a false 404 and prevents React (including /login) from mounting.
      const sharedModule = isEmulatorSharedModuleRequest(request.method(), request.resourceType(), url.pathname);
      if (!url.pathname.startsWith("/api/") || sharedModule) return route.continue();
      const handler = handlers[url.pathname];
      if (!handler) return route.fulfill({ status: 404, body: "{}" });
      const result = await invoke(handler, request.headers().authorization || "", request.postData() ? request.postDataJSON() : {}, request.method());
      if (transport.dropNextWriteResponse && result.status === 200 && request.postDataJSON()?.action === "create-cash-inflow") {
        transport.dropNextWriteResponse = false;
        return route.abort("connectionreset");
      }
      return route.fulfill({ status: result.status, contentType: "application/json", body: JSON.stringify(result.payload) });
    });
    if (prepareContext) await prepareContext(context);
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    // Capture only the unauthenticated bootstrap: no fixture credentials or tokens.
    const bootstrapErrors: string[] = [];
    const bootstrapResponses: { path: string; status: number }[] = [];
    const onPageError = (error: Error) => bootstrapErrors.push(error.message);
    const onResponse = (response: import("@playwright/test").Response) => {
      const url = new URL(response.url());
      if (url.origin === origin && response.status() >= 400) {
        bootstrapResponses.push({ path: url.pathname, status: response.status() });
      }
    };
    page.on("pageerror", onPageError);
    page.on("response", onResponse);
    try {
      await page.goto("/login");
      await expect(page.getByPlaceholder("email@ecole.com")).toBeVisible({ timeout: 20_000 });
    } catch (error) {
      // The line reporter does not persist in-memory attachments for artifact upload.
      const jsonPath = test.info().outputPath("login-bootstrap.json");
      const htmlPath = test.info().outputPath("login-bootstrap.html");
      await writeFile(jsonPath, JSON.stringify({ url: page.url(), errors: bootstrapErrors, responses: bootstrapResponses }));
      await writeFile(htmlPath, await page.content());
      await test.info().attach("login-bootstrap.json", { path: jsonPath, contentType: "application/json" });
      await test.info().attach("login-bootstrap.html", { path: htmlPath, contentType: "text/html" });
      await context.close();
      throw error;
    } finally {
      page.off("pageerror", onPageError);
      page.off("response", onResponse);
    }
    await page.getByPlaceholder("email@ecole.com").fill(accounts[role].email);
    await page.getByPlaceholder("Votre mot de passe").fill(accounts[role].password);
    await page.getByRole("button", { name: "Se connecter", exact: true }).click();
    await expect(page).not.toHaveURL(/\/login/, { timeout: 40_000 });
    return { page, context };
  }
  async function cleanup() {
    guard();
    for (const collection of await db.listCollections()) {
      for (const row of (await collection.get()).docs) {
        const data = row.data();
        const limiterOwned = collection.id === "_rateLimits" && typeof data.action === "string"
          && Object.values(accounts).some(account => data.actorIdHash === createHash("sha256").update([account.uid, "actor", data.action].join("\u001f")).digest("hex"));
        if (data.fixtureId === tag || [school, other].includes(data.schoolId) || limiterOwned) await row.ref.delete();
      }
    }
    for (const path of paths) expect((await db.doc(path).get()).exists).toBe(false);
    for (const account of Object.values(accounts)) {
      const record = await auth.getUser(account.uid);
      expect(record.email).toBe(account.email);
      await auth.deleteUser(account.uid);
      await expect(auth.getUser(account.uid)).rejects.toMatchObject({ code: "auth/user-not-found" });
    }
    expect((await getStorage(app).bucket().getFiles({ prefix: tag }))[0]).toHaveLength(0);
    for (const collection of await db.listCollections()) {
      expect((await collection.where("fixtureId", "==", tag).get()).empty).toBe(true);
      expect((await collection.where("schoolId", "==", school).get()).empty).toBe(true);
      expect((await collection.where("schoolId", "==", other).get()).empty).toBe(true);
    }
    await deleteApp(app);
  }
  return { tag, app, db, auth, school, other, year, accounts, put, seed, token, session, cleanup };
}
export async function students(page: Page) {
  await page.getByRole("button", { name: "Élèves", exact: true }).last().click();
  await expect(page.getByRole("button", { name: "Ajouter", exact: true })).toBeVisible();
}

