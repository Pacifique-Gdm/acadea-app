import type { AppUser, School, SchoolYear, Student } from "../types";
import { isHiddenSchoolYear, schoolYearStart } from "./schoolYears";

/** Décision de Pacifique (14/12/2026) : la carte n'existe que pour les années 2027-2028 et suivantes. */
export const YEAR_PASSAGE_CARD_FIRST_YEAR = 2027;

export type YearPassageCardState = {
  /** « todo » : rien de commencé ; « started » : étape enregistrée ; « confirmed » : confirmé mais coupé en route. */
  state: "todo" | "started" | "confirmed";
  yearName: string;
  openedBy: string;
};

/** Même ordre que le serveur (`assertChronology`) : par les dates si elles existent, sinon par les noms. */
function precedes(source: SchoolYear, target: SchoolYear) {
  const sourceEnd = Date.parse(source.endsAt ?? ""), targetStart = Date.parse(target.startsAt ?? "");
  if (Number.isFinite(sourceEnd) && Number.isFinite(targetStart)) return sourceEnd <= targetStart;
  return schoolYearStart(source) < schoolYearStart(target);
}

/** Qui a ouvert l'année : le serveur écrit le nom de la Coordination (et `createdBy`) quand c'est elle. */
function openedByLabel(school: School, year: SchoolYear) {
  const name = year.openedByCoordinationName?.trim();
  if (name) return /^coordination\b/i.test(name) ? `la ${name}` : `la Coordination ${name}`;
  return year.createdBy && school.activeCoordinationId ? "votre Coordination" : "l'Administrateur de l'école";
}

/** Anciennes années archivées d'où viennent les élèves. */
export function yearPassageSources(school: School, year: SchoolYear, schoolYears: SchoolYear[]): SchoolYear[] {
  return schoolYears.filter((item) => item.schoolId === school.id && item.id !== year.id && item.status === "archived" && !isHiddenSchoolYear(item) && precedes(item, year));
}

/** Carte « Passage d'année » : calculée avec les données déjà chargées, sans aucune lecture de plus.
 * Mêmes conditions que le serveur (`archivedStudentsImport.js`) : ancienne année archivée, nouvelle année active
 * de l'école, Secrétaire ou Administrateur actif de cette école. */
export function yearPassageCard({ user, school, year, schoolYears, students }: {
  user: AppUser; school: School; year: SchoolYear; schoolYears: SchoolYear[]; students: Student[];
}): YearPassageCardState | null {
  if ((user.role !== "school_admin" && user.role !== "secretary") || user.schoolId !== school.id || user.status !== "active" || user.active === false) return null;
  if (school.status !== "active" || year.schoolId !== school.id || year.status !== "active" || school.activeSchoolYearId !== year.id) return null;
  const start = schoolYearStart(year);
  if (!Number.isFinite(start) || start < YEAR_PASSAGE_CARD_FIRST_YEAR) return null;
  if (year.studentsImportedFromArchivedYear === true) return null;
  const sources = yearPassageSources(school, year, schoolYears);
  if (!sources.length) return null;
  // Passage coupé en route : des élèves de l'ancienne année sont déjà arrivés, sans que le passage soit marqué terminé.
  const sourceIds = new Set(sources.map((item) => item.id));
  const confirmed = year.annualImportStatus === "IN_PROGRESS"
    || students.some((student) => student.schoolYearId === year.id && Boolean(student.importedFromSchoolYearId && sourceIds.has(student.importedFromSchoolYearId)));
  return { state: confirmed ? "confirmed" : year.yearPassageStartedAt ? "started" : "todo", yearName: year.name, openedBy: openedByLabel(school, year) };
}

/** Après une réponse du serveur dans l'outil : la même information sur l'année déjà chargée, pour que la carte
 * change tout de suite. Rend le MÊME objet quand rien ne change. */
export function yearWithPassageProgress(year: SchoolYear, status: { complete?: boolean; decisionsLocked?: boolean; sourceYearId?: string; startedBy?: { at?: string } }): SchoolYear {
  if (year.studentsImportedFromArchivedYear === true) return year;
  if (status.complete) return { ...year, studentsImportedFromArchivedYear: true, ...(status.sourceYearId ? { studentsImportedFromYearId: status.sourceYearId } : {}), annualImportStatus: "COMPLETED" };
  if (status.decisionsLocked) return year.annualImportStatus === "IN_PROGRESS" ? year : { ...year, annualImportStatus: "IN_PROGRESS" };
  return status.startedBy?.at && !year.yearPassageStartedAt ? { ...year, yearPassageStartedAt: status.startedBy.at } : year;
}
