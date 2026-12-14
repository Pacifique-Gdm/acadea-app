import { classSectionFromName, resolveClassSectionWithLookup } from "../../src/utils/classSection.js";

// Section obligatoire pour tout élève (décision de l'utilisateur du 27/11/2026).
// Section envoyée mais inconnue : refusée. Une classe CTEB est toujours en section CTEB.
// 14/12/2026 (oui de Pacifique) : section absente = section de la classe selon la règle unique des classes
// (src/utils/classSection.js : section enregistrée de la classe ou de ses parentes, puis nom certain).
// Section de la classe inconnue : REFUS (400), jamais « Primaire » par défaut.
// L'ancien calcul getClassSection (studentYearTransition.js) reste pour l'argent et le passage de classe.
const SECTIONS = { maternelle: "Maternelle", primaire: "Primaire", cteb: "CTEB", cetb: "CTEB", secondaire: "Secondaire" };

export const UNKNOWN_CLASS_SECTION_MESSAGE = "Section de la classe inconnue : choisissez la section de l’élève (Maternelle, Primaire, CTEB ou Secondaire).";

export class InvalidStudentSection extends Error {
  constructor(message = "Section de l’élève invalide.") { super(message); this.statusCode = 400; this.code = "invalid-argument"; }
}

const text = (value) => typeof value === "string" ? value.trim() : "";

/**
 * `classSection` : section de la classe déjà calculée par la règle unique (voir resolvedStudentSection) ;
 * sans elle, seul le nom de la classe est lu, et seulement s'il est certain.
 */
export function requiredStudentSection(student, classSection = classSectionFromName(student?.className)) {
  const raw = student?.section;
  const cteb = classSection === "CTEB" || classSectionFromName(student?.className) === "CTEB";
  if (raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "")) {
    if (cteb) return "CTEB";
    if (!classSection) throw new InvalidStudentSection(UNKNOWN_CLASS_SECTION_MESSAGE);
    return classSection;
  }
  const section = typeof raw === "string" ? SECTIONS[raw.trim().toLocaleLowerCase()] : undefined;
  if (!section) throw new InvalidStudentSection();
  return cteb ? "CTEB" : section;
}

/**
 * Section de la classe de l'élève par la règle unique des classes, en lisant la classe (sous-classe, option,
 * puis classe) et ses parentes dans la base. `reader` : transaction (ou tout objet avec `get(ref)`).
 * Une classe d'une autre école ou d'une autre année n'est jamais lue.
 */
export async function studentClassSection(reader, db, student) {
  const read = async (id) => {
    if (!text(id) || id.includes("/")) return undefined;
    const snapshot = await reader.get(db.doc(`classes/${id}`));
    const data = snapshot?.exists ? snapshot.data() : undefined;
    if (!data || data.schoolId !== student?.schoolId || (data.schoolYearId && student?.schoolYearId && data.schoolYearId !== student.schoolYearId)) return undefined;
    return { ...data, id };
  };
  const startId = [student?.subClassId, student?.classOptionKey, student?.classId].map(text).find(Boolean);
  let item = startId ? await read(startId) : undefined;
  if (!item) item = startId ? { id: startId, name: startId === text(student?.classId) ? text(student?.className) : undefined } : { name: text(student?.className) };
  return (await resolveClassSectionWithLookup(item, read)) ?? classSectionFromName(student?.className);
}

/** Section obligatoire de l'élève, calculée avec la règle unique des classes. */
export async function resolvedStudentSection(reader, db, student) {
  return requiredStudentSection(student, await studentClassSection(reader, db, student));
}
