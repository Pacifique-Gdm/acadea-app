// Option et sous-classe obligatoires (11/12/2026), règle unique partagée par l'écran et le serveur.
// - Humanités : un élève est toujours dans une option.
// - Classe (ou option) qui a des sous-classes : un élève est toujours dans une de ses sous-classes ;
//   la classe parent reste vide.
// Placer un élève dans une sous-classe ne change JAMAIS className ni option : les frais
// (rattachés par className + option) restent les mêmes, au centime.
// Module sans Firebase : couvert par des tests unitaires.
import { CLASSES, canonicalAnnualClassName, getClassSection } from "./studentYearTransition.js";

const text = (value) => (typeof value === "string" ? value.trim() : "");
const normalized = (value) => text(value).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").toLocaleLowerCase();
const optionOfKey = (key) => text(key).split("::").at(-1) ?? "";
const classSlug = (value) => normalized(value).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Niveau des Humanités (1ère à 4ème Humanité). */
export function isHumanitiesLevel(className) {
  const canonical = canonicalAnnualClassName(className);
  if (canonical) return canonical.includes("Humanité");
  return /humanit[ée]s?/i.test(text(className));
}

/** Classe parent de l'élève (jamais une sous-classe), par référence puis par nom. */
export function placementParentClass(classes, student) {
  const scoped = (classes ?? []).filter((item) => item && !item.parentClassId && item.active !== false
    && item.schoolId === student.schoolId && item.schoolYearId === student.schoolYearId);
  const classId = text(student.classId);
  if (classId) return scoped.find((item) => item.id === classId);
  const name = normalized(student.className);
  return name ? scoped.find((item) => normalized(item.name) === name) : undefined;
}

/** Sous-classes actives où l'élève doit être placé : celles de son option en Humanités,
 * celles sans option ailleurs. Une sous-classe porte toujours une lettre (subClassLabel). */
export function placementSubclasses(classes, parent, student) {
  if (!parent) return [];
  const humanities = isHumanitiesLevel(student.className ?? parent.name);
  const option = normalized(student.option);
  return (classes ?? []).filter((item) => item && item.parentClassId === parent.id && item.active !== false
    && text(item.subClassLabel) && item.schoolId === parent.schoolId && item.schoolYearId === parent.schoolYearId
    && (humanities
      ? Boolean(option) && Boolean(text(item.classOptionKey) || text(item.option)) && normalized(item.option || optionOfKey(item.classOptionKey)) === option
      : !text(item.classOptionKey)))
    .sort((first, second) => text(first.subClassLabel).localeCompare(text(second.subClassLabel), "fr", { numeric: true }));
}

/** « A », « A ou B », « A, B ou C ». */
export function subclassLetters(subclasses) {
  const letters = subclasses.map((item) => text(item.subClassLabel)).filter(Boolean);
  if (letters.length <= 1) return letters.join("");
  return `${letters.slice(0, -1).join(", ")} ou ${letters.at(-1)}`;
}

/** Libellé de la classe (avec l'option en Humanités) pour les messages. */
export function placementClassLabel(student) {
  const className = text(student.className);
  const option = text(student.option);
  return option && isHumanitiesLevel(className) ? `${className} ${option}` : className;
}

/** Erreur de placement, ou null si l'élève est bien placé.
 * code : "missing-option" (Humanités sans option) ou "missing-subclass" (sous-classe manquante). */
export function studentPlacementError(classes, student) {
  if (!student) return null;
  const className = text(student.className);
  const parent = placementParentClass(classes, student);
  if (isHumanitiesLevel(className) && !text(student.option)) {
    return { code: "missing-option", message: `Choisissez l'option de la ${className}.`, subclasses: [], ...(parent ? { parentClassId: parent.id } : {}) };
  }
  const subclasses = placementSubclasses(classes, parent, student);
  if (subclasses.length && !text(student.subClassId)) {
    return {
      code: "missing-subclass",
      message: `Choisissez la sous-classe (${subclassLetters(subclasses)}) de la ${placementClassLabel(student)}.`,
      subclasses,
      parentClassId: parent.id,
    };
  }
  return null;
}

/** 19/12/2026 (demande de Pacifique) : un élève n'est placé QUE dans une classe qui existe vraiment.
 * - Le nom de classe est EXACTEMENT un nom officiel (CLASSES) : jamais « 1ère Sciences », « 4ème Commerciale »
 *   ni un nom inventé ou ancien (l'option se choisit à part).
 * - En Humanités, si la classe ou la clé d'option porte une option (« …::sciences »), c'est la même que l'option choisie.
 * Vérifié seulement à l'inscription ou au changement de classe : un élève déjà mal placé n'est jamais bloqué pour le reste.
 * code : "unknown-class" ou "option-mismatch" ; null si tout va bien. */
export function officialClassPlacementError(student) {
  if (!student) return null;
  const className = text(student.className);
  if (!CLASSES.includes(className)) {
    return { code: "unknown-class", message: `La classe « ${className || "vide"} » n'existe pas. Choisissez une classe de la liste${isHumanitiesLevel(className) || getClassSection(className) === "Secondaire" ? ", puis son option" : ""}.` };
  }
  if (!className.includes("Humanité")) return null;
  const option = normalized(student.option);
  // Option absente : c'est l'erreur « missing-option » de studentPlacementError qui le dit.
  if (!option) return null;
  for (const reference of [student.classOptionKey, student.classId]) {
    const value = text(reference);
    if (!value.includes("::")) continue;
    // Fiche d'option « …__2eme-humanite::hotellerie » : même niveau que la classe choisie ET même option.
    // Le niveau n'est comparé que si l'identifiant en porte un (identifiant aléatoire : option seulement).
    const base = normalized(value.split("::")[0]);
    const baseLevel = CLASSES.find((item) => base.endsWith(classSlug(item)));
    if ((baseLevel && baseLevel !== className) || normalized(optionOfKey(value)) !== option) {
      return { code: "option-mismatch", message: `L'option choisie ne correspond pas à la classe de la ${className}. Choisissez de nouveau la classe et son option.` };
    }
  }
  return null;
}

/** Vrai si la classe de l'élève est créée ou modifiée (classe, option ou sous-classe). */
export function placementChanged(previous, next) {
  if (!previous) return true;
  return ["classId", "className", "option", "classOptionKey", "subClassId"].some((key) => text(previous[key]) !== text(next?.[key]));
}

/** Liste « Élèves à placer » : par classe parent (et option), les élèves actifs sans option ou sans sous-classe. */
export function studentsToPlace(classes, students, schoolId, schoolYearId) {
  const groups = new Map();
  for (const student of students ?? []) {
    if (!student || student.schoolId !== schoolId || student.schoolYearId !== schoolYearId) continue;
    if (String(student.status ?? "ACTIVE").toUpperCase() !== "ACTIVE" || student.deletedAt || student.archivedAt) continue;
    // Import Excel, variante B (20/12/2026) : élève créé sans classe (classe du fichier inconnue), à placer par sa fiche.
    if (student.toPlace === true && !text(student.className)) {
      const group = groups.get("no-class") ?? { key: "no-class", code: "no-class", label: "Sans classe (import Excel)", section: text(student.section), subclasses: [], students: [] };
      group.students.push(student);
      groups.set("no-class", group);
      continue;
    }
    const error = studentPlacementError(classes, student);
    if (!error) continue;
    const label = error.code === "missing-option" ? text(student.className) : placementClassLabel(student);
    const key = `${error.code}:${error.parentClassId ?? ""}:${normalized(label)}`;
    const group = groups.get(key) ?? {
      key, code: error.code, label,
      section: getClassSection(text(student.className)),
      parentClassId: error.parentClassId,
      subclasses: error.subclasses.map((item) => ({ id: item.id, label: text(item.subClassLabel) })),
      students: [],
    };
    group.students.push(student);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((group) => ({ ...group, students: group.students.sort((first, second) => [first.nom, first.postnom, first.prenom].join(" ").localeCompare([second.nom, second.postnom, second.prenom].join(" "), "fr")) }))
    .sort((first, second) => first.label.localeCompare(second.label, "fr", { numeric: true }));
}
