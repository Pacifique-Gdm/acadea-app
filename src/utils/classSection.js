// 11/12/2026 (décision de Pacifique, lot « sections des classes ») : UNE seule façon de dire à quelle section
// appartient une classe, pour savoir QUI peut la voir (Directeurs, Conseillers, écrans et serveur).
// 1. Le champ `section` enregistré sur la classe (ou sur sa classe parente), s'il existe.
// 2. Sinon le nom, SEULEMENT s'il est sans ambiguïté (« maternelle », « primaire », « CTEB » / « EB »,
//    « Secondaire » ou une option du secondaire).
// 3. Sinon : section INCONNUE (undefined). Une classe inconnue n'est jamais rangée en Primaire : elle n'est
//    visible que des comptes qui couvrent toute l'école (règle unique des sections).
// Module partagé par l'application et par le serveur (aucun accès à la base ici).
// L'ancien calcul `getClassSection` (studentYearTransition.js) reste pour l'argent et le passage de classe.

const SECTION_NAMES = { maternelle: "Maternelle", primaire: "Primaire", cteb: "CTEB", cetb: "CTEB", secondaire: "Secondaire" };

/** Options et mots du secondaire (sans accents, en minuscules). */
const SECONDARY_WORDS = /(secondaire|humanite|litteraire|commercia|gestion|pedagogi|scientifique|\bsciences?\b|latin|technique|mecanique|electri|electroni|nutrition|agrono|veterinaire|bio-?chimie|\bchimie|mathemati|physique|coupe|couture|hotel|secretari|informatique|menuiserie|construction|agricole|sociale?s?\b|\bhp\b)/;

function plain(value) {
  return typeof value === "string" ? value.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase() : "";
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

/**
 * Section d'une classe pour la visibilité : champ `section` de la classe, puis de sa classe parente,
 * puis nom certain (de la parente, puis de la classe). Sinon undefined.
 */
export function classSectionOf(item, parent) {
  return storedClassSection(item?.section)
    ?? storedClassSection(parent?.section)
    ?? classSectionFromName(parent?.name)
    ?? classSectionFromName(item?.name);
}

/**
 * Le compte voit-il cette section ? `scope` vide = toute l'école (tout est visible).
 * Sinon la section doit être connue ET faire partie de ses sections.
 */
export function sectionInScope(scope, section) {
  if (!scope || scope.length === 0) return true;
  return Boolean(section) && scope.includes(section);
}
