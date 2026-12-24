import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { Timestamp } from "firebase-admin/firestore";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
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

// Recensement de l'espace entre la colonne des onglets et le cadre (demande de Pacifique, 24/12/2026). MESURE SEULEMENT.
// Pour chaque rôle, l'essai ouvre les onglets, puis tout ce qui s'ouvre depuis eux (tiroirs, fenêtres, sous-fenêtres),
// et mesure à 1280, 1366, 1440 et 1920 px, en clair et en sombre. Émulateurs et données fictives uniquement.
// Les rôles avancent par quatre en même temps ; chaque rôle a son essai et son fichier recensement-<rôle>.json.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/espace-gauche";
// Deux mesures avec le même parcours : « telephone » (rangées de boutons et de filtres) ou « espace » (ordinateur, en pause le 24/12).
const PHONE = (process.env.ACADEA_RECENSEMENT_MESURE || "telephone") === "telephone";
const PHONE_SIZES = [[320, 720], [360, 780], [390, 844], [430, 932]] as const;
const WIDTHS = [1280, 1366, 1440, 1920] as const;
const BUDGET = Number(process.env.ACADEA_RECENSEMENT_MS || 480_000);
const now = "2026-12-24T07:00:00.000Z", today = "2026-12-24";
const ALL_SECTIONS = ["Maternelle", "Primaire", "CTEB", "Secondaire"];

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
  const shown = (el: Element) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.05; };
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
        elements: list.map(({ haut: _h, bas: _b, gauche: _g, droite: _d, ...rest }) => rest), lignes: lines.length, hauteur: Math.max(...low) - Math.min(...all), voisins: items.filter((el) => { let unit: Element = el; while (unit.parentElement && unit.parentElement !== box) unit = unit.parentElement; return unit.getBoundingClientRect().height <= el.getBoundingClientRect().height + 44; }).length, tableau: Boolean(box.closest("table")), menu: Boolean(box.closest("[data-menu-families]")),
        horsEcran: !scroll && list.some((x) => x.droite > innerWidth + 1 || x.gauche < -1), conteneurDefilant: Boolean(scroller), defile: scroll, page: document.documentElement.scrollWidth - innerWidth };
    });
  }
  const source = () => { const top = layers().at(-1); return origin(top ? (top.kind.startsWith("tiroir") ? top.box : top.box) : screenRoot().querySelector("section, div") ?? screenRoot()); };
  (window as unknown as Record<string, unknown>).__espace = { state, measure, source, rows };
}
type State = { layers: string[]; buttons: { id: string; label: string }[]; loading: boolean; heads: string; connexion: boolean };
type Mesure = { nom: string; sorte: string; fermer: string; colonne: number; cadre: number; droite: number; premier: number | null; contenu: number | null; texte: number | null; debord: number };
type Rangee = { id: string; elements: { texte: string }[]; [name: string]: unknown };
type Ligne = { rangees?: Record<string, Rangee[]>; role: string; onglet: string; chemin: string[]; vue: string; fichier: string; nom: string; sorte: string; fermer: string; mesures: Record<string, Mesure>; capture: string };

const NEVER = /déconnexion|se déconnecter|recharger l'application|télécharger|imprimer|^pdf|exporter|excel|choisir (un|une|des) (fichier|photo|image)|prendre une photo|supprimer définitivement/i;
/** Dans une fenêtre, les boutons qui enregistrent ou exécutent : jamais touchés, rien n'est modifié. */
const FINAL = /^(enregistrer|créer$|créer l|confirmer|publier|envoyer|valider|oui|appliquer|ajouter$|transférer|activer|désactiver|clôturer|annuler|fermer|retour|revenir|continuer la saisie|abandonner|générer|payer|encaisser|effacer|réinitialiser les filtres)/i;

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

/** Téléphone : parcours commun avec la recette du site d'essai (mêmes gestes, mêmes mesures). */
async function censusTelephone(browser: Browser, f: Fixture, key: string) {
  const { page, context } = await f.session(browser, key, {}, undefined, (target) => serveApi(target));
  const result = await parcourirRangees({ page, key, budget: BUDGET, sortie: OUT, captures: OUT, suite: "-emulateurs", version: "1.98.2, émulateurs", outils: pageTools.toString(), accueil: `${origin}/`,
    onglets: process.env.ACADEA_RECENSEMENT_ONGLETS, noms: { name: "École recette locale", coordName: "Coordination fictive" }, erreur: (error) => String(error), connexion: async () => { await page.goto(`${origin}/`); } });
  await context.close().catch(() => undefined);
  return { count: result.vues, failure: result.erreur };
}

async function census(browser: Browser, f: Fixture, key: string) {
  const lines: Ligne[] = [], notes: string[] = [], tried: string[] = [], tabsSeen: string[] = [];
  const end = Date.now() + BUDGET, late = () => Date.now() > end;
  const { page, context } = await f.session(browser, key, {}, undefined, async (target) => { await serveApi(target); await target.addInitScript(pageTools); });
  page.on("dialog", (dialog) => void dialog.dismiss().catch(() => undefined));
  page.on("filechooser", () => undefined);
  const read = () => page.evaluate(() => (window as unknown as { __espace: { state: () => State } }).__espace.state());
  async function settle(): Promise<State> {
    await page.waitForTimeout(180);
    let current = await read(), last = "";
    for (let i = 0; i < 40; i++) {
      const signature = JSON.stringify([current.layers, current.buttons.length, current.heads]);
      if (!current.loading && signature === last) return current;
      last = signature; await page.waitForTimeout(140); current = await read();
    }
    return current;
  }
  const views = new Set<string>();
  /** Comme captures-barre-boutons : téléphone tenu droit, texte du navigateur à 100 ou 125 %. */
  async function phone(width: number, height: number, text: number) {
    await page.setViewportSize({ width, height });
    await page.evaluate((size) => {
      Object.defineProperty(screen, "orientation", { configurable: true, get: () => ({ type: "portrait-primary", angle: 0, addEventListener() {}, removeEventListener() {} }) });
      document.documentElement.style.fontSize = size === 100 ? "" : `${size}%`;
      window.dispatchEvent(new Event("resize"));
    }, text);
    await page.waitForTimeout(110);
  }
  async function record(tab: string, path: string[], state: State) {
    // Au téléphone, un même titre peut porter d'autres boutons : les boutons comptent aussi dans la vue.
    const vue = `${tab}|${state.layers.join(">")}|${state.heads}${PHONE ? "|" + state.buttons.map((b) => b.label).join(";") : ""}`;
    if (views.has(vue)) return;
    views.add(vue);
    const mesures: Record<string, Mesure> = {};
    if (PHONE) {
      const rangees: Record<string, Rangee[]> = {};
      for (const text of [100, 125]) for (const [width, height] of PHONE_SIZES) {
        await phone(width, height, text);
        rangees[`${width}-${text}`] = await page.evaluate(() => (window as unknown as { __espace: { rows: () => Rangee[] } }).__espace.rows());
      }
      await phone(320, 720, 100);
      const capture = `${key}-${String(lines.length + 1).padStart(3, "0")}-320.png`;
      await page.screenshot({ path: `${OUT}/${capture}` }).catch(() => undefined);
      await phone(390, 844, 100);
      const [m, fichier] = await page.evaluate(() => { const tools = (window as unknown as { __espace: { measure: () => Mesure; source: () => string } }).__espace; return [tools.measure(), tools.source()] as const; });
      lines.push({ role: key, onglet: tab, chemin: path, vue: state.heads, fichier, nom: m.nom, sorte: m.sorte, fermer: m.fermer, mesures, rangees, capture });
      return;
    }
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(90);
      for (const theme of ["clair", "sombre"]) {
        mesures[`${width}-${theme}`] = await page.evaluate((dark) => {
          document.documentElement.classList.toggle("dark", dark); document.documentElement.classList.toggle("light", !dark);
          return (window as unknown as { __espace: { measure: () => Mesure } }).__espace.measure();
        }, theme === "sombre");
      }
    }
    await page.evaluate(() => { document.documentElement.classList.remove("dark"); document.documentElement.classList.add("light"); });
    await page.setViewportSize({ width: 1440, height: 900 });
    const m = mesures["1440-clair"], capture = `${key}-${String(lines.length + 1).padStart(3, "0")}-1440.png`;
    await page.screenshot({ path: `${OUT}/${capture}` }).catch(() => undefined);
    const fichier = await page.evaluate(() => (window as unknown as { __espace: { source: () => string } }).__espace.source());
    lines.push({ role: key, onglet: tab, chemin: path, vue: state.heads, fichier, nom: m.nom, sorte: m.sorte, fermer: m.fermer, mesures, capture });
  }
  const press = (id: string) => page.evaluate((value) => { const el = document.querySelector<HTMLElement>(`[data-essai="${value}"]`); el?.scrollIntoView({ block: "center" }); el?.click(); return Boolean(el); }, id);
  async function toTab(tab: string) {
    await page.getByRole("navigation").getByRole("button", { name: tab, exact: true }).locator("visible=true").first().click({ timeout: 30_000 });
    return settle();
  }
  async function openFamilies() {
    await page.evaluate(() => document.querySelectorAll<HTMLElement>('[data-menu-family] > button[aria-expanded="false"]').forEach((b) => b.click()));
    return settle();
  }
  async function replay(tab: string, path: string[]): Promise<State | null> {
    await page.goto(new URL(page.url()).origin + "/", { waitUntil: "domcontentloaded" });
    await page.locator(".mobile-bottom-navigation").waitFor({ timeout: 40_000 });
    let state = await toTab(tab);
    if (tab === "Menu") state = await openFamilies();
    for (const step of path) {
      let found = state.buttons.find((b) => b.label === step);
      for (let i = 0; !found && i < 8; i++) { await page.waitForTimeout(250); state = await settle(); found = state.buttons.find((b) => b.label === step); }
      if (!found) return null;
      await press(found.id); state = await settle();
    }
    return state;
  }
  const same = (a: State, b: State) => a.layers.join(">") === b.layers.join(">") && a.heads === b.heads;
  const done = new Set<string>();
  async function explore(tab: string, path: string[], start: State) {
    await record(tab, path, start);
    if (path.length >= 5) return;
    let state = start;
    for (const { label } of start.buttons) {
      if (late()) return;
      const place = `${tab}|${start.layers.join(">")}|${label}`;
      if (done.has(place) || !label || NEVER.test(label)) continue;
      const layer = start.layers.at(-1) ?? "";
      const verb = label.split(" ")[0].toLowerCase();
      if (layer && (FINAL.test(label) || (/^(supprimer|archiver|désarchiver|suspendre|réactiver|retirer|remplacer|changer|réinitialiser|délier|lier|muter|désactiver)$/.test(verb) && layer.toLowerCase().includes(verb)))) { done.add(place); continue; }
      done.add(place);
      let target = state.buttons.find((b) => b.label === label);
      if (!same(state, start) || !target) {
        const back = await replay(tab, path).catch(() => null);
        if (!back) { notes.push(`Retour impossible : ${tab} > ${path.join(" > ")}`); return; }
        state = back; target = state.buttons.find((b) => b.label === label);
        if (!target) { notes.push(`Bouton disparu : ${tab} > ${[...path, label].join(" > ")}`); continue; }
      }
      tried.push([tab, ...path, label].join(" > "));
      const before = state;
      await press(target.id);
      let next = await settle();
      if (next.connexion) { notes.push(`Sortie vers la connexion : ${label}`); return; }
      const fresh = next.buttons.some((b) => !before.buttons.some((old) => old.label === b.label));
      if (!same(before, next) || fresh) {
        if (next.layers.length >= before.layers.length) await explore(tab, [...path, label], next);
        // Retour d'un niveau : Échap, puis « Abandonner » si la question se pose ; sinon on rejoue le chemin.
        next = await settle();
        for (let i = 0; i < 4 && next.layers.length > start.layers.length; i++) {
          await page.keyboard.press("Escape"); next = await settle();
          const leave = next.buttons.find((b) => b.label === "Abandonner");
          if (leave) { await press(leave.id); next = await settle(); }
        }
      }
      state = next;
    }
  }
  let failure = "";
  try {
    await page.locator(".mobile-bottom-navigation").waitFor({ timeout: 60_000 });
    if (PHONE) await phone(390, 844, 100);
    const tabs = await page.locator(".mobile-bottom-navigation__item:not([data-install-pwa])").evaluateAll((items) => items.map((el) => (el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim()).filter((label) => !/Installer/.test(label)));
    // 1. Tous les onglets d'abord, puis le Menu (là où sont les tiroirs), puis le reste.
    for (const tab of tabs) { tabsSeen.push(tab); let state = await toTab(tab); if (tab === "Menu") state = await openFamilies(); await record(tab, [], state); }
    for (const tab of [...tabs].reverse()) {
      if (late()) { notes.push(`Temps fini avant l'onglet ${tab}`); continue; }
      const state = await replay(tab, []); if (state) await explore(tab, [], state);
    }
  } catch (error) { failure = String(error).slice(0, 900); await page.screenshot({ path: `${OUT}/${key}-erreur.png` }).catch(() => undefined); }
  if (late()) notes.push("Temps fini : la fin du parcours n'est pas faite.");
  await writeFile(`${OUT}/${PHONE ? "rangees" : "recensement"}-${key}.json`, JSON.stringify({ role: key, onglets: tabsSeen, erreur: failure, notes, essayes: tried, lignes: lines }, null, 1));
  await context.close().catch(() => undefined);
  return { count: lines.length, failure };
}

const chosen = (process.env.ACADEA_RECENSEMENT_ROLES || (PHONE ? "administrateur,caissier,coordination,sous-coordination,secretaire,directeur-etudes,enseignant,parent" : Object.keys(ROLES).join(","))).split(",").filter((key) => ROLES[key]);
const results = new Map<string, Promise<{ count: number; failure: string }>>();

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  await mkdir(OUT, { recursive: true });
  const context = await browser.newContext({ baseURL: process.env.ACADEA_E2E_BASE_URL || "http://127.0.0.1:4173", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 280_000 });
  await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => undefined);
  await context.close();
  // Quatre rôles à la fois, chacun dans sa propre école fictive ; les émulateurs sont jetés à la fin.
  const queue = [...chosen], settled = new Map<string, (value: { count: number; failure: string }) => void>();
  for (const key of chosen) results.set(key, new Promise((resolve) => settled.set(key, resolve)));
  const worker = async () => {
    for (let key = queue.shift(); key; key = queue.shift()) {
      const outcome = await (async () => { const f = fixture(); await seed(f); if (!PHONE) return census(browser, f, key); await activerRepartition(f); return censusTelephone(browser, f, key); })().catch((error) => ({ count: 0, failure: String(error).slice(0, 900) }));
      if (outcome.failure) await writeFile(`${OUT}/echec-${key}.json`, JSON.stringify(outcome));
      console.log(`${key} : ${outcome.count} vues mesurées ${outcome.failure}`);
      settled.get(key)!(outcome);
    }
  };
  for (let i = 0; i < 4; i++) void worker();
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
