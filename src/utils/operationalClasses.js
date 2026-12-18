// 14/12/2026 : les classes OUVERTES de l'école, une seule définition pour l'application et pour le serveur.
// Calcul déplacé tel quel de src/services/schoolSubclasses.ts (aucun accès à la base ici).
import { createClassSectionResolver, sectionInScope, storedClassSection } from "./classSection.js";
import { getClassSection, operationalBaseClassId, operationalClassOptionKey } from "./studentYearTransition.js";

export function normalizedClassName(value) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase();
}
function classOptionFromKey(value) {
  const option = value?.split("::").at(-1)?.trim();
  return option || undefined;
}
function inferredClassOptionKey(item) {
  return operationalClassOptionKey(item);
}
function isCertainLegacyOptionRecord(item, parent) {
  return Boolean(parent && item.id.includes("::") && !item.parentClassId && !item.classOptionKey && !item.option?.trim() && !item.subClassLabel);
}
export function schoolClassRecordId(schoolId, schoolYearId, name) {
  const slug = normalizedClassName(name).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${schoolId}__${schoolYearId}__${slug}`;
}
export function schoolClassOptionKey(parentClassId, option) {
  return `${parentClassId}::${normalizedClassName(option)}`;
}
function operationalClassIdentity(item) {
  if (item.subClassLabel)
    return `subclass:${item.id}`;
  if (item.classOptionKey)
    return `option:${item.classOptionKey}`;
  if (item.option?.trim())
    return `option:${schoolClassOptionKey(item.parentClassId ?? item.id, item.option)}`;
  return `class:${item.id}`;
}
export function operationalSchoolClasses(classes, schoolId, schoolYearId, allowedSections) {
  const scoped = classes.filter((item) => item.schoolId === schoolId && item.schoolYearId === schoolYearId && item.active !== false);
  const byId = new Map(scoped.map((item) => [item.id, item]));
  const parentIdOf = (item) => operationalBaseClassId(item) === item.id ? undefined : operationalBaseClassId(item);
  const subdivided = new Set(scoped.map(parentIdOf).filter((value) => Boolean(value)));
  const unique = new Map();
  // Section transmise à tous les étages (niveau → option → sous-classe), classes de l'année comprises inactives.
  const sectionOfClass = createClassSectionResolver({ classes: classes.filter((item) => item.schoolId === schoolId && item.schoolYearId === schoolYearId) });
  scoped.filter((item) => parentIdOf(item) || !subdivided.has(item.id)).forEach((item) => {
    const classOptionKey = inferredClassOptionKey(item);
    const parentClassId = parentIdOf(item);
    const parent = parentClassId ? byId.get(parentClassId) : undefined;
    // 11/12/2026 : visibilité par la section CERTAINE (classSectionOf) ; une classe de section inconnue n'est
    // montrée qu'aux comptes de toute l'école. Le champ `section` garde l'ancien calcul pour les jours et horaires.
    const knownSection = sectionOfClass(item);
    if (!sectionInScope(allowedSections, knownSection))
      return;
    const section = knownSection ?? getClassSection((parent?.name ?? item.name));
    const option = item.option?.trim() || classOptionFromKey(classOptionKey);
    const className = section === "Secondaire" && option ? item.name.replace(/\s+Humanit[ée]s?$/i, "").trim() || item.name : item.name;
    const label = [className, option && !normalizedClassName(className).includes(normalizedClassName(option)) ? option : "", item.subClassLabel && !item.name.endsWith(item.subClassLabel) ? item.subClassLabel : ""].filter(Boolean).join(" ");
    const vacation = isCertainLegacyOptionRecord(item, parent) ? (parent?.vacation ?? item.vacation) : (item.vacation ?? parent?.vacation);
    const saturdayEnabled = item.saturdayEnabled ?? parent?.saturdayEnabled;
    const saturdayVacation = item.saturdayVacation ?? parent?.saturdayVacation;
    const dayVacations = item.dayVacations ?? parent?.dayVacations;
    const key = operationalClassIdentity({ ...item, ...(classOptionKey ? { classOptionKey } : {}), ...(option ? { option } : {}) });
    if (!unique.has(key))
      unique.set(key, {
        ...item,
        name: label,
        section,
        ...(parentClassId ? { parentClassId } : {}),
        ...(classOptionKey ? { classOptionKey } : {}),
        ...(option ? { option } : {}),
        ...(vacation ? { vacation } : {}),
        ...(saturdayEnabled !== undefined ? { saturdayEnabled } : {}),
        ...(saturdayVacation !== undefined ? { saturdayVacation } : {}),
        ...(dayVacations ? { dayVacations } : {}),
      });
  });
  return [...unique.values()].sort((first, second) => first.name.localeCompare(second.name, "fr", { numeric: true, sensitivity: "base" }));
}
/** Source métier commune des classes opérationnelles, avec compatibilité des inscriptions historiques. */
export function canonicalOperationalClasses(classes, students, schoolId, schoolYearId, allowedSections) {
  // Apply the section scope after enrolled students have reconciled legacy
  // materialized option classes. Some historical option documents only carry
  // a deterministic `::option` id: their label alone can be misclassified as
  // Primaire even though the enrolled student still carries Secondaire.
  const structured = operationalSchoolClasses(classes, schoolId, schoolYearId);
  const result = new Map(structured.map((item) => [operationalClassIdentity(item), item]));
  const scopedClasses = classes.filter((item) => item.schoolId === schoolId && item.schoolYearId === schoolYearId);
  const structuredById = new Map(scopedClasses.map((item) => [item.id, item]));
  const structuredByName = new Map(scopedClasses.map((item) => [normalizedClassName(item.name), item]));
  // 11/12/2026 : section CERTAINE de chaque classe (classSectionOf), seule utilisée pour la visibilité.
  // Écoles sans document « classes » : la section enregistrée des élèves de la classe compte aussi.
  const sectionOfClass = createClassSectionResolver({ classes: scopedClasses, students: students.filter((student) => student.schoolId === schoolId && student.schoolYearId === schoolYearId) });
  const knownByKey = new Map(structured.map((item) => [
    operationalClassIdentity(item),
    sectionOfClass(structuredById.get(item.id) ?? item),
  ]));
  students
    .filter((student) => student.schoolId === schoolId && student.schoolYearId === schoolYearId)
    .forEach((student) => {
    // Section de l'élève enregistrée, sinon section certaine de sa classe ; jamais « Primaire » par défaut pour voir.
    const knownSection = storedClassSection(student.section) ?? sectionOfClass(student.subClassId || student.classId || { name: student.className });
    if (!sectionInScope(allowedSections, knownSection))
      return;
    const section = knownSection ?? getClassSection(student.className);
    const base = student.className.replace(/\s+Humanit[ée]s?$/i, "").trim();
    const label = section === "Secondaire" && student.option?.trim()
      ? `${base || student.className} ${student.option.trim()}`
      : student.className.trim();
    const parent = (student.classId && structuredById.get(student.classId)) || structuredByName.get(normalizedClassName(student.className));
    const parentClassId = parent ? operationalBaseClassId(parent) : undefined;
    const option = student.option?.trim();
    const optionKey = option ? (student.classOptionKey?.trim() || schoolClassOptionKey(parentClassId ?? schoolClassRecordId(schoolId, schoolYearId, student.className), option)) : undefined;
    if (parent?.active === false && !scopedClasses.some((item) => item.active !== false && (item.id === optionKey || item.classOptionKey === optionKey)))
      return;
    const id = optionKey || parent?.id || schoolClassRecordId(schoolId, schoolYearId, label);
    const key = optionKey ? `option:${optionKey}` : parent ? operationalClassIdentity(parent) : `legacy:${normalizedClassName(label)}`;
    // In Secondary, an option-bearing enrolment makes the generic Humanité
    // record a parent identity, not an assignable operational class.
    if (optionKey && parentClassId)
      result.delete(`class:${parentClassId}`);
    const existing = result.get(key);
    if (existing) {
      if (existing.section !== section)
        result.set(key, { ...existing, section });
      knownByKey.set(key, knownSection);
      return;
    }
    knownByKey.set(key, knownSection);
    result.set(key, {
      id,
      schoolId,
      schoolYearId,
      name: label,
      section,
      option,
      ...(optionKey ? { classOptionKey: optionKey, parentClassId } : {}),
      ...(parent?.vacation ? { vacation: parent.vacation } : {}),
      ...(parent?.saturdayEnabled !== undefined ? { saturdayEnabled: parent.saturdayEnabled } : {}),
      ...(parent?.saturdayVacation !== undefined ? { saturdayVacation: parent.saturdayVacation } : {}),
      ...(parent?.dayVacations ? { dayVacations: parent.dayVacations } : {}),
      active: true,
    });
  });
  [...result.values()].forEach((item) => {
    if (item.parentClassId && (item.option || item.classOptionKey))
      result.delete(`class:${item.parentClassId}`);
  });
  // 17/12/2026 : une classe divisée en sous-classes (A, B…) n'apparaît dans AUCUNE liste ; ses élèves gardent souvent
  // classId = classe mère et l'auraient fait revenir. On la MASQUE seulement : rien n'est supprimé dans la base.
  const visible = withoutSubdividedClasses([...result.values()], scopedClasses,
    students.filter((student) => !student.deletedAt && (student.status ?? "ACTIVE") === "ACTIVE"));
  return [...result.entries()]
    .filter(([key, item]) => visible.includes(item) && sectionInScope(allowedSections, knownByKey.get(key)))
    .map(([, item]) => item)
    .sort((first, second) => first.name.localeCompare(second.name, "fr", { numeric: true, sensitivity: "base" }));
}
export function studentBelongsToOperationalClass(student, schoolClass) {
  if (student.schoolId !== schoolClass.schoolId || student.schoolYearId !== schoolClass.schoolYearId)
    return false;
  if (schoolClass.parentClassId && schoolClass.subClassLabel)
    return student.subClassId === schoolClass.id;
  if (student.subClassId)
    return student.subClassId === schoolClass.id;
  if (student.classId && student.classId !== schoolClass.id && student.classId !== schoolClass.parentClassId)
    return false;
  const classOptionKey = schoolClass.classOptionKey?.trim();
  if (classOptionKey && student.classOptionKey)
    return student.classOptionKey === classOptionKey;
  const option = schoolClass.option?.trim();
  const base = (student.className ?? "").replace(/\s+Humanit[ée]s?$/i, "").trim();
  const displayed = student.option?.trim() ? `${base || student.className} ${student.option.trim()}` : student.className ?? "";
  if (option)
    return normalizedClassName(student.option?.trim() ?? "") === normalizedClassName(option) && normalizedClassName(displayed) === normalizedClassName(schoolClass.name);
  return student.classId === schoolClass.id
    || normalizedClassName(student.className ?? "") === normalizedClassName(schoolClass.name)
    || normalizedClassName(displayed) === normalizedClassName(schoolClass.name);
}

/**
 * Classes où l'on travaille vraiment : une classe divisée en sous-classes (A, B…) ne compte pas, ses sous-classes
 * comptent. `records` : autres fiches où chercher les sous-classes (par défaut, la liste elle-même).
 * Lot 2 (16/12/2026) : même règle pour « Nombre de classes » et pour « X classes sans titulaire ».
 */
export function withoutSubdividedClasses(classes, records = classes, students) {
  const subclasses = [...classes, ...records].filter((item) => item.subClassLabel && item.active !== false);
  const openSubclassIds = new Set(subclasses.map((sub) => sub.id));
  // 17/12/2026 : personne ne disparaît. Avec `students`, une classe divisée reste visible tant qu'au moins un de ses
  // élèves n'a pas de sous-classe OUVERTE (pas de subClassId, ou une sous-classe fermée) : il est affiché dans la
  // classe entière. Sans `students` (Nombre de classes, titulaires manquants) : comportement inchangé.
  const keepsUnplacedStudent = (item) => Boolean(students?.some((student) => student.schoolId === item.schoolId && student.schoolYearId === item.schoolYearId
    && (item.classOptionKey ? student.classOptionKey === item.classOptionKey : student.classId === item.id && !student.classOptionKey)
    && !(student.subClassId && openSubclassIds.has(student.subClassId))));
  return classes.filter((item) => item.subClassLabel || !subclasses.some((sub) => (
    item.classOptionKey ? sub.classOptionKey === item.classOptionKey : sub.parentClassId === item.id)) || keepsUnplacedStudent(item));
}

/**
 * « Nombre de classes » : toutes les classes OUVERTES (résultat de canonicalOperationalClasses), et parmi elles celles
 * qui n'ont aucun élève. Une classe divisée en A et B compte pour 2 (avant : pour 3 dès qu'elle avait un élève). Même calcul pour l'Accueil de l'école, son PDF et l'Accueil du Préfet.
 */
export function openClassCount(classes, students) {
  const open = withoutSubdividedClasses(classes);
  return { total: open.length, empty: open.filter((item) => !students.some((student) => studentBelongsToOperationalClass(student, item))).length };
}

/** « dont 3 sans élèves » ; rien à dire si toutes les classes ont des élèves. */
export function emptyClassesLabel(empty) {
  return empty > 0 ? `dont ${empty} sans élèves` : "";
}
