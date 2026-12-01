import { useLoadRetry } from "../../hooks/useLoadRetry";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AppUser, FeeType, School, SchoolClassRecord, SchoolYear } from "../../types";
import { COORDINATION_ACTIVE_YEAR, coordinationYearChoices, loadCoordinationStudentYears, type CoordinationStudentFilters } from "../../services/coordinationStudentPagination";
import { loadCoordinationControlFees, loadCoordinationControlPage, refreshControlRowsForSchools, type CoordinationControlCursor, type CoordinationControlPage } from "../../services/coordinationControlPagination";
import { planControlChanges, type ControlChange } from "./coordinationControlChanges";
import { loadCoordinationClassFilterChoices } from "../../services/coordinationService";
import { coordinationFilterChoices } from "./coordinationFilterChoices";
import { classFilterReadyForPage } from "./classFilterReadiness";
import { useSilentClassRefresh } from "./coordinationTabReturn";
import type { CoordinationStudentStatus } from "../../utils/coordinationSupervision";
import { arrearsFilterActive, type ArrearsFilter } from "../../utils/arrearsFilter";

const emptyPage: CoordinationControlPage = { rows: [], fetchedStudents: 0 };
export function useCoordinationControlPage(user: AppUser, schools: School[], selectedSchoolId: string, refreshToken: number, classKey: string, amountComparator: string, amountThreshold: string, arrearsFilter: ArrearsFilter, returnCount = 0, changes?: readonly ControlChange[]) {
  const [years, setYears] = useState<SchoolYear[]>([]);
  const [fees, setFees] = useState<FeeType[]>([]);
  const [classes, setClasses] = useState<SchoolClassRecord[]>([]);
  const [metadataKey, setMetadataKey] = useState("");
  const [metadataError, setMetadataError] = useState("");
  const [classMetadataKey, setClassMetadataKey] = useState("");
  const [classMetadataError, setClassMetadataError] = useState("");
  const [selectedYearId, setSelectedYearId] = useState<string>(COORDINATION_ACTIVE_YEAR);
  const [status, setStatus] = useState<CoordinationStudentStatus>("all");
  const [option, setOption] = useState("");
  const [pageIndex, setPageIndex] = useState(0);
  const [cursors, setCursors] = useState<Array<CoordinationControlCursor | undefined>>([undefined]);
  const [page, setPage] = useState(emptyPage);
  const [pageKey, setPageKey] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [errorKey, setErrorKey] = useState("");
  const { token: loadRetryToken, retry } = useLoadRetry(Boolean(error || metadataError || classMetadataError));
  const schoolKey = schools.map((school) => school.id).sort().join("|");
  const activeYearKey = schools.map((school) => `${school.id}:${school.activeSchoolYearId ?? ""}`).sort().join("|");
  // Lot lectures 3 : « changeReload » = relecture complète demandée par un changement (au moindre doute).
  const [changeReload, setChangeReload] = useState(0);
  const contextKey = `${schoolKey}:${activeYearKey}:${refreshToken}:${changeReload}`;
  useEffect(() => {
    let cancelled = false;
    setMetadataKey(""); setMetadataError("");
    const ids = schoolKey ? schoolKey.split("|") : [];
    Promise.all([loadCoordinationStudentYears(ids, user.role === "sub_coordination_admin"), loadCoordinationControlFees(ids, user.role === "sub_coordination_admin")])
      .then(([nextYears, nextFees]) => { if (!cancelled) { setYears(nextYears); setFees(nextFees); setMetadataKey(contextKey); } })
      .catch(() => { if (!cancelled) setMetadataError("Impossible de charger les années et frais du contrôle."); });
    return () => { cancelled = true; };
  }, [contextKey, schoolKey, user.role, loadRetryToken]);
  useEffect(() => {
    let cancelled = false;
    setClassMetadataKey(""); setClassMetadataError(""); setClasses([]);
    const ids = schoolKey ? schoolKey.split("|") : [];
    const request = ids.length ? loadCoordinationClassFilterChoices() : Promise.resolve<SchoolClassRecord[]>([]);
    request
      .then((nextClasses) => { if (!cancelled) { setClasses(nextClasses); setClassMetadataKey(contextKey); } })
      .catch(() => { if (!cancelled) setClassMetadataError("Impossible de charger les choix de classes du contrôle."); });
    return () => { cancelled = true; };
  }, [contextKey, schoolKey, loadRetryToken]);
  const sections = useMemo(() => user.sectionIds?.length ? user.sectionIds : user.section ? [user.section] : [], [user.sectionIds, user.section]);
  const choices = useMemo(() => coordinationFilterChoices(schools, years, classes, selectedSchoolId, selectedYearId, sections, classKey), [schools, years, classes, selectedSchoolId, selectedYearId, sections, classKey]);
  const classChoices = choices.classes;
  const choice = useMemo(() => classChoices.find((item) => item.value === classKey), [classChoices, classKey]);
  const options = choices.options;
  const validOption = options.includes(option) ? option : "";
  const classChoicesReady = classMetadataKey === contextKey;
  const classFilterReady = classFilterReadyForPage(classKey, option, classChoicesReady, Boolean(choice), Boolean(validOption));
  const filters = useMemo<CoordinationStudentFilters>(() => ({ schools, years, selectedSchoolId, selectedYearId, filterSchoolId: choice?.schoolId ?? "", search: "", status, className: choice?.name ?? "", classBranchesBySource: choice?.branchesBySource, option: validOption, allowedSections: sections }), [schools, years, selectedSchoolId, selectedYearId, choice?.schoolId, choice?.name, choice?.branchesBySource, status, validOption, sections]);
  const amountFilter = useMemo(() => ({ comparator: amountComparator, threshold: amountThreshold }), [amountComparator, amountThreshold]);
  // Lot 19 : au retour sur l’onglet, rechargement seulement pour une année passée (non
  // couverte par l’écoute en temps réel) ; l’année active suit la version des données.
  const pastYearReturn = selectedYearId === COORDINATION_ACTIVE_YEAR ? 0 : returnCount;
  useSilentClassRefresh(returnCount, schoolKey, setClasses);
  const filterKey = JSON.stringify({ contextKey, selectedSchoolId, selectedYearId, classKey, status, option, sections, amountFilter, arrearsFilter, pastYearReturn });
  const currentPageKey = `${filterKey}:${pageIndex}`;
  useEffect(() => { setPageIndex(0); setCursors([undefined]); setPage(emptyPage); setPageKey(""); }, [filterKey]);
  useEffect(() => {
    if (metadataKey !== contextKey || !classFilterReady || pageIndex >= cursors.length) return;
    let cancelled = false;
    setLoading(true); setError(""); setErrorKey("");
    const cursor = cursors[pageIndex];
    // Une page déjà vue garde des lignes calculées d'avance : celles d'une école qui a reçu un
    // paiement depuis sont recalculées (même calcul) avant d'être réaffichées.
    const stale = staleSchoolsRef.current;
    (cursor?.pending.some((row) => stale.has(row.student.schoolId))
      ? refreshControlRowsForSchools(cursor.pending, fees, stale).then((pending) => loadCoordinationControlPage(filters, fees, amountFilter, { ...cursor, pending }, arrearsFilter))
      : loadCoordinationControlPage(filters, fees, amountFilter, cursor, arrearsFilter))
      .then((result) => { if (!cancelled) { setPage(result); setPageKey(currentPageKey); } })
      .catch(() => { if (!cancelled) { setError("Impossible de charger la page du contrôle."); setErrorKey(currentPageKey); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [metadataKey, contextKey, classFilterReady, pageIndex, cursors, currentPageKey, filters, fees, amountFilter, arrearsFilter, loadRetryToken]);
  // Lot lectures 3, étape 3 : un paiement dans une école ne relit plus années, frais et classes,
  // et ne ramène plus à la page 1. Seuls les paiements des élèves affichés de cette école sont
  // relus, et leur solde recalculé avec le même calcul. Au moindre doute : relecture complète.
  const seenChangeRef = useRef(changes?.at(-1)?.seq ?? 0);
  const staleSchoolsRef = useRef(new Set<string>());
  const liveRef = useRef({ page, pageKey, currentPageKey, fees });
  liveRef.current = { page, pageKey, currentPageKey, fees };
  useEffect(() => { staleSchoolsRef.current = new Set(); }, [filterKey]);
  useEffect(() => {
    if (!changes) return;
    const plan = planControlChanges(changes, seenChangeRef.current, Boolean(amountComparator && amountThreshold) || arrearsFilterActive(arrearsFilter));
    seenChangeRef.current = changes.at(-1)?.seq ?? seenChangeRef.current;
    if (plan.kind === "none") return;
    if (plan.kind === "full") { setChangeReload((value) => value + 1); return; }
    const live = liveRef.current;
    // Page encore en chargement : sa lecture a pu précéder le paiement, on relit tout.
    if (live.pageKey !== live.currentPageKey) { setChangeReload((value) => value + 1); return; }
    const schoolIds = new Set(plan.schoolIds);
    schoolIds.forEach((schoolId) => staleSchoolsRef.current.add(schoolId));
    const shown = live.page, pending = shown.nextCursor?.pending ?? [];
    refreshControlRowsForSchools([...shown.rows, ...pending], live.fees, schoolIds).then((rows) => {
      if (liveRef.current.page !== shown || liveRef.current.pageKey !== live.currentPageKey) return;
      setPage({ ...shown, rows: rows.slice(0, shown.rows.length), nextCursor: shown.nextCursor && { ...shown.nextCursor, pending: rows.slice(shown.rows.length) } });
    }).catch(() => setChangeReload((value) => value + 1));
  }, [changes, amountComparator, amountThreshold, arrearsFilter]);
  // Contrôle est un écran financier : jamais « Toutes les années » (montants de plusieurs années mélangés).
  useEffect(() => { if (!selectedYearId) setSelectedYearId(COORDINATION_ACTIVE_YEAR); }, [selectedYearId]);
  useEffect(() => { if (metadataKey === contextKey && selectedYearId && selectedYearId !== COORDINATION_ACTIVE_YEAR && !coordinationYearChoices(years, schools.filter((school) => !selectedSchoolId || school.id === selectedSchoolId)).some((year) => year.value === selectedYearId)) setSelectedYearId(COORDINATION_ACTIVE_YEAR); }, [contextKey, metadataKey, schools, selectedSchoolId, selectedYearId, years]);
  useEffect(() => { if (classChoicesReady && option && !options.includes(option)) setOption(""); }, [classChoicesReady, option, options]);
  const pagePending = pageKey !== currentPageKey && errorKey !== currentPageKey;
  return { retry, years, fees, classChoices, options, filters, amountFilter, filterKey, metadataReady: classChoicesReady, classChoicesReady, selectedYearId, setSelectedYearId, status, setStatus, option, setOption,
    rows: pageKey === currentPageKey ? page.rows : [], loading: loading || (!metadataError && !classMetadataError && (metadataKey !== contextKey || !classFilterReady || pagePending)), error: metadataError || classMetadataError || (errorKey === currentPageKey ? error : ""), pageIndex,
    hasNext: pageKey === currentPageKey && Boolean(page.nextCursor),
    previous: () => setPageIndex((value) => Math.max(0, value - 1)),
    next: () => { if (!page.nextCursor || pageKey !== currentPageKey) return; setCursors((value) => [...value.slice(0, pageIndex + 1), page.nextCursor]); setPageIndex((value) => value + 1); },
  };
}
