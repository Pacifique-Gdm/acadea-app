import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// 29/12/2026 (Pacifique) : un seul bouton « PDF » partagé (PdfButton), icône et mot « PDF », jamais « Télécharger ».

const read = (...segments: string[]) => readFileSync(join(process.cwd(), ...segments), "utf8");
const portal = read("src", "modules", "coordination", "CoordinationPortal.tsx");
const students = read("src", "modules", "coordination", "CoordinationStudents.tsx");
const control = read("src", "modules", "coordination", "CoordinationControl.tsx");
const dashboard = read("src", "modules", "coordination", "CoordinationDashboard.tsx");
const messages = read("src", "modules", "coordination", "CoordinationMessage.tsx");
const menu = read("src", "modules", "coordination", "CoordinationMenu.tsx");
const recipientApi = read("api", "coordination-message-recipients.js");
const yearApi = read("api", "_lib", "coordinationSchoolYearsHandler.js");
const managementApi = read("api", "manage-coordination.js");
const readModel = read("src", "services", "coordinationReadModel.ts");
const subManagement = read("src", "modules", "coordination", "SubCoordinationManagement.tsx");
const auth = read("src", "services", "auth.ts");
const rules = read("firestore.rules");

describe("finalisation du module Coordination", () => {
  it("conserve cinq onglets et raccorde Message et les six Drawers du Menu", () => {
    expect(portal).toContain("<CoordinationMessage");
    expect(portal).toContain("<CoordinationMenu");
    for (const label of ["Types de frais", "Rapport financier", "Personnels", "Année scolaire", "Paramètres coordination", "Historique"]) expect(menu).toContain(label);
  });

  it("propose uniquement les sept catégories de destinataires attendues", () => {
    for (const role of ["school_admin", "discipline_director", "study_director", "cashier", "teacher", "parent", "secretary"]) expect(messages).toContain(`${role}:`);
    expect(messages).toContain("sending ||");
  });

  it("efface uniquement le succès de messagerie avec le timer partagé et nettoyable", () => {
    expect(messages).toContain("useAutoDismissMessage(success");
    expect(messages).toContain("SUCCESS_MESSAGE_DURATION_MS");
    expect(messages).not.toContain("useAutoDismissMessage(error");
  });

  it("revalide côté serveur l'école, le rôle et chaque destinataire", () => {
    expect(recipientApi).toContain("resolveCoordinationSchoolScope");
    expect(recipientApi).toContain("ALLOWED_ROLES");
    expect(recipientApi).toContain("school-outside-coordination");
    expect(recipientApi).toContain("invalid-recipient");
    expect(recipientApi).toContain("coordinationMessageRequests");
    expect(recipientApi).toContain("batch.create(requestRef");
    expect(recipientApi).toContain('return await (req.method === "GET"');
  });

  it("reste compatible avec la limite Vercel Hobby de douze fonctions", () => {
    const functions = readdirSync(join(process.cwd(), "api"), { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".js"));
    expect(functions.length).toBeLessThanOrEqual(12);
  });

  it("gouverne les années globalement, sans écraser une année existante", () => {
    expect(yearApi).toContain('action === "close"');
    expect(yearApi).toContain('action === "open"');
    expect(yearApi).toContain("transaction.create(yearRef");
    expect(yearApi).toContain("referenceSchoolYear");
    expect(yearApi).toContain('"active-year-conflict"');
    expect(yearApi).toContain("resolveCoordinationSchoolScope");
    expect(yearApi).not.toContain("input.schoolIds");
  });

  it("synchronise atomiquement le rattachement dénormalisé utilisé par le verrouillage Admin", () => {
    expect(managementApi).toContain("activeCoordinationId: coordinationId");
    expect(managementApi).toContain("activeCoordinationId: null");
    expect(managementApi).toContain("coordination.school.removed");
  });

  it("maintient les vues financières et personnels en lecture seule avec exports", () => {
    expect(menu).toContain("loadCoordinationReadModel");
    for (const kind of ["fees", "finance", "personnel", "years", "history"]) expect(menu).toContain(`exportPdf("${kind}")`);
    expect(portal).toContain("<CoordinationDashboard");
    expect(dashboard).toContain("exportCoordinationDashboardPdf");
    expect(students).toMatch(/<PdfButton [^\n]*busy=\{exporting\} \/>/); // 18/12/2026 : chargement officiel dans le bouton PDF
    expect(menu).not.toContain("Créer un paiement");
    expect(menu).not.toContain("Ajouter une dépense");
    expect(menu).toContain('aria-label="Filtrer par rôle"');
    expect(menu).toContain('aria-label="Filtrer par statut"');
    expect(menu).toContain("principalCoordinatorName");
  });

  it("expose la création dans l'historique et dérive une année de référence initiale", () => {
    expect(managementApi).toContain("coordinationId: coordinationRef.id");
    expect(managementApi).toContain('action: "Création Coordination"');
    expect(yearApi).toContain("configuredReferenceYear || rows.find");
    expect(menu).toContain("item.coordinationId === coordination.id");
    expect(readModel).not.toContain("!coordinationId || schoolIds.length === 0");
  });

  it("borne les lectures multi-écoles par lots et pages", () => {
    expect(readModel).toContain("mapCoordinationSchoolBatches(schoolIds, isDelegate");
    expect(readModel).toContain("limit(500)");
    expect(readModel).toContain("startAfter(cursor)");
    expect(recipientApi).toContain("limit(500)");
    expect(portal).toContain("coordinationSchoolBatches(schoolIds, user.role === \"sub_coordination_admin\")");
    expect(portal).toContain("loaded.size === chunks.length");
    expect(portal).toContain("chunks.flatMap((_, batchIndex) => loaded.get(batchIndex) ?? [])");
    expect(portal).toContain("loaded.delete(index); setSchools([])");
    expect(portal).toContain("revision === relationRevision");
    expect(portal).toContain("stopSchoolListeners.forEach((stop) => stop())");
  });

  it("partage les cinq onglets avec le Sous-coordinateur", () => {
    expect(portal).toContain('"sub_coordination_admin"');
    expect(auth).toContain('role === "sub_coordination_admin"');
    for (const tab of ["dashboard", "students", "control", "messages", "menu"]) expect(portal).toContain(`id: "${tab}" as const`);
    expect(portal).toContain("<MobileBottomNavigation");
    expect(menu).toContain('user.role === "coordination_admin" ? [["subCoordinations"');
  });

  it("réutilise les champs et helpers Acadéa pour créer une Sous-coordination", () => {
    for (const label of ["<PersonNameFields", "Téléphone", "E-mail", "Mot de passe temporaire", "Circonscription", "Écoles à superviser"]) expect(subManagement).toContain(label);
    expect(subManagement).toContain("temporaryPasswordAfterPhoneChange");
    expect(subManagement).toContain("MultiSelectDropdown");
    expect(subManagement).toContain("schoolIds.length");
  });

  it("centralise le périmètre serveur et garde l’année en lecture seule", () => {
    expect(recipientApi).toContain("resolveCoordinationSchoolScope");
    expect(yearApi).toContain("requireActiveCoordinationActor");
    expect(yearApi).toContain('caller.role !== "coordination_admin"');
    expect(menu).toContain("Consultation uniquement");
    expect(rules).toContain("function subCoordinator()");
    expect(rules).toContain("subCoordinationSchools");
  });

  it("alimente le Dashboard, les élèves, la messagerie et les PDF depuis le même périmètre délégué", () => {
    expect(portal).toContain('relationCollection = user.role === "sub_coordination_admin" ? "subCoordinationSchools" : "coordinationSchools"');
    expect(portal).toContain("const activeSchools = useMemo");
    expect(portal).toContain("const supervisionScope = useMemo");
    expect(dashboard).toContain("buildCoordinationDashboardStats");
    expect(dashboard).toContain('user.role === "sub_coordination_admin" ? "Toutes mes écoles" : "Toutes les écoles"');
    expect(portal).toContain("<CoordinationStudents");
    expect(portal).toContain("<CoordinationControl");
    expect(portal).toContain("<CoordinationMessage schools={activeSchools}");
    expect(portal).toContain("<CoordinationMenu");
  });

  it("maintient un en-tête Coordination fixe avec actualisation et boîte temps réel", () => {
    expect(portal).toContain('className="sticky top-0 z-20 w-full border-b');
    expect(portal).toContain('className="flex flex-wrap');
    expect(portal).toContain("<RefreshArrow onRefresh={refreshCoordination}");
    expect(portal).toContain('aria-label="Messagerie"');
    expect(portal).toContain("useCoordinationInbox");
    expect(portal).toContain("inbox.unreadCount");
    expect(portal).toContain("<MessagingDrawerShell");
    expect(portal).toContain("refreshToken={refreshToken}");
  });

  it("partage le modèle de supervision au lieu de relire le Dashboard", () => {
    expect(portal).toContain("loadCoordinationDashboardReadModel");
    expect(portal).toContain("model={supervisionModel}");
    expect(dashboard).not.toContain("loadCoordinationDashboardReadModel");
  });

  it("maintient Contrôle en lecture seule sans avertissement ni service de mutation", () => {
    expect(control).not.toContain("Avertissement");
    expect(control).not.toContain("createPaymentTransaction");
    expect(control).not.toContain("updatePaymentTransaction");
    expect(control).not.toContain("deleteFinancialTransaction");
    expect(control).toContain("CoordinationStudentRecord");
  });

  it("place le Menu verticalement et réutilise le bouton Déconnexion partagé", () => {
    // 14/12/2026 : Menu en familles commun (une carte sous l'autre), qui contient le bouton Déconnexion partagé.
    expect(menu).toContain("<RoleMenuFamilies role={user.role} onLogout={onLogout}");
    expect(read("src", "modules", "menu", "RoleMenuFamilies.tsx")).toContain("<LogoutButton onClick={onLogout} />");
    expect(menu).not.toContain("sm:grid-cols-2 lg:grid-cols-3");
  });

  it("gère création, périmètre, transfert et cycle de vie via l’API existante", () => {
    for (const action of ["create-sub-coordination", "add-sub-school", "remove-sub-school", "transfer-sub-school", "archive-sub-coordination", "reactivate-sub-coordination"]) expect(managementApi).toContain(action);
    expect(managementApi).toContain('role: "sub_coordination_admin"');
    expect(managementApi).toContain("subCoordinationId");
    expect(managementApi).toContain("transaction.update(existing.ref, { active: false");
    expect(managementApi).toContain("auth.deleteUser(authUser.uid)");
  });
});
