// 14/12/2026 (oui de Pacifique, lot 1.74.9 « section obligatoire partout ») : plus jamais « Primaire » donné d'office.
// Une classe dont la section n'est pas certaine est REFUSÉE avec un message clair (création, modification,
// passage d'année, réinscription, import, inscription hors connexion).
// `getClassSection` (studentYearTransition.js) ne change pas : il sert aux calculs d'argent. On vérifie AVANT lui :
// pour les 15 classes habituelles il rend toujours la même section qu'avant ; pour un autre nom, la section vient
// de la classe enregistrée (ou de ses parentes), sinon d'un nom sans ambiguïté, sinon elle est inconnue.
// Module partagé par l'application et par le serveur (aucun accès à la base ici).
import { classSectionFromName, createClassSectionResolver, storedClassSection } from "./classSection.js";
import { canonicalAnnualClassName, getClassSection } from "./studentYearTransition.js";

export const UNKNOWN_SECTION_CHOICES = "Maternelle, Primaire, CTEB ou Secondaire";

/** Message de refus quand la section d'une classe est inconnue. */
export function unknownClassSectionMessage(className) {
  const name = typeof className === "string" && className.trim() ? `« ${className.trim()} »` : "de l’élève";
  return `La section de la classe ${name} est inconnue : rien n’a été enregistré. Indiquez d’abord la section de cette classe (${UNKNOWN_SECTION_CHOICES}).`;
}

export class UnknownClassSectionError extends Error {
  constructor(className) {
    super(unknownClassSectionMessage(className));
    this.statusCode = 400;
    this.code = "invalid-argument";
  }
}

/** Section certaine d'après le NOM : les 15 classes habituelles comme getClassSection, sinon un nom sans ambiguïté. */
export function knownSectionFromClassName(className) {
  const canonical = canonicalAnnualClassName(className);
  if (canonical) return getClassSection(canonical);
  return classSectionFromName(className);
}

/**
 * Section certaine de l'élève, sinon undefined (jamais « Primaire » par défaut).
 * - `classes` : classes de l'école (documents « classes »), pour lire la section enregistrée de la classe choisie ;
 * - `classRecord` : la classe choisie (sous-classe, option ou classe) ou son identifiant ;
 * - `previousSection` : section déjà enregistrée de l'élève (modification seulement, jamais à la création).
 */
export function knownStudentSection({ className, classRecord, classes = [], previousSection } = {}) {
  const canonical = canonicalAnnualClassName(className);
  if (canonical) return getClassSection(canonical);
  const fromRecord = classRecord ? createClassSectionResolver({ classes })(classRecord) : undefined;
  return fromRecord ?? classSectionFromName(className) ?? storedClassSection(previousSection);
}

/** Même calcul, mais une section inconnue est refusée (UnknownClassSectionError, message clair). */
export function requireKnownStudentSection(input = {}) {
  const section = knownStudentSection(input);
  if (!section) throw new UnknownClassSectionError(input.className);
  return section;
}

/**
 * Section certaine d'une classe à ENREGISTRER (création), sinon undefined. La section portée par la classe elle-même
 * n'est pas lue : à l'écran elle peut être l'ancien « Primaire » d'office. Comptent : le nom habituel, la section
 * enregistrée des classes parentes, celle des élèves de la classe, puis un nom sans ambiguïté.
 */
export function knownNewClassSection(item, { classes = [], students = [] } = {}) {
  const canonical = canonicalAnnualClassName(item?.name);
  if (canonical) return getClassSection(canonical);
  return createClassSectionResolver({ classes, students })({ ...item, section: undefined });
}

/** Même calcul, mais une section inconnue est refusée (message clair, rien n'est enregistré). */
export function requireNewClassSection(item, context = {}) {
  const section = knownNewClassSection(item, context);
  if (!section) throw new UnknownClassSectionError(item?.name);
  return section;
}

/**
 * Sections organisées d'après les classes actives de l'école : une classe active dont la section est inconnue
 * est refusée (avant, elle comptait comme « Primaire »). Une classe archivée inconnue ne compte pas (sans refus).
 */
export function sectionsOfActiveClasses(classes = []) {
  const resolve = createClassSectionResolver({ classes });
  const sections = new Set();
  for (const item of classes) {
    if (!item) continue;
    const canonical = canonicalAnnualClassName(item.name);
    const section = canonical ? getClassSection(canonical) : resolve(item);
    if (section) sections.add(section);
    else if (item.active !== false) throw new UnknownClassSectionError(item.name);
  }
  return sections;
}
