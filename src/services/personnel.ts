import { collection, doc, onSnapshot, query, where } from "@firebase/firestore";
import type { Firestore } from "@firebase/firestore";
import { db, firebaseReady } from "../firebase";
import type { AppUser, PersonnelProfile, Role, SchoolSection, ServicePersonnel } from "../types";
import { resolveApiUrl } from "../config/apiUrl";
import { getCurrentFirebaseIdToken } from "./auth";
import { apiErrorMessage } from "../utils/rateLimitErrors";
import { subscribeToScopedTeacherAccounts, type TeacherReadScope } from "./teacherAccounts";

export const INTERNAL_PERSONNEL_ROLES = ["school_admin", "cashier", "discipline_director", "study_director", "secretary", "teacher"] as const satisfies readonly Role[];
export type InternalPersonnelRole = typeof INTERNAL_PERSONNEL_ROLES[number];
// Lots 10 et 11 : comptes conseillers, listés à part pour l'administrateur (liste ci-dessus inchangée).
export const ADVISOR_PERSONNEL_ROLES = ["pedagogical_advisor", "orientation_advisor"] as const satisfies readonly Role[];
export type PersonnelRecord = AppUser | ServicePersonnel;
export const isServicePersonnel = (personnel: PersonnelRecord): personnel is ServicePersonnel => "kind" in personnel && personnel.kind === "service";

export const personnelRoleLabels: Record<InternalPersonnelRole | typeof ADVISOR_PERSONNEL_ROLES[number], string> = {
  school_admin: "Administrateur",
  cashier: "Caissier",
  discipline_director: "Directeur de discipline",
  study_director: "Directeur des études",
  secretary: "Secrétaire",
  teacher: "Enseignant",
  pedagogical_advisor: "Conseiller pédagogique",
  orientation_advisor: "Conseiller d'orientation",
};

export function personnelJobTitleLabel(jobTitle: string, hasAccount: boolean): string {
  if (!hasAccount) return jobTitle;
  if (jobTitle === "director_of_studies") return personnelRoleLabels.study_director;
  if (jobTitle === "school_admin") return "Administrateur scolaire";
  return personnelRoleLabels[jobTitle as InternalPersonnelRole] ?? jobTitle;
}

export function isInternalPersonnel(user: AppUser): user is AppUser & { role: InternalPersonnelRole } {
  return Boolean(user.schoolId) && INTERNAL_PERSONNEL_ROLES.includes(user.role as InternalPersonnelRole);
}

export function isArchivedPersonnel(user: PersonnelRecord) {
  return user.status === "inactive" || (user as AppUser & { active?: boolean }).active === false;
}

export type PersonnelIdentity = { lastName: string; middleName: string; firstName: string };

export function personnelIdentity(user: PersonnelRecord, profile?: Partial<PersonnelProfile>): PersonnelIdentity {
  if (profile?.lastName || profile?.middleName || profile?.firstName) {
    return {
      lastName: profile.lastName ?? "",
      middleName: profile.middleName ?? "",
      firstName: profile.firstName ?? "",
    };
  }
  // 10/12/2026 : compte créé avec les 3 cases (enregistrées sur le compte) : on les reprend.
  if (user.lastName || user.middleName || user.firstName) return { lastName: user.lastName ?? "", middleName: user.middleName ?? "", firstName: user.firstName ?? "" };
  // Les anciens comptes n'ont qu'un nom complet. On le conserve sans inventer
  // une séparation Nom/Post-nom/Prénom potentiellement erronée.
  return { lastName: user.name ?? "", middleName: "", firstName: "" };
}

export function personnelDisplayName(identity: PersonnelIdentity) {
  return [identity.lastName, identity.middleName, identity.firstName].map((value) => value.trim()).filter(Boolean).join(" ");
}

export function normalizePersonnelSnapshot(users: readonly AppUser[]) {
  const byUid = new Map<string, AppUser>();
  users.filter(isInternalPersonnel).forEach((user) => {
    if (!byUid.has(user.id)) byUid.set(user.id, user);
  });
  return [...byUid.values()];
}

export function subscribeToSchoolPersonnel(input: { user: AppUser; schoolId: string; teacherScope?: TeacherReadScope; onData: (users: AppUser[]) => void; onError: (error: Error) => void }) {
  if (!firebaseReady || !db || !["school_admin", "study_director"].includes(input.user.role) || input.user.status === "inactive" || input.user.active === false || input.user.schoolId !== input.schoolId) return () => undefined;
  const roles = input.user.role === "study_director" ? ["teacher"] : [...INTERNAL_PERSONNEL_ROLES];
  const database = db as unknown as Firestore;
  if (input.user.role === "study_director") {
    // 14/12/2026 : Directeur limité à ses sections : enseignants lus section par section ; sans section : aucun.
    return subscribeToScopedTeacherAccounts(database, input.schoolId, input.teacherScope ?? { kind: "school" }, () => onSnapshot(
      query(collection(database, "users"), where("schoolId", "==", input.schoolId), where("role", "in", roles)),
      (snapshot) => input.onData(normalizePersonnelSnapshot(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as AppUser))),
      input.onError,
    ), (users) => input.onData(normalizePersonnelSnapshot(users)), input.onError);
  }
  // Lots 10 et 11 : les comptes conseillers sont lus par une seconde requête (règle ajoutée à part) ;
  // la requête existante du personnel reste exactement la même.
  let staff: AppUser[] | undefined, advisors: AppUser[] | undefined;
  const emit = () => { if (staff && advisors) input.onData([...normalizePersonnelSnapshot(staff), ...advisors.filter((item) => Boolean(item.schoolId) && !staff!.some((other) => other.id === item.id))]); };
  const stopStaff = onSnapshot(
    query(collection(database, "users"), where("schoolId", "==", input.schoolId), where("role", "in", roles)),
    (snapshot) => { staff = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as AppUser); emit(); },
    input.onError,
  );
  const stopAdvisors = onSnapshot(
    query(collection(database, "users"), where("schoolId", "==", input.schoolId), where("role", "in", [...ADVISOR_PERSONNEL_ROLES])),
    (snapshot) => { advisors = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as AppUser); emit(); },
    // Règle pas encore publiée : la liste du personnel s'affiche quand même, sans les conseillers.
    () => { advisors = []; emit(); },
  );
  return () => { stopStaff(); stopAdvisors(); };
}

// 19/12/2026 : la même lecture donne aussi le matricule de TOUS les comptes du personnel (onMatricules),
// pour l'afficher dans la liste de l'Administrateur. Aucune lecture en plus, aucune règle changée.
export function subscribeToServicePersonnel(input: { user: AppUser; schoolId: string; onData: (personnel: ServicePersonnel[]) => void; onError: (error: Error) => void; onMatricules?: (matricules: Record<string, string>) => void }) {
  if (!firebaseReady || !db || input.user.role !== "school_admin" || input.user.schoolId !== input.schoolId || input.user.status === "inactive" || input.user.active === false) return () => undefined;
  return onSnapshot(
    query(collection(db as unknown as Firestore, "personnelProfiles"), where("schoolId", "==", input.schoolId)),
    (snapshot) => {
      const profiles = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as ServicePersonnel);
      input.onMatricules?.(personnelMatriculeMap(profiles));
      input.onData(profiles.filter((item) => item.kind === "service"));
    },
    input.onError,
  );
}

/** Fiches du personnel → { identifiant : matricule } (seulement celles qui ont un matricule). */
export function personnelMatriculeMap(profiles: Array<{ id: string; personnelId?: string; matricule?: string }>) {
  const map: Record<string, string> = {};
  for (const profile of profiles) if (profile.matricule) map[profile.personnelId || profile.id] = profile.matricule;
  return map;
}

/** Matricule d'un membre du personnel : celui du compte, sinon celui de sa fiche. */
export function personnelMatricule(item: { id: string; matricule?: string }, matricules: Record<string, string> = {}, profile?: { matricule?: string }) {
  return profile?.matricule || item.matricule || matricules[item.id] || "";
}

async function requestServicePersonnel(input: Record<string, unknown>) {
  const token = await getCurrentFirebaseIdToken();
  const response = await fetch(resolveApiUrl("/api/provision-school-account"), {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const payload = await response.json().catch(() => ({})) as { personnel?: ServicePersonnel; error?: string; code?: string };
  if (!response.ok) throw new Error(apiErrorMessage(response.status, payload, "Gestion du personnel impossible."));
  if (!payload.personnel) throw new Error("Réponse de gestion du personnel incomplète.");
  return payload.personnel;
}

export function createServicePersonnel(input: { schoolId: string; name: string; nameParts?: { lastName: string; middleName: string; firstName: string }; gender?: string; phone: string; jobTitle: string; otherJobTitle?: string }) {
  return requestServicePersonnel({ action: "create-service-personnel", ...input });
}

export function updateServicePersonnel(input: { schoolId: string; personnelId: string; name: string; phone: string; sectionIds: SchoolSection[]; profile: Partial<PersonnelProfile> }) {
  return requestServicePersonnel({ action: "update-personnel", ...input });
}

export function changeServicePersonnelStatus(input: { schoolId: string; personnelId: string; archive: boolean }) {
  return requestServicePersonnel({ action: input.archive ? "archive-personnel" : "reactivate-personnel", schoolId: input.schoolId, personnelId: input.personnelId });
}

export function subscribeToPersonnelProfile(input: { user: AppUser; schoolId: string; personnelId: string; onData: (profile?: PersonnelProfile) => void; onError: (error: Error) => void }) {
  if (!firebaseReady || !db || !["school_admin", "study_director"].includes(input.user.role) || input.user.schoolId !== input.schoolId) return () => undefined;
  return onSnapshot(doc(db as unknown as Firestore, "personnelProfiles", input.personnelId), (snapshot) => {
    const data = snapshot.data();
    input.onData(snapshot.exists() && data?.schoolId === input.schoolId ? ({ id: snapshot.id, ...data } as PersonnelProfile) : undefined);
  }, input.onError);
}

type PersonnelAction = "update-personnel" | "archive-personnel" | "reactivate-personnel";
async function requestPersonnelAction(input: { action: PersonnelAction; schoolId: string; personnelId: string; name?: string; phone?: string; email?: string; section?: SchoolSection | null; sectionIds?: SchoolSection[]; profile?: Partial<PersonnelProfile> }) {
  const token = await getCurrentFirebaseIdToken();
  const response = await fetch(resolveApiUrl("/api/provision-school-account"), {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const payload = await response.json().catch(() => ({})) as { user?: AppUser; authStatus?: "disabled" | "enabled"; error?: string; code?: string };
  if (!response.ok) throw new Error(apiErrorMessage(response.status, payload, "Gestion du personnel impossible."));
  if (!payload.user) throw new Error("Réponse de gestion du personnel incomplète.");
  return payload;
}

export function updatePersonnel(input: { schoolId: string; personnelId: string; name: string; phone: string; email: string; section?: SchoolSection | null; sectionIds?: SchoolSection[]; profile?: Partial<PersonnelProfile> }) {
  return requestPersonnelAction({ action: "update-personnel", ...input });
}

export function archivePersonnel(input: { schoolId: string; personnelId: string }) {
  return requestPersonnelAction({ action: "archive-personnel", ...input });
}

// 14/12/2026 (oui de Pacifique) : `sectionIds` obligatoire pour réactiver un compte d'un rôle à sections qui n'en a aucune.
export function reactivatePersonnel(input: { schoolId: string; personnelId: string; sectionIds?: SchoolSection[] }) {
  return requestPersonnelAction({ action: "reactivate-personnel", ...input });
}
