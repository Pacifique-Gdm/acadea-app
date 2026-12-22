import { forgetInternetWitness, noteInternetWorks } from "../utils/internetWitness";
import { initializeApp } from "firebase/app";
import { doc, onSnapshot } from "firebase/firestore";
import { auth, db, firebaseConfig, firebaseReady } from "../firebase";
import type { AppUser, Role } from "../types";
import { markAuthStep, measureAuthStep } from "../utils/authPerformance";
import { normalizeSectionIds } from "../utils/userSections";
import { forgetTokenThenSignOut } from "./signOutSequence";
import { applyPdfVectorTrialClaims } from "../utils/pdfVectorTrial";
import { ADVISOR_ROLES, ADVISOR_ROUTE, isAdvisorRole } from "../utils/advisorRoles";

interface FirebaseAuthModule {
  signInWithEmailAndPassword: (authInstance: unknown, email: string, password: string) => Promise<{ user: FirebaseUser }>;
  createUserWithEmailAndPassword: (authInstance: unknown, email: string, password: string) => Promise<{ user: FirebaseUser }>;
  initializeAuth: (appInstance: unknown, options: { persistence: unknown }) => unknown;
  inMemoryPersistence: unknown;
  getIdToken: (user: unknown, forceRefresh?: boolean) => Promise<string>;
  getIdTokenResult: (user: unknown) => Promise<{ claims: Record<string, unknown> }>;
  onAuthStateChanged: (authInstance: unknown, next: (user: FirebaseUser | null) => void, error?: (error: unknown) => void) => () => void;
  sendPasswordResetEmail: (authInstance: unknown, email: string) => Promise<void>;
  signOut: (authInstance: unknown) => Promise<void>;
}

export const ARCHIVED_TEACHER_LOGIN_MARKER = "archived-teacher-account";

type FirebaseUser = {
  uid: string;
  email: string | null;
};

type RawAppUser = Omit<AppUser, "role" | "schoolId"> & {
  role: AppUser["role"] | "admin" | "superadmin";
  schoolId?: string;
  tenantId?: string;
  organisationId?: string;
  organizationId?: string;
  coordinationId?: string;
  subCoordinationId?: string;
};

function assertFirebaseAuthReady() {
  if (!firebaseReady || !auth || !db) {
    throw new Error("Le service de connexion est indisponible. Veuillez réessayer.");
  }
}

function isRole(role: unknown): role is AppUser["role"] | "admin" | "superadmin" {
  return ["super_admin", "coordination_admin", "sub_coordination_admin", "school_admin", "cashier", "discipline_director", "study_director", "secretary", "teacher", "parent", "admin", "superadmin", ...ADVISOR_ROLES].includes(String(role));
}

function recordedSectionIds(user: RawAppUser): string[] {
  const ids: unknown = user.sectionIds;
  if (Array.isArray(ids) && ids.length > 0) return ids.map((value) => String(value));
  return typeof user.section === "string" ? [user.section] : [];
}

function normalizeUserProfile(user: RawAppUser): AppUser {
  const normalizedRole = user.role === "superadmin" ? "super_admin" : user.role === "admin" ? "school_admin" : user.role;
  const normalizedSchoolId = user.schoolId ?? user.tenantId ?? user.organisationId ?? user.organizationId;

  return {
    ...user,
    role: normalizedRole,
    schoolId: normalizedSchoolId,
    coordinationId: user.coordinationId,
    subCoordinationId: user.subCoordinationId,
    sectionIds: normalizeSectionIds(user.sectionIds ?? []),
    section: normalizeSectionIds(user.section ? [user.section] : [])[0],
    // Sections telles qu'écrites sur le compte, lues comme la règle Firestore du calendrier (sectionIds, sinon section).
    recordedSectionIds: recordedSectionIds(user),
  } as AppUser;
}

export function mergeRealtimeUserProfile(resolvedUser: AppUser, profile: Record<string, unknown>): AppUser {
  return normalizeUserProfile({
    ...resolvedUser,
    ...profile,
    id: resolvedUser.id,
    role: resolvedUser.role,
    schoolId: resolvedUser.schoolId,
    coordinationId: resolvedUser.coordinationId,
    subCoordinationId: resolvedUser.subCoordinationId,
  } as RawAppUser);
}

export const AUTH_BOOTSTRAP_WATCHDOG_MS = 15_000;

function resolveFirebaseUserProfile(firebaseUser: FirebaseUser, firestoreDocument: Record<string, unknown>, claims: Record<string, unknown>) {
  assertFirebaseAuthReady();

  if (!isRole(claims.role)) {
    throw new Error("Connexion refusée : votre profil d'accès est incomplet.");
  }

  if ((["school_admin", "cashier", "discipline_director", "study_director", "secretary", "teacher", "admin"].includes(String(claims.role)) || isAdvisorRole(String(claims.role))) && typeof claims.schoolId !== "string") {
    throw new Error("Connexion refusée : votre établissement n'est pas renseigné.");
  }
  if (["coordination_admin", "sub_coordination_admin"].includes(String(claims.role)) && typeof claims.coordinationId !== "string") {
    throw new Error("Connexion refusée : votre Coordination n'est pas renseignée.");
  }
  if (claims.role === "sub_coordination_admin" && typeof claims.subCoordinationId !== "string") {
    throw new Error("Connexion refusée : votre Sous-coordination n'est pas renseignée.");
  }

  if (claims.role === "parent" && (typeof claims.schoolId !== "string" || typeof claims.parentId !== "string")) {
    throw new Error("Connexion refusée : votre profil Parent est incomplet.");
  }

  if (firestoreDocument.status === "inactive" || firestoreDocument.active === false) {
    throw new Error(claims.role === "teacher" ? ARCHIVED_TEACHER_LOGIN_MARKER : "Votre compte n’est plus actif dans cet établissement.");
  }
  markAuthStep("auth:role-resolved");
  const rawProfile = {
    ...firestoreDocument,
    id: firebaseUser.uid,
    email: firebaseUser.email ?? (typeof firestoreDocument.email === "string" ? firestoreDocument.email : ""),
    role: claims.role,
    schoolId: claims.schoolId,
    parentId: claims.parentId,
    tenantId: claims.tenantId,
    organisationId: claims.organisationId,
    organizationId: claims.organizationId,
    coordinationId: claims.coordinationId,
    subCoordinationId: claims.subCoordinationId,
  };

  return normalizeUserProfile(rawProfile as RawAppUser);
}

export async function signIn(email: string, password: string) {
  assertFirebaseAuthReady();

  const authModule = (await import("firebase/auth")) as unknown as FirebaseAuthModule;
  await authModule.signInWithEmailAndPassword(auth, email, password);
}

export async function signOutUser() {
  assertFirebaseAuthReady();

  const authModule = (await import("firebase/auth")) as unknown as FirebaseAuthModule;
  // Lot 24 : le jeton push de cet appareil est retiré avant la déconnexion.
  // P4, lot 1 : sans réseau ce retrait ne se termine jamais ; il est donc borné (3 s) et `signOut` est toujours appelé.
  const uid = (auth as { currentUser?: { uid?: string } } | undefined)?.currentUser?.uid;
  await forgetTokenThenSignOut({
    forget: uid ? () => import("./pushNotifications").then((module) => module.forgetDevicePushToken(uid)) : undefined,
    signOut: () => authModule.signOut(auth),
  });
}

export async function createFirebaseAuthUser(email: string, password: string) {
  assertFirebaseAuthReady();

  const authModule = (await import("firebase/auth")) as unknown as FirebaseAuthModule;
  const secondaryApp = initializeApp(firebaseConfig, `user-create-${crypto.randomUUID()}`);
  const secondaryAuth = authModule.initializeAuth(secondaryApp, { persistence: authModule.inMemoryPersistence });
  const credential = await authModule.createUserWithEmailAndPassword(secondaryAuth, email, password);
  await authModule.signOut(secondaryAuth);

  return credential.user.uid;
}

export async function sendPasswordReset(email: string) {
  assertFirebaseAuthReady();

  const authModule = (await import("firebase/auth")) as unknown as FirebaseAuthModule;
  await authModule.sendPasswordResetEmail(auth, email);
}

export async function getCurrentFirebaseIdToken() {
  assertFirebaseAuthReady();

  const currentUser = (auth as { currentUser?: unknown | null }).currentUser;
  if (!currentUser) {
    throw new Error("Connexion requise.");
  }

  const authModule = (await import("firebase/auth")) as unknown as FirebaseAuthModule;
  const token = await authModule.getIdToken(currentUser, true).catch((error: unknown) => {
    if (/network-request-failed/.test(String((error as { code?: unknown } | null)?.code))) forgetInternetWitness();
    throw error;
  });
  // Google vient de répondre : Internet marche sur cet appareil.
  noteInternetWorks();
  return token;
}

export async function subscribeToFirebaseUser(
  onUser: (user: AppUser | null) => void,
  onError: (error: unknown) => void,
) {
  assertFirebaseAuthReady();

  const authModule = (await import("firebase/auth")) as unknown as FirebaseAuthModule;
  let profileUnsubscribe: (() => void) | undefined;
  let bootstrapWatchdog: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;

  const stopProfileBootstrap = () => {
    profileUnsubscribe?.();
    profileUnsubscribe = undefined;
    if (bootstrapWatchdog) clearTimeout(bootstrapWatchdog);
    bootstrapWatchdog = undefined;
  };

  const failBootstrap = (error: unknown, expectedGeneration: number) => {
    if (generation !== expectedGeneration) return;
    generation += 1;
    stopProfileBootstrap();
    onError(error);
  };

  markAuthStep("auth:subscribe-start");
  const authUnsubscribe = authModule.onAuthStateChanged(
    auth,
    (firebaseUser) => {
      generation += 1;
      const currentGeneration = generation;
      stopProfileBootstrap();
      markAuthStep("auth:state-resolved");
      measureAuthStep("auth:state-wait", "auth:subscribe-start", "auth:state-resolved");
      if (!firebaseUser) {
        applyPdfVectorTrialClaims(null);
        onUser(null);
        return;
      }

      markAuthStep("auth:identity-start");
      markAuthStep("auth:profile-listener-start");
      const claimsPromise = authModule.getIdTokenResult(firebaseUser)
        .then((result) => {
          markAuthStep("auth:claims-loaded");
          measureAuthStep("auth:claims-wait", "auth:identity-start", "auth:claims-loaded");
          applyPdfVectorTrialClaims(result.claims);
          return result.claims;
        })
        .catch(() => ({} as Record<string, unknown>));
      let resolvedUser: AppUser | undefined;
      let initialResolution: Promise<void> | undefined;

      bootstrapWatchdog = setTimeout(() => {
        failBootstrap(new Error("La préparation de votre session a expiré. Vérifiez votre connexion puis réessayez."), currentGeneration);
      }, AUTH_BOOTSTRAP_WATCHDOG_MS);

      profileUnsubscribe = onSnapshot(doc(db!, "users", firebaseUser.uid), (snapshot) => {
        if (generation !== currentGeneration) return;
        const profile = snapshot.data();
        if (!snapshot.exists()) {
          // An empty local Firestore cache is not proof that a profile was deleted.
          // In particular, the offline shell can reopen without a cached users/{uid}
          // document while Firebase Auth still has a valid persisted identity.
          if (snapshot.metadata.fromCache) {
            if (navigator.onLine === false) {
              failBootstrap(new Error("La préparation de votre session a expiré. Vérifiez votre connexion puis réessayez."), currentGeneration);
            }
            return;
          }
          console.error("[Acadéa auth] Profil utilisateur introuvable.", { code: "auth/profile-not-found" });
          failBootstrap(new Error("Aucun profil Acadéa n'est associé à ce compte."), currentGeneration);
          void authModule.signOut(auth);
          return;
        }
        if (profile?.status === "inactive" || profile?.active === false) {
          failBootstrap(new Error(profile?.role === "teacher" ? ARCHIVED_TEACHER_LOGIN_MARKER : "Votre compte n’est plus actif dans cet établissement."), currentGeneration);
          void authModule.signOut(auth);
          return;
        }
        if (resolvedUser) {
          onUser(mergeRealtimeUserProfile(resolvedUser, profile ?? {}));
          return;
        }
        if (initialResolution) return;
        markAuthStep("auth:profile-loaded");
        measureAuthStep("auth:profile-wait", "auth:profile-listener-start", "auth:profile-loaded");
        initialResolution = claimsPromise.then((claims) => {
          if (generation !== currentGeneration) return;
          resolvedUser = resolveFirebaseUserProfile(firebaseUser, profile ?? {}, claims);
          if (bootstrapWatchdog) clearTimeout(bootstrapWatchdog);
          bootstrapWatchdog = undefined;
          markAuthStep("auth:identity-ready");
          measureAuthStep("auth:identity-total", "auth:identity-start", "auth:identity-ready");
          onUser(resolvedUser);
        }).catch((error) => {
          failBootstrap(error, currentGeneration);
          void authModule.signOut(auth);
        });
      }, (error) => failBootstrap(error, currentGeneration));
    },
    (error) => {
      generation += 1;
      stopProfileBootstrap();
      onError(error);
    },
  );
  return () => { generation += 1; stopProfileBootstrap(); authUnsubscribe(); };
}

export function canEnterRoute(user: AppUser | null, route: string) {
  if (!user) return false;
  if (user.status === "inactive" || user.active === false) return false;
  if (route === "/platform") return user.role === "super_admin";
  if (route === "/coordination") return ["coordination_admin", "sub_coordination_admin"].includes(user.role) && Boolean(user.coordinationId) && (user.role !== "sub_coordination_admin" || Boolean(user.subCoordinationId));
  if (route === "/studies") return user.role === "study_director" && Boolean(user.schoolId);
  if (route === "/teacher") return user.role === "teacher" && Boolean(user.schoolId);
  if (route === ADVISOR_ROUTE) return isAdvisorRole(user.role) && Boolean(user.schoolId);
  if (route === "/dashboard") return ["school_admin", "cashier", "discipline_director", "secretary"].includes(user.role) && Boolean(user.schoolId);

  return false;
}

export function validateSchoolAdmin(user: AppUser) {
  return user.role === "school_admin" && Boolean(user.schoolId) && user.status !== "inactive" && user.active !== false;
}

export function validateSchoolStaff(user: AppUser) {
  return ["school_admin", "cashier"].includes(user.role) && Boolean(user.schoolId) && user.status !== "inactive" && user.active !== false;
}

export function validateDisciplineDirector(user: AppUser) {
  return user.role === "discipline_director" && Boolean(user.schoolId) && user.status !== "inactive" && user.active !== false;
}

export function validateStudyDirector(user: AppUser) {
  return user.role === "study_director" && Boolean(user.schoolId) && user.status !== "inactive" && user.active !== false;
}

/** Lots 10 et 11 : compte conseiller actif d'une école. */
export function validateAdvisor(user: AppUser) {
  return isAdvisorRole(user.role) && Boolean(user.schoolId) && user.status !== "inactive" && user.active !== false;
}

export function validateTeacher(user: AppUser) {
  return user.role === "teacher" && Boolean(user.schoolId) && user.status !== "inactive" && user.active !== false;
}

export function validateSecretary(user: AppUser) {
  return user.role === "secretary" && Boolean(user.schoolId) && user.status !== "inactive" && user.active !== false;
}

export function validateParent(user: AppUser) {
  return user.role === "parent" && Boolean(user.schoolId) && Boolean(user.parentId) && user.status !== "inactive" && user.active !== false;
}

export function validatePlatformAdmin(user: AppUser) {
  return user.role === "super_admin";
}

export function validateCoordinator(user: AppUser) {
  return ["coordination_admin", "sub_coordination_admin"].includes(user.role)
    && Boolean(user.coordinationId)
    && (user.role !== "sub_coordination_admin" || Boolean(user.subCoordinationId))
    && user.status !== "inactive"
    && user.active !== false;
}

export function getDefaultRoute(role: Role) {
  if (role === "super_admin") return "/platform";
  if (role === "coordination_admin" || role === "sub_coordination_admin") return "/coordination";
  if (role === "study_director") return "/studies";
  if (role === "teacher") return "/teacher";
  if (isAdvisorRole(role)) return ADVISOR_ROUTE;
  return "/dashboard";
}
