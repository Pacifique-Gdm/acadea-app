// 11/12/2026 (décision de Pacifique, lot « sections des classes ») : UNE seule façon de dire à quelle section
// appartient une classe, pour savoir QUI peut la voir (Directeurs, Conseillers, écrans et serveur).
// Modèle des classes : Maternelle, Primaire, CTEB = 2 étages (classe opérationnelle + sous-classes « - A »…) ;
// Secondaire = 3 étages (niveau « 4ème Humanité » → options « …::litteraire » → sous-classes « - A »…).
// La section se transmet à tous les étages : une classe prend la section de sa plus proche ascendante qui en a une.
// Ordre : 1. champ `section` enregistré (la classe, puis ses ascendantes) ; 2. section enregistrée des élèves de la
// classe (écoles sans document « classes ») ; 3. nom sans ambiguïté (« maternelle », « primaire », « CTEB » / « EB »,
// « Secondaire » ou une option du secondaire), y compris le nom lu dans l'identifiant d'une parente non enregistrée.
// Sinon : section INCONNUE (undefined), jamais « Primaire » par défaut : la classe n'est vue que des comptes qui
// couvrent toute l'école (règle unique des sections).
// Module partagé par l'application et par le serveur (aucun accès à la base ici).
// L'ancien calcul `getClassSection` (studentYearTransition.js) reste pour l'argent et le passage de classe.
import { canonicalClassNameFromRecordId } from "./studentYearTransition.js";

const SECTION_NAMES = { maternelle: "Maternelle", primaire: "Primaire", cteb: "CTEB", cetb: "CTEB", secondaire: "Secondaire" };
const MAX_LEVELS = 6;

/** Options et mots du secondaire (sans accents, en minuscules). */
const SECONDARY_WORDS = /(secondaire|humanite|litteraire|commercia|gestion|pedagogi|scientifique|\bsciences?\b|latin|technique|mecanique|electri|electroni|nutrition|agrono|veterinaire|bio-?chimie|\bchimie|mathemati|physique|coupe|couture|hotel|secretari|informatique|menuiserie|construction|agricole|sociale?s?\b|\bhp\b)/;

function plain(value) {
  return typeof value === "string" ? value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase() : "";
}

/** Section écrite (« Primaire », « primaire », « CETB »…) ; sinon undefined. */
export function storedClassSection(value) {
  return SECTION_NAMES[plain(value)];
}

/** Section déduite du NOM seulement si elle est certaine ; sinon undefined (jamais « Primaire » par défaut). */
export function classSectionFromName(name) {
  const text = plain(name);
  if (!text) return undefined;
  const found = new Set();
  if (/maternelle/.test(text)) found.add("Maternelle");
  if (/primaire/.test(text)) found.add("Primaire");
  if (/\b(cteb|cetb|eb)\b/.test(text)) found.add("CTEB");
  if (SECONDARY_WORDS.test(text)) found.add("Secondaire");
  return found.size === 1 ? [...found][0] : undefined;
}

/** Identifiant de la classe parente : `parentClassId`, sinon la partie avant « :: » (option ou sous-classe). */
export function parentClassIdOf(item) {
  const parent = typeof item?.parentClassId === "string" ? item.parentClassId.trim() : "";
  if (parent && parent !== item?.id) return parent;
  const id = typeof item?.id === "string" ? item.id.trim() : "";
  const base = id.includes("::") ? id.split("::")[0].trim() : "";
  return base && base !== id ? base : undefined;
}

/** La classe puis ses ascendantes (au plus 6 étages) ; une parente non enregistrée est gardée par son identifiant. */
function ancestry(start, findById) {
  const chain = [];
  const seen = new Set();
  let current = typeof start === "string" ? (findById(start) ?? { id: start }) : start;
  while (current && chain.length < MAX_LEVELS) {
    const key = typeof current.id === "string" ? current.id : undefined;
    if (key && seen.has(key)) break;
    if (key) seen.add(key);
    chain.push(current);
    const parentId = parentClassIdOf(current);
    current = parentId ? (findById(parentId) ?? { id: parentId }) : undefined;
  }
  return chain;
}

function nameKey(value) {
  return plain(value);
}

/** Sections enregistrées des élèves, par classe (identifiants et nom). Une classe aux élèves de sections différentes : inconnue. */
function studentSectionIndex(students = []) {
  const byKey = new Map();
  const add = (key, section) => {
    if (!key) return;
    const previous = byKey.get(key);
    byKey.set(key, previous === undefined ? section : previous === section ? section : null);
  };
  for (const student of students) {
    const section = storedClassSection(student?.section);
    if (!section || student?.deletedAt) continue;
    for (const id of [student.subClassId, student.classOptionKey, student.classId]) if (typeof id === "string" && id.trim()) add(`id:${id.trim()}`, section);
    if (typeof student.className === "string" && student.className.trim()) add(`name:${nameKey(student.className)}`, section);
  }
  return (node) => {
    const byId = typeof node?.id === "string" ? byKey.get(`id:${node.id}`) : undefined;
    if (byId) return byId;
    const byName = typeof node?.name === "string" ? byKey.get(`name:${nameKey(node.name)}`) : undefined;
    return byName || undefined;
  };
}

function sectionOfChain(chain, studentSection) {
  for (const node of chain) {
    const stored = storedClassSection(node?.section);
    if (stored) return stored;
  }
  if (studentSection) {
    for (const node of chain) {
      const fromStudents = studentSection(node);
      if (fromStudents) return fromStudents;
    }
  }
  for (const node of chain) {
    const fromName = classSectionFromName(node?.name) ?? classSectionFromName(canonicalClassNameFromRecordId(node?.id));
    if (fromName) return fromName;
  }
  return undefined;
}

/**
 * Calcul de section pour un ensemble de classes (et, si fournis, des élèves pour les écoles sans document « classes »).
 * Renvoie une fonction : (classe ou identifiant) → section certaine, ou undefined.
 */
export function createClassSectionResolver({ classes = [], students = [] } = {}) {
  const byId = new Map();
  for (const item of classes) if (item && typeof item.id === "string") byId.set(item.id, item);
  const studentSection = students.length ? studentSectionIndex(students) : undefined;
  return (itemOrId) => {
    if (!itemOrId) return undefined;
    return sectionOfChain(ancestry(itemOrId, (id) => byId.get(id)), studentSection);
  };
}

/**
 * Même calcul en lisant les ascendantes une par une (serveur : une classe lue seule).
 * `findById` renvoie la classe (ou undefined), éventuellement par une promesse.
 */
export async function resolveClassSectionWithLookup(item, findById) {
  const chain = [];
  const seen = new Set();
  let current = item;
  while (current && chain.length < MAX_LEVELS) {
    if (typeof current.id === "string") {
      if (seen.has(current.id)) break;
      seen.add(current.id);
    }
    chain.push(current);
    if (storedClassSection(current.section)) break;
    const parentId = parentClassIdOf(current);
    current = parentId ? ((await findById(parentId)) ?? { id: parentId }) : undefined;
  }
  return sectionOfChain(chain);
}

/** Raccourci : une classe et (au plus) sa parente déjà connue. */
export function classSectionOf(item, parent) {
  if (!item) return undefined;
  if (!parent) return createClassSectionResolver()(item);
  const parentId = parentClassIdOf(item) ?? (typeof parent.id === "string" && parent.id ? parent.id : "__parente__");
  return createClassSectionResolver({ classes: [{ ...parent, id: parentId }] })({ ...item, parentClassId: parentId });
}

/**
 * Le compte voit-il cette section ? `scope` vide = toute l'école (tout est visible).
 * Sinon la section doit être connue ET faire partie de ses sections.
 */
export function sectionInScope(scope, section) {
  if (!scope || scope.length === 0) return true;
  return Boolean(section) && scope.includes(section);
}
