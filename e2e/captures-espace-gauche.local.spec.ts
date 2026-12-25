import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { Timestamp } from "firebase-admin/firestore";
import { expect, test, type Browser, type BrowserContext } from "@playwright/test";
import manageCoordination from "../api/manage-coordination.js";
import manageFinancial from "../api/manage-financial-transaction.js";
import manageSchool from "../api/manage-school.js";
import manageTeacherGrading from "../api/manage-teacher-grading.js";
import messageRecipients from "../api/message-recipients.js";
import coordinationRecipients from "../api/coordination-message-recipients.js";
import provision from "../api/provision-school-account.js";
import sendParentMessage from "../api/send-parent-message.js";
import sendSchoolMessage from "../api/send-school-message.js";
import { fixture, invoke, origin, type Handler } from "./support/emulatorRecipe";
import { parcourirRangees } from "./support/parcoursRangees.mjs";

// Espace entre la colonne des onglets et le cadre (demande de Pacifique, 24/12/2026) : 32 px partout sur ordinateur.
// Pour chaque rôle, l'essai ouvre les onglets, puis tout ce qui s'ouvre depuis eux (tiroirs, fenêtres, sous-fenêtres),
// et mesure à 1280, 1366, 1440 et 1920 px, en clair et en sombre. Émulateurs et données fictives uniquement.
// Les rôles avancent par cinq en même temps ; chaque rôle a son essai et son fichier espace-<rôle>.json.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/espace-gauche";
// Deux mesures avec le même parcours : « telephone » (rangées de boutons et de filtres) ou « espace » (ordinateur, reprise le 25/12).
const PHONE = (process.env.ACADEA_RECENSEMENT_MESURE || "espace") === "telephone";
const BUDGET = Number(process.env.ACADEA_RECENSEMENT_MS || 620_000);
const now = "2026-12-24T07:00:00.000Z", today = "2026-12-24";
const ALL_SECTIONS = ["Maternelle", "Primaire", "CTEB", "Secondaire"];

// « complet » : les 15 rôles ; « complement » : ce qui n'a pas fini au premier passage (40 minutes au plus par contrôle).
const PASSAGE: string = process.env.ACADEA_RECENSEMENT_PASSAGE || "complet";
/** Deuxième passage (25/12/2026) : rôle manqué et onglets non finis au premier. Vide = tous les onglets. */
const COMPLEMENT: Record<string, string> = { "conseiller-orientation": "", "directrice-maternelle": "", "administrateur": "Accueil", "coordination": "Accueil", "directeur-etudes": "Accueil", "prefet": "Enseignants,Accueil" };

type Fixture = ReturnType<typeof fixture>;
const ROLES: Record<string, { role: string; extra?: Record<string, unknown> }> = {
  "super-admin": { role: "super_admin" },
  "coordination": { role: "coordination_admin" },
  "sous-coordination": { role: "sub_coordination_admin" },
  "administrateur": { role: "school_admin" },
  "secretaire": { role: "secretary" },
  "caissier": { role: "cashier" },
  "directeur-etudes": { role: "study_director", extra: { studyFunction: "director_of_studies", sectionIds: ALL_SECTIONS, section: "Maternelle" } },
  "prefet": { role: "study_director", extra: { studyFunction: "prefect_of_studies", sectionIds: ["CTEB", "Secondaire"], section: "CTEB" } },
  "directeur-primaire": { role: "study_director", extra: { studyFunction: "primary_director", sectionIds: ["Maternelle", "Primaire"], section: "Maternelle" } },
  "directrice-maternelle": { role: "study_director", extra: { studyFunction: "nursery_director", sectionIds: ["Maternelle"], section: "Maternelle" } },
  "conseiller-pedagogique": { role: "pedagogical_advisor", extra: { sectionIds: ALL_SECTIONS, section: "Maternelle" } },
  "conseiller-orientation": { role: "orientation_advisor", extra: { sectionIds: ["Secondaire"], section: "Secondaire" } },
  "directeur-discipline": { role: "discipline_director", extra: { sectionIds: ALL_SECTIONS, section: "Maternelle" } },
  "enseignant": { role: "teacher", extra: { sectionIds: ["Secondaire"], section: "Secondaire" } },
  "parent": { role: "parent" },
};

async function seed(f: Fixture) {
  await f.seed([]);
  const u = (key: string) => `${f.tag}-${key}`;
  const base = { schoolId: f.school, schoolYearId: f.year };
  const stamp = { createdAt: now, updatedAt: now, createdBy: "fixture", updatedBy: "fixture" };
  const coord = u("coord"), sub = u("sub"), parentId = u("fiche-parent"), oldYear = u("ancienne-annee");
  await f.db.doc(`schools/${f.school}`).update({ schoolType: "Mixte", educationLevels: ALL_SECTIONS, activeCoordinationId: coord, address: "Adresse fictive", phone: "+243000000000", email: "ecole@example.invalid", mainAdminId: u("administrateur"), aiAssistant: { enabled: true, monthlyLimit: 100, monthlyUsage: 0 } });
  await f.put(`schoolYears/${oldYear}`, { id: oldYear, schoolId: f.school, name: "2025-2026", status: "archived", currency: "CDF", startsAt: "2025-09-01", endsAt: "2026-07-31" });
  await f.put(`coordinations/${coord}`, { id: coord, name: "Coordination fictive", code: "CF", status: "active", principalCoordinatorUserId: u("coordination"), coordinatorUserId: u("coordination"), ...stamp });
  await f.put(`coordinationSchools/${coord}__${f.school}`, { id: `${coord}__${f.school}`, coordinationId: coord, schoolId: f.school, active: true });
  await f.put(`subCoordinations/${sub}`, { id: sub, circumscription: "Zone fictive", coordinationId: coord, coordinatorUserId: u("sous-coordination"), status: "active", active: true, ...stamp });
  await f.put(`subCoordinationSchools/${sub}__${f.school}`, { id: `${sub}__${f.school}`, subCoordinationId: sub, coordinationId: coord, schoolId: f.school, active: true });
  for (const [key, { role, extra }] of Object.entries(ROLES)) {
    const uid = u(key), scope = role === "super_admin" ? { role } : role === "coordination_admin" ? { role, coordinationId: coord }
      : role === "sub_coordination_admin" ? { role, coordinationId: coord, subCoordinationId: sub } : role === "parent" ? { role, schoolId: f.school, parentId } : { role, schoolId: f.school };
    f.accounts[key] = { uid, email: `${uid}@example.invalid`, password: `LocalOnly-${f.tag}-${key}!` };
    await f.auth.createUser(f.accounts[key]);
    await f.auth.setCustomUserClaims(uid, scope);
    await f.put(`users/${uid}`, { id: uid, ...scope, ...extra, name: `Compte fictif ${key}`, lastName: "Fictif", firstName: key, gender: "M", email: f.accounts[key].email, phone: "+243000000000", status: "active", active: true,
      ...(role.includes("super") || role.includes("coordination") ? {} : { activeSchoolYearId: f.year }), createdAt: now });
  }
  const classes = [["m", "Maternelle 1", "Maternelle"], ["p", "1ère Primaire", "Primaire"], ["c", "7ème CTEB", "CTEB"], ["h", "1ère Humanité", "Secondaire"]] as const;
  const teacherId = u("fiche-enseignant");
  await f.put(`teachers/${teacherId}`, { ...base, id: teacherId, userId: u("enseignant"), fullName: "Compte fictif enseignant", status: "active", active: true, sectionIds: ["Secondaire"], ...stamp });
  for (const [key, label, start, end, order] of [["p8", "Première", "08:00", "09:00", 1], ["p9", "Deuxième", "09:00", "10:00", 2]] as const)
    await f.put(`schedulePeriods/${u(key)}`, { ...base, id: u(key), label, startTime: start, endTime: end, order, type: "course", active: true, ...stamp });
  const metadata = { algorithm: "deterministic-backtracking", exploredBranches: 1, durationMs: 1, maxSameAssignmentPeriodsPerDay: 2 };
  await f.put(`timetables/${u("horaire")}`, { ...base, id: u("horaire"), version: 1, status: "PUBLISHED", activeDraft: false, activePublished: true, persistenceState: "COMPLETE", generationMetadata: metadata, publishedAt: now, ...stamp });
  for (const [key, name, section] of classes) {
    const option = section === "Secondaire" ? { option: "Sciences" } : {}, classId = u(`classe-${key}`), subjectId = u(`cours-${key}`), assignmentId = u(`affectation-${key}`);
    await f.put(`classes/${classId}`, { ...base, id: classId, name, section, ...option, active: true, ...stamp });
    await f.put(`subjects/${subjectId}`, { ...base, id: subjectId, name: `Cours ${key}`, active: true, ...stamp });
    await f.put(`pedagogicalAssignments/${assignmentId}`, { ...base, id: assignmentId, teacherId, subjectId, classId, weeklyPeriods: 1, blockSize: 1, active: true, ...stamp });
    await f.put(`timetableEntries/${u(`case-${key}`)}`, { ...base, id: u(`case-${key}`), scheduleId: u("horaire"), assignmentId, teacherId, classId, subjectId, dayOfWeek: "monday", periodId: u("p8"), roomId: null, active: true, ...stamp });
    for (const index of [1, 2]) {
      const id = u(`eleve-${key}${index}`);
      await f.put(`students/${id}`, { ...base, id, ...(key === "h" && index === 1 ? { parentId } : {}), matricule: `ESSAI-${key}${index}`, nom: `Eleve${key}${index}`, postnom: "Fictif", prenom: "Essai", sexe: index === 1 ? "F" : "M", birthDate: "2012-04-05", address: "Adresse fictive", phone: "", className: name, classId, section, ...option,
        status: "ACTIVE", searchArchived: false, sortName: `eleve${key}${index} fictif essai`, createdAt: now });
    }
  }
  await f.put(`classTitulars/${u("titulaire")}`, { ...base, id: u("titulaire"), classId: u("classe-h"), teacherId, assignmentId: u("affectation-h"), active: true, ...stamp });
  await f.put(`parents/${parentId}`, { ...base, id: parentId, userId: u("parent"), fullName: "Parent fictif", name: "Parent fictif", lastName: "Fictif", firstName: "Parent", phone: "+243000000000", email: f.accounts.parent.email, studentIds: [u("eleve-h1")], active: true, createdAt: now });
  await f.put(`feeTypes/${u("frais")}`, { ...base, id: u("frais"), name: "Minerval", amount: 1000, currency: "CDF", active: true, createdAt: now });
  await f.put(`payments/${u("paiement")}`, { ...base, id: u("paiement"), studentId: u("eleve-h1"), parentId, feeTypeId: u("frais"), feeName: "Minerval", amount: 400, currency: "CDF", paidAt: today, createdAt: now, cashierName: "Compte fictif caissier", createdBy: u("caissier"), receiptNumber: "E2E-1" });
  await f.put(`expenses/${u("depense")}`, { ...base, id: u("depense"), amount: 50, currency: "CDF", category: "Fournitures", description: "Dépense fictive", spentAt: today, createdAt: now, cashierName: "Compte fictif caissier", createdBy: u("caissier") });
  await f.put(`disciplineSanctions/${u("sanction")}`, { ...base, id: u("sanction"), studentId: u("eleve-h1"), studentName: "Eleveh1 Fictif Essai", classId: u("classe-h"), className: "1ère Humanité", section: "Secondaire", reason: "Fictif", description: "Fictif", sanctionType: "Avertissement", duration: 2, startDate: today, expectedEndDate: "2026-12-30", status: "active", recurrenceNumber: 1, createdBy: u("directeur-discipline"), createdByName: "Compte fictif", createdAt: now });
  await f.put(`valves/${u("valve")}`, { ...base, id: u("valve"), title: "Communiqué fictif", kind: "communique", visibility: "all_parents", audienceAll: true, audienceParentIds: [], body: "Texte fictif", attachments: [], authorId: u("administrateur"), authorName: "Compte fictif", createdAt: now });
  await f.put(`studentMedicalRecords/${u("eleve-h1")}`, { ...base, id: u("eleve-h1"), studentId: u("eleve-h1"), bloodGroup: "O", allergies: "", chronicDiseases: "", currentTreatments: "", disabilityOrSpecialNeed: "", vaccinations: "", medicalObservations: "", emergencyContactName: "", emergencyContactPhone: "", emergencyContactRelationship: "", attendingPhysician: "", physicianPhone: "", referenceHealthCenter: "", ...stamp });
  await f.put(`correspondences/${u("courrier")}`, { ...base, id: u("courrier"), referenceNumber: "001", direction: "incoming", status: "received", date: today, subject: "Courrier fictif", sender: "Expéditeur fictif", recipient: "École", content: "Texte fictif", ...stamp });
  await f.put(`secretaryReports/${u("rapport")}`, { ...base, id: u("rapport"), reportNumber: "R-001", type: "meeting_minutes", title: "Rapport fictif", documentDate: today, startTime: "08:00", endTime: "09:00", status: "draft", structuredContent: {}, authorId: u("secretaire"), authorName: "Compte fictif secretaire", ...stamp });
  await f.put(`classVisits/${u("visite")}`, { ...base, id: u("visite"), classId: u("classe-h"), className: "1ère Humanité", section: "Secondaire", teacherId, teacherName: "Compte fictif enseignant", teacherUserId: u("enseignant"), subjectId: u("cours-h"), subjectName: "Cours h", visitDate: today, strengths: "Fictif", improvements: "", advice: "", nextVisitDate: "", authorId: u("conseiller-pedagogique"), authorName: "Compte fictif", authorRole: "pedagogical_advisor", sentAt: now, ...stamp });
  await f.put(`orientationNotes/${u("note")}`, { ...base, id: u("note"), studentId: u("eleve-h1"), studentName: "Eleveh1 Fictif Essai", className: "1ère Humanité", section: "Secondaire", noteDate: today, kind: "interview", content: "Note fictive", text: "Note fictive", authorId: u("conseiller-orientation"), authorName: "Compte fictif", authorRole: "orientation_advisor", ...stamp });
  await f.put(`biometricTerminals/${u("terminal")}`, { id: u("terminal"), terminalId: u("terminal"), schoolId: f.school, name: "Entrée fictive", brand: "Essai", model: "E1", serialNumber: `SN-${f.tag}`, location: "Entrée fictive", notes: "", status: "connected", lastSyncAt: now, verificationRule: "card_or_fingerprint", createdAt: now, updatedAt: now });
  const day = Timestamp.fromDate(new Date(`${today}T00:00:00Z`));
  await f.put(`schoolCalendars/${f.year}`, { ...base, status: "draft", ...stamp });
  await f.put(`schoolCalendars/${f.year}/events/${u("conge")}`, { ...base, id: u("conge"), title: "Congé fictif", kind: "holiday", startsAt: day, endsAt: day, origin: "local", sectionIds: ALL_SECTIONS });
  await f.put(`personnelProfiles/${u("service")}`, { schoolId: f.school, id: u("service"), personnelId: u("service"), kind: "service", name: "Agent fictif", lastName: "Agent", firstName: "Fictif", phone: "", jobTitle: "Gardien", matricule: "PER-1", gender: "M", status: "active", active: true, ...stamp });
  const receivers = Object.keys(ROLES).map(u);
  await f.put(`messages/${u("message")}`, { ...base, id: u("message"), senderId: u("administrateur"), senderName: "Compte fictif administrateur", senderRole: "school_admin", recipientParentId: parentId, threadParentId: parentId, parentId, schoolRecipient: "both", recipientIds: receivers, participantIds: receivers, subject: "Message fictif", body: "Texte fictif", attachments: [], threadId: u("message"), conversationId: u("message"), createdAt: now });
}

const HANDLERS: Record<string, unknown> = {
  "/api/manage-coordination": manageCoordination, "/api/manage-financial-transaction": manageFinancial, "/api/manage-school": manageSchool,
  "/api/manage-teacher-grading": manageTeacherGrading, "/api/message-recipients": messageRecipients, "/api/coordination-message-recipients": coordinationRecipients,
  "/api/provision-school-account": provision, "/api/send-parent-message": sendParentMessage, "/api/send-school-message": sendSchoolMessage,
};
const REWRITES: Record<string, [string, string]> = {
  "/api/manage-teacher-availability-request": ["/api/manage-teacher-grading", "teacher-availability"],
  "/api/manage-coordination-school-years": ["/api/manage-coordination", "coordination-school-years"],
  "/api/provision-school-admin": ["/api/manage-school", "provision-school-admin"],
};
/** Vrais codes serveur, avec en-têtes et paramètres d'adresse (la recette commune ne passe que l'autorisation). */
async function serveApi(context: BrowserContext) {
  await context.route(/\/api\//, async (route) => {
    const request = route.request(), url = new URL(request.url());
    if (!["127.0.0.1", "localhost"].includes(url.hostname) || (request.method() === "GET" && request.resourceType() === "script")) return route.fallback();
    const rewrite = REWRITES[url.pathname], handler = HANDLERS[rewrite?.[0] ?? url.pathname] as ((req: unknown, res: unknown) => Promise<unknown>) | undefined;
    if (!handler) return route.fallback();
    let status = 200, payload = "{}";
    const response = {
      set statusCode(value: number) { status = value; }, get statusCode() { return status; }, status(value: number) { status = value; return response; }, setHeader() { return response; }, getHeader() { return undefined; },
      end(value?: unknown) { if (value !== undefined) payload = String(value); }, send(value: unknown) { payload = typeof value === "string" ? value : JSON.stringify(value); }, json(value: unknown) { payload = JSON.stringify(value); return response; },
    };
    try {
      await handler({ method: request.method(), url: url.pathname + url.search, headers: request.headers(), query: { ...Object.fromEntries(url.searchParams), ...(rewrite ? { route: rewrite[1] } : {}) }, body: request.postData() ? request.postDataJSON() : {} }, response);
    } catch (error) { status = 500; payload = JSON.stringify({ error: String(error) }); }
    await route.fulfill({ status, contentType: "application/json", body: payload }).catch(() => undefined);
  });
}

/** Fonctions posées dans la page : état des fenêtres ouvertes, boutons à essayer, mesure. */
function pageTools() {
  // checkVisibility : le contenu d'une partie repliée (details) garde une taille, mais ne se voit pas ; une personne ne peut pas y appuyer.
  const shown = (el: Element) => { if (!el.checkVisibility()) return false; const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.05; };
  const clean = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
  const alpha = (color: string) => { const m = color.match(/[\d.]+/g); return !m ? 0 : m.length > 3 ? Number(m[3]) : 1; };
  const nameOf = (el: Element) => { const by = el.getAttribute("aria-labelledby"); return clean(el.getAttribute("aria-label") || (by && document.getElementById(by)?.textContent) || el.querySelector("h1,h2,h3")?.textContent || el.textContent?.slice(0, 60)); };
  type Layer = { box: Element; name: string; kind: string; close: string };
  function layers(): Layer[] {
    const list: Layer[] = [];
    for (const el of document.querySelectorAll("[data-drawer-panel], [role=dialog]:not([data-drawer-panel]), [role=alertdialog]")) {
      if (!shown(el)) continue;
      const drawer = el.hasAttribute("data-drawer-panel");
      const box = !drawer && el.classList.contains("fixed") && el.firstElementChild ? el.firstElementChild : el;
      list.push({ box, name: nameOf(el), kind: drawer ? (el.closest("[data-drawer-plein-ecran]") ? "tiroir-plein-ecran" : "tiroir") : el.closest(".fixed.inset-0") && !el.closest("[data-drawer-panel]") ? "fenetre" : "encart", close: clean(el.querySelector("[data-drawer-head] button")?.getAttribute("aria-label")) });
    }
    return list;
  }
  const screenRoot = () => document.querySelector("[data-testid=coordination-content]") ?? document.querySelector("main") ?? document.body;
  function origin(el: Element | null) {
    // React garde la pile de création de chaque élément en mode essai : elle donne le fichier source.
    for (let node = el; node; node = node.parentElement) {
      const key = Object.keys(node).find((k) => k.startsWith("__reactFiber$"));
      if (!key) continue;
      type Fiber = { type?: { name?: string }; return?: Fiber; _debugStack?: { stack?: string }; _debugOwner?: Fiber };
      let fiber = (node as unknown as Record<string, Fiber>)[key];
      const drawer = Boolean(el?.hasAttribute("data-drawer-panel"));
      for (let up: Fiber | undefined = fiber; drawer && up; up = up.return) if (up.type?.name === "AdminDrawer") { fiber = up; break; }
      const files = [...(fiber._debugStack?.stack ?? "").matchAll(/\/src\/([^?:\s)]+\.tsx)/g)].map((m) => m[1]).filter((f) => !f.startsWith("components/ui/AdminDrawer") && f !== "main.tsx");
      if (files.length) return files[0];
    }
    return "";
  }
  function state() {
    const list = layers(), top = list.at(-1);
    const root = top?.box ?? screenRoot();
    const zones: Element[] = top ? [root] : [root, ...document.querySelectorAll("header"), ...document.querySelectorAll("[data-install-pwa]")];
    document.querySelectorAll("[data-essai]").forEach((el) => el.removeAttribute("data-essai"));
    const seen = new Map<string, number>(); const buttons: { id: string; label: string }[] = [];
    for (const zone of zones) for (const el of zone.querySelectorAll("button, summary, [role=tab], [role=button], tr[tabindex], [data-install-pwa]")) {
      if (!shown(el) || (el as HTMLButtonElement).disabled || el.closest("[data-drawer-head]") || el.hasAttribute("data-essai")) continue;
      const label = clean(el.getAttribute("aria-label") || el.textContent).replace(/\d+/g, "#").slice(0, 70);
      const count = (seen.get(label) ?? 0) + 1; seen.set(label, count);
      if (count > 1) continue; // une seule ligne d'une liste suffit
      const id = String(buttons.length); el.setAttribute("data-essai", id); buttons.push({ id, label });
    }
    const loading = [...document.querySelectorAll('[data-testid="acadea-splash"], [data-testid="loading-skeleton"], [data-testid="block-skeleton"], [aria-busy="true"], .acadea-shimmer, [data-testid="value-skeleton"]')].some(shown);
    const heads = [...root.querySelectorAll("h1,h2,h3")].filter(shown).slice(0, 6).map((h) => clean(h.textContent).replace(/\d+/g, "#")).join(" / ");
    return { layers: list.map((l) => `${l.kind}:${l.name}`), buttons, loading, heads, connexion: location.pathname.includes("login") };
  }
  function measure() {
    const nav = document.querySelector(".mobile-bottom-navigation");
    const list = layers(), top = list.at(-1), box = top?.box ?? screenRoot();
    const navRight = nav ? nav.getBoundingClientRect().right : 0;
    const drawer = top?.kind.startsWith("tiroir");
    const zone = drawer ? box.querySelector("[data-drawer-body]") ?? box : box;
    const round = (n: number) => Math.round(n * 10) / 10, area = zone.getBoundingClientRect();
    const frames: { left: number; el: Element }[] = []; let text = Infinity;
    const walker = document.createTreeWalker(zone, NodeFilter.SHOW_ELEMENT);
    for (let node = walker.nextNode() as Element | null; node; node = walker.nextNode() as Element | null) {
      if (!shown(node) || node.closest("svg")) continue;
      const r = node.getBoundingClientRect(), s = getComputedStyle(node);
      if (r.right <= area.left || r.width < 24 || r.height < 14) continue;
      if ([...node.childNodes].some((c) => c.nodeType === 3 && clean(c.textContent)) && !node.classList.contains("sr-only")) text = Math.min(text, r.left);
      if (r.width < 40) continue;
      if ((parseFloat(s.borderLeftWidth) > 0 && alpha(s.borderLeftColor) > 0.05 && s.borderLeftStyle !== "none") || alpha(s.backgroundColor) > 0.05 || s.boxShadow !== "none") frames.push({ left: Math.max(r.left, area.left), el: node });
    }
    const b = box.getBoundingClientRect(), min = frames.length ? Math.min(...frames.map((x) => x.left)) : text;
    return {
      nom: top?.name ?? "", sorte: top?.kind ?? "ecran", fermer: top?.close ?? "", colonne: round(navRight),
      cadre: round(b.left - navRight), droite: round(innerWidth - b.right), premier: frames[0] ? round(frames[0].left - navRight) : null,
      contenu: Number.isFinite(min) ? round(min - navRight) : null, texte: Number.isFinite(text) ? round(text - navRight) : null,
      debord: document.documentElement.scrollWidth - innerWidth,
    };
  }
  /**
   * Ordinateur : distance entre le bord droit de la colonne des onglets et chaque cadre posé à gauche dans l'écran.
   * Un cadre = un bloc qui se voit (bordure, ombre ou fond différent de celui de l'écran) sans autre cadre autour.
   * Seul compte celui qui est le plus à gauche à sa hauteur : une deuxième carte sur la même ligne ne compte pas.
   */
  function espace() {
    const nav = document.querySelector(".mobile-bottom-navigation"), edge = nav ? nav.getBoundingClientRect().right : 0;
    const top = layers().at(-1), drawer = Boolean(top?.kind.startsWith("tiroir")), box = top?.box ?? screenRoot(), area = box.getBoundingClientRect();
    const round = (n: number) => Math.round(n * 10) / 10, ground = (el: Element) => { for (let up: Element | null = el; up; up = up.parentElement) { const c = getComputedStyle(up).backgroundColor; if (alpha(c) > 0.05) return c; } return "rgb(255, 255, 255)"; };
    const describe = (el: Element) => ({ classes: (el.getAttribute("class") ?? el.tagName).slice(0, 140), texte: clean(el.textContent).slice(0, 50), fichier: origin(el) });
    type Bloc = { el: Element; left: number; right: number; top: number; bottom: number; framed: boolean };
    const blocs: Bloc[] = [];
    const visit = (parent: Element, back: string) => {
      for (const el of parent.children) {
        if (!shown(el)) { if (getComputedStyle(el).display === "contents") visit(el, back); continue; }
        if (el.tagName === "HEADER" && !drawer) continue;
        const r = el.getBoundingClientRect(), s = getComputedStyle(el);
        if (el.classList.contains("sr-only") || s.position === "fixed" || r.right <= area.left) continue;
        const side = parseFloat(s.borderLeftWidth) > 0 && s.borderLeftStyle !== "none" && alpha(s.borderLeftColor) > 0.05;
        const field = /^(BUTTON|SELECT|INPUT|TEXTAREA|TABLE|IMG|svg|CANVAS)$/.test(el.tagName);
        const framed = side || s.boxShadow !== "none" || (alpha(s.backgroundColor) > 0.05 && s.backgroundColor !== back) || field;
        const text = !framed && [...el.childNodes].some((c) => c.nodeType === 3 && clean(c.textContent));
        if (framed || text) { if (r.height > 6 && r.width > 6) blocs.push({ el, left: r.left + (text ? parseFloat(s.paddingLeft) : 0), right: r.right, top: r.top, bottom: r.bottom, framed }); }
        else visit(el, back);
      }
    };
    const zones = drawer ? ["[data-drawer-head]", "[data-drawer-toolbar]", "[data-drawer-body]", "[data-drawer-foot]"].flatMap((q) => [...box.querySelectorAll(q)].slice(0, 1)) : [box];
    for (const zone of zones) visit(zone, ground(zone));
    const first = blocs.filter((b) => !blocs.some((o) => o !== b && o.left < b.left - 1 && Math.min(o.bottom, b.bottom) - Math.max(o.top, b.top) > 4));
    const places = new Map<number, { gauche: number; nombre: number; cadres: number; exemple: ReturnType<typeof describe> }>();
    for (const b of first) { const gauche = round(b.left - edge), old = places.get(gauche); if (old) { old.nombre++; old.cadres += Number(b.framed); } else places.set(gauche, { gauche, nombre: 1, cadres: Number(b.framed), exemple: describe(b.el) }); }
    const header = drawer || top ? null : [...document.querySelectorAll("header")].find(shown), lefts: number[] = [];
    if (header) for (const el of header.querySelectorAll("img, svg, button, p, h1, h2, span, div")) { if (!shown(el) || el.closest(".sr-only")) continue; const own = [...el.childNodes].some((c) => c.nodeType === 3 && clean(c.textContent)); if (own || /^(IMG|svg|BUTTON)$/.test(el.tagName) || alpha(getComputedStyle(el).backgroundColor) > 0.05) { const left = el.getBoundingClientRect().left; const r = header.getBoundingClientRect(); if (left > r.left + 2 || el.getBoundingClientRect().width < r.width - 40) lefts.push(left); } }
    const style = getComputedStyle(box);
    return {
      sorte: top?.kind ?? "ecran", colonne: round(edge), bord: round(area.left - edge), droite: round(innerWidth - area.right), largeur: round(area.width),
      marge: round(parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth)), entete: lefts.length ? round(Math.min(...lefts) - edge) : null,
      places: [...places.values()].sort((a, b) => a.gauche - b.gauche), boite: describe(box).classes, debord: document.documentElement.scrollWidth - innerWidth,
    };
  }
  /** La même page avec et sans la feuille « espace à gauche » : éléments déplacés, puis éléments coupés seulement avec elle. */
  function comparer() {
    const rules: CSSMediaRule[] = [];
    for (const sheet of document.styleSheets) for (const rule of sheet.cssRules) if (rule instanceof CSSMediaRule && rule.cssText.includes("--acadea-espace-gauche:")) rules.push(rule);
    const elements = [...document.body.querySelectorAll("*")].filter((el) => !el.closest("svg, script, style"));
    // Un tableau qui défile déjà de côté : ses colonnes hors de l'écran ne sont pas coupées.
    const slides = (el: Element) => { for (let up = el.parentElement; up; up = up.parentElement) if (/auto|scroll/.test(getComputedStyle(up).overflowX)) return true; return false; };
    const look = () => elements.map((el) => {
      const r = el.getBoundingClientRect(), s = getComputedStyle(el);
      return { place: [r.left, r.top, r.width, r.height].map((n) => Math.round(n * 10) / 10).join(), coupe: r.width > 1 && !el.classList.contains("sr-only") && ((s.overflowX !== "visible" && el.scrollWidth > el.clientWidth + 1) || (r.right > innerWidth + 1 && !slides(el))) };
    });
    const avec = look(), medias = rules.map((rule) => rule.media.mediaText);
    rules.forEach((rule) => { rule.media.mediaText = "not all"; });
    const sans = look();
    rules.forEach((rule, i) => { rule.media.mediaText = medias[i]; });
    const encore = look(); // feuille remise : un élément qui n'est pas revenu à sa place bouge de lui-même, pas à cause de la feuille
    const name = (el: Element) => `${(el.getAttribute("class") ?? el.tagName).slice(0, 90)} « ${clean(el.textContent).slice(0, 40)} »`;
    return { feuille: rules.length, elements: elements.length, deplaces: avec.filter((a, i) => a.place !== sans[i].place && a.place === encore[i].place).length,
      detail: elements.flatMap((el, i) => (avec[i].place !== sans[i].place && innerWidth < 1280 ? [`${name(el)} : avec ${avec[i].place}, sans ${sans[i].place}, encore ${encore[i].place}`] : [])).slice(0, 4), coupes: elements.filter((_, i) => avec[i].coupe && !sans[i].coupe).slice(0, 8).map(name) };
  }
  /** Toutes les rangées visibles : conteneurs d'au moins deux éléments (bouton, lien-bouton, liste, date, champ de filtre). */
  function rows() {
    const list = layers(), root = list.at(-1)?.box ?? screenRoot();
    const CONTROL = "button, a[href], [role=button], [role=tab], [role=combobox], select, input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]), label:has(input[type=file]), summary";
    const zones: Element[] = list.length ? [root] : [root, ...[...document.querySelectorAll("header")].filter((h) => !root.contains(h))];
    const controls = zones.flatMap((zone) => [...zone.querySelectorAll(CONTROL)]).filter((el, i, all) => all.indexOf(el) === i && shown(el) && !el.closest(".mobile-bottom-navigation, [data-drawer-head]") && !el.parentElement?.closest("button, a[href], [role=button], label:has(input[type=file])"));
    // Conteneur d'une rangée : le premier parent visible (hors « display: contents ») qui tient au moins deux éléments.
    const groups = new Map<Element, Element[]>();
    for (const control of controls) {
      let node = control.parentElement;
      while (node && !zones.includes(node)) {
        if (getComputedStyle(node).display !== "contents" && controls.filter((other) => node!.contains(other)).length > 1) break;
        node = node.parentElement;
      }
      if (node) groups.set(node, [...(groups.get(node) ?? []), control]);
    }
    const canvas = document.createElement("canvas").getContext("2d")!;
    const wide = (text: string, el: Element) => { const s = getComputedStyle(el); canvas.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`; return canvas.measureText(text).width; };
    const describe = (el: Element) => {
      const r = el.getBoundingClientRect(), s = getComputedStyle(el), tag = el.tagName.toLowerCase();
      const inner = el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
      const sizes = new Set<number>(), tops: number[] = []; let words = "", cut = false;
      if (tag === "select" || tag === "input") {
        const field = el as HTMLSelectElement & HTMLInputElement, date = ["date", "month", "time"].includes(field.type);
        words = tag === "select" ? clean(field.selectedOptions[0]?.textContent) : date ? "24/12/2026" : clean(field.value || field.placeholder);
        // Liste : flèche du navigateur (16 px) ; date : icône du calendrier (24 px).
        cut = words !== "" && wide(words, el) > inner - (tag === "select" && s.appearance !== "none" ? 16 : date ? 24 : 0) + 1;
        sizes.add(parseFloat(s.fontSize));
      } else {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const parent = node.parentElement!;
          if (!clean(node.textContent) || parent.closest(".sr-only, option, select") || !shown(parent)) continue;
          const range = document.createRange(); range.selectNodeContents(node);
          const rects = [...range.getClientRects()].filter((x) => x.width > 1);
          if (!rects.length) continue;
          words += " " + node.textContent; sizes.add(parseFloat(getComputedStyle(parent).fontSize)); tops.push(...rects.map((x) => x.top));
          if (rects.some((x) => x.left < r.left - 1 || x.right > r.right + 1 || x.bottom > r.bottom + 2)) cut = true;
          for (let up: Element | null = parent; up; up = up === el ? null : up.parentElement) { const u = getComputedStyle(up); if (u.overflowX !== "visible" && up.scrollWidth > up.clientWidth + 1) cut = true; }
        }
      }
      const said = clean(el.getAttribute("aria-label") || el.getAttribute("title") || el.closest("label")?.textContent), text = clean(words);
      const download = el.classList.contains("pdf-export-button") || Boolean(el.querySelector(".lucide-download, .lucide-file-down")) || /pdf|télécharger|exporter/i.test(`${text} ${said}`);
      const lines = tops.length ? new Set(tops.map((t) => Math.round((t - Math.min(...tops)) / 10))).size : 1;
      return { texte: text || `[icône : ${said.slice(0, 50)}]`, type: tag === "input" ? (el as HTMLInputElement).type : tag, icone: !text, coupe: cut, lignesTexte: lines, police: [...sizes].map((n) => Math.round(n * 10) / 10),
        telechargement: download ? (/pdf/i.test(text) ? "PDF écrit" : text ? "autre texte" : "icône seule") : "", haut: Math.round(r.top), bas: Math.round(r.bottom), gauche: Math.round(r.left), droite: Math.round(r.right) };
    };
    const w = window as unknown as { __rangees?: number };
    return [...groups].filter(([, items]) => items.length > 1).map(([box, items]) => {
      const list = items.map(describe), lines: number[][] = [];
      // Une ligne = des éléments qui se chevauchent en hauteur (au moins la moitié du plus petit).
      for (const item of list) { const line = lines.find(([top, bottom]) => Math.min(bottom, item.bas) - Math.max(top, item.haut) > Math.min(bottom - top, item.bas - item.haut) / 2); if (!line) lines.push([item.haut, item.bas]); }
      let scroller: Element | null = null;
      for (let up: Element | null = box; up && up !== root; up = up.parentElement) if (["auto", "scroll"].includes(getComputedStyle(up).overflowX)) { scroller = up; break; }
      const scroll = Boolean(scroller && scroller.scrollWidth > scroller.clientWidth + 1);
      if (!box.hasAttribute("data-rangee")) { w.__rangees = (w.__rangees ?? 0) + 1; box.setAttribute("data-rangee", String(w.__rangees)); }
      const style = getComputedStyle(box), all = list.map((x) => x.haut), low = list.map((x) => x.bas);
      return { id: box.getAttribute("data-rangee")!, barre: box.hasAttribute("data-button-bar"), affichage: style.display + (style.flexWrap === "wrap" ? " wrap" : ""), classes: (box.getAttribute("class") ?? "").slice(0, 110), fichier: origin(box),
        elements: list.map((x) => ({ texte: x.texte, type: x.type, icone: x.icone, coupe: x.coupe, lignesTexte: x.lignesTexte, police: x.police, telechargement: x.telechargement })), lignes: lines.length, hauteur: Math.max(...low) - Math.min(...all), voisins: items.filter((el) => { let unit: Element = el; while (unit.parentElement && unit.parentElement !== box) unit = unit.parentElement; return unit.getBoundingClientRect().height <= el.getBoundingClientRect().height + 44; }).length, tableau: Boolean(box.closest("table")), menu: Boolean(box.closest("[data-menu-families]")),
        horsEcran: !scroll && list.some((x) => x.droite > innerWidth + 1 || x.gauche < -1), conteneurDefilant: Boolean(scroller), defile: scroll, page: document.documentElement.scrollWidth - innerWidth };
    });
  }
  const source = () => { const top = layers().at(-1); return origin(top ? (top.kind.startsWith("tiroir") ? top.box : top.box) : screenRoot().querySelector("section, div") ?? screenRoot()); };
  (window as unknown as Record<string, unknown>).__espace = { state, measure, source, rows, espace, comparer };
}
/**
 * Répartition des frais ACTIVÉE dans l'école fictive des émulateurs. Le site d'essai la refuse à une école de recette
 * (protection voulue) : ses écrans ne se mesurent donc qu'ici. Chaque étape ratée est écrite, sans arrêter le parcours.
 */
async function activerRepartition(f: Fixture) {
  const u = (key: string) => `${f.tag}-${key}`, marque = `e2e-allocation-${randomUUID().replaceAll("-", "")}`, date = new Date();
  for (const path of [`payments/${u("paiement")}`, `expenses/${u("depense")}`]) await f.db.doc(path).delete();
  await f.db.doc(`schools/${f.school}`).update({ fixtureId: marque, schoolId: f.school });
  await f.db.doc(`feeAllocationTestScopes/${marque}`).create({ fixtureId: marque, schoolId: f.school, schoolIds: [f.school], projectId: "demo-acadea", status: "active", createdAt: date.toISOString(), expiresAt: new Date(date.getTime() + 7_200_000).toISOString() });
  await f.db.doc(`feeTypes/${u("frais")}`).update({ className: "1ère Humanité", classOptionKey: "1ère Humanité::option::Sciences" });
  const tokens = { admin: await f.token("administrateur"), caisse: await f.token("caissier"), coord: await f.token("coordination") };
  const go = async (body: Record<string, unknown>, token = tokens.admin, handler: unknown = manageFinancial) => {
    const result = await invoke(handler as Handler, token, body);
    if (result.status !== 200) throw new Error(`${body.action} : ${result.status} ${JSON.stringify(result.payload).slice(0, 200)}`);
    return result.payload as unknown;
  };
  const allocation = (action: string, extra: Record<string, unknown> = {}) => go({ action: `fee-allocation.${action}`, requestId: randomUUID(), ...extra });
  const etape = async (nom: string, run: () => Promise<unknown>) => { try { await run(); } catch (error) { console.log(`Répartition, étape « ${nom} » ratée : ${String(error).slice(0, 300)}`); } };
  const feeTypeId = u("frais"); let rubricId = "", autre = "";
  await etape("activation", async () => {
    rubricId = (await allocation("create-rubric", { name: "Fonctionnement" }) as { rubric: { id: string } }).rubric.id;
    autre = (await allocation("create-rubric", { name: "Personnel" }) as { rubric: { id: string } }).rubric.id;
    await allocation("save-draft", { feeTypeId, expectedRevision: 0, rubrics: [{ id: rubricId, name: "Fonctionnement", mode: "percent", basisPoints: 5000 }, { id: autre, name: "Personnel", mode: "percent", basisPoints: 3000 }] });
    const prepared = await allocation("prepare-version", { feeTypeId, expectedRevision: 1 }) as { version: { id: string } };
    await allocation("publish-configuration", { versionId: prepared.version.id });
    let run = (await allocation("start-reconciliation") as { run: { id: string; sequence: number; status: string } }).run;
    for (let i = 0; run.status === "RUNNING" && i < 60; i++) run = (await go({ action: "fee-allocation.advance-reconciliation", runId: run.id, sequence: run.sequence }) as { run: typeof run }).run;
    const opening = await allocation("prepare-opening", { cashCountMinor: 0, lines: [{ rubricId, amountMinor: 0 }, { rubricId: autre, amountMinor: 0 }], confirmation: "RAPPROCHER LA CAISSE" }) as { openingId: string };
    await allocation("approve-opening", { openingId: opening.openingId, confirmation: "APPROUVER LE RAPPROCHEMENT" });
    await allocation("activate", { openingId: opening.openingId, confirmation: "ACTIVER LA REPARTITION FICTIVE" });
    console.log("Répartition fictive activée.");
  });
  await etape("paiement", () => go({ action: "create-payment", schoolYearId: f.year, studentId: u("eleve-h1"), feeTypeId, amount: 400, clientRequestId: randomUUID() }, tokens.caisse));
  await etape("dépense", () => go({ action: "create-expense", schoolYearId: f.year, amount: 50, category: "Fournitures", description: "Fictif", beneficiary: "Fictif", paymentMethod: "Espèces", allocationRubricId: rubricId, clientRequestId: randomUUID() }, tokens.caisse));
  await etape("paie", () => go({ action: "create-personnel-payment", schoolYearId: f.year, beneficiaryId: u("enseignant"), kind: "salary", periodMonth: 12, periodYear: 2026, paidAt: date.toISOString().slice(0, 10), amount: 20, deduction: 0, deductionReason: "", cnss: 0, tax: 0, recoveries: [], description: "Fictif", allocationRubricId: autre, clientRequestId: randomUUID() }, tokens.caisse));
  await etape("sous-rubriques", () => allocation("save-sub-rubrics", { rubricId, confirmation: "ENREGISTRER LES SOUS-RUBRIQUES", subRubrics: [{ name: "Eau", mode: "percent", basisPoints: 4000 }, { name: "Courant", mode: "percent", basisPoints: 3000 }] }));
  await etape("partage", () => allocation("set-rubric-share", { expectedRevision: null, rubricId, all: true, userIds: [] }));
  await etape("modèle", () => go({ action: "allocation-template-publish", expectedVersion: 0, name: "Modèle fictif", rubrics: [{ id: "personnel01", name: "Personnel", subRubrics: [{ id: "enseignant1", name: "Enseignant", basisPoints: 3000 }] }, { id: "fonction001", name: "Fonctionnement", subRubrics: [] }],
    feeTypes: [{ id: "minerval01", label: "Minerval", allocations: [{ rubricId: "personnel01", basisPoints: 4000 }, { rubricId: "fonction001", basisPoints: 3000 }] }], defaultAllocations: [{ rubricId: "fonction001", basisPoints: 6000 }] }, tokens.coord, manageCoordination));
}

/** Parcours commun avec la recette du site d'essai (mêmes gestes, mêmes mesures), au téléphone ou sur ordinateur. */
async function census(browser: Browser, f: Fixture, key: string) {
  const { page, context } = await f.session(browser, key, {}, undefined, (target) => serveApi(target));
  const result = await parcourirRangees({ page, key, budget: BUDGET, sortie: OUT, captures: OUT, suite: PASSAGE === "complement" ? "-complement" : "-emulateurs", version: "1.98.6, émulateurs", mesure: PHONE ? "rangees" : "espace", apercu: true, outils: pageTools.toString(), accueil: `${origin}/`,
    onglets: process.env.ACADEA_RECENSEMENT_ONGLETS ?? (PASSAGE === "complement" ? COMPLEMENT[key] : ""), noms: { name: "École recette locale", coordName: "Coordination fictive" }, erreur: (error) => String(error), connexion: async () => {
      await page.goto(`${origin}/`);
      // Machine chargée : l'écran « Votre session reste active » propose « Réessayer ».
      for (let i = 0; i < 3; i++) {
        const retry = page.getByRole("button", { name: "Réessayer", exact: true });
        await retry.or(page.locator(".mobile-bottom-navigation__item").first()).first().waitFor({ timeout: 90_000 }).catch(() => undefined);
        if (!(await retry.isVisible())) return;
        await retry.click();
        await page.waitForTimeout(3_000);
      }
    } });
  await context.close().catch(() => undefined);
  return { count: result.vues, failure: result.erreur };
}

const chosen = (process.env.ACADEA_RECENSEMENT_ROLES || (PHONE ? "administrateur,caissier,coordination,sous-coordination,secretaire,directeur-etudes,enseignant,parent" : Object.keys(PASSAGE === "complement" ? COMPLEMENT : ROLES).join(","))).split(",").filter((key) => ROLES[key]);
const results = new Map<string, Promise<{ count: number; failure: string }>>();

test.beforeAll(async ({ browser }) => {
  test.setTimeout(600_000);
  await mkdir(OUT, { recursive: true });
  const context = await browser.newContext({ baseURL: process.env.ACADEA_E2E_BASE_URL || "http://127.0.0.1:4173", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 280_000 });
  await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => undefined);
  await context.close();
  // Toutes les écoles fictives AVANT les parcours : pendant les parcours, les émulateurs mettaient jusqu'à 7 minutes à les
  // créer, et la connexion du rôle suivant dépassait ses 40 secondes (vraie cause des échecs du 25/12/2026).
  const ecoles = new Map<string, Fixture>();
  for (const key of chosen) { const f = fixture(); await seed(f); await activerRepartition(f); ecoles.set(key, f); }
  // Cinq rôles à la fois, trois au deuxième passage, chacun dans sa propre école fictive ; les émulateurs sont jetés à la fin.
  const queue = [...chosen], settled = new Map<string, (value: { count: number; failure: string }) => void>();
  for (const key of chosen) results.set(key, new Promise((resolve) => settled.set(key, resolve)));
  const worker = async () => {
    for (let key = queue.shift(); key; key = queue.shift()) {
      const outcome = await census(browser, ecoles.get(key)!, key).catch((error) => ({ count: 0, failure: String(error).slice(0, 900) }));
      if (outcome.failure) await writeFile(`${OUT}/echec-${key}.json`, JSON.stringify(outcome));
      console.log(`${key} : ${outcome.count} vues mesurées ${outcome.failure}`);
      settled.get(key)!(outcome);
    }
  };
  for (let i = 0; i < (PASSAGE === "complement" ? 3 : 5); i++) void worker();
});

for (const key of chosen) test(`parcours de tous les écrans : ${key}`, async () => {
  test.setTimeout(2_000_000);
  await results.get(key)!; // un échec est noté dans le fichier du rôle et rendu par le bilan, sans relancer les autres
});

test("bilan : chaque rôle a été ouvert et mesuré", async () => {
  for (const key of chosen) {
    const outcome = await results.get(key)!;
    expect.soft(outcome.failure, `${key} : parcours`).toBe("");
    expect.soft(outcome.count, `${key} : vues mesurées`).toBeGreaterThan(0);
  }
});

/** Fenêtres que le parcours complet doit avoir ouvertes et mesurées, visibles ; absentes = mesure ratée. */
const EXIGES: Record<string, RegExp[]> = { "super-admin": [/^Créer une école/], "administrateur": [/^Partager «/, /^↳ /] };
type Mesure = { sorte: string; colonne: number; bord: number; droite: number; entete: number | null; debord: number; places: { gauche: number }[] };
type Vue = { onglet: string; nom: string; capture: string; mesures: Record<string, Mesure>; comparaison: Record<string, { feuille: number; deplaces: number; detail: string[]; coupes: string[] }> };
test("règle : 32 px partout sur ordinateur, téléphone et tablette inchangés", async () => {
  test.skip(PHONE, "mesure au téléphone demandée");
  const ecarts: string[] = []; let vues = 0;
  for (const key of chosen) {
    if ((await results.get(key)!).count === 0) continue; // déjà rendu par le bilan
    const suite = PASSAGE === "complement" ? "-complement" : "-emulateurs";
    const { lignes, ecransVides } = JSON.parse(await readFile(`${OUT}/espace-${key}${suite}.json`, "utf8")) as { lignes: Vue[]; ecransVides: { onglet: string; image: string; revenu: boolean }[] };
    for (const vide of ecransVides) console.log(`ÉCRAN VIDE ${key} : ${JSON.stringify(vide)}`);
    if (PASSAGE === "complet") for (const nom of EXIGES[key] ?? []) if (!lignes.some((vue) => nom.test(vue.nom))) ecarts.push(`${key} : ${nom} non mesuré`);
    for (const vue of lignes) {
      const ou = `${vue.capture} (${vue.nom || vue.onglet})`, loin = (n: number | null | undefined) => n !== null && (n === undefined || Math.abs(n - 32) > 1);
      if (Object.values(vue.mesures)[0].colonne === 0) continue; // écran « Votre session reste active » : sans colonne
      vues++;
      for (const [taille, m] of Object.entries(vue.mesures)) {
        const premier = m.places[0]?.gauche;
        if (m.sorte === "ecran" && (loin(premier) || loin(m.entete))) ecarts.push(`${ou} ${taille} : contenu ${premier}, barre du haut ${m.entete}`);
        if (m.sorte === "tiroir" && (loin(premier) || Math.abs(m.bord) > 1 || Math.abs(m.droite) > 1)) ecarts.push(`${ou} ${taille} : contenu ${premier}, bord ${m.bord}, droite ${m.droite}`);
        if (m.sorte === "tiroir-plein-ecran" && loin(premier === undefined ? undefined : premier + m.colonne)) ecarts.push(`${ou} ${taille} : contenu ${premier}`);
        if (m.debord > 0) ecarts.push(`${ou} ${taille} : la page dépasse de ${m.debord} px`);
      }
      for (const [largeur, c] of Object.entries(vue.comparaison)) {
        if (c.feuille !== 1) ecarts.push(`${ou} ${largeur} : feuille trouvée ${c.feuille} fois`);
        if (Number(largeur) < 1280 && c.deplaces) ecarts.push(`${ou} ${largeur} : ${c.deplaces} élément(s) déplacé(s) ${c.detail.join(" ; ")}`);
        if (Number(largeur) >= 1280 && c.coupes.length) ecarts.push(`${ou} ${largeur} : coupé ${c.coupes.join(" ; ")}`);
      }
    }
  }
  await writeFile(`${OUT}/ecarts.json`, JSON.stringify({ vues, ecarts }, null, 1));
  console.log(`${vues} vues, ${ecarts.length} écart(s)\n${ecarts.slice(0, 60).join("\n")}`);
  expect(vues).toBeGreaterThan(0);
  expect(ecarts).toEqual([]);
});
