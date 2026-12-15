import { collection, doc, onSnapshot, query, where } from "@firebase/firestore";
import type { Firestore } from "@firebase/firestore";
import { db } from "../firebase";
import type { AppUser, School, SchoolSection } from "../types";
import { visibilitySections } from "../utils/sectionAuthority";
import { NO_SECTION } from "../utils/sectionRoles";
import { userSectionIds } from "../utils/userSections";

/**
 * 14/12/2026 : quels comptes enseignants un compte lit dans la base (règle unique des sections).
 * - « school » : toute l'école (Administrateur, et Directeur ou Préfet qui couvre toutes les sections) ;
 * - « sections » : seulement les enseignants de ses sections (Directeur limité) ;
 * - « none » : aucun (compte de Direction sans section).
 * Sans école connue : toute l'école, comme avant.
 */
export type TeacherReadScope = { kind: "school" } | { kind: "none" } | { kind: "sections"; sections: SchoolSection[] };

export function teacherReadScope(
  user: Pick<AppUser, "role" | "section" | "sectionIds">,
  school?: Pick<School, "educationLevels" | "schoolType">,
): TeacherReadScope {
  if (user.role !== "study_director" || !school) return { kind: "school" };
  const scope = visibilitySections(user, school);
  if (!scope.length) return { kind: "school" };
  const sections = scope.filter((section) => section !== NO_SECTION);
  return sections.length ? { kind: "sections", sections } : { kind: "none" };
}

export function teacherReadScopeKey(scope: TeacherReadScope) {
  return scope.kind === "sections" ? `sections:${scope.sections.join(",")}` : scope.kind;
}

export function teacherReadScopeFromKey(key: string): TeacherReadScope {
  if (key === "none") return { kind: "none" };
  if (key.startsWith("sections:")) return { kind: "sections", sections: key.slice("sections:".length).split(",") as SchoolSection[] };
  return { kind: "school" };
}

/**
 * Lit, en temps réel, les comptes enseignants des sections données, section par section :
 * 1) par le champ « section » (anciens comptes, qui n'ont que ce champ) ;
 * 2) par la liste « sectionIds » (enseignants de plusieurs sections).
 * Les deux lectures doivent réussir : si l'une est refusée, l'écran affiche une erreur (avec « Réessayer »),
 * jamais une liste incomplète présentée comme complète.
 * Un compte n'est gardé que s'il a au moins une de ces sections (même calcul que la règle de la base).
 */
export function subscribeToSectionTeacherAccounts(
  database: Firestore,
  schoolId: string,
  sections: readonly SchoolSection[],
  onData: (users: AppUser[]) => void,
  onError: (error: Error) => void,
) {
  let bySection: AppUser[] | undefined;
  let byList: AppUser[] | undefined;
  const read = (docs: Array<{ id: string; data: () => unknown }>) => docs.map((item) => ({ id: item.id, ...(item.data() as object) }) as AppUser);
  const emit = () => {
    if (!bySection || !byList) return;
    const byId = new Map<string, AppUser>();
    [...bySection, ...byList]
      .filter((item) => item.schoolId === schoolId && item.role === "teacher" && userSectionIds(item).some((section) => sections.includes(section)))
      .forEach((item) => { if (!byId.has(item.id)) byId.set(item.id, item); });
    onData([...byId.values()]);
  };
  const base = [where("schoolId", "==", schoolId), where("role", "==", "teacher")];
  const stopSection = onSnapshot(
    query(collection(database, "users"), ...base, where("section", "in", [...sections])),
    (snapshot) => { bySection = read(snapshot.docs); emit(); },
    onError,
  );
  const stopList = onSnapshot(
    query(collection(database, "users"), ...base, where("sectionIds", "array-contains-any", [...sections])),
    (snapshot) => { byList = read(snapshot.docs); emit(); },
    onError,
  );
  return () => { stopSection(); stopList(); };
}

/**
 * 14/12/2026 : enseignants SANS section (anciens comptes), pour un Directeur limité à ses sections.
 * Aucune lecture par section ne peut les trouver : leurs comptes sont lus un par un, à partir des fiches
 * de l'année. Seuls les comptes vraiment sans section sont gardés ; l'écran ne montre ensuite que ceux qui
 * ont un cours dans ses classes, ou aucun cours (useStudyData). Un compte refusé par la base est d'une
 * autre section : il est ignoré. Toute autre erreur est affichée.
 */
export function createUnsectionedTeacherLookup(database: Firestore, schoolId: string, onChange: () => void, onError: (error: Error) => void) {
  const entries = new Map<string, { settled: boolean; user?: AppUser; stop?: () => void }>();
  return {
    /** Comptes à chercher : les autres écoutes s'arrêtent. */
    follow(userIds: readonly string[]) {
      const wanted = new Set(userIds);
      entries.forEach((entry, id) => { if (!wanted.has(id)) { entry.stop?.(); entries.delete(id); } });
      const added = [...wanted].filter((id) => !entries.has(id));
      added.forEach((id) => entries.set(id, { settled: false }));
      added.forEach((id) => {
        const entry = entries.get(id);
        if (!entry) return;
        const settle = (user?: AppUser) => {
          if (entries.get(id) !== entry) return;
          entry.settled = true;
          entry.user = user;
          onChange();
        };
        entry.stop = onSnapshot(doc(database, "users", id), (snapshot) => {
          const user = snapshot.exists() ? ({ id: snapshot.id, ...snapshot.data() } as AppUser) : undefined;
          settle(user && user.schoolId === schoolId && user.role === "teacher" && !userSectionIds(user).length ? user : undefined);
        }, (cause) => {
          if ((cause as { code?: string }).code === "permission-denied") settle();
          else onError(cause);
        });
      });
    },
    ready: () => [...entries.values()].every((entry) => entry.settled),
    users: () => [...entries.values()].flatMap((entry) => entry.user ? [entry.user] : []),
    stop() { entries.forEach((entry) => entry.stop?.()); entries.clear(); },
  };
}

/** Lit les comptes enseignants selon le périmètre ; « toute l'école » utilise la lecture donnée par l'appelant. */
export function subscribeToScopedTeacherAccounts(
  database: Firestore,
  schoolId: string,
  scope: TeacherReadScope,
  wholeSchool: () => () => void,
  onData: (users: AppUser[]) => void,
  onError: (error: Error) => void,
) {
  if (scope.kind === "school") return wholeSchool();
  if (scope.kind === "none") {
    onData([]);
    return () => undefined;
  }
  return subscribeToSectionTeacherAccounts(database, schoolId, scope.sections, onData, onError);
}

export function subscribeToSchoolTeacherAccounts(input: {
  user: AppUser;
  schoolId: string;
  /** 14/12/2026 : Directeur ou Préfet : seulement les enseignants de ses sections (voir teacherReadScope). Absent : toute l'école. */
  teacherScope?: TeacherReadScope;
  onData: (users: AppUser[]) => void;
  onError: (error: Error) => void;
}) {
  if (!db || !["school_admin", "study_director"].includes(input.user.role) || input.user.schoolId !== input.schoolId || input.user.status === "inactive" || input.user.active === false) return undefined;
  const database = db as unknown as Firestore;
  return subscribeToScopedTeacherAccounts(database, input.schoolId, input.teacherScope ?? { kind: "school" }, () => onSnapshot(
    query(collection(database, "users"), where("schoolId", "==", input.schoolId), where("role", "==", "teacher")),
    (snapshot) => input.onData(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })) as AppUser[]),
    input.onError,
  ), input.onData, input.onError);
}
