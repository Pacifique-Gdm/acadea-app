import type { School, SchoolSection, SchoolYear, Student } from "../types";
import { parseKey, type Counters } from "../../functions/src/summaries/summaryMath";
import { viewFromSummaries, type SummaryDoc, type SummaryScope } from "../services/schoolSummaryRead";
import type { CoordinationDashboardStats } from "./coordinationDashboardStats";
import { buildDashboardClassRows } from "./dashboardClassStats";
import { buildDashboardFeeShares } from "./dashboardStats";
import { resolveSchoolCurrency, schoolWithYearCurrency } from "./currency";
import { getClassSection } from "./studentClasses";

/**
 * Lot A, choix A (Pacifique, 4/12/2026) : « le tableau de bord de la Coordination (et de la Sous-coordination) lit le
 * résumé de chacune de ses écoles ». Ce fichier transforme les résumés lus en chiffres du Dashboard, AU CENTIME
 * identiques à buildCoordinationDashboardStats (test : coordinationSummaryFigures.test.ts).
 * `null` = au moindre doute, le Dashboard garde le calcul actuel (aucun chiffre deviné).
 */
export type SummaryWindow = { dateFilterActive: boolean; startDate: string; endDate: string; today: string };
export type CoordinationSummaryState = {
  /** Période pour laquelle les résumés et les opérations ont été lus. */
  window: SummaryWindow;
  /** Résumé de l'année active de chaque école (clé : identifiant de l'école). */
  summaries: Record<string, SummaryDoc>;
  /** Avec un filtre de dates : fiches des jours de la période (jour sans opération = pas de fiche). */
  days?: Record<string, SummaryDoc[]>;
};
export type CoordinationSummaryFigures = Pick<CoordinationDashboardStats, "totalStudents" | "totalClasses" | "totalParents" | "totalGirls" | "totalBoys" | "classRows" | "financialGroups">
  & { crossCurrency: boolean };

export const summaryWindowKey = (window: SummaryWindow) => (window.dateFilterActive ? `${window.startDate}..${window.endDate}@${window.today}` : `annee@${window.today}`);

const counters = (value: unknown): Counters => (value && typeof value === "object" ? value as Counters : {});

/** Une monnaie d'opération différente de la monnaie de l'école (même règle que `hasCrossCurrencyHistory` du Dashboard). */
function hasCrossCurrency(school: School, sources: Counters[], inScope: (className: string) => boolean, allSections: boolean) {
  const own = resolveSchoolCurrency(school);
  return sources.some((source) => Object.entries(source).some(([name, value]) => {
    if (!value) return false;
    const [kind = "", ...rest] = parseKey(name);
    if (kind === "pn") return inScope(rest[0] ?? "") && rest[2] !== own;
    if (kind === "exn" || kind === "cin") return allSections && rest[0] !== own;
    return false;
  }));
}

export function coordinationSummaryFigures({ schools, schoolYears, alignedSchoolIds, summary, section }: {
  /** Écoles affichées (filtre « École » appliqué). */
  schools: School[];
  schoolYears: SchoolYear[];
  alignedSchoolIds: readonly string[];
  summary: CoordinationSummaryState;
  section: "all" | SchoolSection;
}): CoordinationSummaryFigures | null {
  const aligned = new Set(alignedSchoolIds);
  const counted = schools.filter((school) => aligned.has(school.id));
  if (!counted.length) return null;
  const yearsById = new Map(schoolYears.map((year) => [year.id, year]));
  const dateFilterActive = summary.window.dateFilterActive;
  const scopes: SummaryScope[] = counted.map((school) => ({
    schoolId: school.id, schoolYearId: school.activeSchoolYearId,
    currency: resolveSchoolCurrency(schoolWithYearCurrency(school, yearsById.get(school.activeSchoolYearId))),
  }));
  const docs = counted.map((school) => summary.summaries[school.id]);
  const dayDocs = dateFilterActive ? counted.map((school) => summary.days?.[school.id] ?? []) : undefined;
  if (dateFilterActive && !summary.days) return null;
  // Ancienne dépense sans monnaie : le Dashboard la fait vérifier par le serveur ; on garde le calcul actuel.
  if (docs.some((doc) => Object.entries(counters(doc?.c)).some(([name, value]) => value && parseKey(name)[0] === "exq"))) return null;
  const view = viewFromSummaries(scopes, docs, dayDocs, { section, dateFilterActive });
  if (!view) return null;
  // Monnaie inconnue : avertissements et blocages du Dashboard viennent du calcul actuel.
  if (view.financialGroups.some((group) => group.unknownCurrencyCount > 0)) return null;

  const allSections = section === "all";
  const inScope = (className: string) => allSections || getClassSection(className as Student["className"]) === section;
  const crossCurrency = counted.some((school, index) => hasCrossCurrency(school,
    dateFilterActive ? (dayDocs?.[index] ?? []).map((day) => counters(day.c)) : [counters(docs[index]?.c)], inScope, allSections));

  // Mêmes lignes « Élèves par classe » que le calcul actuel : la même fonction les forme, élève par élève.
  const schoolName = new Map(schools.map((school) => [school.id, school.name]));
  const classRows = buildDashboardClassRows(view.classRows.flatMap((row) => Array.from({ length: row.total }, (_, index) => ({
    schoolId: row.schoolId, className: row.className, option: row.option || undefined,
    sexe: index < row.girls ? "F" : index < row.girls + row.boys ? "M" : "X",
  }) as unknown as Student)), (schoolId) => schoolName.get(schoolId) ?? schoolId) as CoordinationDashboardStats["classRows"];

  return {
    totalStudents: view.totalStudents, totalClasses: view.totalClasses, totalParents: view.totalParents,
    totalGirls: view.totalGirls, totalBoys: view.totalBoys, classRows, crossCurrency,
    financialGroups: view.financialGroups.map((group) => ({
      ...group,
      feeShares: buildDashboardFeeShares(group.feeProgressRows),
      // Listes d'opérations : jamais lues par le Dashboard dans ces groupes (il prend celles de la période).
      payments: [], expenseRows: [], cashInflowRows: [],
    })),
  };
}
