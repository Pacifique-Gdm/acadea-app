import { collection, doc, getDoc, getDocs, query, where, type Firestore } from "@firebase/firestore";
import { db } from "../firebase";
import type { SchoolSection } from "../types";
import { getClassSection } from "../utils/studentClasses";
import {
  SUMMARY_CALC_VERSION, summaryView, type Counters, type SchoolSummaryInput, type SummaryCurrency, type SummaryView,
} from "../../functions/src/summaries/summaryMath";

/**
 * Lot A — lecture des résumés pré-calculés, avec le GARDE-FOU : un écran n'utilise un résumé que si TOUTES ses
 * écoles en ont un complet (rempli à partir des vraies fiches), de la bonne version du calcul et sans ligne en
 * erreur. Sinon `null` : l'écran garde le calcul actuel (aucun chiffre deviné, aucun chiffre à moitié juste).
 */
export type SummaryScope = { schoolId: string; schoolYearId: string; currency: SummaryCurrency };
export type SummaryDoc = { schoolId?: unknown; schoolYearId?: unknown; calcVersion?: unknown; complete?: unknown; screens?: unknown; c?: unknown; names?: unknown };
/** Au-delà, le filtre de dates relirait trop de fiches : calcul actuel. */
export const MAX_SUMMARY_DAYS = 62;

const counters = (value: unknown): Counters => (value && typeof value === "object" ? value as Counters : {});

/** Le résumé d'une école est-il utilisable par un écran ? */
export function summaryUsable(scope: Pick<SummaryScope, "schoolId" | "schoolYearId">, data: SummaryDoc | undefined): data is SummaryDoc {
  return Boolean(data) && data!.schoolId === scope.schoolId && data!.schoolYearId === scope.schoolYearId
    && data!.calcVersion === SUMMARY_CALC_VERSION && data!.complete === true && typeof data!.c === "object" && data!.c !== null
    // Erreur permanente d'une fonction (consigne 2 de Pacifique) : école « à vérifier », l'écran garde le calcul actuel.
    && !(data as { aVerifier?: unknown }).aVerifier;
}

/** Jours « AAAA-MM-JJ » de `from` à `to` compris ; vide si la période est invalide ou trop longue. */
export function summaryDays(from: string, to: string): string[] {
  const valid = /^\d{4}-\d{2}-\d{2}$/;
  if (!valid.test(from) || !valid.test(to) || from > to) return [];
  const days: string[] = [];
  for (let day = new Date(`${from}T00:00:00Z`); days.length <= MAX_SUMMARY_DAYS; day.setUTCDate(day.getUTCDate() + 1)) {
    const value = day.toISOString().slice(0, 10);
    if (value > to) return days;
    days.push(value);
  }
  return [];
}

/** Assemble la vue à partir des fiches déjà lues ; `null` dès qu'une fiche manque ou n'est pas sûre. */
export function viewFromSummaries(scopes: SummaryScope[], summaries: (SummaryDoc | undefined)[], dayDocs: (SummaryDoc | undefined)[][] | undefined,
  filters: { section?: "all" | SchoolSection; dateFilterActive?: boolean }): SummaryView | null {
  if (!scopes.length) return null;
  const inputs: SchoolSummaryInput[] = [];
  for (const [index, scope] of scopes.entries()) {
    const summary = summaries[index];
    if (!summaryUsable(scope, summary)) return null;
    const days = filters.dateFilterActive ? (dayDocs?.[index] ?? []) : undefined;
    // Une fiche de jour absente = aucune opération ce jour-là ; une fiche d'une autre version = calcul actuel.
    if (days?.some((day) => day && day.calcVersion !== SUMMARY_CALC_VERSION)) return null;
    inputs.push({ schoolId: scope.schoolId, currency: scope.currency, year: counters(summary.c), days: days?.map((day) => counters(day?.c)), names: summary.names as Record<string, string> | undefined });
  }
  const view = summaryView(inputs, { sectionOf: (className) => getClassSection(className as never), section: filters.section, dateFilterActive: filters.dateFilterActive });
  return view.needsFullCalculation ? null : view;
}

/** Lit les résumés des écoles (1 fiche par école, + 1 par jour choisi) ; `null` = garder le calcul actuel. */
export async function loadSummaryView(scopes: SummaryScope[], filters: { section?: "all" | SchoolSection; dateFilterActive?: boolean; startDate?: string; endDate?: string }, database: unknown = db): Promise<SummaryView | null> {
  if (!database || !scopes.length) return null;
  const store = database as Firestore;
  const days = filters.dateFilterActive ? summaryDays(filters.startDate ?? "", filters.endDate ?? "") : [];
  if (filters.dateFilterActive && !days.length) return null;
  try {
    const summaries = await Promise.all(scopes.map(async (scope) => (await getDoc(doc(store, "schoolSummaries", `${scope.schoolId}__${scope.schoolYearId}`))).data() as SummaryDoc | undefined));
    if (summaries.some((summary, index) => !summaryUsable(scopes[index]!, summary))) return null;
    // Seulement les jours qui existent : lire la fiche d'un jour sans opération serait refusé par la règle de lecture.
    const dayDocs = filters.dateFilterActive ? await Promise.all(scopes.map(async (scope) => (await getDocs(query(collection(store, "schoolDaySummaries"),
      where("schoolId", "==", scope.schoolId), where("schoolYearId", "==", scope.schoolYearId), where("day", ">=", days[0]!), where("day", "<=", days.at(-1)!))))
      .docs.map((item) => item.data() as SummaryDoc))) : undefined;
    return viewFromSummaries(scopes, summaries, dayDocs, filters);
  } catch {
    return null; // réseau, droit de lecture absent : calcul actuel
  }
}
